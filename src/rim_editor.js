import { Color } from "three";
import { ColorConverter } from "three/addons/math/ColorConverter.js";

const fields = [
  ["metalness", "Metallic", 1, 0.01],
  ["roughness", "Roughness", 1, 0.01],
  ["h", "Hue", 360, 0.001],
  ["s", "Saturation", 1, 0.001],
  ["v", "Value", 1, 0.001],
];

function readFinish(material) {
  const { h, s, v } = ColorConverter.getHSV(material.color, {});
  return {
    metalness: material.metalness, roughness: material.roughness,
    h: h * 360, s: v ? s : 0, v,
  };
}

function setColor(color, { h, s, v }) {
  // Use the GLB's linear color space. Achromatic endpoints need no HSV division.
  if (!v || !s) return color.setScalar(v);
  return ColorConverter.setHSV(color, h / 360, s, v);
}

function applyFinish(material, finish) {
  material.metalness = finish.metalness;
  material.roughness = finish.roughness;
  setColor(material.color, finish);
}

export function createRimEditor(panel, root, refresh) {
  const editor = document.createElement("details");
  editor.id = "rim-editor";
  editor.innerHTML = `
    <style>
      #rim-editor .rim-color {
        appearance: none;
        height: 16px;
        margin: 6px 0 0;
        border-radius: 3px;
        cursor: pointer;
      }
      #rim-editor .rim-color::-webkit-slider-thumb {
        appearance: none;
        width: 5px;
        height: 18px;
        border: 1px solid #222;
        background: white;
        border-radius: 2px;
      }
      #rim-editor .rim-color::-moz-range-thumb {
        width: 4px;
        height: 16px;
        border: 1px solid #222;
        background: white;
        border-radius: 2px;
      }
    </style>
    <summary>Rim finish</summary>
    <div class="scene-sliders">
      <label>Material <select id="rim-part"></select></label>
      <div style="display:flex;align-items:center;gap:8px">
        <span id="rim-swatch" style="width:48px;height:28px;border:1px solid #8886;border-radius:5px"></span>
        <code id="rim-material-name"></code>
      </div>
      <button type="button">Reset this finish</button>
    </div>`;
  panel.prepend(editor);
  const controls = editor.querySelector(".scene-sliders");
  const part = editor.querySelector("select");
  const reset = editor.querySelector("button");
  const swatch = editor.querySelector("#rim-swatch");
  const materialName = editor.querySelector("#rim-material-name");
  const defaults = new WeakMap();
  const edits = new Map();
  const sliders = new Map();
  let option;
  let groups;
  let finish;
  const key = () => option + "/" + part.value;
  const sample = new Color();

  function preview() {
    const material = groups.get(part.value).values().next().value;
    materialName.textContent = material.name;
    swatch.style.backgroundColor = material.color.getStyle();
    for (const channel of ["s", "v"]) {
      const stops = Array.from({ length: 17 }, (_, i) =>
        setColor(sample, { ...finish, [channel]: i / 16 }).getStyle());
      sliders.get(channel).input.style.background = `linear-gradient(to right, ${stops.join(",")})`;
    }
  }

  function display() {
    const material = groups.get(part.value).values().next().value;
    finish = { ...(edits.get(key()) ?? readFinish(material)) };
    for (const [name, { input, number, digits }] of sliders) {
      input.value = finish[name];
      number.value = input.valueAsNumber.toFixed(digits);
    }
    preview();
  }

  for (const [name, title, max, step] of fields) {
    const row = document.createElement("div");
    const digits = step === 0.001 ? 3 : 2;
    const bounds = `min="0" max="${max}" step="${step}"`;
    row.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between">
        <label for="rim-${name}">${title}${name === "h" ? " (°)" : ""}</label>
        <input type="number" id="rim-${name}-value" aria-label="${title} value" ${bounds}
          style="width:86px;margin:0;padding:4px;text-align:right;font-variant-numeric:tabular-nums">
      </div>
      <input type="range" id="rim-${name}" ${bounds}>`;
    const [number, input] = row.querySelectorAll("input");
    if (digits === 3) input.className = "rim-color";
    if (name === "h") input.style.background = "linear-gradient(to right, red, yellow, lime, cyan, blue, magenta, red)";
    sliders.set(name, { input, number, digits });
    function change() {
      finish[name] = input.valueAsNumber;
      edits.set(key(), finish);
      for (const material of groups.get(part.value)) applyFinish(material, finish);
      preview();
      refresh();
    }
    input.oninput = () => {
      number.value = input.valueAsNumber.toFixed(digits);
      change();
    };
    number.oninput = () => {
      if (!number.value || !number.validity.valid) return;
      input.value = number.value;
      change();
    };
    number.onblur = () => { number.value = input.valueAsNumber.toFixed(digits); };
    controls.insertBefore(row, reset);
  }
  part.onchange = display;
  reset.onclick = () => {
    edits.delete(key());
    for (const material of groups.get(part.value)) {
      const original = defaults.get(material);
      material.color.copy(original.color);
      material.metalness = original.metalness;
      material.roughness = original.roughness;
    }
    display();
    refresh();
  };

  // Day/Night can replace material instances, so resolve the current meshes again.
  return function sync(selected) {
    const previous = selected === option ? part.value : "Rim";
    option = selected;
    groups = new Map();
    const suffix = selected === "Standard Option" ? "" : selected === "Lightweight Option" ? "Option02" : "Option03";
    for (const [name, prefix] of [["Rim", "rim"], ["Chrome", "rimChrome"]]) {
      const materials = new Set();
      for (const corner of ["FL", "FR", "BL", "BR"]) {
        root.getObjectByName(`${corner}_${prefix}${suffix}_geo`)?.traverse(mesh => {
          if (!mesh.isMesh) return;
          for (const material of [mesh.material].flat()) {
            if (!material.isMeshStandardMaterial) continue;
            if (!defaults.has(material)) defaults.set(material, {
              color: material.color.clone(), metalness: material.metalness, roughness: material.roughness,
            });
            materials.add(material);
          }
        });
      }
      if (materials.size) groups.set(name, materials);
    }
    editor.hidden = !groups.size;
    if (editor.hidden) return;
    part.replaceChildren(...Array.from(groups.keys(), name => new Option(`${option} — ${name}`, name)));
    if (groups.has(previous)) part.value = previous;
    for (const [name, materials] of groups) {
      const edit = edits.get(option + "/" + name);
      if (edit) for (const material of materials) applyFinish(material, edit);
    }
    display();
  };
}
