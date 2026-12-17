// Procedural street furniture and trees, built once and drawn instanced.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../core/math';

function col(g: THREE.BufferGeometry, c: number | number[], jitter = 0, seed = 1) {
  const r = mulberry32(seed); const n = g.attributes.position.count, a = new Float32Array(n * 3);
  const cc = Array.isArray(c) ? c : new THREE.Color(c).toArray();
  for (let i = 0; i < n; i++) { const j = 1 + (r() - 0.5) * jitter; a[i * 3] = cc[0] * j; a[i * 3 + 1] = cc[1] * j; a[i * 3 + 2] = cc[2] * j; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g;
}
const clean = (g: THREE.BufferGeometry) => { const n = g.index ? g.toNonIndexed() : g; for (const k of ['uv', 'uv1']) if (n.attributes[k]) n.deleteAttribute(k); n.computeVertexNormals(); return n; };
export const merge = (gs: THREE.BufferGeometry[]) => mergeGeometries(gs.map(clean))!;
const box = (sx: number, sy: number, sz: number, x: number, y: number, z: number, c: number) => col(new THREE.BoxGeometry(sx, sy, sz).translate(x, y, z), c);
const cyl = (r0: number, r1: number, h: number, x: number, y: number, z: number, c: number, seg = 8) => col(new THREE.CylinderGeometry(r0, r1, h, seg).translate(x, y + h / 2, z), c);

/** blobby crown: several displaced icospheres */
function crown(seed: number, r: number, y: number, n: number, c: number) {
  const rnd = mulberry32(seed); const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < n; i++) {
    const s = r * (0.55 + rnd() * 0.45); const g = new THREE.IcosahedronGeometry(s, 1);
    const p = g.attributes.position;
    for (let k = 0; k < p.count; k++) { const f = 0.85 + rnd() * 0.3; p.setXYZ(k, p.getX(k) * f, p.getY(k) * f * 0.85, p.getZ(k) * f); }
    const a = rnd() * 6.28, d = i === 0 ? 0 : r * 0.55;
    g.translate(Math.cos(a) * d, y + (i === 0 ? 0 : (rnd() - 0.3) * r * 0.6), Math.sin(a) * d);
    parts.push(col(g, c, 0.35, seed + i));
  }
  return merge(parts);
}

export interface TreeModel { trunk: THREE.BufferGeometry; leaves: THREE.BufferGeometry; cards?: boolean; }

/** a tapered limb from a to b (used for the branches that hold up the canopy) */
function limb(a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number, c: number) {
  const d = b.clone().sub(a); const L = d.length();
  const g = new THREE.CylinderGeometry(r1, r0, L, 6).translate(0, L / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())).translate(a.x, a.y, a.z);
  return col(g, c, 0.1, 7);
}

/**
 * Leaf-card canopy: many small alpha-tested quads scattered through an ellipsoid. The normals point out from the
 * canopy centre, so the crown shades like one soft rounded mass while its edge breaks up into leaves.
 * Vertex colours carry tint variation and a fake inner shadow.
 */
