import * as THREE from "three";

export const GREEN_STUDIO = "green-studio";
export const STUDIO_REVISION = "dynamic-studio-neutral-white-lateral-mirror-editable-dark-features-v11";
export const DYNAMIC_HDR_MARK_DEFAULTS = Object.freeze({
  broadShadow: Object.freeze({ u: 0.48, v: 0.53, width: 0.035, height: 0.14, strength: 0.96, blur: 0.5 }),
  centerStand: Object.freeze({ u: 0.71, v: 0.58, width: 0.012, height: 0.22, strength: 0.96, blur: 0.5 }),
  sideStand: Object.freeze({ u: 0.59, v: 0.70, width: 0.014, height: 0.16, strength: 0.96, blur: 0.5 }),
});

// Reference wall palette with a greener floor grade.
const palette = {
  wallTopEdge: "#263c2d",
  wallTopCenter: "#435e48",
  wallHorizonEdge: "#718f75",
  wallHorizonCenter: "#a5bba3",
  floorHorizon: "#2c4834",
  floorMiddle: "#66876c",
  floorFront: "#9bb29c",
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

// Option A: muted green-gray wall only. Floor retains its prior Oak Green grade.
const oakGreenWallPalette = {
  ...palette,
  wallTopEdge: "#303b34",
  wallTopCenter: "#3e463f",
  wallHorizonEdge: "#5a6860",
  wallHorizonCenter: "#748178",
};

const forestPaint = new THREE.Color("#384d3d");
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
  0x5697b3: { // Ocean Blue: muted cool-blue sky and coordinated blue-gray floor.
    // Preserve the existing studio's four-stop backdrop and sharp floor horizon.
    wallTopEdge: "#24475b", wallTopCenter: "#416b82",
    wallHorizonEdge: "#83adbd", wallHorizonCenter: "#a6c9d5",
    floorHorizon: "#365c70", floorMiddle: "#6c98aa", floorFront: "#a1bdc7",
  },
  0x294c70: { // Ocean Blue: cobalt and steel blue, without teal.
    wallTopEdge: "#152445", wallTopCenter: "#253c65",
    wallHorizonEdge: "#3e5882", wallHorizonCenter: "#879ecc",
    floorHorizon: "#283d63", floorMiddle: "#5c769d", floorFront: "#a3b4d0",
  },
};

