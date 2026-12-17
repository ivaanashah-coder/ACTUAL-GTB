// World streaming: loads 500 m tiles around the player in web workers, turns them into meshes,
// colliders and instanced props, and unloads them again. Distant areas are drawn by the far city
// mesh and the map-textured far terrain, both of which hide themselves where a tile is loaded.
import * as THREE from 'three';
import { U, buildingMaterial, groundMaterial, markMaterial, fenceMaterial, foliageMaterial, farTerrainMaterial } from '../render/materials';
import { Terrain } from './terrain';
import { Bridges } from './bridges';
import { unpack } from '../core/binfmt';
import { Physics, RAPIER, quatY, G as CG, groups } from '../physics/physics';
import { glow } from '../render/glowPools';
import { treeModels, farTree, leafTexture, lampModel, signalModel, propModels, PROP_SOLID } from './props';
import { CAR_TYPES, buildCarModel, wheelGeo, paintMaterial, glassMat, trimMat } from '../vehicles/carModels';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { hash } from '../core/math';
import { splitCells, gridKey, CELL_STRIDE, type Cells } from './cells';

export interface TileInfo { f: string; tx: number; tz: number; cx: number; cz: number; n: number; kb: number }
export interface World { tiles: TileInfo[]; bounds: number[]; kinds: any; homeSites: any[]; pois: any; regions: any[]; tileSize: number; detailZones: any[]; credits: string[]; report: any }
export interface ParkedCar { id: string; x: number; y: number; z: number; rot: number; v: number; type: number; color: string; taken: boolean; collider?: RAPIER.Collider }

type State = 'loading' | 'ready';
export interface Tile {
  key: string; info: TileInfo; state: State; group: THREE.Group; colliders: RAPIER.Collider[]; physics: boolean; data?: any;
  /** building mesh and each building's colliders (by building index), for demolition */
  bMesh?: THREE.Mesh; bCols?: Map<number, RAPIER.Collider[]>;
  cars: ParkedCar[]; props: { x: number; y: number; z: number; rot: number; k: number }[];
}

const KEY = (tx: number, tz: number) => tx + ',' + tz;
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Color(), _up = new THREE.Vector3(0, 1, 0);

/** one mesh per cell, all sharing the same vertices and index; `pad` (m) allows for vertices that move later */
function cellMeshes(g: THREE.BufferGeometry, c: Cells, mat: THREE.Material, pad = 0) {
  const index = new THREE.BufferAttribute(c.index, 1), out: THREE.Mesh[] = [];
  for (let o = 0; o < c.cells.length; o += CELL_STRIDE) {
    const s = new THREE.BufferGeometry(); for (const k in g.attributes) s.setAttribute(k, g.attributes[k]);
    s.setIndex(index); s.setDrawRange(c.cells[o], c.cells[o + 1]);
    s.boundingBox = new THREE.Box3(new THREE.Vector3().fromArray(c.cells, o + 2), new THREE.Vector3().fromArray(c.cells, o + 5)).expandByScalar(pad);
    s.boundingSphere = s.boundingBox.getBoundingSphere(new THREE.Sphere());
    const m = new THREE.Mesh(s, mat); m.receiveShadow = true; m.matrixAutoUpdate = false; out.push(m);
  }
  return out;
}

/** which instances are worth drawing: those in the camera's view, plus shadow casters near the player */
interface View { planes: THREE.Plane[]; x: number; z: number; shadow: number }

/** an InstancedMesh that grows as needed. All instances stay in `all`; cull() copies the visible ones to the GPU buffer. */
class Pool {
  mesh: THREE.InstancedMesh; cap = 0; private all = new Float32Array(0); private allCol: Float32Array | null = null; private n = 0; private r = 0;
  constructor(public parent: THREE.Object3D, public geo: THREE.BufferGeometry, public mat: THREE.Material | THREE.Material[], cap: number, public shadow = true, public colored = false) {
    this.mesh = this.make(cap);
  }
  private make(cap: number) {
    if (this.mesh) { this.parent.remove(this.mesh); this.mesh.dispose(); }
    const m = new THREE.InstancedMesh(this.geo, this.mat, cap); m.count = 0; m.castShadow = this.shadow; m.receiveShadow = true; m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    if (this.colored) { m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3).setUsage(THREE.DynamicDrawUsage); this.allCol = new Float32Array(cap * 3); }
    this.all = new Float32Array(cap * 16);
    if (!this.geo.boundingSphere) this.geo.computeBoundingSphere(); this.r = this.geo.boundingSphere!.center.length() + this.geo.boundingSphere!.radius;
    this.cap = cap; this.parent.add(m); this.mesh = m; return m;
  }
  begin(n: number) { if (n > this.cap) this.make(Math.ceil(n * 1.3)); this.n = 0; }
  push(x: number, y: number, z: number, rot: number, s = 1, color?: THREE.Color) {
    const i = this.n++; _q.setFromAxisAngle(_up, rot); _p.set(x, y, z); _s.set(s, s, s); _m.compose(_p, _q, _s); _m.toArray(this.all, i * 16);
    if (color && this.allCol) color.toArray(this.allCol, i * 3);
  }
  cull(v: View) {
    const m = this.mesh, A = this.all, D = m.instanceMatrix.array as Float32Array, C = this.allCol, DC = m.instanceColor?.array as Float32Array | undefined, P = v.planes, sh = this.shadow ? v.shadow * v.shadow : 0;
    let n = 0;
    for (let i = 0; i < this.n; i++) {
      const o = i * 16, x = A[o + 12], y = A[o + 13], z = A[o + 14];
      if (!(sh && (x - v.x) ** 2 + (z - v.z) ** 2 < sh)) {
        const r = -(this.r * A[o + 5] + 2); let seen = true; // the Y scale is the instance's scale: pools only turn around Y
        for (let k = 0; k < 6; k++) { const p = P[k], q = p.normal; if (q.x * x + q.y * y + q.z * z + p.constant < r) { seen = false; break; } }
        if (!seen) continue;
      }
      const d = n * 16; for (let k = 0; k < 16; k++) D[d + k] = A[o + k];
      if (C && DC) { DC[n * 3] = C[i * 3]; DC[n * 3 + 1] = C[i * 3 + 1]; DC[n * 3 + 2] = C[i * 3 + 2]; }
      n++;
    }
    m.count = n; m.visible = n > 0; if (!n) return;
    const up = (a: THREE.InstancedBufferAttribute, s: number) => { a.clearUpdateRanges(); a.addUpdateRange(0, n * s); a.needsUpdate = true; };
    up(m.instanceMatrix, 16); if (m.instanceColor) up(m.instanceColor, 3);
  }
}