export function leafCards(seed: number, R: number, cy: number, count: number, c: number, squash = 0.82, cardSize = 1) {
  const rnd = mulberry32(seed); const base = new THREE.Color(c);
  const P: number[] = [], N: number[] = [], UV: number[] = [], C: number[] = [], I: number[] = [];
  const ctr = new THREE.Vector3(0, cy, 0), u = new THREE.Vector3(), v = new THREE.Vector3(), d = new THREE.Vector3(), n = new THREE.Vector3();
  // a few sub-clumps make the outline lumpy rather than a perfect ball
  const clumps = Array.from({ length: 5 }, (_, i) => { const a = rnd() * 6.28, e = (rnd() - 0.3) * 1.2; return new THREE.Vector3(Math.cos(a) * Math.cos(e), Math.sin(e) * squash, Math.sin(a) * Math.cos(e)).multiplyScalar(R * (i ? 0.5 : 0)); });
  for (let i = 0; i < count; i++) {
    const cl = clumps[i % clumps.length];
    d.set(rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1); if (d.lengthSq() < 1e-4) d.set(0, 1, 0); d.normalize();
    const rr = R * 0.62 * Math.pow(0.35 + 0.65 * rnd(), 0.5);
    const p = ctr.clone().add(cl).add(new THREE.Vector3(d.x * rr, d.y * rr * squash, d.z * rr));
    n.copy(p).sub(ctr); n.y /= squash; n.normalize(); n.y = n.y * 0.8 + 0.25; n.normalize();
    // random card orientation
    u.set(rnd() * 2 - 1, (rnd() * 2 - 1) * 0.5, rnd() * 2 - 1).normalize(); v.crossVectors(u, d).normalize(); if (v.lengthSq() < 0.1) v.set(0, 1, 0);
    const s = (1.1 + rnd() * 0.9) * cardSize; const k = P.length / 3;
    for (const [a, b, tu, tv] of [[-1, -1, 0, 0], [1, -1, 1, 0], [1, 1, 1, 1], [-1, 1, 0, 1]]) {
      P.push(p.x + (u.x * a + v.x * b) * s * 0.5, p.y + (u.y * a + v.y * b) * s * 0.5, p.z + (u.z * a + v.z * b) * s * 0.5);
      N.push(n.x, n.y, n.z); UV.push(tu, tv);
    }
    const out = Math.min(1, p.clone().sub(ctr).length() / (R * 0.75)); const up = THREE.MathUtils.clamp((p.y - cy) / R + 0.5, 0, 1);
    const sh = 0.42 + 0.38 * out + 0.25 * up, tint = 0.85 + rnd() * 0.3, hue = (rnd() - 0.5) * 0.08;
    for (let q = 0; q < 4; q++) C.push(base.r * sh * tint * (1 - hue), base.g * sh * tint, base.b * sh * tint * (1 + hue * 2));
    I.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setIndex(I);
  return g;
}

/** leaf-cluster texture for the cards: drawn once on a canvas, alpha-tested in the shader */
export function leafTexture() {
  const S = 256, cv = document.createElement('canvas'); cv.width = cv.height = S; const x = cv.getContext('2d')!; const r = mulberry32(77);
  x.clearRect(0, 0, S, S);
  for (let i = 0; i < 140; i++) {
    const a = r() * 6.28, d = Math.pow(r(), 0.6) * S * 0.42, px = S / 2 + Math.cos(a) * d, py = S / 2 + Math.sin(a) * d;
    const l = 10 + r() * 14, w = l * (0.38 + r() * 0.15), v = 0.62 + r() * 0.45;
    x.save(); x.translate(px, py); x.rotate(r() * 6.28);
    x.fillStyle = `rgb(${Math.min(255, 200 * v) | 0},${Math.min(255, 235 * v) | 0},${Math.min(255, 170 * v) | 0})`;
    x.beginPath(); x.ellipse(0, 0, l / 2, w / 2, 0, 0, 6.28); x.fill();
    x.strokeStyle = 'rgba(60,70,40,.35)'; x.lineWidth = 1; x.beginPath(); x.moveTo(-l / 2, 0); x.lineTo(l / 2, 0); x.stroke(); x.restore();
  }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.generateMipmaps = true;
  // a cluster of real photographed leaves (public/textures/leaves.png) replaces the drawn ones once it has loaded
  const img = new Image();
  img.onload = () => { x.clearRect(0, 0, S, S); x.drawImage(img, 0, 0, S, S); t.needsUpdate = true; };
  img.src = 'textures/leaves.png';
  return t;
}

/** kind 0: street deciduous (3 variants), kind 1: conifer */
export function treeModels(): TreeModel[] {
  const out: TreeModel[] = [];
  const greens = [0x4a7a2c, 0x5b8a33, 0x3d6a27];
  const bark = 0x4a3d30;
  for (let v = 0; v < 3; v++) {
    const rnd = mulberry32(31 + v * 5); const top = new THREE.Vector3(0, 4.0, 0);
    const parts = [cyl(0.2, 0.3, 4.4, 0, 0, 0, bark)];
    // limbs end inside the canopy, so none poke out of it
    for (let i = 0; i < 4; i++) { const a = rnd() * 6.28 + i * 1.57; parts.push(limb(top, new THREE.Vector3(Math.cos(a) * 1.7, 6.2 + rnd() * 0.9, Math.sin(a) * 1.7), 0.14, 0.05, bark)); }
    out.push({ trunk: merge(parts), leaves: leafCards(11 + v * 7, 3.3 + v * 0.25, 6.4 + v * 0.2, 170, greens[v]), cards: true });
  }
  const ct = merge([cyl(0.18, 0.26, 2.5, 0, 0, 0, 0x3e3022)]);
  const cones: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 5; i++) { const g = new THREE.ConeGeometry(2.7 - i * 0.5, 2.8, 14, 2).translate(0, 2.4 + i * 1.55, 0); const p = g.attributes.position; const r = mulberry32(40 + i); for (let k = 0; k < p.count; k++) { const f = 0.88 + r() * 0.24; p.setX(k, p.getX(k) * f); p.setZ(k, p.getZ(k) * f); } cones.push(col(g, 0x24442a, 0.3, 40 + i)); }
  out.push({ trunk: ct, leaves: merge(cones) });
  return out;
}
/** cheap far tree: a small leaf-card crown on the same material as the near trees */
export function farTree() { return leafCards(3, 3.1, 6.4, 26, 0x4a7a2c); }

