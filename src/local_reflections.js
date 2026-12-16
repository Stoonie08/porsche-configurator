import * as THREE from 'three';

export function isChromeDetail(object, material) {
  const name = `${object.name} ${material.name}`.replace(/([a-z0-9])([A-Z])/g, '$1 $2');
  return /(?:^|[^a-z0-9])chrome(?:$|[^a-z0-9])/i.test(name);
}

export function createLocalReflections(renderer, scene, model, bounds, options = {}) {
  const materials = new Map();
  model.traverse(object => {
    if (!object.isMesh) return;
    for (const material of (Array.isArray(object.material) ? object.material : [object.material])) {
      if (!material?.isMeshStandardMaterial || isChromeDetail(object, material)) continue;
      const name = `${object.name} ${material.name}`;
      // The single off-center probe biases brake-rotor reflections toward one side.
      if (!/chrom|rotor|discs|wheel|rim/i.test(name)
        || /tire|tyre|rubber|brake|caliper|rotor|disc|disk/i.test(name)) continue;
      if (!materials.has(material)) materials.set(material, {
        envMap: material.envMap, intensity: material.envMapIntensity,
        rotation: material.envMapRotation?.clone(),
      });
    }
  });
  const cubeTarget = new THREE.WebGLCubeRenderTarget(128, { type: THREE.HalfFloatType });
  const probe = new THREE.CubeCamera(0.03, 60, cubeTarget);
  const size = bounds.getSize(new THREE.Vector3());
  const center = bounds.getCenter(new THREE.Vector3());
  const longAxis = size.z >= size.x ? 'z' : 'x';
  const sideAxis = longAxis === 'z' ? 'x' : 'z';
  probe.position.copy(center);
  probe.position[sideAxis] += size[sideAxis] * 0.64;
  probe.position[longAxis] += size[longAxis] * 0.28;
  probe.position.y = bounds.min.y + size.y * 0.30;
  const pmrem = new THREE.PMREMGenerator(renderer);
  let filtered = null, deadline = performance.now() + 600, failed = false, enabled = true;
  function restore() {
    for (const [material, original] of materials) {
      material.envMap = original.envMap;
      material.envMapIntensity = original.intensity;
      if (original.rotation) material.envMapRotation.copy(original.rotation);
      material.needsUpdate = true;
    }
  }
  function install() {
    for (const [material] of materials) {
      material.envMap = filtered.texture;
      material.envMapIntensity = 0.8;
      material.envMapRotation?.set(0, 0, 0);
      material.needsUpdate = true;
    }
  }
  // Each request replaces the pending deadline, coalescing rapid paint changes.
  function refresh(delay = 0) { if (enabled && !failed) deadline = performance.now() + delay; }
  function setEnabled(next) {
    next = Boolean(next);
    if (enabled === next) return;
    enabled = next;
    if (!enabled) { deadline = Infinity; restore(); }
    else refresh();
  }
  function update(now) {
    if (!enabled || failed || !materials.size || now < deadline || deadline === Infinity) return;
    deadline = Infinity;
    const target = renderer.getRenderTarget();
    const toneMapping = renderer.toneMapping;
    const xr = renderer.xr.enabled;
    const shadowAuto = renderer.shadowMap.autoUpdate;
    let restoreCaptureScene = null;
    try {
      // Use original studio reflections during capture to avoid recursive feedback.
      restore();
      restoreCaptureScene = options.beforeCapture?.() ?? null;
      renderer.toneMapping = THREE.NoToneMapping;
      renderer.xr.enabled = false;
      renderer.shadowMap.autoUpdate = false;
      scene.updateMatrixWorld(true);
      probe.updateMatrixWorld(true);
      probe.update(renderer, scene);
      const next = pmrem.fromCubemap(cubeTarget.texture);
      const previous = filtered;
      filtered = next;
      install();
      previous?.dispose();
    } catch (error) {
      failed = true;
      restore();
      console.warn('Local probe disabled; original HDR reflections restored.', error);
    } finally {
      try { restoreCaptureScene?.(); } catch (error) { console.warn("Probe scene restore failed", error); }
      renderer.setRenderTarget(target);
      renderer.toneMapping = toneMapping;
      renderer.xr.enabled = xr;
      renderer.shadowMap.autoUpdate = shadowAuto;
    }
  }
  console.info(`Local reflections: ${materials.size} matching materials, one 128px probe.`);
  return { refresh, update, setEnabled, dispose() { restore(); filtered?.dispose(); cubeTarget.dispose(); pmrem.dispose(); } };
}
