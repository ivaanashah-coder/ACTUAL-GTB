// Procedural car models, ported from Ivaan's buildCarModel / wheelGeo and extended
// (interiors, coupe and muscle bodies, headlight and tail-light meshes for the new lighting).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { U } from '../render/materials';

export interface CarType {
  id: string; n: string; L: number; W: number; H: number; max: number; acc: number; grip: number; mass: number;
  shape: string; cols: string[]; cop?: boolean; drive: 'fwd' | 'rwd' | 'awd';
}

export const CAR_TYPES: CarType[] = [
  { id: 'sedan', n: 'Commuter Sedan', L: 4.75, W: 1.85, H: 1.45, max: 52, acc: 9, grip: 7, mass: 1450, shape: 'sedan', drive: 'fwd', cols: ['#c8ccd2', '#3d4a5c', '#7a1f24', '#1f2f4a', '#d9d4c7', '#4b4f55', '#e9e9e6', '#101215'] },
  { id: 'hatch', n: 'Townie Hatchback', L: 4.15, W: 1.77, H: 1.5, max: 50, acc: 9.5, grip: 7.5, mass: 1200, shape: 'hatch', drive: 'fwd', cols: ['#d64b3c', '#3f7fbf', '#e6c34a', '#5aa06a', '#f0f0ee', '#8a4fa3', '#2b2e33'] },
  { id: 'wagon', n: 'Brahmin Wagon', L: 4.9, W: 1.86, H: 1.55, max: 50, acc: 8, grip: 6.5, mass: 1600, shape: 'wagon', drive: 'awd', cols: ['#2f4f3a', '#5a3b2e', '#9aa3a8', '#1c2838', '#7b6a52'] },
  { id: 'hybrid', n: 'Faculty Hybrid', L: 4.55, W: 1.77, H: 1.48, max: 46, acc: 7.5, grip: 7, mass: 1400, shape: 'hybrid', drive: 'fwd', cols: ['#b9c4c9', '#6d8fa6', '#f4f1e8', '#3b5d50', '#a9a07c', '#c62f2f'] },
  { id: 'suv', n: 'Pediatrician SUV', L: 4.9, W: 2.0, H: 1.8, max: 52, acc: 8.5, grip: 6, mass: 2100, shape: 'suv', drive: 'awd', cols: ['#111418', '#f1f1f1', '#4a4f57', '#2a3d66', '#6b1d1d', '#8c8f93'] },
  { id: 'pickup', n: 'Landscaper Pickup', L: 5.5, W: 2.0, H: 1.88, max: 50, acc: 8, grip: 6, mass: 2200, shape: 'pickup', drive: 'rwd', cols: ['#e9e9e6', '#9c2b22', '#2d5a3a', '#b38b3a', '#40464d', '#1d3557'] },
  { id: 'share', n: 'Zippy Share Car', L: 3.95, W: 1.72, H: 1.52, max: 46, acc: 9, grip: 7.5, mass: 1100, shape: 'hatch', drive: 'fwd', cols: ['#7cc242'] },
  { id: 'roadster', n: 'Old Money Roadster', L: 4.4, W: 1.82, H: 1.22, max: 68, acc: 13, grip: 8, mass: 1250, shape: 'roadster', drive: 'rwd', cols: ['#b01616', '#0f3d2e', '#e8c547', '#1a1a1a', '#d8d4c8'] },
  { id: 'antique', n: 'Antique Roadster', L: 4.6, W: 1.75, H: 1.78, max: 36, acc: 6, grip: 5.5, mass: 1300, shape: 'antique', drive: 'rwd', cols: ['#1b1b1b', '#5b0f14', '#24402e', '#d8cfb0'] },
  { id: 'police', n: 'Police Cruiser', L: 5.0, W: 1.92, H: 1.52, max: 62, acc: 11, grip: 8, mass: 1800, shape: 'police', drive: 'rwd', cols: ['#f4f4f4'], cop: true },
  { id: 'sports', n: 'Sports Coupe', L: 4.45, W: 1.92, H: 1.24, max: 78, acc: 15, grip: 9, mass: 1350, shape: 'coupe', drive: 'rwd', cols: ['#c41e1e', '#f2c230', '#1d1f24', '#e8e8e8', '#2457c5'] },
  { id: 'muscle', n: 'Muscle Car', L: 4.9, W: 1.94, H: 1.32, max: 70, acc: 13, grip: 6.8, mass: 1650, shape: 'muscle', drive: 'rwd', cols: ['#121417', '#7d1717', '#1b3b6f', '#d9d2c0', '#2f5d34'] },
  { id: 'tank', n: 'Main Battle Tank', L: 7.2, W: 3.6, H: 2.3, max: 19, acc: 6.5, grip: 9.5, mass: 24000, shape: 'tank', drive: 'awd', cols: ['#ffffff', '#e6dcc4', '#cfd6c0'] },
  { id: 'plane', n: 'Light Aircraft', L: 7.6, W: 1.5, H: 2.0, max: 70, acc: 9.5, grip: 7, mass: 1100, shape: 'plane', drive: 'awd', cols: ['#ffffff'] },
  { id: 'taxi', n: 'Brookline Cab', L: 4.8, W: 1.86, H: 1.47, max: 54, acc: 9.5, grip: 7.2, mass: 1500, shape: 'taxi', drive: 'fwd', cols: ['#f2c230'] },
  { id: 'heli', n: 'Helicopter', L: 4.0, W: 1.75, H: 2.3, max: 46, acc: 9, grip: 7, mass: 1300, shape: 'heli', drive: 'awd', cols: ['#ffffff'] },
  { id: 'bike', n: 'Street Bike', L: 2.1, W: 0.78, H: 1.25, max: 76, acc: 17, grip: 9, mass: 260, shape: 'bike', drive: 'rwd', cols: ['#c41e1e', '#1d4fc4', '#f2c230', '#1b1c1f', '#e8e8e8', '#2f9e4a'] },
  { id: 'ambulance', n: 'Ambulance', L: 6.2, W: 2.25, H: 2.75, max: 46, acc: 8.5, grip: 6.4, mass: 3800, shape: 'ambulance', drive: 'rwd', cols: ['#f4f4f1'] },
  { id: 'armored', n: 'Armored Cash Truck', L: 6.4, W: 2.3, H: 2.75, max: 38, acc: 6.5, grip: 6.2, mass: 6500, shape: 'armored', drive: 'rwd', cols: ['#dcdedf', '#40464d'] },
  { id: 'firetruck', n: 'Fire Engine', L: 8.4, W: 2.45, H: 3.05, max: 40, acc: 7, grip: 6.4, mass: 8500, shape: 'firetruck', drive: 'rwd', cols: ['#b8141c'] },
];
export const TYPE_BY_ID: Record<string, number> = Object.fromEntries(CAR_TYPES.map((t, i) => [t.id, i]));
/** shop vehicle -> car type */
export const SHOP_MODEL: Record<string, string> = { hatch: 'hatch', sedan: 'sedan', wagon: 'wagon', suv: 'suv', pickup: 'pickup', sports: 'sports', muscle: 'muscle', police: 'police', bike: 'bike', tank: 'tank', plane: 'plane', heli: 'heli' };

