import { Mesh, MeshBasicMaterial, Path, Shape, ShapeGeometry } from "three";

// Vector outlines follow the wide numerals on the 911 Turbo S badge.
export function createOverviewTitle() {
  const nine = new Shape();
  nine.moveTo(0, 0);
  nine.lineTo(1.72, 0);
  nine.lineTo(1.72, 0.84);
  nine.quadraticCurveTo(1.72, 1, 1.56, 1);
  nine.lineTo(0.16, 1);
  nine.quadraticCurveTo(0, 1, 0, 0.84);
  nine.lineTo(0, 0.52);
  nine.quadraticCurveTo(0, 0.36, 0.16, 0.36);
  nine.lineTo(1.19, 0.36);
  nine.lineTo(1.19, 0.26);
  nine.lineTo(0, 0.26);
  nine.closePath();
  const counter = new Path();
  counter.moveTo(0.53, 0.61);
  counter.lineTo(0.53, 0.74);
  counter.lineTo(1.19, 0.74);
  counter.lineTo(1.19, 0.61);
  counter.closePath();
  nine.holes.push(counter);

  function one(x) {
    const glyph = new Shape();
    glyph.moveTo(x, 0.94);
    glyph.lineTo(x + 0.94, 1);
    glyph.lineTo(x + 0.94, 0);
    glyph.lineTo(x + 0.34, 0);
    glyph.lineTo(x + 0.34, 0.7);
    glyph.lineTo(x, 0.66);
    glyph.closePath();
    return glyph;
  }

  const geometry = new ShapeGeometry([nine, one(1.8), one(2.82)]).center();
  const material = new MeshBasicMaterial({ transparent: true, depthWrite: false });
  material.color.setScalar(1.45); // White, just below the night bloom threshold.
  const title = new Mesh(geometry, material);
  title.renderOrder = -4;
  title.visible = false;
  return title;
}
