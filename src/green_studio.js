import * as THREE from "three";

export const GREEN_STUDIO = "green-studio";
export const STUDIO_REVISION = "dynamic-studio-white-only";

// Reference wall palette with a greener floor grade.
const palette = {
  wallTopEdge: "#283d34",
  wallTopCenter: "#506459",
  wallHorizonEdge: "#798e7b",
  wallHorizonCenter: "#b6bca6",
  floorHorizon: "#304e40",
  floorMiddle: "#829588",
  floorFront: "#b4beb2",
};

// Convert the sampled colors to scene-linear values before OutputPass applies
// Three's ACES curve. The same exposure compensation is used on wall and floor.
const acesInputInverse = new THREE.Matrix3().set(
  0.59719, 0.35458, 0.04823, 0.07600, 0.90834, 0.01566, 0.02840, 0.13383, 0.83777,
).invert();
const acesOutputInverse = new THREE.Matrix3().set(
  1.60475, -0.53108, -0.07367, -0.10208, 1.10813, -0.00605, -0.00327, -0.07276, 1.07602,
).invert();
const acesInverse = value => {
  const a = 1 - 0.983729 * value;
  const b = 0.0245786 - 0.432951 * value;
  const c = -0.000090537 - 0.238081 * value;
  return (-b + Math.sqrt(b * b - 4 * a * c)) / (2 * a);
};
function sceneColor(color) {
  const { r, g, b } = new THREE.Color(color);
  const v = new THREE.Vector3(r, g, b).applyMatrix3(acesOutputInverse);
  v.set(acesInverse(v.x), acesInverse(v.y), acesInverse(v.z));
  return v.applyMatrix3(acesInputInverse).multiplyScalar(0.6).max(new THREE.Vector3());
}

const forestPaint = new THREE.Color("#234b3a");
const forestHsl = forestPaint.getHSL({}, THREE.SRGBColorSpace);

const swatchPalettes = {
  0xc9c5bc: { // Chalk: warm limestone backdrop and light ivory floor.
    wallTopEdge: "#786e60", wallTopCenter: "#a29784",
    wallHorizonEdge: "#c1b6a3", wallHorizonCenter: "#e3dbca",
    floorHorizon: "#847968", floorMiddle: "#b9ad98", floorFront: "#ded5c4",
  },
  0x151719: { // Jet Black: slate charcoal with room for the contact shadow.
    wallTopEdge: "#15191f", wallTopCenter: "#262d36",
    wallHorizonEdge: "#353c45", wallHorizonCenter: "#515962",
    floorHorizon: "#252a30", floorMiddle: "#4b515a", floorFront: "#696f78",
  },
  0xba2029: { // Guards Red: red lacquer tones, not muted rose.
    wallTopEdge: "#491117", wallTopCenter: "#741a22",
    wallHorizonEdge: "#942731", wallHorizonCenter: "#ca5b61",
    floorHorizon: "#59242b", floorMiddle: "#a65a5f", floorFront: "#c99597",
  },
  0x294c70: { // Ocean Blue: cobalt and steel blue, without teal.
    wallTopEdge: "#152445", wallTopCenter: "#253c65",
    wallHorizonEdge: "#3e5882", wallHorizonCenter: "#879ecc",
    floorHorizon: "#283d63", floorMiddle: "#5c769d", floorFront: "#a3b4d0",
  },
};