function vc(g: THREE.BufferGeometry, c: number[]) {
  const n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set(c, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g;
}
function boxG(sx: number, sy: number, sz: number, x: number, y: number, z: number, c: number[], rz?: number) { const g = new THREE.BoxGeometry(sx, sy, sz); if (rz) g.rotateZ(rz); g.translate(x, y, z); return vc(g, c); }
function tumble(g: THREE.BufferGeometry, y0: number, y1: number, k: number, yb?: number, kb?: number) {
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const y = p.getY(i); let f = 1 - k * Math.min(1, Math.max(0, (y - y0) / (y1 - y0))); if (yb !== undefined && y < yb) f *= 1 - kb! * Math.min(1, Math.max(0, (yb - y) / 0.15)); p.setZ(i, p.getZ(i) * f); }
  g.computeVertexNormals(); return g;
}
function extrudeSide(shape: THREE.Shape, width: number, bev: number) {
  const d = Math.max(0.02, width - 2 * bev);
  const g = new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: bev > 0, bevelThickness: bev, bevelSize: bev, bevelOffset: -bev, bevelSegments: 3, curveSegments: 14 });
  g.translate(0, 0, -d / 2); return g;
}
const clean = (g: THREE.BufferGeometry) => { const n = g.index ? g.toNonIndexed() : g; if (n.attributes.uv) n.deleteAttribute('uv'); if (n.attributes.uv1) n.deleteAttribute('uv1'); n.computeVertexNormals(); return n; };
const merge = (gs: THREE.BufferGeometry[]) => mergeGeometries(gs.map(clean))!;

export interface CarModel {
  paint: THREE.BufferGeometry; glass: THREE.BufferGeometry; trim: THREE.BufferGeometry; interior: THREE.BufferGeometry;
  head: THREE.BufferGeometry; tail: THREE.BufferGeometry; bar?: THREE.BufferGeometry;
  wr: number; wf: number; wb: number; wz: number; hl: number; belt: number; seams: number[]; seat: THREE.Vector3; type: CarType;
}

