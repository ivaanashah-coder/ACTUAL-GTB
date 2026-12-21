/// <reference lib="webworker" />
// Builds render geometry and collision data for one 500 m world tile, off the main thread.
// Ported and extended from Ivaan's original buildBuildings / drapeTris / buildMarks code.
import { splitCells, gridKey } from './cells';
import { ShapeUtils, Vector2 } from 'three';
import { unpack, type Arrays } from '../core/binfmt';
import { Terrain } from './terrain';
import { Bridges, type Bridge } from './bridges';
import { hash, hyp, inPoly, lerp, offsetRing, ringArea } from '../core/math';

let T: Terrain;
let BR = Bridges.from(null);
let BASE = '';

const srgb = (c: number): [number, number, number] => {
  const f = (v: number) => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  return [f((c >> 16) & 255), f((c >> 8) & 255), f(c & 255)];
};
const TRIM = srgb(0xe8e6df), STONE = srgb(0xb9b2a4), BRICK = srgb(0x8a4a36), GRAY = srgb(0x8f9296);
const AWN = [0x1f4e3d, 0x7a1f24, 0x1d2a4a, 0x2b2b2b, 0x8c6a1f, 0x3d5a80].map(srgb);

// ---------------------------------------------------------------- growable float buffer
class FB {
  a: Float32Array; n = 0;
  constructor(cap = 4096) { this.a = new Float32Array(cap); }
  push(...v: number[]) { if (this.n + v.length > this.a.length) { const b = new Float32Array(Math.max(this.a.length * 2, this.n + v.length)); b.set(this.a); this.a = b; } for (const x of v) this.a[this.n++] = x; }
  out() { return this.a.slice(0, this.n); }
}

// ---------------------------------------------------------------- building geometry builder
class GB {
  P = new FB(65536); N = new FB(65536); C = new FB(65536); W = new FB(40000); I = new FB(80000); B = new FB(20000);
  g = 0; // ground of the current building
  vert(p: number[], n: number[], c: number[], u: number, L: number, info: number[]) {
    this.P.push(p[0], p[1] + this.g, p[2]); this.N.push(n[0], n[1], n[2]); this.C.push(c[0], c[1], c[2]);
    this.W.push(u, L); this.I.push(info[0], info[1], info[2], info[3]); this.B.push(this.g);
  }
  /** true when a,b,c wind the wrong way for the normal n (the face would be seen from behind and draw unlit) */
  private flip(a: number[], b: number[], c: number[], n: number[]) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    return (uy * vz - uz * vy) * n[0] + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * n[2] < 0;
  }
  tri(a: number[], b: number[], c: number[], n: number[], col: number[], info: number[]) {
    if (this.flip(a, b, c, n)) { const t = b; b = c; c = t; }
    const l = Math.hypot(n[0], n[1], n[2]) || 1; const nn = [n[0] / l, n[1] / l, n[2] / l];
    this.vert(a, nn, col, 0, 0, info); this.vert(b, nn, col, 0, 0, info); this.vert(c, nn, col, 0, 0, info);
  }
  quad(a: number[], b: number[], c: number[], d: number[], n: number[], col: number[], info: number[], u0 = 0, u1 = 0, L = 0) {
    if (this.flip(a, b, c, n)) { [a, b, c, d, u0, u1] = [b, a, d, c, u1, u0]; } // reverse the winding, keep the wall coordinate
    const l = Math.hypot(n[0], n[1], n[2]) || 1; const nn = [n[0] / l, n[1] / l, n[2] / l];
    this.vert(a, nn, col, u0, L, info); this.vert(b, nn, col, u1, L, info); this.vert(c, nn, col, u1, L, info);
    this.vert(a, nn, col, u0, L, info); this.vert(c, nn, col, u1, L, info); this.vert(d, nn, col, u0, L, info);
  }
  box(x: number, y: number, z: number, sx: number, sy: number, sz: number, rot: number, col: number[], info: number[]) {
    const c = Math.cos(rot), s = Math.sin(rot);
    const P = (u: number, v: number, h: number) => [x + c * u - s * v, y + h, z + s * u + c * v];
    const hx = sx / 2, hz = sz / 2;
    const a = P(-hx, -hz, 0), b = P(hx, -hz, 0), cc = P(hx, hz, 0), d = P(-hx, hz, 0);
    const A = P(-hx, -hz, sy), B = P(hx, -hz, sy), C = P(hx, hz, sy), D = P(-hx, hz, sy);
    this.quad(a, b, B, A, [s, 0, -c], col, info); this.quad(b, cc, C, B, [c, 0, s], col, info);
    this.quad(cc, d, D, C, [-s, 0, c], col, info); this.quad(d, a, A, D, [-c, 0, -s], col, info);
    this.quad(A, B, C, D, [0, 1, 0], col, info);
  }
}


// ---------------------------------------------------------------- robust roof triangulation
// Survey footprints often have repeated or nearly collinear points that make the ear clipper give
// up part way, leaving holes in roofs. Clean the rings, check the result covers the footprint, and
// fall back to simpler shapes if it does not.
function cleanRing(r: number[][]) {
  let o: number[][] = [];
  for (const p of r) { const q = o[o.length - 1]; if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.08) o.push(p); }
  if (o.length > 2 && Math.hypot(o[0][0] - o[o.length - 1][0], o[0][1] - o[o.length - 1][1]) <= 0.08) o.pop();
  for (let pass = 0; pass < 2 && o.length > 3; pass++) {
    const k: number[][] = [];
    for (let i = 0; i < o.length; i++) {
      const a = o[(i + o.length - 1) % o.length], b = o[i], c = o[(i + 1) % o.length];
      const cr = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      if (Math.abs(cr) > 0.02 * Math.hypot(c[0] - a[0], c[1] - a[1])) k.push(b);
    }
    if (k.length >= 3) o = k;
  }
  return o;
}
function triArea(t: number[][][]) { let s = 0; for (const [a, b, c] of t) s += Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2; return s; }
function earcut2(outer: number[][], holes: number[][][]): number[][][] {
  const contour = outer.map((p) => new Vector2(p[0], p[1])), hs = holes.map((r) => r.map((p) => new Vector2(p[0], p[1])));
  let faces: number[][] = []; try { faces = ShapeUtils.triangulateShape(contour, hs); } catch { return []; }
  const all = contour.concat(...hs);
  return faces.map((f) => [all[f[0]], all[f[1]], all[f[2]]].map((v) => [v.x, v.y]));
}
function roofPart(outer: number[][], holes: number[][][]): number[][][] {
  const want = Math.abs(ringArea(outer)) - holes.reduce((s, r) => s + Math.abs(ringArea(r)), 0);
  let t = earcut2(outer, holes); if (triArea(t) > want * 0.97) return t;
  const t2 = earcut2(outer, []); if (triArea(t2) > triArea(t)) t = t2;
  if (triArea(t) > Math.abs(ringArea(outer)) * 0.97) return t;
  // last resort: fan from the centroid (fine for the mostly convex footprints that get here)
  // Only when every fan triangle winds the same way as the footprint: on a concave footprint (an L or
  // U shaped block) a fan sweeps triangles across the street outside the building.
  const c = outer.reduce((a, p) => [a[0] + p[0] / outer.length, a[1] + p[1] / outer.length], [0, 0]);
  const fan = outer.map((p, i) => [c, p, outer[(i + 1) % outer.length]]);
  const sg = Math.sign(ringArea(outer));
  const ok = fan.every(([a, b, d]) => ((b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0])) * sg >= -1e-6);
  if (ok && triArea(fan) > triArea(t)) return fan;
  // otherwise keep only triangles that lie inside the footprint
  return t.filter(([a, b, d]) => inPoly((a[0] + b[0] + d[0]) / 3, (a[1] + b[1] + d[1]) / 3, outer));
}
/** footprints can hold several separate parts as well as courtyards: sort the rings into parts and holes */
function roofTris(rings: number[][][]): number[][][] {
  const R = rings.map(cleanRing).filter((r) => r.length >= 3); if (!R.length) return [];
  const A = R.map((r) => Math.abs(ringArea(r)));
  const parent = R.map((r, i) => { let best = -1; for (let j = 0; j < R.length; j++) if (j !== i && A[j] > A[i] && inPoly(r[0][0], r[0][1], R[j]) && (best < 0 || A[j] < A[best])) best = j; return best; });
  // a ring inside a hole is a part again
  const depth = (i: number): number => (parent[i] < 0 ? 0 : 1 + depth(parent[i]));
  const out: number[][][] = [];
  R.forEach((r, i) => { if (depth(i) % 2) return; out.push(...roofPart(r, R.filter((_, j) => parent[j] === i))); });
  return out;
}

