import { Color } from "three";
import { Reflector } from "three/addons/objects/Reflector.js";

// Overlay just the mirrored car, leaving the studio's lighting and horizon intact.
export function createLightFloorReflection(ground, excluded) {
  const mobile = matchMedia("(pointer: coarse)").matches;
  const pixelBudget = mobile ? 1_500_000 : 3_200_000;
  const mirror = new Reflector(ground.geometry, {
    multisample: mobile ? 2 : 4,
    shader: {
      ...Reflector.ReflectorShader,
      name: "LightFloorReflection",
      uniforms: { ...Reflector.ReflectorShader.uniforms, strength: { value: 0 } },
      vertexShader: `
        uniform mat4 textureMatrix;
        varying vec4 projected;
        varying vec2 floorPosition;
        void main() {
          projected = textureMatrix * vec4(position, 1.0);
          floorPosition = position.xy;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        uniform sampler2D tDiffuse;
        uniform float strength;
        varying vec4 projected;
        varying vec2 floorPosition;
        void main() {
          vec2 uv = projected.xy / projected.w;
          // The car is normalized to four units in length.
          float fade = smoothstep(1.8, 6.5, length(floorPosition));
          // Smooth highlights and silhouettes with a 3x3 Gaussian kernel.
          vec2 texel = (1.0 + fade) / vec2(textureSize(tDiffuse, 0));
          vec2 x = vec2(texel.x, 0.0);
          vec2 y = vec2(0.0, texel.y);
          vec4 car = 0.25 * texture2D(tDiffuse, uv);
          car += 0.125 * (texture2D(tDiffuse, uv + x) + texture2D(tDiffuse, uv - x)
                        + texture2D(tDiffuse, uv + y) + texture2D(tDiffuse, uv - y));
          car += 0.0625 * (texture2D(tDiffuse, uv + x + y) + texture2D(tDiffuse, uv - x - y)
                         + texture2D(tDiffuse, uv + x - y) + texture2D(tDiffuse, uv - x + y));
          // Keep bright taillights from overpowering the faint floor reflection.
          float peak = max(car.r, max(car.g, car.b));
          vec3 reflected = car.rgb * 0.48 / (1.0 + peak * 0.25);
          gl_FragColor = vec4(reflected, car.a) * (strength * (1.0 - fade));
        }`,
    },
  });
  mirror.material.transparent = true;
  mirror.material.premultipliedAlpha = true;
  mirror.material.depthWrite = false;
  mirror.renderOrder = ground.renderOrder + 0.5;
  ground.add(mirror);

  const capture = mirror.onBeforeRender;
  const clearColor = new Color();
  mirror.onBeforeRender = function (renderer, scene, camera) {
    // Skip the additional depth and normal passes used by DOF and GTAO.
    if (scene.overrideMaterial) return;
    // Match the actual render pass, including device pixel ratio and still exports.
    const { width, height } = renderer.getRenderTarget() ?? renderer.domElement;
    const scale = Math.min(mobile ? 1 : 1.5, Math.sqrt(pixelBudget / (width * height)),
      renderer.capabilities.maxTextureSize / Math.max(width, height));
    mirror.getRenderTarget().setSize(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
    const background = scene.background;
    const alpha = renderer.getClearAlpha();
    renderer.getClearColor(clearColor);
    const hiddenObjects = excluded.filter(object => object.visible);
    try {
      scene.background = null;
      renderer.setClearColor(0, 0);
      ground.visible = false;
      for (const object of hiddenObjects) object.visible = false;
      capture.call(this, renderer, scene, camera);
    } finally {
      for (const object of hiddenObjects) object.visible = true;
      ground.visible = true;
      scene.background = background;
      renderer.setClearColor(clearColor, alpha);
    }
  };
  return mirror;
}