export function buildCarModel(T: CarType): CarModel {
  const L = T.L, Wd = T.W, H = T.H, s = T.shape; const hl = L / 2;
  const gc = 0.27, wr = s === 'antique' ? 0.4 : s === 'muscle' || s === 'coupe' ? 0.36 : 0.35, ar = wr + 0.06;
  const wf = hl - (s === 'pickup' ? 0.95 : s === 'antique' ? 0.85 : 0.82), wb = -hl + (s === 'pickup' ? 1.05 : s === 'wagon' || s === 'suv' ? 0.95 : 0.85);
  const belt = s === 'suv' || s === 'pickup' ? 1.05 : s === 'roadster' ? 0.84 : s === 'coupe' ? 0.8 : s === 'muscle' ? 0.86 : 0.93;
  const nose = s === 'suv' || s === 'pickup' ? 0.98 : s === 'roadster' || s === 'coupe' ? 0.68 : s === 'muscle' ? 0.82 : 0.8;
  const xW = s === 'suv' || s === 'pickup' ? hl - 1.45 : s === 'roadster' ? hl - 1.75 : s === 'coupe' ? hl - 1.65 : s === 'muscle' ? hl - 1.85 : hl - 1.5;
  const back = s === 'hatch' || s === 'wagon' || s === 'suv' ? 'box' : s === 'pickup' ? 'bed' : s === 'roadster' ? 'open' : 'trunk';
  const xDeck = back === 'trunk' ? -hl + (s === 'coupe' ? 0.9 : 1.05) : s === 'hatch' ? -hl + 0.25 : -hl + 0.15;
  const trunkY = back === 'trunk' ? belt + 0.03 : belt;
  let seams = [xW - 0.02, xW - 1.15];
  const paint: THREE.BufferGeometry[] = [], glass: THREE.BufferGeometry[] = [], trim: THREE.BufferGeometry[] = [], inter: THREE.BufferGeometry[] = [];
  const DK = [0.045, 0.045, 0.05], CH = [0.75, 0.76, 0.78], PL = [1.3, 1.3, 1.25], RB = [0.06, 0.06, 0.065], P1 = [1, 1, 1];
  const head: THREE.BufferGeometry[] = [], tail: THREE.BufferGeometry[] = [];
  let bar: THREE.BufferGeometry | undefined;
  if (s === 'antique') {
    paint.push(boxG(1.7, 0.55, 1.05, hl - 0.95, 0.98, 0, P1)); paint.push(tumble(boxG(1.75, 0.9, 1.62, -0.35, 1.25, 0, P1), 0.8, 1.7, 0.06)); paint.push(boxG(1.0, 0.5, 1.6, -hl + 0.6, 1.0, 0, P1));
    for (const [x, z] of [[wf, 1], [wf, -1], [wb, 1], [wb, -1]]) { const sh = new THREE.Shape(); sh.absarc(0, 0, 0.56, 0, Math.PI, false); sh.absarc(0, 0, 0.46, Math.PI, 0, true); const g = new THREE.ExtrudeGeometry(sh, { depth: 0.34, bevelEnabled: false, curveSegments: 16 }); g.translate(x, wr, z * (Wd / 2 - 0.17) - 0.17); paint.push(vc(g, P1)); }
    trim.push(boxG(L - 1.9, 0.05, 0.32, -0.05, 0.55, Wd / 2 - 0.16, DK), boxG(L - 1.9, 0.05, 0.32, -0.05, 0.55, -Wd / 2 + 0.16, DK));
    glass.push(boxG(1.2, 0.45, 1.66, -0.3, 1.45, 0, DK)); trim.push(boxG(1.85, 0.07, 1.7, -0.35, 1.72, 0, DK));
    trim.push(boxG(0.12, 0.5, 0.95, hl - 0.06, 1.0, 0, CH), boxG(0.08, 0.2, Wd - 0.1, hl, 0.55, 0, CH), boxG(0.08, 0.2, Wd - 0.1, -hl, 0.55, 0, CH));
    trim.push(vc(new THREE.CylinderGeometry(0.36, 0.36, 0.16, 16).rotateZ(Math.PI / 2).translate(-hl - 0.1, 0.95, 0), DK));
    glass.push(boxG(0.04, 0.42, 1.2, hl - 1.85, 1.5, 0, DK, -0.15));
    for (const z of [1, -1]) { head.push(vc(new THREE.CylinderGeometry(0.11, 0.11, 0.08, 14).rotateZ(Math.PI / 2).translate(hl - 0.05, 1.1, z * 0.62), [1, 1, 1])); tail.push(boxG(0.04, 0.1, 0.14, -hl + 0.02, 0.85, z * 0.55, [1, 1, 1])); }
    addInterior(inter, -0.3, 0.8, Wd, 0.3);
    return finish(T, { paint, glass, trim, inter, head, tail, wr, wf, wb, wz: Wd / 2 - 0.16, hl, belt: 1, seams: [], seat: new THREE.Vector3(-0.2, 1.1, 0.3) });
  }
  if (s === 'armored') return armoredModel(T);
  if (s === 'ambulance') return ambulanceModel(T);
  if (s === 'firetruck') return fireTruckModel(T);
  // lower body side profile with wheel arches
  const sh = new THREE.Shape(); sh.moveTo(-hl + 0.2, gc);
  sh.lineTo(wb - ar, gc); sh.absarc(wb, wr, ar, Math.PI, 0, true); sh.lineTo(wb + ar, gc); sh.lineTo(wf - ar, gc); sh.absarc(wf, wr, ar, Math.PI, 0, true); sh.lineTo(wf + ar, gc);
  sh.lineTo(hl - 0.22, gc); sh.quadraticCurveTo(hl, gc, hl, 0.5); sh.lineTo(hl - 0.03, nose - 0.12); sh.quadraticCurveTo(hl - 0.05, nose, hl - 0.35, nose + 0.02); sh.lineTo(xW, belt);
  if (back === 'trunk') { sh.lineTo(xDeck, belt); sh.lineTo(-hl + 0.4, trunkY); sh.quadraticCurveTo(-hl + 0.03, trunkY, -hl + 0.02, trunkY - 0.22); sh.lineTo(-hl, 0.5); }
  else { sh.lineTo(-hl + 0.06, belt); sh.quadraticCurveTo(-hl, belt, -hl, belt - 0.12); sh.lineTo(-hl, 0.5); }
  sh.quadraticCurveTo(-hl, gc, -hl + 0.2, gc);
  paint.push(vc(tumble(extrudeSide(sh, Wd, 0.07), belt - 0.3, belt + 0.05, 0.05, 0.42, 0.04), P1));
  for (const x of [wf, wb]) trim.push(vc(new THREE.CylinderGeometry(ar - 0.01, ar - 0.01, Wd - 0.16, 16, 1, true, -Math.PI / 2, Math.PI).rotateX(Math.PI / 2).translate(x, wr, 0), [0.03, 0.03, 0.03]));
  const roof = H, Wc = Wd - 0.24;
  let cabinMid = xW - 1.2;
  if (back !== 'open') {
    let xRf: number, xRr: number, xRb: number;
    if (back === 'trunk') { xRf = xW - (s === 'coupe' || s === 'muscle' ? 0.8 : 0.62); xRr = xDeck + (s === 'coupe' ? 0.75 : 0.55); xRb = xDeck; }
    else if (back === 'bed') { xRf = xW - 0.5; xRr = xW - 1.6; xRb = xW - 1.72; }
    else { xRf = xW - 0.62; xRr = -hl + 0.32; xRb = -hl + 0.1; }
    if (s === 'hybrid') xRr = xDeck + 0.85;
    cabinMid = (xRf + xRr) / 2;
    const cs = new THREE.Shape(); cs.moveTo(xW - 0.02, belt - 0.04); cs.lineTo(xRf, roof - 0.07); cs.quadraticCurveTo(xRf - 0.1, roof, xRf - 0.25, roof); cs.lineTo(xRr + 0.18, roof); cs.quadraticCurveTo(xRr + 0.02, roof, xRr, roof - 0.08); cs.lineTo(xRb, belt - 0.04); cs.closePath();
    glass.push(vc(tumble(extrudeSide(cs, Wc, 0.04), belt, roof, 0.18), DK));
    const rl = xRf - 0.22 - (xRr + 0.14); paint.push(vc(tumble(new THREE.BoxGeometry(rl, 0.05, Wc * 0.84).translate((xRf - 0.22 + xRr + 0.14) / 2, roof + 0.012, 0), roof - 0.1, roof + 0.1, 0), P1));
    const bx = (xRf + xRr) / 2 + (back === 'trunk' ? 0.15 : 0.25);
    for (const z of [1, -1]) paint.push(boxG(0.09, roof - belt - 0.06, 0.03, bx, (roof + belt) / 2, z * ((Wc / 2) * 0.9), P1));
    seams = back === 'bed' ? [xW - 0.02, xRb + 0.02] : back === 'trunk' ? [xW - 0.02, bx, xRr + 0.12, xDeck + 0.02] : [xW - 0.02, bx, xRr + 0.2];
    if (back === 'box' || back === 'bed') for (const z of [1, -1]) paint.push(boxG(0.14, roof - belt - 0.06, 0.03, xRr + 0.06, (roof + belt) / 2, z * ((Wc / 2) * 0.88), P1));
    if (back === 'bed') {
      const bl = xRb - (-hl + 0.05); trim.push(boxG(bl, 0.04, Wd - 0.26, (xRb - hl + 0.05) / 2, belt + 0.004, 0, [0.08, 0.08, 0.08]));
      for (const z of [1, -1]) paint.push(boxG(bl, 0.12, 0.07, (xRb - hl + 0.05) / 2, belt + 0.06, z * (Wd / 2 - 0.07), P1));
      paint.push(boxG(0.07, 0.12, Wd - 0.1, -hl + 0.06, belt + 0.06, 0, P1));
    }
    if (s === 'muscle') { trim.push(boxG(0.7, 0.07, 0.5, hl - 0.85, nose + 0.06, 0, [0.04, 0.04, 0.045])); for (const z of [1, -1]) paint.push(boxG(2.6, 0.012, 0.22, 0, roof + 0.03, z * 0.17, [0.95, 0.95, 0.95])); }
    if (s === 'coupe') { trim.push(boxG(0.12, 0.05, Wd - 0.3, -hl + 0.12, trunkY + 0.16, 0, [0.04, 0.04, 0.045])); for (const z of [1, -1]) trim.push(boxG(0.05, 0.16, 0.05, -hl + 0.15, trunkY + 0.07, z * 0.6, [0.04, 0.04, 0.045])); }
  } else {
    glass.push(boxG(0.04, 0.36, Wd - 0.34, xW - 0.08, belt + 0.16, 0, DK, -0.55)); trim.push(boxG(1.5, 0.03, Wd - 0.3, xW - 0.85, belt - 0.02, 0, [0.25, 0.14, 0.08]));
    for (const z of [1, -1]) trim.push(boxG(0.5, 0.55, 0.55, xW - 1.15, belt + 0.05, z * 0.38, [0.35, 0.2, 0.12]));
  }
  for (const z of [1, -1]) {
    paint.push(boxG(0.16, 0.1, 0.16, xW - 0.08, belt + 0.06, z * (Wd / 2 + 0.03), P1));
    trim.push(boxG(0.14, 0.025, 0.02, xW - 0.55, belt - 0.12, z * (Wd / 2 - 0.005), CH), boxG(0.14, 0.025, 0.02, xW - 1.5, belt - 0.12, z * (Wd / 2 - 0.005), CH));
  }
  trim.push(boxG(0.16, 0.17, Wd - 0.1, hl - 0.05, 0.43, 0, RB), boxG(0.16, 0.17, Wd - 0.1, -hl + 0.05, 0.43, 0, RB));
  trim.push(boxG(0.04, 0.15, Wd * 0.44, hl - 0.015, nose - 0.25, 0, [0.02, 0.02, 0.025]), boxG(0.045, 0.02, Wd * 0.46, hl - 0.012, nose - 0.17, 0, CH));
  trim.push(boxG(0.02, 0.12, 0.34, hl + 0.035, 0.47, 0, PL), boxG(0.02, 0.12, 0.34, -hl - 0.035, 0.6, 0, PL));
  trim.push(boxG(Math.max(0.2, wf - wb - 2 * ar - 0.1), 0.08, Wd + 0.004, (wf + wb) / 2, gc + 0.05, 0, DK));
  trim.push(vc(new THREE.CylinderGeometry(0.035, 0.035, 0.12, 8).rotateZ(Math.PI / 2).translate(-hl - 0.02, 0.32, -Wd * 0.3), [0.3, 0.3, 0.32]));
  if (s === 'muscle' || s === 'coupe') trim.push(vc(new THREE.CylinderGeometry(0.045, 0.045, 0.12, 8).rotateZ(Math.PI / 2).translate(-hl - 0.02, 0.32, Wd * 0.3), [0.3, 0.3, 0.32]));
  if (s === 'police') {
    trim.push(boxG(2.2, 0.42, Wd + 0.012, xW - 1.05, 0.66, 0, [0.02, 0.02, 0.025])); trim.push(boxG(0.1, 0.32, Wd * 0.55, hl + 0.1, 0.55, 0, [0.03, 0.03, 0.03]));
    const bxp = (xW - 0.6 + xDeck + 0.55) / 2 - 0.25;
    trim.push(boxG(0.5, 0.06, 1.0, bxp, roof + 0.06, 0, [0.06, 0.06, 0.06]));
    bar = mergeGeometries([clean(boxG(0.32, 0.11, 0.38, bxp, roof + 0.14, -0.27, [0.1, 0.2, 1])), clean(boxG(0.32, 0.11, 0.38, bxp, roof + 0.14, 0.27, [1, 0.08, 0.08]))])!;
  }
  if (s === 'taxi') {
    // roof sign (lit at night like a light bar) and a checker band along both sides
    const bxp = (xW - 0.6 + xDeck + 0.55) / 2 - 0.15;
    trim.push(boxG(0.34, 0.05, 0.7, bxp, roof + 0.04, 0, [0.05, 0.05, 0.05]));
    bar = mergeGeometries([clean(boxG(0.3, 0.2, 0.62, bxp, roof + 0.16, 0, [1, 0.92, 0.6])), clean(boxG(0.32, 0.04, 0.64, bxp, roof + 0.27, 0, [0.15, 0.15, 0.15]))])!;
    for (const z of [1, -1]) for (let i = 0; i < 16; i++) for (const r of [0, 1]) {
      const x = xW - 0.05 - i * 0.16 - 0.08; if (x < xDeck - 0.2) continue;
      trim.push(boxG(0.16, 0.06, 0.01, x, belt - 0.27 + r * 0.06, z * (Wd / 2 + 0.002), (i + r) % 2 ? [0.9, 0.9, 0.88] : [0.03, 0.03, 0.03]));
    }
  }
  const tY = back === 'trunk' ? trunkY - 0.13 : belt - 0.14;
  for (const z of [1, -1]) {
    const hg = new THREE.SphereGeometry(0.13, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2).rotateZ(-Math.PI / 2).scale(0.5, 0.6, 1.25).translate(hl - 0.07, nose - 0.11, z * (Wd / 2 - 0.3));
    head.push(vc(hg, [1, 1, 1]));
    tail.push(boxG(0.04, 0.1, 0.32, -hl + 0.02, tY, z * (Wd / 2 - 0.25), [1, 1, 1]));
  }
  addInterior(inter, cabinMid, belt, Wd, xW);
  return finish(T, { paint, glass, trim, inter, head, tail, bar, wr, wf, wb, wz: Wd / 2 - 0.16, hl, belt, seams, seat: new THREE.Vector3(cabinMid + 0.1, belt - 0.1, 0.38) });
}