export class Streamer {
  root = new THREE.Group();
  terrain!: Terrain;
  world!: World;
  streets: any;
  tiles = new Map<string, Tile>();
  private byKey = new Map<string, TileInfo>();
  private workers: Worker[] = [];
  private busy: number[] = [];
  private queue: TileInfo[] = [];
  private nextId = 1;
  private pending = new Map<number, Tile>();
  private mask = new Uint8Array(32 * 32);
  private maskTex = new THREE.DataTexture(this.mask, 32, 32, THREE.RedFormat, THREE.UnsignedByteType);
  private mats = { bld: buildingMaterial(), ground: groundMaterial(), base: groundMaterial(), mark: markMaterial(), fence: fenceMaterial() };
  private pools: Record<string, Pool> = {};
  private carPools: { paint: Pool; glass: Pool; trim: Pool }[] = [];
  private propPools: Pool[] = [];
  private lastPoolFocus = new THREE.Vector3(1e9, 0, 1e9);
  private farCars!: Pool;
  /** draw distances (m): full trees, trees that cast shadows, full parked cars, simple parked cars */
  lod = { tree: 300, treeShadow: 110, car: 180, farCar: 600 };
  private dirty = true;
  markDirty() { this.dirty = true; }
  /** round patches (x, z, radius) kept free of trees, e.g. a yard the game adds */
  clearings: { x: number; z: number; r: number }[] = [];
  /** round patches kept free of parked cars, e.g. in front of a gate */
  noParking: { x: number; z: number; r: number }[] = [];
  homes: number[][] = [];
  /** streets raised over water (see bridges.ts) */
  bridges = Bridges.from(null);
  /** [x, z, radius]: area that gets modelled window frames, sills and storefronts */
  detail: number[] | null = null;
  radius = 2;
  physicsRadius = 1;
  onTileReady?: (t: Tile) => void;
  onPhysics?: (t: Tile) => void;
  overview?: THREE.Texture;
  lampHead!: THREE.MeshStandardMaterial;
  sigMats: THREE.MeshBasicMaterial[] = [];

  constructor(public base: string, public physics: Physics) {
    this.maskTex.needsUpdate = true; U.tileMask.value = this.maskTex;
    this.mats.base.polygonOffset = false;
    this.root.name = 'world';
  }

  async init(onProgress?: (s: string) => void) {
    onProgress?.('Loading world index');
    this.world = await (await fetch(this.base + 'world.json')).json();
    for (const t of this.world.tiles) this.byKey.set(KEY(t.tx, t.tz), t);
    this.homes = (this.world.homeSites ?? []).map((h: any) => (h.building ? [h.building.x, h.building.z] : [h.x, h.z]));
    onProgress?.('Loading terrain');
    const tbuf = await (await fetch(this.base + 'terrain.bin')).arrayBuffer();
    this.terrain = Terrain.fromBuffer(tbuf.slice(0));
    this.streets = await (await fetch(this.base + 'streets.json')).json().catch(() => null);
    const bridges = await fetch(this.base + 'bridges.json').then((r) => (r.ok ? r.json() : null)).catch(() => null);
    this.bridges = Bridges.from(bridges);
    const n = Math.max(2, Math.min(4, (navigator.hardwareConcurrency || 4) - 1));
    await Promise.all(Array.from({ length: n }, () => new Promise<void>((res) => {
      const w = new Worker(new URL('./meshWorker.ts', import.meta.url), { type: 'module' });
      w.onmessage = (e) => { if (e.data.type === 'ready') { res(); w.onmessage = (ev) => this.onWorker(this.workers.indexOf(w), ev.data); } };
      w.postMessage({ type: 'init', base: new URL(this.base, location.href).href, terrain: tbuf.slice(0), bridges });
      this.workers.push(w); this.busy.push(0);
    })));
    onProgress?.('Building the skyline');
    await this.buildFar();
    this.buildPools();
  }

