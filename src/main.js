import { createPerformanceOverlay } from "./performance_overlay.js";
import { createTouchMotion } from "./touch_motion.js";
import { createOverviewTitle } from "./overview_title.js";
import { createRimEditor } from "./rim_editor.js";
import { createTireParallax } from "./tire_parallax.js";
import { createLightFloorReflection } from "./light_floor.js";
import { createLocalReflections, isChromeDetail } from "./local_reflections.js";
let localReflections = null;
import {
  createGreenStudio, DYNAMIC_HDR_MARK_DEFAULTS, DYNAMIC_HDR_SOFTBOX_KEYS, GREEN_STUDIO, HDR_TILT_DEFAULTS, STUDIO_REVISION,
} from "./green_studio.js";
import { createTimeVariants } from "./time_variants.js";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { GTAOPass } from "three/addons/postprocessing/GTAOPass.js";
import { BokehPass } from "three/addons/postprocessing/BokehPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { createUI } from "./ui.js";
import { createDoorControls } from "./door_controls.js";
import { createStillExportController } from "./still_export.js";
import { HDRLoader } from "three/addons/loaders/HDRLoader.js";

import { createLoadingScreen } from "./loading-screen.js";

// Interface
const ui = createUI();
const loadingScreen = createLoadingScreen();
let modelReadyForReveal = false;
const viewer = ui.viewer;
const status = ui.status;

let doorControls = null;
let previousFrameTime = null;

let panorama = null;
let symmetricPanorama = null;
let darkBlurredPanorama = null;
// A separate, low-frequency HDRI for Dark studio, based on the symmetric map.
function makeSoftDarkHdri(source) {
  const image = source?.image;
  const data = image?.data;
  const width = image?.width;
  const height = image?.height;
  if (!data || !width || !height) return null;
  const channels = data.length / (width * height);
  if (channels !== 4 && channels !== 3) return null;
  const half = source.type === THREE.HalfFloatType;
  const read = (i) => half ? THREE.DataUtils.fromHalfFloat(data[i]) : data[i];
  // Average blocks of source pixels, then apply a broad wraparound blur.
  // Filtering HDR values (not an 8-bit canvas) preserves highlight energy.
  const w = Math.max(16, Math.floor(width / 8));
  const h = Math.max(8, Math.floor(height / 8));
  const pixels = new Float32Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const startX = Math.floor(x * width / w);
    const endX = Math.max(startX + 1, Math.floor((x + 1) * width / w));
    const startY = Math.floor(y * height / h);
    const endY = Math.max(startY + 1, Math.floor((y + 1) * height / h));
    const dst = (y * w + x) * 4;
    let count = 0;
    for (let sy = startY; sy < endY; sy++) for (let sx = startX; sx < endX; sx++) {
      const src = (sy * width + sx) * channels;
      for (let c = 0; c < 3; c++) pixels[dst + c] += read(src + c);
      count++;
    }
    for (let c = 0; c < 3; c++) pixels[dst + c] /= count;
    pixels[dst + 3] = 1;
  }
  // Repeated 3x3 box filtering smooths sharp studio panels while retaining
  // broad illumination gradients. Horizontal wrapping keeps the HDR seam clean.
  let blurred = pixels;
  for (let pass = 0; pass < 4; pass++) {
    const next = new Float32Array(blurred.length);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const dst = (y * w + x) * 4;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const xx = (x + dx + w) % w;
        const yy = Math.min(h - 1, Math.max(0, y + dy));
        const src = (yy * w + xx) * 4;
        for (let c = 0; c < 3; c++) next[dst + c] += blurred[src + c] / 25;
      }
      next[dst + 3] = 1;
    }
    blurred = next;
  }
  const output = new Uint16Array(blurred.length);
  for (let i = 0; i < blurred.length; i++) output[i] = THREE.DataUtils.toHalfFloat(blurred[i]);
  const texture = new THREE.DataTexture(output, w, h, THREE.RGBAFormat, THREE.HalfFloatType);
  texture.mapping = THREE.EquirectangularReflectionMapping;
  texture.colorSpace = source.colorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.needsUpdate = true;
  return texture;
}

function makeSymmetricHdri(source, rotation) {
  const image = source?.image;
  const data = image?.data;
  const width = image?.width;
  const height = image?.height;
  if (!data || !width || !height) return null;
  const channels = data.length / (width * height);
  if (channels !== 3 && channels !== 4) return null;
  const half = source.type === THREE.HalfFloatType;
  const read = index => half ? THREE.DataUtils.fromHalfFloat(data[index]) : data[index];
  const normal = new THREE.Vector3(1, 0, 0).applyEuler(rotation).normalize();
  const pixels = new Uint16Array(width * height * 4);

  for (let y = 0; y < height; y++) {
    const latitude = ((y + 0.5) / height - 0.5) * Math.PI;
    const latitudeCos = Math.cos(latitude);
    const latitudeSin = Math.sin(latitude);
    for (let x = 0; x < width; x++) {
      const longitude = ((x + 0.5) / width - 0.5) * Math.PI * 2;
      const directionX = latitudeCos * Math.cos(longitude);
      const directionY = latitudeSin;
      const directionZ = latitudeCos * Math.sin(longitude);
      const projection = 2 * (
        directionX * normal.x
        + directionY * normal.y
        + directionZ * normal.z
      );
      const mirroredXDirection = directionX - projection * normal.x;
      const mirroredYDirection = directionY - projection * normal.y;
      const mirroredZDirection = directionZ - projection * normal.z;
      const mirroredU = (Math.atan2(mirroredZDirection, mirroredXDirection) / (Math.PI * 2) + 1.5) % 1;
      const mirroredV = THREE.MathUtils.clamp(
        Math.asin(THREE.MathUtils.clamp(mirroredYDirection, -1, 1)) / Math.PI + 0.5,
        0,
        1 - Number.EPSILON,
      );
      const mirroredX = Math.floor(mirroredU * width);
      const mirroredY = Math.floor(mirroredV * height);
      const sourceIndex = ((height - 1 - y) * width + x) * channels;
      const mirroredIndex = ((height - 1 - mirroredY) * width + mirroredX) * channels;
      const targetIndex = (y * width + x) * 4;
      for (let channel = 0; channel < 3; channel++) {
        pixels[targetIndex + channel] = THREE.DataUtils.toHalfFloat(
          (read(sourceIndex + channel) + read(mirroredIndex + channel)) * 0.5,
        );
      }
      pixels[targetIndex + 3] = THREE.DataUtils.toHalfFloat(1);
    }
  }

  const texture = new THREE.DataTexture(pixels, width, height, THREE.RGBAFormat, THREE.HalfFloatType);
  texture.mapping = THREE.EquirectangularReflectionMapping;
  texture.colorSpace = source.colorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

function refreshLightStudioPanoramas() {
  if (!panorama) return;
  const nextSymmetric = makeSymmetricHdri(panorama, lightHdrRotation);
  const nextDark = makeSoftDarkHdri(nextSymmetric ?? panorama);
  const previousSymmetric = symmetricPanorama;
  const previousDark = darkBlurredPanorama;
  symmetricPanorama = nextSymmetric;
  darkBlurredPanorama = nextDark;
  if (backgroundMode !== GREEN_STUDIO) applyStudioPreset();
  previousSymmetric?.dispose();
  previousDark?.dispose();
}

let greenStudio = null;
let groundMesh = null;
let lightFloorReflection = null;
let reflectionStrength = 0.4;
function syncFloorReflection() {
  if (!lightFloorReflection) return;
  lightFloorReflection.material.uniforms.strength.value = reflectionStrength;
  lightFloorReflection.visible = backgroundMode === "studio" && reflectionStrength > 0;
}
let backgroundMode = GREEN_STUDIO;
const dynamicHdrMarksStorageKey = "porsche-configurator-dynamic-hdr-reference-v2";
const dynamicHdrMarkBounds = {
  u: { min: 0, max: 1 },
  v: { min: 0, max: 1 },
  width: { min: 0.001, max: 1 },
  height: { min: 0.001, max: 1 },
  value: { min: 0, max: 6 },
  strength: { min: 0, max: 1 },
  blur: { min: 0, max: 1 },
};
function getDynamicHdrMarkBounds(name, field) {
  if (DYNAMIC_HDR_SOFTBOX_KEYS.includes(name)) {
    if (field === "width" || field === "height") return { min: 0.01, max: 2 };
    if (field === "strength") return { min: 0, max: 2 };
  }
  return dynamicHdrMarkBounds[field];
}
function copyDefaultDynamicHdrMarks() {
  return {
    ...Object.fromEntries(Object.entries(DYNAMIC_HDR_MARK_DEFAULTS).map(
      ([name, mark]) => [name, { ...mark }],
    )),
    overallBlur: 0,
  };
}
function readDynamicHdrMarks() {
  let saved;
  try {
    saved = localStorage.getItem(dynamicHdrMarksStorageKey);
  } catch (error) {
    console.warn("Could not read saved Dynamic HDR mark edits.", error);
    return copyDefaultDynamicHdrMarks();
  }
  if (saved === null) return copyDefaultDynamicHdrMarks();
  try {
    const parsed = JSON.parse(saved);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new TypeError("Saved Dynamic HDR marks must be an object.");
    }
    const marks = copyDefaultDynamicHdrMarks();
    if (Number.isFinite(parsed.overallBlur)) marks.overallBlur = THREE.MathUtils.clamp(parsed.overallBlur, 0, 1);
    let invalidValue = false;
    for (const [name] of Object.entries(DYNAMIC_HDR_MARK_DEFAULTS)) {
      const savedMark = parsed[name];
      if (savedMark === undefined) continue;
      if (!savedMark || typeof savedMark !== "object" || Array.isArray(savedMark)) {
        invalidValue = true;
        continue;
      }
      for (const field of Object.keys(dynamicHdrMarkBounds)) {
        const { min, max } = getDynamicHdrMarkBounds(name, field);
        if (!(field in savedMark)) continue;
        const value = savedMark[field];
        if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) {
          invalidValue = true;
          continue;
        }
        marks[name][field] = value;
      }
    }
    if (invalidValue) console.warn("Ignored invalid saved Dynamic HDR mark values.");
    return marks;
  } catch (error) {
    console.warn("Could not parse saved Dynamic HDR mark edits.", error);
    return copyDefaultDynamicHdrMarks();
  }
}
let dynamicHdrMarks = readDynamicHdrMarks();
let timeOfDay = "day";
let timeVariants = null;
let timeVariantRoot = null;
let wireframeEnabled = false;
const originalWireframeByMaterial = new WeakMap();
function applyModelWireframe() {
  if (!timeVariantRoot) return;
  timeVariantRoot.traverse(object => {
    if (!object.isMesh) return;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) {
      if (!material || typeof material.wireframe !== "boolean") continue;
      if (!originalWireframeByMaterial.has(material)) {
        originalWireframeByMaterial.set(material, material.wireframe);
      }
      const next = wireframeEnabled || originalWireframeByMaterial.get(material);
      if (material.wireframe === next) continue;
      material.wireframe = next;
      material.needsUpdate = true;
    }
  });
}
let wheelVariantController = null;
let syncRimEditor;
let selectedWheelOption = "Standard Option";
let selectedPaintColor = null;
const originalPaintColors = new WeakMap();
// Keep metallic wheel/rim reflections neutral when Dynamic colors its studio lighting.
// Match named wheel metal parts only; tires and brake components are intentionally excluded.
const rimPartPattern = /(?:^|[_\\s.-])(rim|rims|wheel|wheels|spoke|spokes|alloy)(?:$|[_\\s.-])/i;
const rimExcludePattern = /tire|tyre|rubber|brake|caliper|rotor|disc|disk|hubcap|wheelarch|wheelwell|paint/i;
const neutralRimMaterials = new Set();
function isolateRimMaterials(root) {
  if (!root) return;
  root.traverse((object) => {
    if (!object.isMesh) return;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    let changed = false;
    const replacements = materials.map((material) => {
      if (!material?.isMeshStandardMaterial || isChromeDetail(object, material)) return material;
      const part = `${object.name} ${material.name}`;
      const normalizedPart = part.replace(/([a-z0-9])([A-Z])/g, "$1_$2");
      if (!rimPartPattern.test(normalizedPart) || rimExcludePattern.test(part)) return material;
      if (material.userData?.neutralDynamicRim) {
        neutralRimMaterials.add(material);
        return material;
      }
      const isolated = material.clone();
      isolated.userData.neutralDynamicRim = true;
      neutralRimMaterials.add(isolated);
      changed = true;
      return isolated;
    });
    if (changed) object.material = Array.isArray(object.material) ? replacements : replacements[0];
  });
  updateNeutralRimReflections();
}
function updateNeutralRimReflections() {
  for (const material of neutralRimMaterials) {
    // Material-level envMap takes precedence over scene.environment.
    material.envMap = backgroundMode === GREEN_STUDIO ? panorama : null;
    material.needsUpdate = true;
  }
}
// Opt reflective non-paint components into the neutral HDRI rather than the
// Dynamic studio's paint-matched environment. Never change the body clearcoat.
const neutralDetailMaterials = new Set();
const reflectiveDetailNames = /(?:^|[_\s.\-])(glass|glazing|window|windshield|windscreen|chrome|polished|mirror|metaltrim|metal_trim|exhaust|tailpipe|badge|emblem)(?:$|[_\s.\-])/i;
const crestMaterialName = /porschecrest/i;
const reflectiveDetailExclude = /paint|body|clearcoat|tire|tyre|rubber|lamp|headlight|taillight|lightbar|lens|caliper/i;
// wheelFill is added before the model, so its four spots lead the scene spot-light list.
const wheelFillSpotlightCount = 4;
const wheelFillSpotCall = "RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );";
const lightsFragmentBegin = THREE.ShaderChunk.lights_fragment_begin;
const spotLoopStart = lightsFragmentBegin.indexOf("getSpotLightInfo( spotLight, geometryPosition, directLight );");
const spotDirectCall = lightsFragmentBegin.indexOf(wheelFillSpotCall, spotLoopStart);
if (spotLoopStart === -1 || spotDirectCall === -1) {
  throw new Error("Unable to configure crest lighting for the wheel-fill spotlights.");
}
const crestLightsFragmentBegin =
  lightsFragmentBegin.slice(0, spotDirectCall)
  + `if ( UNROLLED_LOOP_INDEX >= ${wheelFillSpotlightCount} ) { ${wheelFillSpotCall} }`
  + lightsFragmentBegin.slice(spotDirectCall + wheelFillSpotCall.length);