// ---------------------------------------------------------------- terrain draping (exact, along the terrain grid)
function clipK(P: number[][], f: (q: number[]) => number) {
  const o: number[][] = []; const n = P.length;
  for (let i = 0; i < n; i++) {
    const a = P[i], b = P[(i + 1) % n]; const fa = f(a), fb = f(b);
    if (fa >= 0) o.push(a);
    if ((fa >= 0) !== (fb >= 0)) { const t = fa / (fa - fb); o.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
  }
  return o;
}
const NV = [0, 1, 0];
/** Street-level surfaces near bridges are raised by `lift` (0 elsewhere), cut into 2.5 m pieces so the
 *  deck follows its arch; water carries its shallowness (0 open water .. 0.45 at the shore) in the
 *  fraction of its kind. Raised pieces also go to `deck` (the bridge collider) and, where they stand
 *  well above the ground, get an underside. */
interface DrapeOpts { lift?: (x: number, z: number) => number; boxes?: number[][]; shallow?: (x: number, z: number) => number; wet?: (x: number, z: number) => boolean; deck?: FB }
function drape(tris: number[][][], ys: number[], kinds: number[], P: FB, N: FB, K: FB, o: DrapeOpts = {}) {
  const { S, X0, Z0 } = T.grid;
  const lifted = (k: number) => !!o.lift && k !== LC_KIND.lc_water;
  const near = (p: number[][]) => {
    if (!o.boxes?.length) return false;
    let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (const q of p) { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); z0 = Math.min(z0, q[1]); z1 = Math.max(z1, q[1]); }
    return o.boxes.some((b) => b[0] <= x1 && b[2] >= x0 && b[1] <= z1 && b[3] >= z0);
  };
  const emitTri = (a: number[], b: number[], c: number[], y: number, k: number, lift: boolean) => {
    const V = [a, b, c]; const L = lift ? V.map((q) => o.lift!(q[0], q[1])) : [0, 0, 0];
    const up = L[0] > 0.001 || L[1] > 0.001 || L[2] > 0.001;
    // paving over the water beside a deck (where the deck's soft edge would slope it down to the water): left out
    if (up && o.wet && o.wet((a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3) && V.some((q) => BR.besideDeck(q[0], q[1]))) return;
    // nor ground that would hang from the deck's edge down into the water
    if (up && o.wet && Math.max(...L) - Math.min(...L) > 0.6 && V.some((q) => o.wet!(q[0], q[1]))) return;
    V.forEach((q, i) => {
      const yy = y + T.height(q[0], q[1]) + L[i]; P.push(q[0], yy, q[1]);
      if (up) liftNormal(q[0], q[1], o.lift!, NV); else T.normal(q[0], q[1], NV);
      N.push(NV[0], NV[1], NV[2]);
      K.push(k === LC_KIND.lc_water && o.shallow ? k + 0.45 * o.shallow(q[0], q[1]) : k);
    });
    if (!up) return;
    const Y = V.map((q, i) => T.height(q[0], q[1]) + L[i] + y);
    o.deck?.push(a[0], Y[0], a[1], b[0], Y[1], b[1], c[0], Y[2], c[1]);
    if (Math.min(...L) > 0.35) { // the underside of the deck, seen from the water
      for (const i of [0, 2, 1]) { P.push(V[i][0], Y[i] - 0.75, V[i][1]); N.push(0, -1, 0); K.push(LC_KIND.lc_platform); }
    }
  };
  const emit = (poly: number[][], y: number, k: number) => {
    const lift = lifted(k) && near(poly);
    if (!lift) { for (let i = 1; i + 1 < poly.length; i++) emitTri(poly[0], poly[i], poly[i + 1], y, k, false); return; }
    // near a bridge: 2.5 m pieces, so the raised surface follows the deck's arch and ramps
    const SS = 2.5; let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
    for (const q of poly) { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); z0 = Math.min(z0, q[1]); z1 = Math.max(z1, q[1]); }
    for (let zz = Math.floor(z0 / SS) * SS; zz < z1; zz += SS) for (let xx = Math.floor(x0 / SS) * SS; xx < x1; xx += SS) {
      let p = poly;
      p = clipK(p, (q) => q[0] - xx); if (p.length < 3) continue; p = clipK(p, (q) => xx + SS - q[0]); if (p.length < 3) continue;
      p = clipK(p, (q) => q[1] - zz); if (p.length < 3) continue; p = clipK(p, (q) => zz + SS - q[1]); if (p.length < 3) continue;
      for (let i = 1; i + 1 < p.length; i++) emitTri(p[0], p[i], p[i + 1], y, k, true);
    }
  };
  for (let t = 0; t < tris.length; t++) {
    let Tr = tris[t]; const y = ys[t], k = kinds[t];
    // wind so the face points up
    const cr = (Tr[1][0] - Tr[0][0]) * (Tr[2][1] - Tr[0][1]) - (Tr[1][1] - Tr[0][1]) * (Tr[2][0] - Tr[0][0]);
    if (cr > 0) Tr = [Tr[0], Tr[2], Tr[1]];
    let mnx = 1e9, mxx = -1e9, mnz = 1e9, mxz = -1e9;
    for (const q of Tr) { mnx = Math.min(mnx, q[0]); mxx = Math.max(mxx, q[0]); mnz = Math.min(mnz, q[1]); mxz = Math.max(mxz, q[1]); }
    const i0 = Math.floor((mnx - X0) / S), i1 = Math.floor((mxx - X0) / S), j0 = Math.floor((mnz - Z0) / S), j1 = Math.floor((mxz - Z0) / S);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const cx0 = X0 + i * S, cz0 = Z0 + j * S; let p = Tr;
      if (i0 !== i1) { if (i > i0) p = clipK(p, (q) => q[0] - cx0); if (p.length < 3) continue; if (i < i1) p = clipK(p, (q) => cx0 + S - q[0]); if (p.length < 3) continue; }
      if (j0 !== j1) { if (j > j0) p = clipK(p, (q) => q[1] - cz0); if (p.length < 3) continue; if (j < j1) p = clipK(p, (q) => cz0 + S - q[1]); if (p.length < 3) continue; }
      let pos = false, neg = false;
      for (const q of p) { const d = q[0] - cx0 - (q[1] - cz0); if (d > 1e-7) pos = true; else if (d < -1e-7) neg = true; }
      if (pos && neg) {
        const a = clipK(p, (q) => q[0] - cx0 - (q[1] - cz0)), b = clipK(p, (q) => q[1] - cz0 - (q[0] - cx0));
        if (a.length >= 3) emit(a, y, k); if (b.length >= 3) emit(b, y, k);
      } else emit(p, y, k);
    }
  }
}
/** normal of the raised surface (terrain plus bridge lift) */
function liftNormal(x: number, z: number, lift: (x: number, z: number) => number, out: number[]) {
  const e = 1.0, h = (a: number, b: number) => T.height(a, b) + lift(a, b);
  const dx = h(x + e, z) - h(x - e, z), dz = h(x, z + e) - h(x, z - e);
  const l = Math.hypot(dx, 2 * e, dz); out[0] = -dx / l; out[1] = (2 * e) / l; out[2] = -dz / l; return out;
}

// ground kinds (shared with the ground shader)
export const LC_KIND: Record<string, number> = { lc_road: 1, lc_walk: 2, lc_park: 3, lc_wood: 4, lc_golf: 5, lc_green: 6, lc_cem: 7, lc_pitch: 8, lc_lot: 9, lc_sand: 10, lc_path: 11, lc_rail: 12, lc_platform: 13, lc_water: 14 };
const LC_Y: Record<string, number> = { lc_road: 0.03, lc_walk: 0.16, lc_park: 0.012, lc_wood: 0.014, lc_golf: 0.016, lc_green: 0.02, lc_cem: 0.013, lc_pitch: 0.022, lc_lot: 0.026, lc_sand: 0.024, lc_path: 0.028, lc_rail: 0.035, lc_platform: 0.38, lc_water: 0.025 }; // water sits over parks and grass but under paths, lots and roads (bridges)
const MKC = [srgb(0xe0b03a), srgb(0xeeeeea), srgb(0xeeeeea), srgb(0xf0f0ee), srgb(0xf0f0ee)], MKW = [0.13, 0.13, 0.13, 0.55, 0.4];

// ---------------------------------------------------------------- sidewalks in front of buildings
// Some of the map data paints the roadway right up to shop fronts. Wherever a wall faces a street
// (road a little way out and further out), lay a sidewalk strip along it with a curb at its edge.
const WALK_W = 3.2;
function frontWalks(tris: number[][][], kinds: number[], foots: number[][][]) {
  const C = 8, grid = new Map<number, number[]>();
  const key = (i: number, j: number) => i * 100003 + j;
  tris.forEach((t, n) => {
    if (kinds[n] !== LC_KIND.lc_road) return;
    let mnx = 1e9, mxx = -1e9, mnz = 1e9, mxz = -1e9;
    for (const q of t) { mnx = Math.min(mnx, q[0]); mxx = Math.max(mxx, q[0]); mnz = Math.min(mnz, q[1]); mxz = Math.max(mxz, q[1]); }
    for (let j = Math.floor(mnz / C); j <= Math.floor(mxz / C); j++) for (let i = Math.floor(mnx / C); i <= Math.floor(mxx / C); i++) {
      const k = key(i, j); let l = grid.get(k); if (!l) grid.set(k, (l = [])); l.push(n);
    }
  });
  const inTri = (x: number, z: number, t: number[][]) => {
    const s1 = (t[1][0] - t[0][0]) * (z - t[0][1]) - (t[1][1] - t[0][1]) * (x - t[0][0]);
    const s2 = (t[2][0] - t[1][0]) * (z - t[1][1]) - (t[2][1] - t[1][1]) * (x - t[1][0]);
    const s3 = (t[0][0] - t[2][0]) * (z - t[2][1]) - (t[0][1] - t[2][1]) * (x - t[2][0]);
    return (s1 >= 0 && s2 >= 0 && s3 >= 0) || (s1 <= 0 && s2 <= 0 && s3 <= 0);
  };
  const road = (x: number, z: number) => { const l = grid.get(key(Math.floor(x / C), Math.floor(z / C))); return !!l && l.some((n) => inTri(x, z, tris[n])); };
  const out: number[][][] = [], curbs: number[] = [];
  for (const R of foots) {
    if (R.length < 3) continue;
    for (let i = 0; i < R.length; i++) {
      const a = R[i], b = R[(i + 1) % R.length]; const L = hyp(b[0] - a[0], b[1] - a[1]); if (L < 3) continue;
      const dx = (b[0] - a[0]) / L, dz = (b[1] - a[1]) / L; let nx = dz, nz = -dx;
      const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
      if (inPoly(mx + nx * 0.4, mz + nz * 0.4, R)) { nx = -nx; nz = -nz; }
      // which stretches of this wall face a street
      const ns = Math.max(2, Math.round(L / 1.5)); let run0 = -1;
      const flush = (s0: number, s1: number) => {
        const t0 = Math.max(0, (s0 - 0.5) / ns), t1 = Math.min(1, (s1 + 0.5) / ns); if ((t1 - t0) * L < 2) return;
        const p0 = [a[0] + dx * t0 * L, a[1] + dz * t0 * L], p1 = [a[0] + dx * t1 * L, a[1] + dz * t1 * L];
        const q0 = [p0[0] - nx * 0.15, p0[1] - nz * 0.15], q1 = [p1[0] - nx * 0.15, p1[1] - nz * 0.15];
        const o0 = [p0[0] + nx * WALK_W, p0[1] + nz * WALK_W], o1 = [p1[0] + nx * WALK_W, p1[1] + nz * WALK_W];
        out.push([q0, q1, o1], [q0, o1, o0]);
        curbs.push(o0[0], o0[1], o1[0], o1[1]);
      };
      for (let sI = 0; sI <= ns; sI++) {
        let ok = false;
        if (sI < ns) {
          const t = (sI + 0.5) / ns, x = a[0] + dx * t * L, z = a[1] + dz * t * L;
          ok = road(x + nx * 1.2, z + nz * 1.2) && road(x + nx * 2.6, z + nz * 2.6) && road(x + nx * 6, z + nz * 6);
        }
        if (ok && run0 < 0) run0 = sI;
        if (!ok && run0 >= 0) { flush(run0, sI - 1); run0 = -1; }
      }
    }
  }
  return { tris: out, curbs };
}