/** a cash-in-transit truck: a short cab with small armoured windows and a tall steel box behind it,
 *  gold stripes, gun ports, a roof hatch and double doors at the back */
function armoredModel(T: CarType): CarModel {
  const L = T.L, Wd = T.W, H = T.H, hl = L / 2; const wr = 0.48, ar = wr + 0.09, wf = hl - 1.15, wb = -hl + 1.4, gc = 0.5, top = 1.48;
  const DK = [0.045, 0.045, 0.05], CH = [0.75, 0.76, 0.78], RB = [0.06, 0.06, 0.065], P1 = [1, 1, 1], GOLD = [0.78, 0.58, 0.16], STEEL = [0.32, 0.33, 0.35];
  const paint: THREE.BufferGeometry[] = [], glass: THREE.BufferGeometry[] = [], trim: THREE.BufferGeometry[] = [], inter: THREE.BufferGeometry[] = [], head: THREE.BufferGeometry[] = [], tail: THREE.BufferGeometry[] = [];
  // lower body, full length, with both wheel arches
  const sh = new THREE.Shape(); sh.moveTo(-hl, gc);
  sh.lineTo(wb - ar, gc); sh.absarc(wb, wr, ar, Math.PI, 0, true); sh.lineTo(wb + ar, gc); sh.lineTo(wf - ar, gc); sh.absarc(wf, wr, ar, Math.PI, 0, true); sh.lineTo(wf + ar, gc);
  sh.lineTo(hl - 0.15, gc); sh.quadraticCurveTo(hl, gc, hl, gc + 0.2); sh.lineTo(hl, top - 0.18); sh.quadraticCurveTo(hl, top, hl - 0.2, top); sh.lineTo(-hl, top); sh.closePath();
  paint.push(vc(extrudeSide(sh, Wd, 0.05), P1));
  for (const x of [wf, wb]) trim.push(vc(new THREE.CylinderGeometry(ar - 0.01, ar - 0.01, Wd - 0.14, 18, 1, true, -Math.PI / 2, Math.PI).rotateX(Math.PI / 2).translate(x, wr, 0), [0.03, 0.03, 0.03]));
  // cab: armoured glass is small and thick
  const cx0 = hl - 2.05, cx1 = hl - 0.5; const cab = new THREE.Shape();
  cab.moveTo(cx0, top - 0.02); cab.lineTo(cx1, top - 0.02); cab.lineTo(cx1 - 0.32, 2.38); cab.quadraticCurveTo(cx1 - 0.38, 2.45, cx1 - 0.5, 2.45); cab.lineTo(cx0, 2.45); cab.closePath();
  paint.push(vc(extrudeSide(cab, Wd - 0.08, 0.05), P1));
  const ws = new THREE.BoxGeometry(0.05, 0.62, Wd - 0.5); ws.rotateZ(Math.atan2(0.32, 0.88)); ws.translate(cx1 - 0.15, 1.95, 0); glass.push(vc(ws, DK));
  for (const z of [1, -1]) {
    glass.push(boxG(0.62, 0.42, 0.02, cx1 - 0.85, 2.0, z * (Wd / 2 - 0.035), DK));
    trim.push(boxG(0.7, 0.05, 0.03, cx1 - 0.85, 2.24, z * (Wd / 2 - 0.03), STEEL), boxG(0.7, 0.05, 0.03, cx1 - 0.85, 1.76, z * (Wd / 2 - 0.03), STEEL));
    trim.push(boxG(0.03, 1.0, 0.02, cx1 - 1.25, 1.55, z * (Wd / 2 + 0.003), DK)); // cab door seam
    trim.push(boxG(0.16, 0.04, 0.03, cx1 - 1.12, 1.62, z * (Wd / 2 + 0.01), CH)); // handle
    trim.push(boxG(0.08, 0.32, 0.18, cx1 - 0.25, 2.0, z * (Wd / 2 + 0.16), DK), boxG(0.05, 0.05, 0.22, cx1 - 0.25, 2.0, z * (Wd / 2 + 0.05), DK)); // mirrors
  }
  // the vault box behind the cab, taller than it
  paint.push(boxG(hl - 2.1 + hl, H - top + 0.02, Wd, (cx0 - 0.05 - hl) / 2, (H + top) / 2 - 0.01, 0, P1));
  paint.push(boxG(hl - 2.2 + hl, 0.05, Wd - 0.16, (cx0 - 0.1 - hl) / 2, H + 0.02, 0, P1));
  for (const y of [1.15, H - 0.22]) trim.push(boxG(y > 2 ? hl - 2.15 + hl : L - 0.3, 0.13, Wd + 0.014, y > 2 ? (cx0 - 0.08 - hl) / 2 : -0.05, y, 0, GOLD));
  for (const z of [1, -1]) {
    for (const x of [-1.7, -0.5, 0.45]) { trim.push(vc(new THREE.CylinderGeometry(0.06, 0.06, 0.03, 12).rotateX(Math.PI / 2).translate(x, 1.95, z * (Wd / 2 + 0.008)), DK)); trim.push(vc(new THREE.TorusGeometry(0.075, 0.015, 6, 14).translate(x, 1.95, z * (Wd / 2 + 0.012)), STEEL)); }
    for (let i = 0; i < 7; i++) trim.push(boxG(0.012, H - top - 0.4, 0.012, -hl + 0.5 + i * 0.6, (H + top) / 2, z * (Wd / 2 + 0.004), [0.62, 0.63, 0.64])); // panel seams
    trim.push(boxG(0.1, 0.06, 0.04, -hl + 0.3, H - 0.4, z * (Wd / 2 + 0.01), [0.9, 0.5, 0.1])); // side marker
  }
  // roof: hatch, vents and a strobe
  trim.push(boxG(0.8, 0.06, 0.8, -0.6, H + 0.05, 0, STEEL), boxG(0.5, 0.12, 0.35, -2.0, H + 0.08, 0.5, STEEL), boxG(0.5, 0.12, 0.35, -2.0, H + 0.08, -0.5, STEEL));
  // rear double doors
  trim.push(boxG(0.03, H - 0.75, 0.025, -hl - 0.012, (H + 0.75) / 2, 0, DK));
  for (const z of [1, -1]) { trim.push(boxG(0.03, H - 0.75, 0.02, -hl - 0.012, (H + 0.75) / 2, z * (Wd / 2 - 0.08), DK)); trim.push(boxG(0.04, 0.05, 0.22, -hl - 0.03, 1.55, z * 0.2, CH)); for (const y of [1.1, 2.3]) trim.push(boxG(0.05, 0.14, 0.08, -hl - 0.02, y, z * (Wd / 2 - 0.12), STEEL)); }
  glass.push(boxG(0.02, 0.22, 0.32, -hl - 0.015, 2.2, 0.35, DK), boxG(0.02, 0.22, 0.32, -hl - 0.015, 2.2, -0.35, DK));
  // bumpers, grille, step, frame
  trim.push(boxG(0.22, 0.28, Wd + 0.04, hl + 0.06, 0.62, 0, RB), boxG(0.3, 0.2, Wd - 0.1, -hl - 0.1, 0.6, 0, RB), boxG(0.3, 0.05, Wd - 0.7, -hl - 0.17, 0.5, 0, STEEL));
  trim.push(boxG(0.04, 0.42, Wd * 0.62, hl + 0.005, 1.08, 0, [0.02, 0.02, 0.025]));
  for (let i = 0; i < 5; i++) trim.push(boxG(0.045, 0.025, Wd * 0.6, hl + 0.01, 0.92 + i * 0.08, 0, CH));
  trim.push(boxG(0.02, 0.12, 0.38, hl + 0.18, 0.63, 0, [1.3, 1.3, 1.25]), boxG(0.02, 0.12, 0.38, -hl - 0.25, 0.75, 0, [1.3, 1.3, 1.25]));
  trim.push(boxG(wf - wb - 2 * ar - 0.1, 0.1, Wd + 0.01, (wf + wb) / 2, gc + 0.06, 0, DK));
  for (const z of [1, -1]) {
    trim.push(boxG(0.03, 0.22, 0.42, hl + 0.01, 1.28, z * (Wd / 2 - 0.3), DK)); head.push(boxG(0.04, 0.16, 0.34, hl + 0.025, 1.28, z * (Wd / 2 - 0.3), [1, 1, 1]));
    tail.push(boxG(0.04, 0.3, 0.14, -hl - 0.01, 1.05, z * (Wd / 2 - 0.18), [1, 1, 1]), boxG(0.04, 0.08, 0.1, -hl - 0.01, H - 0.12, z * (Wd / 2 - 0.25), [1, 1, 1]));
  }
  addInterior(inter, cx0 + 0.7, top, Wd, cx1 - 0.1);
  return finish(T, { paint, glass, trim, inter, head, tail, wr, wf, wb, wz: Wd / 2 - 0.2, hl, belt: top, seams: [cx1 - 1.25], seat: new THREE.Vector3(cx0 + 0.75, 1.42, 0.45) });
}