function isolateReflectiveDetails(root) {
  if (!root) return;
  root.traverse(object => {
    if (!object.isMesh) return;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    let changed = false;
    const replacements = materials.map(material => {
      if (!material?.isMeshStandardMaterial) return material;
      const partName = `${object.name} ${material.name}`;
      const matchesDetail = reflectiveDetailNames.test(partName) || crestMaterialName.test(material.name);
      const chrome = isChromeDetail(object, material);
      if (!chrome && (!matchesDetail || reflectiveDetailExclude.test(partName))) return material;
      if (material.userData?.neutralDetailReflection) {
        material.userData.chromeReflection = chrome;
        neutralDetailMaterials.add(material);
        return material;
      }
      const isolated = material.clone();
      isolated.userData.neutralDetailReflection = true;
      isolated.userData.chromeReflection = chrome;
      if (crestMaterialName.test(material.name)) {
        const originalOnBeforeCompile = isolated.onBeforeCompile;
        isolated.onBeforeCompile = (shader, renderer) => {
          originalOnBeforeCompile.call(isolated, shader, renderer);
          const lightsInclude = "#include <lights_fragment_begin>";
          if (!shader.fragmentShader.includes(lightsInclude)) {
            throw new Error("Unable to exclude wheel-fill lights from the Porsche crest.");
          }
          shader.fragmentShader = shader.fragmentShader.replace(
            lightsInclude,
            crestLightsFragmentBegin,
          );
        };
      }
      neutralDetailMaterials.add(isolated);
      changed = true;
      return isolated;
    });
    if (changed) object.material = Array.isArray(object.material) ? replacements : replacements[0];
  });
  updateNeutralDetailReflections();
}
function updateNeutralDetailReflections() {
  for (const material of neutralDetailMaterials) {
    // Keep the original scene environment until the neutral HDRI has loaded.
    // Never replace a valid reflection with an empty/black environment.
    const useOriginalPanorama = backgroundMode === GREEN_STUDIO || material.userData.chromeReflection;
    const envMap = useOriginalPanorama ? panorama : null;
    if (material.envMap === envMap) continue;
    material.envMap = envMap;
    material.needsUpdate = true;
  }
}
const originalCrestMetalness = new WeakMap();
const originalCrestEnvMapIntensity = new WeakMap();
const dynamicCrestEnvMapIntensity = 0.25;
let dynamicCrestMetalness = 0.3;
function updateDynamicCrestMetalness() {
  if (!timeVariantRoot) return;
  timeVariantRoot.traverse(object => {
    if (!object.isMesh) return;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) {
      if (!material?.isMeshStandardMaterial || !/porschecrest/i.test(material.name)) continue;
      if (!originalCrestMetalness.has(material)) {
        originalCrestMetalness.set(material, material.metalness);
        originalCrestEnvMapIntensity.set(material, material.envMapIntensity);
      }
      const original = originalCrestMetalness.get(material);
      const dynamicStudio = backgroundMode === GREEN_STUDIO;
      material.metalness = dynamicStudio
        ? original * (timeOfDay === "night" ? 1 : dynamicCrestMetalness)
        : original;
      material.envMapIntensity = dynamicStudio
        ? dynamicCrestEnvMapIntensity
        : originalCrestEnvMapIntensity.get(material);
    }
  });
}
function createWheelVariantController(root) {
  const wheelPrefixes = ["FL", "FR", "BL", "BR"];
  const standardParts = [];
  for (const prefix of wheelPrefixes) {
    for (const suffix of ["rim_geo", "rimChrome_geo", "airValve_geo"]) {
      const part = root.getObjectByName(`${prefix}_${suffix}`);
      if (!part) throw new Error(`Missing wheel geometry in Porsche GLB: ${prefix}_${suffix}`);
      standardParts.push(part);
    }
    for (const suffix of ["rimOption02_grp", "rimOption02_geo", "rimOption03_grp", "rimOption03_geo"]) {
      if (!root.getObjectByName(`${prefix}_${suffix}`)) {
        throw new Error(`Missing wheel-option geometry in Porsche GLB: ${prefix}_${suffix}`);
      }
    }
  }
  const collectOptionParts = option => {
    const parts = [];
    const pattern = new RegExp(`^(FL|FR|BL|BR)_(?:rim|airValve).*Option0${option}`);
    root.traverse(object => {
      if (pattern.test(object.name)) parts.push(object);
    });
    if (!parts.length) throw new Error(`Missing Option ${option} wheel geometry in Porsche GLB.`);
    return parts;
  };
  const lightweightParts = collectOptionParts(2);
  const exclusiveParts = collectOptionParts(3);
  const optionParts = [...lightweightParts, ...exclusiveParts];
  return {
    apply(option) {
      if (!["Standard Option", "Lightweight Option", "Exclusive Option"].includes(option)) {
        throw new Error(`Unknown GLB wheel option: ${option}`);
      }
      const activeParts = option === "Standard Option"
        ? standardParts
        : option === "Lightweight Option" ? lightweightParts : exclusiveParts;
      for (const part of [...standardParts, ...optionParts]) part.visible = false;
      for (const part of activeParts) part.visible = true;
      localReflections?.refresh();
    },
  };
}
const cabinSurfaceName = /^(?:[LR]_door(?:Int(?:Plastic)?|LeatherSeam|BoseCover|Buttons|CarbonFiber)|seatLeather|leatherSeatInt|seatBelts|upholstery(?:Alcantara)?|leatherInt|leatherStitches(?:SteeringWheel)?|steeringWheel(?:Leather|PlasticDark)|dashIntCarbonFiber|centerConsole(?:Knobs|Mesh)|plasticMiscInt|intRug|intBuckle)_geo$/i;
const cabinFillAmount = { value: 0.85 };

function brightenCabinSurfaces(root) {
  root.traverse(object => {
    if (!object.isMesh || !cabinSurfaceName.test(object.name)) return;
    const original = Array.isArray(object.material) ? object.material : [object.material];
    const adjusted = original.map(material => {
      if (!material?.isMeshStandardMaterial || material.userData.cabinFill || isChromeDetail(object, material)) return material;
      const isolated = material.clone();
      isolated.userData.cabinFill = true;
      isolated.onBeforeCompile = (shader, renderer) => {
        material.onBeforeCompile.call(isolated, shader, renderer);
        shader.uniforms.cabinFillAmount = cabinFillAmount;
        shader.fragmentShader = "uniform float cabinFillAmount;\n" + shader.fragmentShader.replace(
          "#include <lights_fragment_end>",
          `#include <lights_fragment_end>
          vec3 cabinNormal = transformNormalByInverseViewMatrix(normal, viewMatrix);
          vec3 cabinLightDirection = normalize(vec3(0.0, 0.85, 0.52));
          float cabinLight = 0.20 + 0.48 * max(dot(cabinNormal, cabinLightDirection), 0.0);
          reflectedLight.indirectDiffuse *= 1.0 + 0.65 * cabinFillAmount;
          reflectedLight.indirectDiffuse += diffuseColor.rgb * (1.0 - metalnessFactor) * cabinLight * cabinFillAmount;`,
        );
      };
      isolated.customProgramCacheKey = () => `${material.customProgramCacheKey()}|cabin-fill`;
      return isolated;
    });
    if (adjusted.some((material, index) => material !== original[index])) {
      object.material = Array.isArray(object.material) ? adjusted : adjusted[0];
    }
  });
}

function refreshTimePaintMaterials() {
  if (!timeVariantRoot) return;
  paintMaterials.length = 0;
  const seen = new Set();
  timeVariantRoot.traverse(object => {
    if (!object.isMesh) return;
    for (const material of (Array.isArray(object.material) ? object.material : [object.material])) {
      if (material.name !== "metalicCarPaint_mtl" || seen.has(material)) continue;
      seen.add(material);
      if (!originalPaintColors.has(material)) originalPaintColors.set(material, material.color.clone());
      const original = originalPaintColors.get(material);
      material.color.copy(original);
      if (selectedPaintColor !== null) material.color.set(selectedPaintColor);
      paintMaterials.push({material, original});
    }
  });
  isolateRimMaterials(timeVariantRoot);
  isolateReflectiveDetails(timeVariantRoot);
  syncRimEditor?.(selectedWheelOption);
  tireParallax.apply(timeVariantRoot);
  brightenCabinSurfaces(timeVariantRoot);
  applyModelWireframe();
  syncStudioPaint();
}
function applyTimeVariant() {
  timeVariants?.apply(timeOfDay);
  wheelVariantController?.apply(selectedWheelOption);
  if (timeVariants) refreshTimePaintMaterials();
  applyGlbEmissiveIntensity();
  updateDynamicCrestMetalness();
}
let groundMaterial = null;
// Floor settings: used both at model load and when switching Day/Night.
const groundSettings = {
  day: { color: "#d7dddf", roughness: 0.03 },
  night: { color: "#9b9b9b", roughness: 0.8 },
};
function applyGroundAppearance() {
  if (!groundMaterial) return;
  const settings = backgroundMode === "studio" && timeOfDay === "night"
    ? { color: "#292c32", roughness: 0.78 }
    : groundSettings[timeOfDay === "night" ? "night" : "day"];
  groundMaterial.color.set(settings.color);
  groundMaterial.roughness = settings.roughness;

}
// Live testing; edit groundSettings above to retain values after a reload.
window.setGroundAppearance = (changes = {}, mode = timeOfDay) => {
  if (mode !== "day" && mode !== "night") throw new Error("Use day or night.");
  const settings = groundSettings[mode];
  if (changes.color !== undefined) {
    if (typeof changes.color !== "string" || !/^#[0-9a-f]{6}$/i.test(changes.color)) {
      throw new Error("Use a six-digit hex color, such as #252525.");
    }
    settings.color = changes.color;
  }
  if (Number.isFinite(changes.roughness)) {
    settings.roughness = Math.max(0, Math.min(1, changes.roughness));
  }
  applyGroundAppearance();
  return { ...settings };
};
let paintMaterials = [];
let overview = null;
let transition = null;
let presets = {};
// Footprint width, footprint height, opacity, and fraction used for edge fade.
const tireContactSettings = new THREE.Vector4(1, 1, 0.97, 0.57);
let contactShadowPlane = null;
let baseShadowPlane = null;
let framingBounds = null;
let autoFrame = true;
// Fraction of the viewer available to full-car preset framing.
const framingFill = 1.9;
const bottomFramePadding = 5;
// Mobile has a narrow canvas plus controls overlaying the rendered scene.
// Keep desktop framing unchanged; fit mobile presets into the unobstructed area.
const mobileFrameMaxWidth = 767;
const mobileFrameFill = 1.15; // Tighter mobile framing, matching the preferred full-car view.
const mobileTopReservePx = 92;
const mobileBottomReservePx = 132;
const fullCarZoomRatio = 0.7; // Allow 10% closer than the fitted preset.
let closeupMinDistance = 0.1;
let navigationInterior = false;
const interiorRotationSettings = { horizontalDegrees: 20, verticalDegrees: 10, speedMultiplier: 0.25, softZoneFraction: 0.4, minimumSpeed: 0.04 };
let interiorRotationBounds = null;
// Slow only movement toward a nearby limit; moving away stays responsive.
function interiorEdgeFactor(remaining, halfRange) {
  const zone = halfRange * interiorRotationSettings.softZoneFraction;
  const t = Math.max(0, Math.min(1, remaining / Math.max(zone, 1e-6)));
  const ease = t * t * (3 - 2 * t);
  return interiorRotationSettings.minimumSpeed + (1 - interiorRotationSettings.minimumSpeed) * ease;
}
function softenInteriorRotation(before, after) {
  const bounds = interiorRotationBounds;
  if (!bounds) return after;
  const delta = Math.atan2(Math.sin(after.theta - before.theta), Math.cos(after.theta - before.theta));
  if (Math.abs(delta) > 1e-10) {
    const raw = delta > 0 ? bounds.maxAzimuthAngle - before.theta : before.theta - bounds.minAzimuthAngle;
    let remaining = ((raw % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
    if (remaining > 2 * Math.PI - 1e-8) remaining = 0;
    after.theta = before.theta + delta * interiorEdgeFactor(remaining,
      THREE.MathUtils.degToRad(interiorRotationSettings.horizontalDegrees));
  }
  const verticalDelta = after.phi - before.phi;
  if (Math.abs(verticalDelta) > 1e-10) {
    const remaining = verticalDelta > 0 ? bounds.maxPolarAngle - before.phi : before.phi - bounds.minPolarAngle;
    after.phi = before.phi + verticalDelta * interiorEdgeFactor(remaining,
      THREE.MathUtils.degToRad(interiorRotationSettings.verticalDegrees));
  }
  return after;
}
function applyInteriorRotationLimits(orbit) {
  if (!interiorRotationBounds) return;
  Object.assign(orbit, interiorRotationBounds);
}
let exteriorMaxDistance = Infinity;
// Zoom distance relative to each interior preset's camera-to-target distance.
const interiorZoomLimits = { minRatio: 0.8, maxRatio: 1.1 };
const interiorZoomSpeedMultiplier = 0.5; // Half the exterior zoom speed.
const interiorPresets = {
  "Dashboard": {
    "position": [
      -0.006235648484242179,
      0.41820563528787347,
      -0.600186977961745
    ],
    "target": [
      -0.0015427916787213124,
      -0.09814037780798332,
      0.7135536370951556
    ],
    "fov": 50,
    "interior": true
  },
  "Front Seats": {
    "position": [
      0.4905623024777581,
      0.357882729616592,
      0.29700445234288975
    ],
    "target": [
      -0.2174849227610884,
      -0.09814037780798317,
      -0.7109732181110985
    ],
    "fov": 50,
    "interior": true
  },
  "Back Seats": {
    "position": [
      0.4177031713576298,
      0.26266604104892577,
      -0.8492217672581995
    ],
    "target": [
      -0.3788262806028835,
      -0.09814037780798357,
      -0.5316741718529071
    ],
    "fov": 50,
    "interior": true
  }
};

const tireViewNavigation = {
  rotationRangeDegrees: 52,
  rotationResistance: 2.5,
  rotationOvershootDegrees: 12,
  rotationReturnDuration: 240,
  minZoomRatio: 0.72,
  maxZoomRatio: 1.4,
};
let tireOrbitBoundary = null;

function setNavigationLimits(view = capture()) {
  navigationInterior = Boolean(view.interior);
  const tire = activeView === "Tire" && !navigationInterior;
  const panInTireView = tire && tireViewPanEnabled;
  controls.enableRotate = true;
  controls.enablePan = panInTireView;
  controls.screenSpacePanning = panInTireView;
  if (!tire) tireOrbitBoundary?.clear();
  const distance = new THREE.Vector3(...view.position)
    .distanceTo(new THREE.Vector3(...view.target));
  if (navigationInterior) {
    const offset = new THREE.Vector3(...view.position).sub(new THREE.Vector3(...view.target));
    const spherical = new THREE.Spherical().setFromVector3(offset);
    const horizontal = THREE.MathUtils.degToRad(interiorRotationSettings.horizontalDegrees);
    const vertical = THREE.MathUtils.degToRad(interiorRotationSettings.verticalDegrees);
    const wrap = angle => Math.atan2(Math.sin(angle), Math.cos(angle));
    interiorRotationBounds = {
      minAzimuthAngle: wrap(spherical.theta - horizontal),
      maxAzimuthAngle: wrap(spherical.theta + horizontal),
      minPolarAngle: Math.max(0.01, spherical.phi - vertical),
      maxPolarAngle: Math.min(Math.PI - 0.01, spherical.phi + vertical),
    };
    applyInteriorRotationLimits(controls);
    controls.minDistance = Math.max(camera.near * 2, distance * interiorZoomLimits.minRatio);
    controls.maxDistance = Math.max(controls.minDistance, distance * interiorZoomLimits.maxRatio);
    return;
  }
  interiorRotationBounds = null;
  controls.minAzimuthAngle = -Infinity;
  controls.maxAzimuthAngle = Infinity;
  controls.minPolarAngle = 0;
  controls.maxPolarAngle = Math.PI;
  if (tire) {
    const offset = new THREE.Vector3(...view.position).sub(new THREE.Vector3(...view.target));
    tireOrbitBoundary?.setCenter(new THREE.Spherical().setFromVector3(offset).theta);
    controls.minDistance = Math.max(camera.near * 2, distance * tireViewNavigation.minZoomRatio);
    controls.maxDistance = Math.max(
      controls.minDistance,
      distance * tireViewNavigation.maxZoomRatio,
    );
    return;
  }
  controls.maxDistance = exteriorMaxDistance;
  controls.minDistance = Math.max(
    closeupMinDistance,
    distance * (activeView === "Top" ? 0.35 : fullCarZoomRatio)
  );
}


function fitView(view, aspect = camera.aspect) {
  if (!framingBounds || !view || view.interior) return view;
  // Keep the saved Top composition on desktop; still fit narrow mobile screens.
  if (view.preserveDesktopFraming && viewer.clientWidth > mobileFrameMaxWidth) return view;
  const target = new THREE.Vector3(...view.target);
  const position = new THREE.Vector3(...view.position);
  const backward = position.clone().sub(target).normalize();
  const basis = new THREE.Matrix4().lookAt(position, target, camera.up);
  const right = new THREE.Vector3().setFromMatrixColumn(basis, 0);
  const up = new THREE.Vector3().setFromMatrixColumn(basis, 1);
  const mobile = viewer.clientWidth <= mobileFrameMaxWidth;
  const fill = mobile
    ? (view.mobileFill ?? mobileFrameFill)
    : (view.fill ?? framingFill);
  const tanHalfY = Math.tan(THREE.MathUtils.degToRad(view.fov) / 2);
  const tanY = tanHalfY * fill;
  const tanX = tanY * aspect;
  const height = Math.max(viewer.clientHeight, 1);
  const topReserve = mobile ? Math.min(mobileTopReservePx, height * 0.2) : 0;
  const bottomReserve = mobile ? Math.min(mobileBottomReservePx, height * 0.25) : bottomFramePadding;
  // Convert the unobstructed canvas edges to angular limits. These limits
  // account for perspective and prevent the overlay from covering the car.
  const topTan = tanY * Math.max(0.15, 1 - 2 * topReserve / height);
  const bottomTan = tanY * Math.max(0.15, 1 - 2 * bottomReserve / height);
  let distance = mobile || view.fitToBounds
    ? camera.near * 2
    : position.distanceTo(target);
  for (const x of [framingBounds.min.x, framingBounds.max.x]) {
    for (const y of [framingBounds.min.y, framingBounds.max.y]) {
      for (const z of [framingBounds.min.z, framingBounds.max.z]) {
        const offset = new THREE.Vector3(x, y, z).sub(target);
        const depthOffset = offset.dot(backward);
        const verticalOffset = offset.dot(up);
        distance = Math.max(
          distance,
          depthOffset + Math.abs(offset.dot(right)) / Math.max(tanX, 1e-6),
          depthOffset + (verticalOffset >= 0 ? verticalOffset / topTan : -verticalOffset / bottomTan),
          depthOffset + camera.near * 2,
        );
      }
    }
  }
  return {
    ...view,
    position: target.clone().addScaledVector(backward, distance).toArray(),
  };
}

function centeredTireView(view) {
  if (activeView !== "Tire" || view.interior || view.preserveTarget) return view;
  const center = framingBounds
    ? framingBounds.getCenter(new THREE.Vector3()).toArray() : [0, 0, 0];
  const target = new THREE.Vector3(...center);
  const offset = new THREE.Vector3(...view.position).sub(target);
  const spherical = new THREE.Spherical().setFromVector3(offset);
  // Match the resting elastic-orbit limit before creating the transition.
  spherical.phi = Math.min(spherical.phi,
    THREE.MathUtils.degToRad(elasticOrbitSettings.startAngle));
  const position = target.clone().add(new THREE.Vector3().setFromSpherical(spherical));
  return { ...view, position: position.toArray(), target: center };
}

function applyView(view) {
  view = centeredTireView(view);
  setNavigationLimits(view);
  camera.position.fromArray(view.position);
  controls.target.fromArray(view.target);
  camera.fov = view.fov;
  camera.updateProjectionMatrix();
  controls.update();
}

// Scene
const scene = new THREE.Scene();
scene.background = new THREE.Color("#d7dddf");
scene.environmentIntensity = 0.5;
const lightHdrRotation = new THREE.Euler(0, Math.PI, 0);
const dynamicHdrRotation = new THREE.Euler(
  THREE.MathUtils.degToRad(HDR_TILT_DEFAULTS.x),
  Math.PI,
  THREE.MathUtils.degToRad(HDR_TILT_DEFAULTS.z),
);
function activeHdrRotation() {
  return backgroundMode === GREEN_STUDIO ? dynamicHdrRotation : lightHdrRotation;
}
function applyHdrRotation() {
  scene.environmentRotation.copy(activeHdrRotation());
  scene.backgroundRotation.copy(activeHdrRotation());
}
applyHdrRotation();

// Camera
const camera = new THREE.PerspectiveCamera(
  50,
  viewer.clientWidth / viewer.clientHeight,
  0.01,
  100,
);

camera.position.set(5, 3, 5);

// Renderer
const touchDevice = window.matchMedia("(pointer: coarse)").matches;
function createRenderer() {
  try {
    return new THREE.WebGLRenderer({
      antialias: true,
      preserveDrawingBuffer: true, // Allows reliable PNG capture after composer.render().
    });
  } catch (error) {
    loadingScreen.error("3D graphics are unavailable. Close other tabs and retry, or open this page in a browser with WebGL 2.");
    throw error;
  }
}
const renderer = createRenderer();

renderer.setSize(viewer.clientWidth, viewer.clientHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.25;

renderer.shadowMap.enabled = true;
// PCFSoftShadowMap is removed in recent Three.js releases and falls back to
// PCF, which can produce inconsistent ground sampling in extreme camera angles.
renderer.shadowMap.type = THREE.PCFShadowMap;
// Refresh shadow maps during normal rendering to avoid stale shadows.
renderer.shadowMap.autoUpdate = true;
renderer.shadowMap.needsUpdate = true;

viewer.prepend(renderer.domElement);

let reflectionOrbEnabled = false;
let reflectionOrbScene = null;
let reflectionOrbCamera = null;
let reflectionOrb = null;
let reflectionMapScene = null;
let reflectionMapCamera = null;
let reflectionMap = null;
let reflectionMapSource = null;
let reflectionMapTexture = null;
let reflectionOrbVisibilityHandler = null;
if (import.meta.env.DEV) {
  reflectionOrbScene = new THREE.Scene();
  reflectionOrbScene.environment = scene.environment;
  reflectionOrbCamera = new THREE.PerspectiveCamera(35, 1, 0.1, 10);
  reflectionOrbCamera.position.z = 1.75;
  reflectionOrb = new THREE.Mesh(
    new THREE.SphereGeometry(0.5, 48, 32),
    new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 1, roughness: 0.12 }),
  );
  reflectionOrbScene.add(reflectionOrb);
  reflectionMapScene = new THREE.Scene();
  reflectionMapCamera = new THREE.OrthographicCamera(-1, 1, 0.5, -0.5, 0.1, 10);
  reflectionMapCamera.position.z = 2;
  reflectionMapScene.add(new THREE.Mesh(
    new THREE.PlaneGeometry(2, 1),
    new THREE.MeshBasicMaterial({ color: "#22282a" }),
  ));
  reflectionMap = new THREE.Mesh(
    new THREE.PlaneGeometry(1.94, 0.94),
    new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }),
  );
  reflectionMap.position.z = 0.01;
  reflectionMapScene.add(reflectionMap);
  reflectionOrbVisibilityHandler = (event) => {
    reflectionOrbEnabled = Boolean(event.detail);
  };
  window.addEventListener("porsche-admin-visibility", reflectionOrbVisibilityHandler);
}

