import { randomUUID } from 'node:crypto';
import { readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { BufferAttribute, BufferGeometry } from 'three';
import { computeMikkTSpaceTangents } from 'three/addons/utils/BufferGeometryUtils.js';
import * as MikkTSpace from 'three/addons/libs/mikktspace.module.js';

const [path] = process.argv.slice(2);
if (!path) throw new Error('Usage: node scripts/add-body-tangents.mjs <model.glb>');

const source = readFileSync(path);
const jsonEnd = 20 + source.readUInt32LE(12);
const document = JSON.parse(source.subarray(20, jsonEnd));
const binary = source.subarray(jsonEnd + 8);
if (source.toString('ascii', 0, 4) !== 'glTF' || source.readUInt32LE(4) !== 2
  || source.readUInt32LE(8) !== source.length || source.readUInt32LE(16) !== 0x4e4f534a
  || source.readUInt32LE(jsonEnd + 4) !== 0x004e4942 || source.readUInt32LE(jsonEnd) !== binary.length
  || document.buffers.length !== 1) {
  throw new Error('Expected a GLB with one embedded binary buffer.');
}

const replacements = new Map();
const addedViews = new Map();
const meshes = document.meshes ?? [];
const uses = new Map();
for (const {primitives} of meshes) {
  for (const primitive of primitives) {
    for (const index of [primitive.indices, ...Object.values(primitive.attributes)]) {
      uses.set(index, (uses.get(index) ?? 0) + 1);
    }
  }
}

function normalMaps(primitive) {
  const variants = primitive.extensions?.KHR_materials_variants?.mappings ?? [];
  const indices = new Set([primitive.material, ...variants.map(variant => variant.material)]);
  return [...indices].flatMap(index => {
    const material = document.materials?.[index];
    return [material?.normalTexture, material?.extensions?.KHR_materials_clearcoat?.clearcoatNormalTexture]
      .filter(Boolean);
  });
}

function packedAccessor(index, type, componentType, stride) {
  const accessor = document.accessors[index];
  if (!accessor) throw new Error("The primitive is missing a required attribute.");
  const view = document.bufferViews[accessor.bufferView];
  const offset = view.byteOffset ?? 0;
  if (accessor.type !== type || accessor.componentType !== componentType || accessor.sparse
    || (accessor.byteOffset ?? 0) !== 0 || (view.byteStride ?? stride) !== stride || view.buffer !== 0
    || view.byteLength !== accessor.count * stride || offset + view.byteLength > binary.length) {
    throw new Error('Expected tightly packed exterior-body attributes.');
  }
  if (uses.get(index) !== 1 || document.accessors.filter(item => item.bufferView === accessor.bufferView).length !== 1
    || document.images?.some(image => image.bufferView === accessor.bufferView)) {
    throw new Error('Cannot replace a shared buffer view.');
  }
  return { accessor, view, bytes: binary.subarray(offset, offset + view.byteLength), stride };
}

function addTangents(primitive, uvSet) {
  const {attributes} = primitive;
  if (primitive.targets?.length || (primitive.mode ?? 4) !== 4
    || primitive.extensions?.KHR_draco_mesh_compression) {
    throw new Error('Unsupported topology, morph targets, or compressed geometry.');
  }
  const position = packedAccessor(attributes.POSITION, 'VEC3', 5126, 12);
  const normal = packedAccessor(attributes.NORMAL, 'VEC3', 5126, 12);
  const uv = packedAccessor(attributes[`TEXCOORD_${uvSet}`], 'VEC2', 5126, 8);
  const indices = packedAccessor(primitive.indices, 'SCALAR', 5125, 4);
  const streams = Object.entries(attributes).map(([semantic, index]) => {
    if (semantic === 'POSITION') return position;
    if (semantic === 'NORMAL') return normal;
    if (semantic === `TEXCOORD_${uvSet}`) return uv;
    const {type, componentType} = document.accessors[index];
    const width = {SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4}[type];
    const size = {5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4}[componentType];
    if (!width || !size) throw new Error(`Unsupported vertex attribute ${semantic}.`);
    return packedAccessor(index, type, componentType, width * size);
  });
  const count = position.accessor.count;
  if (count % 3 || indices.accessor.count !== count || streams.some(stream => stream.accessor.count !== count)) {
    throw new Error('Expected one exported vertex per triangle corner.');
  }

  const geometry = new BufferGeometry();
  for (const [name, stream] of [['position', position], ['normal', normal], ['uv', uv]]) {
    const floats = new Float32Array(count * stream.stride / 4);
    for (let i = 0; i < floats.length; i++) floats[i] = stream.bytes.readFloatLE(i * 4);
    geometry.setAttribute(name, new BufferAttribute(floats, stream.stride / 4));
  }
  for (let i = 0; i < count; i++) {
    if (indices.bytes.readUInt32LE(i * 4) !== i) throw new Error('Expected sequential exterior-body indices.');
  }

  computeMikkTSpaceTangents(geometry, MikkTSpace);
  const tangents = geometry.getAttribute('tangent').array;
  const tangentBytes = Buffer.alloc(count * 16);
  for (let i = 0; i < tangents.length; i++) {
    if (!Number.isFinite(tangents[i]) || (i % 4 === 3 && Math.abs(tangents[i]) !== 1)) {
      throw new Error('MikkTSpace returned an invalid tangent.');
    }
    tangentBytes.writeFloatLE(tangents[i], i * 4);
  }

  // Share only vertices with identical position, normal, UV, and tangent bytes.
  const tangentStream = streams.length;
  streams.push({bytes: tangentBytes, stride: 16});
  const unique = new Map();
  const vertices = streams.map(() => []);
  const newIndices = Buffer.alloc(count * 4);
  for (let i = 0; i < count; i++) {
    const values = streams.map(({bytes, stride}) => bytes.subarray(i * stride, (i + 1) * stride));
    const key = Buffer.concat(values).toString('base64');
    if (!unique.has(key)) {
      unique.set(key, unique.size);
      values.forEach((value, stream) => vertices[stream].push(value));
    }
    newIndices.writeUInt32LE(unique.get(key), i * 4);
  }

  replacements.set(indices.view, newIndices);
  for (const [i, stream] of streams.slice(0, tangentStream).entries()) {
    replacements.set(stream.view, Buffer.concat(vertices[i]));
    stream.accessor.count = unique.size;
  }
  indices.accessor.min = [0];
  indices.accessor.max = [unique.size - 1];

  const data = Buffer.concat(vertices[tangentStream]);
  const view = {buffer: 0, byteLength: data.length, target: 34962};
  const bufferView = document.bufferViews.push(view) - 1;
  addedViews.set(view, data);
  attributes.TANGENT = document.accessors.push({
    bufferView, componentType: 5126, count: unique.size, type: 'VEC4',
  }) - 1;
}

await MikkTSpace.ready;
let generated = 0;
let skipped = 0;
for (const {name, primitives} of meshes) {
  for (const primitive of primitives) {
    const maps = normalMaps(primitive);
    if (!maps.length || primitive.attributes.TANGENT !== undefined) continue;
    const uvSet = maps[0].extensions?.KHR_texture_transform?.texCoord ?? maps[0].texCoord ?? 0;
    if (maps.some(map => {
      const transform = map.extensions?.KHR_texture_transform;
      return (transform?.texCoord ?? map.texCoord ?? 0) !== uvSet
        || transform?.rotation || transform?.scale?.some(value => value <= 0);
    })) {
      console.warn(`Skipped tangents for ${name}: conflicting or transformed normal-map UV directions.`);
      skipped++;
      continue;
    }
    try {
      addTangents(primitive, uvSet);
      generated++;
    } catch (error) {
      console.warn(`Skipped tangents for ${name}: ${error.message}`);
      skipped++;
    }
  }
}
if (!generated) process.exit(0);

const views = document.bufferViews.filter(view => !addedViews.has(view)).sort((a, b) => (a.byteOffset ?? 0) - (b.byteOffset ?? 0));
const parts = [];
let oldEnd = 0;
let length = 0;
for (const view of views) {
  const offset = view.byteOffset ?? 0;
  if (view.buffer !== 0 || offset < oldEnd) throw new Error('Unsupported overlapping GLB buffer views.');
  oldEnd = offset + view.byteLength;
  const bytes = replacements.get(view) ?? binary.subarray(offset, oldEnd);
  const padding = (-length) & 3;
  parts.push(Buffer.alloc(padding), bytes);
  length += padding;
  view.byteOffset = length;
  view.byteLength = bytes.length;
  length += bytes.length;
}
for (const [view, data] of addedViews) {
  const padding = (-length) & 3;
  parts.push(Buffer.alloc(padding), data);
  view.byteOffset = length + padding;
  length += padding + data.length;
}
document.buffers[0].byteLength = (length + 3) & ~3;
parts.push(Buffer.alloc(document.buffers[0].byteLength - length));

const json = Buffer.from(JSON.stringify(document));
const paddedJson = Buffer.concat([json, Buffer.alloc((-json.length) & 3, 0x20)]);
const header = Buffer.from(source.subarray(0, 20));
header.writeUInt32LE(28 + paddedJson.length + document.buffers[0].byteLength, 8);
header.writeUInt32LE(paddedJson.length, 12);
const binHeader = Buffer.from(source.subarray(jsonEnd, jsonEnd + 8));
binHeader.writeUInt32LE(document.buffers[0].byteLength, 0);

const temporary = path + '.' + randomUUID() + '.tangents.tmp';
try {
  writeFileSync(temporary, Buffer.concat([header, paddedJson, binHeader, ...parts]), {
    flag: 'wx', mode: statSync(path).mode & 0o777,
  });
  renameSync(temporary, path);
} finally {
  rmSync(temporary, { force: true });
}
console.log(`Added MikkTSpace tangents to ${generated} normal-mapped primitives (${skipped} skipped).`);