  // ------------------------------------------------------------------ far LOD
  private async buildFar() {
    const W = this.world.bounds[2] + 33, H = this.world.bounds[3] + 33;
    // far terrain from the coarse block, textured with the overview map
    const cb = this.terrain.blocks[this.terrain.blocks.length - 1];
    const g = new THREE.BufferGeometry(); const pos = new Float32Array(cb.w * cb.n * 3); const idx: number[] = [];
    for (let j = 0; j < cb.n; j++) for (let i = 0; i < cb.w; i++) { const o = (j * cb.w + i) * 3; pos[o] = cb.x0 + i * cb.step; pos[o + 1] = cb.h[j * cb.w + i] - 0.6; pos[o + 2] = cb.z0 + j * cb.step; }
    for (let j = 0; j < cb.n - 1; j++) for (let i = 0; i < cb.w - 1; i++) { const a = j * cb.w + i, b = a + 1, c = a + cb.w + 1, d = a + cb.w; idx.push(a, c, b, a, d, c); }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    this.overview = await new THREE.TextureLoader().loadAsync(this.base + 'overview.webp').catch(() => new THREE.Texture());
    this.overview.colorSpace = THREE.SRGBColorSpace; this.overview.anisotropy = 8;
    const tile = (x: number, z: number) => { const i = Math.floor(x / 500), j = Math.floor(z / 500); return i < 0 || j < 0 || i > 31 || j > 31 ? -1 : j * 32 + i; };
    for (const m of cellMeshes(g, splitCells(pos, gridKey(pos, 500, idx), idx), farTerrainMaterial(this.overview, { W, H }))) {
      const { min, max } = m.geometry.boundingBox!, under = new Set<number>();
      for (let z = min.z; ; z = Math.min(z + 500, max.z)) { for (let x = min.x; ; x = Math.min(x + 500, max.x)) { under.add(tile(x, z)); if (x >= max.x) break; } if (z >= max.z) break; }
      this.addFar(m, 'farTerrain', [...under]);
    }
    // ocean around the harbour region and beyond the map edge
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(60000, 60000).rotateX(-Math.PI / 2), groundMaterial());
    const k = new Float32Array(4).fill(14); sea.geometry.setAttribute('aKind', new THREE.BufferAttribute(k, 1));
    sea.position.set(18000, -1.2, 4000); sea.name = 'sea'; this.root.add(sea);