/** a box ambulance: a van cab with a tall white patient box behind it, a red stripe and blue stars of life,
 *  side and rear windows, grab rails, red and white light bars that flash with the siren, and back doors */
function ambulanceModel(T: CarType): CarModel {
  const L = T.L, Wd = T.W, H = T.H, hl = L / 2; const wr = 0.42, ar = wr + 0.08, wf = hl - 1.0, wb = -hl + 1.45, gc = 0.46, top = 1.32;
  const DK = [0.045, 0.045, 0.05], CH = [0.75, 0.76, 0.78], RB = [0.06, 0.06, 0.065], P1 = [1, 1, 1], RED = [0.78, 0.06, 0.06], BLUE = [0.05, 0.25, 0.75], GREY = [0.55, 0.56, 0.58];
  const paint: THREE.BufferGeometry[] = [], glass: THREE.BufferGeometry[] = [], trim: THREE.BufferGeometry[] = [], inter: THREE.BufferGeometry[] = [], head: THREE.BufferGeometry[] = [], tail: THREE.BufferGeometry[] = [];
  // lower body with both wheel arches and a sloped van nose
  const sh = new THREE.Shape(); sh.moveTo(-hl, gc);
  sh.lineTo(wb - ar, gc); sh.absarc(wb, wr, ar, Math.PI, 0, true); sh.lineTo(wb + ar, gc); sh.lineTo(wf - ar, gc); sh.absarc(wf, wr, ar, Math.PI, 0, true); sh.lineTo(wf + ar, gc);
  sh.lineTo(hl - 0.15, gc); sh.quadraticCurveTo(hl, gc, hl, gc + 0.2); sh.lineTo(hl - 0.05, top - 0.12); sh.quadraticCurveTo(hl - 0.08, top, hl - 0.3, top + 0.02); sh.lineTo(-hl, top); sh.closePath();
  paint.push(vc(extrudeSide(sh, Wd - 0.1, 0.06), P1));
  for (const x of [wf, wb]) trim.push(vc(new THREE.CylinderGeometry(ar - 0.01, ar - 0.01, Wd - 0.2, 18, 1, true, -Math.PI / 2, Math.PI).rotateX(Math.PI / 2).translate(x, wr, 0), [0.03, 0.03, 0.03]));
  // van cab: big windscreen, door windows
  const cx0 = hl - 1.95, cx1 = hl - 0.55; const cab = new THREE.Shape();
  cab.moveTo(cx0, top - 0.02); cab.lineTo(cx1 + 0.25, top - 0.02); cab.lineTo(cx1 - 0.25, 2.3); cab.quadraticCurveTo(cx1 - 0.3, 2.38, cx1 - 0.45, 2.38); cab.lineTo(cx0, 2.38); cab.closePath();
  paint.push(vc(tumble(extrudeSide(cab, Wd - 0.16, 0.06), top, 2.38, 0.08), P1));
  const ws = new THREE.BoxGeometry(0.05, 0.86, Wd - 0.42); ws.rotateZ(Math.atan2(0.5, 0.98)); ws.translate(cx1 + 0.02, 1.82, 0); glass.push(vc(ws, DK));
  for (const z of [1, -1]) {
    const dw = new THREE.Shape(); dw.moveTo(cx0 + 0.15, top + 0.12); dw.lineTo(cx1 + 0.05, top + 0.12); dw.lineTo(cx1 - 0.32, 2.22); dw.lineTo(cx0 + 0.15, 2.22); dw.closePath();
    const g = new THREE.ExtrudeGeometry(dw, { depth: 0.012, bevelEnabled: false }); g.translate(0, 0, z * (Wd / 2 - 0.07) - 0.006); glass.push(vc(g, DK));
    trim.push(boxG(0.03, 1.0, 0.02, cx0 + 0.05, 1.5, z * (Wd / 2 - 0.07), DK), boxG(0.16, 0.04, 0.03, cx0 + 0.25, 1.45, z * (Wd / 2 - 0.06), CH));
    trim.push(boxG(0.08, 0.34, 0.2, cx1 - 0.1, 1.95, z * (Wd / 2 + 0.06), DK), boxG(0.05, 0.05, 0.22, cx1 - 0.1, 1.95, z * (Wd / 2 - 0.04), DK)); // mirrors
  }
  // the patient box, wider and taller than the cab
  const bl = cx0 - 0.05 + hl, bx = (cx0 - 0.05 - hl) / 2;
  paint.push(vc(tumble(new THREE.BoxGeometry(bl, H - top + 0.02, Wd).translate(bx, (H + top) / 2 - 0.01, 0), H - 0.1, H + 0.01, 0.03), P1));
  paint.push(boxG(0.18, H - 2.3, Wd - 0.1, cx0 + 0.04, (H + 2.38) / 2, 0, P1)); // cab-over shroud joins the cab roof to the box
  // red stripe the length of the body, a thin one above it, and the star of life on both sides, the roof and the back
  trim.push(boxG(L - 0.2, 0.24, Wd + 0.016, -0.08, 1.05, 0, RED), boxG(bl - 0.1, 0.06, Wd + 0.016, bx, H - 0.25, 0, RED));
  const star = (x: number, y: number, z: number, r: number, face: 'z' | 'x' | 'y') => {
    for (let i = 0; i < 3; i++) {
      const g = new THREE.BoxGeometry(r * 0.42, r * 2, 0.012); g.rotateZ((i * Math.PI) / 3);
      if (face === 'x') g.rotateY(Math.PI / 2); if (face === 'y') g.rotateX(Math.PI / 2);
      g.translate(x, y, z); trim.push(vc(g, BLUE));
    }
    const sn = new THREE.CylinderGeometry(0.012, 0.012, r * 1.4, 6); if (face === 'x') sn.rotateY(Math.PI / 2); if (face === 'y') sn.rotateX(Math.PI / 2);
    sn.translate(x + (face === 'x' ? -0.004 : 0), y, z + (face === 'z' ? Math.sign(z) * 0.006 : 0)); trim.push(vc(sn, P1));
  };
  for (const z of [1, -1]) {
    star(-0.95, 1.85, z * (Wd / 2 + 0.01), 0.34, 'z');
    glass.push(boxG(0.5, 0.42, 0.02, -hl + 0.9, 1.95, z * (Wd / 2 + 0.004), DK)); trim.push(boxG(0.56, 0.48, 0.012, -hl + 0.9, 1.95, z * (Wd / 2 + 0.001), GREY));
    // side door of the box with a window and handle, compartments
    trim.push(boxG(0.02, H - top - 0.25, 0.02, 0.0, (H + top) / 2, z * (Wd / 2 + 0.004), DK), boxG(0.02, H - top - 0.25, 0.02, -0.85 + 1.75, (H + top) / 2, z * (Wd / 2 + 0.004), DK));
    for (const x of [-hl + 0.4, -hl + 1.4]) trim.push(boxG(0.012, 0.8, 0.012, x, 0.85, z * (Wd / 2 + 0.004), GREY));
    trim.push(boxG(0.12, 0.08, 0.1, -hl + 0.2, H - 0.12, z * (Wd / 2 - 0.05), [1.4, 0.3, 0.2])); // corner flashers
    trim.push(boxG(0.1, 0.06, 0.04, -hl + 0.3, 0.85, z * (Wd / 2 + 0.01), [0.9, 0.5, 0.1]));
  }
  star(-hl - 0.012, 1.95, 0, 0.26, 'x'); star(bx, H + 0.03, 0, 0.42, 'y');
  // rear double doors with windows and grab rails
  trim.push(boxG(0.03, H - top - 0.1, 0.025, -hl - 0.012, (H + top) / 2 - 0.05, 0, DK));
  for (const z of [1, -1]) {
    glass.push(boxG(0.02, 0.45, 0.62, -hl - 0.016, 2.15, z * 0.48, DK));
    trim.push(vc(new THREE.CylinderGeometry(0.02, 0.02, 0.9, 8).translate(-hl - 0.06, 1.7, z * (Wd / 2 - 0.1)), CH));
    trim.push(boxG(0.04, 0.05, 0.18, -hl - 0.03, 1.55, z * 0.16, CH));
  }
  // light bars: on the cab roof front and above the back doors; red and white, flashing with the siren
  const lb: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 4; i++) lb.push(clean(boxG(0.22, 0.12, 0.42, cx0 + 0.02, H - 0.02, -Wd / 2 + 0.33 + i * ((Wd - 0.66) / 3), i % 3 ? [1, 1, 1] : [1, 0.05, 0.05])));
  for (const z of [1, -1]) lb.push(clean(boxG(0.06, 0.14, 0.3, -hl - 0.02, H - 0.15, z * 0.55, [1, 0.05, 0.05])), clean(boxG(0.06, 0.12, 0.2, hl + 0.012, 1.18, z * 0.45, [1, 0.05, 0.05])));
  const bar = mergeGeometries(lb)!;
  // roof gear: AC unit, vents
  trim.push(boxG(0.9, 0.22, 0.9, -1.2, H + 0.11, 0, GREY), boxG(0.4, 0.08, 0.4, -2.3, H + 0.04, 0.5, GREY));
  // bumpers, grille, step
  trim.push(boxG(0.22, 0.26, Wd + 0.02, hl + 0.06, 0.6, 0, RB), boxG(0.3, 0.2, Wd - 0.1, -hl - 0.1, 0.56, 0, RB), boxG(0.32, 0.05, Wd - 0.6, -hl - 0.18, 0.46, 0, GREY));
  trim.push(boxG(0.04, 0.32, Wd * 0.55, hl + 0.005, 0.92, 0, [0.02, 0.02, 0.025]));
  for (let i = 0; i < 4; i++) trim.push(boxG(0.045, 0.025, Wd * 0.53, hl + 0.01, 0.8 + i * 0.08, 0, CH));
  trim.push(boxG(0.02, 0.12, 0.38, hl + 0.18, 0.6, 0, [1.3, 1.3, 1.25]), boxG(0.02, 0.12, 0.38, -hl - 0.25, 0.72, 0, [1.3, 1.3, 1.25]));
  trim.push(boxG(wf - wb - 2 * ar - 0.1, 0.1, Wd - 0.08, (wf + wb) / 2, gc + 0.05, 0, DK));
  for (const z of [1, -1]) {
    trim.push(boxG(0.03, 0.2, 0.36, hl + 0.005, 1.12, z * (Wd / 2 - 0.3), DK)); head.push(boxG(0.04, 0.15, 0.3, hl + 0.02, 1.12, z * (Wd / 2 - 0.3), [1, 1, 1]));
    tail.push(boxG(0.04, 0.3, 0.14, -hl - 0.01, 1.0, z * (Wd / 2 - 0.16), [1, 1, 1]));
  }
  addInterior(inter, cx0 + 0.65, top, Wd - 0.1, cx1 - 0.05);
  // stretcher in the back, seen through the rear windows
  inter.push(boxG(1.9, 0.08, 0.6, -hl + 1.35, 1.25, 0.25, [0.85, 0.85, 0.82]), boxG(0.4, 0.12, 0.55, -hl + 0.6, 1.33, 0.25, [0.9, 0.9, 0.88]));
  return finish(T, { paint, glass, trim, inter, head, tail, bar, wr, wf, wb, wz: Wd / 2 - 0.2, hl, belt: top, seams: [cx0 + 0.05], seat: new THREE.Vector3(cx0 + 0.7, 1.3, 0.45) });
}