// Depth of field fades in near the car in any camera view.
// Antialiasing for views that use postprocessing.
const renderTarget = new THREE.WebGLRenderTarget(
  viewer.clientWidth,
  viewer.clientHeight,
  {
    type: THREE.HalfFloatType,
    samples: 8,
  },
);

const composer = new EffectComposer(renderer, renderTarget);
composer.setPixelRatio(renderer.getPixelRatio());
composer.setSize(viewer.clientWidth, viewer.clientHeight);
composer.addPass(new RenderPass(scene, camera));

// Temporary screen-space ambient occlusion until baked AO maps are available.
// GTAO runs after the beauty render and before depth of field / bloom.
const gtao = new GTAOPass(scene, camera, viewer.clientWidth, viewer.clientHeight);
const globalAOSettings = {
  enabled: true,
  radius: 0.2,
  intensity: 0.65,
};
gtao.enabled = globalAOSettings.enabled;
gtao.output = GTAOPass.OUTPUT.Default;
gtao.updateGtaoMaterial({ radius: globalAOSettings.radius });
gtao.blendIntensity = globalAOSettings.intensity;
composer.addPass(gtao);

// Optional console controls: setGlobalAO({ enabled: false }) or
// setGlobalAO({ radius: 0.15, intensity: 0.5 }).
window.setGlobalAO = (changes = {}) => {
  if (typeof changes.enabled === "boolean") {
    globalAOSettings.enabled = changes.enabled;
    gtao.enabled = changes.enabled;
  }
  if (typeof changes.radius === "number" && Number.isFinite(changes.radius)) {
    globalAOSettings.radius = THREE.MathUtils.clamp(changes.radius, 0.01, 2);
    gtao.updateGtaoMaterial({ radius: globalAOSettings.radius });
  }
  if (typeof changes.intensity === "number" && Number.isFinite(changes.intensity)) {
    globalAOSettings.intensity = THREE.MathUtils.clamp(changes.intensity, 0, 2);
    gtao.blendIntensity = globalAOSettings.intensity;
  }
  return { ...globalAOSettings };
};

const bokeh = new BokehPass(scene, camera, {
  focus: 0.96,
  aperture: 0.003,
  maxblur: 0.008,
});

// On phones, sample the depth pass at screen center instead of repeatedly
// raycasting the entire car. Keep the focus uniform for manual focus, the
// tire crest, and the orbit target when the center ray misses the car.
if (touchDevice) {
  bokeh.uniforms.centerFocus = { value: false };
  const material = bokeh.materialBokeh;
  material.fragmentShader = material.fragmentShader
    .replace("uniform float focus;", "uniform float focus; uniform bool centerFocus;")
    .replace("float factor = ( focus + viewZ );", `
      float focusDistance = focus;
      if (centerFocus) {
        float centerDepth = getDepth(vec2(0.5));
        if (centerDepth < 1.0) focusDistance = -getViewZ(centerDepth);
      }
      float factor = focusDistance + viewZ;`);
}

// Bokeh renders the scene again using a depth-only material.
// Preserve the lighting shadow maps during that auxiliary render, and keep
// the transparent contact-shadow overlay out of the depth buffer. Its color
// is already included by RenderPass; the ground supplies the floor depth.
const renderBokeh = bokeh.render.bind(bokeh);
bokeh.render = (renderer, writeBuffer, readBuffer, ...args) => {
  const autoUpdate = renderer.shadowMap.autoUpdate;
  const needsUpdate = renderer.shadowMap.needsUpdate;
  const contactVisible = contactShadowPlane?.visible;
  const baseVisible = baseShadowPlane?.visible;
  const overrideMaterial = scene.overrideMaterial;

  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = false;
  if (contactShadowPlane) contactShadowPlane.visible = false;
  if (baseShadowPlane) baseShadowPlane.visible = false;

  try {
    renderBokeh(renderer, writeBuffer, readBuffer, ...args);
  } finally {
    renderer.shadowMap.autoUpdate = autoUpdate;
    renderer.shadowMap.needsUpdate = needsUpdate;
    scene.overrideMaterial = overrideMaterial;
    if (contactShadowPlane) contactShadowPlane.visible = contactVisible;
    if (baseShadowPlane) baseShadowPlane.visible = baseVisible;
  }
};

composer.addPass(bokeh);
// HDR bloom must run before OutputPass tone mapping. It does not alter materials.
// Reuse the beauty render: no extra render of the car or material swapping.
// Reduce bloom buffer dimensions relative to the standard UnrealBloomPass.
// Bright reflections can also bloom; this is brightness-based, not material-based.
class LightweightBloomPass extends UnrealBloomPass {
  setSize(width, height) {
    super.setSize(Math.max(1, Math.round(width * 0.5)),
                  Math.max(1, Math.round(height * 0.5)));
  }
}
const headlightBloomSettings = {
  enabled: true,
  strength: 0.22,
  radius: 0.25,
  threshold: 1.5,
};
const headlightBloom = new LightweightBloomPass(
  new THREE.Vector2(1, 1), headlightBloomSettings.strength,
  headlightBloomSettings.radius, headlightBloomSettings.threshold
);
headlightBloom.enabled = timeOfDay === "night" && headlightBloomSettings.enabled;
composer.addPass(headlightBloom);
composer.addPass(new OutputPass());
// Live tuning in the browser console, e.g. setHeadlightBloom({ strength: 0.15 }).
window.setHeadlightBloom = (changes = {}) => {
  if (typeof changes.enabled === "boolean") headlightBloomSettings.enabled = changes.enabled;
  for (const key of ["strength", "radius", "threshold"]) {
    const value = changes[key];
    if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
      headlightBloomSettings[key] = key === "radius" ? Math.min(value, 1) : value;
    }
    headlightBloom[key] = headlightBloomSettings[key];
  }
  headlightBloom.enabled = timeOfDay === "night" && headlightBloomSettings.enabled;
  return { ...headlightBloomSettings };
};

let activeView = "Overview";
const overviewTitle = createOverviewTitle();
scene.add(overviewTitle);
let titleOpacity = 1;
let titleDismissed = false;
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

function updateOverviewTitle(delta) {
  if (!presets.Overview) return;
  const show = activeView === "Overview" && !titleDismissed && !transition;
  const step = reducedMotion.matches ? 1 : delta / 0.2;
  titleOpacity = THREE.MathUtils.clamp(titleOpacity + (show ? step : -step), 0, 1);
  overviewTitle.visible = titleOpacity > 0;
  viewer.classList.toggle("showing-overview-title", overviewTitle.visible);
  if (!overviewTitle.visible) return;

  // Place the lettering beyond the car while keeping the composition screen-relative.
  const depth = camera.position.length() + 4;
  const height = 2 * depth * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const scale = height * Math.min(0.27, camera.aspect * 0.17);
  overviewTitle.scale.setScalar(scale);
  overviewTitle.quaternion.copy(camera.quaternion);
  overviewTitle.position.copy(camera.position);
  overviewTitle.translateZ(-depth);
  // Leave room for the camera and overlay buttons on narrow screens.
  const top = viewer.clientWidth < 520 ? Math.max(0.07, 50 / viewer.clientHeight) : 0.07;
  overviewTitle.translateY(height * (0.5 - top) - scale / 2);
  overviewTitle.material.opacity = (backgroundMode === "studio" ? 0.65 : 0.15) * titleOpacity;
}
let tireViewPanEnabled = false;

const dofSettings = {
  enabled: true,
  autoFocus: true,
  nearDistance: 1.5, // Full effect this far from the car bounds.
  farDistance: 5.0, // No blur beyond this distance.
  focus: 0.96,
  aperture: 0.003,
  maxblur: 0.008,
};

let dofModel = null;
let tireCrestFocusMesh = null;
const tireCrestFocusPoint = new THREE.Vector3();
let hasTireCrestFocusPoint = false;
let dofAmount = 0;
let dofFocusTarget = dofSettings.focus;
let dofLastTime = performance.now();
let dofLastFocusTime = -Infinity;
let dofNeedsRefocus = true;
const dofRay = new THREE.Raycaster();
const dofCenter = new THREE.Vector2(0, 0);
const dofPoint = new THREE.Vector3();
const dofHits = [];
const transitionTargetFrom = new THREE.Vector3();
const transitionTargetTo = new THREE.Vector3();

function updateDistanceDof(now) {
  const dt = Math.min((now - dofLastTime) / 1000, 0.1);
  dofLastTime = now;
  if (transition) {
    dofAmount = 0;
    dofNeedsRefocus = true;
    dofLastFocusTime = -Infinity;
    bokeh.enabled = false;
    bokeh.uniforms.aperture.value = 0;
    bokeh.uniforms.maxblur.value = 0;
    return;
  }
  const tireView = activeView === "Tire";
  const focusOnCrest = tireView && hasTireCrestFocusPoint;
  if (touchDevice) bokeh.uniforms.centerFocus.value = dofSettings.autoFocus && !focusOnCrest;
  const distance = framingBounds ? framingBounds.distanceToPoint(camera.position) : Infinity;
  const strength = dofSettings.enabled && framingBounds
    ? 1 - THREE.MathUtils.smoothstep(distance, dofSettings.nearDistance, dofSettings.farDistance)
    : 0;
  const blend = 1 - Math.exp(-dt / 0.22);
  dofAmount += (strength - dofAmount) * blend;
  if (dofSettings.autoFocus && dofModel
    && (dofNeedsRefocus || (dofAmount > 0.001 && (tireView || now - dofLastFocusTime > 120)))) {
    camera.updateMatrixWorld();
    let focusPoint;
    if (focusOnCrest) {
      focusPoint = tireCrestFocusPoint;
    } else if (touchDevice) {
      focusPoint = controls.target;
    } else {
      dofHits.length = 0;
      dofRay.setFromCamera(dofCenter, camera);
      dofRay.intersectObject(tireView && tireCrestFocusMesh
        ? tireCrestFocusMesh : dofModel, true, dofHits);
      const hit = dofHits.find((entry) => {
        for (let object = entry.object; object; object = object.parent) {
          if (!object.visible) return false;
        }
        return true;
      });
      focusPoint = hit?.point ?? controls.target;
      dofHits.length = 0;
    }
    dofPoint.copy(focusPoint).applyMatrix4(camera.matrixWorldInverse);
    dofFocusTarget = Math.max(camera.near, -dofPoint.z);
    dofLastFocusTime = now;
  }
  if (!dofSettings.autoFocus) dofFocusTarget = dofSettings.focus;
  if (dofNeedsRefocus) {
    bokeh.uniforms.focus.value = dofFocusTarget;
    dofNeedsRefocus = false;
    dofAmount = 0;
  } else {
    bokeh.uniforms.focus.value += (dofFocusTarget - bokeh.uniforms.focus.value)
      * (tireView ? 1 : blend);
  }
  bokeh.uniforms.aperture.value = dofSettings.aperture * dofAmount;
  bokeh.uniforms.maxblur.value = Math.min(
    dofSettings.maxblur * (tireView ? 3.75 : 1),
    0.03,
  ) * dofAmount;
  bokeh.enabled = dofAmount > 0.001;
}

// HDR environment — add filenames here when you add more HDRs to public/hdri.
const hdriFiles = ["studio.hdr", "studio_01.hdr", "studio_02.hdr", "studio_03.hdr", "studio_04.hdr", "studio_05.hdr"];
const hdriStorageKey = "porsche-configurator-hdri";
const hdriLoader = new HDRLoader();
let hdriRequest = 0;
let activeHdri = "";

