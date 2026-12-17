// Demolition: every building the streamer builds can be shot and blown up. Damage near the base
// weakens it (the walls scorch and crack), and once its structure gives way it collapses: the
// floors pancake down, the top shears over toward the side that was hit, chunks of masonry break
// off as real physics bodies, a dust cloud rolls out, and a rubble pile with its own collider is
// left behind. Collapses are shared with everyone in the session and remembered, so a building
// stays down when its area is reloaded.
import * as THREE from 'three';
import { Physics, G, groups, RAPIER } from '../physics/physics';
import type { Streamer, Tile } from './streamer';
import { mulberry32 } from '../core/math';

interface Bld { id: string; t: Tile; k: number; v0: number; n: number; cx: number; cz: number; g: number; h: number; r: number }
interface Fall { b: Bld; T: number; dur: number; P0: Float32Array; B0: Float32Array; dx: number; dz: number; lean: number; dustT: number; chunks: number; rnd: () => number }
interface Chunk { body: RAPIER.RigidBody; mesh: THREE.Mesh; t: number }

const MAX_CHUNKS = 140;
const idOf = (t: Tile, k: number) => t.info.tx + '_' + t.info.tz + ':' + k;

export class Demolition {
  /** remaining structure per building id */
  hp = new Map<string, number>();
  /** buildings that have come down (ids) */
  down = new Set<string>();
  group = new THREE.Group();
  /** called when this player brings a building down (to tell the others) */
  onCollapse?: (id: string, dir: [number, number, number]) => void;
  /** called as a collapse starts, with its centre and size (camera shake, sound) */
  onFall?: (at: THREE.Vector3, size: number) => void;
  puff?: (at: THREE.Vector3, size: number, life: number, color: number) => void;

