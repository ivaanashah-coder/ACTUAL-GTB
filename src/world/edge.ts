// The edge of the map (public/world/edge.json and backdrop.bin, from scripts/edge.mjs). Along the outline
// of the city: concrete barriers with construction fencing and an invisible wall, so nothing leaves the
// map; where a street runs out of the city, a road block of striped barricades, a ROAD CLOSED sign and
// cones. Beyond it the city carries on: paved ground, the streets going on outwards, and blocks of
// buildings styled on the real ones nearby (drawn like the far city, but never hidden).
import * as THREE from 'three';
import { Terrain } from './terrain';
import { Physics, type RAPIER } from '../physics/physics';
import { buildingMaterial, groundMaterial } from '../render/materials';
import { unpack } from '../core/binfmt';
import { prismArrays } from './prisms';

export interface EdgeExit { x: number; z: number; dx: number; dz: number; w: number; name: string }
export interface EdgeData {
  outline: [number, number][];
  exits: EdgeExit[];
  ground: { cell: number; runs: [number, number, number][] };
  roads: { x: number; z: number; dx: number; dz: number; w: number; L: number }[];
}

/** split triangle soup into meshes of about `size` metres so each can be culled on its own */
function chunks(attrs: Record<string, { a: number[]; n: number }>, size: number, mat: THREE.Material, name: string) {
  const P = attrs.position.a, nt = P.length / 9; const groups = new Map<string, number[]>();
  for (let t = 0; t < nt; t++) {
    const x = (P[t * 9] + P[t * 9 + 3] + P[t * 9 + 6]) / 3, z = (P[t * 9 + 2] + P[t * 9 + 5] + P[t * 9 + 8]) / 3;
    const k = Math.floor(x / size) + ',' + Math.floor(z / size); let g = groups.get(k); if (!g) groups.set(k, (g = [])); g.push(t);
  }
  const out: THREE.Mesh[] = [];
  for (const ts of groups.values()) {
    const g = new THREE.BufferGeometry();
    for (const [k, { a, n }] of Object.entries(attrs)) {
      const arr = new Float32Array(ts.length * 3 * n); let o = 0;
      for (const t of ts) for (let i = 0; i < 3 * n; i++) arr[o++] = a[t * 3 * n + i];
      g.setAttribute(k, new THREE.BufferAttribute(arr, n));
    }
    g.computeBoundingSphere(); const m = new THREE.Mesh(g, mat); m.name = name; m.receiveShadow = true; out.push(m);
  }
  return out;
}