/** a fire engine: a flat-fronted crew cab, silver roll-up locker doors down both sides, a ladder and hose bed on
 *  the roof, the deck gun (water cannon) at the back, a white and gold stripe and red and white light bars */
function fireTruckModel(T: CarType): CarModel {
  const L = T.L, Wd = T.W, H = T.H, hl = L / 2; const wr = 0.5, ar = wr + 0.08, wf = hl - 1.45, wb = -hl + 2.0, gc = 0.55, top = 1.4;
  const DK = [0.045, 0.045, 0.05], CH = [0.8, 0.81, 0.83], RB = [0.06, 0.06, 0.065], P1 = [1, 1, 1], WH = [0.95, 0.95, 0.93], GOLD = [0.85, 0.65, 0.2], AL = [0.62, 0.64, 0.67], AL2 = [0.5, 0.52, 0.55];
  const paint: THREE.BufferGeometry[] = [], glass: THREE.BufferGeometry[] = [], trim: THREE.BufferGeometry[] = [], inter: THREE.BufferGeometry[] = [], head: THREE.BufferGeometry[] = [], tail: THREE.BufferGeometry[] = [];
  // chassis skirt with both wheel arches
  const sh = new THREE.Shape(); sh.moveTo(-hl, gc);
  sh.lineTo(wb - ar, gc); sh.absarc(wb, wr, ar, Math.PI, 0, true); sh.lineTo(wb + ar, gc); sh.lineTo(wf - ar, gc); sh.absarc(wf, wr, ar, Math.PI, 0, true); sh.lineTo(wf + ar, gc);
  sh.lineTo(hl, gc); sh.lineTo(hl, top); sh.lineTo(-hl, top); sh.closePath();
  paint.push(vc(extrudeSide(sh, Wd - 0.06, 0.05), P1));
  for (const x of [wf, wb]) trim.push(vc(new THREE.CylinderGeometry(ar - 0.01, ar - 0.01, Wd - 0.16, 18, 1, true, -Math.PI / 2, Math.PI).rotateX(Math.PI / 2).translate(x, wr, 0), [0.03, 0.03, 0.03]));
  // crew cab: flat front, tall, slightly rounded roof
  const c0 = hl - 2.5, cx = (hl + c0) / 2, ch = 2.85;
  paint.push(vc(tumble(new THREE.BoxGeometry(hl - c0, ch - top, Wd).translate(cx, (ch + top) / 2, 0), ch - 0.12, ch, 0.05), P1));
  glass.push(boxG(0.04, 0.82, Wd - 0.3, hl + 0.005, 2.2, 0, DK)); // windscreen
  trim.push(boxG(0.05, 0.05, Wd - 0.26, hl + 0.01, 1.77, 0, DK), boxG(0.05, 0.05, Wd - 0.26, hl + 0.01, 2.62, 0, DK), boxG(0.05, 0.86, 0.04, hl + 0.01, 2.2, 0, DK));
  for (const z of [1, -1]) {
    glass.push(boxG(0.75, 0.66, 0.02, hl - 0.55, 2.2, z * (Wd / 2 + 0.003), DK), boxG(0.7, 0.66, 0.02, hl - 1.65, 2.2, z * (Wd / 2 + 0.003), DK));
    trim.push(boxG(0.02, 1.3, 0.02, hl - 1.08, 1.95, z * (Wd / 2 + 0.006), DK), boxG(0.02, 1.3, 0.02, hl - 2.1, 1.95, z * (Wd / 2 + 0.006), DK));
    trim.push(boxG(0.16, 0.035, 0.03, hl - 0.95, 1.7, z * (Wd / 2 + 0.02), CH), boxG(0.16, 0.035, 0.03, hl - 2.0, 1.7, z * (Wd / 2 + 0.02), CH));
    trim.push(boxG(0.06, 0.5, 0.06, hl - 0.15, 2.15, z * (Wd / 2 + 0.22), DK), boxG(0.04, 0.04, 0.25, hl - 0.15, 2.4, z * (Wd / 2 + 0.1), CH)); // mirrors on arms
    trim.push(boxG(0.5, 0.05, 0.18, hl - 0.6, 0.62, z * (Wd / 2 + 0.06), AL), boxG(0.5, 0.05, 0.18, hl - 1.7, 0.62, z * (Wd / 2 + 0.06), AL)); // cab steps
  }
  // body behind the cab: lockers with ribbed silver roll-up doors
  const b1 = c0 - 0.04, bl = b1 + hl, bx = (b1 - hl) / 2, bh = 2.5;
  paint.push(vc(new THREE.BoxGeometry(bl, bh - top + 0.02, Wd).translate(bx, (bh + top) / 2 - 0.01, 0), P1));
  for (const z of [1, -1]) {
    const lockers = [[-hl + 0.25, wb - ar - 0.08], [wb + ar + 0.08, b1 - 0.12]];
    for (const [a, b] of lockers) {
      const w = b - a; if (w < 0.3) continue; const mx = (a + b) / 2;
      trim.push(boxG(w, bh - 0.6, 0.016, mx, (bh + 0.55) / 2 + 0.02, z * (Wd / 2 + 0.008), AL));
      for (let y = 0.7; y < bh - 0.1; y += 0.07) trim.push(boxG(w - 0.02, 0.012, 0.022, mx, y, z * (Wd / 2 + 0.012), AL2));
      trim.push(boxG(0.22, 0.03, 0.03, mx, 0.68, z * (Wd / 2 + 0.024), CH)); // lift bar
    }
    // stripes: white with a gold pinstripe, the length of the truck
    trim.push(boxG(L - 0.1, 0.14, Wd + 0.02, 0, 1.18, 0, WH), boxG(L - 0.1, 0.03, Wd + 0.024, 0, 1.1, 0, GOLD));
    trim.push(boxG(0.1, 0.08, 0.06, -hl + 0.15, bh - 0.08, z * (Wd / 2 - 0.03), [1.4, 0.2, 0.15]), boxG(0.1, 0.08, 0.06, hl - 0.05, 1.3, z * (Wd / 2 - 0.1), [1.4, 0.2, 0.15]));
    trim.push(vc(new THREE.CylinderGeometry(0.02, 0.02, 1.0, 8).translate(-hl - 0.03, 1.7, z * (Wd / 2 - 0.15)), CH)); // grab rails
  }
  // roof: hose bed, the ladder on its rack, and the deck gun near the back
  trim.push(boxG(bl - 0.4, 0.22, Wd - 0.3, bx + 0.1, bh + 0.11, 0, [0.18, 0.18, 0.2]));
  for (let i = 0; i < 6; i++) trim.push(boxG(bl - 1.4, 0.08, 0.14, bx + 0.5, bh + 0.26, -0.45 + i * 0.18, i % 2 ? [0.75, 0.7, 0.55] : [0.8, 0.2, 0.15])); // folded hose
  const lx0 = -hl + 0.1, lx1 = hl - 0.25, lm = (lx0 + lx1) / 2, ll = lx1 - lx0, ly = ch + 0.22;
  for (const z of [0.42, -0.42]) trim.push(boxG(ll, 0.07, 0.05, lm, ly, z, AL));
  for (let x = lx0 + 0.15; x < lx1; x += 0.3) trim.push(vc(new THREE.CylinderGeometry(0.018, 0.018, 0.84, 6).rotateX(Math.PI / 2).translate(x, ly, 0), AL2));
  for (const x of [lx0 + 0.6, hl - 0.6, b1 - 0.3]) for (const z of [0.42, -0.42]) trim.push(boxG(0.05, ly - (x > b1 ? ch : bh + 0.2), 0.05, x, (ly + (x > b1 ? ch : bh + 0.2)) / 2, z, DK));
  // deck gun: base, swivel, elbow and nozzle
  const gx = -hl + 1.25;
  trim.push(vc(new THREE.CylinderGeometry(0.16, 0.2, 0.25, 14).translate(gx, bh + 0.35, 0), CH), vc(new THREE.CylinderGeometry(0.07, 0.07, 0.4, 10).translate(gx, bh + 0.65, 0), CH));
  trim.push(vc(new THREE.CylinderGeometry(0.05, 0.065, 0.7, 10).rotateZ(-Math.PI / 2 - 0.35).translate(gx + 0.3, bh + 0.95, 0), CH), vc(new THREE.CylinderGeometry(0.08, 0.05, 0.14, 10).rotateZ(-Math.PI / 2 - 0.35).translate(gx + 0.66, bh + 1.08, 0), [0.15, 0.15, 0.17]));
  // front: chrome bumper, big grille, headlights, a siren speaker and the company number plate
  trim.push(boxG(0.3, 0.32, Wd + 0.08, hl + 0.12, 0.72, 0, CH), boxG(0.04, 0.6, Wd * 0.62, hl + 0.01, 1.2, 0, [0.03, 0.03, 0.035]));
  for (let i = 0; i < 6; i++) trim.push(boxG(0.045, 0.03, Wd * 0.6, hl + 0.025, 0.95 + i * 0.1, 0, CH));
  trim.push(vc(new THREE.CylinderGeometry(0.11, 0.11, 0.1, 14).rotateZ(Math.PI / 2).translate(hl + 0.3, 0.72, 0.5), [0.2, 0.2, 0.22]));
  trim.push(boxG(0.03, 0.18, 0.5, hl + 0.01, 2.72, 0, WH));
  for (const z of [1, -1]) {
    trim.push(boxG(0.04, 0.26, 0.34, hl + 0.005, 1.15, z * (Wd / 2 - 0.28), DK)); head.push(boxG(0.04, 0.2, 0.28, hl + 0.025, 1.15, z * (Wd / 2 - 0.28), [1, 1, 1]));
    tail.push(boxG(0.04, 0.3, 0.16, -hl - 0.02, 0.95, z * (Wd / 2 - 0.16), [1, 1, 1]));
  }
  trim.push(boxG(0.3, 0.22, Wd - 0.1, -hl - 0.08, 0.62, 0, RB), boxG(0.4, 0.05, Wd - 0.5, -hl - 0.2, 0.5, 0, AL));
  trim.push(boxG(wf - wb - 2 * ar - 0.1, 0.12, Wd - 0.08, (wf + wb) / 2, gc + 0.06, 0, DK));
  // light bars: across the cab roof, plus flashers on the back and the front corners
  const lb: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 6; i++) lb.push(clean(boxG(0.26, 0.13, 0.33, hl - 0.4, ch + 0.07, -Wd / 2 + 0.3 + i * ((Wd - 0.6) / 5), i % 2 ? [1, 1, 1] : [1, 0.05, 0.05])));
  for (const z of [1, -1]) lb.push(clean(boxG(0.06, 0.16, 0.26, -hl - 0.02, bh - 0.12, z * 0.7, [1, 0.05, 0.05])), clean(boxG(0.06, 0.12, 0.2, hl + 0.02, 1.45, z * (Wd / 2 - 0.12), [1, 0.05, 0.05])));
  const bar = mergeGeometries(lb)!;
  addInterior(inter, hl - 1.25, top, Wd - 0.1, hl - 0.1);
  return finish(T, { paint, glass, trim, inter, head, tail, bar, wr, wf, wb, wz: Wd / 2 - 0.25, hl, belt: top, seams: [c0], seat: new THREE.Vector3(hl - 1.0, 1.55, 0.5) });
}

