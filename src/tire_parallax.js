import { ShaderChunk, TextureLoader } from "three";

const parallaxFunctions = /* glsl */ `
uniform sampler2D tireHeightMap;
uniform float tireParallaxDepth;

vec2 tireParallaxUv(vec2 uv, vec3 view, vec2 uvDx, vec2 uvDy) {
  float layers = mix(20.0, 8.0, clamp(view.z, 0.0, 1.0));
  float stepDepth = 1.0 / layers;
  vec2 offset = view.xy / max(view.z, 0.25) * tireParallaxDepth / layers;
  float depth = 0.0;
  float surface = 1.0 - textureGrad(tireHeightMap, uv, uvDx, uvDy).r;

  for (int stepIndex = 0; stepIndex < 20; stepIndex++) {
    if (depth >= surface) break;
    vec2 previousUv = uv;
    float previousDistance = surface - depth;
    uv -= offset;
    depth += stepDepth;
    surface = 1.0 - textureGrad(tireHeightMap, uv, uvDx, uvDy).r;
    if (depth >= surface) {
      float distance = depth - surface;
      return mix(previousUv, uv, previousDistance / max(previousDistance + distance, 0.00001));
    }
  }
  return uv;
}
`;

// Only the tangent-space branch uses the adjusted UV.
const tangentNormalMapChunk = ShaderChunk.normal_fragment_maps.replace(
  /(vec3 mapN = )texture2D\( normalMap, vNormalMapUv \)/,
  "$1textureGrad( normalMap, adjustedNormalUv, uvDx, uvDy )",
);

const parallaxSample = /* glsl */ `
#ifdef USE_NORMALMAP_TANGENTSPACE
  vec2 adjustedNormalUv = vNormalMapUv;
  vec2 uvDx = dFdx(vNormalMapUv);
  vec2 uvDy = dFdy(vNormalMapUv);
  if (tireParallaxDepth > 0.0) {
    vec3 eye = normalize(vViewPosition);
    vec3 tangentView = vec3(dot(eye, normalize(tbn[0])),
                            dot(eye, normalize(tbn[1])), dot(eye, normal));
    adjustedNormalUv = tireParallaxUv(vNormalMapUv, tangentView, uvDx, uvDy);
  }
#endif
`;

export function createTireParallax(heightUrl, getDepth) {
  const heightMap = { value: null };
  const depth = { value: 0 };
  const materials = new Map();
  let disposed = false;
  const texture = new TextureLoader().load(heightUrl, loaded => {
    if (disposed) return;
    heightMap.value = loaded;
  }, undefined, error => {
    if (!disposed) console.warn("Tire parallax height map could not be loaded.", error);
  });
  // The height texture follows glTF's UV orientation and uses linear data.
  texture.flipY = false;

  function apply(root) {
    root?.traverse(object => {
      const material = object.material;
      if (!object.isMesh || material?.name !== "tires_mtl" || !material.normalMap || materials.has(material)) return;
      const originalCompile = material.onBeforeCompile;
      const originalCacheKey = material.customProgramCacheKey;
      materials.set(material, { originalCompile, originalCacheKey });
      material.onBeforeCompile = (shader, renderer) => {
        originalCompile.call(material, shader, renderer);
        shader.uniforms.tireHeightMap = heightMap;
        shader.uniforms.tireParallaxDepth = depth;
        shader.fragmentShader = parallaxFunctions + shader.fragmentShader.replace(
          "#include <normal_fragment_maps>",
          parallaxSample + tangentNormalMapChunk,
        );
      };
      material.customProgramCacheKey = () => originalCacheKey.call(material) + "|tire-parallax";
      material.needsUpdate = true;
    });
  }

  return {
    apply,
    update(active) { depth.value = active && heightMap.value ? getDepth() : 0; },
    dispose() {
      disposed = true;
      for (const [material, { originalCompile, originalCacheKey }] of materials) {
        material.onBeforeCompile = originalCompile;
        material.customProgramCacheKey = originalCacheKey;
        material.needsUpdate = true;
      }
      materials.clear();
      texture.dispose();
    },
  };
}
