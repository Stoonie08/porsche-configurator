import { createLocalReflections } from "./local_reflections.js";
let localReflections = null;
import { createGreenStudio, GREEN_STUDIO, STUDIO_REVISION } from "./green_studio.js";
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
let darkBlurredPanorama = null;
// A separate, low-frequency HDRI for Dark studio. The original HDRI stays
// untouched for Light/Dynamic and for the neutral reflection materials.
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

let greenStudio = null;
let groundMesh = null;
let backgroundMode = GREEN_STUDIO;
let timeOfDay = "day";
let timeVariants = null;
let timeVariantRoot = null;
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
      if (!material || !material.isMeshStandardMaterial) return material;
      const part = `${object.name} ${material.name}`;
      if (!rimPartPattern.test(part) || rimExcludePattern.test(part)) return material;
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
      if ((!reflectiveDetailNames.test(partName) && !crestMaterialName.test(material.name))
        || reflectiveDetailExclude.test(partName)) return material;
      if (material.userData?.neutralDetailReflection) {
        neutralDetailMaterials.add(material);
        return material;
      }
      const isolated = material.clone();
      isolated.userData.neutralDetailReflection = true;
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
    material.envMap = backgroundMode === GREEN_STUDIO && panorama ? panorama : null;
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
  syncStudioPaint();
}
function applyTimeVariant() {
  timeVariants?.apply(timeOfDay);
  if (timeVariants) refreshTimePaintMaterials();
  updateDynamicCrestMetalness();
}
let groundMaterial = null;
// Floor settings: used both at model load and when switching Day/Night.
const groundSettings = {
  day: { color: "#d7dddf", roughness: 0.1 },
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

function setNavigationLimits(view = capture()) {
  navigationInterior = Boolean(view.interior);
  const tire = activeView === "Tire" && !navigationInterior;
  controls.enablePan = false; // Keep the orbit pivot centered.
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
  controls.maxDistance = exteriorMaxDistance;
  controls.minDistance = tire ? closeupMinDistance
    : Math.max(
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
  if (activeView !== "Tire" || view.interior) return view;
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
scene.environmentRotation.y = THREE.MathUtils.degToRad(184);
scene.backgroundRotation.y = scene.environmentRotation.y;

// Camera
const camera = new THREE.PerspectiveCamera(
  50,
  viewer.clientWidth / viewer.clientHeight,
  0.01,
  100,
);

camera.position.set(5, 3, 5);

// Renderer
const renderer = new THREE.WebGLRenderer({
  antialias: true,
  preserveDrawingBuffer: true, // Allows reliable PNG capture after composer.render().
});

renderer.setSize(viewer.clientWidth, viewer.clientHeight);
// Match display pixel density, capped at 2x.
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
  const distance = framingBounds ? framingBounds.distanceToPoint(camera.position) : Infinity;
  const strength = dofSettings.enabled && framingBounds
    ? 1 - THREE.MathUtils.smoothstep(distance, dofSettings.nearDistance, dofSettings.farDistance)
    : 0;
  const blend = 1 - Math.exp(-dt / 0.22);
  dofAmount += (strength - dofAmount) * blend;
  if (dofSettings.autoFocus && dofModel && (dofNeedsRefocus || (dofAmount > 0.001 && now - dofLastFocusTime > 120))) {
    camera.updateMatrixWorld();
    dofRay.setFromCamera(dofCenter, camera);
    dofHits.length = 0;
    dofRay.intersectObject(dofModel, true, dofHits);
    const hit = dofHits.find((entry) => {
      for (let object = entry.object; object; object = object.parent) {
        if (!object.visible) return false;
      }
      return true;
    });
    // Focus on the car under the center of the viewer; use the orbit target if missed.
    dofPoint.copy(hit ? hit.point : controls.target).applyMatrix4(camera.matrixWorldInverse);
    dofFocusTarget = Math.max(camera.near, -dofPoint.z);
    dofHits.length = 0;
    dofLastFocusTime = now;
  }
  if (!dofSettings.autoFocus) dofFocusTarget = dofSettings.focus;
  if (dofNeedsRefocus) {
    bokeh.uniforms.focus.value = dofFocusTarget;
    dofNeedsRefocus = false;
    dofAmount = 0;
  } else {
    bokeh.uniforms.focus.value += (dofFocusTarget - bokeh.uniforms.focus.value) * blend;
  }
  bokeh.uniforms.aperture.value = dofSettings.aperture * dofAmount;
  bokeh.uniforms.maxblur.value = dofSettings.maxblur * dofAmount;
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
  slider.value = "0";
  slider.id = `hdr-tilt-${axis}`;
  slider.style.width = "100%";
  label.htmlFor = slider.id;
  const updateCaption = () => { caption.textContent = `${title}: ${slider.value}°`; };
  updateCaption();
  slider.addEventListener("input", () => {
    scene.environmentRotation[axis] = THREE.MathUtils.degToRad(Number(slider.value));
    scene.backgroundRotation[axis] = scene.environmentRotation[axis];
    updateCaption();
  });
  // Capture local reflections once on release, rather than throughout dragging.
  slider.addEventListener("change", () => localReflections?.refresh());
  label.append(caption, slider);
  hdriControls.insertBefore(label, document.querySelector("#dev-fine-adjustments"));
  hdrTiltControls.push({ slider, updateCaption });
}
const resetHdrTilt = document.createElement("button");
resetHdrTilt.type = "button";
resetHdrTilt.textContent = "Reset HDR tilt";
resetHdrTilt.addEventListener("click", () => {
  scene.environmentRotation.x = scene.environmentRotation.z = 0;
  scene.backgroundRotation.x = scene.backgroundRotation.z = 0;
  for (const { slider, updateCaption } of hdrTiltControls) {
    slider.value = "0";
    updateCaption();
  }
  localReflections?.refresh();
});
hdriControls.insertBefore(resetHdrTilt, document.querySelector("#dev-fine-adjustments"));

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
    darkBlurredPanorama?.dispose();
    darkBlurredPanorama = makeSoftDarkHdri(texture);
    updateNeutralRimReflections();
    updateNeutralDetailReflections();
    if (backgroundMode !== GREEN_STUDIO) applyStudioPreset();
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
const sun = new THREE.DirectionalLight(0xffffff, 3);

sun.position.set(3, 6, 4);
sun.castShadow = true;
sun.shadow.intensity = 1;

sun.shadow.mapSize.set(2048, 2048);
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

function applyStudioPreset() {
  // Local probes remain enabled; Dynamic captures exclude the tinted studio surfaces.
  localReflections?.setEnabled(true);
  localReflections?.refresh();
  const night = timeOfDay === "night";
  wheelFill.visible = !night && (backgroundMode === GREEN_STUDIO || backgroundMode === "studio");
  const green = backgroundMode === GREEN_STUDIO;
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
      greenStudio = createGreenStudio();
      scene.add(greenStudio.floor);
    }
    syncStudioPaint();
    scene.background = greenStudio.backdrop;
    sun.intensity = night ? 0 : 0.40;
    updateGreenExposure();
  } else {
    delete renderer.domElement.dataset.dynamicStudio;
    const studioColor = night ? "#b2b2b2" : "#d7dddf";
    scene.background = new THREE.Color(darkStudio ? "#191c22" : studioColor);
    scene.environment = darkStudio ? (darkBlurredPanorama ?? panorama) : panorama;
    scene.backgroundIntensity = darkStudio ? 0.08 : (night ? 0.12 : 0.3);
    // Night mode uses the darkened HDRI only for the Light studio.
    scene.environmentIntensity = night ? 0.2 : 0.5;
    sun.intensity = darkStudio ? (night ? 0 : 0.55) : (night ? 0 : 3);
  }
  if (groundMesh) {
    groundMesh.visible = !green;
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
  rampDuration: 550, // Milliseconds of continuous movement to reach full speed.
  pauseReset: 200, // Restart gently after a pause.
};
installNavigationRamp(controls, renderer.domElement, navigationFeel);

function installNavigationRamp(orbit, element, settings) {
  const pointers = new Set();
  const drag = { start: null, last: null };
  const wheel = { start: null, last: null, direction: 0 };
  const reset = (state) => { state.start = null; state.last = null; };
  function progress(state, now) {
    if (state.last === null || now - state.last > settings.pauseReset) {
      state.start = now;
    }
    state.last = now;
    const t = Math.min(1, Math.max(0, (now - state.start) / settings.rampDuration));
    return t * t * (3 - 2 * t);
  }
  function setDragSpeed(amount) {
    orbit.rotateSpeed = (settings.rotateStart + (settings.rotateMax - settings.rotateStart) * amount)
      * (navigationInterior ? interiorRotationSettings.speedMultiplier : 1);
    orbit.zoomSpeed = (settings.zoomStart + (settings.zoomMax - settings.zoomStart) * amount)
      * (navigationInterior ? interiorZoomSpeedMultiplier : 1);
  }
  setDragSpeed(0);
  // Capture listeners run before OrbitControls consumes each input event.
  element.addEventListener("pointerdown", (event) => {
    pointers.add(event.pointerId);
    reset(drag);
    setDragSpeed(0);
  }, { capture: true });
  element.addEventListener("pointermove", (event) => {
    if (!orbit.enabled || !pointers.has(event.pointerId)) return;
    setDragSpeed(progress(drag, performance.now()));
  }, { capture: true });
  function endPointer(event) {
    pointers.delete(event.pointerId);
    reset(drag);
    setDragSpeed(0);
  }
  window.addEventListener("pointerup", endPointer, { capture: true });
  window.addEventListener("pointercancel", endPointer, { capture: true });
  window.addEventListener("blur", () => {
    pointers.clear();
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
}


// Elastic lower orbit limit. Angles are measured down from the top.
const elasticOrbitSettings = {
  startAngle: 90,
  stopAngle: 100,
  resistance: 2.5, // Higher = harder to drag beyond 90 degrees.
  returnDuration: 200, // Milliseconds to return on release.
};

controls.screenSpacePanning = false;
const elasticOrbit = installElasticOrbit(
  controls,
  camera,
  elasticOrbitSettings,
);

function installElasticOrbit(orbit, orbitCamera, settings) {
  const start = THREE.MathUtils.degToRad(settings.startAngle);
  const stop = THREE.MathUtils.degToRad(settings.stopAngle);
  const zone = stop - start;
  const offset = new THREE.Vector3();
  const spherical = new THREE.Spherical();
  const originalUpdate = orbit.update.bind(orbit);
  let dragging = false;
  let returning = null;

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
      angle > start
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
      return changed;
    }
    const before = readAngle();
    orbit.maxPolarAngle = dragging ? stop : start;
    const changed = originalUpdate(...args);
    const after = readAngle();

    if (dragging && after > start && after > before) {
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
    return changed;
  };

  return {
    cancel() {
      dragging = false;
      returning = null;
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
  paint(color) {
    selectedPaintColor = color;
    paintMaterials.forEach(({ material, original }) => {
      if (color === null) {
        material.color.copy(original);
      } else {
        material.color.set(color);
      }
    });
    syncStudioPaint();
    // Keep the Dynamic studio gradient and floor synchronized with the paint.
    if (backgroundMode === GREEN_STUDIO) applyStudioPreset();
  },

  view(name) {
    activeView = name;
    autoFrame = name !== "Tire" && !presets[name]?.interior;
    moveTo(autoFrame ? fitView(presets[name]) : presets[name]);
  },

  restore(view) {
    autoFrame = false;
    activeView = view.name === "Tire" ? "Tire" : "Custom";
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
      scene.environmentRotation.y = THREE.MathUtils.degToRad(value);
      scene.backgroundRotation.y = scene.environmentRotation.y;
      localReflections?.refresh();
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
    isolateRimMaterials(timeVariantRoot);
    isolateReflectiveDetails(timeVariantRoot);
    timeVariants = gltf.userData.timeVariantsController;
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
        const hidden = [greenStudio?.floor, groundMesh, contactShadowPlane]
          .filter(Boolean).map(object => [object, object.visible]);
        scene.background = new THREE.Color(0x808080);
        for (const [object] of hidden) object.visible = false;
        return () => {
          scene.background = previousBackground;
          for (const [object, visible] of hidden) object.visible = visible;
        };
      },
    });
    localReflections.setEnabled(true);
    window.refreshLocalReflections = () => localReflections?.refresh();
    const groundY = carBounds.min.y - 0.005;

    // Ground fade texture
    const fadeCanvas = document.createElement("canvas");
    fadeCanvas.width = 512;
    fadeCanvas.height = 512;

    const ctx = fadeCanvas.getContext("2d");
    const gradient = ctx.createRadialGradient(256, 256, 100, 256, 256, 250);

    gradient.addColorStop(0, "white");
    gradient.addColorStop(1, "black");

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

            float radius =
              length((shadowUV - 0.5) * 6.0);

            float groundFade =
              1.0 - smoothstep(
                2.34375,
                5.859375,
                radius
              );

            gl_FragColor = vec4(
              0.0,
              0.0,
              0.0,
              shadow *
              opacity *
              groundFade
            );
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
    sun.target.position.set(0, groundY + 0.5, 0);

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
        position: [3.242937566664891, -0.12440124618559677, -3.440672121647491],
        target: [0, 0, 0],
        fov: 20,
        preserveDesktopFraming: true,
      },
    };

    // Fit the initial full-car view using the actual viewer dimensions.
    if (autoFrame && presets[activeView]) {
      applyView(fitView(presets[activeView]));
      controls.saveState();
    }

    // Switch before revealing the model; keep paint controls in sync.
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

// High-quality still export: temporarily render the existing composer at a larger
// resolution, preserving the camera and all enabled postprocessing passes.
let exportingStill = false;
const stillButton = document.createElement("button");
stillButton.type = "button";
stillButton.id = "viewer-render-image";
stillButton.setAttribute("aria-label", "High quality render");
stillButton.title = "Render current view as high-quality PNG";
stillButton.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h3l2-2h6l2 2h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1Z"/><circle cx="12" cy="13" r="3.5"/></svg>`;
// Match the eye/visibility button's actual theme styles, including hover rules
// via the shared class, and position immediately beside it in the viewer.
const visibilityButton = document.querySelector("#toggle-viewer-overlays");
// The eye icon sits at the far RIGHT edge of the viewer, so the camera must
// be placed to its LEFT (placing it to the right clips it out of view).
viewer.appendChild(stillButton);
function syncRenderButtonStyle() {
  if (!visibilityButton) return;
  const eye = visibilityButton.getBoundingClientRect();
  const container = viewer.getBoundingClientRect();
  if (!eye.width || !eye.height) return;
  const style = getComputedStyle(visibilityButton);
  Object.assign(stillButton.style, {
    position: "absolute",
    top: `${eye.top - container.top}px`,
    left: `${eye.left - container.left - eye.width - 8}px`,
    right: "auto",
    bottom: "auto",
    width: `${eye.width}px`,
    height: `${eye.height}px`,
    padding: "0",
    margin: "0",
    border: style.border,
    borderRadius: style.borderRadius,
    background: style.backgroundColor,
    color: style.color,
    boxShadow: style.boxShadow,
    opacity: style.opacity,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    visibility: "visible",
    pointerEvents: "auto",
    cursor: "pointer",
    zIndex: "100",
    boxSizing: "border-box"
  });
  const eyeSvg = visibilityButton.querySelector("svg");
  const cameraSvg = stillButton.querySelector("svg");
  if (eyeSvg && cameraSvg) {
    const icon = eyeSvg.getBoundingClientRect();
    cameraSvg.style.width = `${icon.width || 18}px`;
    cameraSvg.style.height = `${icon.height || 18}px`;
  }
}
stillButton.addEventListener("mouseenter", () => { stillButton.style.filter = "brightness(1.15)"; });
stillButton.addEventListener("mouseleave", () => { stillButton.style.filter = ""; });
requestAnimationFrame(syncRenderButtonStyle);
setTimeout(syncRenderButtonStyle, 250);
window.addEventListener("resize", syncRenderButtonStyle);
if (typeof ResizeObserver !== "undefined") new ResizeObserver(syncRenderButtonStyle).observe(viewer);
// Keep the icon in sync with the site's light/dark theme.
new MutationObserver(syncRenderButtonStyle).observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-theme"] });
const stillPanel = document.createElement("div");
Object.assign(stillPanel.style, {
  display: "none", position: "fixed", zIndex: "101",
  width: "min(210px, calc(100vw - 24px))", padding: "14px", boxSizing: "border-box",
  border: "1px solid rgba(255,255,255,.55)", borderRadius: "20px",
  background: "rgba(225,230,234,.18)", backdropFilter: "blur(16px) saturate(130%)",
  webkitBackdropFilter: "blur(16px) saturate(130%)",
  color: "#202528", font: "13px system-ui, sans-serif",
  boxShadow: "0 8px 22px rgba(30,35,40,.09)"
});
stillPanel.innerHTML = `
  <div style="font-weight:650;font-size:16px;margin-bottom:10px">Capture</div>
  <label for="still-resolution" style="display:block;font-size:13px;font-weight:600;margin-bottom:6px">Output resolution</label>
  <select id="still-resolution" aria-label="Output resolution" style="display:block;width:100%;box-sizing:border-box;padding:10px 12px;border:1px solid rgba(90,100,110,.18);border-radius:12px;background:rgba(255,255,255,.77);color:#202528;font:14px system-ui,sans-serif;margin-bottom:10px">
    <option value="1920">1080p</option>
    <option value="3840" selected>4K</option>
    <option value="7680">8K</option>
  </select>
  <label style="display:flex;align-items:center;gap:8px;margin:0 0 10px;font-size:12px;cursor:pointer"><input id="still-masked" type="checkbox" checked style="accent-color:#202528">Also save transparent PNG (car only)</label>
  <button id="still-export" style="display:block;width:100%;padding:10px;border:1px solid rgba(255,255,255,.25);border-radius:12px;background:#202528;color:#fff;font:600 14px system-ui;cursor:pointer">Capture</button>
  <div id="still-status" role="status" style="display:none;margin-top:8px;line-height:1.35;color:#4e565c;font-size:11px;overflow-wrap:anywhere" aria-live="polite"></div>
`;
document.body.append(stillPanel);
function positionStillPanel() {
  if (stillPanel.style.display === "none") return;
  const buttonRect = stillButton.getBoundingClientRect();
  const viewerRect = viewer.getBoundingClientRect();
  // The panel is fixed to the viewport; recalculate from the button on scroll.
  if (viewerRect.bottom <= 0 || viewerRect.top >= window.innerHeight) {
    stillPanel.style.display = "none";
    return;
  }
  const panelWidth = stillPanel.offsetWidth;
  const panelHeight = stillPanel.offsetHeight;
  const left = Math.max(12, Math.min(buttonRect.right - panelWidth, window.innerWidth - panelWidth - 12));
  const below = buttonRect.bottom + 10;
  const above = buttonRect.top - panelHeight - 10;
  const top = below + panelHeight <= Math.min(window.innerHeight - 12, viewerRect.bottom)
    ? below : (above >= Math.max(12, viewerRect.top) ? above : Math.max(12, Math.min(below, window.innerHeight - panelHeight - 12)));
  stillPanel.style.left = `${left}px`;
  stillPanel.style.top = `${top}px`;
  stillPanel.style.right = "auto";
}
stillButton.addEventListener("click", () => {
  const isOpening = stillPanel.style.display === "none";
  stillPanel.style.display = isOpening ? "block" : "none";
  if (isOpening) positionStillPanel();
});
window.addEventListener("scroll", positionStillPanel, { passive: true });
window.addEventListener("resize", positionStillPanel);
if (typeof ResizeObserver !== "undefined") new ResizeObserver(positionStillPanel).observe(viewer);
const stillStatus = stillPanel.querySelector("#still-status");
const stillExport = stillPanel.querySelector("#still-export");
new MutationObserver(() => { stillStatus.style.display = stillStatus.textContent.trim() ? "block" : "none"; }).observe(stillStatus, { childList: true, characterData: true, subtree: true });

async function exportHighQualityStill({ longEdge = 3840, masked = false } = {}) {
  if (exportingStill) return;
  const vw = Math.max(1, viewer.clientWidth);
  const vh = Math.max(1, viewer.clientHeight);
  const aspect = vw / vh;
  const outputW = Math.round(aspect >= 1 ? longEdge : longEdge * aspect);
  const outputH = Math.round(aspect >= 1 ? longEdge / aspect : longEdge);
  const factor = 2; // Always supersample at 2×
  const renderW = outputW * factor;
  const renderH = outputH * factor;
  const maxTexture = renderer.capabilities.maxTextureSize;
  if (Math.max(renderW, renderH) > maxTexture) {
    throw new Error(`GPU texture limit is ${maxTexture}px. Choose a lower resolution.`);
  }
  if (renderW * renderH > 36000000) {
    throw new Error("Requested render is too large for safe browser capture. Choose a lower resolution.");
  }
  exportingStill = true;
  const previousAspect = camera.aspect;
  const previousPixelRatio = renderer.getPixelRatio();
  const previousSize = renderer.getSize(new THREE.Vector2());
  const previousComposerRatio = composer._pixelRatio;
  const previousShadowNeedsUpdate = renderer.shadowMap.needsUpdate;
  const previousBackground = scene.background;
  const previousOverrideMaterial = scene.overrideMaterial;
  const previousAutoShadowUpdate = renderer.shadowMap.autoUpdate;
  try {
    stillStatus.textContent = `Rendering ${renderW} × ${renderH}…`;
    stillExport.disabled = true;
    // Yield to paint the status before the synchronous GPU work.
    await new Promise(resolve => requestAnimationFrame(resolve));
    renderer.setPixelRatio(1);
    renderer.setSize(renderW, renderH, false);
    composer.setPixelRatio(1);
    composer.setSize(renderW, renderH);
    camera.aspect = outputW / outputH;
    camera.updateProjectionMatrix();
    renderer.shadowMap.needsUpdate = true;
    composer.render();
    const source = renderer.domElement;
    let blob;
    if (factor === 1) {
      blob = await new Promise(resolve => source.toBlob(resolve, "image/png"));
    } else {
      const canvas = document.createElement("canvas");
      canvas.width = outputW;
      canvas.height = outputH;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Unable to create output canvas.");
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(source, 0, 0, outputW, outputH);
      blob = await new Promise(resolve => canvas.toBlob(resolve, "image/png"));
    }
    if (!blob) throw new Error("PNG encoding failed.");
    const safeFilenamePart = (value) => String(value || "Unknown")
      .trim().replace(/[^a-z0-9]+/gi, "-").replace(/^-+|-+$/g, "") || "Unknown";
    const paintLabel = document.querySelector("#paint-label")?.textContent?.trim() || "White";
    const viewLabel = activeView === "Custom" ? "Custom-View" : activeView;
    const basename = `${safeFilenamePart(paintLabel)}-${safeFilenamePart(viewLabel)}`;
    function downloadPng(png, filename) {
      const url = URL.createObjectURL(png);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    }
    downloadPng(blob, `${basename}.png`);

    if (masked) {
      if (!dofModel) throw new Error("Car model not ready for transparent capture.");
      stillStatus.textContent = "Generating car-only transparency mask…";
      await new Promise(resolve => requestAnimationFrame(resolve));
      // Render an isolated white silhouette at the same supersampled resolution.
      // This is more reliable than requesting alpha from a postprocessing composer,
      // which can discard transparency during GTAO / depth-of-field passes.
      const hiddenRoots = [];
      const maskMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, toneMapped: false });
      const maskCanvas = document.createElement("canvas");
      maskCanvas.width = outputW;
      maskCanvas.height = outputH;
      const maskCtx = maskCanvas.getContext("2d", { willReadFrequently: true });
      if (!maskCtx) throw new Error("Unable to create transparency mask canvas.");
      try {
        for (const child of scene.children) {
          if (child !== dofModel && child.visible) {
            hiddenRoots.push(child);
            child.visible = false;
          }
        }
        scene.background = new THREE.Color(0x000000);
        scene.overrideMaterial = maskMaterial;
        renderer.shadowMap.autoUpdate = false;
        renderer.shadowMap.needsUpdate = false;
        renderer.render(scene, camera);
        maskCtx.imageSmoothingEnabled = true;
        maskCtx.imageSmoothingQuality = "high";
        maskCtx.drawImage(renderer.domElement, 0, 0, outputW, outputH);
      } finally {
        for (const child of hiddenRoots) child.visible = true;
        scene.background = previousBackground;
        scene.overrideMaterial = previousOverrideMaterial;
        renderer.shadowMap.autoUpdate = previousAutoShadowUpdate;
        maskMaterial.dispose();
      }
      // Convert the antialiased white silhouette to alpha, then apply it to
      // the original fully shaded beauty render (including its paint and glass).
      const pixels = maskCtx.getImageData(0, 0, outputW, outputH);
      for (let i = 0; i < pixels.data.length; i += 4) {
        const coverage = Math.max(pixels.data[i], pixels.data[i + 1], pixels.data[i + 2]);
        pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = 255;
        pixels.data[i + 3] = coverage;
      }
      maskCtx.putImageData(pixels, 0, 0);
      const transparentCanvas = document.createElement("canvas");
      transparentCanvas.width = outputW;
      transparentCanvas.height = outputH;
      const transparentCtx = transparentCanvas.getContext("2d");
      if (!transparentCtx) throw new Error("Unable to create transparent PNG canvas.");
      const beauty = await createImageBitmap(blob);
      try {
        transparentCtx.drawImage(beauty, 0, 0);
      } finally {
        beauty.close();
      }
      transparentCtx.globalCompositeOperation = "destination-in";
      transparentCtx.drawImage(maskCanvas, 0, 0);
      const transparentBlob = await new Promise(resolve => transparentCanvas.toBlob(resolve, "image/png"));
      if (!transparentBlob) throw new Error("Transparent PNG encoding failed.");
      downloadPng(transparentBlob, `${basename}-Transparent.png`);
    }
    stillStatus.textContent = `Saved ${outputW} × ${outputH} ${masked ? "standard and transparent PNGs" : "PNG"}.`;
  } finally {
    renderer.setPixelRatio(previousPixelRatio);
    renderer.setSize(previousSize.x, previousSize.y, false);
    composer.setPixelRatio(previousComposerRatio);
    composer.setSize(previousSize.x, previousSize.y);
    camera.aspect = previousAspect;
    camera.updateProjectionMatrix();
    renderer.shadowMap.needsUpdate = previousShadowNeedsUpdate;
    renderer.shadowMap.autoUpdate = previousAutoShadowUpdate;
    scene.background = previousBackground;
    scene.overrideMaterial = previousOverrideMaterial;
    exportingStill = false;
    stillExport.disabled = false;
  }
}
window.exportHighQualityStill = exportHighQualityStill;
stillExport.addEventListener("click", async () => {
  try {
    await exportHighQualityStill({
      longEdge: Number(stillPanel.querySelector("#still-resolution").value),
      masked: stillPanel.querySelector("#still-masked").checked,
      supersample: true
    });
  } catch (error) {
    console.error("High-quality export failed:", error);
    stillStatus.textContent = `Export failed: ${error.message}`;
  }
});

// Resize
new ResizeObserver(() => {
  if (exportingStill) return;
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

// Render loop
renderer.setAnimationLoop(() => {
  if (exportingStill) return;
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
    camera.updateProjectionMatrix();
    ui.syncFov(camera.fov);

    if (t === 1) {
      setNavigationLimits(transition.to);
      transition = null;
      controls.enableDamping = true;
    }
  }

  // OrbitControls constraints apply to interaction, not the exterior travel path.
  if (!transition) controls.update();
  doorControls?.update(frameDelta);

  // Keep lighting, transparent blending and output conversion consistent
  // in every view. Only the blur pass changes when DOF is toggled.
  updateDistanceDof(frameTime);
  localReflections?.update(frameTime);
  composer.render();
  if (modelReadyForReveal) {
    modelReadyForReveal = false;
    loadingScreen.ready();
    ui.showNavigationTip(Boolean(doorControls?.count));
  }
});

// Release hotspot DOM and animation bindings during Vite hot replacement.
if (import.meta.hot) import.meta.hot.dispose(() => {
  doorControls?.dispose();
  greenStudio?.dispose();
  loadingScreen.dispose();
  stillButton.remove();
  stillPanel.remove();
  delete window.exportHighQualityStill;
});
