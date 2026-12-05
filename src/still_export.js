import * as THREE from "three";

const SAFE_PIXEL_LIMIT = 36_000_000;

export function calculateStillRenderDimensions({
  viewerWidth,
  viewerHeight,
  longEdge,
  maxTextureSize,
  maxPixels = SAFE_PIXEL_LIMIT,
}) {
  if (![viewerWidth, viewerHeight, longEdge, maxTextureSize, maxPixels].every(Number.isFinite)
    || viewerWidth <= 0
    || viewerHeight <= 0
    || longEdge <= 0
    || maxTextureSize <= 0
    || maxPixels <= 0) {
    throw new Error("Capture dimensions and limits must be positive finite numbers.");
  }

  const aspect = viewerWidth / viewerHeight;
  const outputWidth = Math.round(aspect >= 1 ? longEdge : longEdge * aspect);
  const outputHeight = Math.round(aspect >= 1 ? longEdge / aspect : longEdge);
  const factor = longEdge >= 7680 ? 1 : 2;
  const renderWidth = outputWidth * factor;
  const renderHeight = outputHeight * factor;

  if (Math.max(renderWidth, renderHeight) > maxTextureSize) {
    throw new Error(`GPU texture limit is ${maxTextureSize}px. Choose a lower resolution.`);
  }
  if (renderWidth * renderHeight > maxPixels) {
    throw new Error("Requested render is too large for safe browser capture. Choose a lower resolution.");
  }

  return {
    outputWidth,
    outputHeight,
    renderWidth,
    renderHeight,
    factor,
  };
}