function matchPaint(paint) {
  if (paint == null || paint === forestPaint.getHex()) return palette;
  const authored = swatchPalettes[paint];
  if (authored) {
    const saturation = paint === 0xc9c5bc ? 0.5 : paint === 0x151719 ? 0 : 1;
    if (saturation === 1) return authored;
    return Object.fromEntries(Object.entries(authored).map(([key, hex]) => {
      const { h, s, l } = new THREE.Color(hex).getHSL({}, THREE.SRGBColorSpace);
      return [key, new THREE.Color().setHSL(h, s * saturation, l, THREE.SRGBColorSpace)];
    }));
  }
  const swatch = new THREE.Color(paint).getHSL({}, THREE.SRGBColorSpace);
  // Carry over hue, but keep the studio desaturated and the floor light.
  const chroma = THREE.MathUtils.smoothstep(swatch.s, 0.02, forestHsl.s);
  const shift = swatch.h - forestHsl.h;
  return Object.fromEntries(Object.entries(palette).map(([key, value]) => {
    const hsl = new THREE.Color(value).getHSL({}, THREE.SRGBColorSpace);
    return [key, new THREE.Color().setHSL(
      hsl.h + shift, hsl.s * chroma, hsl.l, THREE.SRGBColorSpace,
    )];
  }));
}

function liftStudioWhites(colors) {
  return Object.fromEntries(Object.entries(colors).map(([key, value]) => {
    const { h, s, l } = new THREE.Color(value).getHSL({}, THREE.SRGBColorSpace);
    // Lift pale stops without washing out the dark or saturated stops.
    const weight = THREE.MathUtils.smoothstep(l, 0.61, 0.84)
      * (1 - THREE.MathUtils.smoothstep(s, 0.14, 0.35));
    if (weight === 0) return [key, value];
    return [key, new THREE.Color().setHSL(
      h, s * (1 - 0.38 * weight), THREE.MathUtils.lerp(l, 0.975, 0.72 * weight),
      THREE.SRGBColorSpace,
    )];
  }));
}

function halfFloatTexture(width, height, pixel, existing) {
  const data = existing?.image.data ?? new Uint16Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const color = pixel((x + 0.5) / width, (y + 0.5) / height);
      const offset = (x + y * width) * 4;
      data[offset] = THREE.DataUtils.toHalfFloat(color.x);
      data[offset + 1] = THREE.DataUtils.toHalfFloat(color.y);
      data[offset + 2] = THREE.DataUtils.toHalfFloat(color.z);
      data[offset + 3] = THREE.DataUtils.toHalfFloat(1);
    }
  }
  const texture = existing ?? new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.HalfFloatType);
  texture.colorSpace = THREE.LinearSRGBColorSpace;
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

function makeBackdrop(colors = palette, existing) {
  const topEdge = sceneColor(colors.wallTopEdge);
  const topCenter = sceneColor(colors.wallTopCenter);
  const lowEdge = sceneColor(colors.wallHorizonEdge);
  const lowCenter = sceneColor(colors.wallHorizonCenter);
  const low = new THREE.Vector3();
  const result = new THREE.Vector3();
  return halfFloatTexture(384, 192, (u, v) => {
    const center = Math.pow(Math.max(0, 1 - Math.abs(u - 0.52) * 2), 0.75);
    const down = THREE.MathUtils.smoothstep(1 - v, 0, 0.62);
    result.copy(topEdge).lerp(topCenter, center);
    low.copy(lowEdge).lerp(lowCenter, center);
    return result.lerp(low, down);
  }, existing);
}

function softbox(direction, up, width, height, rgb, power) {
  const normal = new THREE.Vector3(...direction).normalize();
  const right = new THREE.Vector3(...up).cross(normal).normalize();
  const vertical = normal.clone().cross(right);
  return { normal, right, vertical, width, height, rgb: new THREE.Vector3(...rgb), power };
}

