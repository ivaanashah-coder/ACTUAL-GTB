// The edge of the map: traces the outline of the area that has city data, finds where streets cross it,
// and makes the city carry on beyond it. Writes:
//   public/world/edge.json     outline (closed polygon), road exits (where to put road blocks) and the
//                              streets carried on past the edge
//   public/world/backdrop.bin  buildings in a band outside the outline, in the same format as far.bin
// Run again after rebuilding the world tiles:  node scripts/edge.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const W = join(root, 'public', 'world');
const world = JSON.parse(readFileSync(join(W, 'world.json'), 'utf8'));
const streets = JSON.parse(readFileSync(join(W, 'streets.json'), 'utf8'));

// ---- GTB3 reader / writer (src/core/binfmt.ts, pipeline/gtb_pipeline/binfmt.py)
const CTOR = { int16: Int16Array, int32: Int32Array, uint32: Uint32Array, uint16: Uint16Array, float32: Float32Array, uint8: Uint8Array };
function unpack(b) {
  const buf = b.buffer.slice(b.byteOffset, b.byteOffset + b.length); const dv = new DataView(buf);
  const hl = dv.getUint32(4, true); const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, hl)));
  const arrays = {}; for (const [k, [off, n, dt]] of Object.entries(header.arrays)) arrays[k] = new CTOR[dt](buf, 8 + hl + off, n);
  return { header, arrays };
}
function pack(header, arrays) {
  const names = { Int16Array: 'int16', Int32Array: 'int32', Uint32Array: 'uint32', Uint16Array: 'uint16', Float32Array: 'float32', Uint8Array: 'uint8' };
  let off = 0; const meta = {}; const parts = [];
  for (const [k, a] of Object.entries(arrays)) { const pad = (8 - (off % 8)) % 8; off += pad; parts.push([pad, a]); meta[k] = [off, a.length, names[a.constructor.name]]; off += a.byteLength; }
  const hj = new TextEncoder().encode(JSON.stringify({ ...header, arrays: meta })); const hp = (8 - ((8 + hj.length) % 8)) % 8;
  const out = new Uint8Array(8 + hj.length + hp + off); const dv = new DataView(out.buffer);
  dv.setUint32(0, 0x33425447, true); dv.setUint32(4, hj.length + hp, true); out.set(hj, 8); out.fill(32, 8 + hj.length, 8 + hj.length + hp);
  let p = 8 + hj.length + hp; for (const [pad, a] of parts) { p += pad; out.set(new Uint8Array(a.buffer, a.byteOffset, a.byteLength), p); p += a.byteLength; }
  return out;
}

// ---- terrain heights (same sampling as src/world/terrain.ts)
const TER = (() => {
  const { header, arrays } = unpack(readFileSync(join(W, world.terrain)));
  const blocks = header.blocks.map((b) => { const raw = arrays[b.a]; const h = new Float32Array(raw.length); for (let i = 0; i < raw.length; i++) h[i] = b.base + raw[i] * header.unit; return { ...b, h }; });
  return (x, z) => {
    const b = blocks.find((b) => x >= b.x0 && z >= b.z0 && x < b.x0 + (b.w - 1) * b.step && z < b.z0 + (b.n - 1) * b.step);
    if (!b) return blocks[blocks.length - 1].base; // past the terrain (as the game does)
    const fx = (x - b.x0) / b.step, fz = (z - b.z0) / b.step, i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, H = b.h, w = b.w;
    const h00 = H[j * w + i], h10 = H[j * w + i + 1], h01 = H[(j + 1) * w + i], h11 = H[(j + 1) * w + i + 1];
    return u >= v ? h00 + (h10 - h00) * u + (h11 - h10) * v : h00 + (h11 - h01) * u + (h01 - h00) * v;
  };
})();