const hdriLabel = document.createElement("label");
hdriLabel.textContent = "HDR environment";
const hdriSelect = document.createElement("select");
hdriSelect.id = "hdri-select";
hdriLabel.htmlFor = hdriSelect.id;
for (const filename of hdriFiles) {
  const option = document.createElement("option");
  option.value = filename;
  option.textContent = filename === "studio.hdr"
    ? "Original studio"
    : filename.replace(/\.hdr$/i, "").replace("studio_", "Studio ");
  hdriSelect.append(option);
}
hdriLabel.append(hdriSelect);
const hdriMessage = document.createElement("small");
hdriMessage.setAttribute("role", "status");
hdriMessage.style.display = "block";
hdriMessage.style.marginTop = "4px";
hdriLabel.append(hdriMessage);
// Keep environment selection beside the camera developer settings.
const hdriControls = document.querySelector("#dev-panel .dev-content");
const performanceOverlay = import.meta.env.DEV ? createPerformanceOverlay(viewer, hdriControls) : null;
hdriLabel.style.gridColumn = "1 / -1";
if (hdriControls) hdriControls.insertBefore(hdriLabel, document.querySelector("#dev-fine-adjustments"));

// HDR tilt trial: keep the existing horizontal rotation control.
const hdrTiltControls = [];
for (const [axis, title] of [["x", "HDR tilt X"], ["z", "HDR tilt Z"]]) {
  const label = document.createElement("label");
  label.style.gridColumn = "1 / -1";
  const caption = document.createElement("span");
  const slider = document.createElement("input");
  slider.type = "range";
  slider.min = "-180";
  slider.max = "180";
  slider.step = "1";
  slider.value = String(HDR_TILT_DEFAULTS[axis]);
  slider.id = `hdr-tilt-${axis}`;
  slider.style.width = "100%";
  label.htmlFor = slider.id;
  const updateCaption = () => { caption.textContent = `${title}: ${slider.value}°`; };
  updateCaption();
  slider.addEventListener("input", () => {
    activeHdrRotation()[axis] = THREE.MathUtils.degToRad(Number(slider.value));
    applyHdrRotation();
    updateCaption();
  });
  // Rebuild symmetric HDR reflections once on release, not throughout dragging.
  slider.addEventListener("change", refreshActiveHdrLighting);
  label.append(caption, slider);
  hdriControls.insertBefore(label, document.querySelector("#dev-fine-adjustments"));
  hdrTiltControls.push({ axis, slider, updateCaption });
}
const resetHdrTilt = document.createElement("button");
resetHdrTilt.type = "button";
resetHdrTilt.textContent = "Reset HDR tilt";
function refreshActiveHdrLighting() {
  if (backgroundMode === GREEN_STUDIO) {
    queueDynamicHdrMarkUpdate();
    queueDynamicHdrProbeRefresh();
  } else {
    refreshLightStudioPanoramas();
  }
}
function syncHdrRotationControls() {
  const rotation = activeHdrRotation();
  for (const { axis, slider, updateCaption } of hdrTiltControls) {
    slider.value = String(Math.round(THREE.MathUtils.radToDeg(rotation[axis])));
    updateCaption();
  }
  const yaw = Math.round(THREE.MathUtils.radToDeg(rotation.y));
  document.querySelector("#rotation").value = String(yaw);
  document.querySelector("#rotation-value").textContent = `${yaw}°`;
}
resetHdrTilt.addEventListener("click", () => {
  const defaults = backgroundMode === GREEN_STUDIO ? HDR_TILT_DEFAULTS : { x: 0, z: 0 };
  const rotation = activeHdrRotation();
  rotation.x = THREE.MathUtils.degToRad(defaults.x);
  rotation.z = THREE.MathUtils.degToRad(defaults.z);
  applyHdrRotation();
  syncHdrRotationControls();
  refreshActiveHdrLighting();
});
hdriControls.insertBefore(resetHdrTilt, document.querySelector("#dev-fine-adjustments"));

const wireframeToggle = document.createElement("button");
wireframeToggle.type = "button";
wireframeToggle.id = "wireframe-toggle";
wireframeToggle.textContent = "Wireframe: Off";
wireframeToggle.setAttribute("aria-pressed", "false");
wireframeToggle.addEventListener("click", () => {
  wireframeEnabled = !wireframeEnabled;
  applyModelWireframe();
  wireframeToggle.textContent = `Wireframe: ${wireframeEnabled ? "On" : "Off"}`;
  wireframeToggle.setAttribute("aria-pressed", String(wireframeEnabled));
});
hdriControls.insertBefore(wireframeToggle, document.querySelector("#dev-fine-adjustments"));

const dynamicHdrMarkEditor = document.createElement("details");
dynamicHdrMarkEditor.className = "scene-advanced";
dynamicHdrMarkEditor.id = "dynamic-hdr-mark-editor";
const dynamicHdrMarkSummary = document.createElement("summary");
dynamicHdrMarkSummary.textContent = "Dynamic HDR editor";
dynamicHdrMarkEditor.append(dynamicHdrMarkSummary);
const dynamicHdrMarkGrid = document.createElement("div");
dynamicHdrMarkGrid.className = "scene-sliders";
dynamicHdrMarkGrid.style.gridTemplateColumns = "minmax(0, 1fr)";
const dynamicHdrMarkSelectLabel = document.createElement("label");
dynamicHdrMarkSelectLabel.textContent = "Feature";
const dynamicHdrMarkSelect = document.createElement("select");
dynamicHdrMarkSelect.id = "dynamic-hdr-mark-feature";
dynamicHdrMarkSelect.style.width = "100%";
const dynamicHdrMarkNames = {
  topBand: "White · Top band",
  bottomBand: "White · Bottom band",
  leftPanel: "Gray · Left panel",
  rightPanel: "Gray · Right panel",
  whiteInset: "White · Left inset",
  leftEdge: "Black · Left edge",
  leftPanelEnd: "Black · Left panel end",
  firstStand: "Black · Stand 1",
  secondStand: "Black · Stand 2",
  thirdStand: "Black · Stand 3",
  fourthStand: "Black · Stand 4",
  rightUpper: "Black · Right upper mark",
  rightLower: "Black · Right lower mark",
};
for (const [key, name] of Object.entries(dynamicHdrMarkNames)) {
  const option = document.createElement("option");
  option.value = key;
  option.textContent = name;
  dynamicHdrMarkSelect.append(option);
}
dynamicHdrMarkSelectLabel.append(dynamicHdrMarkSelect);
dynamicHdrMarkGrid.append(dynamicHdrMarkSelectLabel);
const dynamicHdrMarkControls = new Map();
const dynamicHdrMarkFields = [
  { key: "overallBlur", label: "Overall blur", min: 0, max: 1, step: 0.01, overall: true },
  { key: "u", label: "Panorama U", min: 0, max: 1, step: 0.001 },
  { key: "v", label: "Panorama V", min: 0, max: 1, step: 0.001 },
  { key: "width", label: "Width", min: 0.001, max: 0.15, step: 0.001 },
  { key: "height", label: "Height", min: 0.01, max: 0.45, step: 0.005 },
  { key: "value", label: "Value", min: 0, max: 6, step: 0.005 },
  { key: "strength", label: "Strength", min: 0, max: 1, step: 0.01 },
  { key: "blur", label: "Blur", min: 0, max: 1, step: 0.01 },
];
let dynamicHdrMarkUpdateFrame = 0;
let dynamicHdrMarkSaveTimer = null;
let dynamicHdrProbeRefreshTimer = null;
const dynamicHdrMarkStatus = document.createElement("small");
dynamicHdrMarkStatus.id = "dynamic-hdr-mark-status";
dynamicHdrMarkStatus.setAttribute("role", "status");
dynamicHdrMarkStatus.setAttribute("aria-live", "polite");
dynamicHdrMarkStatus.textContent = "Edits save in this browser.";
function formatDynamicHdrMarkValue(key, value) {
  return key === "strength" || key === "blur" || key === "overallBlur"
    ? `${Math.round(value * 100)}%`
    : value.toFixed(3);
}
function syncDynamicHdrMarkControls() {
  const name = dynamicHdrMarkSelect.value;
  const mark = dynamicHdrMarks[name];
  for (const { key, overall, slider, output } of dynamicHdrMarkControls.values()) {
    if (overall) {
      slider.value = String(dynamicHdrMarks[key]);
      output.textContent = formatDynamicHdrMarkValue(key, dynamicHdrMarks[key]);
      continue;
    }
    const { min, max } = getDynamicHdrMarkBounds(name, key);
    slider.min = String(min);
    slider.max = String(max);
    slider.value = String(mark[key]);
    output.textContent = formatDynamicHdrMarkValue(key, mark[key]);
  }
}
function saveDynamicHdrMarkEdits() {
  if (dynamicHdrMarkSaveTimer !== null) {
    clearTimeout(dynamicHdrMarkSaveTimer);
    dynamicHdrMarkSaveTimer = null;
  }
  try {
    localStorage.setItem(dynamicHdrMarksStorageKey, JSON.stringify(dynamicHdrMarks));
    dynamicHdrMarkStatus.textContent = "Saved in this browser.";
  } catch (error) {
    console.warn("Could not save Dynamic HDR mark edits.", error);
    dynamicHdrMarkStatus.textContent = "Could not save edits in this browser.";
  }
}
function queueDynamicHdrMarkSave() {
  if (dynamicHdrMarkSaveTimer !== null) clearTimeout(dynamicHdrMarkSaveTimer);
  dynamicHdrMarkSaveTimer = setTimeout(saveDynamicHdrMarkEdits, 300);
}
function queueDynamicHdrMarkUpdate() {
  if (dynamicHdrMarkUpdateFrame) return;
  dynamicHdrMarkUpdateFrame = requestAnimationFrame(() => {
    dynamicHdrMarkUpdateFrame = 0;
    greenStudio?.setLightingMarks(dynamicHdrMarks, dynamicHdrRotation);
    if (reflectionMapTexture && scene.environment === greenStudio?.lighting) {
      reflectionMapTexture.needsUpdate = true;
    }
  });
}
function queueDynamicHdrProbeRefresh() {
  if (dynamicHdrProbeRefreshTimer !== null) clearTimeout(dynamicHdrProbeRefreshTimer);
  dynamicHdrProbeRefreshTimer = setTimeout(() => {
    dynamicHdrProbeRefreshTimer = null;
    if (backgroundMode === GREEN_STUDIO) localReflections?.refresh();
  }, 100);
}
for (const field of dynamicHdrMarkFields) {
  const label = document.createElement("label");
  const caption = document.createElement("span");
  caption.textContent = field.label;
  const output = document.createElement("output");
  const slider = document.createElement("input");
  slider.type = "range";
  slider.id = `dynamic-hdr-mark-${field.key}`;
  slider.min = String(field.min);
  slider.max = String(field.max);
  slider.step = String(field.step);
  slider.style.width = "100%";
  label.htmlFor = slider.id;
  label.append(caption, output, slider);
  dynamicHdrMarkGrid.append(label);
  dynamicHdrMarkControls.set(field.key, { ...field, slider, output });
  slider.addEventListener("input", () => {
    const value = Number(slider.value);
    if (!Number.isFinite(value)) {
      console.warn(`Ignored invalid Dynamic HDR ${field.label} value.`);
      return;
    }
    if (field.overall) dynamicHdrMarks[field.key] = value;
    else dynamicHdrMarks[dynamicHdrMarkSelect.value][field.key] = value;
    output.textContent = formatDynamicHdrMarkValue(field.key, value);
    dynamicHdrMarkStatus.textContent = "Unsaved edits…";
    queueDynamicHdrMarkUpdate();
    queueDynamicHdrMarkSave();
  });
  slider.addEventListener("change", () => {
    saveDynamicHdrMarkEdits();
    queueDynamicHdrProbeRefresh();
  });
}
dynamicHdrMarkSelect.addEventListener("change", syncDynamicHdrMarkControls);
syncDynamicHdrMarkControls();
dynamicHdrMarkGrid.append(dynamicHdrMarkStatus);
const resetDynamicHdrMark = document.createElement("button");
resetDynamicHdrMark.type = "button";
resetDynamicHdrMark.id = "reset-dynamic-hdr-mark";
resetDynamicHdrMark.textContent = "Reset selected mark";
resetDynamicHdrMark.addEventListener("click", () => {
  const key = dynamicHdrMarkSelect.value;
  dynamicHdrMarks[key] = { ...DYNAMIC_HDR_MARK_DEFAULTS[key] };
  syncDynamicHdrMarkControls();
  dynamicHdrMarkStatus.textContent = "Unsaved edits…";
  queueDynamicHdrMarkUpdate();
  saveDynamicHdrMarkEdits();
  queueDynamicHdrProbeRefresh();
});
const resetAllDynamicHdrMarks = document.createElement("button");
resetAllDynamicHdrMarks.type = "button";
resetAllDynamicHdrMarks.id = "reset-all-dynamic-hdr-marks";
resetAllDynamicHdrMarks.textContent = "Reset all marks";
resetAllDynamicHdrMarks.addEventListener("click", () => {
  dynamicHdrMarks = copyDefaultDynamicHdrMarks();
  syncDynamicHdrMarkControls();
  dynamicHdrMarkStatus.textContent = "Unsaved edits…";
  queueDynamicHdrMarkUpdate();
  saveDynamicHdrMarkEdits();
  queueDynamicHdrProbeRefresh();
});
dynamicHdrMarkGrid.append(resetDynamicHdrMark, resetAllDynamicHdrMarks);
dynamicHdrMarkEditor.append(dynamicHdrMarkGrid);
hdriControls.insertBefore(dynamicHdrMarkEditor, document.querySelector("#dev-fine-adjustments"));

const tireContactEditor = document.createElement("details");
tireContactEditor.id = "tire-contact-editor";
tireContactEditor.className = "scene-advanced";
const tireContactSummary = document.createElement("summary");
tireContactSummary.textContent = "Wheel contact shadows";
const tireContactSliders = document.createElement("div");
tireContactSliders.className = "scene-sliders";
for (const [axis, name, min, max] of [
  ["x", "Width", 0.25, 2.5],
  ["y", "Height", 0.25, 2.5],
  ["z", "Darkness", 0, 1],
  ["w", "Falloff", 0.01, 1],
]) {
  const label = document.createElement("label");
  label.textContent = name;
  const readout = document.createElement("output");
  const slider = document.createElement("input");
  slider.type = "range";
  slider.id = `tire-contact-${name.toLowerCase()}`;
  slider.min = String(min);
  slider.max = String(max);
  slider.step = "0.01";
  slider.value = String(tireContactSettings[axis]);
  label.htmlFor = slider.id;
  if (axis === "y") slider.title = "Shadow footprint length along the ground";
  readout.textContent = `${Math.round(tireContactSettings[axis] * 100)}%`;
  slider.addEventListener("input", () => {
    tireContactSettings[axis] = Number(slider.value);
    readout.textContent = `${Math.round(tireContactSettings[axis] * 100)}%`;
  });
  label.append(readout, slider);
  tireContactSliders.append(label);
}
tireContactEditor.append(tireContactSummary, tireContactSliders);
hdriControls.insertBefore(tireContactEditor, document.querySelector("#dev-fine-adjustments"));
const tireParallaxLabel = document.createElement("label");
const tireParallaxToggle = document.createElement("input");
tireParallaxToggle.type = "checkbox";
tireParallaxToggle.id = "tire-parallax-enabled";
tireParallaxToggle.checked = true;
tireParallaxLabel.append(tireParallaxToggle, " Tire parallax in Tire view");
hdriControls.insertBefore(tireParallaxLabel, document.querySelector("#dev-fine-adjustments"));

const cabinFillLabel = document.createElement("label");
cabinFillLabel.textContent = "Cabin fill";
const cabinFillOutput = document.createElement("output");
const cabinFillSlider = document.createElement("input");
cabinFillSlider.id = "cabin-fill";
cabinFillSlider.type = "range";
cabinFillSlider.min = "0";
cabinFillSlider.max = "1.5";
cabinFillSlider.step = "0.01";
cabinFillSlider.value = String(cabinFillAmount.value);
cabinFillOutput.textContent = `${Math.round(cabinFillAmount.value * 100)}%`;
cabinFillLabel.htmlFor = cabinFillSlider.id;
cabinFillSlider.addEventListener("input", () => {
  cabinFillAmount.value = Number(cabinFillSlider.value);
  cabinFillOutput.textContent = `${Math.round(cabinFillAmount.value * 100)}%`;
});
cabinFillLabel.append(cabinFillOutput, cabinFillSlider);
hdriControls.insertBefore(cabinFillLabel, document.querySelector("#dev-fine-adjustments"));