/** a ploughed snow bank along a kerb: a lumpy mound about 2.4 m long, long along z, greyer at the foot.
 *  The material grows it from nothing with the snow (U.snow), so it needs no rebuild when the weather turns. */
export function snowPile(U: { snow: { value: number } }) {
  const g = new THREE.IcosahedronGeometry(1, 3); const p = g.attributes.position as THREE.BufferAttribute; const col: number[] = [];
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const n = 1 + 0.18 * Math.sin(x * 5.1 + z * 3.7) + 0.12 * Math.sin(z * 9.3 - x * 2.2) + 0.08 * Math.sin(y * 11.0 + x * 7.0);
    x *= 0.6 * n; z *= 1.45 * n; y = Math.max(-0.05, y) * 0.55 * n;
    p.setXYZ(i, x, y, z); const k = Math.min(1, Math.max(0, y / 0.25)); col.push(0.72 + 0.26 * k, 0.73 + 0.26 * k, 0.75 + 0.25 * k);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.computeVertexNormals();
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uSnow = U.snow;
    sh.vertexShader = 'uniform float uSnow;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed*=smoothstep(.12,.85,uSnow);');
  };
  m.customProgramCacheKey = () => 'gtb-snowpile';
  return { geo: g, mat: m };
}

export function lampModel() {
  // Boston acorn-style lamp post
  const pole = merge([cyl(0.09, 0.13, 3.6, 0, 0, 0, 0x1d2521, 10), cyl(0.18, 0.18, 0.35, 0, 0, 0, 0x1d2521, 10), cyl(0.15, 0.08, 0.15, 0, 3.6, 0, 0x1d2521, 10)]);
  const head = col(new THREE.SphereGeometry(0.26, 12, 10).scale(1, 1.45, 1).translate(0, 4.05, 0), 0xffffff);
  const cap = cyl(0.05, 0.2, 0.2, 0, 4.38, 0, 0x1d2521, 10);
  return { pole: merge([pole, cap]), head };
}

export function signalModel() {
  const pole = merge([cyl(0.1, 0.12, 5.4, 0, 0, 0, 0x2b2f2c, 8), box(0.12, 0.12, 4.2, 0, 5.3, -2.1, 0x2b2f2c)]);
  const housing = merge([box(0.36, 1.05, 0.36, 0, 4.7, -3.6, 0x232a1f), box(0.36, 1.05, 0.36, 0, 4.7, -1.6, 0x232a1f)]);
  const lens = (y: number, c: number) => merge([box(0.05, 0.22, 0.22, 0.2, y, -3.6, c), box(0.05, 0.22, 0.22, 0.2, y, -1.6, c)]);
  return { pole: merge([pole, housing]), red: lens(5.03, 0xff2a1a), amber: lens(4.7, 0xffaa10), green: lens(4.37, 0x20ff70) };
}