// ---- 1. where the city is: a 10 m raster of buildings, streets and land cover
const C = 10, OX = -1000, OZ = -1000, NX = Math.ceil((world.bounds[2] + 2000) / C), NZ = Math.ceil((world.bounds[3] + 2000) / C);
const has = new Uint8Array(NX * NZ);
const mark = (x, z) => { const i = Math.floor((x - OX) / C), j = Math.floor((z - OZ) / C); if (i >= 0 && j >= 0 && i < NX && j < NZ) has[j * NX + i] = 1; };
const far = unpack(readFileSync(join(W, world.far)));
const fOff = far.header.offset ?? -200, fSc = far.header.scale ?? 0.25;
const B = [];
{
  const ring = far.arrays.ring, pt = far.arrays.pt, info = far.arrays.info, col = far.arrays.col;
  for (let b = 0; b < ring.length / 2; b++) {
    const ps = ring[b * 2], pn = ring[b * 2 + 1]; let cx = 0, cz = 0;
    for (let v = 0; v < pn; v++) { const x = pt[(ps + v) * 2] * fSc + fOff, z = pt[(ps + v) * 2 + 1] * fSc + fOff; mark(x, z); cx += x / pn; cz += z / pn; }
    B.push({ x: cx, z: cz, h: info[b * 4], rh: info[b * 4 + 3], fac: col[b * 3], rc: col[b * 3 + 1], sr: col[b * 3 + 2] });
  }
}
for (const e of streets.edges) for (let k = 3; k + 3 < e.length; k += 2) {
  const [ax, az, bx, bz] = [e[k], e[k + 1], e[k + 2], e[k + 3]]; const L = Math.hypot(bx - ax, bz - az);
  for (let s = 0; s <= L; s += 5) mark(ax + ((bx - ax) * s) / (L || 1), az + ((bz - az) * s) / (L || 1));
}
for (const t of world.tiles) {
  const { arrays } = unpack(readFileSync(join(W, 'tiles', t.f)));
  for (const [k, a] of Object.entries(arrays)) {
    if (!k.startsWith('lc_')) continue;
    for (let i = 0; i < a.length; i += 6) {
      const xs = [a[i], a[i + 2], a[i + 4]].map((v) => t.cx + v / 10), zs = [a[i + 1], a[i + 3], a[i + 5]].map((v) => t.cz + v / 10);
      const d = (xs[1] - xs[0]) * (zs[2] - zs[0]) - (zs[1] - zs[0]) * (xs[2] - xs[0]); if (Math.abs(d) < 1e-6) continue;
      for (let z = Math.floor(Math.min(...zs) / C) * C + C / 2; z <= Math.max(...zs); z += C) for (let x = Math.floor(Math.min(...xs) / C) * C + C / 2; x <= Math.max(...xs); x += C) {
        const u = ((xs[1] - x) * (zs[2] - z) - (zs[1] - z) * (xs[2] - x)) / d, v = ((xs[2] - x) * (zs[0] - z) - (zs[2] - z) * (xs[0] - x)) / d;
        if (u >= 0 && v >= 0 && u + v <= 1) mark(x, z);
      }
      for (let q = 0; q < 3; q++) mark(xs[q], zs[q]);
    }
  }
}