const originalEmissiveIntensities = new WeakMap();
const emissiveControls = document.createElement("div");
emissiveControls.innerHTML = `
  <label for="glb-emissive-intensity">GLB emissive intensity
    <output for="glb-emissive-intensity">100%</output>
    <input id="glb-emissive-intensity" type="range" min="0" max="5" step="0.01" value="1">
  </label>
  <button type="button">Reset emissive intensity</button>
`;
emissiveControls.hidden = true;
const emissiveSlider = emissiveControls.querySelector("input");
const emissiveOutput = emissiveControls.querySelector("output");

function applyGlbEmissiveIntensity() {
  if (!timeVariantRoot) return;
  const multiplier = emissiveSlider.valueAsNumber;
  let hasEmissiveMaterials = false;
  timeVariantRoot.traverse((object) => {
    if (!object.isMesh) return;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) {
      const color = material?.emissive;
      if (!color || !(color.r || color.g || color.b)) continue;
      hasEmissiveMaterials = true;
      if (!originalEmissiveIntensities.has(material)) {
        originalEmissiveIntensities.set(material, material.emissiveIntensity);
      }
      material.emissiveIntensity = originalEmissiveIntensities.get(material) * multiplier;
    }
  });
  emissiveControls.hidden = !hasEmissiveMaterials;
  emissiveOutput.textContent = `${Math.round(multiplier * 100)}%`;
}

emissiveSlider.addEventListener("input", applyGlbEmissiveIntensity);
emissiveControls.querySelector("button").addEventListener("click", () => {
  emissiveSlider.value = "1";
  applyGlbEmissiveIntensity();
});
hdriControls.insertBefore(emissiveControls, document.querySelector("#dev-fine-adjustments"));

const bloomThresholdLabel = document.createElement("label");
bloomThresholdLabel.htmlFor = "bloom-threshold";
bloomThresholdLabel.innerHTML = `
  Bloom threshold (Night)
  <output for="bloom-threshold"></output>
  <input id="bloom-threshold" type="range" min="0" max="5" step="0.05">
`;
const bloomThresholdSlider = bloomThresholdLabel.querySelector("input");
const bloomThresholdOutput = bloomThresholdLabel.querySelector("output");
bloomThresholdSlider.value = String(headlightBloomSettings.threshold);
bloomThresholdOutput.textContent = headlightBloomSettings.threshold.toFixed(2);
bloomThresholdSlider.addEventListener("input", () => {
  const { threshold } = window.setHeadlightBloom({ threshold: bloomThresholdSlider.valueAsNumber });
  bloomThresholdOutput.textContent = threshold.toFixed(2);
});
hdriControls.insertBefore(bloomThresholdLabel, document.querySelector("#dev-fine-adjustments"));

if (import.meta.env.DEV) {
  const label = document.createElement("label");
  label.htmlFor = "floor-reflection";
  label.innerHTML = `
    Floor reflection (Light)
    <output for="floor-reflection"></output>
    <input id="floor-reflection" type="range" min="0" max="100">
  `;
  const slider = label.querySelector("input");
  const output = label.querySelector("output");
  slider.value = String(Math.round(reflectionStrength * 100));
  output.value = `${slider.value}%`;
  slider.addEventListener("input", () => {
    output.value = `${slider.value}%`;
    reflectionStrength = slider.valueAsNumber / 100;
    syncFloorReflection();
  });
  bloomThresholdLabel.after(label);
}

let directionalLightScale = 0.5;
const directionalLightLabel = document.createElement("label");
directionalLightLabel.htmlFor = "directional-light-intensity";
directionalLightLabel.innerHTML = `
  Studio directional lights
  <output for="directional-light-intensity">50%</output>
  <input id="directional-light-intensity" type="range" min="0" max="1" step="0.01" value="0.5">
`;
const directionalLightSlider = directionalLightLabel.querySelector("input");
const directionalLightOutput = directionalLightLabel.querySelector("output");
directionalLightSlider.addEventListener("input", () => {
  directionalLightScale = directionalLightSlider.valueAsNumber;
  updateStudioDirectionalLights();
});
hdriControls.insertBefore(directionalLightLabel, document.querySelector("#dev-fine-adjustments"));




const tireParallax = createTireParallax(
  `${import.meta.env.BASE_URL}images/wheels/tire-height.png`,
  () => tireParallaxToggle.checked ? 0.012 : 0,
);


async function selectHdri(filename, allowFallback = false) {
  if (!hdriFiles.includes(filename)) return;
  const request = ++hdriRequest;
  hdriSelect.value = filename;
  hdriMessage.textContent = "Loading environment…";
  hdriSelect.setAttribute("aria-busy", "true");
  try {
    const texture = await hdriLoader.loadAsync(
      `${import.meta.env.BASE_URL}hdri/${filename}`,
    );
    // A slower previous request must never replace the latest selection.
    if (request !== hdriRequest) {
      texture.dispose();
      return;
    }
    texture.mapping = THREE.EquirectangularReflectionMapping;
    const previous = panorama;
    panorama = texture;
    refreshLightStudioPanoramas();
    updateNeutralRimReflections();
    updateNeutralDetailReflections();
    scene.backgroundBlurriness = 0.1;
    activeHdri = filename;
    try { localStorage.setItem(hdriStorageKey, filename); } catch {}
    previous?.dispose();
    hdriMessage.textContent = "";
  } catch (error) {
    if (request !== hdriRequest) return;
    console.error(`HDR environment failed to load: ${filename}`, error);
    if (allowFallback && filename !== "studio.hdr") {
      return selectHdri("studio.hdr");
    }
    hdriSelect.value = activeHdri;
    hdriMessage.textContent = `Could not load ${filename}. Check public/hdri/.`;
  } finally {
    if (request === hdriRequest) hdriSelect.removeAttribute("aria-busy");
  }
}
hdriSelect.addEventListener("change", () => selectHdri(hdriSelect.value));
let initialHdri = "studio.hdr";
try {
  const saved = localStorage.getItem(hdriStorageKey);
  if (hdriFiles.includes(saved)) initialHdri = saved;
} catch {}
void selectHdri(initialHdri, true);

// Directional light
const sun = new THREE.DirectionalLight(0xffffff, 0);

sun.position.set(3, 6, 4);
sun.castShadow = true;
sun.shadow.intensity = 1;

const sunShadowSize = 2048;
sun.shadow.mapSize.set(sunShadowSize, sunShadowSize);
sun.shadow.camera.left = -4;
sun.shadow.camera.right = 4;
sun.shadow.camera.top = 4;
sun.shadow.camera.bottom = -4;
sun.shadow.camera.near = 0.1;
sun.shadow.camera.far = 20;
sun.shadow.camera.updateProjectionMatrix();
sun.shadow.normalBias = 0.012;
sun.shadow.bias = -0.0001;

scene.add(sun);
scene.add(sun.target);

const oppositeSun = new THREE.DirectionalLight(0xffffff, 0);
oppositeSun.position.set(-3, 6, 4);
oppositeSun.castShadow = true;
oppositeSun.shadow.intensity = 1;
oppositeSun.shadow.mapSize.set(sunShadowSize, sunShadowSize);
oppositeSun.shadow.camera.left = -4;
oppositeSun.shadow.camera.right = 4;
oppositeSun.shadow.camera.top = 4;
oppositeSun.shadow.camera.bottom = -4;
oppositeSun.shadow.camera.near = 0.1;
oppositeSun.shadow.camera.far = 20;
oppositeSun.shadow.camera.updateProjectionMatrix();
oppositeSun.shadow.normalBias = 0.012;
oppositeSun.shadow.bias = -0.0001;
scene.add(oppositeSun);
scene.add(oppositeSun.target);

const topSun = new THREE.DirectionalLight(0xffffff, 0);
topSun.position.set(0, 6, 4);
topSun.castShadow = false;
topSun.shadow.mapSize.set(sunShadowSize, sunShadowSize);
topSun.shadow.camera.left = -4;
topSun.shadow.camera.right = 4;
topSun.shadow.camera.top = 4;
topSun.shadow.camera.bottom = -4;
topSun.shadow.camera.near = 0.1;
topSun.shadow.camera.far = 20;
topSun.shadow.camera.updateProjectionMatrix();
scene.add(topSun);
scene.add(topSun.target);

function syncStudioPaint() {
  localReflections?.refresh();
  if (backgroundMode === GREEN_STUDIO && greenStudio) {
    greenStudio.setPaint(
      selectedPaintColor ?? paintMaterials[0]?.original ?? "#eeeeec",
      selectedPaintColor === null,
    );
    scene.environment = greenStudio.lighting;
    renderer.domElement.dataset.dynamicStudio = `${STUDIO_REVISION} ${greenStudio.paintHex}`;
  }
}

function updateGreenExposure() {
  const nightBrightness = timeOfDay === "night" ? 0.4 : 1;
  scene.backgroundIntensity = greenStudio.updateExposure(
    renderer.toneMappingExposure,
    nightBrightness,
  );
}

// Local wheel fill for Dynamic. Car is normalized to four scene units.
const WHEEL_FILL_INTENSITY = 1.1;
const wheelFill = new THREE.Group();
wheelFill.name = "Dynamic wheel fill";
wheelFill.visible = false;
scene.add(wheelFill);
function createWheelFill(bounds) {
  const size = bounds.getSize(new THREE.Vector3());
  const center = bounds.getCenter(new THREE.Vector3());
  const longAxis = size.z >= size.x ? "z" : "x";
  const sideAxis = longAxis === "z" ? "x" : "z";
  const length = size[longAxis];
  const width = size[sideAxis];
  // Approximate axle centers from the model bounds; tune these offsets if needed.
  for (const axle of [-0.31, 0.31]) for (const side of [-1, 1]) {
    const target = new THREE.Object3D();
    target.position.copy(center);
    target.position[longAxis] += length * axle;
    target.position[sideAxis] += side * width * 0.44;
    target.position.y = bounds.min.y + size.y * 0.24;
    const light = new THREE.SpotLight(
      0xfff5e8, WHEEL_FILL_INTENSITY, width * 1.5,
      Math.PI / 3, 1.0, 2,
    );
    light.position.copy(target.position);
    light.position[sideAxis] += side * width * 0.45;
    light.position.y += size.y * 0.12;
    light.target = target;
    // Tight local shadow range helps resolve the small spoke-to-rotor gap.
    light.castShadow = true;
    light.shadow.mapSize.set(1024, 1024);
    light.shadow.camera.near = 0.02;
    light.shadow.camera.far = light.distance;
    light.shadow.bias = -0.00002;
    light.shadow.normalBias = 0.0003;
    wheelFill.add(light, target);
  }
}

function updateStudioDirectionalLights() {
  const night = timeOfDay === "night";
  const scale = night ? 0 : directionalLightScale;
  const keyIntensity = backgroundMode === GREEN_STUDIO ? 0.4 : 0.05;
  sun.intensity = keyIntensity * scale;
  topSun.intensity = 0.2 * scale;
  oppositeSun.intensity = 0.05 * scale;
  directionalLightSlider.disabled = night;
  directionalLightOutput.textContent = night ? "Off in Night mode" : `${Math.round(scale * 100)}%`;
}

function applyStudioPreset() {
  applyHdrRotation();
  syncHdrRotationControls();
  // Light studio uses a symmetric HDR; Dynamic keeps its local reflection probe.
  const green = backgroundMode === GREEN_STUDIO;
  localReflections?.setEnabled(green);
  if (green) localReflections?.refresh();
  updateStudioDirectionalLights();
  topSun.castShadow = green;
  const night = timeOfDay === "night";
  wheelFill.visible = false;
  sun.shadow.intensity = green ? 1 : 2;
  topSun.shadow.intensity = sun.shadow.intensity;
  topSun.shadow.normalBias = green ? 0.025 : 0.012;
  topSun.shadow.bias = green ? -0.00005 : -0.0001;
  oppositeSun.castShadow = true;
  oppositeSun.shadow.intensity = sun.shadow.intensity;
  updateDynamicCrestMetalness();
  const darkStudio = backgroundMode === "studio" && night;
  // Dynamic-only shadow acne correction: retain real-time shadows, but offset
  // shadow lookups away from curved bodywork to avoid repeating stripe artifacts.
  // Restore the original settings in Light and other studio modes.
  sun.shadow.normalBias = green ? 0.025 : 0.012;
  sun.shadow.bias = green ? -0.00005 : -0.0001;
  wheelFill.traverse((object) => {
    if (!object.isLight || !object.shadow) return;
    object.shadow.normalBias = green ? 0.012 : 0.0003;
    object.shadow.bias = green ? 0.0001 : -0.00002;
  });
  renderer.shadowMap.needsUpdate = true;
  if (green) {
    if (!greenStudio) {
      greenStudio = createGreenStudio(dynamicHdrMarks, dynamicHdrRotation);
      scene.add(greenStudio.floor);
    }
    syncStudioPaint();
    scene.background = greenStudio.backdrop;
    updateGreenExposure();
  } else {
    delete renderer.domElement.dataset.dynamicStudio;
    const studioColor = night ? "#b2b2b2" : "#d7dddf";
    scene.background = new THREE.Color(darkStudio ? "#191c22" : studioColor);
    const lightEnvironment = symmetricPanorama ?? panorama;
    scene.environment = darkStudio
      ? (darkBlurredPanorama ?? lightEnvironment)
      : lightEnvironment;
    scene.backgroundIntensity = darkStudio ? 0.08 : (night ? 0.12 : 0.3);
    // Night mode uses the darkened HDRI only for the Light studio.
    scene.environmentIntensity = night ? 0.2 : 0.5;
  }
  if (groundMesh) {
    groundMesh.visible = !green;
    syncFloorReflection();
    if (greenStudio) {
      greenStudio.floor.position.copy(groundMesh.position);
      greenStudio.floor.visible = green;
    }
  }
  applyGroundAppearance();
  updateNeutralRimReflections();
  updateNeutralDetailReflections();
}

// Mouse and touch controls
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;

// Input sensitivity ramps gently, then stays at the configured maximum.
const navigationFeel = {
  rotateStart: 0.12,
  rotateMax: 0.40,
  zoomStart: 0.05,
  zoomMax: 0.18,
  pinchZoomSpeed: 0.8,
  rampDuration: 550, // Milliseconds of continuous movement to reach full speed.
  pauseReset: 200, // Restart gently after a pause.
};
const touchMotion = installNavigationRamp(controls, renderer.domElement, navigationFeel);

function installNavigationRamp(orbit, element, settings) {
  const motion = createTouchMotion();
  const pointers = new Set();
  const touchPointers = new Set();
  const drag = { start: null, last: null };
  const wheel = { start: null, last: null, direction: 0 };
  const reset = (state) => { state.start = null; state.last = null; };
  function progress(state, now, duration = settings.rampDuration) {
    if (state.last === null || now - state.last > settings.pauseReset) {
      state.start = now;
    }
    state.last = now;
    const t = Math.min(1, Math.max(0, (now - state.start) / duration));
    return t * t * (3 - 2 * t);
  }
  function setDragSpeed(amount) {
    const start = touchPointers.size ? 0.32 : settings.rotateStart;
    orbit.rotateSpeed = (start + (settings.rotateMax - start) * amount)
      * (navigationInterior ? interiorRotationSettings.speedMultiplier : 1);
    const zoomSpeed = touchPointers.size >= 2
      ? settings.pinchZoomSpeed
      : settings.zoomStart + (settings.zoomMax - settings.zoomStart) * amount;
    orbit.zoomSpeed = zoomSpeed * (navigationInterior ? interiorZoomSpeedMultiplier : 1);
  }
  setDragSpeed(0);
  // Capture listeners run before OrbitControls consumes each input event.
  element.addEventListener("pointerdown", (event) => {
    pointers.add(event.pointerId);
    if (event.pointerType === "touch") touchPointers.add(event.pointerId);
    reset(drag);
    setDragSpeed(0);
  }, { capture: true });
  element.addEventListener("pointermove", (event) => {
    if (!orbit.enabled || !pointers.has(event.pointerId)) return;
    const now = performance.now();
    const touch = touchPointers.has(event.pointerId);
    if (touch) motion.move(now);
    setDragSpeed(progress(drag, now, touch ? 100 : settings.rampDuration));
  }, { capture: true });
  function endPointer(event) {
    if (!pointers.delete(event.pointerId)) return;
    touchPointers.delete(event.pointerId);
    if (event.type === "pointercancel") motion.reset();
    reset(drag);
    setDragSpeed(0);
  }
  window.addEventListener("pointerup", endPointer, { capture: true });
  window.addEventListener("pointercancel", endPointer, { capture: true });
  function cancelTouches() {
    // Let OrbitControls release its document listeners and pinch state too.
    for (const pointerId of [...touchPointers]) {
      element.dispatchEvent(new PointerEvent("pointercancel", { pointerId, pointerType: "touch", bubbles: true }));
    }
    motion.reset();
  }
  element.addEventListener("lostpointercapture", event => {
    if (touchPointers.has(event.pointerId)) cancelTouches();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) cancelTouches();
  });
  document.addEventListener("fullscreenchange", cancelTouches);
  viewer.addEventListener("viewer-expansion-change", cancelTouches);
  window.addEventListener("blur", () => {
    cancelTouches();
    pointers.clear();
    touchPointers.clear();
    reset(drag);
    reset(wheel);
    setDragSpeed(0);
  });
  element.addEventListener("wheel", (event) => {
    if (!orbit.enabled || !orbit.enableZoom || event.deltaY === 0) return;
    const direction = Math.sign(event.deltaY);
    if (direction !== wheel.direction) reset(wheel);
    wheel.direction = direction;
    const amount = progress(wheel, performance.now());
    orbit.zoomSpeed = (settings.zoomStart + (settings.zoomMax - settings.zoomStart) * amount)
      * (navigationInterior ? interiorZoomSpeedMultiplier : 1);
  }, { capture: true, passive: true });
  return { reduceEffects: now => motion.reduceEffects(now, touchPointers.size > 0) };
}