export function createStillExportController({
  viewer,
  renderer,
  composer,
  camera,
  scene,
  getDofModel,
  getActiveView,
  getPaintLabel,
}) {
  let exportingStill = false;
  let disposed = false;
  let renderButtonFrame = null;
  let renderButtonTimeout = null;
  const downloadRevokeTimers = new Map();
  const stillButton = document.createElement("button");
  stillButton.type = "button";
  stillButton.id = "viewer-render-image";
  stillButton.setAttribute("aria-label", "High quality render");
  stillButton.title = "Render current view as high-quality PNG";
  stillButton.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h3l2-2h6l2 2h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1Z"/><circle cx="12" cy="13" r="3.5"/></svg>`;
  const visibilityButton = document.querySelector("#toggle-viewer-overlays");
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
      boxSizing: "border-box",
    });
    const eyeSvg = visibilityButton.querySelector("svg");
    const cameraSvg = stillButton.querySelector("svg");
    if (eyeSvg && cameraSvg) {
      const icon = eyeSvg.getBoundingClientRect();
      cameraSvg.style.width = `${icon.width || 18}px`;
      cameraSvg.style.height = `${icon.height || 18}px`;
    }
  }

  const onRenderButtonMouseEnter = () => { stillButton.style.filter = "brightness(1.15)"; };
  const onRenderButtonMouseLeave = () => { stillButton.style.filter = ""; };
  const onRenderButtonClick = () => {
    const isOpening = stillPanel.style.display === "none";
    stillPanel.style.display = isOpening ? "block" : "none";
    if (isOpening) positionStillPanel();
  };

  stillButton.addEventListener("mouseenter", onRenderButtonMouseEnter);
  stillButton.addEventListener("mouseleave", onRenderButtonMouseLeave);
  stillButton.addEventListener("click", onRenderButtonClick);
  renderButtonFrame = requestAnimationFrame(syncRenderButtonStyle);
  renderButtonTimeout = setTimeout(syncRenderButtonStyle, 250);
  window.addEventListener("resize", syncRenderButtonStyle);
  const renderButtonResizeObserver = typeof ResizeObserver === "undefined"
    ? null
    : new ResizeObserver(syncRenderButtonStyle);
  renderButtonResizeObserver?.observe(viewer);
  const themeObserver = new MutationObserver(syncRenderButtonStyle);
  themeObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["class", "data-theme"],
  });

  const stillPanel = document.createElement("div");
  Object.assign(stillPanel.style, {
    display: "none",
    position: "fixed",
    zIndex: "101",
    width: "min(210px, calc(100vw - 24px))",
    padding: "14px",
    boxSizing: "border-box",
    border: "1px solid rgba(255,255,255,.55)",
    borderRadius: "20px",
    background: "rgba(225,230,234,.18)",
    backdropFilter: "blur(16px) saturate(130%)",
    webkitBackdropFilter: "blur(16px) saturate(130%)",
    color: "#202528",
    font: "13px system-ui, sans-serif",
    boxShadow: "0 8px 22px rgba(30,35,40,.09)",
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
      ? below
      : (above >= Math.max(12, viewerRect.top)
        ? above
        : Math.max(12, Math.min(below, window.innerHeight - panelHeight - 12)));
    stillPanel.style.left = `${left}px`;
    stillPanel.style.top = `${top}px`;
    stillPanel.style.right = "auto";
  }

  const onScroll = () => positionStillPanel();
  const onPanelResize = () => positionStillPanel();
  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", onPanelResize);
  const panelResizeObserver = typeof ResizeObserver === "undefined"
    ? null
    : new ResizeObserver(positionStillPanel);
  panelResizeObserver?.observe(viewer);

  const stillStatus = stillPanel.querySelector("#still-status");
  const stillExport = stillPanel.querySelector("#still-export");
  const statusObserver = new MutationObserver(() => {
    stillStatus.style.display = stillStatus.textContent.trim() ? "block" : "none";
  });
  statusObserver.observe(stillStatus, {
    childList: true,
    characterData: true,
    subtree: true,
  });

  async function exportHighQualityStill({ longEdge = 3840, masked = false } = {}) {
    if (exportingStill || disposed) return;
    const dimensions = calculateStillRenderDimensions({
      viewerWidth: Math.max(1, viewer.clientWidth),
      viewerHeight: Math.max(1, viewer.clientHeight),
      longEdge,
      maxTextureSize: renderer.capabilities.maxTextureSize,
    });
    const {
      outputWidth,
      outputHeight,
      renderWidth,
      renderHeight,
      factor,
    } = dimensions;

    exportingStill = true;
    const previousAspect = camera.aspect;
    const previousPixelRatio = renderer.getPixelRatio();
    const previousSize = renderer.getSize(new THREE.Vector2());
    const previousComposerRatio = composer._pixelRatio;
    const composerTargets = [composer.renderTarget1, composer.renderTarget2].filter(Boolean);
    const previousSamples = composerTargets.map(target => target.samples);
    const previousShadowNeedsUpdate = renderer.shadowMap.needsUpdate;
    const previousBackground = scene.background;
    const previousOverrideMaterial = scene.overrideMaterial;
    const previousAutoShadowUpdate = renderer.shadowMap.autoUpdate;
    try {
      stillStatus.textContent = `Rendering ${renderWidth} × ${renderHeight}…`;
      stillExport.disabled = true;
      await new Promise(resolve => requestAnimationFrame(resolve));
      renderer.setPixelRatio(1);
      renderer.setSize(renderWidth, renderHeight, false);
      composer.setPixelRatio(1);
      // Supersampling/native output sampling replaces the viewer's 8x MSAA at capture sizes.
      for (const target of composerTargets) target.samples = 0;
      composer.setSize(renderWidth, renderHeight);
      camera.aspect = outputWidth / outputHeight;
      camera.updateProjectionMatrix();
      renderer.shadowMap.needsUpdate = true;
      composer.render();
      const source = renderer.domElement;
      let blob;
      if (factor === 1) {
        blob = await new Promise(resolve => source.toBlob(resolve, "image/png"));
      } else {
        const canvas = document.createElement("canvas");
        canvas.width = outputWidth;
        canvas.height = outputHeight;
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("Unable to create output canvas.");
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(source, 0, 0, outputWidth, outputHeight);
        blob = await new Promise(resolve => canvas.toBlob(resolve, "image/png"));
      }
      if (!blob) throw new Error("PNG encoding failed.");
      const safeFilenamePart = (value) => String(value || "Unknown")
        .trim().replace(/[^a-z0-9]+/gi, "-").replace(/^-+|-+$/g, "") || "Unknown";
      const paintLabel = getPaintLabel() || "White";
      const activeView = getActiveView();
      const viewLabel = activeView === "Custom" ? "Custom-View" : activeView;
      const basename = `${safeFilenamePart(paintLabel)}-${safeFilenamePart(viewLabel)}`;
      function downloadPng(png, filename) {
        const url = URL.createObjectURL(png);
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = filename;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        const timer = setTimeout(() => {
          downloadRevokeTimers.delete(timer);
          URL.revokeObjectURL(url);
        }, 60000);
        downloadRevokeTimers.set(timer, url);
      }
      downloadPng(blob, `${basename}.png`);

      if (masked) {
        const dofModel = getDofModel();
        if (!dofModel) throw new Error("Car model not ready for transparent capture.");
        stillStatus.textContent = "Generating car-only transparency mask…";
        await new Promise(resolve => requestAnimationFrame(resolve));
        const hiddenRoots = [];
        const maskMaterial = new THREE.MeshBasicMaterial({
          color: 0xffffff,
          side: THREE.DoubleSide,
          toneMapped: false,
        });
        const maskCanvas = document.createElement("canvas");
        maskCanvas.width = outputWidth;
        maskCanvas.height = outputHeight;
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
          maskCtx.drawImage(renderer.domElement, 0, 0, outputWidth, outputHeight);
        } finally {
          for (const child of hiddenRoots) child.visible = true;
          scene.background = previousBackground;
          scene.overrideMaterial = previousOverrideMaterial;
          renderer.shadowMap.autoUpdate = previousAutoShadowUpdate;
          maskMaterial.dispose();
        }
        const pixels = maskCtx.getImageData(0, 0, outputWidth, outputHeight);
        for (let i = 0; i < pixels.data.length; i += 4) {
          const coverage = Math.max(pixels.data[i], pixels.data[i + 1], pixels.data[i + 2]);
          pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = 255;
          pixels.data[i + 3] = coverage;
        }
        maskCtx.putImageData(pixels, 0, 0);
        const transparentCanvas = document.createElement("canvas");
        transparentCanvas.width = outputWidth;
        transparentCanvas.height = outputHeight;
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
      stillStatus.textContent = `Saved ${outputWidth} × ${outputHeight} ${masked ? "standard and transparent PNGs" : "PNG"}.`;
    } finally {
      renderer.setPixelRatio(previousPixelRatio);
      renderer.setSize(previousSize.x, previousSize.y, false);
      composer.setPixelRatio(previousComposerRatio);
      composerTargets.forEach((target, index) => {
        target.samples = previousSamples[index];
      });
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

  const onExportClick = async () => {
    try {
      await exportHighQualityStill({
        longEdge: Number(stillPanel.querySelector("#still-resolution").value),
        masked: stillPanel.querySelector("#still-masked").checked,
      });
    } catch (error) {
      console.error("High-quality export failed:", error);
      stillStatus.textContent = `Export failed: ${error.message}`;
    }
  };
  stillExport.addEventListener("click", onExportClick);

  function dispose() {
    disposed = true;
    if (renderButtonFrame !== null) cancelAnimationFrame(renderButtonFrame);
    if (renderButtonTimeout !== null) clearTimeout(renderButtonTimeout);
    for (const [timer, url] of downloadRevokeTimers) {
      clearTimeout(timer);
      URL.revokeObjectURL(url);
    }
    downloadRevokeTimers.clear();
    renderButtonResizeObserver?.disconnect();
    panelResizeObserver?.disconnect();
    themeObserver.disconnect();
    statusObserver.disconnect();
    window.removeEventListener("resize", syncRenderButtonStyle);
    window.removeEventListener("scroll", onScroll);
    window.removeEventListener("resize", onPanelResize);
    stillButton.removeEventListener("mouseenter", onRenderButtonMouseEnter);
    stillButton.removeEventListener("mouseleave", onRenderButtonMouseLeave);
    stillButton.removeEventListener("click", onRenderButtonClick);
    stillExport.removeEventListener("click", onExportClick);
    stillButton.remove();
    stillPanel.remove();
  }

  return {
    dispose,
    exportHighQualityStill,
    get isExporting() {
      return exportingStill;
    },
  };
}