// ---- 2. close the gaps: grow 80 m, fill the holes, shrink back 70 m (ends 10 m outside the data)
function dist(src) { // chamfer distance (metres) to the nearest set cell
  const D = new Float32Array(NX * NZ); for (let k = 0; k < D.length; k++) D[k] = src[k] ? 0 : 1e9;
  const R2 = Math.SQRT2 * C;
  for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) { const k = j * NX + i; let v = D[k]; if (!v) continue;
    if (i) v = Math.min(v, D[k - 1] + C); if (j) { v = Math.min(v, D[k - NX] + C); if (i) v = Math.min(v, D[k - NX - 1] + R2); if (i < NX - 1) v = Math.min(v, D[k - NX + 1] + R2); } D[k] = v; }
  for (let j = NZ - 1; j >= 0; j--) for (let i = NX - 1; i >= 0; i--) { const k = j * NX + i; let v = D[k]; if (!v) continue;
    if (i < NX - 1) v = Math.min(v, D[k + 1] + C); if (j < NZ - 1) { v = Math.min(v, D[k + NX] + C); if (i < NX - 1) v = Math.min(v, D[k + NX + 1] + R2); if (i) v = Math.min(v, D[k + NX - 1] + R2); } D[k] = v; }
  return D;
}
let D = dist(has); const grown = new Uint8Array(NX * NZ); for (let k = 0; k < grown.length; k++) grown[k] = D[k] <= 80 ? 1 : 0;
{ // fill holes: everything not reachable from the border is inside
  const out = new Uint8Array(NX * NZ); const st = [0]; out[0] = 1;
  while (st.length) { const k = st.pop(), i = k % NX, j = (k / NX) | 0;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const a = i + di, b = j + dj; if (a < 0 || b < 0 || a >= NX || b >= NZ) continue; const q = b * NX + a; if (!out[q] && !grown[q]) { out[q] = 1; st.push(q); } } }
  for (let k = 0; k < grown.length; k++) grown[k] = out[k] ? 0 : 1;
}
const outside = new Uint8Array(NX * NZ); for (let k = 0; k < outside.length; k++) outside[k] = grown[k] ? 0 : 1;
D = dist(outside); const inside = new Uint8Array(NX * NZ); for (let k = 0; k < inside.length; k++) inside[k] = D[k] > 70 ? 1 : 0;
const DIN = dist(inside); // metres from the city, for the band of buildings beyond

// ---- 3. trace the outline (marching squares on cell corners), simplify and smooth it
function trace() {
  const at = (i, j) => (i >= 0 && j >= 0 && i < NX && j < NZ ? inside[j * NX + i] : 0);
  const segs = new Map(); // edges between inside and outside cells, oriented with the inside on the left
  const add = (a, b) => segs.set(a.join(','), b);
  for (let j = -1; j < NZ; j++) for (let i = -1; i < NX; i++) {
    if (at(i, j) && !at(i, j - 1)) add([i + 1, j], [i, j]);
    if (at(i, j) && !at(i, j + 1)) add([i, j + 1], [i + 1, j + 1]);
    if (at(i, j) && !at(i - 1, j)) add([i, j], [i, j + 1]);
    if (at(i, j) && !at(i + 1, j)) add([i + 1, j + 1], [i + 1, j]);
  }
  const loops = []; const used = new Set();
  for (const k of segs.keys()) {
    if (used.has(k)) continue; const loop = []; let cur = k;
    while (cur && !used.has(cur)) { used.add(cur); const [i, j] = cur.split(',').map(Number); loop.push([OX + i * C, OZ + j * C]); const nx = segs.get(cur); cur = nx ? nx.join(',') : null; }
    loops.push(loop);
  }
  return loops.sort((a, b) => b.length - a.length)[0];
}
function simplify(p, tol) {
  const keep = new Uint8Array(p.length); keep[0] = keep[p.length - 1] = 1; const st = [[0, p.length - 1]];
  while (st.length) { const [a, b] = st.pop(); let md = 0, mi = -1; const [ax, az] = p[a], [bx, bz] = p[b], L = Math.hypot(bx - ax, bz - az) || 1;
    for (let i = a + 1; i < b; i++) { const d = Math.abs((bx - ax) * (az - p[i][1]) - (ax - p[i][0]) * (bz - az)) / L; if (d > md) { md = d; mi = i; } }
    if (md > tol) { keep[mi] = 1; st.push([a, mi], [mi, b]); } }
  return p.filter((_, i) => keep[i]);
}
function chaikin(p) { const o = []; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; o.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]); } return o; }
let outline = simplify(trace(), 12); outline = chaikin(chaikin(outline)); outline = simplify(outline, 1.5).map(([x, z]) => [Math.round(x * 10) / 10, Math.round(z * 10) / 10]);
if (outline.length > 2 && outline[0][0] === outline[outline.length - 1][0] && outline[0][1] === outline[outline.length - 1][1]) outline.pop();
let area = 0; for (let i = 0; i < outline.length; i++) { const a = outline[i], b = outline[(i + 1) % outline.length]; area += a[0] * b[1] - b[0] * a[1]; }

