// Finds where streets cross water and writes public/world/bridges.json, which the game uses to raise
// those streets into bridge decks (src/world/bridges.ts). Run it again after rebuilding the world tiles:
//   node scripts/bridges.mjs
//
// A bridge is a stretch of a street centreline over water (the tiles' lc_water triangles), extended
// along the same street past both banks for the approach ramps. Streets are split into edges at
// junctions, so a crossing is followed into the next edge of the same street where it continues.
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const W = join(root, 'public', 'world');
const world = JSON.parse(readFileSync(join(W, 'world.json'), 'utf8'));
const streets = JSON.parse(readFileSync(join(W, 'streets.json'), 'utf8'));

// ---- GTB3 reader (same format as src/core/binfmt.ts)
const CTOR = { int16: Int16Array, int32: Int32Array, uint32: Uint32Array, uint16: Uint16Array, float32: Float32Array, uint8: Uint8Array };
function unpack(b) {
  const buf = b.buffer.slice(b.byteOffset, b.byteOffset + b.length); const dv = new DataView(buf);
  if (dv.getUint32(0, true) !== 0x33425447) throw new Error('not a GTB3 file');
  const hl = dv.getUint32(4, true); const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, hl)));
  const arrays = {}; for (const [k, [off, n, dt]] of Object.entries(header.arrays)) arrays[k] = new CTOR[dt](buf, 8 + hl + off, n);
  return arrays;
}

// ---- triangles of a landcover layer in a 25 m bucket grid, with a point test
const B = 25;
function layer(keys) {
  const buckets = new Map(), tris = [];
  for (const t of world.tiles) {
    const arr = unpack(readFileSync(join(W, 'tiles', t.f)));
    for (const key of keys) {
      const a = arr[key]; if (!a) continue;
      for (let i = 0; i < a.length; i += 6) {
        const tr = [t.cx + a[i] / 10, t.cz + a[i + 1] / 10, t.cx + a[i + 2] / 10, t.cz + a[i + 3] / 10, t.cx + a[i + 4] / 10, t.cz + a[i + 5] / 10];
        const id = tris.push(tr) - 1;
        const x0 = Math.floor(Math.min(tr[0], tr[2], tr[4]) / B), x1 = Math.floor(Math.max(tr[0], tr[2], tr[4]) / B);
        const z0 = Math.floor(Math.min(tr[1], tr[3], tr[5]) / B), z1 = Math.floor(Math.max(tr[1], tr[3], tr[5]) / B);
        for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) { const k = x + ',' + z; let l = buckets.get(k); if (!l) buckets.set(k, (l = [])); l.push(id); }
      }
    }
  }
  return (x, z) => {
    const l = buckets.get(Math.floor(x / B) + ',' + Math.floor(z / B)); if (!l) return false;
    for (const id of l) {
      const [ax, az, bx, bz, cx, cz] = tris[id];
      const d = (bx - ax) * (cz - az) - (bz - az) * (cx - ax); if (Math.abs(d) < 1e-9) continue;
      const u = ((bx - x) * (cz - z) - (bz - z) * (cx - x)) / d, v = ((cx - x) * (az - z) - (cz - z) * (ax - x)) / d;
      if (u >= 0 && v >= 0 && u + v <= 1) return true;
    }
    return false;
  };
}
const inWater = layer(['lc_water']);
const paved = layer(['lc_road', 'lc_walk', 'lc_path', 'lc_platform']);

// ---- street edges as polylines, and which edges meet at each node
const edges = streets.edges.map((e, i) => { const p = []; for (let k = 3; k < e.length; k += 2) p.push([e[k], e[k + 1]]); return { i, a: e[0], b: e[1], st: e[2], p }; });
const at = new Map(); for (const e of edges) for (const n of [e.a, e.b]) { let l = at.get(n); if (!l) at.set(n, (l = [])); l.push(e); }
const name = (e) => streets.streets[e.st]?.n ?? '';
const len = (p) => { let L = 0; for (let i = 1; i < p.length; i++) L += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); return L; };

/** the edge that carries the street on through node n (same name, straightest), as points leaving n */
function next(e, n) {
  const arr = e.a === n ? [...e.p].reverse() : e.p; // e's points, ending at n
  const q = arr[arr.length - 1], r = arr[Math.max(0, arr.length - 2)];
  const dx = q[0] - r[0], dz = q[1] - r[1], L = Math.hypot(dx, dz) || 1;
  let best = null, bc = 0.7;
  for (const f of at.get(n) ?? []) {
    if (f === e || name(f) !== name(e)) continue;
    const fp = f.a === n ? f.p : [...f.p].reverse(); if (fp.length < 2) continue;
    const ex = fp[1][0] - fp[0][0], ez = fp[1][1] - fp[0][1], M = Math.hypot(ex, ez) || 1;
    const c = (dx * ex + dz * ez) / (L * M); if (c > bc) { bc = c; best = { f, pts: fp, far: f.a === n ? f.b : f.a }; }
  }
  return best;
}

/** resample a polyline every `step` metres */
function resample(p, step) {
  const out = [p[0]]; let carry = 0;
  for (let i = 1; i < p.length; i++) {
    const [ax, az] = p[i - 1], [bx, bz] = p[i]; const L = Math.hypot(bx - ax, bz - az); let s = step - carry;
    while (s <= L) { out.push([ax + ((bx - ax) * s) / L, az + ((bz - az) * s) / L]); s += step; }
    carry = L - (s - step);
  }
  const last = p[p.length - 1]; if (Math.hypot(last[0] - out[out.length - 1][0], last[1] - out[out.length - 1][1]) > 0.2) out.push(last);
  return out;
}