function makeLighting() {
  // Preserve the original softbox luminance and shape, but remove all hue.
  const neutral = ([r, g, b]) => {
    const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    return [luma, luma, luma];
  };
  const [fillLevel] = neutral([0.84, 1, 0.91]);
  const boxes = [
    softbox([0.08, 1, -0.25], [0, 0, 1], 1.10, 0.42, neutral([0.68, 0.90, 0.80]), 3.8),
    softbox([-0.55, 0.30, -1], [0, 1, 0], 0.78, 0.32, neutral([1, 0.87, 0.68]), 2.9),
    softbox([0.90, 0.24, 0.32], [0, 1, 0], 0.50, 0.65, neutral([0.63, 0.86, 0.78]), 1.35),
  ];
  const direction = new THREE.Vector3();
  const color = new THREE.Vector3();
  const texture = halfFloatTexture(512, 256, (u, v) => {
    const phi = (u - 0.5) * Math.PI * 2;
    const elevation = (v - 0.5) * Math.PI;
    const ring = Math.cos(elevation);
    direction.set(Math.cos(phi) * ring, Math.sin(elevation), Math.sin(phi) * ring);
    const fill = 0.14 + 0.09 * Math.max(0, direction.y);
    color.setScalar(fill * fillLevel);
    for (const box of boxes) {
      const facing = direction.dot(box.normal);
      if (facing <= 0) continue;
      const across = Math.abs(direction.dot(box.right) / (facing * box.width));
      const tall = Math.abs(direction.dot(box.vertical) / (facing * box.height));
      const shape = (1 - THREE.MathUtils.smoothstep(across, 0.45, 1.25))
        * (1 - THREE.MathUtils.smoothstep(tall, 0.45, 1.25));
      color.addScaledVector(box.rgb, shape * box.power);
    }
    return color;
  });
  texture.mapping = THREE.EquirectangularReflectionMapping;
  return texture;
}

export function createGreenStudio() {
  const backdrop = makeBackdrop();
  const lighting = makeLighting();
  const material = new THREE.ShaderMaterial({
    // The projected shadow planes are fractions of a millimeter above
    // this opaque floor. Bias only its depth to keep them visible at grazing angles.
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 4,
    uniforms: {
      horizon: { value: sceneColor(palette.floorHorizon) },
      middle: { value: sceneColor(palette.floorMiddle) },
      foreground: { value: sceneColor(palette.floorFront) },
      inverseExposure: { value: 1 },
    },
    vertexShader: /* glsl */ `
      varying vec3 worldPosition;
      void main() {
        vec4 p = modelMatrix * vec4(position, 1.);
        worldPosition = p.xyz;
        gl_Position = projectionMatrix * viewMatrix * p;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 worldPosition;
      uniform vec3 horizon, middle, foreground;
      uniform float inverseExposure;
      void main() {
        vec3 ray = normalize(cameraPosition - worldPosition);
        float drop = max(0., ray.y);
        vec3 color = mix(horizon, middle, smoothstep(.006, .094, drop));
        color = mix(color, foreground, smoothstep(.070, .200, drop));
        gl_FragColor = vec4(color * inverseExposure, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(240, 240), material);
  floor.rotation.x = -Math.PI / 2;
  floor.visible = false;
  let lastPaintKey = forestPaint.getHex();
  let lastBrightWhite = false;
  return {
    backdrop, floor,
    get lighting() { return lighting; },
    get paintHex() { return "#" + lastPaintKey.toString(16).padStart(6, "0"); },
    setPaint(paint, brightWhite = false) {
      const key = paint == null ? forestPaint.getHex() : new THREE.Color(paint).getHex();
      if (key === lastPaintKey && brightWhite === lastBrightWhite) return;
      const baseColors = matchPaint(key);
      const colors = brightWhite ? liftStudioWhites(baseColors) : baseColors;
      makeBackdrop(colors, backdrop);
      material.uniforms.horizon.value.copy(sceneColor(colors.floorHorizon));
      material.uniforms.middle.value.copy(sceneColor(colors.floorMiddle));
      material.uniforms.foreground.value.copy(sceneColor(colors.floorFront));
      lastPaintKey = key;
      lastBrightWhite = brightWhite;
    },
    updateExposure(exposure) {
      material.uniforms.inverseExposure.value = 1 / Math.max(0.001, exposure);
      return material.uniforms.inverseExposure.value;
    },
    dispose() {
      backdrop.dispose();
      lighting.dispose();
      floor.geometry.dispose();
      material.dispose();
    },
  };
}