// ---------------------------------------------------------------- tile
interface TileMsg { detail?: number[] | null; id: number; file: string; tx: number; tz: number; cx: number; cz: number; homes: number[][] }

function buildTile(m: TileMsg, A: Arrays, H: any) {
  const { cx, cz } = m;
  const out: any = { id: m.id, tx: m.tx, tz: m.tz, names: H.names };
  const tr: Transferable[] = [];
  const put = (k: string, a: Float32Array | Uint32Array | Int32Array) => { out[k] = a; tr.push(a.buffer); };
  // bridges touching this tile: street-level things (surfaces, markings, curbs, lamps, parked cars) are raised
  const TX0 = m.tx * 500, TZ0 = m.tz * 500;
  const tb = BR.near(TX0 - 5, TZ0 - 5, TX0 + 505, TZ0 + 505);
  const LF = tb.length ? (x: number, z: number) => BR.lift(x, z) : undefined;
  const HL = LF ? (x: number, z: number) => T.height(x, z) + LF(x, z) : (x: number, z: number) => T.height(x, z);
  const bridgeWalls: number[] = []; // parapet colliders, same layout as fence colliders

  // ---------------- terrain patch (10 m grid, matches the draping grid)
  {
    const { S } = T.grid; const x0 = m.tx * 500, z0 = m.tz * 500; const n = Math.round(500 / S) + 1;
    const pos = new Float32Array(n * n * 3), nrm = new Float32Array(n * n * 3), hts = new Float32Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x = x0 + i * S, z = z0 + j * S, y = T.height(x, z); const o = (j * n + i) * 3;
      pos[o] = x; pos[o + 1] = y; pos[o + 2] = z; T.normal(x, z, NV); nrm[o] = NV[0]; nrm[o + 1] = NV[1]; nrm[o + 2] = NV[2]; hts[j * n + i] = y;
    }
    const idx = new Uint32Array((n - 1) * (n - 1) * 6); let k = 0;
    for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) {
      const a = j * n + i, b = a + 1, c = a + n + 1, d = a + n;
      // split along (i,j)-(i+1,j+1), facing up
      idx[k++] = a; idx[k++] = c; idx[k++] = b; idx[k++] = a; idx[k++] = d; idx[k++] = c;
    }
    put('tPos', pos); put('tNrm', nrm); put('tIdx', idx); put('tH', hts); out.tN = n; out.tS = S;
  }

  // ---------------- buildings
  const gb = new GB();
  const colliders: number[] = []; // per building: kind(0 hull,1 walls), y0, y1, nPts, building, pts...
  const ranges: number[] = [];
  const bf = A.b_f as Float32Array, bi = A.b_i as Int32Array;
  const homeIdx = new Set<number>();
  const foots: number[][][] = [];
  if (bf) {
    const ring = A.ring as Int32Array, pt = A.pt as Int16Array, ef = A.ef as Uint8Array, rect = A.rect as Float32Array;
    const nb = bf.length / 5;
    const meshOf = new Map<number, number>();
    if (A.m_b) { const mb = A.m_b as Int32Array; for (let i = 0; i < mb.length; i += 5) meshOf.set(mb[i], i); }
    // per building: k, first vertex, vertex count, centre x/z, ground, height, radius (for demolition)
    let rec: number[] | null = null, rv0 = 0;
    const flush = () => { const v1 = gb.P.n / 3; if (rec && v1 > rv0) ranges.push(rec[0], rv0, v1 - rv0, rec[1], rec[2], rec[3], rec[4], rec[5]); rec = null; };
    for (let k = 0; k < nb; k++) {
      flush(); rv0 = gb.P.n / 3;
      const h = bf[k * 5], mh = bf[k * 5 + 1], rh = bf[k * 5 + 2], par = bf[k * 5 + 3];
      const rs = bi[k * 9], rn = bi[k * 9 + 1], sf = bi[k * 9 + 2], roof = bi[k * 9 + 3];
      const st = sf & 255, tier = (sf >> 8) & 15;
      const fc = srgb(bi[k * 9 + 4]), rcol = srgb(bi[k * 9 + 5]), rcs = bi[k * 9 + 6], rcn = bi[k * 9 + 7];
      const seed = (bi[k * 9 + 8] & 4095) / 4095, nfl = bi[k * 9 + 8] >>> 12;
      const rings: [number[][], number[]][] = [];
      for (let r = 0; r < rn; r++) {
        const ps = ring[(rs + r) * 2], pn = ring[(rs + r) * 2 + 1]; const R: number[][] = [], F: number[] = [];
        for (let v = 0; v < pn; v++) { R.push([cx + pt[(ps + v) * 2] / 10, cz + pt[(ps + v) * 2 + 1] / 10]); F.push(ef[ps + v]); }
        rings.push([R, F]);
      }
      if (!rings.length || rings[0][0].length < 3) continue;
      foots.push(rings[0][0]);
      // hand-built houses replace these buildings
      const c0 = rings[0][0].reduce((a, p) => [a[0] + p[0] / rings[0][0].length, a[1] + p[1] / rings[0][0].length], [0, 0]);
      if (tier === 2 && m.homes.some((hh) => Math.hypot(hh[0] - c0[0], hh[1] - c0[1]) < 3)) { homeIdx.add(k); continue; }
      let g = 1e9; for (const p of rings[0][0]) g = Math.min(g, T.height(p[0], p[1]));
      let rad = 0; for (const p of rings[0][0]) rad = Math.max(rad, Math.hypot(p[0] - c0[0], p[1] - c0[1]));
      rec = [k, c0[0], c0[1], g, Math.max(h, 3), rad];
      // Boston 3D mesh: use the surveyed model directly
      const mi = meshOf.get(k);
      if (mi !== undefined) {
        const mb = A.m_b as Int32Array, mv = A.m_v as Float32Array, mI = A.m_i as Uint32Array;
        const vs = mb[mi + 1], vn = mb[mi + 2], is = mb[mi + 3], ic = mb[mi + 4];
        g = bf[k * 5 + 4]; gb.g = 0; rec[3] = g;
        const info = [st, 0, seed + nfl, h];
        for (let t = 0; t < ic; t += 3) {
          const V = [0, 1, 2].map((q) => { const o = (vs + mI[is + t + q]) * 3; return [mv[o] + cx, mv[o + 1] + g, mv[o + 2] + cz]; });
          const e1 = [V[1][0] - V[0][0], V[1][1] - V[0][1], V[1][2] - V[0][2]], e2 = [V[2][0] - V[0][0], V[2][1] - V[0][1], V[2][2] - V[0][2]];
          const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
          const up = Math.abs(n[1]) / (Math.hypot(n[0], n[1], n[2]) || 1) > 0.6;
          gb.g = g; gb.tri([V[0][0], V[0][1] - g, V[0][2]], [V[1][0], V[1][1] - g, V[1][2]], [V[2][0], V[2][1] - g, V[2][2]], n, up ? rcol : fc, up ? [9, 0, seed, 0] : info);
        }
        colliders.push(0, g, g + h, rings[0][0].length, k, ...rings[0][0].flat());
        continue;
      }
      gb.g = g;
      const eave = roof === 0 ? h : Math.max(mh + 2.2, h - rh);
      const wallTop = eave + (roof === 0 ? par : 0);
      const outerA = ringArea(rings[0][0]);
      const base = mh > 0.3 ? mh : -0.6; // sink walls a little into sloping ground
      rings.forEach(([R, F], ri) => {
        const a = ringArea(R), hole = ri > 0; const sgn = (a < 0) !== hole ? -1 : 1;
        for (let i = 0; i < R.length; i++) {
          const p = R[i], q = R[(i + 1) % R.length]; const dx = q[0] - p[0], dz = q[1] - p[1], L = hyp(dx, dz);
          if (L < 0.05) continue;
          const en = [dz * sgn, 0, -dx * sgn];
          const info = [st, hole ? 0 : F[i] | (tier << 4), seed + nfl, eave];
          gb.quad([p[0], base, p[1]], [q[0], base, q[1]], [q[0], wallTop, q[1]], [p[0], wallTop, p[1]], en, fc, info, 0, L, L);
          if (m.detail && !hole && mh <= 0.3 && hyp(p[0] - m.detail[0], p[1] - m.detail[1]) < m.detail[2]) wallDetail(gb, p, dx / L, dz / L, en[0] / L, en[2] / L, L, st, nfl, eave, F[i], seed, fc);
          if (!hole && roof === 0 && st === 4 && F[i] & 1 && L > 3 && h > 5) { // storefront awnings
            const nx = en[0] / L, nz = en[2] / L; let u = 0.8;
            while (u < L - 1.5) {
              const w = Math.min(L - u - 0.6, 2.8 + hash(seed * 91 + u) * 3); if (w < 1.4) break;
              const col = AWN[Math.floor(hash(seed * 17 + u) * AWN.length)];
              const a1 = [p[0] + (dx / L) * u, 3.45, p[1] + (dz / L) * u], a2 = [p[0] + (dx / L) * (u + w), 3.45, p[1] + (dz / L) * (u + w)];
              const b1 = [a1[0] + nx * 1.25, 2.75, a1[2] + nz * 1.25], b2 = [a2[0] + nx * 1.25, 2.75, a2[2] + nz * 1.25];
              gb.quad(a1, a2, b2, b1, [nx, 1, nz], col, [12, 0, seed, 0]); gb.quad(b1, b2, [b2[0], 2.45, b2[2]], [b1[0], 2.45, b1[2]], [nx, 0, nz], col, [12, 0, seed, 0]);
              u += w + 0.6;
            }
          }
        }
        if (roof === 0 && par > 0) {
          const inner = offsetRing(R, 0.32, -sgn);
          for (let i = 0; i < R.length; i++) {
            const p = R[i], q = R[(i + 1) % R.length], pi = inner[i], qi = inner[(i + 1) % R.length]; const dx = q[0] - p[0], dz = q[1] - p[1];
            gb.quad([pi[0], eave, pi[1]], [qi[0], eave, qi[1]], [qi[0], wallTop, qi[1]], [pi[0], wallTop, pi[1]], [-dz * sgn, 0, dx * sgn], STONE, [11, 0, seed, 0]);
            gb.quad([p[0], wallTop, p[1]], [q[0], wallTop, q[1]], [qi[0], wallTop, qi[1]], [pi[0], wallTop, pi[1]], [0, 1, 0], STONE, [11, 0, seed, 0]);
          }
          if (!hole && (st === 0 || st === 4 || st === 5) && h > 8) { // cornice
            const o = offsetRing(R, 0.38, sgn); const y0 = wallTop - 0.8;
            for (let i = 0; i < R.length; i++) {
              const p = R[i], q = R[(i + 1) % R.length], po = o[i], qo = o[(i + 1) % R.length]; const dx = q[0] - p[0], dz = q[1] - p[1];
              gb.quad([po[0], y0, po[1]], [qo[0], y0, qo[1]], [qo[0], wallTop + 0.05, qo[1]], [po[0], wallTop + 0.05, po[1]], [dz * sgn, 0, -dx * sgn], STONE, [11, 0, seed, 0]);
              gb.quad([p[0], y0, p[1]], [q[0], y0, q[1]], [qo[0], y0, qo[1]], [po[0], y0, po[1]], [0, -1, 0], STONE, [11, 0, seed, 0]);
              gb.quad([p[0], wallTop + 0.05, p[1]], [q[0], wallTop + 0.05, q[1]], [qo[0], wallTop + 0.05, qo[1]], [po[0], wallTop + 0.05, po[1]], [0, 1, 0], STONE, [11, 0, seed, 0]);
            }
          }
        }
      });
      // roofs
      if (roof === 0 || rcn === 0) {
        for (const [a, b, c] of roofTris(rings.map((r) => r[0]))) gb.tri([a[0], eave, a[1]], [b[0], eave, b[1]], [c[0], eave, c[1]], [0, 1, 0], rcol, [9, 0, seed, 0]);
        const area = Math.abs(outerA);
        if (h > 6 && area > 180) { // rooftop units
          const nU = 1 + Math.floor(hash(seed * 13) * Math.min(4, area / 300)); const r0 = rings[0][0];
          const xs = r0.map((p) => p[0]), zs = r0.map((p) => p[1]);
          const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
          for (let u = 0; u < nU; u++) for (let tr2 = 0; tr2 < 8; tr2++) {
            const x = lerp(x0, x1, hash(seed * 31 + u * 7 + tr2)), z = lerp(z0, z1, hash(seed * 47 + u * 11 + tr2)); const s = 1.6 + hash(u + seed) * 2;
            if (inPoly(x, z, r0) && inPoly(x + s, z + s, r0) && inPoly(x - s, z - s, r0) && inPoly(x + s, z - s, r0) && inPoly(x - s, z + s, r0)) {
              gb.box(x, eave, z, s * 1.3, 1.1 + hash(u * 3 + seed) * 0.8, s, hash(seed + u) * 3, GRAY, [11, 0, seed, 0]); break;
            }
          }
        }
      } else {
        let hwMax = 0; for (let r = 0; r < rcn; r++) hwMax = Math.max(hwMax, rect[(rcs + r) * 5 + 4]);
        for (let r = 0; r < rcn; r++) {
          const o = (rcs + r) * 5; const rx = cx + rect[o], rz = cz + rect[o + 1], ang = rect[o + 2], A0 = rect[o + 3], B0 = rect[o + 4];
          const ca = Math.cos(ang), sa = Math.sin(ang);
          const top = eave + (h - eave) * (roof === 4 || roof === 5 ? 1 : Math.min(1, B0 / hwMax));
          const P = (u: number, v: number, y: number) => [rx + ca * u - sa * v, y, rz + sa * u + ca * v];
          const ax = [ca, 0, sa], ay = [-sa, 0, ca];
          const ov = 0.38; const Ae = A0 + (roof === 1 ? 0.3 : ov), Be = B0 + ov, e = eave - 0.12;
          if (roof === 4) { // dome
            const seg = 16, rg = 6;
            const Rr = (i: number, j: number) => { const t = (i / seg) * Math.PI * 2, ph = (j / rg) * Math.PI / 2; return P(Math.cos(t) * A0 * Math.cos(ph), Math.sin(t) * B0 * Math.cos(ph), eave + (h - eave) * Math.sin(ph)); };
            for (let j = 0; j < rg; j++) for (let i = 0; i < seg; i++) { const a = Rr(i, j), b = Rr(i + 1, j), c = Rr(i + 1, j + 1), d = Rr(i, j + 1); gb.quad(a, b, c, d, [(a[0] + c[0]) / 2 - rx, 1, (a[2] + c[2]) / 2 - rz], rcol, [10, 0, seed, 0]); }
            continue;
          }
          if (roof === 5) { // spire
            const seg = 8, apex = [rx, h, rz];
            for (let i = 0; i < seg; i++) { const t0 = (i / seg) * Math.PI * 2, t1 = ((i + 1) / seg) * Math.PI * 2; const a = P(Math.cos(t0) * A0, Math.sin(t0) * B0, eave), b = P(Math.cos(t1) * A0, Math.sin(t1) * B0, eave); gb.tri(a, b, apex, [(a[0] + b[0]) / 2 - rx, 0.5, (a[2] + b[2]) / 2 - rz], rcol, [10, 0, seed, 0]); }
            continue;
          }
          if (roof === 6) { // skillion
            gb.quad(P(-Ae, -Be, e), P(Ae, -Be, e), P(Ae, Be, top), P(-Ae, Be, top), [-ay[0], 1, -ay[2]], rcol, [10, 0, seed, 0]);
            gb.quad(P(-A0, B0, eave), P(A0, B0, eave), P(A0, B0, top), P(-A0, B0, top), ay, fc, [st, 0, seed, top]);
            gb.tri(P(A0, -B0, eave), P(A0, B0, eave), P(A0, B0, top), ax, fc, [st, 0, seed, top]);
            gb.tri(P(-A0, -B0, eave), P(-A0, B0, eave), P(-A0, B0, top), [-ax[0], 0, -ax[2]], fc, [st, 0, seed, top]);
            continue;
          }
          const rr = roof === 1 ? Ae : roof === 3 ? 0 : Math.max(0, Ae - Be);
          const p1 = P(-Ae, Be, e), p2 = P(Ae, Be, e), p3 = P(Ae, -Be, e), p4 = P(-Ae, -Be, e), r1 = P(-rr, 0, top), r2 = P(rr, 0, top);
          gb.quad(p1, p2, r2, r1, [ay[0], 1, ay[2]], rcol, [10, 0, seed, 0]); gb.quad(p3, p4, r1, r2, [-ay[0], 1, -ay[2]], rcol, [10, 0, seed, 0]);
          if (roof === 1) {
            gb.tri(P(A0, B0, eave), P(A0, -B0, eave), P(A0, 0, top), ax, fc, [st, 0, seed, top]);
            gb.tri(P(-A0, -B0, eave), P(-A0, B0, eave), P(-A0, 0, top), [-ax[0], 0, -ax[2]], fc, [st, 0, seed, top]);
            gb.tri(p2, p3, r2, [ax[0], -0.2, ax[2]], rcol, [10, 0, seed, 0]); gb.tri(p4, p1, r1, [-ax[0], -0.2, -ax[2]], rcol, [10, 0, seed, 0]);
          } else {
            gb.tri(p2, p3, r2, [ax[0], 1, ax[2]], rcol, [10, 0, seed, 0]); gb.tri(p4, p1, r1, [-ax[0], 1, -ax[2]], rcol, [10, 0, seed, 0]);
          }
          gb.quad(P(-Ae, Be, e), P(Ae, Be, e), P(Ae, B0, e), P(-Ae, B0, e), [0, -1, 0], TRIM, [11, 0, seed, 0]);
          gb.quad(P(-Ae, -Be, e), P(Ae, -Be, e), P(Ae, -B0, e), P(-Ae, -B0, e), [0, -1, 0], TRIM, [11, 0, seed, 0]);
          if (r === 0 && (st === 1 || st === 2 || st === 3 || st === 8) && hash(seed * 5) < 0.72) { // chimney
            const cu = (hash(seed * 3) < 0.5 ? -1 : 1) * Math.max(0, A0 - 1.4), cv = (hash(seed * 7) - 0.5) * B0 * 0.6; const c = P(cu, cv, 0);
            gb.box(c[0], eave, c[2], 0.85, top - eave + 1.1, 0.85, ang, BRICK, [13, 0, seed, 0]); gb.box(c[0], top + 1.1, c[2], 1.05, 0.18, 1.05, ang, STONE, [11, 0, seed, 0]);
          }
        }
        // cap the wall top so footprints the roof rectangles miss never show a hole
        for (const [a, b, c] of roofTris(rings.map((r) => r[0]))) gb.tri([a[0], eave - 0.14, a[1]], [b[0], eave - 0.14, b[1]], [c[0], eave - 0.14, c[1]], [0, 1, 0], rcol, [9, 0, seed, 0]);
      }
      // porches on the front edge. The pipeline says which kind from the assessor's house style
      // (sf bits 16-18): 1 none, 2 entry portico with a stoop, 3 full-width front porch, 4 a porch on
      // every floor (two- and three-deckers); 0 means unknown and keeps the old estimate by style.
      const pcode = (sf >> 16) & 7;
      const want = pcode || (st === 1 ? 4 : (st === 2 || st === 3 || st === 8) && hash(seed * 11) < 0.55 ? 3 : 1);
      const r0 = rings[0][0], f0 = rings[0][1]; const fi = f0.findIndex((f) => f & 2);
      if (fi >= 0 && want >= 2) {
        const p = r0[fi], q = r0[(fi + 1) % r0.length]; const dx = q[0] - p[0], dz = q[1] - p[1], L = hyp(dx, dz);
        const sg = outerA < 0 ? -1 : 1; const nx = (dz / L) * sg, nz = (-dx / L) * sg; const rot = Math.atan2(dz, dx);
        const y0 = Math.max(0, mh);
        if (want === 2 && L > 3) {
          // entry portico: a stone stoop with steps, two columns and a little gabled roof over the door
          const pw = Math.min(2.6, L * 0.5), depth = 1.5; const ex = Math.cos(rot), ez = Math.sin(rot);
          const ox = (p[0] + q[0]) / 2, oz = (p[1] + q[1]) / 2;
          const at = (u: number, y: number, v: number) => [ox + ex * u + nx * v, y, oz + ez * u + nz * v];
          gb.box(ox + nx * depth / 2, y0, oz + nz * depth / 2, pw, 0.42, depth, rot, STONE, [11, 0, seed, 0]);
          gb.box(ox + nx * (depth + 0.3), y0, oz + nz * (depth + 0.3), pw * 0.75, 0.21, 0.6, rot, STONE, [11, 0, seed, 0]);
          for (const u of [-1, 1]) { const c = at(u * (pw / 2 - 0.15), 0, depth - 0.15); gb.box(c[0], y0 + 0.42, c[2], 0.18, 2.45, 0.18, rot, TRIM, [11, 0, seed, 0]); }
          const yE = y0 + 2.87, yA = y0 + 3.5, w = pw / 2 + 0.15, v0 = 0, v1 = depth + 0.15;
          gb.box(ox + nx * depth / 2, yE - 0.12, oz + nz * depth / 2, pw + 0.1, 0.14, depth, rot, TRIM, [11, 0, seed, 0]);
          const up = [nx * 0, 1, 0];
          gb.quad(at(-w, yE, v0), at(0, yA, v0), at(0, yA, v1), at(-w, yE, v1), [-ex * 0.7, 0.7, -ez * 0.7], rcol, [10, 0, seed, 0]);
          gb.quad(at(0, yA, v0), at(w, yE, v0), at(w, yE, v1), at(0, yA, v1), [ex * 0.7, 0.7, ez * 0.7], rcol, [10, 0, seed, 0]);
          gb.tri(at(-w + 0.1, yE, v1 - 0.05), at(w - 0.1, yE, v1 - 0.05), at(0, yA - 0.08, v1 - 0.05), [nx, 0, nz], TRIM, [11, 0, seed, 0]);
          void up;
        } else if (want >= 3 && L > 4) {
          // a front porch: deck, posts, railing and roof; on two- and three-deckers one on every floor
          const pw = want === 4 ? Math.min(L * 0.6, 5.2) : Math.min(L * 0.85, 10), depth = want === 4 ? 2.3 : 2.4;
          const mx = (p[0] + q[0]) / 2 + (nx * depth) / 2, mz = (p[1] + q[1]) / 2 + (nz * depth) / 2;
          const levels = want === 4 ? Math.max(1, Math.min(3, Math.floor((eave - y0) / 3.05))) : 1;
          const posts = Math.max(3, Math.round(pw / 2.2) + 1);
          for (let l = 0; l < levels; l++) {
            const y = y0 + l * 3.05; gb.box(mx, y + (l ? 0 : 0.05), mz, pw, 0.25, depth, rot, TRIM, [11, 0, seed, 0]);
            for (let k = 0; k < posts; k++) { const cp = k / (posts - 1) - 0.5; const cxp = mx + Math.cos(rot) * cp * (pw - 0.3) + nx * (depth / 2 - 0.18), czp = mz + Math.sin(rot) * cp * (pw - 0.3) + nz * (depth / 2 - 0.18); gb.box(cxp, y + 0.25, czp, 0.2, 2.8, 0.2, rot, TRIM, [11, 0, seed, 0]); }
            gb.box(mx + nx * (depth / 2 - 0.15), y + 0.25, mz + nz * (depth / 2 - 0.15), pw, 0.9, 0.08, rot, TRIM, [11, 0, seed, 0]);
            if (l === 0) gb.box(mx + nx * (depth / 2 + 0.35), y, mz + nz * (depth / 2 + 0.35), Math.min(1.6, pw * 0.4), 0.2, 0.7, rot, TRIM, [11, 0, seed, 0]);
          }
          gb.box(mx, y0 + levels * 3.05, mz, pw + 0.3, 0.22, depth + 0.3, rot, rcol, [10, 0, seed, 0]);
        }
      }
    }
    flush();
    // collision footprints
    const cr = A.col_ring as Int32Array, cp = A.col_pt as Int16Array;
    if (cr) for (let i = 0; i < cr.length; i += 3) {
      const ps = cr[i], pn = cr[i + 1], k = cr[i + 2]; if (homeIdx.has(k) || meshOf.has(k)) continue;
      const pts: number[] = []; let g = 1e9;
      for (let v = 0; v < pn; v++) { const x = cx + cp[(ps + v) * 2] / 10, z = cz + cp[(ps + v) * 2 + 1] / 10; pts.push(x, z); g = Math.min(g, T.height(x, z)); }
      const h = bf[k * 5], mh = bf[k * 5 + 1];
      if (mh > 2.5) continue; // overhangs and bridges: walk under them
      colliders.push(1, g - 1, g + h, pn, k, ...pts);
    }
  }
  put('bPos', gb.P.out()); put('bNrm', gb.N.out()); put('bCol', gb.C.out()); put('bWall', gb.W.out()); put('bInfo', gb.I.out()); put('bBase', gb.B.out());
  { const c = splitCells(out.bPos, gridKey(out.bPos, 125)); put('bIdx', c.index); put('bCells', c.cells); }
  put('bR', new Float32Array(ranges));
  put('col', new Float32Array(colliders));

  // ---------------- water: a 1 m map of how far each water cell is from the shore, in decimetres
  // (0: dry, 255: 25.5 m or more). The game uses it for swimming; the ground shader for shallow water.
  let aq: Uint8Array | undefined;
  const shoreDist = (x: number, z: number) => {
    if (!aq) return 0; const i = Math.floor(x - TX0), j = Math.floor(z - TZ0);
    return i < 0 || j < 0 || i >= 500 || j >= 500 ? 0 : aq[j * 500 + i] / 10;
  };
  {
    const a = A.lc_water as Int16Array;
    if (a && a.length) {
      const NW = 500, mask = new Uint8Array(NW * NW);
      for (let i = 0; i < a.length; i += 6) {
        const ax = cx + a[i] / 10 - TX0, az = cz + a[i + 1] / 10 - TZ0, bx = cx + a[i + 2] / 10 - TX0, bz = cz + a[i + 3] / 10 - TZ0, qx = cx + a[i + 4] / 10 - TX0, qz = cz + a[i + 5] / 10 - TZ0;
        const d = (bx - ax) * (qz - az) - (bz - az) * (qx - ax); if (Math.abs(d) < 1e-9) continue;
        const i0 = Math.max(0, Math.floor(Math.min(ax, bx, qx))), i1 = Math.min(NW - 1, Math.floor(Math.max(ax, bx, qx)));
        const j0 = Math.max(0, Math.floor(Math.min(az, bz, qz))), j1 = Math.min(NW - 1, Math.floor(Math.max(az, bz, qz)));
        for (let j = j0; j <= j1; j++) for (let ii = i0; ii <= i1; ii++) {
          const x = ii + 0.5, z = j + 0.5;
          const u = ((bx - x) * (qz - z) - (bz - z) * (qx - x)) / d, v = ((qx - x) * (az - z) - (qz - z) * (ax - x)) / d;
          if (u >= -1e-6 && v >= -1e-6 && u + v <= 1 + 1e-6) mask[j * NW + ii] = 1;
        }
      }
      // two-pass chamfer distance to the nearest dry cell in the tile (past the tile edge the water goes on)
      const D = new Float32Array(NW * NW); for (let k = 0; k < D.length; k++) D[k] = mask[k] ? 1e6 : 0;
      const R2 = Math.SQRT2;
      for (let j = 0; j < NW; j++) for (let i = 0; i < NW; i++) {
        const k = j * NW + i; if (!D[k]) continue; let v = D[k];
        if (i > 0) v = Math.min(v, D[k - 1] + 1);
        if (j > 0) { v = Math.min(v, D[k - NW] + 1); if (i > 0) v = Math.min(v, D[k - NW - 1] + R2); if (i < NW - 1) v = Math.min(v, D[k - NW + 1] + R2); }
        D[k] = v;
      }
      for (let j = NW - 1; j >= 0; j--) for (let i = NW - 1; i >= 0; i--) {
        const k = j * NW + i; if (!D[k]) continue; let v = D[k];
        if (i < NW - 1) v = Math.min(v, D[k + 1] + 1);
        if (j < NW - 1) { v = Math.min(v, D[k + NW] + 1); if (i < NW - 1) v = Math.min(v, D[k + NW + 1] + R2); if (i > 0) v = Math.min(v, D[k + NW - 1] + R2); }
        D[k] = v;
      }
      aq = new Uint8Array(NW * NW);
      for (let k = 0; k < D.length; k++) if (mask[k]) aq[k] = Math.max(1, Math.min(255, Math.round(D[k] * 10)));
    }
  }

  // ---------------- ground layers
  {
    const tris: number[][][] = [], ys: number[] = [], kinds: number[] = [];
    for (const key in LC_KIND) {
      const a = A[key] as Int16Array; if (!a) continue;
      for (let i = 0; i < a.length; i += 6) {
        tris.push([[cx + a[i] / 10, cz + a[i + 1] / 10], [cx + a[i + 2] / 10, cz + a[i + 3] / 10], [cx + a[i + 4] / 10, cz + a[i + 5] / 10]]);
        ys.push(LC_Y[key]); kinds.push(LC_KIND[key]);
      }
    }
    const lot = A.lot as Int16Array;
    if (lot) for (let i = 0; i < lot.length; i += 7) {
      const k = lot[i];
      tris.push([[cx + lot[i + 1] / 10, cz + lot[i + 2] / 10], [cx + lot[i + 3] / 10, cz + lot[i + 4] / 10], [cx + lot[i + 5] / 10, cz + lot[i + 6] / 10]]);
      ys.push(k === 15 || k === 17 || k === 18 ? 0.045 : 0.055); kinds.push(k);
    }
    const band = frontWalks(tris, kinds, foots);
    for (const q of band.tris) { tris.push(q); ys.push(LC_Y.lc_walk); kinds.push(LC_KIND.lc_walk); }
    // where the raised sidewalks are, on a half-metre grid, so people standing on them are drawn on top
    // of the kerb-height paving instead of sunk into it (the physics ground is the street level)
    {
      let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; const W: number[][][] = [];
      tris.forEach((t, n) => { if (kinds[n] !== LC_KIND.lc_walk) return; W.push(t); for (const q of t) { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); z0 = Math.min(z0, q[1]); z1 = Math.max(z1, q[1]); } });
      if (W.length) {
        const RS = 0.5, w = Math.ceil((x1 - x0) / RS) + 1, h = Math.ceil((z1 - z0) / RS) + 1; const bits = new Uint8Array(Math.ceil((w * h) / 8));
        for (const t of W) {
          const [a, b, c] = t; const d = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]); if (Math.abs(d) < 1e-6) continue;
          const i0 = Math.max(0, Math.floor((Math.min(a[0], b[0], c[0]) - x0) / RS)), i1 = Math.min(w - 1, Math.ceil((Math.max(a[0], b[0], c[0]) - x0) / RS));
          const j0 = Math.max(0, Math.floor((Math.min(a[1], b[1], c[1]) - z0) / RS)), j1 = Math.min(h - 1, Math.ceil((Math.max(a[1], b[1], c[1]) - z0) / RS));
          for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
            const x = x0 + (i + 0.5) * RS, z = z0 + (j + 0.5) * RS;
            const u = ((b[0] - x) * (c[1] - z) - (b[1] - z) * (c[0] - x)) / d, v = ((c[0] - x) * (a[1] - z) - (c[1] - z) * (a[0] - x)) / d;
            if (u < -0.02 || v < -0.02 || u + v > 1.02) continue;
            const k = j * w + i; bits[k >> 3] |= 1 << (k & 7);
          }
        }
        put('wOrg', new Float32Array([x0, z0, w, h])); out.wBits = bits; tr.push(bits.buffer);
      }
    }
    const P = new FB(200000), N = new FB(200000), K = new FB(70000), DK = new FB(4096);
    const wet = (x: number, z: number) => shoreDist(x, z) > 0;
    drape(tris, ys, kinds, P, N, K, { lift: LF, boxes: tb.map((b) => b.box), shallow: aq ? (x, z) => 1 - Math.min(1, shoreDist(x, z) / 7) : undefined, wet: aq ? wet : undefined, deck: DK });
    put('dPos', DK.out());
    for (const b of tb) bridgeSides(b, tris, kinds, P, N, K, bridgeWalls, TX0, TZ0, HL, wet);
    // curbs: vertical strips between road and sidewalk, both faces
    const c0 = A.curb as Int16Array;
    const c = new Float32Array((c0 ? c0.length : 0) + band.curbs.length);
    if (c0) for (let i = 0; i < c0.length; i += 2) { c[i] = c0[i] / 10; c[i + 1] = c0[i + 1] / 10; }
    for (let i = 0; i < band.curbs.length; i += 2) { c[(c0 ? c0.length : 0) + i] = band.curbs[i] - cx; c[(c0 ? c0.length : 0) + i + 1] = band.curbs[i + 1] - cz; }
    if (c.length) for (let i = 0; i < c.length; i += 4) {
      const X0 = cx + c[i], Z0 = cz + c[i + 1], X1 = cx + c[i + 2], Z1 = cz + c[i + 3]; const L = hyp(X1 - X0, Z1 - Z0); if (L < 0.05) continue;
      const ns = Math.max(1, Math.ceil(L / 2.5)); const nx = -(Z1 - Z0) / L, nz = (X1 - X0) / L;
      for (let s = 0; s < ns; s++) {
        const xa = lerp(X0, X1, s / ns), za = lerp(Z0, Z1, s / ns), xb = lerp(X0, X1, (s + 1) / ns), zb = lerp(Z0, Z1, (s + 1) / ns);
        const ga = HL(xa, za), gbb = HL(xb, zb);
        for (const sg of [1, -1]) {
          const a = [xa, ga + 0.02, za], b = [xb, gbb + 0.02, zb], cc = [xb, gbb + 0.165, zb], d = [xa, ga + 0.165, za];
          const V = sg > 0 ? [a, b, cc, a, cc, d] : [b, a, d, b, d, cc];
          for (const v of V) { P.push(v[0], v[1], v[2]); N.push(nx * sg, 0, nz * sg); K.push(13); }
        }
        // rounded top edge strip
        const a2 = [xa, ga + 0.165, za], b2 = [xb, gbb + 0.165, zb];
        for (const v of [a2, b2, [xb - nx * 0.15, gbb + 0.165, zb - nz * 0.15], a2, [xb - nx * 0.15, gbb + 0.165, zb - nz * 0.15], [xa - nx * 0.15, ga + 0.165, za - nz * 0.15]]) { P.push(v[0], v[1], v[2]); N.push(0, 1, 0); K.push(13); }
      }
    }
    put('gPos', P.out()); put('gNrm', N.out()); put('gKind', K.out());
    // snow banks the ploughs leave along the kerbs (shown only when it snows)
    const sn: number[] = [];
    if (c.length) for (let i = 0; i < c.length; i += 4) {
      const X0 = cx + c[i], Z0 = cz + c[i + 1], X1 = cx + c[i + 2], Z1 = cz + c[i + 3]; const L = hyp(X1 - X0, Z1 - Z0); if (L < 1.5) continue;
      const rot = Math.atan2(X1 - X0, Z1 - Z0);
      for (let s = 0.8 + hash(X0 * 0.7 + Z0) * 1.5; s < L - 0.6; s += 2.2 + hash(X0 + s * 1.3 + Z0 * 0.3) * 1.6) {
        if (hash(X0 * 1.9 + Z0 * 0.7 + s) < 0.12) continue;
        const x = X0 + ((X1 - X0) * s) / L, z = Z0 + ((Z1 - Z0) * s) / L;
        sn.push(x, HL(x, z) + 0.02, z, rot + (hash(x + z) - 0.5) * 0.25, 0.85 + hash(x * 2.3 + z) * 0.75, 0);
      }
    }
    put('iSnow', new Float32Array(sn));
  }

  // ---------------- road markings
  {
    const mk = A.mk as Int16Array; const P = new FB(60000), N = new FB(60000), C = new FB(60000);
    if (mk) for (let i = 0; i < mk.length; i += 5) {
      const X0 = cx + mk[i] / 10, Z0 = cz + mk[i + 1] / 10, X1 = cx + mk[i + 2] / 10, Z1 = cz + mk[i + 3] / 10, t = mk[i + 4];
      const dx = X1 - X0, dz = Z1 - Z0, L = hyp(dx, dz); if (L < 0.05) continue;
      const w = MKW[t] / 2, nx = (-dz / L) * w, nz = (dx / L) * w, y = 0.058; const ns = Math.max(1, Math.ceil(L / 2)); const col = MKC[t];
      for (let s = 0; s < ns; s++) {
        const x0 = X0 + (dx * s) / ns, z0 = Z0 + (dz * s) / ns, x1 = X0 + (dx * (s + 1)) / ns, z1 = Z0 + (dz * (s + 1)) / ns;
        // on a deck the surface is cut into flat pieces, so markings sit a little higher to stay on top of it
        const Q = (x: number, z: number) => { const l = LF ? LF(x, z) : 0; return [x, y + T.height(x, z) + l + (l > 0.01 ? 0.07 : 0), z]; };
        let a = Q(x0 + nx, z0 + nz), b = Q(x1 + nx, z1 + nz), cc = Q(x1 - nx, z1 - nz), d = Q(x0 - nx, z0 - nz);
        if ((b[0] - a[0]) * (cc[2] - a[2]) - (b[2] - a[2]) * (cc[0] - a[0]) > 0) { [a, b, cc, d] = [a, d, cc, b]; }
        T.normal((x0 + x1) / 2, (z0 + z1) / 2, NV);
        for (const v of [a, b, cc, a, cc, d]) { P.push(v[0], v[1], v[2]); N.push(NV[0], NV[1], NV[2]); C.push(col[0], col[1], col[2]); }
      }
    }
    put('mPos', P.out()); put('mNrm', N.out()); put('mCol', C.out());
  }

  // ---------------- fences, hedges and walls (kind: 1 boards, 2 pickets, 3 fieldstone, 4 hedge, 5 chain link, 6 iron)
  {
    const f = A.fence as Int16Array; const FH = [0, 1.8, 1.0, 0.75, 1.3, 1.2, 1.2];
    const P = new FB(60000), N = new FB(60000), U = new FB(40000), K = new FB(20000); const segs: number[] = [];
    if (f) for (let i = 0; i < f.length; i += 5) {
      const k = f[i], X0 = cx + f[i + 1] / 10, Z0 = cz + f[i + 2] / 10, X1 = cx + f[i + 3] / 10, Z1 = cz + f[i + 4] / 10; const L = hyp(X1 - X0, Z1 - Z0); if (L < 0.1 || k < 1 || k > 6) continue;
      // hand-built lots are laid out in homes.ts, so no guessed lot fences cut across their front yards
      if (m.homes.some((hh) => hyp(hh[0] - (X0 + X1) / 2, hh[1] - (Z0 + Z1) / 2) < 30)) continue;
      const hgt = FH[k] * (0.9 + 0.2 * hash(X0 * 0.13 + Z0)); const th = k === 3 ? 0.45 : k === 4 ? 0.8 : 0.06; const nx = -(Z1 - Z0) / L, nz = (X1 - X0) / L;
      const ns = Math.max(1, Math.ceil(L / 3)); let u = 0;
      for (let s = 0; s < ns; s++) {
        const xa = lerp(X0, X1, s / ns), za = lerp(Z0, Z1, s / ns), xb = lerp(X0, X1, (s + 1) / ns), zb = lerp(Z0, Z1, (s + 1) / ns); const ga = T.height(xa, za) - 0.05, gB = T.height(xb, zb) - 0.05; const ls = L / ns;
        for (const sg of [1, -1]) {
          const ox = nx * th * 0.5 * sg, oz = nz * th * 0.5 * sg;
          const a = [xa + ox, ga, za + oz], b = [xb + ox, gB, zb + oz], c = [xb + ox, gB + hgt, zb + oz], d = [xa + ox, ga + hgt, za + oz];
          const V = sg > 0 ? [a, b, c, a, c, d] : [b, a, d, b, d, c]; const UV = sg > 0 ? [[u, 0], [u + ls, 0], [u + ls, hgt], [u, 0], [u + ls, hgt], [u, hgt]] : [[u + ls, 0], [u, 0], [u, hgt], [u + ls, 0], [u, hgt], [u + ls, hgt]];
          V.forEach((v, q) => { P.push(v[0], v[1], v[2]); N.push(nx * sg, 0, nz * sg); U.push(UV[q][0], UV[q][1]); K.push(k); });
        }
        if (th > 0.2) { // top of walls and hedges
          const a = [xa + nx * th / 2, ga + hgt, za + nz * th / 2], b = [xb + nx * th / 2, gB + hgt, zb + nz * th / 2], c = [xb - nx * th / 2, gB + hgt, zb - nz * th / 2], d = [xa - nx * th / 2, ga + hgt, za - nz * th / 2];
          for (const v of [a, c, b, a, d, c]) { P.push(v[0], v[1], v[2]); N.push(0, 1, 0); U.push(v[0], v[2]); K.push(k); }
        }
        u += ls;
      }
      if (k !== 4 && L > 0.5) segs.push(X0, Z0, X1, Z1, T.height(X0, Z0), hgt);
    }
    put('fPos', P.out()); put('fNrm', N.out()); put('fUv', U.out()); put('fKind', K.out()); put('fCol', new Float32Array(segs.concat(bridgeWalls)));
  }

  // ---------------- instances: [x, y, z, rot, scale, kind]
  const inst = (name: string, stride: number, f: (a: Int16Array, i: number) => number[]) => {
    const a = A[name] as Int16Array; if (!a) return new Float32Array(0);
    const o = new Float32Array((a.length / stride) * 6); let k = 0;
    for (let i = 0; i < a.length; i += stride) { const r = f(a, i); o.set(r, k); k += 6; }
    return o;
  };
  put('iTree', inst('tree', 4, (a, i) => { const x = cx + a[i] / 10, z = cz + a[i + 1] / 10; return [x, HL(x, z), z, hash(x * 3.1 + z) * 6.28, a[i + 2] / 100, a[i + 3]]; }));
  put('iLamp', inst('lamp', 3, (a, i) => { const x = cx + a[i] / 10, z = cz + a[i + 1] / 10; return [x, HL(x, z) + 0.16, z, a[i + 2] / 1000, 1, 0]; }));
  put('iSig', inst('sig', 4, (a, i) => { const x = cx + a[i] / 10, z = cz + a[i + 1] / 10; return [x, HL(x, z) + 0.16, z, a[i + 2] / 1000, a[i + 3] / 10, 0]; }));
  put('iCar', inst('car', 4, (a, i) => { const x = cx + a[i] / 10, z = cz + a[i + 1] / 10; return [x, HL(x, z), z, a[i + 2] / 1000, 1, a[i + 3]]; }));
  put('iProp', inst('prop', 4, (a, i) => { const x = cx + a[i] / 10, z = cz + a[i + 1] / 10; return [x, HL(x, z), z, a[i + 2] / 1000, 1, a[i + 3]]; }));
  if (aq) { out.aq = aq; out.aqOrg = [TX0, TZ0, 500]; tr.push(aq.buffer); }
  return { out, tr };
}