const RAMP = 30, STEP = 1;
const seen = new Set(), bridges = [];
for (const e of edges) {
  if (seen.has(e.i)) continue;
  const pts = resample(e.p, STEP); if (pts.length < 2) continue;
  const wet = pts.map(([x, z]) => inWater(x, z)); if (!wet.some(Boolean)) continue;
  // follow the street through both ends while it is still over water there, and for the ramp beyond
  let path = e.p.slice(); const used = [e.i];
  for (const end of ['b', 'a']) {
    let cur = e, node = end === 'b' ? e.b : e.a, extra = 0, guard = 0;
    while (guard++ < 12) {
      const endPt = end === 'b' ? path[path.length - 1] : path[0];
      const wetEnd = inWater(endPt[0], endPt[1]);
      if (!wetEnd && extra >= RAMP + 5) break;
      const nx = next(cur, node); if (!nx) break;
      const add = nx.pts.slice(1); extra += wetEnd ? 0 : len(nx.pts);
      path = end === 'b' ? path.concat(add) : [...add].reverse().concat(path);
      used.push(nx.f.i); cur = nx.f; node = nx.far;
    }
  }
  for (const u of used) seen.add(u);
  const P = resample(path, STEP); const W2 = P.map(([x, z]) => inWater(x, z));
  // crossings: runs of water samples, ignoring specks under 4 m and long runs (a road along the water)
  let i = 0;
  while (i < P.length) {
    if (!W2[i]) { i++; continue; }
    let j = i; while (j + 1 < P.length && W2[j + 1]) j++;
    // merge gaps of dry samples shorter than 4 m (islands, narrow piers)
    let k = j + 1; while (k < P.length && !W2[k] && k - j <= 4) k++;
    if (k < P.length && k - j <= 4 && W2[k]) { for (let m = j + 1; m < k; m++) W2[m] = true; continue; }
    const span = (j - i) * STEP;
    if (span >= 4 && span <= 260) {
      const a = Math.max(0, i - RAMP), b = Math.min(P.length - 1, j + RAMP);
      const st = streets.streets[e.st] ?? {}; const hw = (st.w ?? 8) / 2;
      // how wide the paved deck really is (carriageway and sidewalks): paving over the water either side of
      // the centreline, the median over the crossing (near the banks a sideways look runs along the shore)
      const ext = [[], []];
      for (let q = i; q <= j; q++) {
        const [x, z] = P[q], [x2, z2] = P[Math.min(P.length - 1, q + 1)], [x1, z1] = P[Math.max(0, q - 1)];
        const L = Math.hypot(x2 - x1, z2 - z1) || 1, nx = -(z2 - z1) / L, nz = (x2 - x1) / L;
        [1, -1].forEach((side, n) => {
          let last = -1;
          for (let d = 0; d <= hw + 15; d += 0.25) { const px = x + nx * d * side, pz = z + nz * d * side; if (paved(px, pz) && inWater(px, pz)) last = d; else if (last >= 0 && d - last > 1.2) break; }
          if (last >= 0) ext[n].push(last);
        });
      }
      const med = (a) => (a.length ? a.sort((p, q) => p - q)[a.length >> 1] : 0);
      const half = Math.min(hw + 12, Math.max(hw + 1, med(ext[0]) + 0.5, med(ext[1]) + 0.5));
      // a real crossing has water upstream and downstream: beside the deck on both sides for most of the
      // way over (a street running along a shore has land on one side)
      let both = 0, n = 0;
      for (let q = i; q <= j; q++) {
        const [x, z] = P[q], [x2, z2] = P[Math.min(P.length - 1, q + 1)], [x1, z1] = P[Math.max(0, q - 1)];
        const L = Math.hypot(x2 - x1, z2 - z1) || 1, nx = -(z2 - z1) / L, nz = (x2 - x1) / L;
        const side = (sg) => [2, 4, 7, 11].some((e) => inWater(x + nx * (half + e) * sg, z + nz * (half + e) * sg));
        n++; if (side(1) && side(-1)) both++;
      }
      if (both < n * 0.4) { i = j + 1; continue; }
      bridges.push({ name: st.n ?? '', hw: Math.round(hw * 10) / 10, half: Math.round(half * 10) / 10, s0: (i - a) * STEP, s1: (j - a) * STEP,
        pts: P.slice(a, b + 1).map(([x, z]) => [Math.round(x * 10) / 10, Math.round(z * 10) / 10]) });
    }
    i = j + 1;
  }
}

// drop duplicates (two edges of one street found the same crossing)
const out = [];
for (const b of bridges) {
  const m = b.pts[Math.round((b.s0 + b.s1) / 2 / STEP)];
  if (out.some((o) => { const q = o.pts[Math.round((o.s0 + o.s1) / 2 / STEP)]; return Math.hypot(q[0] - m[0], q[1] - m[1]) < 8; })) continue;
  out.push(b);
}
writeFileSync(join(W, 'bridges.json'), JSON.stringify({ step: STEP, bridges: out }) + '\n');
console.log(`bridges.json: ${out.length} bridges`);
for (const b of out) console.log(`  ${b.name || '(unnamed)'}: ${Math.round(b.s1 - b.s0)} m over water, street ${b.hw * 2} m wide, deck ${Math.round(b.half * 2)} m wide`);