// ---- 4. road exits: where street centrelines cross the outline
const segX = (a, b, c, d) => { const r = [b[0] - a[0], b[1] - a[1]], s = [d[0] - c[0], d[1] - c[1]], den = r[0] * s[1] - r[1] * s[0]; if (Math.abs(den) < 1e-9) return null;
  const t = ((c[0] - a[0]) * s[1] - (c[1] - a[1]) * s[0]) / den, u = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / den; return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? [t, u] : null; };
const inPoly = (x, z) => { let c = false; for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) { const [xi, zi] = outline[i], [xj, zj] = outline[j]; if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c; } return c; };
const exits = [];
// streets are cut where the data ends, just inside the outline: a street end near the outline is a road
// out of the city, carried on in its own direction to the outline
const deg = new Map(); for (const e of streets.edges) for (const n of [e[0], e[1]]) deg.set(n, (deg.get(n) ?? 0) + 1);
for (const e of streets.edges) {
  const st = streets.streets[e[2]] ?? {}; const w = st.w ?? 8; const p = []; for (let k = 3; k < e.length; k += 2) p.push([e[k], e[k + 1]]); if (p.length < 2) continue;
  for (const [node, end, prev] of [[e[1], p[p.length - 1], p[p.length - 2]], [e[0], p[0], p[1]]]) {
    if (deg.get(node) !== 1) continue;
    let dx = end[0] - prev[0], dz = end[1] - prev[1]; const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
    const far = [end[0] + dx * 120, end[1] + dz * 120]; let best = null;
    for (let i = 0; i < outline.length; i++) { const hit = segX(end, far, outline[i], outline[(i + 1) % outline.length]); if (hit && (!best || hit[0] < best)) best = hit[0]; }
    if (best === null || best * 120 > 70) continue; // a dead end inside the city, not at its edge
    const x = end[0] + dx * best * 120, z = end[1] + dz * best * 120;
    if (exits.some((q) => Math.hypot(q.x - x, q.z - z) < 12)) continue;
    exits.push({ x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10, dx: +dx.toFixed(3), dz: +dz.toFixed(3), w: Math.round(w * 10) / 10, name: st.n ?? '',
      // where the street stops inside: the road is filled in from there to the outline
      sx: Math.round(end[0] * 10) / 10, sz: Math.round(end[1] * 10) / 10 });
  }
}

// ---- 5. the city beyond: buildings in a band 18..460 m outside the outline, styled on the nearest real ones
let seed = 12345; const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
const nearB = new Map(); for (const b of B) { const k = Math.floor(b.x / 250) + ',' + Math.floor(b.z / 250); let l = nearB.get(k); if (!l) nearB.set(k, (l = [])); l.push(b); }
function styleNear(x, z) { // a random real building from the nearest part of the city
  for (let r = 0; r < 8; r++) { const cand = []; const i0 = Math.floor(x / 250), j0 = Math.floor(z / 250);
    for (let j = j0 - r; j <= j0 + r; j++) for (let i = i0 - r; i <= i0 + r; i++) for (const b of nearB.get(i + ',' + j) ?? []) cand.push(b);
    if (cand.length > 6) return cand[Math.floor(rnd() * cand.length)]; }
  return B[Math.floor(rnd() * B.length)];
}
const nearestOutline = (x, z) => { let bd = 1e18, bi = 0; for (let i = 0; i < outline.length; i++) { const d = (outline[i][0] - x) ** 2 + (outline[i][1] - z) ** 2; if (d < bd) { bd = d; bi = i; } }
  const a = outline[bi], b = outline[(bi + 1) % outline.length]; return Math.atan2(b[1] - a[1], b[0] - a[0]); };