  private falls: Fall[] = [];
  private chunks: Chunk[] = [];
  private rubble = new Map<string, { mesh: THREE.Mesh; col: RAPIER.Collider }>();
  private C0 = new Map<string, Float32Array>();
  private boxGeo = new THREE.BoxGeometry(1, 1, 1);
  private chunkMats = new Map<number, THREE.MeshStandardMaterial>();
  private rubbleMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.97, flatShading: true });

  constructor(private streamer: Streamer, private phys: Physics, scene: THREE.Scene) {
    scene.add(this.group);
    const prev = streamer.onPhysics, prevR = streamer.onTileReady;
    streamer.onPhysics = (t) => { prev?.(t); this.tileReady(t); };
    streamer.onTileReady = (t) => { prevR?.(t); this.tileVisual(t); };
  }

  // ------------------------------------------------------------------ lookup
  private index(t: Tile): Map<number, number> {
    const a = t as any; if (a._bIdx) return a._bIdx;
    const m = new Map<number, number>(); const R = t.data?.bR as Float32Array | undefined;
    if (R) for (let i = 0; i < R.length; i += 8) m.set(R[i], i);
    return (a._bIdx = m);
  }
  private bld(t: Tile, k: number): Bld | null {
    const R = t.data?.bR as Float32Array | undefined; const i = this.index(t).get(k); if (!R || i === undefined) return null;
    return { id: idOf(t, k), t, k, v0: R[i + 1], n: R[i + 2], cx: R[i + 3], cz: R[i + 4], g: R[i + 5], h: R[i + 6], r: Math.max(1.5, R[i + 7]) };
  }
  /** buildings whose footprint comes within `reach` of (x,z) */
  private near(x: number, z: number, reach: number): { b: Bld; d: number }[] {
    const out: { b: Bld; d: number }[] = []; const tx = Math.floor(x / 500), tz = Math.floor(z / 500);
    for (const t of this.streamer.tiles.values()) {
      if (t.state !== 'ready' || !t.bMesh || Math.abs(t.info.tx - tx) > 1 || Math.abs(t.info.tz - tz) > 1) continue;
      const R = t.data?.bR as Float32Array | undefined; if (!R) continue;
      for (let i = 0; i < R.length; i += 8) {
        const r = Math.max(1.5, R[i + 7]); const d = Math.hypot(R[i + 3] - x, R[i + 4] - z) - r; if (d > reach) continue;
        const id = idOf(t, R[i]); if (this.down.has(id)) continue;
        out.push({ b: { id, t, k: R[i], v0: R[i + 1], n: R[i + 2], cx: R[i + 3], cz: R[i + 4], g: R[i + 5], h: R[i + 6], r }, d });
      }
    }
    return out;
  }
  private maxHp(b: Bld) { return Math.min(3500, 150 + b.r * b.h * 6); }
  /** how high up still counts as "the base" */
  private baseH(b: Bld) { return Math.max(3.2, Math.min(b.h * 0.35, 9)); }

  // ------------------------------------------------------------------ damage
  /** an explosion: hurts every building it reaches, most of all at their base */
  blast(at: THREE.Vector3, radius: number, dmg: number) {
    for (const { b, d } of this.near(at.x, at.z, radius)) {
      const fall = 1 - Math.max(0, d) / radius; if (fall <= 0) continue;
      const low = at.y < b.g + this.baseH(b) + 1.5 ? 1 : 0.3;
      this.hurt(b, dmg * 2.2 * fall * low, at);
    }
  }
  /** a bullet hitting the world at `p` */
  bullet(p: THREE.Vector3, dmg: number) {
    let best: { b: Bld; d: number } | null = null;
    for (const c of this.near(p.x, p.z, 0.8)) if (!best || c.d < best.d) best = c;
    if (!best) return; const b = best.b;
    if (p.y > b.g + b.h + 1 || p.y < b.g - 1.5) return;
    const low = p.y < b.g + this.baseH(b) ? 1 : 0.25;
    this.hurt(b, dmg * 0.15 * low, p);
  }

  /** a vehicle slamming into the building that owns `collider` at `p`: dv is the sudden change of speed (m/s) */
  ram(collider: { handle: number }, p: THREE.Vector3, dv: number, mass: number) {
    for (const t of this.streamer.tiles.values()) {
      if (!t.bCols) continue;
      for (const [k, cs] of t.bCols) if (cs.some((c) => c.handle === collider.handle)) {
        const b = this.bld(t, k); if (b) this.hurt(b, Math.max(0, dv - 7) * 15 * Math.min(6, mass / 1500), p); return;
      }
    }
  }

  private hurt(b: Bld, amount: number, at: THREE.Vector3) {
    if (this.down.has(b.id) || amount <= 0) return;
    const max = this.maxHp(b); const hp = (this.hp.get(b.id) ?? max) - amount; this.hp.set(b.id, hp);
    this.scorch(b, 1 - Math.max(0, hp) / max);
    if (amount > 40 && this.puff) this.puff(at.clone().add(new THREE.Vector3(0, 0.5, 0)), 0.8 + amount / 300, 2.5, 0x9a9388);
    if (hp <= 0) {
      const dir = new THREE.Vector3(b.cx - at.x, 0, b.cz - at.z); if (dir.lengthSq() < 1e-4) dir.set(1, 0, 0); dir.normalize();
      this.collapse(b, dir.x, dir.z, true);
    }
  }

  /** darken and crack the lower walls as damage builds up */
  private scorch(b: Bld, frac: number) {
    const m = b.t.bMesh; if (!m) return; const col = m.geometry.getAttribute('color') as THREE.BufferAttribute; const pos = m.geometry.getAttribute('position') as THREE.BufferAttribute;
    let c0 = this.C0.get(b.id); if (!c0) { c0 = (col.array as Float32Array).slice(b.v0 * 3, (b.v0 + b.n) * 3); this.C0.set(b.id, c0); }
    const top = b.g + this.baseH(b) + 3; const a = col.array as Float32Array, p = pos.array as Float32Array;
    for (let i = 0; i < b.n; i++) {
      const y = p[(b.v0 + i) * 3 + 1]; const w = Math.max(0, Math.min(1, (top - y) / 4));
      const f = 1 - 0.62 * frac * w;
      a[(b.v0 + i) * 3] = c0[i * 3] * f; a[(b.v0 + i) * 3 + 1] = c0[i * 3 + 1] * f; a[(b.v0 + i) * 3 + 2] = c0[i * 3 + 2] * f * 0.96;
    }
    col.clearUpdateRanges(); col.addUpdateRange(b.v0 * 3, b.n * 3); col.needsUpdate = true;
  }

  // ------------------------------------------------------------------ collapse
  private removeColliders(b: Bld) {
    const t = b.t; const cs = t.bCols?.get(b.k); if (!cs) return;
    const set = new Set(cs); t.colliders = t.colliders.filter((c) => !set.has(c));
    this.phys.remove(cs); t.bCols!.delete(b.k);
  }

  private collapse(b: Bld, dx: number, dz: number, local: boolean) {
    if (this.down.has(b.id)) return; this.down.add(b.id);
    const m = b.t.bMesh; if (!m) return;
    this.removeColliders(b);
    const pos = m.geometry.getAttribute('position') as THREE.BufferAttribute, base = m.geometry.getAttribute('aBase') as THREE.BufferAttribute;
    const rnd = mulberry32(b.k * 7919 + b.t.info.tx * 131 + b.t.info.tz);
    this.falls.push({
      b, T: 0, dur: Math.min(4.6, 2.1 + b.h * 0.05), P0: (pos.array as Float32Array).slice(b.v0 * 3, (b.v0 + b.n) * 3), B0: (base.array as Float32Array).slice(b.v0, b.v0 + b.n),
      dx, dz, lean: 0.18 + rnd() * 0.16, dustT: 0, chunks: 0, rnd,
    });
    this.onFall?.(new THREE.Vector3(b.cx, b.g + b.h * 0.4, b.cz), b.r + b.h * 0.5);
    if (local) this.onCollapse?.(b.id, [dx, 0, dz]);
  }

  /** move the building's vertices to how far it has fallen (e: 0 standing, 1 down) */
  private pose(f: Fall, e: number, shake: number) {
    const b = f.b; const m = b.t.bMesh!; const pos = m.geometry.getAttribute('position') as THREE.BufferAttribute, base = m.geometry.getAttribute('aBase') as THREE.BufferAttribute;
    const p = pos.array as Float32Array, B = base.array as Float32Array; const P0 = f.P0;
    const sq = 1 - 0.95 * e, shear = Math.min(b.h * f.lean * 2, 10) * e, spread = 0.16 * e, sink = 0.4 * e;
    const jx = (f.rnd() - 0.5) * shake, jz = (f.rnd() - 0.5) * shake;
    for (let i = 0; i < b.n; i++) {
      const x0 = P0[i * 3], y0 = P0[i * 3 + 1], z0 = P0[i * 3 + 2]; const rel = Math.max(0, y0 - b.g); const u = Math.min(1, rel / b.h);
      const y = b.g + rel * sq - sink;
      p[(b.v0 + i) * 3] = x0 + (x0 - b.cx) * spread * (1 - u) + f.dx * shear * u + jx * u;
      p[(b.v0 + i) * 3 + 1] = y;
      p[(b.v0 + i) * 3 + 2] = z0 + (z0 - b.cz) * spread * (1 - u) + f.dz * shear * u + jz * u;
      B[b.v0 + i] = f.B0[i] - (y0 - y); // keep the window pattern stuck to the walls as they fall
    }
    pos.clearUpdateRanges(); pos.addUpdateRange(b.v0 * 3, b.n * 3); pos.needsUpdate = true;
    base.clearUpdateRanges(); base.addUpdateRange(b.v0, b.n); base.needsUpdate = true;
  }

  private material(b: Bld) {
    const m = b.t.bMesh!; const c = (m.geometry.getAttribute('color') as THREE.BufferAttribute).array as Float32Array; const c0 = this.C0.get(b.id);
    const r = c0 ? c0[0] : c[b.v0 * 3], g = c0 ? c0[1] : c[b.v0 * 3 + 1], bl = c0 ? c0[2] : c[b.v0 * 3 + 2];
    const key = Math.round(r * 15) * 256 + Math.round(g * 15) * 16 + Math.round(bl * 15);
    let mat = this.chunkMats.get(key);
    if (!mat) { mat = new THREE.MeshStandardMaterial({ color: new THREE.Color(r, g, bl).lerp(new THREE.Color(0.55, 0.53, 0.5), 0.25), roughness: 0.95 }); this.chunkMats.set(key, mat); }
    return mat;
  }

  /** pieces of masonry that break off and tumble */
  private spawnChunks(f: Fall, n: number, e: number) {
    const b = f.b; const mat = this.material(b); const R = f.rnd;
    for (let i = 0; i < n; i++) {
      if (this.chunks.length >= MAX_CHUNKS) { const o = this.chunks.shift()!; this.dropChunk(o); }
      const a = R() * Math.PI * 2, rr = b.r * (0.5 + R() * 0.55);
      const x = b.cx + Math.cos(a) * rr, z = b.cz + Math.sin(a) * rr, y = b.g + 0.8 + R() * Math.max(1, b.h * (1 - e) * 0.8);
      const sx = 0.35 + R() * 1.3, sy = 0.25 + R() * 0.8, sz = 0.35 + R() * 1.1;
      const body = this.phys.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(x, y, z)
        .setLinvel(Math.cos(a) * (2 + R() * 5) + f.dx * 2, R() * 3, Math.sin(a) * (2 + R() * 5) + f.dz * 2)
        .setAngvel({ x: (R() - 0.5) * 8, y: (R() - 0.5) * 8, z: (R() - 0.5) * 8 }).setLinearDamping(0.1).setAngularDamping(0.4));
      this.phys.world.createCollider(RAPIER.ColliderDesc.cuboid(sx / 2, sy / 2, sz / 2).setDensity(1.6).setFriction(0.9).setRestitution(0.05)
        .setCollisionGroups(groups(G.DEBRIS, G.WORLD | G.VEH | G.DEBRIS | G.PROP)), body);
      const mesh = new THREE.Mesh(this.boxGeo, mat); mesh.scale.set(sx, sy, sz); mesh.castShadow = sx * sz > 0.5; mesh.receiveShadow = true;
      this.group.add(mesh); this.chunks.push({ body, mesh, t: 0 });
    }
  }
  private dropChunk(c: Chunk) { this.phys.world.removeRigidBody(c.body); this.group.remove(c.mesh); }

  /** the pile left behind: a low rough mound with a collider */
  private makeRubble(b: Bld, dx: number, dz: number) {
    if (this.rubble.has(b.id)) return;
    const R = mulberry32(b.k * 104729 + 17); const H = Math.max(1.1, Math.min(b.h * 0.16, 5)); const rad = b.r * 1.08 + 1.2;
    const ox = dx * Math.min(b.h * 0.12, 3), oz = dz * Math.min(b.h * 0.12, 3);
    const RINGS = 5, SEG = 18; const pts: number[] = []; const P: number[] = [], C: number[] = [];
    const c0 = this.C0.get(b.id); const m = b.t.bMesh!; const ca = (m.geometry.getAttribute('color') as THREE.BufferAttribute).array as Float32Array;
    const base = new THREE.Color(c0 ? c0[0] : ca[b.v0 * 3], c0 ? c0[1] : ca[b.v0 * 3 + 1], c0 ? c0[2] : ca[b.v0 * 3 + 2]); const dust = new THREE.Color(0.5, 0.48, 0.45);
    const grid: number[][][] = [];
    for (let j = 0; j <= RINGS; j++) {
      const row: number[][] = []; const q = j / RINGS;
      for (let i = 0; i < SEG; i++) {
        const a = (i / SEG) * Math.PI * 2 + (j % 2) * 0.1; const rr = rad * q * (0.85 + R() * 0.3);
        const x = b.cx + ox * (1 - q) + Math.cos(a) * rr, z = b.cz + oz * (1 - q) + Math.sin(a) * rr;
        const y = b.g - 0.3 + H * (1 - q ** 1.6) * (0.7 + R() * 0.55) + (j === RINGS ? -0.2 : 0);
        row.push([x, y, z]); pts.push(x, y, z);
        if (j === 0) break;
      }
      grid.push(row);
    }
    const c = new THREE.Color(); const push = (v: number[]) => { P.push(v[0], v[1], v[2]); c.copy(base).lerp(dust, 0.3 + R() * 0.5).multiplyScalar(0.7 + R() * 0.35); C.push(c.r, c.g, c.b); };
    for (let j = 1; j <= RINGS; j++) for (let i = 0; i < SEG; i++) {
      const i1 = (i + 1) % SEG; const a = grid[j - 1][j === 1 ? 0 : i], b1 = grid[j - 1][j === 1 ? 0 : i1], cc = grid[j][i], d = grid[j][i1];
      push(a); push(cc); push(d); if (j > 1) { push(a); push(d); push(b1); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, this.rubbleMat); mesh.castShadow = true; mesh.receiveShadow = true; this.group.add(mesh);
    // a few big slabs lying on top
    const mat = this.material(b);
    for (let i = 0; i < 6 + Math.min(10, Math.floor(b.r)); i++) {
      const s = new THREE.Mesh(this.boxGeo, mat); const a = R() * Math.PI * 2, rr = R() * rad * 0.8;
      s.scale.set(0.8 + R() * 2.4, 0.25 + R() * 0.4, 0.6 + R() * 1.8);
      s.position.set(b.cx + ox * 0.5 + Math.cos(a) * rr, b.g - 0.3 + H * (1 - (rr / rad) ** 1.6) * 0.85, b.cz + oz * 0.5 + Math.sin(a) * rr);
      s.rotation.set((R() - 0.5) * 0.9, R() * 6.3, (R() - 0.5) * 0.9); s.castShadow = true; s.receiveShadow = true; mesh.add(s);
    }
    const col = this.phys.world.createCollider(RAPIER.ColliderDesc.convexHull(new Float32Array(pts))!.setFriction(1).setCollisionGroups(groups(G.WORLD, 0xffff)));
    this.rubble.set(b.id, { mesh, col });
  }

  // ------------------------------------------------------------------ network and streaming
  /** another player brought these buildings down (or they were already down when we joined) */
  remote(ids: string[], d?: [number, number, number]) {
    for (const id of ids) {
      const m = /^(\d+)_(\d+):(\d+)$/.exec(id); if (!m) continue;
      const t = this.streamer.tiles.get(m[1] + ',' + m[2]); const b = t && t.state === 'ready' ? this.bld(t, +m[3]) : null;
      if (!b) { this.down.add(id); continue; }
      this.collapse(b, d?.[0] ?? 1, d?.[2] ?? 0, false);
    }
  }
  private mine(t: Tile, f: (b: Bld) => void) {
    const pre = t.info.tx + '_' + t.info.tz + ':';
    for (const id of this.down) {
      if (!id.startsWith(pre)) continue; const b = this.bld(t, +id.slice(pre.length)); if (b) f(b);
    }
  }
  /** a tile was built: show anything that was already knocked down there as rubble */
  private tileVisual(t: Tile) {
    if (!t.bMesh) return;
    this.mine(t, (b) => {
      if (this.falls.some((f) => f.b.t === t && f.b.k === b.k)) return;
      const m = t.bMesh!; const pos = m.geometry.getAttribute('position') as THREE.BufferAttribute, base = m.geometry.getAttribute('aBase') as THREE.BufferAttribute;
      this.pose({ b, T: 0, dur: 1, P0: (pos.array as Float32Array).slice(b.v0 * 3, (b.v0 + b.n) * 3), B0: (base.array as Float32Array).slice(b.v0, b.v0 + b.n), dx: 1, dz: 0, lean: 0.2, dustT: 0, chunks: 0, rnd: mulberry32(b.k) }, 1, 0);
      this.makeRubble(b, 1, 0);
    });
  }
  /** a tile got its colliders: take out the ones of buildings that are down */
  private tileReady(t: Tile) { this.mine(t, (b) => this.removeColliders(b)); }

  // ------------------------------------------------------------------ per frame
  update(dt: number) {
    for (let i = this.falls.length - 1; i >= 0; i--) {
      const f = this.falls[i]; const b = f.b;
      if (!b.t.bMesh || this.streamer.tiles.get(b.t.key) !== b.t) { this.falls.splice(i, 1); continue; }
      f.T += dt;
      const hold = 0.35; // a shudder before it gives way
      const k = Math.max(0, Math.min(1, (f.T - hold) / f.dur)); const e = k * k * (1.6 - 0.6 * k);
      this.pose(f, e, f.T < hold + f.dur ? 0.12 * (1 - k) + (f.T < hold ? 0.1 : 0) : 0);
      // dust rolling out from the base, and chunks breaking off
      f.dustT -= dt;
      if (this.puff && f.dustT <= 0 && f.T < hold + f.dur + 1.2) {
        f.dustT = 0.07; const a = f.rnd() * Math.PI * 2, rr = b.r * (0.8 + f.rnd() * 0.5);
        const at = new THREE.Vector3(b.cx + Math.cos(a) * rr, b.g + 0.6 + f.rnd() * Math.max(1, b.h * (1 - e) * 0.6), b.cz + Math.sin(a) * rr);
        this.puff(at, 1.4 + b.r * 0.12 + f.rnd() * 1.5, 4.5 + f.rnd() * 2, f.rnd() < 0.5 ? 0x9b958b : 0x7e7a72);
      }
      const want = Math.round(Math.max(8, Math.min(30, b.r * 1.1 + b.h * 0.5)) * Math.min(1, e * 1.4));
      if (want > f.chunks) { this.spawnChunks(f, want - f.chunks, e); f.chunks = want; }
      if (f.T >= hold + f.dur) {
        this.pose(f, 1, 0); this.makeRubble(b, f.dx, f.dz); this.falls.splice(i, 1);
        if (this.puff) for (let j = 0; j < 10; j++) { const a = (j / 10) * Math.PI * 2; this.puff(new THREE.Vector3(b.cx + Math.cos(a) * (b.r + 2), b.g + 1, b.cz + Math.sin(a) * (b.r + 2)), 2.5 + b.r * 0.15, 7, 0x8f8a80); }
      }
    }
    for (let i = this.chunks.length - 1; i >= 0; i--) {
      const c = this.chunks[i]; c.t += dt;
      const p = c.body.translation(), q = c.body.rotation(); c.mesh.position.set(p.x, p.y, p.z); c.mesh.quaternion.set(q.x, q.y, q.z, q.w);
      if (c.t > 40 || p.y < -50) { this.dropChunk(c); this.chunks.splice(i, 1); }
    }
  }
}