// Elastic lower orbit limit. Angles are measured down from the top.
const elasticOrbitSettings = {
  startAngle: 90,
  stopAngle: 125,
  resistance: 2.5, // Higher = harder to drag beyond 90 degrees.
  returnDuration: 200, // Milliseconds to return on release.
};

// The lowest safe orbit angle changes with zoom and the current pan target.
// Keep the orbit radius fixed so dragging against the floor can't zoom in.
const groundOffset = new THREE.Vector3();
function keepCameraAboveGround() {
  if (!groundMesh) return;
  const floor = groundMesh.position.y + camera.near * 2;
  if (camera.position.y >= floor) return;
  const target = controls.target;
  groundOffset.subVectors(camera.position, target);
  const radiusSq = groundOffset.lengthSq();
  if (controls.enablePan) target.y = Math.max(target.y, floor);
  const height = floor - target.y;
  groundOffset.y = 0;
  groundOffset.setLength(Math.sqrt(Math.max(0, radiusSq - height * height)));
  camera.position.copy(target).add(groundOffset);
  camera.position.y = floor;
  camera.lookAt(target);
  camera.updateMatrixWorld();
}

controls.screenSpacePanning = false;
const elasticOrbit = installElasticOrbit(
  controls,
  camera,
  elasticOrbitSettings,
);
tireOrbitBoundary = installTireOrbitBoundary(controls, camera, tireViewNavigation);

function installTireOrbitBoundary(orbit, orbitCamera, settings) {
  const overshoot = THREE.MathUtils.degToRad(settings.rotationOvershootDegrees);
  const originalUpdate = orbit.update.bind(orbit);
  const offset = new THREE.Vector3();
  const spherical = new THREE.Spherical();
  let bounds = null;
  let dragging = false;
  let returning = null;

  function readAzimuth() {
    offset.copy(orbitCamera.position).sub(orbit.target);
    return spherical.setFromVector3(offset).theta;
  }

  function setAzimuth(angle) {
    offset.copy(orbitCamera.position).sub(orbit.target);
    spherical.setFromVector3(offset);
    spherical.theta = angle;
    orbitCamera.position.copy(orbit.target).add(offset.setFromSpherical(spherical));
    orbitCamera.lookAt(orbit.target);
  }

  function setAzimuthLimits(allowOvershoot) {
    const extension = allowOvershoot ? overshoot : 0;
    orbit.minAzimuthAngle = bounds.min - extension;
    orbit.maxAzimuthAngle = bounds.max + extension;
  }

  orbit.addEventListener("start", () => {
    if (!bounds) return;
    dragging = true;
    returning = null;
    setAzimuthLimits(true);
  });

  orbit.addEventListener("end", () => {
    if (!bounds) return;
    dragging = false;
    const angle = readAzimuth();
    const target = angle < bounds.min ? bounds.min
      : angle > bounds.max ? bounds.max : null;
    returning = target === null ? null : { angle, target, time: performance.now() };
    setAzimuthLimits(Boolean(returning));
  });

  orbit.update = (...args) => {
    if (!bounds) return originalUpdate(...args);
    const before = readAzimuth();
    setAzimuthLimits(dragging || Boolean(returning));
    const changed = originalUpdate(...args);
    const after = readAzimuth();

    if (dragging && after > bounds.max && after > before) {
      const outer = bounds.max + overshoot;
      const base = Math.max(bounds.max, Math.min(before, outer));
      const drag = after - base;
      const remaining = outer - base;
      const angle = base + remaining * (1 - Math.exp(
        -drag / (overshoot * settings.rotationResistance),
      ));
      setAzimuth(Math.min(angle, outer));
    } else if (dragging && after < bounds.min && after < before) {
      const outer = bounds.min - overshoot;
      const base = Math.min(bounds.min, Math.max(before, outer));
      const drag = base - after;
      const remaining = base - outer;
      const angle = base - remaining * (1 - Math.exp(
        -drag / (overshoot * settings.rotationResistance),
      ));
      setAzimuth(Math.max(angle, outer));
    } else if (!dragging && returning) {
      const t = Math.min(
        (performance.now() - returning.time) / settings.rotationReturnDuration,
        1,
      );
      const ease = t * t * (3 - 2 * t);
      setAzimuth(THREE.MathUtils.lerp(returning.angle, returning.target, ease));
      if (t === 1) {
        returning = null;
        setAzimuthLimits(false);
      }
    }

    return changed;
  };

  return {
    setCenter(angle) {
      const range = THREE.MathUtils.degToRad(settings.rotationRangeDegrees);
      bounds = { min: angle - range, max: angle + range };
      dragging = false;
      returning = null;
      setAzimuthLimits(false);
    },
    clear() {
      bounds = null;
      dragging = false;
      returning = null;
      orbit.minAzimuthAngle = -Infinity;
      orbit.maxAzimuthAngle = Infinity;
    },
  };
}

function installElasticOrbit(orbit, orbitCamera, settings) {
  const start = THREE.MathUtils.degToRad(settings.startAngle);
  const stop = THREE.MathUtils.degToRad(settings.stopAngle);
  const zone = stop - start;
  const offset = new THREE.Vector3();
  const spherical = new THREE.Spherical();
  const originalUpdate = orbit.update.bind(orbit);
  let dragging = false;
  let returning = null;
  let lockedAngle = null;

  function readAngle() {
    offset.copy(orbitCamera.position).sub(orbit.target);
    return spherical.setFromVector3(offset).phi;
  }

  function setAngle(angle) {
    offset.copy(orbitCamera.position).sub(orbit.target);
    spherical.setFromVector3(offset);
    spherical.phi = angle;
    orbitCamera.position
      .copy(orbit.target)
      .add(offset.setFromSpherical(spherical));
    orbitCamera.lookAt(orbit.target);
  }

  orbit.maxPolarAngle = start;
  orbit.addEventListener("start", () => {
    dragging = true;
    returning = null;
    orbit.maxPolarAngle = stop;
  });

  orbit.addEventListener("end", () => {
    dragging = false;
    const angle = readAngle();
    returning =
      lockedAngle === null && angle > start
        ? { angle: Math.min(angle, stop), time: performance.now() }
        : null;
    orbit.maxPolarAngle = start;
  });

  // OrbitControls calls update for pointer input as well as each animation frame.
  // Wrap that single entry point so resistance is applied consistently.
  orbit.update = (...args) => {
    if (navigationInterior) {
      returning = null;
      applyInteriorRotationLimits(orbit);
      const before = new THREE.Spherical().setFromVector3(orbitCamera.position.clone().sub(orbit.target));
      const changed = originalUpdate(...args);
      if (!transition) {
        const after = new THREE.Spherical().setFromVector3(orbitCamera.position.clone().sub(orbit.target));
        softenInteriorRotation(before, after);
        orbitCamera.position.copy(orbit.target).add(new THREE.Vector3().setFromSpherical(after));
        orbitCamera.lookAt(orbit.target);
        orbitCamera.updateMatrixWorld();
      }
      keepCameraAboveGround();
      return changed;
    }
    const before = readAngle();
    orbit.maxPolarAngle = lockedAngle ?? (dragging ? stop : start);
    const changed = originalUpdate(...args);
    const after = readAngle();

    if (lockedAngle !== null) {
      setAngle(lockedAngle);
    } else if (dragging && after > start && after > before) {
      const base = Math.max(start, Math.min(before, stop));
      const drag = after - base;
      const remaining = stop - base;
      let angle =
        base + remaining * (1 - Math.exp(-drag / (zone * settings.resistance)));
      if (stop - angle < THREE.MathUtils.degToRad(0.03)) angle = stop;
      setAngle(Math.min(angle, stop));
    } else if (!dragging && returning) {
      const t = Math.min(
        (performance.now() - returning.time) / settings.returnDuration,
        1,
      );
      const ease = t * t * (3 - 2 * t);
      setAngle(THREE.MathUtils.lerp(returning.angle, start, ease));
      if (t === 1) returning = null;
    }
    keepCameraAboveGround();
    return changed;
  };

  function onAngleLockKey(event) {
    if (event.defaultPrevented || event.repeat || event.key.toLowerCase() !== "l"
      || event.metaKey || event.ctrlKey || event.altKey
      || event.target?.closest?.("input, textarea, select, [contenteditable]")
      || navigationInterior || transition || !orbit.enabled) return;
    const angle = readAngle();
    if (lockedAngle === null) {
      if (angle <= start) return;
      lockedAngle = angle;
      returning = null;
    } else {
      lockedAngle = null;
      returning = dragging ? null : { angle, time: performance.now() };
    }
  }

  window.addEventListener("keydown", onAngleLockKey);
  return {
    dispose() { window.removeEventListener("keydown", onAngleLockKey); },
    cancel() {
      dragging = false;
      returning = null;
      lockedAngle = null;
      orbit.maxPolarAngle = start;
    },
  };
}

function capture() {
  return {
    position: camera.position.toArray(),
    target: controls.target.toArray(),
    fov: camera.fov,
    interior: navigationInterior,
  };
}

// Orbit between views, adding distance only where the car requires clearance.
const viewTransitionSettings = {
  duration: 1200, // milliseconds
  clearance: 0.04, // fraction of the car's longest dimension
};

function createViewTransition(from, to) {
  if (from.interior && to.interior) return { from, to, direct: true, start: performance.now() };
  const center = framingBounds
    ? framingBounds.getCenter(new THREE.Vector3())
    : new THREE.Vector3();
  const startPosition = new THREE.Vector3(...from.position);
  const endPosition = new THREE.Vector3(...to.position);
  const startOffset = startPosition.clone().sub(center);
  const endOffset = endPosition.clone().sub(center);
  const a = new THREE.Spherical().setFromVector3(startOffset);
  const b = new THREE.Spherical().setFromVector3(endOffset);
  // At the top pole, retain the other view's azimuth to avoid a needless spin.
  if (Math.sin(a.phi) < 0.0001) a.theta = b.theta;
  if (Math.sin(b.phi) < 0.0001) b.theta = a.theta;
  const thetaDelta = Math.atan2(Math.sin(b.theta - a.theta), Math.cos(b.theta - a.theta));
  const halfSize = framingBounds
    ? framingBounds.getSize(new THREE.Vector3()).multiplyScalar(0.5)
    : new THREE.Vector3();
  const padding = Math.max(halfSize.x, halfSize.y, halfSize.z) * 2
    * viewTransitionSettings.clearance + camera.near * 2;
  return { from, to, center, a, b, thetaDelta, halfSize, padding,
    start: performance.now() };
}

function sampleViewTransition(path, t) {
  // Preserve the exact endpoints, including close-up framing.
  if (t <= 0) return new THREE.Vector3(...path.from.position);
  if (t >= 1) return new THREE.Vector3(...path.to.position);
  const k = t * t * (3 - 2 * t);
  if (path.direct) return new THREE.Vector3(...path.from.position).lerp(new THREE.Vector3(...path.to.position), k);
  const phi = THREE.MathUtils.lerp(path.a.phi, path.b.phi, k);
  const theta = path.a.theta + path.thetaDelta * k;
  const direction = new THREE.Vector3().setFromSpherical(new THREE.Spherical(1, phi, theta));
  // Distance from the center to the box surface along this direction.
  let surfaceRadius = Infinity;
  for (const axis of ["x", "y", "z"]) {
    if (Math.abs(direction[axis]) > 1e-8) {
      surfaceRadius = Math.min(surfaceRadius,
        path.halfSize[axis] / Math.abs(direction[axis]));
    }
  }
  if (!Number.isFinite(surfaceRadius)) surfaceRadius = 0;
  const desiredRadius = THREE.MathUtils.lerp(path.a.radius, path.b.radius, k);
  // Fade clearance at the ends so close-up presets do not jump.
  const margin = path.padding * Math.sin(Math.PI * k);
  const radius = Math.max(desiredRadius, surfaceRadius + margin);
  return direction.multiplyScalar(radius).add(path.center);
}

function moveTo(view) {
  if (!view) return;
  view = centeredTireView(view);
  const interruptedPose = transition ? capture() : null;
  elasticOrbit.cancel();
  controls.autoRotate = false;
  ui.syncAutoRotate(false);

  // Cut between cabin and exterior to avoid passing through the bodywork.
  if (Boolean(view.interior) !== navigationInterior) {
    transition = null;
    controls.enableDamping = false;
    controls.update();
    applyView(view);
    controls.enableDamping = true;
    ui.syncFov(view.fov);
    return;
  }
  controls.enablePan = false;
  controls.enableDamping = false;
  // Do not apply the previous interior preset's orbit limits to a camera
  // currently between views. Begin from the exact displayed pose instead.
  if (!interruptedPose) controls.update();
  const from = interruptedPose ?? capture();
  if (!navigationInterior) controls.minDistance = closeupMinDistance;
  transition = createViewTransition(from, view);
}

controls.addEventListener("change", () => {
  if (!autoFrame && !transition) titleDismissed = true;
});
controls.addEventListener("start", () => {
  autoFrame = false;
  controls.autoRotate = false;
  ui.syncAutoRotate(false);
  if (transition) setNavigationLimits(capture());
  transition = null;
  controls.enableDamping = true;
  ui.manualView();
});

// Connect interface actions
ui.connect({
  wheels(option) {
    selectedWheelOption = option;
    wheelVariantController?.apply(option);
    syncRimEditor?.(option);
  },

  tireViewPan(enabled) {
    tireViewPanEnabled = Boolean(enabled);
    const panInTireView = tireViewPanEnabled
      && activeView === "Tire"
      && !navigationInterior
      && !transition;
    controls.enablePan = panInTireView;
    controls.screenSpacePanning = panInTireView;
  },

  paint(color) {
    selectedPaintColor = color;
    paintMaterials.forEach(({ material, original }) => {
      if (color === null) {
        material.color.copy(original);
      } else {
        material.color.set(color);
      }
    });
    // Update the gradient immediately. Let quick taps share a single probe capture.
    if (backgroundMode === GREEN_STUDIO) {
      applyStudioPreset();
      if (touchDevice) localReflections?.refresh(150);
    }
  },

  view(name) {
    activeView = name;
    titleDismissed = name !== "Overview";
    ui.showNavigationTip(Boolean(doorControls?.count));
    autoFrame = name !== "Tire" && !presets[name]?.interior;
    moveTo(autoFrame ? fitView(presets[name]) : presets[name]);
  },

  restore(view) {
    autoFrame = false;
    activeView = view.name === "Tire" ? "Tire" : "Custom";
    ui.showNavigationTip(Boolean(doorControls?.count));
    ui.manualView();
    const interior = view.interior ?? /^Interior[_ ]/i.test(view.name || '');
    moveTo({ ...view, interior });
  },

  dof(key, value) {
    dofSettings[key] = value;

    if (["focus", "aperture", "maxblur"].includes(key)) {
      bokeh.uniforms[key].value = value;
    }
  },

  autoRotate(enabled) {
    elasticOrbit.cancel();
    transition = null;
    autoFrame = false;
    controls.enableDamping = true;
    if (enabled) titleDismissed = true;
    controls.autoRotate = enabled;
    controls.autoRotateSpeed = 1;
    ui.manualView();
  },

  capture,

  fov(value) {
    autoFrame = false;
    transition = null;
    controls.enableDamping = true;
    camera.fov = value;
    camera.updateProjectionMatrix();
  },

  environment(key, value) {
    if (key === "background" || key === "timeOfDay") {
      if (key === "background") backgroundMode = value;
      else {
        timeOfDay = value;
        headlightBloom.enabled = timeOfDay === "night" && headlightBloomSettings.enabled;
        applyTimeVariant();
      }
      const night = timeOfDay === "night";
      if (key === "timeOfDay") {
        scene.environmentIntensity = night ? 0.2 : 0.5;
        renderer.toneMappingExposure = night ? 0.9 : 1.25;
      }
      applyStudioPreset();
    }

    if (key === "brightness") {
      scene.environmentIntensity = value;
      localReflections?.refresh();
    }

    if (key === "exposure") {
      renderer.toneMappingExposure = value;
      localReflections?.refresh();
      if (backgroundMode === GREEN_STUDIO) updateGreenExposure();
    }

    if (key === "crestMetalness") {
      dynamicCrestMetalness = THREE.MathUtils.clamp(value, 0, 1);
      updateDynamicCrestMetalness();
    }

    if (key === "rotation") {
      activeHdrRotation().y = THREE.MathUtils.degToRad(value);
      applyHdrRotation();
      refreshActiveHdrLighting();
    }
  },
});