function matchPaint(paint) {
  if (paint == null || paint === forestPaint.getHex()) return oakGreenWallPalette;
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

// Derive the floor palette from the SAME wall gradient colors for every paint.
// This keeps the horizon separation, while preventing independently authored
// floor colors from drifting toward green/gray when the wall is blue.
function matchingFloorColors(colors) {
  const asColor = value => new THREE.Color(value);
  const topEdge = asColor(colors.wallTopEdge);
  const topCenter = asColor(colors.wallTopCenter);
  const horizonEdge = asColor(colors.wallHorizonEdge);
  const horizonCenter = asColor(colors.wallHorizonCenter);
  return {
    floorHorizon: topEdge.clone().lerp(topCenter, 0.26),
    floorMiddle: topCenter.clone().lerp(horizonEdge, 0.72),
    floorFront: horizonEdge.clone().lerp(horizonCenter, 0.78),
  };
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

// For Original White only: further lighten the dark charcoal stops of the Dynamic
// studio without changing the brighter gray stops or any other paint palette.
function lightenWhiteDarkStops(colors) {
  return Object.fromEntries(Object.entries(colors).map(([key, value]) => {
    const { h, s, l } = new THREE.Color(value).getHSL({}, THREE.SRGBColorSpace);
    const darkWeight = 1 - THREE.MathUtils.smoothstep(l, 0.38, 0.72);
    return [key, new THREE.Color().setHSL(
      h, s, Math.min(1, l + 0.25 * darkWeight), THREE.SRGBColorSpace,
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

function makeLighting(existing, marks = DYNAMIC_HDR_MARK_DEFAULTS) {
  // Neutral-light comparison: pure white fill and softboxes. Their positions,
  // sizes and strengths stay intact, but no hue enters the reflection map.
  const fillLevel = 1.0;
  const white = [1, 1, 1];
  // Keep the copied source half fixed in texture space; the scene rotation
  // rotates the completed environment, rather than changing which half is copied.
  const mirrorNormal = new THREE.Vector3(1, 0, 0);
  const boxes = [
    softbox([0.08, 1, 0], [0, 0, 1], 1.10, 0.42, white, 3.8),
    softbox([-0.55, 0.30, -1], [0, 1, 0], 0.78, 0.32, white, 2.9),
    softbox([0.90, 0.24, 0.32], [0, 1, 0], 0.50, 0.65, white, 1.35),
  ];
  const direction = new THREE.Vector3();
  const color = new THREE.Vector3();
  const wrappedUDistance = (u, center) => {
    const distance = Math.abs(u - center);
    return Math.min(distance, 1 - distance);
  };
  const markFalloff = (distance, edgeStart, edgeEnd, blur) => {
    if (blur === 0) return distance < edgeEnd ? 1 : 0;
    const transition = (edgeEnd - edgeStart) * blur * 2;
    return 1 - THREE.MathUtils.smoothstep(distance, Math.max(0, edgeEnd - transition), edgeEnd);
  };
  const texture = halfFloatTexture(512, 256, (u, v) => {
    const phi = (u - 0.5) * Math.PI * 2;
    const elevation = (v - 0.5) * Math.PI;
    const ring = Math.cos(elevation);
    direction.set(Math.cos(phi) * ring, Math.sin(elevation), Math.sin(phi) * ring);
    // Mirroring U alone flips front/back. Reflect across the car's lateral plane
    // so the lighting also reads as left/right symmetry in the car reflections.
    const side = direction.dot(mirrorNormal);
    if (side < 0) direction.addScaledVector(mirrorNormal, -2 * side);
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
    // Match the Light HDR shadows and stands; the source half is mirrored above.
    const mapU = (Math.atan2(direction.z, direction.x) / (Math.PI * 2) + 1.5) % 1;
    const mapV = Math.asin(THREE.MathUtils.clamp(direction.y, -1, 1)) / Math.PI + 0.5;
    const broadDistance = Math.hypot(
      wrappedUDistance(mapU, marks.broadShadow.u) / marks.broadShadow.width,
      (mapV - marks.broadShadow.v) / marks.broadShadow.height,
    );
    const broadShadow = markFalloff(broadDistance, 0.45, 1, marks.broadShadow.blur)
      * marks.broadShadow.strength;
    const centerStand = markFalloff(
      wrappedUDistance(mapU, marks.centerStand.u),
      marks.centerStand.width / 3,
      marks.centerStand.width,
      marks.centerStand.blur,
    ) * markFalloff(
      Math.abs(mapV - marks.centerStand.v),
      marks.centerStand.height * (0.18 / 0.22),
      marks.centerStand.height,
      marks.centerStand.blur,
    ) * marks.centerStand.strength;
    const sideStand = markFalloff(
      wrappedUDistance(mapU, marks.sideStand.u),
      marks.sideStand.width * (0.006 / 0.014),
      marks.sideStand.width,
      marks.sideStand.blur,
    ) * markFalloff(
      Math.abs(mapV - marks.sideStand.v),
      marks.sideStand.height * (0.11 / 0.16),
      marks.sideStand.height,
      marks.sideStand.blur,
    ) * marks.sideStand.strength;
    color.multiplyScalar(1 - Math.max(broadShadow, centerStand, sideStand));
    return color;
  }, existing);
  texture.mapping = THREE.EquirectangularReflectionMapping;
  return texture;
}

export function createGreenStudio(marks = DYNAMIC_HDR_MARK_DEFAULTS) {
  const backdrop = makeBackdrop();
  let lighting = makeLighting(undefined, marks);
  const material = new THREE.ShaderMaterial({
    // The projected shadow planes are fractions of a millimeter above
    // this opaque floor. Bias only its depth to keep them visible at grazing angles.
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 16,
    uniforms: {
      horizon: { value: sceneColor(matchingFloorColors(palette).floorHorizon) },
      middle: { value: sceneColor(matchingFloorColors(palette).floorMiddle) },
      foreground: { value: sceneColor(matchingFloorColors(palette).floorFront) },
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
    setLightingMarks(nextMarks) {
      makeLighting(lighting, nextMarks);
    },
    setPaint(paint, brightWhite = false) {
      const key = paint == null ? forestPaint.getHex() : new THREE.Color(paint).getHex();
      if (key === lastPaintKey && brightWhite === lastBrightWhite) return;
      const baseColors = matchPaint(key);
      const colors = brightWhite ? lightenWhiteDarkStops(liftStudioWhites(baseColors)) : baseColors;
      // Original White only: gently lift the brightest background stop, without
      // forcing it to pure white. The matching floor inherits this adjustment.
      if (brightWhite) {
        colors.wallHorizonCenter = new THREE.Color(colors.wallHorizonCenter)
          .lerp(new THREE.Color("#ffffff"), 0.28);
      }
      makeBackdrop(colors, backdrop);
      // Match the Oak Green floor to its active wall palette too, rather than
      // deriving it from the older, more saturated reference-green palette.
      const floorColors = matchingFloorColors(colors);
      material.uniforms.horizon.value.copy(sceneColor(floorColors.floorHorizon));
      material.uniforms.middle.value.copy(sceneColor(floorColors.floorMiddle));
      material.uniforms.foreground.value.copy(sceneColor(floorColors.floorFront));
      lastPaintKey = key;
      lastBrightWhite = brightWhite;
    },
    updateExposure(exposure, brightness = 1) {
      material.uniforms.inverseExposure.value = brightness / Math.max(0.001, exposure);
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