function addInterior(inter: THREE.BufferGeometry[], mid: number, belt: number, Wd: number, xW: number) {
  const SEAT = [0.07, 0.065, 0.06], DASH = [0.05, 0.05, 0.055], FLOOR = [0.09, 0.085, 0.08];
  inter.push(boxG(2.2, 0.04, Wd - 0.3, mid - 0.2, 0.36, 0, FLOOR));
  for (const z of [0.38, -0.38]) {
    inter.push(boxG(0.5, 0.14, 0.5, mid + 0.15, belt - 0.42, z, SEAT), boxG(0.12, 0.62, 0.48, mid - 0.12, belt - 0.12, z, SEAT, 0.15), boxG(0.1, 0.16, 0.26, mid - 0.17, belt + 0.28, z, SEAT, 0.1));
  }
  inter.push(boxG(0.5, 0.14, Wd - 0.4, mid - 0.75, belt - 0.42, 0, SEAT), boxG(0.12, 0.6, Wd - 0.4, mid - 1.0, belt - 0.12, 0, SEAT, 0.12));
  inter.push(boxG(0.45, 0.28, Wd - 0.3, xW - 0.3, belt - 0.12, 0, DASH));
  const sw = new THREE.TorusGeometry(0.19, 0.025, 8, 24).rotateY(Math.PI / 2).rotateZ(0.45).translate(xW - 0.62, belt - 0.02, 0.38);
  inter.push(vc(sw, [0.03, 0.03, 0.03]));
  inter.push(boxG(0.06, 0.12, 0.3, xW - 0.5, belt + 0.02, 0.38, [0.2, 0.5, 0.9]));
}