// Load the Porsche
const loader = new GLTFLoader();
loader.register(() => ({
  name: "USD_time_variants_viewer",
  async afterRoot(gltf) {
    gltf.userData = gltf.userData || {};
    gltf.userData.timeVariantsController = await createTimeVariants(gltf);
  },
}));
const modelURL = `${import.meta.env.BASE_URL}models/porsche.glb`;

loader.load(
  modelURL,
  (gltf) => {
    const model = new THREE.Group();
    model.add(gltf.scene);
    timeVariantRoot = gltf.scene;
    wheelVariantController = createWheelVariantController(timeVariantRoot);
    isolateRimMaterials(timeVariantRoot);
    isolateReflectiveDetails(timeVariantRoot);
    tireParallax.apply(timeVariantRoot);
    brightenCabinSurfaces(timeVariantRoot);
    applyModelWireframe();
    timeVariants = gltf.userData.timeVariantsController;
    tireCrestFocusMesh = timeVariantRoot.getObjectByName("FL_porschCrest_geo");
    hasTireCrestFocusPoint = false;
    dofModel = model;
    scene.add(model);

    // Normalize the car to four units along its longest side.
    let box = new THREE.Box3().setFromObject(model);
    const size = box.getSize(new THREE.Vector3());
    const longestSide = Math.max(size.x, size.y, size.z);

    if (!Number.isFinite(longestSide) || longestSide <= 0) {
      status.textContent = "The model has no usable geometry bounds.";
      loadingScreen.error(status.textContent);
      return;
    }

    model.scale.setScalar(4 / longestSide);

    // Center the car.
    box = new THREE.Box3().setFromObject(model);
    model.position.sub(box.getCenter(new THREE.Vector3()));
    model.updateMatrixWorld(true);

    if (tireCrestFocusMesh) {
      const crestBounds = new THREE.Box3().setFromObject(tireCrestFocusMesh);
      if (!crestBounds.isEmpty()) {
        crestBounds.getCenter(tireCrestFocusPoint);
        hasTireCrestFocusPoint = true;
      }
    }

    // Model shadows
    model.traverse((object) => {
      if (!object.isMesh) return;

      const materials = Array.isArray(object.material)
        ? object.material
        : [object.material];

      object.castShadow = materials.some(
        (material) => !material.transparent && !(material.transmission > 0),
      );

      object.receiveShadow = true;
    });

    const carBounds = new THREE.Box3().setFromObject(model);
    createWheelFill(carBounds);
    framingBounds = carBounds.clone();
    localReflections = createLocalReflections(renderer, scene, model, carBounds, {
      beforeCapture() {
        if (backgroundMode !== GREEN_STUDIO) return null;
        // Only the probe capture is neutralized; the viewer's blue gradient,
        // sharp horizon, floor and shadows remain untouched.
        const previousBackground = scene.background;
        const hidden = [greenStudio?.floor, groundMesh, contactShadowPlane, overviewTitle]
          .filter(Boolean).map(object => [object, object.visible]);
        scene.background = new THREE.Color(0x808080);
        for (const [object] of hidden) object.visible = false;
        return () => {
          scene.background = previousBackground;
          for (const [object, visible] of hidden) object.visible = visible;
        };
      },
    });
    localReflections.setEnabled(backgroundMode === GREEN_STUDIO);
    window.refreshLocalReflections = () => localReflections?.refresh();
    const groundY = carBounds.min.y;

    // Light studio only. Keep the floor solid under the car, then ease
    // into the backdrop without a dense ring at the horizon.
    const fadeCanvas = document.createElement("canvas");
    fadeCanvas.width = 512;
    fadeCanvas.height = 512;

    const ctx = fadeCanvas.getContext("2d");
    const gradient = ctx.createRadialGradient(256, 256, 40, 256, 256, 256);
    for (let i = 0; i <= 32; i++) {
      const t = i / 32;
      const opacity = 1 - THREE.MathUtils.smoothstep(t, 0, 1);
      const value = Math.round(255 * opacity * opacity);
      gradient.addColorStop(t, `rgb(${value}, ${value}, ${value})`);
    }

    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 512, 512);

    const fadeTexture = new THREE.CanvasTexture(fadeCanvas);

    // Ground plane
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(30, 30),
      new THREE.MeshStandardMaterial({
        color: "#d7dddf",
        roughness: 0.1,
        metalness: 0,
        alphaMap: fadeTexture,
        transparent: true,
        depthWrite: false,
      }),
    );

    groundMesh = ground;
    groundMaterial = ground.material;
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = groundY;
    ground.receiveShadow = true;
    // Preserve the fade from above with a separate opaque underside.
    const undersideMaterial = new THREE.MeshBasicMaterial({ side: THREE.BackSide });
    undersideMaterial.color = groundMaterial.color;
    ground.add(new THREE.Mesh(new THREE.PlaneGeometry(240, 240), undersideMaterial));
    scene.add(ground);
    applyStudioPreset();

    // Broad soft oval beneath the detailed contact shadow.
    const baseShadowSettings = {
      opacity: 1.0,
      size: 1.1,       // Multiple of the car's width and length.
      fadeStart: 0.35,  // Smaller values give a wider soft edge.
    };
    const footprint = carBounds.getSize(new THREE.Vector3());
    const footprintCenter = carBounds.getCenter(new THREE.Vector3());
    baseShadowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(
        footprint.x * baseShadowSettings.size,
        footprint.z * baseShadowSettings.size,
      ),
      new THREE.ShaderMaterial({
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -4,
        uniforms: {
          opacity: { value: baseShadowSettings.opacity },
          fadeStart: { value: baseShadowSettings.fadeStart },
        },
        vertexShader: `
          varying vec2 ovalUV;
          void main() {
            ovalUV = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          varying vec2 ovalUV;
          uniform float opacity;
          uniform float fadeStart;
          void main() {
            float radius = length((ovalUV - 0.5) * 2.0);
            float falloff = 1.0 - smoothstep(fadeStart, 1.0, radius);
            gl_FragColor = vec4(0.04, 0.05, 0.07, opacity * falloff);
          }
        `,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    baseShadowPlane.rotation.x = -Math.PI / 2;
    baseShadowPlane.position.set(footprintCenter.x, groundY + 0.0015, footprintCenter.z);
    baseShadowPlane.renderOrder = -2;
    scene.add(baseShadowPlane);

    // Contact shadow settings
    const contactSettings = {
      // The composer blends in linear light; 0.05 was barely visible here.
      opacity: 0.8,
      height: 0.9,
      gapFill: 0.055, // Close narrow projection gaps, in normalized scene units; 0 disables.
      bodySoftness: 12, // Broad interior smoothing at 512px; independent of edge softness.
      softness: 12, // Gaussian sigma in shadow-texture pixels (0–16).
    };

    const shadowSize = 6;
    const shadowResolution = 2048;

    const contactTarget = new THREE.WebGLRenderTarget(
      shadowResolution,
      shadowResolution,
    );

    const contactScene = new THREE.Scene();

    const contactMaterial = new THREE.ShaderMaterial({
      uniforms: {
        groundHeight: { value: groundY },
        fadeHeight: { value: contactSettings.height },
      },

      vertexShader: `
        varying float worldHeight;

        void main() {
          vec4 worldPosition =
            modelMatrix * vec4(position, 1.0);

          worldHeight = worldPosition.y;

          gl_Position =
            projectionMatrix * viewMatrix * worldPosition;
        }
      `,

      fragmentShader: `
        uniform float groundHeight;
        uniform float fadeHeight;
        varying float worldHeight;

        void main() {
          float height =
            max(worldHeight - groundHeight, 0.0);

          float strength =
            1.0 - smoothstep(0.0, fadeHeight, height);

          // Red stores coverage; alpha stores height-weighted strength.
          gl_FragColor = vec4(step(0.00001, strength), 0.0, 0.0, strength);
        }
      `,

      side: THREE.DoubleSide,
      // Accumulate the strongest ground-proximity value at each pixel.
      // With depth disabled, the roof cannot hide the tires/underside.
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.MaxEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
      blendEquationAlpha: THREE.MaxEquation,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.OneFactor,
      toneMapped: false,
    });

    // Copy shadow-casting meshes into the temporary scene.
    model.updateMatrixWorld(true);

    model.traverse((object) => {
      if (!object.isMesh || !object.castShadow || !object.visible) {
        return;
      }

      const shadowMesh = new THREE.Mesh(object.geometry, contactMaterial);

      shadowMesh.matrixAutoUpdate = false;
      shadowMesh.matrix.copy(object.matrixWorld);
      contactScene.add(shadowMesh);
    });

    // Capture straight down from above the complete car. With up = -Z,
    // the captured X/Z orientation matches the ground plane without a UV flip.
    const captureTop = Math.max(carBounds.max.y, groundY + contactSettings.height) + 0.01;
    const contactCamera = new THREE.OrthographicCamera(
      -shadowSize / 2,
      shadowSize / 2,
      shadowSize / 2,
      -shadowSize / 2,
      0.001,
      captureTop - groundY + 0.01,
    );

    contactCamera.position.set(0, captureTop, 0);
    contactCamera.up.set(0, 0, -1);
    contactCamera.lookAt(0, groundY, 0);
    contactCamera.updateMatrixWorld(true);

    const oldTarget = renderer.getRenderTarget();
    const oldClearColor = renderer.getClearColor(new THREE.Color());
    const oldClearAlpha = renderer.getClearAlpha();

    renderer.setRenderTarget(contactTarget);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(contactScene, contactCamera);

    renderer.setRenderTarget(oldTarget);
    renderer.setClearColor(oldClearColor, oldClearAlpha);

    contactMaterial.dispose();

    // Close narrow gaps in the top-down height mask before blurring.
    // A max filter followed by a min filter bridges the tire/body seams
    // without permanently expanding the outer silhouette like dilation alone.
    // This is a stylized contact-shadow approximation, not ray-traced lighting.
    const gapRadius = Math.min(32, Math.max(0,
      Math.round(contactSettings.gapFill * shadowResolution / shadowSize)));
    if (gapRadius > 0) {
      const options = {
        minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter,
        depthBuffer: false, stencilBuffer: false,
      };
      const a = new THREE.WebGLRenderTarget(shadowResolution, shadowResolution, options);
      const b = new THREE.WebGLRenderTarget(shadowResolution, shadowResolution, options);
      const filterScene = new THREE.Scene();
      const filterCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
      const geometry = new THREE.PlaneGeometry(2, 2);
      const material = new THREE.ShaderMaterial({
        uniforms: {
          sourceTexture: { value: contactTarget.texture },
          texelStep: { value: new THREE.Vector2() },
          radius: { value: gapRadius },
          expand: { value: true },
        },
        vertexShader: `
          varying vec2 filterUV;
          void main() {
            filterUV = uv;
            gl_Position = vec4(position.xy, 0.0, 1.0);
          }
        `,
        fragmentShader: `
          uniform sampler2D sourceTexture;
          uniform vec2 texelStep;
          uniform int radius;
          uniform bool expand;
          varying vec2 filterUV;
          void main() {
            vec2 result = expand ? vec2(0.0) : vec2(1.0);
            for (int i = -32; i <= 32; i++) {
              if (abs(i) > radius) continue;
              vec2 value = texture2D(sourceTexture,
                filterUV + texelStep * float(i)).ra;
              result = expand ? max(result, value) : min(result, value);
            }
            gl_FragColor = vec4(result.x, 0.0, 0.0, result.y);
          }
        `,
        blending: THREE.NoBlending,
        depthTest: false, depthWrite: false, toneMapped: false,
      });
      const quad = new THREE.Mesh(geometry, material);
      quad.frustumCulled = false;
      filterScene.add(quad);
      const previousTarget = renderer.getRenderTarget();
      const previousAutoClear = renderer.autoClear;
      const pass = (source, target, x, y, expand) => {
        material.uniforms.sourceTexture.value = source.texture;
        material.uniforms.texelStep.value.set(x / shadowResolution, y / shadowResolution);
        material.uniforms.expand.value = expand;
        renderer.setRenderTarget(target);
        renderer.render(filterScene, filterCamera);
      };
      try {
        renderer.autoClear = false;
        pass(contactTarget, a, 1, 0, true);
        pass(a, b, 0, 1, true);
        pass(b, a, 1, 0, false);
        pass(a, contactTarget, 0, 1, false);
      } finally {
        renderer.setRenderTarget(previousTarget);
        renderer.autoClear = previousAutoClear;
        geometry.dispose();
        material.dispose();
        a.dispose();
        b.dispose();
      }
    }

    // Bake a separable Gaussian blur once, using adjacent texels rather than
    // widely spaced copies of the silhouette. The display shader combines the edge and interior masks.
    const blurSigma = THREE.MathUtils.clamp(contactSettings.softness, 0, 16);
    let bodyTarget = contactTarget;
    {
      const blurTarget = new THREE.WebGLRenderTarget(shadowResolution, shadowResolution, {
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        depthBuffer: false,
        stencilBuffer: false,
      });
      const blurScene = new THREE.Scene();
      const blurCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
      const blurGeometry = new THREE.PlaneGeometry(2, 2);
      const blurMaterial = new THREE.ShaderMaterial({
        uniforms: {
          sourceTexture: { value: contactTarget.texture },
          texelStep: { value: new THREE.Vector2(1 / shadowResolution, 0) },
          sigma: { value: Math.max(blurSigma, 0.001) },
        },
        vertexShader: `
          varying vec2 blurUV;
          void main() {
            blurUV = uv;
            gl_Position = vec4(position.xy, 0.0, 1.0);
          }
        `,
        fragmentShader: `
          uniform sampler2D sourceTexture;
          uniform vec2 texelStep;
          uniform float sigma;
          varying vec2 blurUV;
          void main() {
            vec2 sum = vec2(0.0);
            float weightSum = 0.0;
            float radius = ceil(3.0 * sigma);
            for (int i = -48; i <= 48; i++) {
              float offset = float(i);
              if (abs(offset) > radius) continue;
              float weight = exp(-0.5 * offset * offset / (sigma * sigma));
              sum += texture2D(sourceTexture, blurUV + texelStep * offset).ra * weight;
              weightSum += weight;
            }
            gl_FragColor = vec4(sum.x / weightSum, 0.0, 0.0, sum.y / weightSum);
          }
        `,
        blending: THREE.NoBlending,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
      });
      const blurQuad = new THREE.Mesh(blurGeometry, blurMaterial);
      blurQuad.frustumCulled = false;
      blurScene.add(blurQuad);
      const previousTarget = renderer.getRenderTarget();
      const previousAutoClear = renderer.autoClear;
      try {
        renderer.autoClear = false;
        renderer.setRenderTarget(blurTarget);
        renderer.render(blurScene, blurCamera);
        blurMaterial.uniforms.sourceTexture.value = blurTarget.texture;
        blurMaterial.uniforms.texelStep.value.set(0, 1 / shadowResolution);
        renderer.setRenderTarget(contactTarget);
        renderer.render(blurScene, blurCamera);

        // Smooth strength and coverage together, then normalize in the
        // display shader. This softens interior bands without widening
        // the silhouette or weakening it at the edges.
        const bodyResolution = 512;
        const bodyOptions = {
          minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
          depthBuffer: false, stencilBuffer: false,
        };
        const bodyTemp = new THREE.WebGLRenderTarget(bodyResolution, bodyResolution, bodyOptions);
        bodyTarget = new THREE.WebGLRenderTarget(bodyResolution, bodyResolution, bodyOptions);
        try {
          blurMaterial.uniforms.sigma.value =
            THREE.MathUtils.clamp(contactSettings.bodySoftness, 0.001, 16);
          blurMaterial.uniforms.sourceTexture.value = contactTarget.texture;
          blurMaterial.uniforms.texelStep.value.set(1 / bodyResolution, 0);
          renderer.setRenderTarget(bodyTemp);
          renderer.render(blurScene, blurCamera);
          blurMaterial.uniforms.sourceTexture.value = bodyTemp.texture;
          blurMaterial.uniforms.texelStep.value.set(0, 1 / bodyResolution);
          renderer.setRenderTarget(bodyTarget);
          renderer.render(blurScene, blurCamera);
        } finally {
          bodyTemp.dispose();
        }
      } finally {
        renderer.setRenderTarget(previousTarget);
        renderer.autoClear = previousAutoClear;
        blurGeometry.dispose();
        blurMaterial.dispose();
        blurTarget.dispose();
      }
    }

    // Anchor each tight shadow to the tread vertices nearest the floor.
    const tireContacts = ["FL", "FR", "BL", "BR"].map(corner => {
      const tire = model.getObjectByName(`${corner}_tire_geo`);
      const positions = tire?.geometry?.attributes.position;
      if (!positions) return new THREE.Vector4(100, 100, 1, 1);

      const vertex = new THREE.Vector3();
      const tread = new THREE.Box2();
      const point = new THREE.Vector2();
      for (let i = 0; i < positions.count; i++) {
        vertex.fromBufferAttribute(positions, i).applyMatrix4(tire.matrixWorld);
        if (vertex.y <= groundY + 0.018) tread.expandByPoint(point.set(vertex.x, vertex.z));
      }
      if (tread.isEmpty()) return new THREE.Vector4(100, 100, 1, 1);

      const center = tread.getCenter(new THREE.Vector2());
      const radius = tread.getSize(new THREE.Vector2()).multiplyScalar(0.8).addScalar(0.018);
      return new THREE.Vector4(center.x, center.y, radius.x, radius.y);
    });

    // Display the blurred contact shadow.
    const contactShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(shadowSize, shadowSize),
      new THREE.ShaderMaterial({
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -4,
        uniforms: {
          shadowTexture: {
            value: contactTarget.texture,
          },
          bodyTexture: { value: bodyTarget.texture },
          tireContacts: { value: tireContacts },
          tireContactSettings: { value: tireContactSettings },
          opacity: {
            value: contactSettings.opacity,
          },
        },

        vertexShader: `
          varying vec2 shadowUV;

          void main() {
            shadowUV = uv;

            gl_Position =
              projectionMatrix *
              modelViewMatrix *
              vec4(position, 1.0);
          }
        `,

        fragmentShader: `
          uniform sampler2D shadowTexture;
          uniform sampler2D bodyTexture;
          uniform vec4 tireContacts[4];
          uniform vec4 tireContactSettings;
          uniform float opacity;

          varying vec2 shadowUV;

          void main() {
            vec4 local = texture2D(shadowTexture, shadowUV);
            vec4 broad = texture2D(bodyTexture, shadowUV);
            float bodyStrength = clamp(broad.a / max(broad.r, 0.0001), 0.0, 1.0);
            float localStrength = clamp(local.a / max(local.r, 0.0001), 0.0, 1.0);
            // Preserve only the strongest near-ground contacts.
            float contactWeight = smoothstep(0.985, 0.999, localStrength);
            float strength = mix(bodyStrength, max(bodyStrength, localStrength), contactWeight);
            // Do not turn faint, high-up projections into opaque extensions.
            float shadow = min(strength * local.r, local.a + 0.04 * local.r);

            vec2 groundPosition = (shadowUV - 0.5) * vec2(6.0, -6.0);
            float tireShadow = 0.0;
            for (int i = 0; i < 4; i++) {
              vec4 contact = tireContacts[i];
              vec2 radius = contact.zw * tireContactSettings.xy;
              float distanceFromTread = length((groundPosition - contact.xy) / radius);
              float fade = 1.0 - smoothstep(1.0 - tireContactSettings.w, 1.0, distanceFromTread);
              tireShadow = max(tireShadow, tireContactSettings.z * fade);
            }

            float groundFade = 1.0 - smoothstep(2.34375, 5.859375, length(groundPosition));
            float broadShadow = shadow * opacity * groundFade;
            float combinedShadow = broadShadow + tireShadow * (1.0 - broadShadow);
            gl_FragColor = vec4(0.0, 0.0, 0.0, combinedShadow);
          }
        `,

        transparent: true,
        depthWrite: false,
        toneMapped: false,
      }),
    );

    contactShadow.rotation.x = -Math.PI / 2;
    contactShadow.position.y = groundY + 0.003;

    ground.renderOrder = -3;
    contactShadow.renderOrder = -1;

    contactShadowPlane = contactShadow;
    scene.add(contactShadow);
    lightFloorReflection = createLightFloorReflection(ground, [baseShadowPlane, contactShadow, overviewTitle]);
    syncFloorReflection();
    sun.target.position.set(0, groundY + 0.5, 0);
    oppositeSun.target.position.copy(sun.target.position);

    // Camera framing
    const sphere = new THREE.Box3()
      .setFromObject(model)
      .getBoundingSphere(new THREE.Sphere());

    const verticalFOV = THREE.MathUtils.degToRad(camera.fov);
    const horizontalFOV = 2 * Math.atan(Math.tan(verticalFOV / 2) * 2); // Reference viewer is 2:1.

    const distance =
      sphere.radius / Math.sin(Math.min(verticalFOV, horizontalFOV) / 2);

    // Your Overview angle and zoom
    camera.position.copy(
      new THREE.Vector3(1.5, 0.1, 1)
        .normalize()
        .multiplyScalar(distance * 0.55),
    );

    camera.far = distance * 20;
    camera.updateProjectionMatrix();

    controls.target.set(0, 0, 0);
    closeupMinDistance = sphere.radius * 0.3;
    controls.minDistance = closeupMinDistance;
    exteriorMaxDistance = distance * 4;
    controls.maxDistance = exteriorMaxDistance;

    // Your Overview pan offset
    const overviewRight = new THREE.Vector3()
      .subVectors(camera.position, controls.target)
      .cross(camera.up)
      .normalize();

    const overviewPan = overviewRight.multiplyScalar(0.25);

    camera.position.add(overviewPan);
    controls.target.add(overviewPan);

    controls.update();
    controls.saveState();

    overview = {
      position: [3.02329848713231, 3.574898561450694e-16, 5.115875094560762],
      target: [-0.1386750490563073, 0, 0.20801257358446093],
      fov: 20,
    };

    // Camera presets
    presets = {
      ...interiorPresets,
      Overview: overview,
      Front: {
        position: [0.010901050324025816, 0, 5.068318534132417],
        target: [-0.019844639886794097, 0, 0.07718651795449007],
        fov: 20,
        // Reserve at least 5% padding on each edge when fitting the car.
        fill: 0.9,
      },
      Side: {
        position: [6.692418668117356, 4.100594461979621e-16, 0.24162134700819923],
        target: [0, 0, 0],
        fov: 20,
        preserveDesktopFraming: true,
        mobileFill: 0.92,
      },
      Rear: {
        position: [
          1.8153585563381227e-14, 0.2671502486916026, -5.61841061233397,
        ],
        target: [0, 0, 0],
        fov: 20,
      },

      Top: {
        position: [-4.845852268008019, 5.256176228938828, 4.282193321135155],
        target: [-0.13774443169540482, -0.15550155773199678, 0.18665643200156348],
        fov: 20,
        preserveDesktopFraming: true,
      },

      Tire: {
        position: [2.4873626279436865, -0.26080465050777085, 0.33127804264354643],
        target: [0.793373, -0.273562, 1.103624],
        fov: 20,
        preserveTarget: true,
      },
    };

    // Fit the initial full-car view using the actual viewer dimensions.
    if (autoFrame && presets[activeView]) {
      applyView(fitView(presets[activeView]));
      controls.saveState();
    }

    // Switch before revealing the model; keep paint controls in sync.
    if (import.meta.env.DEV) {
      syncRimEditor = createRimEditor(hdriControls, timeVariantRoot, () => localReflections?.refresh());
    }
    applyTimeVariant();
    refreshTimePaintMaterials();

    doorControls?.dispose();
    doorControls = createDoorControls({
      root: gltf.scene,
      clips: gltf.animations,
      camera,
      canvas: renderer.domElement,
      viewer,
      onToggle: () => { controls.autoRotate = false; },
    });

    ui.ready(paintMaterials.length > 0);
    modelReadyForReveal = true;
    renderer.setAnimationLoop(renderFrame);


  },

  (event) => {
    loadingScreen.progress(event);
    if (event.total > 0) {
      const percent = Math.round((event.loaded / event.total) * 100);

      status.textContent = `Loading Porsche… ${percent}%`;
    }
  },

  (error) => {
    console.error("Model loading failed:", error);

    status.textContent =
      "Could not load model. Check public/models/porsche.glb.";
    loadingScreen.error(status.textContent);
  },
);