function canvasTex(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const c = cv.getContext('2d')!; draw(c);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

export function buildEdge(root: THREE.Object3D, T: Terrain, physics: Physics, E: EdgeData, backdrop: ArrayBuffer | null) {
  const colliders: RAPIER.Collider[] = [];
  const O = E.outline; const n = O.length; if (n < 3) return colliders;
  const inPoly = (x: number, z: number) => { let c = false; for (let i = 0, j = n - 1; i < n; j = i++) { const [xi, zi] = O[i], [xj, zj] = O[j]; if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c; } return c; };

  // ---------------- the city beyond: buildings, paved ground, the streets going on
  if (backdrop) {
    const { header, arrays } = unpack(backdrop); const { P, N, C, Wl, I, B } = prismArrays(header, arrays);
    // per-vertex arrays to per-triangle-vertex groups for chunking
    const ms = chunks({ position: { a: P, n: 3 }, normal: { a: N, n: 3 }, color: { a: C, n: 3 }, aWall: { a: Wl, n: 2 }, aInfo: { a: I, n: 4 }, aBase: { a: B, n: 1 } }, 500, buildingMaterial({ far: true, keep: true }), 'edgeCity');
    for (const m of ms) { m.castShadow = false; root.add(m); }
  }
  {
    const P: number[] = [], N: number[] = [], K: number[] = []; const nv = [0, 1, 0];
    const v = (x: number, z: number, y: number, k: number) => { P.push(x, T.height(x, z) + y, z); T.normal(x, z, nv); N.push(nv[0], nv[1], nv[2]); K.push(k); };
    const quad = (a: number[], b: number[], c: number[], d: number[], y: number, k: number) => { v(a[0], a[1], y, k); v(c[0], c[1], y, k); v(b[0], b[1], y, k); v(a[0], a[1], y, k); v(d[0], d[1], y, k); v(c[0], c[1], y, k); };
    const S = E.ground.cell;
    for (const [x0, z, cnt] of E.ground.runs) for (let i = 0; i < cnt; i++) {
      const x = x0 + i * S; // 4 m pieces so the paving follows the terrain
      for (let q = 0; q < S; q += 4) for (let r = 0; r < S; r += 4) quad([x + q, z + r], [x + q + 4, z + r], [x + q + 4, z + r + 4], [x + q, z + r + 4], 0.05, 17);
    }
    // the streets carried on past the edge: asphalt, from where the street stops to 480 m out
    for (const r of E.roads) {
      const nx = -r.dz, nz = r.dx, hw = r.w / 2;
      for (let s = 0; s < r.L; s += 4) {
        const a = [r.x + r.dx * s, r.z + r.dz * s], b = [r.x + r.dx * (s + 4), r.z + r.dz * (s + 4)];
        quad([a[0] + nx * hw, a[1] + nz * hw], [a[0] - nx * hw, a[1] - nz * hw], [b[0] - nx * hw, b[1] - nz * hw], [b[0] + nx * hw, b[1] + nz * hw], 0.09, 15);
      }
    }
    for (const m of chunks({ position: { a: P, n: 3 }, normal: { a: N, n: 3 }, aKind: { a: K, n: 1 } }, 500, groundMaterial(), 'edgeGround')) root.add(m);
  }

  // ---------------- along the outline: concrete barriers, construction fencing, an invisible wall
  {
    // walk the outline every 3.05 m; outward is the side that isn't in the city
    const spots: { x: number; z: number; a: number; ox: number; oz: number }[] = [];
    let carry = 0;
    for (let i = 0; i < n; i++) {
      const [ax, az] = O[i], [bx, bz] = O[(i + 1) % n]; const L = Math.hypot(bx - ax, bz - az); if (L < 0.01) continue;
      const dx = (bx - ax) / L, dz = (bz - az) / L; let ox = -dz, oz = dx;
      if (inPoly((ax + bx) / 2 + ox * 3, (az + bz) / 2 + oz * 3)) { ox = -ox; oz = -oz; }
      for (let s = carry; s < L; s += 3.05) spots.push({ x: ax + dx * s, z: az + dz * s, a: Math.atan2(dx, dz), ox, oz });
      carry = (carry - L) % 3.05; if (carry < 0) carry += 3.05;
      // the wall: from well below the ground to 120 m up
      const y0 = Math.min(T.height(ax, az), T.height(bx, bz)) - 20;
      physics.addSegmentWall(ax + ox * 0.8, az + oz * 0.8, bx + ox * 0.8, bz + oz * 0.8, y0, 140, 1.0, colliders);
    }
    // a jersey barrier, 3 m long, along z
    const prof = new THREE.Shape([[-0.3, 0], [0.3, 0], [0.3, 0.08], [0.13, 0.33], [0.08, 0.81], [-0.08, 0.81], [-0.13, 0.33], [-0.3, 0.08]].map(([x, y]) => new THREE.Vector2(x, y)));
    const jersey = new THREE.ExtrudeGeometry(prof, { depth: 3.0, bevelEnabled: false }); jersey.translate(0, 0, -1.5);
    const jerseyMat = new THREE.MeshStandardMaterial({ color: 0xb8b4aa, roughness: 0.92 });
    // construction fence panel: green mesh on posts, 2.4 m tall, just outside the barrier
    const net = canvasTex(128, 128, (c) => {
      c.fillStyle = 'rgba(20,58,34,0.82)'; c.fillRect(0, 0, 128, 128);
      c.strokeStyle = 'rgba(8,30,16,0.9)'; c.lineWidth = 1; for (let i = 0; i < 128; i += 8) { c.beginPath(); c.moveTo(i, 0); c.lineTo(i, 128); c.moveTo(0, i); c.lineTo(128, i); c.stroke(); }
    }); net.wrapS = net.wrapT = THREE.RepeatWrapping; net.repeat.set(3, 2.4);
    const fence = new THREE.PlaneGeometry(3.05, 2.2).rotateY(Math.PI / 2); fence.translate(0, 1.35, 0);
    const fenceMat = new THREE.MeshStandardMaterial({ map: net, transparent: true, side: THREE.DoubleSide, roughness: 0.9, depthWrite: true, alphaTest: 0.05 });
    const post = new THREE.BoxGeometry(0.06, 2.5, 0.06); post.translate(0, 1.25, -1.52);
    const postMat = new THREE.MeshStandardMaterial({ color: 0x777b7f, metalness: 0.6, roughness: 0.5 });
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
    for (let c0 = 0; c0 < spots.length; c0 += 160) { // runs of 160 so each run is culled on its own
      const run = spots.slice(c0, c0 + 160);
      const parts: [THREE.BufferGeometry, THREE.Material, number][] = [[jersey, jerseyMat, 0], [fence, fenceMat, 0.9], [post, postMat, 0.9]];
      for (const [g, mat, off] of parts) {
        const im = new THREE.InstancedMesh(g, mat, run.length); im.name = 'edgeBarrier';
        run.forEach((s, i) => { const x = s.x + s.ox * off, z = s.z + s.oz * off; Q.setFromAxisAngle(Y, s.a); M.compose(new THREE.Vector3(x, T.height(x, z) - 0.03, z), Q, one); im.setMatrixAt(i, M); });
        im.castShadow = g === jersey; im.receiveShadow = true; im.computeBoundingSphere(); root.add(im);
      }
    }
  }

  // ---------------- road blocks where streets leave the city
  if (E.exits.length) {
    const stripes = canvasTex(256, 32, (c) => {
      c.fillStyle = '#f4f4f0'; c.fillRect(0, 0, 256, 32); c.fillStyle = '#e8661c';
      for (let i = -32; i < 256 + 32; i += 32) { c.beginPath(); c.moveTo(i, 32); c.lineTo(i + 16, 32); c.lineTo(i + 32, 0); c.lineTo(i + 16, 0); c.fill(); }
    });
    const sign = canvasTex(256, 128, (c) => {
      c.fillStyle = '#f4f4f0'; c.fillRect(0, 0, 256, 128); c.strokeStyle = '#111'; c.lineWidth = 8; c.strokeRect(6, 6, 244, 116);
      c.fillStyle = '#111'; c.font = 'bold 50px Arial, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('ROAD', 128, 40); c.fillText('CLOSED', 128, 90);
    });
    const board = new THREE.BoxGeometry(2.0, 0.22, 0.04); const boardMat = new THREE.MeshStandardMaterial({ map: stripes, roughness: 0.6 });
    const leg = new THREE.BoxGeometry(0.06, 1.15, 0.06); const legMat = new THREE.MeshStandardMaterial({ color: 0xe9e9e4, roughness: 0.7 });
    const signG = new THREE.BoxGeometry(1.2, 0.6, 0.03); const signMat = new THREE.MeshStandardMaterial({ map: sign, roughness: 0.6 });
    const cone = new THREE.ConeGeometry(0.17, 0.7, 12); cone.translate(0, 0.35, 0);
    const coneMat = new THREE.MeshStandardMaterial({ color: 0xff5a14, roughness: 0.6, emissive: 0x401000 });
    const items: { g: THREE.BufferGeometry; m: THREE.Material; at: THREE.Matrix4[] }[] = [
      { g: board, m: boardMat, at: [] }, { g: leg, m: legMat, at: [] }, { g: signG, m: signMat, at: [] }, { g: cone, m: coneMat, at: [] }];
    const Y = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
    const put = (k: number, x: number, y: number, z: number, yaw: number, tilt = 0) => {
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(tilt, yaw, 0, 'YXZ')); items[k].at.push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, one));
    };
    for (const e of E.exits) {
      const nx = -e.dz, nz = e.dx, yaw = Math.atan2(-nz, nx); // boards run across the road, facing along it
      const span = e.w + 3; const cnt = Math.max(2, Math.ceil(span / 2.1));
      const bx = e.x - e.dx * 3, bz = e.z - e.dz * 3; // just inside the edge
      for (let i = 0; i < cnt; i++) {
        const o = -span / 2 + (i + 0.5) * (span / cnt); const x = bx + nx * o, z = bz + nz * o, g = T.height(x, z);
        put(0, x, g + 0.95, z, yaw); put(0, x, g + 0.62, z, yaw);
        for (const s of [-0.85, 0.85]) for (const f of [-0.18, 0.18]) put(1, x + nx * s + e.dx * f, g + 0.55, z + nz * s + e.dz * f, yaw, f > 0 ? 0.28 : -0.28);
        if (i === Math.floor(cnt / 2)) put(2, x, g + 1.45, z, yaw);
      }
      const wall = [bx + nx * (span / 2), bz + nz * (span / 2), bx - nx * (span / 2), bz - nz * (span / 2)];
      physics.addSegmentWall(wall[0], wall[1], wall[2], wall[3], T.height(bx, bz) - 1, 2.4, 0.3, colliders);
      // cones in front, staggered
      const cc = Math.max(3, Math.ceil(e.w / 1.8));
      for (let i = 0; i < cc; i++) { const o = -e.w / 2 + (i + 0.5) * (e.w / cc); const back = 2.2 + (i % 2) * 0.8; const x = bx - e.dx * back + nx * o, z = bz - e.dz * back + nz * o; put(3, x, T.height(x, z), z, 0); }
    }
    for (const it of items) {
      if (!it.at.length) continue; const im = new THREE.InstancedMesh(it.g, it.m, it.at.length); im.name = 'roadBlock';
      it.at.forEach((m, i) => im.setMatrixAt(i, m)); im.castShadow = true; im.receiveShadow = true; im.computeBoundingSphere(); root.add(im);
    }
  }
  return colliders;
}