// ---- bridge sides: a parapet along each edge of the deck and a face down to the water, where the deck
// stands clear of the ground. The deck edge is found from the paved surfaces actually laid there.
function pushQuad(P: FB, N: FB, K: FB, a: number[], b: number[], c: number[], d: number[], n: number[], k: number) {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
  const V = cx * n[0] + cy * n[1] + cz * n[2] >= 0 ? [a, b, c, a, c, d] : [a, c, b, a, d, c];
  for (const v of V) { P.push(v[0], v[1], v[2]); N.push(n[0], n[1], n[2]); K.push(k); }
}
function bridgeSides(b: Bridge, tris: number[][][], kinds: number[], P: FB, N: FB, K: FB, walls: number[], tx0: number, tz0: number, HL: (x: number, z: number) => number, wet: (x: number, z: number) => boolean) {
  const R = 0.5, [bx0, bz0, bx1, bz1] = b.box; const w = Math.ceil((bx1 - bx0) / R), h = Math.ceil((bz1 - bz0) / R);
  if (w * h > 4e6) return;
  const bits = new Uint8Array(w * h);
  tris.forEach((t, n) => {
    const k = kinds[n]; if (!(k === 1 || k === 2 || k === 11 || k === 12 || k === 13 || k >= 15)) return;
    const [A, B, C] = t; const d = (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]); if (Math.abs(d) < 1e-9) return;
    const i0 = Math.max(0, Math.floor((Math.min(A[0], B[0], C[0]) - bx0) / R)), i1 = Math.min(w - 1, Math.floor((Math.max(A[0], B[0], C[0]) - bx0) / R));
    const j0 = Math.max(0, Math.floor((Math.min(A[1], B[1], C[1]) - bz0) / R)), j1 = Math.min(h - 1, Math.floor((Math.max(A[1], B[1], C[1]) - bz0) / R));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = bx0 + (i + 0.5) * R, z = bz0 + (j + 0.5) * R;
      const u = ((B[0] - x) * (C[1] - z) - (B[1] - z) * (C[0] - x)) / d, v = ((C[0] - x) * (A[1] - z) - (C[1] - z) * (A[0] - x)) / d;
      if (u >= 0 && v >= 0 && u + v <= 1) bits[j * w + i] = 1;
    }
  });
  const covered = (x: number, z: number) => { const i = Math.floor((x - bx0) / R), j = Math.floor((z - bz0) / R); return i >= 0 && j >= 0 && i < w && j < h && bits[j * w + i] === 1; };
  // stations every 2 m along the centreline
  type St = { s: number; H: number; x: number; z: number; nx: number; nz: number; e: number[] };
  const st: St[] = [];
  const span = b.s1 - b.s0, nA = Math.max(1, Math.ceil(span / 22));
  for (let s = 0; s <= b.len + 0.01; s += s > b.s0 - 2 && s < b.s1 + 2 ? 0.5 : 2) {
    let i = 1; while (i < b.cum.length - 1 && b.cum[i] < s) i++;
    const [ax, az] = b.pts[i - 1], [qx, qz] = b.pts[i]; const L = Math.hypot(qx - ax, qz - az) || 1; const t = Math.max(0, Math.min(1, (s - b.cum[i - 1]) / L));
    const x = ax + (qx - ax) * t, z = az + (qz - az) * t, nx = -(qz - az) / L, nz = (qx - ax) / L;
    const e = [1, -1].map((side) => {
      let last = -1;
      for (let d = 0; d <= b.half; d += 0.25) {
        if (covered(x + nx * d * side, z + nz * d * side)) last = d; else if (last >= 0 && d - last > 1.2) break;
      }
      return Math.min(b.half, last >= 0 ? last + 0.25 : b.hw + 1.5);
    });
    st.push({ s, H: Bridges.profile(b, s), x, z, nx, nz, e });
  }
  for (let i = 1; i + 1 < st.length; i++) for (const q of [0, 1]) st[i].e[q] = (st[i - 1].e[q] + 2 * st[i].e[q] + st[i + 1].e[q]) / 4;
  // like the Olmsted bridges over the Muddy River: stone walls, a granite coping, and the span carried on
  // one arch (or a row of them on a long span) springing from the water
  const k = 19, COPE = 18, PH = 1.0, TH = 0.3;
  const archBottom = (s: number, x: number, z: number, deck: number) => {
    if (s <= b.s0 || s >= b.s1 || !wet(x, z)) return null;
    const L = span / nA, t = ((s - b.s0) % L) / L, w = T.height(x, z) - 0.3, crown = deck - 0.85;
    return w + Math.max(0, crown - w) * Math.sqrt(Math.max(0, 1 - (2 * t - 1) ** 2));
  };
  for (let i = 1; i < st.length; i++) {
    const a = st[i - 1], c = st[i]; if (Math.min(a.H, c.H) < 0.3) continue;
    const mx = (a.x + c.x) / 2, mz = (a.z + c.z) / 2; if (mx < tx0 || mx >= tx0 + 500 || mz < tz0 || mz >= tz0 + 500) continue; // each piece is built by one tile
    [1, -1].forEach((side, q) => {
      const ox = ((a.nx + c.nx) / 2) * side, oz = ((a.nz + c.nz) / 2) * side;
      const pa = [a.x + a.nx * a.e[q] * side, a.z + a.nz * a.e[q] * side], pc = [c.x + c.nx * c.e[q] * side, c.z + c.nz * c.e[q] * side];
      const ya = HL(pa[0] - ox * 0.2, pa[1] - oz * 0.2), yc = HL(pc[0] - ox * 0.2, pc[1] - oz * 0.2);
      // over the water the face is just the deck's edge, so the span stays open underneath; on the banks it
      // goes down to the ground as a retaining wall
      const ba = archBottom(a.s, pa[0], pa[1], ya), bc = archBottom(c.s, pc[0], pc[1], yc);
      const ga = ba ?? T.height(pa[0], pa[1]) - 0.4, gc = bc ?? T.height(pc[0], pc[1]) - 0.4;
      const ia = [pa[0] - ox * TH, pa[1] - oz * TH], ic = [pc[0] - ox * TH, pc[1] - oz * TH];
      // outside face, from its foot up to the top of the parapet
      pushQuad(P, N, K, [pa[0], ga, pa[1]], [pc[0], gc, pc[1]], [pc[0], yc + PH, pc[1]], [pa[0], ya + PH, pa[1]], [ox, 0, oz], k);
      // inside face and top of the parapet
      pushQuad(P, N, K, [ia[0], ya - 0.05, ia[1]], [ic[0], yc - 0.05, ic[1]], [ic[0], yc + PH, ic[1]], [ia[0], ya + PH, ia[1]], [-ox, 0, -oz], k);
      pushQuad(P, N, K, [pa[0] + ox * 0.06, ya + PH, pa[1] + oz * 0.06], [pc[0] + ox * 0.06, yc + PH, pc[1] + oz * 0.06], [ic[0] - ox * 0.06, yc + PH, ic[1] - oz * 0.06], [ia[0] - ox * 0.06, ya + PH, ia[1] - oz * 0.06], [0, 1, 0], COPE);
      // collider in the middle of the parapet
      walls.push(pa[0] - ox * TH / 2, pa[1] - oz * TH / 2, pc[0] - ox * TH / 2, pc[1] - oz * TH / 2, Math.min(ya, yc) - 0.2, PH + 0.2 + Math.abs(ya - yc));
    });
  }
  for (let i = 1; i < st.length; i++) {
    const a = st[i - 1], c = st[i]; const mx = (a.x + c.x) / 2, mz = (a.z + c.z) / 2; if (mx < tx0 || mx >= tx0 + 500 || mz < tz0 || mz >= tz0 + 500) continue;
    const E = (q: St, side: number, e: number) => [q.x + q.nx * e * side, q.z + q.nz * e * side];
    const la = E(a, 1, a.e[0] - TH), ra = E(a, -1, a.e[1] - TH), lc = E(c, 1, c.e[0] - TH), rc = E(c, -1, c.e[1] - TH);
    const yA = archBottom(a.s, a.x, a.z, HL(a.x, a.z)), yC = archBottom(c.s, c.x, c.z, HL(c.x, c.z)); if (yA === null || yC === null) continue;
    pushQuad(P, N, K, [la[0], yA, la[1]], [ra[0], yA, ra[1]], [rc[0], yC, rc[1]], [lc[0], yC, lc[1]], [0, -1, 0], k);
  }
  // piers between the arches of a long span: a stone wall across the deck's width, from the riverbed up to the deck
  const np = nA;
  if (nA > 1) for (let n = 1; n < np; n++) {
    const s = b.s0 + (span * n) / np; let a = st[0]; for (const q of st) if (Math.abs(q.s - s) < Math.abs(a.s - s)) a = q;
    if (a.x < tx0 || a.x >= tx0 + 500 || a.z < tz0 || a.z >= tz0 + 500) continue;
    const tx = a.nz, tz = -a.nx; const e0 = a.e[0] - TH, e1 = a.e[1] - TH, w2 = 0.9; // along the street: tx, tz
    const top = HL(a.x, a.z) - 0.55, bot = T.height(a.x, a.z) - 1.5;
    const c = (d: number, f: number) => [a.x + a.nx * d + tx * f, a.z + a.nz * d + tz * f];
    const A = c(e0, -w2), B = c(-e1, -w2), C = c(-e1, w2), D = c(e0, w2);
    const q = (p: number[], y: number) => [p[0], y, p[1]];
    pushQuad(P, N, K, q(A, bot), q(B, bot), q(B, top), q(A, top), [-tx, 0, -tz], k);
    pushQuad(P, N, K, q(C, bot), q(D, bot), q(D, top), q(C, top), [tx, 0, tz], k);
    pushQuad(P, N, K, q(D, bot), q(A, bot), q(A, top), q(D, top), [a.nx, 0, a.nz], k);
    pushQuad(P, N, K, q(B, bot), q(C, bot), q(C, top), q(B, top), [-a.nx, 0, -a.nz], k);
    walls.push(c(e0, 0)[0], c(e0, 0)[1], c(-e1, 0)[0], c(-e1, 0)[1], bot, top - bot);
  }
}