function finish(T: CarType, o: any): CarModel {
  return {
    paint: merge(o.paint), glass: merge(o.glass), trim: merge(o.trim), interior: merge(o.inter),
    head: merge(o.head), tail: merge(o.tail), bar: o.bar, wr: o.wr, wf: o.wf, wb: o.wb, wz: o.wz, hl: o.hl, belt: o.belt, seams: o.seams, seat: o.seat, type: T,
  };
}

export function wheelGeo(wr = 0.35, chrome = false) {
  const k = wr / 0.35;
  const prof = [[0.2, -0.12], [0.3, -0.12], [0.335, -0.095], [0.345, 0], [0.335, 0.095], [0.3, 0.12], [0.2, 0.12]].map((p) => new THREE.Vector2(p[0] * k, p[1]));
  const tire = vc(new THREE.LatheGeometry(prof, 24).rotateX(Math.PI / 2), [0.04, 0.04, 0.045]);
  const rimC = chrome ? [0.95, 0.95, 0.97] : [0.6, 0.62, 0.66];
  const parts = [tire, vc(new THREE.CylinderGeometry(0.215 * k, 0.215 * k, 0.05, 22).rotateX(Math.PI / 2).translate(0, 0, 0.085), [0.28, 0.29, 0.31])];
  for (let i = 0; i < 5; i++) parts.push(vc(new THREE.BoxGeometry(0.035, 0.2 * k, 0.03).translate(0, 0.1 * k, 0).rotateZ((i * Math.PI * 2) / 5).translate(0, 0, 0.115), rimC));
  parts.push(vc(new THREE.CylinderGeometry(0.205 * k, 0.205 * k, 0.02, 22, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.11), rimC));
  parts.push(vc(new THREE.CylinderGeometry(0.05, 0.05, 0.03, 10).rotateX(Math.PI / 2).translate(0, 0, 0.125), [0.8, 0.8, 0.82]));
  parts.push(vc(new THREE.CylinderGeometry(0.16 * k, 0.16 * k, 0.02, 16).rotateX(Math.PI / 2).translate(0, 0, 0.02), [0.35, 0.32, 0.3]));
  return merge(parts);
}

// ------------------------------------------------------------------ materials
export function paintMaterial(seams: number[], belt: number, hl: number) {
  const m = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.15, clearcoat: 0.8, clearcoatRoughness: 0.06, envMapIntensity: 1 });
  const sv = new THREE.Vector4(...[0, 1, 2, 3].map((i) => (seams[i] !== undefined ? seams[i] : -99)));
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uSeam = { value: sv }; sh.uniforms.uBelt = { value: belt }; sh.uniforms.uHood = { value: hl - 0.4 }; sh.uniforms.uWet = U.wet;
    sh.vertexShader = 'varying vec3 vMP;varying vec3 vMN;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvMP=position;vMN=normal;');
    sh.fragmentShader = 'uniform vec4 uSeam;uniform float uBelt;uniform float uHood;uniform float uWet;varying vec3 vMP;varying vec3 vMN;\n' + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
    {float side=step(.55,abs(vMN.z));float g=0.;for(int i=0;i<4;i++){float s=uSeam[i];g=max(g,(1.-smoothstep(.004,.011,abs(vMP.x-s)))*step(.33,vMP.y)*step(vMP.y,uBelt-.02));}
     g*=side;float top=step(.6,vMN.y);g=max(g,top*(1.-smoothstep(.004,.011,abs(vMP.x-uHood)))*step(.3,abs(vMP.z)));
     g=max(g,top*(1.-smoothstep(.004,.012,abs(abs(vMP.z)-.55)))*step(uHood,vMP.x)*.6);
     float crease=side*(1.-smoothstep(.0,.02,abs(vMP.y-(uBelt-.2))));
     diffuseColor.rgb*=1.-g*.75;diffuseColor.rgb*=1.+crease*.18;
     float sill=side*smoothstep(.42,.36,vMP.y);diffuseColor.rgb*=1.-sill*.25;}`);
  };
  m.customProgramCacheKey = () => 'carpaint';
  return m;
}
export const glassMat = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.04, metalness: 0.35, transmission: 0, transparent: true, opacity: 0.8, envMapIntensity: 2.2, depthWrite: false, specularIntensity: 1, color: 0xb8c4d0 });
export const trimMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.35, envMapIntensity: 0.8 });
export const interiorMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.05 });
export const headMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff2d8, emissiveIntensity: 0, roughness: 0.1, metalness: 0.4 });
export const tailMat = new THREE.MeshStandardMaterial({ color: 0x5a0606, emissive: 0xff1a10, emissiveIntensity: 0.4, roughness: 0.3 });
