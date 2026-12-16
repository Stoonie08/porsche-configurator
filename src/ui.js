import { paintLettering } from "./paint_lettering.js";
import "./style.css";
import "./header-logo.css";
import { bindThemeSelector } from "./theme.js";

const portfolioOrigins = new Set([
  "https://stoneyjimenez.com",
  "https://www.stoneyjimenez.com",
]);

const eyeIcon = `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6">
            <g class="eye-icon-open">
              <path d="M2 12Q12 2 22 12Q12 22 2 12Z" stroke-linejoin="round"/>
              <circle cx="12" cy="12" r="4.1"/>
              <circle cx="12" cy="12" r="2.1" fill="currentColor" stroke="none"/>
            </g>
            <g class="eye-icon-closed" stroke-linecap="round" stroke-linejoin="round">
              <path d="M2 9Q12 18 22 9M5.5 11.7l-2 2.7m5.3-.8-1 3m4.2-2.1v3m3.2-3.9 1 3m2.3-4.9 2 2.7"/>
            </g>
          </svg>`;

export function createUI() {
  document.querySelector("#app").innerHTML = `
    <header class="porsche-site-header">
      <a class="brand" href="#">
        STONEY JIMENEZ <span>/ CONFIGURATOR</span>
      </a>
      <div class="header-porsche-logo" role="img" aria-label="Porsche">
        <img class="header-porsche-crest" src="${import.meta.env.BASE_URL}branding/porsche-logo-loading_screen-01.jpg" alt="" width="1000" height="352">
        <span class="header-porsche-wordmark" aria-hidden="true"></span>
      </div>
      <span class="project-tag">INTERACTIVE STUDY · 01</span>
      ${import.meta.env.DEV ? `
        <button id="toggle-admin-tools" type="button" aria-label="Local admin controls"
          aria-pressed="false" aria-controls="dev-panel toggle-camera-tools admin-theme-control" title="Toggle local admin controls">
          ${eyeIcon}
        </button>
      ` : ""}
    </header>

    <div class="toolbar">
      <span>
        911 <span class="muted">/ Your configuration</span>
      </span>

      <div>
        ${import.meta.env.DEV ? `
        <label id="admin-theme-control" class="site-theme-control" for="site-theme" hidden><span class="toolbar-full-label">Theme</span>
          <select id="site-theme" aria-label="Site color theme">
            <option value="system">System</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
        </label>
        ` : ""}
        ${import.meta.env.DEV ? `<button id="toggle-camera-tools" type="button" hidden aria-expanded="false" aria-controls="dev-panel" aria-label="Camera tools"><span class="toolbar-full-label">Camera tools</span><span class="toolbar-short-label">Camera</span></button>` : ""}
        <button id="save-config">Save Configuration</button>
        <button id="summary-toggle" class="primary">
          Summary <span class="toolbar-full-label" aria-hidden="true">↗</span>
        </button>
      </div>
    </div>

    <main class="layout">
      <section class="visual-column" aria-label="Vehicle preview">
        <div id="viewer">
          <button id="toggle-viewer-overlays" type="button" aria-pressed="false"
            aria-label="Hide viewer controls" title="Hide viewer controls (H)">
            ${eyeIcon}
          </button>
          <div id="status" role="status">Loading Porsche…</div>

          <div class="scene-tools" aria-label="Scene controls">
            <div id="scene-settings" class="scene-settings" hidden>
              <div class="scene-presets">
                <fieldset class="scene-choice">
                  <legend>Background</legend>
                  <div class="background-options">
                    <button type="button" class="background-tile" data-background="studio" aria-pressed="false">
                      <span class="background-art studio-art" aria-hidden="true"></span><span>Light</span>
                    </button>
                    <button type="button" class="background-tile" data-background="green-studio" aria-pressed="true">
                      <span class="background-art dynamic-art" aria-hidden="true"></span><span>Dynamic</span>
                    </button>
                  </div>
                </fieldset>
                <fieldset class="scene-choice">
                  <legend>Time of day</legend>
                  <div class="time-options">
                    <button type="button" data-time="day" aria-pressed="true">Day</button>
                    <button type="button" data-time="night" aria-pressed="false">Night</button>
                  </div>
                </fieldset>
              </div>

            </div>
            <div class="scene-toolbar">
              <button id="scene-toggle" type="button" aria-label="Adjust scene" title="Adjust scene" aria-expanded="false" aria-controls="scene-settings">
                <svg class="scene-chevron" viewBox="4 4 16 16" aria-hidden="true"><path d="m6 15 6-6 6 6"/></svg>
                <span class="scene-button-label">Adjust scene</span>
              </button>
              <button id="auto-rotate" type="button" aria-label="360° View" aria-pressed="false" disabled title="Rotate the car view">
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M2.5 7.5a11.5 11.5 0 0 1 19 0m-4 0h4v-4M21.5 16.5a11.5 11.5 0 0 1-19 0m4 0h-4v4"/>
                  <text x="12" y="15" text-anchor="middle" font-size="9" font-weight="700" fill="currentColor" stroke="none">360</text>
                </svg>
                <span class="scene-button-label">360° View</span>
              </button>
              <button id="reset-view" type="button" aria-label="Reset view" disabled title="Reset camera to Overview"><span class="scene-button-label">Reset view </span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12a9 9 0 1 1 2.64 6.36M3 5v7h7"/></svg></button>
              <button id="viewer-fullscreen" type="button" class="fullscreen-button" aria-label="Enter fullscreen" title="Fullscreen">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 3H3v6M15 3h6v6M3 15v6h6M21 15v6h-6"/></svg>
              </button>
            </div>
            <p id="scene-feedback" class="scene-feedback" role="status" hidden></p>
          </div>
        </div>

        <div class="viewer-admin-actions" style="display:flex;justify-content:flex-end;padding:10px 4px 4px">
          ${import.meta.env.DEV ? `<button type="button" id="paint-admin-toggle" style="border:1px solid rgba(150,155,160,.3);border-radius:14px;background:rgba(240,242,244,.72);backdrop-filter:blur(14px);padding:9px 14px;font:600 12px system-ui;cursor:pointer;color:#273035">Edit paint colors</button>` : ""}
        </div>

        <nav id="views" aria-label="Camera views"></nav>

        <p class="viewer-caption">
          Drag to rotate <span>·</span>
          Scroll to zoom
        </p>

        <details id="dev-panel" hidden>
          <summary
            title="Drag to move. Use Alt + arrow keys to reposition."
            aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight Alt+ArrowUp Alt+ArrowDown"
          >
            Camera developer controls
            <span class="dev-panel-drag-hint" aria-hidden="true">DRAG TO MOVE</span>
          </summary>

          <div class="dev-content">
            <label>
              View name
              <input
                id="view-name"
                placeholder="Front three-quarter"
                maxlength="60"
              >
            </label>

            <label>
              Field of view
              <output id="fov-value">50°</output>
              <input
                id="fov"
                type="range"
                min="20"
                max="80"
                value="50"
              >
            </label>

            <label>
              <input id="tire-view-pan" type="checkbox">
              Enable panning in Tire view
            </label>

            <button id="capture-view" disabled>
              Save current view
            </button>

            <select id="saved-views" aria-label="Saved views"></select>

            <button id="load-view" disabled>
              Load selected
            </button>

            <button id="export-views" disabled>
              Download views JSON
            </button>

              <details id="dev-fine-adjustments" class="scene-advanced">
                <summary>Fine adjustments</summary>
                <div class="scene-sliders">
            <label>
              Environment brightness
              <output id="brightness-value">0.50</output>
              <input
                id="brightness"
                type="range"
                min="0"
                max="3"
                step="0.01"
                value="0.5"
              >
            </label>

            <label>
              Environment rotation
              <output id="rotation-value">180°</output>
              <input
                id="rotation"
                type="range"
                min="0"
                max="360"
                value="180"
              >
            </label>

            <label>
              Exposure
              <output id="exposure-value">1.25</output>
              <input
                id="exposure"
                type="range"
                min="0.2"
                max="2"
                step="0.05"
                value="1.25"
              >
            </label>

            <label>
              Dynamic Day crest metallic
              <output id="crest-metalness-value">30%</output>
              <input
                id="crest-metalness"
                type="range"
                min="0"
                max="1"
                step="0.01"
                value="0.3"
              >
            </label>

            <fieldset id="dof-controls">
              <legend>Distance depth of field</legend>

              <label>
                <input id="dof-enabled" type="checkbox" checked>
                Enable close-up depth of field
              </label>

              <label>
                <input id="dof-autofocus" type="checkbox" checked>
                Autofocus on car
              </label>
              <label>
                Manual focus distance
                <output id="dof-focus-value">0.96</output>
                <input
                  id="dof-focus"
                  type="range"
                  min="0.2"
                  max="8"
                  step="0.01"
                  value="0.96"
                >
              </label>

              <label>
                Blur strength
                <output id="dof-aperture-value">0.003</output>
                <input
                  id="dof-aperture"
                  type="range"
                  min="0"
                  max="0.04"
                  step="0.001"
                  value="0.003"
                >
              </label>

              <label>
                Maximum blur
                <output id="dof-maxblur-value">0.008</output>
                <input
                  id="dof-maxblur"
                  type="range"
                  min="0"
                  max="0.02"
                  step="0.001"
                  value="0.008"
                >
              </label>

              <p class="note">
                Zoom closer for blur; Tire view boosts the effect while autofocus keeps the crest sharp.
              </p>
            </fieldset>
                </div>
              </details>

            <p id="dev-message" role="status">
              Wait for the car to load, then compose your shot.
            </p>
          </div>
        </details>
      </section>

      <aside class="options">
        <p class="eyebrow">MAKE IT YOURS</p>
        <h1>911 Turbo S</h1>
        <p class="subtitle">A study in personal expression.</p>

        <details open class="option-section paint-section">
          <summary>Exterior colors</summary>

          <div class="paint-layout">
            <p class="group-label">Essentials</p>
            <div id="paint-swatches"></div>
            <div class="paint-caption">
              <div class="paint-summary-color">
                <span id="paint-label">White</span>
                <div id="paint-label-art">${paintLettering("White")}</div>
              </div>
              <p id="paint-help" class="note">Loading paint material…</p>
            </div>
          </div>
        </details>

        <details class="option-section">
          <summary>
            Wheels
            <span id="wheel-label">Standard Option</span>
          </summary>

          <div id="wheel-options" class="cards"></div>

          <p class="note">
            Standard, Lightweight, and Exclusive options switch the 3D wheels
            using their matching geometry in the GLB.
          </p>
        </details>

        <details class="option-section">
          <summary>
            Seats
            <span id="seat-label">Original seats</span>
          </summary>

          <div id="seat-options" class="cards"></div>

        </details>

        <section class="build-summary">
          <p class="eyebrow">YOUR SELECTION</p>
          <dl id="selection-list"></dl>
          <button id="reset-config">Reset selections</button>
        </section>

        <p class="study-note">
          Independent portfolio project. Not affiliated with Porsche.
          <a href="${import.meta.env.BASE_URL}privacy.html">Privacy &amp; browser storage</a>
        </p>
      </aside>
    </main>

    <dialog id="summary-dialog">
      <div class="dialog-heading">
        <h2>Your configuration</h2>
        <button id="close-summary" aria-label="Close summary">✕</button>
      </div>

      <dl id="dialog-selection"></dl>

      <p class="note">
        Seat alternatives are recorded as selections only; their geometry is
        not in the GLB yet.
      </p>
    </dialog>
  `;

  const state = {
    paint: "Original",
    wheels: "Standard Option",
    seats: "Original seats",
  };

  const paints = [
    ["Original", "#eeeeec"],
    ["Chalk", "#c9c5bc"],
    ["Jet black", "#151719"],
    ["Guards red", "#ba2029"],
    ["Oak Green", "#384d3d"],
    ["Ocean blue", "#5697B3"],
  ];

  // Paint editor: user-side adjustments, persisted locally per browser.
  const paintDefaults = Object.fromEntries(paints.map(([name, color]) => [name, color]));
  const paintStorageKey = "porsche-paint-overrides-v2";
  const isHex = (v) => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v);
  if (import.meta.env.DEV) try {
    const saved = JSON.parse(localStorage.getItem(paintStorageKey) || "{}");
    paints.forEach((entry) => {
      if (entry[0] !== "Original" && isHex(saved[entry[0]])) entry[1] = saved[entry[0]];
    });
  } catch { /* Storage may be unavailable. */ }
  const getPaint = (name) => paints.find(([n]) => n === name);
  function applyPaint(name) {
    const entry = getPaint(name);
    if (!entry || typeof actions.paint !== "function") return;
    state.paint = name;
    actions.paint(name === "Original" ? null : entry[1]);
    refresh();
  }
  function savePaints() {
    const overrides = {};
    paints.forEach(([name, color]) => {
      if (name !== "Original" && color.toLowerCase() !== paintDefaults[name].toLowerCase()) overrides[name] = color;
    });
    try { localStorage.setItem(paintStorageKey, JSON.stringify(overrides)); }
    catch { /* Private browsing may block storage. */ }
  }
  function updateSwatch(name) {
    const entry = getPaint(name);
    const button = [...document.querySelectorAll("#paint-swatches .swatch")].find(b => b.dataset.value === name);
    if (entry && button) button.style.setProperty("--paint", entry[1]);
  }

  let actions = {};
  let ready = false;
  let tireViewPanEnabled = false;
  let navigationHasDoors = false;
  let views = [];

  // Restore locally saved cameras.
  try {
    const data = JSON.parse(
      localStorage.getItem("porsche-camera-views-v1") || "[]",
    );

    if (Array.isArray(data)) {
      views = data.filter(validView);
    }
  } catch {
    // Saved cameras are optional.
  }

  function validView(view) {
    return (
      view &&
      typeof view.name === "string" &&
      ["position", "target"].every(
        (key) =>
          Array.isArray(view[key]) &&
          view[key].length === 3 &&
          view[key].every(Number.isFinite),
      ) &&
      Number.isFinite(view.fov) &&
      view.fov >= 20 &&
      view.fov <= 80
    );
  }

  function selectionList(element) {
    element.replaceChildren();

    Object.entries(state).forEach(([key, value]) => {
      const dt = document.createElement("dt");
      dt.textContent = key;

      const dd = document.createElement("dd");
      dd.textContent = value;

      element.append(dt, dd);
    });
  }

  function refresh() {
    selectionList(document.querySelector("#selection-list"));
    selectionList(document.querySelector("#dialog-selection"));

    const paintName = state.paint === "Original" ? "White" : state.paint;
    const paintLabel = document.querySelector("#paint-label");
    if (paintLabel.textContent !== paintName) {
      paintLabel.textContent = paintName;
      document.querySelector("#paint-label-art").innerHTML = paintLettering(paintName);
    }
    document.querySelector("#wheel-label").textContent = state.wheels;
    document.querySelector("#seat-label").textContent = state.seats;

    document.querySelectorAll("[data-selection]").forEach((button) => {
      button.setAttribute(
        "aria-pressed",
        String(state[button.dataset.selection] === button.dataset.value),
      );
    });
  }

  // Paint swatches
  paints.forEach(([name, color]) => {
    const button = document.createElement("button");

    button.className = "swatch";
    button.style.setProperty("--paint", color);
    button.dataset.selection = "paint";
    button.dataset.value = name;
    button.disabled = true;
    const label = name === "Original" ? "White" : name;
    button.title = label;
    button.setAttribute("aria-label", label);

    button.onclick = () => {
      applyPaint(name);
      if (paintAdminSelect) paintAdminSelect.value = name;
    };

    document.querySelector("#paint-swatches").append(button);
  });

  let paintAdminSelect = null;
  if (import.meta.env.DEV) {
  // Compact floating paint editor within the 3D viewer.
  const paintAdmin = document.createElement("section");
  paintAdmin.id = "paint-admin-panel";
  paintAdmin.setAttribute("aria-label", "Paint color editor");
  Object.assign(paintAdmin.style, {
    position: "fixed", left: "24px", top: "110px", width: "260px", maxWidth: "calc(100vw - 24px)",
    zIndex: "110", padding: "14px", boxSizing: "border-box",
    background: "rgba(235,238,241,.68)", backdropFilter: "blur(22px) saturate(145%)",
    webkitBackdropFilter: "blur(22px) saturate(145%)",
    border: "1px solid rgba(255,255,255,.8)", borderRadius: "20px",
    boxShadow: "0 10px 30px rgba(0,0,0,.09)", color: "#202528",
    font: "13px system-ui, sans-serif", display: "none"
  });
  paintAdmin.innerHTML = `
    <div id="paint-admin-drag-handle" style="display:flex;justify-content:space-between;align-items:center;margin:-5px -4px 12px;padding:5px 4px;cursor:grab;user-select:none;touch-action:none">
      <strong style="font-size:15px">Paint editor <span style="font-weight:400;font-size:11px;opacity:.6">⋮⋮</span></strong>
      <button type="button" id="paint-admin-close" aria-label="Close paint editor" style="border:0;background:transparent;cursor:pointer;font-size:20px;color:inherit">×</button>
    </div>
    <label for="paint-admin-select" style="display:block;margin-bottom:5px">Paint</label>
    <select id="paint-admin-select" style="width:100%;padding:8px;border-radius:10px;border:1px solid #c6cdd0;background:rgba(255,255,255,.8);margin-bottom:12px"></select>
    <div style="display:flex;align-items:center;gap:8px;margin-bottom:12px">
      <input type="color" id="paint-admin-picker" aria-label="Pick paint color" style="width:48px;height:40px;border:0;padding:0;background:transparent;cursor:pointer">
      <input id="paint-admin-hex" aria-label="Paint hex color" maxlength="7" spellcheck="false" style="flex:1;min-width:0;padding:9px;border-radius:10px;border:1px solid #c6cdd0;background:rgba(255,255,255,.8);font:inherit">
    </div>
    <label for="paint-admin-hue" style="display:flex;justify-content:space-between">Hue <span id="paint-admin-hue-val"></span></label>
    <input id="paint-admin-hue" type="range" min="0" max="360" style="width:100%;margin:5px 0 9px">
    <label for="paint-admin-sat" style="display:flex;justify-content:space-between">Saturation <span id="paint-admin-sat-val"></span></label>
    <input id="paint-admin-sat" type="range" min="0" max="100" style="width:100%;margin:5px 0 9px">
    <label for="paint-admin-light" style="display:flex;justify-content:space-between">Lightness <span id="paint-admin-light-val"></span></label>
    <input id="paint-admin-light" type="range" min="0" max="100" style="width:100%;margin:5px 0 12px">
    <div style="display:flex;gap:6px">
      <button type="button" id="paint-admin-reset" style="flex:1;border:1px solid #c6cdd0;background:rgba(255,255,255,.7);border-radius:10px;padding:9px;cursor:pointer">Reset</button>
      <button type="button" id="paint-admin-export" style="flex:1;border:0;background:#202528;color:white;border-radius:10px;padding:9px;cursor:pointer">Export JSON</button>
    </div>
    <div style="font-size:10px;opacity:.75;margin-top:9px">Changes preview live and save in this browser. Export JSON to keep your values for source updates.</div>`;
  // Attach to document, not the viewer, so the editor can move freely across the page.
  document.body.append(paintAdmin);
  const dragHandle = paintAdmin.querySelector("#paint-admin-drag-handle");
  let dragState = null;
  dragHandle.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || event.target.closest("button")) return;
    const rect = paintAdmin.getBoundingClientRect();
    dragState = { id: event.pointerId, x: event.clientX - rect.left, y: event.clientY - rect.top };
    dragHandle.setPointerCapture(event.pointerId);
    dragHandle.style.cursor = "grabbing";
    event.preventDefault();
  });
  dragHandle.addEventListener("pointermove", (event) => {
    if (!dragState || dragState.id !== event.pointerId) return;
    const rect = paintAdmin.getBoundingClientRect();
    const x = Math.max(0, Math.min(window.innerWidth - rect.width, event.clientX - dragState.x));
    const y = Math.max(0, Math.min(window.innerHeight - rect.height, event.clientY - dragState.y));
    paintAdmin.style.left = `${x}px`;
    paintAdmin.style.top = `${y}px`;
  });
  const stopDragging = () => { dragState = null; dragHandle.style.cursor = "grab"; };
  dragHandle.addEventListener("pointerup", stopDragging);
  dragHandle.addEventListener("pointercancel", stopDragging);
  paintAdminSelect = paintAdmin.querySelector("#paint-admin-select");
  paints.filter(([name]) => name !== "Original").forEach(([name]) => {
    const option = document.createElement("option");
    option.value = name; option.textContent = name;
    paintAdminSelect.append(option);
  });
  const picker = paintAdmin.querySelector("#paint-admin-picker");
  const hex = paintAdmin.querySelector("#paint-admin-hex");
  const hue = paintAdmin.querySelector("#paint-admin-hue");
  const sat = paintAdmin.querySelector("#paint-admin-sat");
  const light = paintAdmin.querySelector("#paint-admin-light");
  function hexToHsl(value) {
    let [r,g,b] = [1,3,5].map(i => parseInt(value.slice(i,i+2),16)/255);
    const max = Math.max(r,g,b), min = Math.min(r,g,b), d = max-min;
    let h = 0, s = 0, l = (max+min)/2;
    if (d) {
      s = d / (1-Math.abs(2*l-1));
      switch(max) { case r: h=((g-b)/d)%6; break; case g: h=(b-r)/d+2; break; default: h=(r-g)/d+4; }
      h = (h*60+360)%360;
    }
    return [Math.round(h),Math.round(s*100),Math.round(l*100)];
  }
  function hslToHex(h,s,l) {
    s/=100; l/=100;
    const c=(1-Math.abs(2*l-1))*s, x=c*(1-Math.abs((h/60)%2-1)), m=l-c/2;
    let rgb=h<60?[c,x,0]:h<120?[x,c,0]:h<180?[0,c,x]:h<240?[0,x,c]:h<300?[x,0,c]:[c,0,x];
    return "#"+rgb.map(v=>Math.round((v+m)*255).toString(16).padStart(2,"0")).join("");
  }
  function refreshPaintAdmin() {
    const entry = getPaint(paintAdminSelect.value);
    if (!entry) return;
    picker.value = entry[1]; hex.value = entry[1].toUpperCase();
    const [h,s,l] = hexToHsl(entry[1]);
    hue.value=h; sat.value=s; light.value=l;
    paintAdmin.querySelector("#paint-admin-hue-val").textContent=h+"°";
    paintAdmin.querySelector("#paint-admin-sat-val").textContent=s+"%";
    paintAdmin.querySelector("#paint-admin-light-val").textContent=l+"%";
  }
  function setEditedPaint(value) {
    if (!isHex(value)) return;
    const entry = getPaint(paintAdminSelect.value);
    if (!entry || entry[0] === "Original") return;
    entry[1]=value.toLowerCase();
    updateSwatch(entry[0]);
    savePaints();
    applyPaint(entry[0]);
    refreshPaintAdmin();
  }
  paintAdminSelect.addEventListener("change", () => { applyPaint(paintAdminSelect.value); refreshPaintAdmin(); });
  picker.addEventListener("input", () => setEditedPaint(picker.value));
  hex.addEventListener("change", () => { if (isHex(hex.value)) setEditedPaint(hex.value); else refreshPaintAdmin(); });
  for (const input of [hue,sat,light]) input.addEventListener("input", () => {
    setEditedPaint(hslToHex(+hue.value,+sat.value,+light.value));
  });
  document.querySelector("#paint-admin-toggle").addEventListener("click", () => {
    const opening = paintAdmin.style.display === "none";
    paintAdmin.style.display = opening ? "block" : "none";
    if (opening) {
      paintAdminSelect.value = state.paint !== "Original" ? state.paint : "Oak Green";
      applyPaint(paintAdminSelect.value);
      refreshPaintAdmin();
    }
  });
  paintAdmin.querySelector("#paint-admin-close").addEventListener("click", () => { paintAdmin.style.display="none"; });
  paintAdmin.querySelector("#paint-admin-reset").addEventListener("click", () => {
    setEditedPaint(paintDefaults[paintAdminSelect.value]);
  });
  paintAdmin.querySelector("#paint-admin-export").addEventListener("click", () => {
    const data=Object.fromEntries(paints.map(([name,color])=>[name,color]));
    const blob=new Blob([JSON.stringify(data,null,2)+"\\n"],{type:"application/json"});
    const url=URL.createObjectURL(blob);
    const link=document.createElement("a"); link.href=url;link.download="paint-colors.json";
    document.body.append(link);link.click();link.remove();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  });
  refreshPaintAdmin();
  window.addEventListener("porsche-admin-visibility", (event) => {
    const visible = Boolean(event.detail);
    document.querySelector("#paint-admin-toggle").hidden = !visible;
    if (!visible) paintAdmin.style.display = "none";
  });
  document.querySelector("#paint-admin-toggle").hidden = true;
  }

  // Wheel images: keep file names and requested display order together.
  const wheelOptions = [
    { file: "Standard_Option.png", fullscreenFile: "standard-fullscreen.webp", name: "Standard Option" },
    { file: "Lightweaight_Option.png", fullscreenFile: "lightweight-fullscreen.webp", name: "Lightweight Option" },
    { file: "Esclusive_Option.png", fullscreenFile: "exclusive-fullscreen.webp", name: "Exclusive Option" },
  ];

  wheelOptions.forEach(({ file, fullscreenFile, name }) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "option-card wheel-card";
    button.setAttribute("aria-label", name);
    button.dataset.selection = "wheels";
    button.dataset.value = name;
    const image = document.createElement("img");
    image.className = "wheel-option-image";
    image.src = `${import.meta.env.BASE_URL}images/wheels/${file}`;
    image.alt = "";
    image.width = 960;
    image.height = 960;
    image.loading = "lazy";
    image.decoding = "async";
    const label = document.createElement("strong");
    label.textContent = name;
    const picture = document.createElement("picture");
    const source = document.createElement("source");
    source.srcset = `${import.meta.env.BASE_URL}images/wheels/${fullscreenFile}`;
    source.media = "not all";
    picture.append(source, image);
    button.append(picture, label);
    button.onclick = () => {
      state.wheels = name;
      actions.wheels?.(name);
      refresh();
    };
    document.querySelector("#wheel-options").append(button);
  });

  const seatImage = `${import.meta.env.BASE_URL}images/seats/original-seats.webp`;
  const seatOptions = document.querySelector("#seat-options");
  for (const name of ["Original seats", "Sport seats", "Bucket seats"]) {
    const available = name === "Original seats";
    const button = document.createElement("button");
    button.type = "button";
    button.className = "option-card seat-card";
    button.setAttribute("aria-label", available ? name : `${name}, coming soon`);
    button.dataset.selection = "seats";
    button.dataset.value = name;
    button.disabled = !available;
    button.innerHTML = `
      <span class="seat-option-preview">
        <img src="${seatImage}" alt="" width="1200" height="600" loading="lazy" decoding="async">
        ${available ? "" : `<span class="seat-coming-soon" role="img" aria-label="Coming soon">${paintLettering("Coming soon")}</span>`}
      </span>
      <strong></strong>
    `;
    button.querySelector("strong").textContent = name;
    if (available) {
      button.onclick = () => {
        state.seats = name;
        refresh();
        document.querySelector('#views .view-button[aria-label="Front Seats view"]')?.click();
      };
    }
    seatOptions.append(button);
  }

  // Camera buttons
  const viewNames = ["Overview", "Rear", "Side", "Tire", "Front", "Top", "Dashboard", "Front Seats", "Back Seats"];

  const interiorThumbnails = { Dashboard: "dash.png", "Front Seats": "seats.png", "Back Seats": "backSeats.png" };

  viewNames.forEach((name, index) => {
    const button = document.createElement("button");

    button.disabled = true;
    button.className = "view-button";

    button.innerHTML = `
      <img class="view-thumbnail" src="${import.meta.env.BASE_URL}views/${interiorThumbnails[name] || `${name}.png`}" alt="" draggable="false">
      <span>${name}</span>
    `;

    button.setAttribute("aria-label", name + " view");
    button.title = name + " view";
    button.setAttribute("aria-pressed", String(name === "Overview"));

    button.onclick = () => {
      actions.view(name);

      document.querySelectorAll(".view-button").forEach((other) => {
        other.setAttribute("aria-pressed", String(other === button));
      });
    };

    document.querySelector("#views").append(button);
  });

  // Keep all camera views reachable with mouse, keyboard, and native touch scrolling.
  const viewStrip = document.querySelector("#views");
  const viewNavigation = document.createElement("div");
  viewNavigation.className = "view-navigation";
  viewStrip.before(viewNavigation);
  const makeScrollButton = (label, symbol) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "view-scroll-button";
    button.setAttribute("aria-label", label);
    button.setAttribute("aria-controls", "views");
    button.innerHTML = `<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${symbol === "‹" ? "M15.5 5l-7 7 7 7" : "M8.5 5l7 7-7 7"}" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
    return button;
  };
  const previousViews = makeScrollButton("Scroll to previous camera views", "‹");
  const nextViews = makeScrollButton("Scroll to more camera views", "›");
  viewNavigation.append(previousViews, viewStrip, nextViews);
  viewStrip.tabIndex = 0;
  viewStrip.setAttribute("role", "group");
  viewStrip.setAttribute("aria-label", "Camera views. Swipe or use the arrow buttons to see more.");
  const syncScrollButtons = () => {
    previousViews.disabled = viewStrip.scrollLeft <= 1;
    nextViews.disabled = viewStrip.scrollLeft >= viewStrip.scrollWidth - viewStrip.clientWidth - 1;
  };
  const scrollViews = (direction) => {
    if (getComputedStyle(viewStrip).getPropertyValue("--view-gap").trim()) {
      // Measure the rendered stride, including the gap and fractional widths.
      const [first, second] = viewStrip.querySelectorAll(".view-button");
      if (!second) return;
      const stride = second.getBoundingClientRect().left - first.getBoundingClientRect().left;
      if (stride <= 0) return;
      const index = Math.round(viewStrip.scrollLeft / stride);
      const end = viewStrip.scrollWidth - viewStrip.clientWidth;
      viewStrip.scrollTo({ left: Math.max(0, Math.min(end, (index + direction) * stride)), behavior: "instant" });
      return;
    }
    viewStrip.scrollBy({
      left: direction * Math.max(120, viewStrip.clientWidth * 0.75),
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    });
  };
  previousViews.addEventListener("click", () => scrollViews(-1));
  nextViews.addEventListener("click", () => scrollViews(1));

  // Mouse drag works over thumbnails and the spaces between them.
  // Touch and pen keep native scrolling and normal tap behavior.
  let stripDrag = null;
  let suppressDragClick = false;
  viewStrip.addEventListener("pointerdown", (event) => {
    if (event.pointerType !== "mouse" || event.button !== 0) return;
    suppressDragClick = false;
    stripDrag = { id: event.pointerId, x: event.clientX, scroll: viewStrip.scrollLeft, active: false };
  });
  window.addEventListener("pointermove", (event) => {
    if (!stripDrag || event.pointerId !== stripDrag.id) return;
    if (!(event.buttons & 1)) { endStripDrag(); return; }
    const delta = event.clientX - stripDrag.x;
    if (!stripDrag.active && Math.abs(delta) > 5) {
      stripDrag.active = true;
      suppressDragClick = true;
      viewStrip.setPointerCapture(event.pointerId);
      viewStrip.classList.add("is-dragging");
    }
    if (stripDrag.active) {
      event.preventDefault();
      viewStrip.scrollLeft = stripDrag.scroll - delta;
    }
  }, { passive: false });
  function endStripDrag() {
    const drag = stripDrag;
    stripDrag = null;
    viewStrip.classList.remove("is-dragging");
    if (drag && viewStrip.hasPointerCapture(drag.id)) viewStrip.releasePointerCapture(drag.id);
  }
  ["pointerup", "pointercancel"].forEach((type) => {
    window.addEventListener(type, (event) => {
      if (stripDrag && event.pointerId === stripDrag.id) endStripDrag();
    });
  });
  viewStrip.addEventListener("lostpointercapture", endStripDrag);
  window.addEventListener("blur", endStripDrag);
  viewStrip.addEventListener("click", (event) => {
    if (suppressDragClick && event.detail !== 0) {
      event.preventDefault();
      event.stopImmediatePropagation();
      suppressDragClick = false;
    }
  }, true);
  viewStrip.addEventListener("scroll", syncScrollButtons, { passive: true });
  new ResizeObserver(syncScrollButtons).observe(viewStrip);
  viewStrip.addEventListener("wheel", (event) => {
    // Trackpad horizontal swipes remain native; do not intercept browser pinch zoom.
    if (event.ctrlKey || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewStrip.clientWidth : 1;
    const delta = event.deltaY * unit;
    const max = viewStrip.scrollWidth - viewStrip.clientWidth;
    if ((delta > 0 && viewStrip.scrollLeft < max - 1) || (delta < 0 && viewStrip.scrollLeft > 1)) {
      event.preventDefault();
      if (viewNavigation.closest(".fullscreen-views-open")) scrollViews(Math.sign(delta));
      else viewStrip.scrollLeft += delta;
    }
  }, { passive: false });
  viewStrip.addEventListener("keydown", (event) => {
    if (event.target !== viewStrip && !viewNavigation.closest(".fullscreen-views-open")) return;
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      event.preventDefault();
      scrollViews(event.key === "ArrowRight" ? 1 : -1);
    }
  });
  syncScrollButtons();

  // Summary dialog
  const dialog = document.querySelector("#summary-dialog");

  document.querySelector("#summary-toggle").onclick = () => {
    dialog.showModal();
  };

  document.querySelector("#close-summary").onclick = () => {
    dialog.close();
  };

  function download(data, name) {
    const blob = new Blob([JSON.stringify(data, null, 2)], {
      type: "application/json",
    });

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = name;

    document.body.append(link);
    link.click();
    link.remove();

    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  document.querySelector("#save-config").onclick = () => {
    download(
      {
        version: 1,
        selections: state,
        placeholderCategories: ["seats"],
      },
      "porsche-configuration.json",
    );
  };

  document.querySelector("#reset-config").onclick = () => {
    Object.assign(state, {
      paint: "Original",
      wheels: "Standard Option",
      seats: "Original seats",
    });
    actions.wheels?.("Standard Option");

    if (ready) {
      actions.paint(null);
    }

    refresh();
  };

  document.querySelector("#reset-view").onclick = () => {
    actions.view("Overview");

    document.querySelectorAll(".view-button").forEach((button) => {
      button.setAttribute("aria-pressed", String(button.getAttribute("aria-label") === "Overview view"));
    });
  };

  // Environment controls
  const scenePanel = document.querySelector("#scene-settings");
  const sceneToggle = document.querySelector("#scene-toggle");
  const compactLandscape = matchMedia(
    "(orientation: landscape) and (max-height: 500px) and (max-width: 950px)",
  );
  let sceneAnimation;
  const desktopSceneMotion = matchMedia(
    "(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)",
  );
  const sceneViewer = scenePanel.closest("#viewer");
  const collapsedSceneFrame = { width: "0px", paddingRight: "0px", marginRight: "0px", overflow: "hidden" };
  function sceneFrame() {
    if (scenePanel.hidden) return collapsedSceneFrame;
    const { paddingRight, marginRight } = getComputedStyle(scenePanel);
    return { width: `${scenePanel.getBoundingClientRect().width}px`, paddingRight, marginRight, overflow: "hidden" };
  }
  function toggleScene(open) {
    if (open && compactLandscape.matches && isViewerFullscreen()) fullscreenOptions.open = false;
    const start = sceneFrame();
    sceneAnimation?.cancel();
    sceneToggle.setAttribute("aria-expanded", String(open));
    scenePanel.inert = !open;
    syncFullscreenViews(open && isViewerFullscreen());
    if (!desktopSceneMotion.matches || sceneViewer.clientWidth < 640) {
      scenePanel.hidden = !open;
      return;
    }
    scenePanel.hidden = false;
    sceneAnimation = scenePanel.animate([start, open ? sceneFrame() : collapsedSceneFrame], {
      duration: 240,
      easing: "cubic-bezier(0.4, 0, 0.2, 1)",
    });
    sceneAnimation.onfinish = () => {
      scenePanel.hidden = !open;
      sceneAnimation = undefined;
    };
  }
  sceneToggle.onclick = () => toggleScene(sceneToggle.getAttribute("aria-expanded") !== "true");
  document
    .querySelector(".scene-tools")
    .addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !scenePanel.hidden) {
        toggleScene(false);
        sceneToggle.focus();
        event.stopPropagation();
      }
    });
  function syncBackground(mode) {
    document.querySelectorAll("[data-background]").forEach((button) => {
      button.setAttribute("aria-pressed", String(button.dataset.background === mode));
    });
  }
  document.querySelectorAll("[data-background]").forEach((button) => {
    button.onclick = () => {
      syncBackground(button.dataset.background);
      actions.environment?.("background", button.dataset.background);
    };
  });
  document.querySelectorAll("[data-time]").forEach((button) => {
    button.onclick = () => {
      document.querySelectorAll("[data-time]").forEach((other) => {
        other.setAttribute("aria-pressed", String(other === button));
      });
      const night = button.dataset.time === "night";
      for (const [id, value] of Object.entries({
        brightness: night ? 0.2 : 0.5,
        exposure: night ? 0.9 : 1.25,
      })) {
        document.getElementById(id).value = value;
        document.getElementById(`${id}-value`).textContent = value.toFixed(2);
      }
      actions.environment?.("timeOfDay", button.dataset.time);
    };
  });
  const rotateButton = document.querySelector("#auto-rotate");
  function syncAutoRotate(enabled) {
    rotateButton.setAttribute("aria-pressed", String(enabled));
  }
  rotateButton.onclick = () => {
    const enabled = rotateButton.getAttribute("aria-pressed") !== "true";
    syncAutoRotate(enabled);
    actions.autoRotate?.(enabled);
  };
  const fullscreenButton = document.querySelector("#viewer-fullscreen");
  const portfolioOrigin = new URLSearchParams(window.location.search).get("portfolioOrigin");
  const viewerElement = document.querySelector("#viewer");
  // iOS browsers share WebKit, but Safari can draw under the landscape cutout.
  const mobileSafari = /Version\/\S+.*Mobile\/\S+.*Safari\//.test(navigator.userAgent);
  viewerElement.classList.toggle("mobile-safari", mobileSafari);
  const expandedViewerClass = "viewer-expanded";
  const sceneTools = sceneToggle.closest(".scene-tools");
  function syncFullscreenPanelSize() {
    if (!viewerElement.classList.contains("fullscreen-views-open")) return;
    const toolbar = sceneTools.getBoundingClientRect();
    const needsSecondRow = viewNavigation.getBoundingClientRect().right + 4 > toolbar.left;
    viewNavigation.style.setProperty("--view-lift", needsSecondRow ? `${toolbar.height + 4}px` : "0px");
  }
  const panelObserver = new ResizeObserver(syncFullscreenPanelSize);
  panelObserver.observe(sceneTools);
  panelObserver.observe(viewerElement);
  panelObserver.observe(viewNavigation);
  const viewsHome = document.createComment("Camera views");
  viewNavigation.before(viewsHome);
  function syncFullscreenViews(expanded) {
    if (viewerElement.classList.contains("fullscreen-views-open") === expanded) return;
    if (expanded) viewerElement.append(viewNavigation);
    else viewsHome.after(viewNavigation);
    viewerElement.classList.toggle("fullscreen-views-open", expanded);
    if (expanded) {
      syncFullscreenPanelSize();
      const selected = viewStrip.querySelector('.view-button[aria-pressed="true"]');
      selected?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
    }
    syncScrollButtons();
  }
  const optionSections = [...document.querySelectorAll(".options > .option-section")];
  const optionSectionsEnd = document.querySelector(".options > .build-summary");
  const fullscreenWheelSources = document.querySelectorAll("#wheel-options picture source");
  const fullscreenOptions = document.createElement("details");
  fullscreenOptions.className = "fullscreen-options";
  fullscreenOptions.hidden = true;
  fullscreenOptions.innerHTML = '<summary>Options &amp; colors</summary><div class="fullscreen-options-content"></div>';
  const fullscreenOptionsContent = fullscreenOptions.querySelector(".fullscreen-options-content");
  viewerElement.append(fullscreenOptions);
  fullscreenOptions.addEventListener("toggle", () => {
    if (fullscreenOptions.open && compactLandscape.matches && sceneToggle.getAttribute("aria-expanded") === "true") {
      toggleScene(false);
    }
  });

  function syncFullscreenOptions(expanded) {
    if (fullscreenOptions.hidden === !expanded) return;
    fullscreenOptions.hidden = !expanded;
    for (const source of fullscreenWheelSources) {
      source.media = expanded ? "(hover: hover) and (pointer: fine)" : "not all";
    }
    if (expanded) {
      fullscreenOptionsContent.append(...optionSections);
    } else {
      fullscreenOptions.open = false;
      optionSectionsEnd.before(...optionSections);
    }
  }

  function isViewerFullscreen() {
    return document.fullscreenElement === viewerElement || viewerElement.classList.contains(expandedViewerClass);
  }
  function syncFullscreenButton() {
    const expanded = isViewerFullscreen();
    syncFullscreenOptions(expanded);
    syncFullscreenViews(expanded && sceneToggle.getAttribute("aria-expanded") === "true");
    const label = expanded ? "Exit fullscreen" : "Enter fullscreen";
    fullscreenButton.setAttribute("aria-label", label);
    fullscreenButton.title = label;
    fullscreenButton.querySelector("path").setAttribute("d", expanded
      ? "M3 9h6V3M21 9h-6V3M3 15h6v6M21 15h-6v6"
      : "M9 3H3v6M15 3h6v6M3 15v6h6M21 15v6h-6");
    if (window.parent !== window && portfolioOrigins.has(portfolioOrigin)) {
      window.parent.postMessage(
        { type: "porsche-configurator:fullscreen", active: expanded },
        portfolioOrigin,
      );
    }
  }
  function setExpandedViewer(expanded) {
    viewerElement.classList.toggle(expandedViewerClass, expanded);
    document.documentElement.classList.toggle(expandedViewerClass, expanded);
    viewerElement.dispatchEvent(new Event("viewer-expansion-change"));
    syncFullscreenButton();
  }
  const portraitTouch = matchMedia("(pointer: coarse) and (orientation: portrait)");
  const fullscreenFeedback = document.querySelector("#scene-feedback");
  portraitTouch.addEventListener("change", async ({ matches }) => {
    fullscreenFeedback.hidden = true;
    if (!matches || !isViewerFullscreen()) return;
    if (viewerElement.classList.contains(expandedViewerClass)) setExpandedViewer(false);
    else await document.exitFullscreen();
  });
  fullscreenButton.onclick = async () => {
    fullscreenFeedback.hidden = true;
    if (portraitTouch.matches && !isViewerFullscreen()) {
      fullscreenFeedback.textContent = "Rotate your phone to landscape to enter fullscreen.";
      fullscreenFeedback.hidden = false;
      return;
    }
    if (viewerElement.classList.contains(expandedViewerClass)) {
      setExpandedViewer(false);
      return;
    }
    if (document.fullscreenElement === viewerElement) {
      await document.exitFullscreen();
      return;
    }
    if (document.fullscreenEnabled && viewerElement.requestFullscreen) {
      try {
        await viewerElement.requestFullscreen();
        return;
      } catch {
        // Some mobile browsers and embeds restrict native fullscreen.
      }
    }
    setExpandedViewer(true);
  };
  document.addEventListener("fullscreenchange", syncFullscreenButton);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && viewerElement.classList.contains(expandedViewerClass)) {
      setExpandedViewer(false);
    }
  });

  ["brightness", "rotation", "exposure"].forEach((id) => {
    document.getElementById(id).oninput = (event) => {
      const value = Number(event.target.value);

      document.getElementById(`${id}-value`).textContent =
        id === "rotation" ? `${value}°` : value.toFixed(2);

      actions.environment?.(id, value);
    };
  });

  document.querySelector("#crest-metalness").oninput = (event) => {
    const value = Number(event.target.value);
    document.querySelector("#crest-metalness-value").textContent =
      `${Math.round(value * 100)}%`;
    actions.environment?.("crestMetalness", value);
  };

  document.querySelector("#dof-focus").disabled = true;
  document.querySelector("#dof-autofocus").onchange = (event) => {
    document.querySelector("#dof-focus").disabled = event.target.checked;
    actions.dof?.("autoFocus", event.target.checked);
  };

  // Depth-of-field controls
  document.querySelector("#dof-enabled").onchange = (event) => {
    actions.dof?.("enabled", event.target.checked);
  };

  ["focus", "aperture", "maxblur"].forEach((key) => {
    document.getElementById(`dof-${key}`).oninput = (event) => {
      const value = Number(event.target.value);

      document.getElementById(`dof-${key}-value`).textContent = value.toFixed(
        key === "focus" ? 2 : 3,
      );

      actions.dof?.(key, value);
    };
  });

  // Saved camera controls
  function refreshSaved() {
    const select = document.querySelector("#saved-views");
    select.replaceChildren();

    views.forEach((view, index) => {
      const option = document.createElement("option");
      option.value = index;
      option.textContent = view.name;
      select.append(option);
    });

    document.querySelector("#load-view").disabled = !ready || !views.length;

    document.querySelector("#export-views").disabled = !views.length;
  }

  if (import.meta.env.DEV) {
    const eye = document.querySelector("#toggle-admin-tools");
    const devPanel = document.querySelector("#dev-panel");
    document.body.append(devPanel);
    const devPanelHeader = devPanel.querySelector(":scope > summary");
    const cameraToolsButton = document.querySelector("#toggle-camera-tools");
    const themeControl = document.querySelector("#admin-theme-control");
    let panelDrag = null;
    let suppressPanelToggle = false;
    const positionDevPanel = (left, top) => {
      const bounds = devPanel.getBoundingClientRect();
      const margin = 8;
      const maxLeft = Math.max(margin, window.innerWidth - bounds.width - margin);
      const maxTop = Math.max(margin, window.innerHeight - bounds.height - margin);
      devPanel.style.left = `${Math.round(Math.max(margin, Math.min(maxLeft, left)))}px`;
      devPanel.style.top = `${Math.round(Math.max(margin, Math.min(maxTop, top)))}px`;
      devPanel.style.right = "auto";
      devPanel.style.bottom = "auto";
    };
    devPanelHeader.addEventListener("pointerdown", (event) => {
      if (!event.isPrimary || event.button !== 0) return;
      const bounds = devPanel.getBoundingClientRect();
      panelDrag = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        left: bounds.left,
        top: bounds.top,
        moved: false,
      };
      devPanelHeader.setPointerCapture(event.pointerId);
    });
    devPanelHeader.addEventListener("pointermove", (event) => {
      if (!panelDrag || panelDrag.pointerId !== event.pointerId) return;
      const dx = event.clientX - panelDrag.startX;
      const dy = event.clientY - panelDrag.startY;
      if (!panelDrag.moved && Math.hypot(dx, dy) < 4) return;
      panelDrag.moved = true;
      event.preventDefault();
      positionDevPanel(panelDrag.left + dx, panelDrag.top + dy);
    });
    const finishPanelDrag = (event) => {
      if (!panelDrag || panelDrag.pointerId !== event.pointerId) return;
      const moved = panelDrag.moved;
      if (devPanelHeader.hasPointerCapture(event.pointerId)) {
        devPanelHeader.releasePointerCapture(event.pointerId);
      }
      panelDrag = null;
      if (moved) {
        suppressPanelToggle = true;
        window.setTimeout(() => { suppressPanelToggle = false; }, 0);
      }
    };
    devPanelHeader.addEventListener("pointerup", finishPanelDrag);
    devPanelHeader.addEventListener("pointercancel", finishPanelDrag);
    devPanelHeader.addEventListener("click", (event) => {
      if (!suppressPanelToggle) return;
      event.preventDefault();
      event.stopPropagation();
      suppressPanelToggle = false;
    });
    devPanelHeader.addEventListener("keydown", (event) => {
      if (!event.altKey) return;
      const movement = {
        ArrowLeft: [-24, 0],
        ArrowRight: [24, 0],
        ArrowUp: [0, -24],
        ArrowDown: [0, 24],
      }[event.key];
      if (!movement) return;
      event.preventDefault();
      const bounds = devPanel.getBoundingClientRect();
      positionDevPanel(bounds.left + movement[0], bounds.top + movement[1]);
    });
    window.addEventListener("resize", () => {
      if (!devPanel.hidden && devPanel.style.left) {
        const bounds = devPanel.getBoundingClientRect();
        positionDevPanel(bounds.left, bounds.top);
      }
    });
    const applyMode = (admin) => {
      themeControl.hidden = !admin;
      eye.setAttribute("aria-pressed", String(admin));
      cameraToolsButton.hidden = !admin;
      devPanel.hidden = !admin;
      devPanel.open = admin;
      window.dispatchEvent(new CustomEvent("porsche-admin-visibility", { detail: admin }));
      cameraToolsButton.setAttribute("aria-expanded", String(admin));
    };
    eye.onclick = () => applyMode(eye.getAttribute("aria-pressed") !== "true");
    cameraToolsButton.onclick = () => {
      devPanel.open = !devPanel.open;
      if (devPanel.open) devPanel.scrollIntoView({ block: "nearest", behavior: "smooth" });
    };
    devPanel.addEventListener("toggle", () => {
      cameraToolsButton.setAttribute("aria-expanded", String(devPanel.open));
    });
    applyMode(false);
  }

  const overlaysButton = document.querySelector("#toggle-viewer-overlays");
  function toggleViewerOverlays() {
    const hidden = viewerElement.classList.toggle("viewer-overlays-hidden");
    overlaysButton.setAttribute("aria-pressed", String(hidden));
    overlaysButton.title = hidden ? "Show viewer controls (H)" : "Hide viewer controls (H)";
  }
  overlaysButton.onclick = toggleViewerOverlays;
  window.addEventListener("keydown", (event) => {
    const editing = event.target instanceof Element && event.target.closest("input, textarea, select, [contenteditable]");
    if (event.key.toLowerCase() !== "h" || event.repeat || event.ctrlKey || event.metaKey || event.altKey || editing) return;
    event.preventDefault();
    toggleViewerOverlays();
  });

  document.querySelector("#fov").oninput = (event) => {
    const value = Number(event.target.value);

    document.querySelector("#fov-value").textContent = `${value}°`;
    actions.fov?.(value);
  };

  document.querySelector("#tire-view-pan").onchange = (event) => {
    tireViewPanEnabled = event.target.checked;
    actions.tireViewPan?.(tireViewPanEnabled);
    showNavigationTip();
  };

  document.querySelector("#capture-view").onclick = () => {
    const name = document.querySelector("#view-name").value.trim();
    const message = document.querySelector("#dev-message");

    if (!name) {
      message.textContent = "Enter a view name first.";
      return;
    }

    const view = {
      name,
      ...actions.capture(),
    };

    const existingIndex = views.findIndex((item) => item.name === name);

    if (existingIndex < 0) {
      views.push(view);
    } else {
      views[existingIndex] = view;
    }

    try {
      localStorage.setItem("porsche-camera-views-v1", JSON.stringify(views));

      message.textContent = `Saved “${name}” in this browser.`;
    } catch {
      message.textContent =
        "Saved for this session. Download JSON for a backup.";
    }

    refreshSaved();

    document.querySelector("#saved-views").value = views.findIndex(
      (item) => item.name === name,
    );
  };

  document.querySelector("#load-view").onclick = () => {
    const index = Number(document.querySelector("#saved-views").value);

    const view = views[index];

    if (view) {
      actions.restore(view);
      document.querySelector("#view-name").value = view.name;
      syncFov(view.fov);
    }
  };

  document.querySelector("#export-views").onclick = () => {
    download(
      {
        coordinateSystem: "Viewer space: car centered, longest side 4 units",
        views,
      },
      "camera-views.json",
    );
  };

  function syncFov(value) {
    document.querySelector("#fov").value = value;
    document.querySelector("#fov-value").textContent = `${Math.round(value)}°`;
  }

  refresh();
  refreshSaved();

  bindThemeSelector(document.querySelector("#site-theme"));

  let tipTimer;
  let tipHideTimer;
  function showNavigationTip(hasDoors = navigationHasDoors) {
    clearTimeout(tipTimer);
    clearTimeout(tipHideTimer);
    navigationHasDoors = hasDoors;
    const touch = window.matchMedia("(any-pointer: coarse)").matches;
    const text = touch ? "Swipe to rotate • Pinch to zoom" : "Drag to rotate • Scroll to zoom";
    const panTip = tireViewPanEnabled
      ? (touch ? "Two-finger drag to pan in Tire view" : "Right-drag to pan in Tire view")
      : "";
    const doorTip = hasDoors
      ? (touch ? "Tap a door icon to open/close" : "Click a door icon to open/close")
      : "";
    const message = [text, panTip, doorTip].filter(Boolean).join(" • ");
    const tips = [...document.querySelectorAll("#status, .viewer-caption")];
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    for (const tip of tips) {
      tip.textContent = message;
      tip.hidden = false;
      tip.style.visibility = "visible";
      tip.style.opacity = "1";
      tip.style.pointerEvents = "none";
      tip.style.transition = reducedMotion ? "none" : "opacity 600ms ease";
    }
    tipTimer = window.setTimeout(() => {
      for (const tip of tips) tip.style.opacity = "0";
      tipHideTimer = window.setTimeout(() => {
        for (const tip of tips) {
          tip.hidden = true;
          tip.style.visibility = "hidden";
        }
      }, reducedMotion ? 0 : 600);
    }, 15000);
  }

  return {
    viewer: document.querySelector("#viewer"),
    status: document.querySelector("#status"),

    connect(callbacks) {
      actions = callbacks;
    },

    ready(paintFound) {
      ready = true;

      document
        .querySelectorAll(
          ".view-button, #reset-view, #capture-view, #auto-rotate",
        )
        .forEach((button) => {
          button.disabled = false;
        });

      document.querySelectorAll(".swatch").forEach((button) => {
        button.disabled = !paintFound;
      });

      document.querySelector("#paint-help").textContent = paintFound
        ? "Color previews use your existing paint finish."
        : "Car-paint material not found; swatches are unavailable.";

      document.querySelector("#dev-message").textContent =
        "Compose your shot, name it, then save.";

      refreshSaved();
    },

    syncFov,
    syncAutoRotate,
    syncBackground,
    showNavigationTip,

    manualView() {
      document.querySelectorAll(".view-button").forEach((button) => {
        button.setAttribute("aria-pressed", "false");
      });
    },
  };
}