// Keep capture lifecycle and its temporary UI outside viewer orchestration.
const stillExportController = createStillExportController({
  viewer,
  renderer,
  composer,
  camera,
  scene,
  beforeRender: () => localReflections?.update(Infinity),
  getDofModel: () => dofModel,
  getActiveView: () => activeView,
  getPaintLabel: () => document.querySelector("#paint-label")?.textContent?.trim(),
});
window.exportHighQualityStill = stillExportController.exportHighQualityStill;

// Resize
new ResizeObserver(() => {
  if (stillExportController.isExporting) return;
  const width = viewer.clientWidth;
  const height = viewer.clientHeight;
  if (width <= 0 || height <= 0) return;
  camera.aspect = width / height;
  camera.updateProjectionMatrix();

  renderer.setSize(viewer.clientWidth, viewer.clientHeight);
  composer.setSize(width, height);

  // Refit named full-car views. Manual edits and Tire retain their framing.
  if (autoFrame && presets[activeView]) {
    const fitted = fitView(presets[activeView]);
    if (transition) {
      transition = createViewTransition(capture(), fitted);
    } else {
      const damping = controls.enableDamping;
      controls.enableDamping = false;
      applyView(fitted);
      controls.enableDamping = damping;
    }
  }
}).observe(viewer);

// Start only once the model is ready, avoiding empty frames during download.
function renderFrame() {
  if (stillExportController.isExporting) return;
  const frameTime = performance.now();
  const frameDelta = previousFrameTime === null ? 0 : (frameTime - previousFrameTime) / 1000;
  previousFrameTime = frameTime;
  if (transition) {
    const t = Math.min((frameTime - transition.start) / viewTransitionSettings.duration, 1);

    const k = t * t * (3 - 2 * t);

    camera.position.copy(sampleViewTransition(transition, t));

    controls.target.lerpVectors(
      transitionTargetFrom.fromArray(transition.from.target),
      transitionTargetTo.fromArray(transition.to.target),
      k,
    );

    camera.fov = THREE.MathUtils.lerp(
      transition.from.fov,
      transition.to.fov,
      k,
    );

    camera.lookAt(controls.target);
    keepCameraAboveGround();
    camera.updateProjectionMatrix();
    ui.syncFov(camera.fov);

    if (t === 1) {
      setNavigationLimits(transition.to);
      transition = null;
      controls.enableDamping = true;
    }
  }

  // OrbitControls constraints apply to interaction, not the exterior travel path.
  if (!transition) controls.update(Math.min(frameDelta, 0.1));
  const doorStart = performanceOverlay?.active ? performance.now() : 0;
  doorControls?.update(frameDelta);
  const doorMs = doorStart ? performance.now() - doorStart : 0;

  // Keep lighting, transparent blending and output conversion consistent
  // in every view. Only the blur pass changes when DOF is toggled.
  updateDistanceDof(frameTime);
  tireParallax.update(activeView === "Tire");
  localReflections?.update(frameTime);
  updateOverviewTitle(frameDelta);
  // Skip AO on touch devices only during live rendering. Restore the
  // configured pass for still exports, including mid-gesture captures.
  const reduced = touchMotion.reduceEffects(frameTime);
  const blurEnabled = bokeh.enabled;
  gtao.enabled = globalAOSettings.enabled && !touchDevice && !reduced;
  bokeh.enabled = blurEnabled && !reduced;
  if (performanceOverlay?.active) performanceOverlay.sample(frameTime, doorMs, gtao.enabled);
  try {
    composer.render();
  } finally {
    gtao.enabled = globalAOSettings.enabled;
    bokeh.enabled = blurEnabled;
  }
  if (reflectionOrbEnabled && reflectionOrbScene && reflectionOrbCamera) {
    const viewportSize = renderer.getSize(new THREE.Vector2());
    const orbSize = Math.min(120, Math.max(80, Math.round(Math.min(viewportSize.x, viewportSize.y) * 0.18)));
    const margin = 16;
    const previewGap = 8;
    const previewWidth = Math.min(160, Math.max(112, Math.round(orbSize * 1.2)));
    const previewHeight = Math.round(previewWidth / 2);
    const previewX = margin;
    const x = previewX + previewWidth + previewGap;
    const y = margin;
    const previewY = margin + Math.round((orbSize - previewHeight) / 2);
    const previousAutoClear = renderer.autoClear;
    renderer.setRenderTarget(null);
    renderer.setScissorTest(true);
    renderer.setScissor(x, y, orbSize, orbSize);
    renderer.setViewport(x, y, orbSize, orbSize);
    renderer.clearDepth();
    renderer.autoClear = false;
    reflectionOrbScene.environment = scene.environment;
    reflectionOrbScene.environmentIntensity = scene.environmentIntensity;
    reflectionOrbScene.environmentRotation.copy(scene.environmentRotation);
    try {
      renderer.render(reflectionOrbScene, reflectionOrbCamera);
      if (reflectionMapScene && reflectionMapCamera && reflectionMap) {
        if (reflectionMapSource !== scene.environment) {
          reflectionMapTexture?.dispose();
          reflectionMapSource = scene.environment;
          reflectionMapTexture = scene.environment?.clone() ?? null;
          if (reflectionMapTexture) {
            reflectionMapTexture.mapping = THREE.UVMapping;
            reflectionMapTexture.wrapS = THREE.RepeatWrapping;
            reflectionMapTexture.offset.set(0, 0);
            reflectionMapTexture.needsUpdate = true;
          }
          reflectionMap.material.map = reflectionMapTexture;
          reflectionMap.material.needsUpdate = true;
        }
        if (reflectionMapTexture) {
          renderer.setScissor(previewX, previewY, previewWidth, previewHeight);
          renderer.setViewport(previewX, previewY, previewWidth, previewHeight);
          renderer.clearDepth();
          renderer.render(reflectionMapScene, reflectionMapCamera);
        }
      }
    } finally {
      renderer.autoClear = previousAutoClear;
      renderer.setScissorTest(false);
      renderer.setViewport(0, 0, viewportSize.x, viewportSize.y);
    }
  }
  if (modelReadyForReveal) {
    modelReadyForReveal = false;
    loadingScreen.ready();
    ui.showNavigationTip(Boolean(doorControls?.count));
  }
}

// Release hotspot DOM and animation bindings during Vite hot replacement.
if (import.meta.hot) import.meta.hot.dispose(() => {
  if (dynamicHdrMarkUpdateFrame) cancelAnimationFrame(dynamicHdrMarkUpdateFrame);
  if (dynamicHdrMarkSaveTimer !== null) saveDynamicHdrMarkEdits();
  if (dynamicHdrProbeRefreshTimer !== null) clearTimeout(dynamicHdrProbeRefreshTimer);
  doorControls?.dispose();
  greenStudio?.dispose();
  lightFloorReflection?.dispose();
  overviewTitle.geometry.dispose();
  overviewTitle.material.dispose();
  loadingScreen.dispose();
  performanceOverlay?.dispose();
  if (reflectionOrbVisibilityHandler) {
    window.removeEventListener("porsche-admin-visibility", reflectionOrbVisibilityHandler);
  }
  reflectionOrb?.geometry.dispose();
  reflectionOrb?.material.dispose();
  reflectionMap?.geometry.dispose();
  reflectionMap?.material.map?.dispose();
  reflectionMap?.material.dispose();
  reflectionMapScene?.children[0]?.geometry.dispose();
  reflectionMapScene?.children[0]?.material.dispose();
  dynamicHdrMarkEditor.remove();
  tireContactEditor.remove();
  tireParallax.dispose();
  tireParallaxLabel.remove();
  cabinFillLabel.remove();
  emissiveControls.remove();
  bloomThresholdLabel.remove();
  elasticOrbit.dispose();
  directionalLightLabel.remove();
  stillExportController.dispose();
  delete window.exportHighQualityStill;
});