    // far city: every building as a simplified prism
    const buf = await (await fetch(this.base + 'far.bin')).arrayBuffer();
    const { header, arrays } = unpack(buf);
    const ring = arrays.ring as Int32Array, pt = arrays.pt as Uint16Array, info = arrays.info as Float32Array, col = arrays.col as Int32Array;
    const off = header.offset ?? -200, sc = header.scale ?? 0.25;
    const P: number[] = [], N: number[] = [], C: number[] = [], Wl: number[] = [], I: number[] = [], B: number[] = [];
    const nb = ring.length / 2;
    for (let b = 0; b < nb; b++) {
      const ps = ring[b * 2], pn = ring[b * 2 + 1];
      const h = info[b * 4], gnd = info[b * 4 + 1], rh = info[b * 4 + 3];
      const fac = col[b * 3], rc = col[b * 3 + 1], style = col[b * 3 + 2] & 255, roof = col[b * 3 + 2] >> 8;
      const xs: number[] = [], zs: number[] = []; let cxs = 0, czs = 0;
      for (let v = 0; v < pn; v++) { const x = pt[(ps + v) * 2] * sc + off, z = pt[(ps + v) * 2 + 1] * sc + off; xs.push(x); zs.push(z); cxs += x; czs += z; }
      cxs /= pn; czs /= pn;
      let area = 0; for (let v = 0; v < pn; v++) { const u = (v + 1) % pn; area += xs[v] * zs[u] - xs[u] * zs[v]; }
      const ccw = area > 0; // in x-east/z-south a positive shoelace means clockwise seen from above
      const eave = roof === 0 ? h : Math.max(2.6, h - rh);
      const fr = ((fac >> 16) & 255) / 255, fg = ((fac >> 8) & 255) / 255, fb = (fac & 255) / 255;
      const rr = ((rc >> 16) & 255) / 255, rg = ((rc >> 8) & 255) / 255, rbb = (rc & 255) / 255;
      const seed = hash(b * 1.37) * 100;
      let along = 0;
      for (let v = 0; v < pn; v++) {
        const u = (v + 1) % pn; let ax = xs[v], az = zs[v], bx = xs[u], bz = zs[u];
        if (ccw) { [ax, bx] = [bx, ax]; [az, bz] = [bz, az]; }
        const len = Math.hypot(bx - ax, bz - az); if (len < 0.05) continue;
        const nx = (bz - az) / len, nz = -(bx - ax) / len;
        const y0 = gnd - 1.5, y1 = gnd + eave;
        const quad = [[ax, y0, az, 0], [bx, y0, bz, len], [bx, y1, bz, len], [ax, y0, az, 0], [bx, y1, bz, len], [ax, y1, az, 0]];
        for (const q of quad) { P.push(q[0], q[1], q[2]); N.push(nx, 0, nz); C.push(fr, fg, fb); Wl.push(along + q[3], czs); I.push(style, along + q[3], seed, gnd); B.push(cxs); }
        along += len;
      }
      // roof: fan from centroid, raised to a point for pitched roofs
      const top = gnd + eave, apex = roof === 0 ? top : gnd + h;
      for (let v = 0; v < pn; v++) {
        const u = (v + 1) % pn; const tri = ccw ? [[xs[u], zs[u]], [xs[v], zs[v]]] : [[xs[v], zs[v]], [xs[u], zs[u]]];
        const a = new THREE.Vector3(tri[0][0], top, tri[0][1]), bb = new THREE.Vector3(tri[1][0], top, tri[1][1]), c = new THREE.Vector3(cxs, apex, czs);
        const n = new THREE.Vector3().subVectors(c, a).cross(new THREE.Vector3().subVectors(bb, a)).normalize(); if (n.y < 0) n.negate();
        for (const p of [a, c, bb]) { P.push(p.x, p.y, p.z); N.push(n.x, n.y, n.z); C.push(rr, rg, rbb); Wl.push(0, czs); I.push(style, 0, seed, gnd); B.push(cxs); }
      }
    }
    const fg2 = new THREE.BufferGeometry();
    fg2.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); fg2.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); fg2.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
    fg2.setAttribute('aWall', new THREE.Float32BufferAttribute(Wl, 2)); fg2.setAttribute('aInfo', new THREE.Float32BufferAttribute(I, 4)); fg2.setAttribute('aBase', new THREE.Float32BufferAttribute(B, 1));
    // one piece per 500 m tile, by the building's centre: the same test the shader uses to hide it
    const at = (v: number) => tile(B[v], Wl[v * 2 + 1]); const parts = splitCells(P, (t) => at(t * 3));
    cellMeshes(fg2, parts, buildingMaterial({ far: true })).forEach((m, i) => this.addFar(m, 'farCity', [at(parts.index[parts.cells[i * CELL_STRIDE]])]));
  }
  /** a piece of the far scenery and the tiles that replace it (-1: off the tile map, never replaced) */
  private addFar(mesh: THREE.Mesh, name: string, tiles: number[]) { mesh.name = name; this.root.add(mesh); this.farTiles.push({ mesh, tiles }); }

  // ------------------------------------------------------------------ instanced pools
  private buildPools() {
    const trees = treeModels(); const leafMat = foliageMaterial(); const cardMat = foliageMaterial({ map: leafTexture() }); const barkMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
    // near trees in two sets: the ones close enough to cast sun shadows, and the rest
    trees.forEach((t, i) => { for (const sh of ['', 'n']) { this.pools['trunk' + sh + i] = new Pool(this.root, t.trunk, barkMat, 1000, sh === ''); this.pools['leaf' + sh + i] = new Pool(this.root, t.leaves, t.cards ? cardMat : leafMat, 1000, sh === ''); } });
    this.pools.farTree = new Pool(this.root, farTree(), cardMat, 8000, false);
    const lamp = lampModel(); const metal = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.6 });
    this.lampHead = new THREE.MeshStandardMaterial({ color: 0xfff6e0, emissive: 0xffd9a0, emissiveIntensity: 0, roughness: 0.2, transparent: true, opacity: 0.92 });
    this.pools.lamp = new Pool(this.root, lamp.pole, metal, 1000); this.pools.lampHead = new Pool(this.root, lamp.head, this.lampHead, 1000, false);
    const sig = signalModel();
    this.pools.sig = new Pool(this.root, sig.pole, metal, 300);
    for (const k of ['red', 'amber', 'green'] as const) { const m = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.2, toneMapped: false }); this.sigMats.push(m); this.pools['sig_' + k] = new Pool(this.root, sig[k], m, 300, false); }
    const props = propModels(this.world.kinds.props); const propMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.15 });
    this.propPools = props.map((g) => new Pool(this.root, g, propMat, 200));
    // parked cars: one pool per type (paint coloured per instance)
    const civ = CAR_TYPES.slice(0, 9);
    for (const T of civ) {
      const M = buildCarModel(T); const w = wheelGeo(M.wr);
      const wheels = mergeGeometries([[M.wf, 1], [M.wf, -1], [M.wb, 1], [M.wb, -1]].map(([x, s]) => { const g = w.clone(); if (s < 0) g.rotateY(Math.PI); g.translate(x, M.wr, s * M.wz); return g; }))!;
      const trimAll = mergeGeometries([M.trim, M.interior, wheels].map((g) => { const n = g.clone(); for (const k of Object.keys(n.attributes)) if (!['position', 'normal', 'color'].includes(k)) n.deleteAttribute(k); return n; }))!;
      const paint = M.paint.clone(); const pc = paint.attributes.color as THREE.BufferAttribute; for (let i = 0; i < pc.count; i++) pc.setXYZ(i, 1, 1, 1);
      this.carPools.push({ paint: new Pool(this.root, paint, paintMaterial(M.seams, M.belt, M.hl), 100, true, true), glass: new Pool(this.root, M.glass, glassMat, 100, false), trim: new Pool(this.root, trimAll, trimMat, 100) });
    }
    // distant parked cars: a simple two-box body, no shadow
    this.farCars = new Pool(this.root, lowCarGeo(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.3 }), 600, false, true);
    this.allPools = [...Object.values(this.pools), ...this.propPools, ...this.carPools.flatMap((c) => [c.paint, c.glass, c.trim]), this.farCars];
  }

  carTypeOf(v: number) { const t = v % 9; const T = CAR_TYPES[t]; return { type: t, color: T.cols[(v >> 3) % T.cols.length] }; }

  private rebuildPools(focus: THREE.Vector3) {
    this.dirty = false; this.lastPoolFocus.copy(focus);
    const ready = [...this.tiles.values()].filter((t) => t.state === 'ready' && t.data);
    const NEAR = this.lod.tree ** 2, SH = this.lod.treeShadow ** 2, CAR = this.lod.car ** 2, FARCAR = this.lod.farCar ** 2;
    const count = (k: string) => ready.reduce((a, t) => a + t.data[k].length / 6, 0);
    const nt = count('iTree'); for (let i = 0; i < 4; i++) for (const sh of ['', 'n']) { this.pools['trunk' + sh + i].begin(nt); this.pools['leaf' + sh + i].begin(nt); } this.pools.farTree.begin(nt);
    const nl = count('iLamp'); this.pools.lamp.begin(nl); this.pools.lampHead.begin(nl);
    glow.lamps.length = 0;
    const ns = count('iSig'); for (const k of ['sig', 'sig_red', 'sig_amber', 'sig_green']) this.pools[k].begin(ns);
    for (const p of this.propPools) p.begin(count('iProp'));
    { const n = count('iCar'); for (const c of this.carPools) { c.paint.begin(n); c.glass.begin(n); c.trim.begin(n); } this.farCars.begin(n); }
    for (const t of ready) {
      const D = t.data;
      const tr = D.iTree as Float32Array;
      for (let i = 0; i < tr.length; i += 6) {
        const x = tr[i], y = tr[i + 1], z = tr[i + 2], r = tr[i + 3], s = Math.max(0.5, tr[i + 4]), k = tr[i + 5];
        if (this.clearings.length && this.clearings.some((c) => (x - c.x) ** 2 + (z - c.z) ** 2 < c.r * c.r)) continue;
        const d2 = (x - focus.x) ** 2 + (z - focus.z) ** 2;
        if (d2 < NEAR) { const v = k >= 1 ? 3 : Math.floor(hash(x + z * 7.1) * 3); const sh = d2 < SH ? '' : 'n'; this.pools['trunk' + sh + v].push(x, y - 0.1, z, r, s); this.pools['leaf' + sh + v].push(x, y - 0.1, z, r, s); }
        else this.pools.farTree.push(x, y, z, r, s);
      }
      const lp = D.iLamp as Float32Array;
      for (let i = 0; i < lp.length; i += 6) { this.pools.lamp.push(lp[i], lp[i + 1], lp[i + 2], lp[i + 3]); this.pools.lampHead.push(lp[i], lp[i + 1], lp[i + 2], lp[i + 3]); glow.lamps.push({ x: lp[i], y: lp[i + 1] + 3.9, z: lp[i + 2], s: 24 }); }
      const sg = D.iSig as Float32Array;
      for (let i = 0; i < sg.length; i += 6) for (const k of ['sig', 'sig_red', 'sig_amber', 'sig_green']) this.pools[k].push(sg[i], sg[i + 1], sg[i + 2], sg[i + 3]);
      for (const p of t.props) this.propPools[p.k]?.push(p.x, p.y, p.z, p.rot);
      for (const c of t.cars) {
        if (c.taken) continue; const d2 = (c.x - focus.x) ** 2 + (c.z - focus.z) ** 2; if (d2 > FARCAR) continue; _c.set(c.color);
        if (d2 > CAR) { this.farCars.push(c.x, c.y, c.z, c.rot, 1, _c); continue; }
        const P = this.carPools[c.type]; P.paint.push(c.x, c.y, c.z, c.rot, 1, _c); P.glass.push(c.x, c.y, c.z, c.rot); P.trim.push(c.x, c.y, c.z, c.rot);
      }
    }
    this.culledAt.w = 2; // cull again before the next frame
  }

  private allPools: Pool[] = [];
  private culledAt = new THREE.Vector4(0, 0, 0, 2); private culledDir = new THREE.Vector3();
  private cullCam = new THREE.PerspectiveCamera(); private frustum = new THREE.Frustum(); private farTiles: { mesh: THREE.Mesh; tiles: number[] }[] = [];
  /** Once per drawn frame, after the camera has moved: pick the instances and far tiles that can be seen. The view
   *  tested is a little wider than the real one, so small camera moves need no new pass. */
  cull(cam: THREE.PerspectiveCamera, focus: THREE.Vector3, shadowRadius: number) {
    cam.updateMatrixWorld(); const e = cam.matrixWorld.elements, dx = -e[8], dy = -e[9], dz = -e[10], at = this.culledAt, f = cam.fov * 100 + cam.aspect;
    if (at.w !== 2 && at.w === f && (e[12] - at.x) ** 2 + (e[13] - at.y) ** 2 + (e[14] - at.z) ** 2 < 1.5 * 1.5 && this.culledDir.x * dx + this.culledDir.y * dy + this.culledDir.z * dz > 0.9994) return;
    at.set(e[12], e[13], e[14], f); this.culledDir.set(dx, dy, dz);
    const c = this.cullCam; c.fov = Math.min(170, cam.fov + 6); c.aspect = cam.aspect * 1.08; c.near = cam.near; c.far = cam.far; c.updateProjectionMatrix();
    this.frustum.setFromProjectionMatrix(_m.multiplyMatrices(c.projectionMatrix, cam.matrixWorldInverse));
    const v: View = { planes: this.frustum.planes, x: focus.x, z: focus.z, shadow: shadowRadius ? shadowRadius + 30 : 0 };
    for (const p of this.allPools) p.cull(v);
    // the shader already hides far buildings and terrain where a detailed tile stands; skip drawing those altogether
    for (const t of this.farTiles) t.mesh.visible = !t.tiles.every((i) => this.mask[i]);
  }

  // ------------------------------------------------------------------ tile lifecycle
  update(focus: THREE.Vector3, dt: number, night: number, time: number) {
    const T = 500; const ftx = focus.x / T, ftz = focus.z / T;
    const R = this.radius;
    const want = new Set<string>();
    const order: [number, TileInfo][] = [];
    for (let dz = -R - 1; dz <= R + 1; dz++) for (let dx = -R - 1; dx <= R + 1; dx++) {
      const tx = Math.floor(ftx) + dx, tz = Math.floor(ftz) + dz; const info = this.byKey.get(KEY(tx, tz)); if (!info) continue;
      const d = Math.hypot(tx + 0.5 - ftx, tz + 0.5 - ftz); if (d > R + 0.75) continue;
      want.add(info.f.replace(/\.bin$/, '')); order.push([d, info]);
    }
    order.sort((a, b) => a[0] - b[0]);
    for (const [, info] of order) { const k = KEY(info.tx, info.tz); if (!this.tiles.has(k)) this.request(info); }
    // unload with hysteresis
    for (const [k, t] of this.tiles) {
      const d = Math.hypot(t.info.tx + 0.5 - ftx, t.info.tz + 0.5 - ftz);
      if (d > R + 1.6) this.unload(k, t);
      else if (t.state === 'ready') {
        const phys = Math.abs(t.info.tx + 0.5 - ftx) < this.physicsRadius + 1 && Math.abs(t.info.tz + 0.5 - ftz) < this.physicsRadius + 1;
        if (phys && !t.physics) this.addPhysics(t); else if (!phys && t.physics && d > this.physicsRadius + 1.4) this.dropPhysics(t);
      }
    }
    this.pump();
    if (this.dirty || this.lastPoolFocus.distanceToSquared(focus) > 40 * 40) this.rebuildPools(focus);
    // lights
    this.lampHead.emissiveIntensity = night * 3.2;
    const ph = (time % 30) / 30; const st = ph < 0.45 ? 2 : ph < 0.55 ? 1 : 0; // green, amber, red
    this.sigMats.forEach((m, i) => { m.opacity = (i === 0 && st === 0) || (i === 1 && st === 1) || (i === 2 && st === 2) ? 1 : 0.15; });
  }

  private request(info: TileInfo) {
    const k = KEY(info.tx, info.tz);
    const t: Tile = { key: k, info, state: 'loading', group: new THREE.Group(), colliders: [], physics: false, cars: [], props: [] };
    this.tiles.set(k, t); this.queue.push(info);
  }
  private pump() {
    for (let w = 0; w < this.workers.length && this.queue.length; w++) {
      if (this.busy[w]) continue;
      const info = this.queue.shift()!; const t = this.tiles.get(KEY(info.tx, info.tz)); if (!t) { w--; continue; }
      const id = this.nextId++; this.pending.set(id, t); this.busy[w] = id;
      this.workers[w].postMessage({ type: 'tile', id, file: info.f, tx: info.tx, tz: info.tz, cx: info.cx, cz: info.cz, homes: this.homes, detail: this.detail });
    }
  }
  private onWorker(w: number, d: any) {
    this.busy[w] = 0;
    const t = this.pending.get(d.id); this.pending.delete(d.id);
    if (!t || this.tiles.get(t.key) !== t) { this.pump(); return; }
    if (d.type === 'error') { console.warn('tile failed', t.info.f, d.error); t.state = 'ready'; this.pump(); return; }
    this.buildTile(t, d); this.pump();
  }

  private mesh(pos: Float32Array, nrm: Float32Array, mat: THREE.Material, extra: Record<string, [Float32Array | Uint32Array, number]> = {}, index?: Uint32Array) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    for (const k in extra) g.setAttribute(k, new THREE.BufferAttribute(extra[k][0], extra[k][1]));
    if (index) g.setIndex(new THREE.BufferAttribute(index, 1));
    g.computeBoundingSphere(); const m = new THREE.Mesh(g, mat); m.receiveShadow = true; return m;
  }

  private buildTile(t: Tile, d: any) {
    const G = t.group; G.name = 'tile ' + t.key;
    const base = this.mesh(d.tPos, d.tNrm, this.mats.base, { aKind: [new Float32Array(d.tPos.length / 3).fill(3), 1] }, d.tIdx); G.add(base);
    if (d.gPos?.length) G.add(this.mesh(d.gPos, d.gNrm, this.mats.ground, { aKind: [d.gKind, 1] }));
    if (d.mPos?.length) G.add(this.mesh(d.mPos, d.mNrm, this.mats.mark, { color: [d.mCol, 3] }));
    if (d.bPos?.length) {
      // t.bMesh holds the shared vertices and is not drawn itself; the cells are (padded, as falling buildings lean out)
      const b = this.mesh(d.bPos, d.bNrm, this.mats.bld, { color: [d.bCol, 3], aWall: [d.bWall, 2], aInfo: [d.bInfo, 4], aBase: [d.bBase, 1] }); t.bMesh = b;
      for (const m of cellMeshes(b.geometry, { index: d.bIdx, cells: d.bCells }, this.mats.bld, 12)) { m.castShadow = true; G.add(m); }
    }
    if (d.fPos?.length) { const f = this.mesh(d.fPos, d.fNrm, this.mats.fence, { aKind: [d.fKind, 1], aUv: [d.fUv, 2] }); f.castShadow = true; G.add(f); }
    t.data = d;
    const cars = d.iCar as Float32Array;
    for (let i = 0; i < cars.length; i += 6) { const v = cars[i + 5]; const { type, color } = this.carTypeOf(v); t.cars.push({ id: t.key + ':' + i / 6, x: cars[i], y: cars[i + 1], z: cars[i + 2], rot: cars[i + 3], v, type, color, taken: this.noParking.some((n) => (cars[i] - n.x) ** 2 + (cars[i + 2] - n.z) ** 2 < n.r * n.r) }); }
    const pr = d.iProp as Float32Array;
    for (let i = 0; i < pr.length; i += 6) t.props.push({ x: pr[i], y: pr[i + 1], z: pr[i + 2], rot: pr[i + 3], k: pr[i + 5] });
    this.root.add(G); t.state = 'ready';
    this.mask[t.info.tz * 32 + t.info.tx] = 255; this.maskTex.needsUpdate = true;
    this.dirty = true; this.onTileReady?.(t);
  }

  private addPhysics(t: Tile) {
    const d = t.data; if (!d) return; t.physics = true; const out = t.colliders;
    out.push(this.physics.addHeightfield(t.info.tx * 500, t.info.tz * 500, d.tN, d.tS, d.tH));
    const dk = d.dPos as Float32Array | undefined; // bridge decks
    if (dk?.length) {
      const idx = new Uint32Array(dk.length / 3); for (let i = 0; i < idx.length; i++) idx[i] = i;
      const desc = RAPIER.ColliderDesc.trimesh(dk, idx); if (desc) out.push(this.physics.world.createCollider(desc.setFriction(1.0).setCollisionGroups(groups(CG.WORLD, 0xffff))));
    }
    const c = d.col as Float32Array;
    const bc = t.bCols = new Map();
    for (let i = 0; i < c.length;) {
      const n = c[i + 3], k = c[i + 4]; const pts = Array.from(c.subarray(i + 5, i + 5 + n * 2)); const s0 = out.length;
      this.physics.addFootprint(pts, c[i + 1], c[i + 2], out);
      const mine = bc.get(k) ?? []; for (let j = s0; j < out.length; j++) mine.push(out[j]); bc.set(k, mine);
      i += 5 + n * 2;
    }
    const f = d.fCol as Float32Array;
    for (let i = 0; i < f.length; i += 6) this.physics.addSegmentWall(f[i], f[i + 1], f[i + 2], f[i + 3], f[i + 4], f[i + 5], 0.15, out);
    for (const p of t.props) {
      const s = PROP_SOLID[this.world.kinds.props[p.k]]; if (!s) continue;
      out.push(this.physics.world.createCollider(RAPIER.ColliderDesc.cuboid(s[0], s[1], s[2]).setTranslation(p.x, p.y + s[1], p.z).setRotation(quatY(p.rot))));
    }
    for (const car of t.cars) if (!car.taken) this.carCollider(car);
    this.onPhysics?.(t);
  }
  carCollider(car: ParkedCar) {
    const T = CAR_TYPES[car.type];
    car.collider = this.physics.world.createCollider(RAPIER.ColliderDesc.cuboid(T.L / 2, T.H / 2 - 0.1, T.W / 2).setTranslation(car.x, car.y + T.H / 2, car.z).setRotation(quatY(car.rot)));
  }
  private dropPhysics(t: Tile) {
    t.physics = false; this.physics.remove(t.colliders); t.colliders = []; t.bCols = undefined;
    for (const c of t.cars) if (c.collider) { this.physics.world.removeCollider(c.collider, false); c.collider = undefined; }
  }
  private unload(k: string, t: Tile) {
    if (t.physics) this.dropPhysics(t);
    this.root.remove(t.group);
    t.group.traverse((o) => { if ((o as THREE.Mesh).geometry) (o as THREE.Mesh).geometry.dispose(); });
    this.tiles.delete(k); this.queue = this.queue.filter((q) => KEY(q.tx, q.tz) !== k);
    this.mask[t.info.tz * 32 + t.info.tx] = 0; this.maskTex.needsUpdate = true; this.dirty = true;
  }

  /** nearest parked car to (x,z) within r metres */
  nearestParked(x: number, z: number, r = 4): ParkedCar | null {
    let best: ParkedCar | null = null, bd = r * r;
    const tx = Math.floor(x / 500), tz = Math.floor(z / 500);
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const t = this.tiles.get(KEY(tx + dx, tz + dz)); if (!t) continue;
      for (const c of t.cars) { if (c.taken) continue; const d = (c.x - x) ** 2 + (c.z - z) ** 2; if (d < bd) { bd = d; best = c; } }
    }
    return best;
  }
  /** every parked car within r metres of (x,z) */
  parkedNear(x: number, z: number, r: number, out: ParkedCar[] = []) {
    out.length = 0; const tx = Math.floor(x / 500), tz = Math.floor(z / 500);
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const t = this.tiles.get(KEY(tx + dx, tz + dz)); if (!t) continue;
      for (const c of t.cars) if (!c.taken && (c.x - x) ** 2 + (c.z - z) ** 2 < r * r) out.push(c);
    }
    return out;
  }
  take(c: ParkedCar) { c.taken = true; if (c.collider) { this.physics.world.removeCollider(c.collider, false); c.collider = undefined; } this.dirty = true; }

  /** true once the tile under (x,z) has colliders */
  /** how far the paving at (x, z) is raised above the street-level ground (0.16 on a sidewalk) */
  walkLift(x: number, z: number) {
    const d = this.tiles.get(KEY(Math.floor(x / 500), Math.floor(z / 500)))?.data; const o = d?.wOrg as Float32Array | undefined; if (!o) return 0;
    const i = Math.floor((x - o[0]) / 0.5), j = Math.floor((z - o[1]) / 0.5); if (i < 0 || j < 0 || i >= o[2] || j >= o[3]) return 0;
    const k = j * o[2] + i; return (d.wBits[k >> 3] >> (k & 7)) & 1 ? 0.16 : 0;
  }
  /** street level at (x, z): the terrain, raised on bridges */
  surface(x: number, z: number) { return this.terrain.height(x, z) + this.bridges.lift(x, z); }
  /** metres from (x, z) to the nearest shore when it is in water, -1 on dry land or where the tile isn't loaded */
  shoreDist(x: number, z: number) {
    const d = this.tiles.get(KEY(Math.floor(x / 500), Math.floor(z / 500)))?.data; const o = d?.aqOrg as number[] | undefined; if (!o) return -1;
    const i = Math.floor(x - o[0]), j = Math.floor(z - o[1]); if (i < 0 || j < 0 || i >= o[2] || j >= o[2]) return -1;
    const v = (d.aq as Uint8Array)[j * o[2] + i]; return v ? v / 10 : -1;
  }
  groundReady(x: number, z: number) { const t = this.tiles.get(KEY(Math.floor(x / 500), Math.floor(z / 500))); return !!t && t.physics; }
  loadedCount() { let n = 0; for (const t of this.tiles.values()) if (t.state === 'ready') n++; return n; }
  pendingCount() { return this.queue.length + this.pending.size; }
}

/** a low-detail parked car for distances where the full model is a few pixels: body and cabin */
function lowCarGeo() {
  const parts: THREE.BufferGeometry[] = [];
  const box = (sx: number, sy: number, sz: number, x: number, y: number, c: number) => { const g = new THREE.BoxGeometry(sx, sy, sz).translate(x, y, 0); g.deleteAttribute('uv'); const n = g.attributes.position.count; g.setAttribute('color', new THREE.Float32BufferAttribute(new Array(n * 3).fill(c), 3)); parts.push(g); };
  box(4.5, 0.75, 1.8, 0, 0.6, 1); box(2.3, 0.55, 1.6, -0.2, 1.25, 0.12); box(4.0, 0.36, 1.7, 0, 0.26, 0.05);
  return mergeGeometries(parts)!;
}