/** one merged geometry per prop kind (index = manifest kinds.props) */
export function propModels(kinds: string[]) {
  const M: Record<string, () => THREE.BufferGeometry> = {
    barrier: () => merge([box(1.8, 0.8, 0.5, 0, 0.4, 0, 0xc8c3b8)]),
    bench: () => merge([box(1.8, 0.08, 0.5, 0, 0.45, 0, 0x6b4a2e), box(1.8, 0.45, 0.06, 0, 0.75, -0.24, 0x6b4a2e), box(0.06, 0.45, 0.45, -0.8, 0.22, 0, 0x222222), box(0.06, 0.45, 0.45, 0.8, 0.22, 0, 0x222222)]),
    bikerack: () => merge([0, 1, 2].map((i) => col(new THREE.TorusGeometry(0.4, 0.03, 6, 12, Math.PI).translate(i * 0.7 - 0.7, 0.1, 0), 0x9aa0a6))),
    bikeshare: () => merge([box(5, 0.1, 0.6, 0, 0.05, 0, 0x777777), box(0.4, 1.6, 0.3, -2.6, 0.8, 0, 0x2a6db5), ...[0, 1, 2, 3, 4].map((i) => box(0.15, 1, 1.7, -1.8 + i * 0.9, 0.5, 0, 0x2a6db5))]),
    bins: () => merge([box(0.7, 1.05, 0.7, 0, 0.52, 0, 0x2b5a2e), box(0.7, 1.05, 0.7, 0.8, 0.52, 0, 0x3a4a6a)]),
    bus: () => merge([box(3.5, 0.08, 1.5, 0, 2.4, 0, 0x404650), box(3.5, 2.3, 0.05, 0, 1.2, -0.7, 0x8fb0c0), box(0.08, 2.4, 1.4, -1.7, 1.2, 0, 0x404650), box(3, 0.08, 0.4, 0, 0.45, -0.5, 0x404650)]),
    car: () => merge([box(4.2, 1.1, 1.8, 0, 0.75, 0, 0x777b80)]),
    fountain: () => merge([cyl(2.2, 2.4, 0.6, 0, 0, 0, 0xb5aea0, 20), cyl(0.3, 0.4, 1.6, 0, 0.6, 0, 0xb5aea0), cyl(0.8, 0.5, 0.2, 0, 2.1, 0, 0xb5aea0, 14)]),
    hoop: () => merge([cyl(0.08, 0.08, 3.05, 0, 0, 0, 0x666666), box(1.8, 1.05, 0.05, 0, 3.4, 0.2, 0xffffff), col(new THREE.TorusGeometry(0.23, 0.02, 6, 16).rotateX(Math.PI / 2).translate(0, 3.05, 0.5), 0xff5520)]),
    hydrant: () => merge([cyl(0.15, 0.17, 0.6, 0, 0, 0, 0xc21a1a), col(new THREE.SphereGeometry(0.15, 8, 6).translate(0, 0.62, 0), 0xc21a1a), box(0.45, 0.09, 0.09, 0, 0.42, 0, 0xc21a1a)]),
    mailbox: () => merge([box(0.5, 0.75, 0.5, 0, 0.75, 0, 0x1f3f8a), col(new THREE.CylinderGeometry(0.25, 0.25, 0.5, 12, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateY(Math.PI / 2).translate(0, 1.12, 0), 0x1f3f8a), box(0.1, 0.4, 0.1, -0.2, 0.2, 0, 0x1f3f8a), box(0.1, 0.4, 0.1, 0.2, 0.2, 0, 0x1f3f8a)]),
    picnic: () => merge([box(1.8, 0.07, 0.8, 0, 0.75, 0, 0x7a5636), box(1.8, 0.06, 0.3, 0, 0.45, 0.6, 0x7a5636), box(1.8, 0.06, 0.3, 0, 0.45, -0.6, 0x7a5636), box(0.08, 0.75, 1.4, -0.7, 0.37, 0, 0x6a4626), box(0.08, 0.75, 1.4, 0.7, 0.37, 0, 0x6a4626)]),
    statue: () => merge([box(1.4, 1.6, 1.4, 0, 0.8, 0, 0x9a948a), cyl(0.25, 0.3, 1.8, 0, 1.6, 0, 0x4f6b5d), col(new THREE.SphereGeometry(0.25, 8, 6).translate(0, 3.6, 0), 0x4f6b5d)]),
    steps: () => merge([box(2, 0.18, 0.35, 0, 0.09, 0.35, 0x9e968a), box(2, 0.36, 0.35, 0, 0.18, 0, 0x9e968a), box(2, 0.54, 0.35, 0, 0.27, -0.35, 0x9e968a)]),
    stop: () => merge([cyl(0.04, 0.04, 2.6, 0, 0, 0, 0x9a9a9a), box(0.05, 0.6, 0.45, 0, 2.6, 0, 0x2864c8)]),
    trash: () => merge([cyl(0.3, 0.27, 0.95, 0, 0, 0, 0x2a3530, 10), cyl(0.33, 0.33, 0.08, 0, 0.95, 0, 0x2a3530, 10)]),
    upole: () => merge([cyl(0.13, 0.17, 10, 0, 0, 0, 0x6e5a44, 7), box(0.12, 0.12, 2.2, 0, 9.2, 0, 0x5a4734), box(0.3, 0.6, 0.3, 0, 8.2, 0.25, 0x6f747a)]),
  };
  return kinds.map((k) => (M[k] ? M[k]() : merge([box(0.5, 0.5, 0.5, 0, 0.25, 0, 0x888888)])));
}

/** collision half-extents for props a car should hit (others are passable/decorative) */
export const PROP_SOLID: Record<string, [number, number, number] | undefined> = {
  barrier: [0.9, 0.4, 0.25], hydrant: [0.2, 0.4, 0.2], mailbox: [0.25, 0.6, 0.25], trash: [0.3, 0.5, 0.3], upole: [0.17, 5, 0.17],
  bench: [0.9, 0.45, 0.25], statue: [0.7, 1.8, 0.7], fountain: [2.3, 0.4, 2.3], bins: [0.75, 0.5, 0.35], picnic: [0.9, 0.4, 0.7],
};