// ---- real 3D facade detail for the zone around the start: window surrounds, sills, lintels and storefront frames.
// Placement mirrors the FACADE shader's window grid so the frames sit around the painted glass.
const WHITE_TRIM = srgb(0xeeece6), STONE_TRIM = srgb(0xc9c1b1), DARK_METAL = srgb(0x22252a);
function wallDetail(gb: GB, p: number[], tx: number, tz: number, nx: number, nz: number, L: number, st: number, nfl: number, top: number, flags: number, seed: number, fc: number[]) {
  if (st === 6 || st > 8 || L < 1.6 || (st === 7 && top >= 26)) return;
  if (st === 7) st = 4;
  const street = (flags & 1) === 1;
  const brick = st === 0 || st === 4 || (st === 5 && fc[0] > fc[2] * 1.25) || (st === 8 && fc[0] > fc[2] * 1.3);
  let F = st === 5 ? 4.2 : st === 4 ? 3.4 : st === 8 ? 3.3 : 3.05; if (nfl > 0.5 && top > 2) F = Math.min(4.6, Math.max(2.6, top / nfl));
  const sp = st === 1 ? 2.4 : st === 2 ? 2.6 : st === 3 ? 2.8 : st === 5 ? 3.6 : st === 4 ? 3.1 : st === 8 ? 3.0 : 2.8;
  const n = Math.max(1, Math.floor(L / sp + 0.001)), cw = L / n;
  const wx = st === 5 ? 0.5 : st === 1 ? 0.42 : 0.46, w0 = 0.3, w1 = st === 5 ? 0.86 : 0.8;
  const trim = brick ? STONE_TRIM : WHITE_TRIM; const info = [11, 0, seed, 0];
  // box in wall space: u along the wall, y up, o out from the wall face
  const B = (u0: number, u1: number, y0: number, y1: number, o0: number, o1: number, col: number[]) => {
    const P = (u: number, y: number, o: number) => [p[0] + tx * u + nx * o, y, p[1] + tz * u + nz * o];
    const a = P(u0, y0, o1), b = P(u1, y0, o1), c = P(u1, y1, o1), d = P(u0, y1, o1);
    gb.quad(a, b, c, d, [nx, 0, nz], col, info); // front
    gb.quad(d, c, P(u1, y1, o0), P(u0, y1, o0), [0, 1, 0], col, info); // top
    gb.quad(P(u0, y0, o0), P(u1, y0, o0), b, a, [0, -1, 0], col, info); // bottom
    gb.quad(P(u0, y0, o0), a, d, P(u0, y1, o0), [-tx, 0, -tz], col, info); // side
    gb.quad(b, P(u1, y0, o0), P(u1, y1, o0), c, [tx, 0, tz], col, info);
  };
  const shop = st === 4 && street;
  for (let fi = 0; fi * F < top; fi++) {
    const y0 = fi * F + w0 * F, y1 = fi * F + w1 * F;
    if (y0 < 0.8 || y1 > top - 0.55) continue;
    if (shop && y0 < 4.4) continue;
    for (let c = 0; c < n; c++) {
      const uc = (c + 0.5) * cw, hw = (wx * cw) / 2, u0 = uc - hw, u1 = uc + hw;
      const f = 0.075;
      B(u0 - f, u0 + 0.01, y0, y1, -0.02, 0.06, trim); B(u1 - 0.01, u1 + f, y0, y1, -0.02, 0.06, trim); // jambs
      if (brick) { B(u0 - 0.16, u1 + 0.16, y1, y1 + 0.24, -0.02, 0.07, STONE_TRIM); } // stone lintel
      else { B(u0 - f - 0.03, u1 + f + 0.03, y1, y1 + 0.16, -0.02, 0.1, trim); B(u0 - f - 0.06, u1 + f + 0.06, y1 + 0.16, y1 + 0.2, -0.02, 0.14, trim); } // head casing + cap
      B(u0 - f - 0.06, u1 + f + 0.06, y0 - 0.07, y0, -0.02, 0.15, trim); // sill
      B(u0, u1, (y0 + y1) / 2 - 0.02, (y0 + y1) / 2 + 0.02, -0.02, 0.025, trim); // meeting rail
    }
  }
  if (shop) { // storefront: mullions, transom bar, bulkhead, sign-band ledges, pilasters at the ends
    for (let u = 0; u <= L + 0.01; u += 3.2) { const uu = Math.min(u, L); B(uu - 0.06, uu + 0.06, 0.05, 3.2, -0.02, 0.09, DARK_METAL); }
    B(0, L, 2.75, 2.85, -0.02, 0.08, DARK_METAL); B(0, L, 0.05, 0.55, -0.02, 0.06, DARK_METAL);
    B(0, L, 3.15, 3.3, -0.02, 0.2, brick ? STONE_TRIM : trim); B(0, L, 4.2, 4.38, -0.02, 0.26, brick ? STONE_TRIM : trim);
    B(-0.02, 0.35, 0, 4.4, -0.02, 0.12, fc); B(L - 0.35, L + 0.02, 0, 4.4, -0.02, 0.12, fc);
  }
  if (brick && top > 6) { for (let fi = 1; fi * F < top - 1; fi++) if (!(shop && fi * F < 4.4)) B(0, L, fi * F - 0.06, fi * F + 0.04, -0.02, 0.045, STONE_TRIM); } // belt courses
}

self.onmessage = async (e: MessageEvent) => {
  const m = e.data;
  if (m.type === 'init') {
    BASE = m.base; T = Terrain.fromBuffer(m.terrain); BR = Bridges.from(m.bridges); (self as any).postMessage({ type: 'ready' }); return;
  }
  if (m.type === 'tile') {
    try {
      const buf = await (await fetch(BASE + 'tiles/' + m.file)).arrayBuffer();
      const { header, arrays } = unpack(buf);
      const { out, tr } = buildTile(m, arrays, header);
      out.type = 'tile';
      (self as any).postMessage(out, tr);
    } catch (err) {
      (self as any).postMessage({ type: 'error', id: m.id, error: String(err) });
    }
  }
};