const roadsOut = exits.map((e) => ({ ...e, L: 480 })); // streets carried on outwards
const onRoad = (x, z, pad) => roadsOut.some((r) => { const px = x - r.x, pz = z - r.z, s = px * r.dx + pz * r.dz; if (s < -5 || s > r.L) return false; return Math.abs(px * r.dz - pz * r.dx) < r.w / 2 + pad; });
const rings = [], pts = [], info = [], col = [];
const G = 30;
for (let z = OZ; z < OZ + NZ * C; z += G) for (let x = OX; x < OX + NX * C; x += G) {
  const cx = x + (rnd() - 0.5) * 10, cz = z + (rnd() - 0.5) * 10;
  const i = Math.floor((cx - OX) / C), j = Math.floor((cz - OZ) / C); if (i < 0 || j < 0 || i >= NX || j >= NZ) continue;
  const d = DIN[j * NX + i]; if (d < 18 || d > 460 || rnd() < 0.12) continue;
  if (onRoad(cx, cz, 9)) continue;
  const s = styleNear(cx, cz); const ang = nearestOutline(cx, cz) + (rnd() < 0.15 ? Math.PI / 2 : 0);
  const w = 9 + rnd() * 12, l = 9 + rnd() * 14; const ca = Math.cos(ang), sa = Math.sin(ang);
  const corners = [[-w / 2, -l / 2], [w / 2, -l / 2], [w / 2, l / 2], [-w / 2, l / 2]].map(([u, v]) => [cx + u * ca - v * sa, cz + u * sa + v * ca]);
  if (corners.some(([px, pz]) => onRoad(px, pz, 5) || inPoly(px, pz))) continue;
  let g = 1e9; for (const [px, pz] of corners) g = Math.min(g, TER(px, pz));
  const h = Math.max(5, Math.min(40, s.h * (0.75 + rnd() * 0.6))), rh = s.rh;
  rings.push(pts.length / 2, 4);
  for (const [px, pz] of corners) pts.push(Math.round((px + 1600) / 0.25), Math.round((pz + 1600) / 0.25));
  info.push(h, g, 0, Math.min(rh, h * 0.4)); col.push(s.fac, s.rc, s.sr);
}
writeFileSync(join(W, 'backdrop.bin'), pack({ offset: -1600, scale: 0.25, note: 'buildings beyond the edge of the map (scripts/edge.mjs)' },
  { ring: new Int32Array(rings), pt: new Uint16Array(pts), info: new Float32Array(info), col: new Int32Array(col) }));
// paved ground for the band: 20 m cells outside the outline and within 500 m of it, as runs per row
const GC = 20, ground = [];
for (let z = OZ; z < OZ + NZ * C; z += GC) {
  let run = null;
  for (let x = OX; x <= OX + NX * C; x += GC) {
    const i = Math.floor((x + GC / 2 - OX) / C), j = Math.floor((z + GC / 2 - OZ) / C);
    const ok = i < NX && j < NZ && !inside[j * NX + i] && DIN[j * NX + i] <= 500 && !inPoly(x + GC / 2, z + GC / 2);
    if (ok && !run) run = [x, z, 0]; if (ok) run[2]++; if (!ok && run) { ground.push(run); run = null; }
  }
  if (run) ground.push(run);
}
writeFileSync(join(W, 'edge.json'), JSON.stringify({ outline, exits, ground: { cell: GC, runs: ground }, roads: roadsOut.map((r) => ({ x: r.sx, z: r.sz, dx: r.dx, dz: r.dz, w: r.w, L: r.L + Math.hypot(r.x - r.sx, r.z - r.sz) })) }) + '\n');
console.log(`edge.json: outline of ${outline.length} points (${(Math.abs(area) / 2 / 1e6).toFixed(1)} km²), ${exits.length} road exits`);
console.log(`backdrop.bin: ${rings.length / 2} buildings beyond the edge`);
