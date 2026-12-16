// DOM only, so diagnostics never become part of a PNG capture.
export function createPerformanceOverlay(viewer, controls) {
  const label = document.createElement("label");
  label.style.cssText = "display:flex;align-items:center;gap:8px";
  label.innerHTML = '<input type="checkbox" checked style="width:auto;margin:0"> Performance overlay';
  controls.prepend(label);
  const toggle = label.querySelector("input");
  const panel = document.createElement("div");
  panel.id = "performance-overlay";
  panel.hidden = true;
  panel.innerHTML = `
    <style>
      #performance-overlay {
        position:absolute; top:12px; left:12px; z-index:4; pointer-events:none;
        width:180px; padding:9px 11px; border-radius:13px; color:#fff;
        background:rgba(14,21,24,.84); border:1px solid #ffffff45;
        font:11px/1.5 ui-monospace,monospace; font-variant-numeric:tabular-nums;
      }
      #viewer:has(#status:not(:empty)):not(.showing-overview-title) #performance-overlay { top:52px }
      #viewer:is(:fullscreen,.viewer-expanded) #performance-overlay {
        left:auto; right:max(12px,env(safe-area-inset-right)); top:calc(56px + env(safe-area-inset-top));
      }
      #performance-overlay div { display:flex; align-items:baseline; justify-content:space-between }
      #performance-overlay strong { font-size:15px; color:#9bf4cf }
      #performance-overlay span { color:#d2dadd }
      #performance-overlay svg { display:block; width:100%; height:27px; margin:4px 0 }
    </style>
    <div><strong>— FPS</strong><span>AO —</span></div>
    <svg viewBox="0 0 120 27" preserveAspectRatio="none" aria-hidden="true">
      <path stroke="#ffffff47" d="M0 18H120 M0 9H120" />
      <path stroke="#9bf4cf" fill="none" />
      <path stroke="#ffac73" fill="none" />
    </svg>
    <div><span>Frame p95</span><b>—</b></div>
    <div><span>Door CPU peak</span><b>—</b></div>`;
  viewer.append(panel);
  const fps = panel.querySelector("strong");
  const ao = panel.querySelector("span");
  const [p95, door] = panel.querySelectorAll("b");
  const [, normal, slow] = panel.querySelectorAll("path");
  const samples = [];
  let admin = false;
  let previous = 0;
  let lastUpdate = 0;
  let active = false;
  function sync() {
    active = admin && toggle.checked && !document.hidden;
    panel.hidden = !active;
    previous = lastUpdate = 0;
    samples.length = 0;
  }
  function onAdmin(event) {
    admin = event.detail;
    sync();
  }
  toggle.addEventListener("change", sync);
  document.addEventListener("visibilitychange", sync);
  window.addEventListener("porsche-admin-visibility", onAdmin);

  return {
    get active() { return active; },
    sample(now, doorMs, aoEnabled) {
      const ms = now - previous;
      previous = now;
      if (!lastUpdate) {
        lastUpdate = now;
        return;
      }
      samples.push({ now, ms, doorMs });
      while (samples[0].now <= now - 1000) samples.shift();
      if (now - lastUpdate < 250) return;
      lastUpdate = now;
      const times = samples.map(s => s.ms).sort((a, b) => a - b);
      fps.textContent = Math.round(1000 * times.length / times.reduce((a, b) => a + b)) + " FPS";
      ao.textContent = aoEnabled ? "AO on" : "AO off";
      p95.textContent = times[Math.ceil(times.length * 0.95) - 1].toFixed(1) + " ms";
      door.textContent = Math.max(...samples.map(s => s.doorMs)).toFixed(1) + " ms";
      // One second of frame times, with guides at 60 and 30 FPS.
      let green = "", orange = "";
      for (const s of samples) {
        const x = Math.round(119 - (now - s.now) * 0.119);
        const bar = `M${x} 27v-${Math.min(27, Math.round(s.ms * 0.54))}`;
        if (s.ms > 1000 / 30) orange += bar;
        else green += bar;
      }
      normal.setAttribute("d", green);
      slow.setAttribute("d", orange);
    },
    dispose() {
      document.removeEventListener("visibilitychange", sync);
      window.removeEventListener("porsche-admin-visibility", onAdmin);
      panel.remove();
      label.remove();
    },
  };
}
