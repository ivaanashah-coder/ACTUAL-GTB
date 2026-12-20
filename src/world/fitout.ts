// The insides of the businesses around Coolidge Corner, one look per kind of place, so walking into a
// pizzeria shows a brick oven and slices under glass, a sushi bar has a fish case and stools, a phone
// store has display tables of lit phones, a nail salon has manicure tables and a wall of polish, and so on.
// Which business is which kind of place comes from shopTypes.ts. Everything here is in the room's frame:
// the door is at the origin, the room runs to z = -10 and x = -6..6, and the counter with the clerk is on
// the right (x 3.1..4.1, z -1.5..-5.7), so layouts keep clear of it.
import * as THREE from 'three';
import { G, groups, RAPIER, quatY } from '../physics/physics';
import type { Interiors, StoreFront } from './interior';
import { M, textTexture, D, H, W } from './interior';
import type { ShopType } from './shopTypes';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

type Floor = readonly [string, string, number?];
export interface Style { wall: number; floor: Floor; wood?: boolean; warm?: boolean; counter?: number; top?: number; back?: 'box' | 'pack' | 'bottle' }
const WOOD: Floor = ['#8a6440', '#7a5636', 6], DARKWOOD: Floor = ['#4a3222', '#3e2a1c', 6], WHITE: Floor = ['#e8e6e1', '#dcdad4', 6];
const CHECK: Floor = ['#f0ece4', '#1c1c1c', 10], TERRA: Floor = ['#b5643c', '#a85a34', 8], GREY: Floor = ['#d9d6cf', '#bcb8b0', 8];
const CONCRETE: Floor = ['#a9a8a4', '#a2a19d', 4], CARPET: Floor = ['#5a5f6a', '#565b66', 16];

export const STYLE: Record<ShopType, Style> = {
  pizza: { wall: 0xe7d9c0, floor: CHECK, counter: 0x8a3a2a, back: 'box' }, sushi: { wall: 0xe8dcc4, floor: WOOD, wood: true, warm: true, counter: 0xb89668, top: 0xd8c09a },
  hibachi: { wall: 0x3a2a24, floor: DARKWOOD, wood: true, warm: true, counter: 0x2a1a12, back: 'bottle' }, noodles: { wall: 0x2e2a28, floor: DARKWOOD, wood: true, warm: true, counter: 0x6a1c18 },
  chinese: { wall: 0x8a1c1c, floor: DARKWOOD, wood: true, warm: true, counter: 0x2a1a12, back: 'box' }, korean: { wall: 0x3a3632, floor: CONCRETE, warm: true, counter: 0x2a2a2a },
  icecream: { wall: 0xf6e4ea, floor: CHECK, counter: 0xf2f2f2, top: 0xbcd8e8 }, bakery: { wall: 0xf3e6d0, floor: TERRA, counter: 0xe8dcc8, back: 'box' },
  bagels: { wall: 0xe9d6b4, floor: TERRA, counter: 0x7a4a2a, back: 'box' }, deli: { wall: 0xefe8d6, floor: CHECK, counter: 0x7a5a3c, back: 'box' },
  burger: { wall: 0xf2e2b8, floor: GREY, counter: 0xc8282a, back: 'box' }, tacos: { wall: 0xf0b838, floor: TERRA, counter: 0x2a7a4a, back: 'bottle' },
  middleeast: { wall: 0xe8d4a8, floor: TERRA, counter: 0x3a5a7a, back: 'box' }, creperie: { wall: 0xdfe8ee, floor: CHECK, counter: 0x2a3a5a, back: 'box' },
  juice: { wall: 0xe8f4dc, floor: WHITE, counter: 0x7ab848, back: 'bottle' }, restaurant: { wall: 0x6a3a2a, floor: DARKWOOD, wood: true, warm: true, counter: 0x3a2418, back: 'bottle' },
  indian: { wall: 0xb8541c, floor: DARKWOOD, wood: true, warm: true, counter: 0x4a2414, back: 'bottle' }, seafood: { wall: 0x1f4a6a, floor: WOOD, wood: true, warm: true, counter: 0x6a4a2a, back: 'bottle' },
  coffee: { wall: 0xc9b28f, floor: WOOD, wood: true, warm: true, counter: 0x4a3222, back: 'box' }, bubbletea: { wall: 0xf4ece0, floor: WHITE, counter: 0xe8d8c0, back: 'bottle' },
  teahouse: { wall: 0xe8e0cc, floor: WOOD, wood: true, warm: true, counter: 0x5a4028, back: 'box' }, pub: { wall: 0x2f3a2a, floor: DARKWOOD, wood: true, warm: true, counter: 0x4a2c1a, top: 0x23140c, back: 'bottle' },
  winebar: { wall: 0x3a1c22, floor: DARKWOOD, wood: true, warm: true, counter: 0x2a1a14, top: 0x1a1210, back: 'bottle' },
  phone: { wall: 0xf4f4f4, floor: WHITE, counter: 0xe8e8e8, top: 0xffffff, back: 'box' }, clothing: { wall: 0xece6dc, floor: WOOD, wood: true, counter: 0xe0d8cc, back: 'box' },
  comics: { wall: 0x2a3a5a, floor: CARPET, counter: 0x3a3a3a, back: 'pack' }, games: { wall: 0x1e1e24, floor: CARPET, counter: 0x222228, back: 'box' },
  shoes: { wall: 0xeee8de, floor: WOOD, wood: true, counter: 0xe0d8cc, back: 'box' }, jewelry: { wall: 0xe8dfd0, floor: CARPET, warm: true, counter: 0x1c1c1c, top: 0xe8e8e8, back: 'box' },
  books: { wall: 0x3e4a3a, floor: WOOD, wood: true, warm: true, counter: 0x5a4028, back: 'box' }, stationery: { wall: 0xf2efe8, floor: WOOD, wood: true, counter: 0xd8c8a8, back: 'box' },
  gifts: { wall: 0xe8e0d0, floor: WOOD, wood: true, warm: true, counter: 0x8a6a4a, back: 'box' }, toys: { wall: 0xdcecf8, floor: ['#f2d24a', '#4aa8e8', 8], counter: 0xe84a3a, back: 'box' },
  eyewear: { wall: 0xf2f2f2, floor: WHITE, counter: 0xd8d8d8, back: 'box' }, mattress: { wall: 0xdde4ec, floor: CARPET, counter: 0xe8e8e8, back: 'box' },
  lighting: { wall: 0x2a2a2e, floor: GREY, warm: true, counter: 0x3a3a3a, back: 'box' }, gallery: { wall: 0xf8f8f6, floor: WOOD, wood: true, counter: 0xf0f0f0, top: 0xffffff },
  pharmacy: { wall: 0xf2f2f0, floor: GREY, counter: 0xd8d8d8, back: 'pack' }, office: { wall: 0xe4e0d8, floor: CARPET, counter: 0x5a4a3a }, photo: { wall: 0x2a2a2a, floor: CONCRETE, counter: 0x3a3a3a },
  grocery: { wall: 0xe9e4d6, floor: GREY, counter: 0x6a7a5a, back: 'pack' }, liquor: { wall: 0x3a2a22, floor: DARKWOOD, wood: true, warm: true, counter: 0x4a2c1a, back: 'bottle' },
  oils: { wall: 0xeae2cc, floor: TERRA, warm: true, counter: 0x6a4a2a, back: 'bottle' }, vitamins: { wall: 0xf0f6f0, floor: GREY, counter: 0x4aa868, back: 'bottle' },
  bank: { wall: 0xe8e4dc, floor: GREY, counter: 0x3a3a3a }, post: { wall: 0xe8ecf2, floor: GREY, counter: 0x2a4a8a, back: 'box' },
  cleaners: { wall: 0xe8eef2, floor: GREY, counter: 0x5a6a7a }, tailor: { wall: 0xece4d8, floor: WOOD, wood: true, counter: 0x6a5a4a, back: 'box' },
  eyedoctor: { wall: 0xf0f4f6, floor: WHITE, counter: 0xd8dee4, back: 'box' }, travel: { wall: 0xdcecf4, floor: CARPET, counter: 0x2a6a9a },
  hair: { wall: 0xe9dede, floor: ['#ecebe8', '#161616', 8], counter: 0x7a5a3c, back: 'bottle' }, nails: { wall: 0xf6e8ec, floor: WHITE, counter: 0xf2f2f2, back: 'bottle' },
  spa: { wall: 0xeee6dc, floor: WOOD, wood: true, warm: true, counter: 0xe8dcc8, back: 'bottle' }, gym: { wall: 0x2b2f36, floor: ['#26272a', '#202124', 8], counter: 0x2a2a2a },
  pilates: { wall: 0xf4f0ea, floor: WOOD, wood: true, counter: 0xe0d8cc }, barre: { wall: 0xf2e8ec, floor: WOOD, wood: true, counter: 0xe8e0e4 },
  yoga: { wall: 0xece2d0, floor: WOOD, wood: true, warm: true, counter: 0x8a6a4a },
};

const _v = new THREE.Vector3(); const m4 = new THREE.Matrix4(); const q = new THREE.Quaternion(); const e = new THREE.Euler(); const sc = new THREE.Vector3(); const pp = new THREE.Vector3(); const col = new THREE.Color();
const glow = (c: number, i = 1) => new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: i });
const GLASS = () => new THREE.MeshStandardMaterial({ color: 0xdff0ff, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.28 });

export function fitOut(I: Interiors, s: StoreFront, t: ShopType, rnd: () => number, menu: string[] | null) {
  const F = new Fit(I, s, rnd);
  if (menu) {
    // the menu goes on the back wall, or on the left wall where the back wall has a bar or a sushi counter
    const side = t === 'pub' || t === 'winebar' || t === 'noodles' || t === 'sushi';
    if (side) F.board(menu, -W / 2 + 0.03, 2.1, -4, Math.PI / 2, 2.6, 1.4, '#141414', '#f4f0e4'); else F.board(menu, -3.6, 2.1, -D + 0.02, 0, 2.6, 1.4);
  }
  (BUILD[t] ?? BUILD.gifts!)(F, t);
}

/** a small kit for laying out a room */
class Fit {
  constructor(public I: Interiors, public s: StoreFront, public rnd: () => number) {}
  get room() { return this.I.room; }
  box(w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material, solid = false, cast = true) { return this.I.box(w, h, d, x, y, z, mat, solid, cast); }
  /** a collider only: a box w x h x d standing on the floor at x,z */
  solid(w: number, h: number, d: number, x: number, z: number, y = 0) {
    const s = this.s; this.I.world(s, x, y + h / 2, z, _v);
    this.I.cols.push(this.I.phys.world.createCollider(RAPIER.ColliderDesc.cuboid(w / 2, h / 2, d / 2).setTranslation(_v.x, _v.y, _v.z).setRotation(quatY(Math.atan2(s.fx, s.fz))).setCollisionGroups(groups(G.WORLD, 0xffff)).setFriction(0.6)));
  }
  mesh(geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, ry = 0, rx = 0, rz = 0) {
    const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.castShadow = true; m.receiveShadow = true; this.room.add(m); return m;
  }
  /** many copies of one shape: [x, y, z, rotY?, sx?, sy?, sz?, colour?] each */
  many(geo: THREE.BufferGeometry, mat: THREE.Material, items: number[][], cast = false) {
    if (!items.length) return; const im = new THREE.InstancedMesh(geo, mat, items.length);
    items.forEach((it, i) => {
      e.set(0, it[3] ?? 0, 0); q.setFromEuler(e); sc.set(it[4] ?? 1, it[5] ?? 1, it[6] ?? 1); pp.set(it[0], it[1], it[2]); m4.compose(pp, q, sc); im.setMatrixAt(i, m4);
      if (it[7] !== undefined) im.setColorAt(i, col.setHex(it[7]));
    });
    im.castShadow = cast; im.receiveShadow = true; this.room.add(im); return im;
  }
  /** a lit board with lines of text: menus, price lists, signs */
  board(lines: string[], x: number, y: number, z: number, ry: number, w: number, h: number, bg = '#1c1c1c', fg = '#f4f0e4', font = 'bold 84px Helvetica, Arial, sans-serif') {
    const tex = textTexture(lines, bg, fg, 768, Math.round(768 * h / w), font);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.3 }));
    m.position.set(x, y, z); m.rotation.y = ry; this.room.add(m); return m;
  }
  picture(draw: (x: CanvasRenderingContext2D, w: number, h: number) => void, x: number, y: number, z: number, ry: number, w: number, h: number, frame = 0x1c1c1c, lit = 0.15) {
    const c = document.createElement('canvas'); c.width = 256; c.height = Math.round(256 * h / w); draw(c.getContext('2d')!, c.width, c.height);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: lit, roughness: 0.6 }));
    m.position.set(x, y, z); m.rotation.y = ry; this.room.add(m);
    if (frame >= 0) { const f = new THREE.Mesh(new THREE.BoxGeometry(w + 0.08, h + 0.08, 0.03), M(frame, 0.5)); f.position.copy(m.position); f.rotation.y = ry; f.translateZ(-0.02); this.room.add(f); }
    return m;
  }
  light(x: number, y: number, z: number, c = 0xfff0dd, i = 6, r = 5) { const L = new THREE.PointLight(c, i, r, 1.8); L.position.set(x, y, z); this.room.add(L); this.I.lights.push(L); }
  /** dining tables with chairs; round = café tables, cloth = a tablecloth colour */
  tables(spots: number[][], o: { top?: number; cloth?: number; chair?: number; round?: boolean; seats?: number; candle?: boolean } = {}) {
    const top = M(o.cloth ?? o.top ?? 0x3a2a1e, o.cloth ? 0.9 : 0.5), cm = M(o.chair ?? 0x1e1e1e, 0.6);
    for (const [x, z] of spots) {
      if (o.round) this.mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.04, 24), top, x, 0.76, z); else this.box(o.cloth ? 1.2 : 1.1, o.cloth ? 0.3 : 0.05, o.cloth ? 1.2 : 1.1, x, o.cloth ? 0.49 : 0.74, z, top);
      this.box(0.1, 0.74, 0.1, x, 0, z, cm); this.box(0.6, 0.03, 0.6, x, 0, z, cm, false, false);
      this.solid(o.round ? 0.9 : 1.1, 0.8, o.round ? 0.9 : 1.1, x, z);
      if (o.candle) { this.mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.1, 8), glow(0xffd8a0, 1.2), x, 0.84, z); }
      const n = o.seats ?? 2;
      for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; const cx = x + Math.sin(a) * 0.85, cz = z + Math.cos(a) * 0.85; this.chair(cx, cz, a, cm); }
    }
  }
  chair(x: number, z: number, a: number, cm: THREE.Material) {
    this.box(0.45, 0.05, 0.45, x, 0.45, z, cm); const g = this.box(0.45, 0.5, 0.05, x + Math.sin(a) * 0.2, 0.5, z + Math.cos(a) * 0.2, cm); g.rotation.y = a;
    for (const lx of [-0.18, 0.18]) for (const lz of [-0.18, 0.18]) this.box(0.04, 0.45, 0.04, x + lx, 0, z + lz, cm, false, false);
  }
  stools(pts: number[][], seat = 0x8a1c1c, h = 0.75) { for (const [x, z] of pts) { this.mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.06, 16), M(seat, 0.6), x, h, z); this.mesh(new THREE.CylinderGeometry(0.03, 0.03, h, 8), M(0x888888, 0.3, 0.8), x, h / 2, z); } }
  /** a bar or food counter along the back wall from x0 to x1, depth d, with stools in front */
  backBar(x0: number, x1: number, top: number, body: number, stools = true, z = -D + 1.3) {
    const w = x1 - x0, cx = (x0 + x1) / 2;
    this.box(w, 1.05, 0.6, cx, 0, z, M(body, 0.55), true); this.box(w + 0.1, 0.05, 0.75, cx, 1.05, z + 0.05, M(top, 0.3, 0.1));
    if (stools) { const pts: number[][] = []; for (let x = x0 + 0.4; x < x1 - 0.2; x += 0.75) pts.push([x, z + 0.75]); this.stools(pts); }
  }
  /** a glass display case: base, glass box, and what's inside drawn by fill(x0,x1,y,z) */
  glassCase(x: number, z: number, len: number, h: number, base: number, fill?: (x0: number, x1: number, y: number, z: number) => void, alongZ = false) {
    const w = alongZ ? 0.7 : len, d = alongZ ? len : 0.7;
    this.box(w, 0.85, d, x, 0, z, M(base, 0.5), true); this.box(w, h, d, x, 0.85, z, GLASS(), false, false);
    this.box(w + 0.02, 0.03, d + 0.02, x, 0.85 + h, z, M(0xcccccc, 0.2, 0.8), false, false);
    const L = new THREE.Mesh(new THREE.BoxGeometry(alongZ ? 0.05 : len - 0.1, 0.02, alongZ ? len - 0.1 : 0.05), glow(0xffffff, 1.5)); L.position.set(x, 0.85 + h - 0.03, z); this.room.add(L);
    fill?.(alongZ ? z - len / 2 + 0.1 : x - len / 2 + 0.1, alongZ ? z + len / 2 - 0.1 : x + len / 2 - 0.1, 0.87, alongZ ? x : z);
  }
  /** wall shelving along the left wall (x=-6) from z0 to z1 with items placed by fill */
  wallShelf(z0: number, z1: number, levels: number[], mat = M(0xd8d8d8, 0.5, 0.2), depth = 0.45, x = -W / 2 + depth / 2) {
    const len = Math.abs(z1 - z0), cz = (z0 + z1) / 2; this.box(depth, levels[levels.length - 1] + 0.5, 0.04, x, 0, z0, mat, false); this.box(depth, levels[levels.length - 1] + 0.5, 0.04, x, 0, z1, mat, false);
    for (const y of levels) this.box(depth, 0.03, len, x, y - 0.03, cz, mat, false, false);
    this.solid(depth, 2, len, x, cz);
  }
  /** shelving along the back wall (z=-D) from x0 to x1 */
  backShelf(x0: number, x1: number, levels: number[], mat = M(0xd8d8d8, 0.5, 0.2), depth = 0.45) {
    const len = x1 - x0, cx = (x0 + x1) / 2, z = -D + depth / 2;
    for (const x of [x0, x1]) this.box(0.04, levels[levels.length - 1] + 0.5, depth, x, 0, z, mat, false);
    for (const y of levels) this.box(len, 0.03, depth, cx, y - 0.03, z, mat, false, false);
    this.solid(len, 2, depth, cx, z);
  }
  /** colourful little things in a row: books, boxes, jars, shoes... along z at x (or along x at z) */
  row(a: number, b: number, at: number, y: number, size: [number, number, number], pal: number[], alongX = false, gap = 0.02, jitter = 0.2, geo?: THREE.BufferGeometry, mat?: THREE.Material) {
    const items: number[][] = []; const step = (alongX ? size[0] : size[2]) + gap;
    for (let p = Math.min(a, b) + step / 2; p < Math.max(a, b) - step / 2; p += step) {
      const h = 1 - jitter / 2 + this.rnd() * jitter; const c = pal[Math.floor(this.rnd() * pal.length)];
      items.push(alongX ? [p, y + size[1] * h / 2, at, 0, 1, h, 1, c] : [at, y + size[1] * h / 2, p, 0, 1, h, 1, c]);
    }
    return this.many(geo ?? new THREE.BoxGeometry(size[0], size[1], size[2]), mat ?? new THREE.MeshStandardMaterial({ roughness: 0.6 }), items);
  }
  /** aisle shelving units with products on both sides */
  aisles(xs: number[], z0 = -7.6, z1 = -3.4, kind: 'box' | 'pack' | 'bottle' = 'box', h = 1.7) {
    const shelf = M(0xd8d8d8, 0.5, 0.3);
    for (const x of xs) { this.box(0.9, h, Math.abs(z1 - z0) + 0.4, x, 0, (z0 + z1) / 2, shelf, true); for (const side of [-1, 1]) this.I.products(x + side * 0.5, z0, z1, [0.12, 0.55, 0.98, 1.41].filter((y) => y < h - 0.2), kind === 'bottle' ? 0.12 : 0.22, kind === 'bottle' ? 0.26 : 0.28, kind, this.rnd, side < 0); }
  }
  fridges(x0: number, n: number, kind: 'box' | 'bottle' = 'bottle') {
    const fr = M(0x2a2e33, 0.4, 0.5); const fg = new THREE.MeshStandardMaterial({ color: 0xdfefff, emissive: 0xcfe6ff, emissiveIntensity: 0.55, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.35 });
    const w = n * 1.5; this.box(w, 2.3, 0.8, x0 + w / 2, 0, -D + 0.4, fr, true);
    for (let i = 0; i < n; i++) { const x = x0 + i * 1.5 + 0.75; this.box(1.4, 2, 0.04, x, 0.15, -D + 0.82, fg, false, false); this.box(0.04, 0.5, 0.05, x + 0.6, 0.9, -D + 0.86, M(0xcccccc, 0.2, 0.9), false, false); }
    for (const y of [0.25, 0.75, 1.25, 1.75]) { if (kind === 'bottle') bottles(this, x0 + 0.1, x0 + w - 0.1, -D + 0.55, y, true); else this.row(x0 + 0.1, x0 + w - 0.1, -D + 0.55, y, [0.14, 0.2, 0.18], BRIGHT, true, 0.03, 0.2); }
  }
  /** a person-shaped dummy for clothes */
  mannequin(x: number, z: number, top: number, ry = 0) {
    const skin = M(0xe8e0d4, 0.4), cl = M(top, 0.8);
    this.mesh(new THREE.CylinderGeometry(0.18, 0.2, 0.04, 16), M(0x222222, 0.4, 0.6), x, 0.02, z); this.mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.9, 8), M(0x222222, 0.4, 0.6), x, 0.47, z);
    this.mesh(new THREE.CapsuleGeometry(0.17, 0.5, 4, 12), cl, x, 1.25, z, ry); this.mesh(new THREE.SphereGeometry(0.11, 12, 10), skin, x, 1.75, z);
  }
  /** a clothes rail with garments hanging on it, along z at x */
  rail(x: number, z0: number, z1: number, pal: number[], long = false) {
    const steel = M(0xb8b8bc, 0.25, 0.9); const len = Math.abs(z1 - z0), cz = (z0 + z1) / 2;
    this.mesh(new THREE.CylinderGeometry(0.015, 0.015, len, 8), steel, x, 1.45, cz, 0, Math.PI / 2);
    for (const z of [z0, z1]) this.box(0.04, 1.45, 0.04, x, 0, z, steel, false, false);
    this.box(0.5, 0.03, 0.04, x, 0, z0, steel, false, false); this.box(0.5, 0.03, 0.04, x, 0, z1, steel, false, false);
    const items: number[][] = []; for (let z = Math.min(z0, z1) + 0.1; z < Math.max(z0, z1) - 0.05; z += 0.09) { const c = pal[Math.floor(this.rnd() * pal.length)]; const h = long ? 0.95 : 0.6 + this.rnd() * 0.15; items.push([x, 1.42 - h / 2, z, 0, 1, h, 1, c]); }
    this.many(new THREE.BoxGeometry(0.46, 1, 0.05), new THREE.MeshStandardMaterial({ roughness: 0.9 }), items, true);
    this.solid(0.5, 1.5, len, x, cz);
  }
}

const BOOKS = [0x8a2a2a, 0x2a4a7a, 0x2a6a4a, 0xc8a040, 0x1c1c1c, 0xe8e0d0, 0x6a3a6a, 0xd06a2a, 0x3a7a8a];
const BRIGHT = [0xe8402a, 0xf0c020, 0x2a7ae0, 0x30b060, 0xf08030, 0x9040c0, 0xe84a9a, 0x20c0c0];
const CLOTHES = [0x1c1c1c, 0xe8e4dc, 0x2a3a5a, 0x8a2a2a, 0x6a7a5a, 0xc8a080, 0x4a4a4a, 0xa8b8c8, 0xd8a0a8];
const STEEL = () => M(0xc8ccd0, 0.25, 0.9);

/** typical dining-room tables, avoiding the counter and the door */
const DINING = [[-4.3, -2.8], [-4.3, -5.6], [-1.3, -2.8], [-1.3, -5.6], [-4.3, -8.2], [-1.3, -8.2]];

type Builder = (F: Fit, t: ShopType) => void;
const BUILD: Partial<Record<ShopType, Builder>> = {
  // ---------- food ----------
  pizza(F) {
    // a domed brick oven in the back right corner with a fire inside, pies under the counter's sneeze guard
    const brick = M(0x9a4a32, 0.9); const ox = 4.2, oz = -8.6;
    F.box(2.2, 1, 1.8, ox, 0, oz, M(0x6a6a6a, 0.8), true);
    F.mesh(new THREE.SphereGeometry(1, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), brick, ox, 1, oz).scale.set(1.05, 0.85, 0.85);
    F.mesh(new THREE.CircleGeometry(0.32, 16, 0, Math.PI), new THREE.MeshBasicMaterial({ color: 0x0a0604 }), ox - 0.88, 1.02, oz, -Math.PI / 2);
    F.mesh(new THREE.SphereGeometry(0.16, 10, 8), glow(0xff7a20, 3), ox - 0.6, 1.08, oz); F.light(ox - 1.1, 1.3, oz, 0xff8a30, 5, 4);
    F.mesh(new THREE.CylinderGeometry(0.18, 0.18, 1.4, 12), brick, ox + 0.3, 1.9, oz);
    const pies: number[][] = []; for (let i = 0; i < 4; i++) pies.push([3.6, 1.1, -2 - i * 0.9]);
    F.many(new THREE.CylinderGeometry(0.34, 0.34, 0.03, 24), M(0xe0a040, 0.7), pies);
    F.many(new THREE.CylinderGeometry(0.3, 0.3, 0.035, 24), M(0xc8402a, 0.6), pies.map((p) => [p[0], p[1] + 0.01, p[2]]));
    F.box(0.04, 0.45, 3.8, 3.05, 1.05, -3.6, GLASS());
    F.tables(DINING.slice(0, 4), { top: 0xb02a2a, chair: 0x2a2a2a });
  },
  sushi(F) {
    // a sushi bar: a long counter across the back with a chilled glass case of fish on top, stools in front, lanterns
    F.backBar(-5.6, 2.6, 0xe8d4a8, 0x8a6a48, true, -D + 1.1);
    F.glassCase(-1.5, -D + 1.1, 6, 0.28, 0x8a6a48, (x0, x1, y, z) => { F.row(x0, x1, z, y + 0.18, [0.3, 0.05, 0.14], [0xf07848, 0xc8202a, 0xf4e8d8, 0xf0a060], true, 0.08, 0.1); });
    const lantern = glow(0xffe8c0, 0.9); for (const x of [-4.5, -1.5, 1.5]) { F.mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.45, 16), lantern, x, H - 0.6, -D + 2); }
    F.tables([[-4.3, -3], [-1.3, -3]], { top: 0x8a6a48, chair: 0x4a3222 });
    F.picture((x, w, h) => { x.fillStyle = '#f4ecd8'; x.fillRect(0, 0, w, h); x.strokeStyle = '#2a4a7a'; x.lineWidth = 5; for (let i = 0; i < 7; i++) { x.beginPath(); x.arc(w * (i / 6), h, h * 0.6, Math.PI, 0); x.stroke(); x.beginPath(); x.arc(w * (i / 6), h, h * 0.35, Math.PI, 0); x.stroke(); } }, -W / 2 + 0.03, 1.9, -7.5, Math.PI / 2, 2.4, 1);
  },
  hibachi(F) {
    // two teppanyaki tables: a steel griddle with a wooden ledge around it, chairs on three sides, a hood above
    for (const [x, z] of [[-3.4, -3.6], [-3.4, -7.6]]) {
      F.box(2.8, 0.8, 1.6, x, 0, z, M(0x2a1a12, 0.5), true); F.box(2.9, 0.05, 1.7, x, 0.8, z, M(0x8a6040, 0.4));
      F.box(1.8, 0.03, 0.9, x, 0.85, z - 0.2, STEEL()); F.box(2.2, 0.35, 1.2, x, H - 0.6, z - 0.2, STEEL());
      F.mesh(new THREE.CylinderGeometry(0.05, 0.08, 0.04, 12), glow(0xff8030, 0.7), x - 0.4, 0.89, z - 0.2);
      const cm = M(0x1a1a1a, 0.6); for (let i = 0; i < 4; i++) F.chair(x - 1.1 + i * 0.73, z + 1.25, 0, cm);
    }
    F.light(-3.4, 2.4, -3.8, 0xffd8a0, 6, 4); F.light(-3.4, 2.4, -7.8, 0xffd8a0, 6, 4);
  },
  noodles(F, t) {
    // a noodle bar: counter along the back with steaming bowls, red paper lanterns, small tables
    F.backBar(-5.6, 2.6, 0x2a2420, 0x6a1c18, true, -D + 1.1);
    const bowls: number[][] = []; for (let x = -5.2; x < 2.4; x += 0.75) bowls.push([x, 1.1 + 0.07, -D + 1.3]);
    F.many(new THREE.SphereGeometry(0.12, 12, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).rotateX(Math.PI), M(0xf2ede4, 0.3), bowls);
    F.many(new THREE.CircleGeometry(0.11, 12).rotateX(-Math.PI / 2), M(t === 'noodles' ? 0xc8803a : 0x8a3a1a, 0.4), bowls.map((b) => [b[0], b[1] - 0.01, b[2]]));
    for (const x of [-4.5, -2, 0.5]) F.mesh(new THREE.SphereGeometry(0.24, 14, 10), glow(0xd8302a, 0.8), x, H - 0.55, -5).scale.y = 1.25;
    F.tables([[-4.3, -3], [-1.3, -3], [-4.3, -5.8], [-1.3, -5.8]], { top: 0x2a2420, chair: 0x6a1c18 });
  },
  chinese(F) {
    // round tables with lazy susans and red lanterns, a lucky-cat on the counter
    for (const [x, z] of [[-4, -3.3], [-1, -3.3], [-4, -7], [-1, -7]]) {
      F.mesh(new THREE.CylinderGeometry(0.75, 0.75, 0.05, 28), M(0xf2ede4, 0.9), x, 0.76, z); F.mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.03, 20), M(0x6a4a2a, 0.4), x, 0.8, z);
      F.box(0.1, 0.74, 0.1, x, 0, z, M(0x2a1a12)); F.solid(1.4, 0.8, 1.4, x, z);
      for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI * 2 + 0.4; F.chair(x + Math.sin(a) * 1.05, z + Math.cos(a) * 1.05, a, M(0x6a1c18, 0.6)); }
      const st: number[][] = [[x + 0.15, 0.83, z], [x - 0.15, 0.83, z + 0.1]]; F.many(new THREE.CylinderGeometry(0.1, 0.1, 0.07, 14), M(0xc8a870, 0.8), st);
    }
    for (const x of [-4, -1, 2]) F.mesh(new THREE.SphereGeometry(0.26, 14, 10), glow(0xe02a1a, 0.9), x, H - 0.55, -5.2).scale.y = 1.2;
    F.mesh(new THREE.SphereGeometry(0.09, 10, 8), M(0xf0c020, 0.3, 0.6), 3.6, 1.15, -5.2);
  },
  korean(F) {
    // tables with a grill set into the middle and a copper extractor pipe dropping over each one
    for (const [x, z] of [[-4.3, -2.9], [-1.3, -2.9], [-4.3, -6], [-1.3, -6], [-4.3, -8.6]]) {
      F.box(1.3, 0.05, 1, x, 0.72, z, M(0x2a2a2a, 0.4)); F.box(1.2, 0.72, 0.9, x, 0, z, M(0x3a3a3a, 0.6), true);
      F.mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.03, 20), M(0x111111, 0.5, 0.7), x, 0.77, z); F.mesh(new THREE.TorusGeometry(0.18, 0.015, 6, 20), glow(0xff5020, 1.2), x, 0.785, z, 0, Math.PI / 2);
      F.mesh(new THREE.CylinderGeometry(0.09, 0.09, H - 1.5, 12), M(0xb87a4a, 0.3, 0.9), x, 1.5 + (H - 1.5) / 2, z); F.mesh(new THREE.CylinderGeometry(0.2, 0.09, 0.2, 14), M(0xb87a4a, 0.3, 0.9), x, 1.5, z);
      const cm = M(0x5a3a22, 0.7); F.chair(x, z + 0.85, 0, cm); F.chair(x, z - 0.85, Math.PI, cm);
    }
  },
  icecream(F) {
    // a dipping cabinet of tubs under curved glass across the front of the counter, cones on top, little café tables
    F.glassCase(2.2, -3.6, 3.8, 0.4, 0xf2f2f2, (z0, z1, y, x) => {
      const tubs: number[][] = []; const pal = [0xf6e8c8, 0x5a3220, 0xf0a0b8, 0xa8e0a0, 0xf0d040, 0xe8e8f0, 0xc84060, 0x9a6a40];
      for (let z = z0 + 0.15; z < z1; z += 0.34) for (const dx of [-0.17, 0.17]) tubs.push([x + dx, y + 0.06, z, 0, 1, 1, 1, pal[Math.floor(F.rnd() * pal.length)]]);
      F.many(new THREE.BoxGeometry(0.3, 0.12, 0.3), new THREE.MeshStandardMaterial({ roughness: 0.8 }), tubs);
    }, true);
    const cones: number[][] = []; for (let i = 0; i < 6; i++) cones.push([3.6, 1.18, -4.8 + i * 0.07]); F.many(new THREE.ConeGeometry(0.04, 0.16, 10).rotateX(Math.PI), M(0xc8904a, 0.8), cones);
    F.tables([[-4.3, -3], [-4.3, -6], [-1.5, -7.5]], { round: true, top: 0xffffff, chair: 0xf0a0b8 });
    F.picture((x, w, h) => { x.fillStyle = '#f9d2dc'; x.fillRect(0, 0, w, h); for (let i = 0; i < 5; i++) { const cx = w * (0.12 + i * 0.19); x.fillStyle = '#c8904a'; x.beginPath(); x.moveTo(cx - 14, h * 0.5); x.lineTo(cx + 14, h * 0.5); x.lineTo(cx, h * 0.9); x.fill(); x.fillStyle = ['#fff4e0', '#6a3a22', '#f8a0b0', '#a8e0a0', '#f0d040'][i]; x.beginPath(); x.arc(cx, h * 0.42, 18, 0, Math.PI * 2); x.fill(); } }, -W / 2 + 0.03, 1.8, -5, Math.PI / 2, 3, 0.9, 0xffffff);
  },
  bakery(F, t) {
    // a long pastry case, bread in baskets on racks along the left wall, a couple of café tables
    const pastry = [0xd89a50, 0xc8804a, 0xf0d8a8, 0x8a4a2a, 0xf4e8d8, 0xe8b0b8];
    F.glassCase(-1.5, -D + 1.2, 5.4, 0.5, 0xe8dcc8, (x0, x1, y, z) => {
      for (const dz of [-0.15, 0.15]) F.row(x0, x1, z + dz, y, [0.16, 0.08, 0.14], pastry, true, 0.06, 0.4, new THREE.SphereGeometry(0.08, 10, 6).scale(1, 0.6, 0.9) as THREE.BufferGeometry, new THREE.MeshStandardMaterial({ roughness: 0.75 }));
      F.row(x0, x1, z, y + 0.26, [0.18, 0.06, 0.18], pastry, true, 0.08, 0.3);
    });
    F.wallShelf(-2.5, -8, [0.6, 1.15, 1.7], M(0x8a6440, 0.7), 0.5);
    for (const y of [0.6, 1.15, 1.7]) F.row(-7.8, -2.7, -W / 2 + 0.25, y, [0.3, 0.12, t === 'bagels' ? 0.14 : 0.4], t === 'bagels' ? [0xd8a060, 0xc8904a, 0x8a5a30, 0xe8c890] : [0xc8803a, 0xd8a060, 0x9a5a2a], false, 0.04, 0.3,
      t === 'bagels' ? new THREE.TorusGeometry(0.07, 0.035, 8, 14).rotateX(Math.PI / 2) as THREE.BufferGeometry : new THREE.CapsuleGeometry(0.07, 0.25, 4, 8).rotateX(Math.PI / 2) as THREE.BufferGeometry, new THREE.MeshStandardMaterial({ roughness: 0.8 }));
    F.tables([[-2, -3], [-2, -5.6]], { round: true, top: 0xf4f0e8, chair: 0x3a3a3a });
  },
  bagels(F, t) { BUILD.bakery!(F, t); },
  creperie(F) {
    // round crêpe griddles on the counter, a fruit display, café tables
    for (const z of [-2.3, -3.4]) { F.mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.06, 28), M(0x1a1a1a, 0.4, 0.6), 3.5, 1.09, z); F.mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.01, 24), M(0xe8c070, 0.8), 3.5, 1.125, z); }
    const fruit: number[][] = []; const pal = [0xd8202a, 0xf0d040, 0x5a2a6a, 0xf08030];
    for (let i = 0; i < 18; i++) fruit.push([3.4 + (i % 3) * 0.12, 1.12, -4.6 - Math.floor(i / 3) * 0.12, 0, 1, 1, 1, pal[i % 4]]); F.many(new THREE.SphereGeometry(0.05, 8, 6), new THREE.MeshStandardMaterial({ roughness: 0.4 }), fruit);
    F.tables(DINING.slice(0, 4), { round: true, top: 0xf2f2f2, chair: 0x2a3a5a });
  },
  deli(F) {
    // a deli case of meats and salads, sandwich board, booth tables
    F.glassCase(-1.5, -D + 1.2, 5.4, 0.45, 0xe8e0d0, (x0, x1, y, z) => {
      F.row(x0, x1, z - 0.12, y + 0.08, [0.3, 0.16, 0.16], [0xc8605a, 0xd88a7a, 0xe8c8a0, 0x8a3a2a], true, 0.08, 0.1, new THREE.CylinderGeometry(0.08, 0.08, 0.3, 12).rotateZ(Math.PI / 2) as THREE.BufferGeometry, new THREE.MeshStandardMaterial({ roughness: 0.6 }));
      F.row(x0, x1, z + 0.15, y, [0.3, 0.08, 0.22], [0xf0e8c8, 0x8ab048, 0xe8a040, 0xf4f0e8], true, 0.06, 0.1);
    });
    F.tables([[-4.3, -3], [-1.3, -3], [-4.3, -5.8]], { top: 0x7a5a3c, chair: 0x8a2a2a });
  },
  burger(F) {
    // fast food: lit menu panels over the counter, a soda fountain, booths along the left wall
    for (let i = 0; i < 3; i++) F.board([['BURGERS', 'FRIES', 'SHAKES'][i]], 5.95, 2.5, -2.2 - i * 1.4, -Math.PI / 2, 1.3, 0.7, '#c8282a', '#fff4d8', 'bold 110px Helvetica, Arial, sans-serif');
    F.box(1.2, 1.5, 0.5, 4.6, 0, -8.9, M(0x2a2a2a, 0.4, 0.4), true); F.box(1, 0.4, 0.05, 4.6, 1, -8.63, glow(0x2a7ae0, 0.6));
    booths(F, 0xc8282a);
  },
  tacos(F) {
    for (let i = 0; i < 3; i++) F.board([['TACOS', 'BURRITOS', 'QUESADILLAS'][i]], 5.95, 2.5, -2.2 - i * 1.4, -Math.PI / 2, 1.3, 0.7, '#2a7a4a', '#fff4d8', 'bold 80px Helvetica, Arial, sans-serif');
    // a steam table of fillings on the counter, papel picado bunting across the ceiling
    const tray: number[][] = []; const pal = [0x8a3a1a, 0xc8a040, 0x3a7a3a, 0xf0e8d8, 0xb02a1a, 0x5a3a22]; for (let i = 0; i < 6; i++) tray.push([3.6, 1.07, -2 - i * 0.55, 0, 1, 1, 1, pal[i]]);
    F.many(new THREE.BoxGeometry(0.4, 0.04, 0.45), new THREE.MeshStandardMaterial({ roughness: 0.7 }), tray);
    const flags: number[][] = []; for (let x = -5.6; x < 2.6; x += 0.4) for (const z of [-3, -6]) flags.push([x, H - 0.4, z, 0, 1, 1, 1, BRIGHT[Math.floor(F.rnd() * BRIGHT.length)]]);
    F.many(new THREE.PlaneGeometry(0.3, 0.3), new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.9 }), flags);
    booths(F, 0xe07a20);
  },
  middleeast(F) {
    // a vertical shawarma spit glowing in front of its heater behind the counter, falafel fryer, tables
    F.mesh(new THREE.CylinderGeometry(0.16, 0.24, 0.7, 14), M(0x9a5a2a, 0.8), 5, 1.45, -7.8); F.mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.1, 8), STEEL(), 5, 1.45, -7.8);
    F.box(0.1, 0.9, 0.6, 5.5, 1.0, -7.8, glow(0xff6020, 1.4)); F.light(5.2, 1.5, -7.8, 0xff7a30, 4, 3);
    F.box(1.6, 1, 0.8, 4.6, 0, -9.4, STEEL(), true);
    F.tables(DINING.slice(0, 4), { top: 0x3a5a7a, chair: 0x2a2a2a });
    F.picture((x, w, h) => { const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#f0b860'); g.addColorStop(1, '#c8603a'); x.fillStyle = g; x.fillRect(0, 0, w, h); x.fillStyle = '#5a2a1a'; for (let i = 0; i < 6; i++) x.fillRect(i * w / 6 + 6, h * 0.55 - (i % 3) * 14, w / 6 - 12, h); }, -W / 2 + 0.03, 1.8, -5.5, Math.PI / 2, 2.4, 1.1);
  },
  juice(F) {
    // blenders lined up on the counter, crates of fruit and greens on the back wall, stools along the window
    for (let i = 0; i < 4; i++) { F.box(0.18, 0.2, 0.18, 3.6, 1.05, -2 - i * 0.5, M(0x2a2a2a, 0.4)); F.mesh(new THREE.CylinderGeometry(0.08, 0.06, 0.3, 12), GLASS(), 3.6, 1.4, -2 - i * 0.5); }
    produce(F, -5.4, 1.4);
    F.box(5, 0.05, 0.4, -2.5, 1.05, -0.4, M(0xe8e0d0, 0.4)); F.stools([[-4.5, -0.9], [-3.3, -0.9], [-2.1, -0.9], [-0.9, -0.9]], 0x7ab848, 0.75);
    F.tables([[-3, -4.5], [-0.8, -4.5]], { round: true, top: 0xffffff, chair: 0x7ab848 });
  },
  bubbletea(F) {
    // tea urns and a cup sealer on the counter, jars of tapioca, a wall of fruit-tea colours, stools
    for (let i = 0; i < 3; i++) F.mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.45, 14), STEEL(), 3.6, 1.28, -2 - i * 0.4);
    F.box(0.3, 0.45, 0.3, 3.6, 1.05, -3.8, M(0xe8e8e8, 0.3)); const jars: number[][] = []; for (let i = 0; i < 4; i++) jars.push([3.6, 1.15, -4.4 - i * 0.25, 0, 1, 1, 1, [0x1a120c, 0xf0e0c0, 0xa8d8a0, 0xf0a0a0][i]]);
    F.many(new THREE.CylinderGeometry(0.09, 0.09, 0.2, 12), new THREE.MeshStandardMaterial({ roughness: 0.2 }), jars);
    F.box(5, 0.05, 0.4, -2.5, 1.05, -0.4, M(0xe8d8c0, 0.4)); F.stools([[-4.5, -0.9], [-3.3, -0.9], [-2.1, -0.9], [-0.9, -0.9]], 0xf0a0b8, 0.75);
    F.tables([[-3, -4.8], [-0.8, -4.8], [-3, -7.3]], { round: true, top: 0xffffff, chair: 0xd8c0a0 });
    F.picture((x, w, h) => { const c = ['#f4d8b0', '#c8a078', '#a8d8a0', '#f0a0a0', '#f8e080', '#c8a0e0']; c.forEach((cc, i) => { x.fillStyle = cc; x.fillRect(i * w / 6, 0, w / 6, h); x.fillStyle = '#1a120c'; for (let j = 0; j < 6; j++) { x.beginPath(); x.arc(i * w / 6 + 8 + (j % 3) * 12, h - 12 - Math.floor(j / 3) * 10, 4, 0, 7); x.fill(); } }); }, -W / 2 + 0.03, 1.8, -5, Math.PI / 2, 3.2, 1, 0xffffff, 0.3);
  },
  coffee(F) {
    // espresso machine and grinders on the counter, pastry case, armchairs by the window, a community table
    F.box(0.75, 0.45, 0.5, 3.6, 1.06, -4.6, M(0xb8b8bc, 0.2, 0.9)); for (const dz of [-0.18, 0.18]) F.mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.3, 10), M(0x1c1c1c, 0.3), 3.6, 1.25, -5.15 + dz);
    F.glassCase(3.6, -2.4, 1.2, 0.35, 0x4a3222, (z0, z1, y, x) => F.row(z0, z1, x, y, [0.14, 0.08, 0.14], [0xd89a50, 0x8a4a2a, 0xf0d8a8], false, 0.05, 0.3), true);
    for (const [x, z] of [[-4.8, -1.6], [-3.2, -1.6]]) { const cm = M(0x5a3a2a, 0.85); F.box(0.8, 0.42, 0.8, x, 0, z, cm, true); F.box(0.8, 0.5, 0.2, x, 0.42, z - 0.32, cm); for (const dx of [-0.35, 0.35]) F.box(0.12, 0.25, 0.8, x + dx, 0.42, z, cm); }
    F.mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.45, 18), M(0x3a2a1e, 0.5), -4, 0.22, -1.6);
    F.box(3.6, 0.06, 1, -2.8, 0.74, -6.5, M(0x8a6440, 0.5)); F.solid(3.6, 0.8, 1, -2.8, -6.5); for (const dx of [-1.6, 1.6]) F.box(0.08, 0.74, 0.8, -2.8 + dx, 0, -6.5, M(0x2a2a2a));
    for (let i = 0; i < 4; i++) for (const s of [-1, 1]) F.chair(-4.2 + i * 0.95, -6.5 + s * 0.85, s > 0 ? 0 : Math.PI, M(0x2a2a2a, 0.6));
    const cups: number[][] = []; for (let i = 0; i < 4; i++) cups.push([-4 + i * 0.9, 0.82, -6.4]); F.many(new THREE.CylinderGeometry(0.045, 0.035, 0.1, 10), M(0xf4f4f4, 0.3), cups);
  },
  teahouse(F) {
    // a wall of tea tins, low wooden tables with tea sets
    F.wallShelf(-1.8, -8.6, [0.5, 0.95, 1.4, 1.85], M(0x6a4a2a, 0.7), 0.4);
    for (const y of [0.5, 0.95, 1.4, 1.85]) F.row(-8.4, -2, -W / 2 + 0.2, y, [0.12, 0.16, 0.12], [0x2a5a3a, 0xc8a040, 0x8a1c1c, 0x1c1c1c, 0xe8e0d0], false, 0.06, 0, new THREE.CylinderGeometry(0.06, 0.06, 0.16, 12) as THREE.BufferGeometry, new THREE.MeshStandardMaterial({ roughness: 0.3, metalness: 0.5 }));
    for (const [x, z] of [[-3.2, -3], [-0.6, -3], [-3.2, -6.2], [-0.6, -6.2]]) {
      F.box(1.2, 0.05, 0.8, x, 0.45, z, M(0x8a6440, 0.5)); F.box(1.1, 0.45, 0.7, x, 0, z, M(0x5a4028, 0.6), true);
      for (const s of [-1, 1]) F.box(0.9, 0.08, 0.4, x, 0, z + s * 0.75, M(0x6a8a5a, 0.9));
      F.mesh(new THREE.SphereGeometry(0.07, 10, 8), M(0x3a2a1e, 0.3), x, 0.55, z); F.many(new THREE.CylinderGeometry(0.035, 0.03, 0.05, 8), M(0xe8e0d0, 0.3), [[x + 0.2, 0.52, z], [x - 0.2, 0.52, z]]);
    }
  },
  pub(F, t) {
    // a long bar across the back with beer taps and a wall of bottles, stools, a TV for the game, booths
    F.backBar(-5.6, 1.4, 0x23140c, 0x4a2c1a, true, -D + 1.4);
    F.backShelf(-5.6, 1.4, [0.9, 1.35, 1.8], M(0x2a1a12, 0.6), 0.35);
    for (const y of [0.9, 1.35, 1.8]) bottles(F, -5.4, 1.2, -D + 0.18, y, true);
    const taps: number[][] = []; for (let x = -4.5; x < 0.5; x += 0.25) taps.push([x, 1.25, -D + 1.3]); F.many(new THREE.CylinderGeometry(0.02, 0.02, 0.3, 8), M(0xd8b048, 0.2, 0.9), taps);
    F.box(1.6, 0.9, 0.06, 4.2, 2.0, -D + 0.05, M(0x111111, 0.3)); F.box(1.5, 0.82, 0.02, 4.2, 2.04, -D + 0.09, glow(t === 'winebar' ? 0x6a3a4a : 0x2a8a3a, 0.5));
    F.tables([[-4.3, -3], [-1.3, -3], [-4.3, -5.6]], { top: 0x3a2418, chair: 0x2a1a12, candle: t === 'winebar' });
  },
  winebar(F, t) { BUILD.pub!(F, t); },
  restaurant(F) { F.tables(DINING, { cloth: 0xf4f2ec, chair: 0x2a1a12, candle: true }); art(F, 3); },
  indian(F) { F.tables(DINING, { cloth: 0xe8c860, chair: 0x4a2414, candle: true }); F.picture((x, w, h) => { x.fillStyle = '#8a1c2a'; x.fillRect(0, 0, w, h); x.strokeStyle = '#f0c040'; x.lineWidth = 4; for (let r = 10; r < 70; r += 12) { x.beginPath(); x.arc(w / 2, h / 2, r, 0, 7); x.stroke(); } }, -W / 2 + 0.03, 1.8, -5, Math.PI / 2, 1.4, 1.4, 0xc8a040); },
  seafood(F) {
    // crab-boil tables covered in paper, buckets, a net and floats on the wall
    F.tables(DINING, { cloth: 0xf2e8d0, chair: 0x2a4a6a });
    const pails: number[][] = DINING.map(([x, z]) => [x + 0.3, 0.68, z]); F.many(new THREE.CylinderGeometry(0.12, 0.1, 0.18, 12), STEEL(), pails);
    F.picture((x, w, h) => { x.fillStyle = '#1f4a6a'; x.fillRect(0, 0, w, h); x.strokeStyle = '#c8b890'; x.lineWidth = 2; for (let i = 0; i < w; i += 16) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i + 40, h); x.stroke(); x.beginPath(); x.moveTo(i + 40, 0); x.lineTo(i, h); x.stroke(); } x.fillStyle = '#e04a2a'; x.beginPath(); x.arc(w * 0.3, h * 0.6, 14, 0, 7); x.fill(); x.beginPath(); x.arc(w * 0.7, h * 0.4, 14, 0, 7); x.fill(); }, -W / 2 + 0.03, 1.8, -5, Math.PI / 2, 3.4, 1.2, -1, 0.1);
  },

  // ---------- shops ----------
  phone(F) {
    // light wood display tables with phones and tablets lit up, a wall of cases and chargers, a big poster
    for (const [x, z] of [[-3.8, -3.2], [-0.8, -3.2], [-3.8, -6.6], [-0.8, -6.6]]) {
      F.box(2.2, 0.85, 1, x, 0, z, M(0xd8c4a0, 0.5), true);
      const ph: number[][] = []; for (let i = 0; i < 5; i++) for (const dz of [-0.25, 0.25]) ph.push([x - 0.8 + i * 0.4, 0.86, z + dz, 0, 1, 1, 1]);
      F.many(new THREE.BoxGeometry(0.08, 0.01, 0.16), M(0x111111, 0.2, 0.3), ph); F.many(new THREE.BoxGeometry(0.07, 0.012, 0.145), glow(0x5aa0e8, 0.9), ph.map((p) => [p[0], p[1] + 0.002, p[2]]));
    }
    F.wallShelf(-1.8, -8.8, [0.5, 0.9, 1.3, 1.7], M(0xf4f4f4, 0.4), 0.3);
    for (const y of [0.5, 0.9, 1.3, 1.7]) F.row(-8.6, -2, -W / 2 + 0.17, y, [0.04, 0.22, 0.14], [0x1c1c1c, 0xe8e8e8, 0x2a6ad0, 0xd83a3a, 0xf0c0c8], false, 0.08, 0);
    F.picture((x, w, h) => { const g = x.createLinearGradient(0, 0, w, h); g.addColorStop(0, '#2a3a8a'); g.addColorStop(1, '#a83a9a'); x.fillStyle = g; x.fillRect(0, 0, w, h); x.fillStyle = '#111'; x.fillRect(w * 0.4, h * 0.12, w * 0.2, h * 0.76); x.fillStyle = '#6ab0ff'; x.fillRect(w * 0.42, h * 0.16, w * 0.16, h * 0.68); }, -1, 1.9, -D + 0.03, 0, 3, 1.2, -1, 0.5);
  },
  clothing(F) {
    // clothes rails down the middle, folded stacks on wall shelves, mannequins in the window, fitting rooms at the back
    F.rail(-3.8, -2.6, -6.2, CLOTHES); F.rail(-1.2, -2.6, -6.2, CLOTHES, true);
    F.wallShelf(-1.8, -6.8, [0.5, 1.0, 1.5, 2.0], M(0xe8e0d0, 0.6), 0.45);
    for (const y of [0.5, 1.0, 1.5, 2.0]) F.row(-6.6, -2, -W / 2 + 0.25, y, [0.35, 0.18, 0.3], CLOTHES, false, 0.05, 0.3);
    F.mannequin(-4.2, -0.8, 0x2a3a5a); F.mannequin(-2.4, -0.8, 0x8a2a2a); F.mannequin(2.2, -0.8, 0xe8e4dc);
    fittingRooms(F, -5.8, -1.2);
  },
  shoes(F) {
    // slanted shoe shelves along the left and back walls with pairs on them, padded benches, a foot measure
    F.wallShelf(-1.8, -9.4, [0.4, 0.8, 1.2, 1.6, 2.0], M(0xf2ede4, 0.5), 0.4);
    const pal = [0x1c1c1c, 0x6a3a1a, 0xe8e4dc, 0x2a3a5a, 0x8a2a2a, 0xc8a080, 0xd04a4a, 0x4aa0d0];
    for (const y of [0.4, 0.8, 1.2, 1.6, 2.0]) { const items: number[][] = []; for (let z = -9.2; z < -2; z += 0.4) { const c = pal[Math.floor(F.rnd() * pal.length)]; items.push([-W / 2 + 0.2, y + 0.05, z - 0.06, 0, 1, 1, 1, c], [-W / 2 + 0.2, y + 0.05, z + 0.06, 0, 1, 1, 1, c]); } F.many(new THREE.BoxGeometry(0.26, 0.09, 0.1), new THREE.MeshStandardMaterial({ roughness: 0.5 }), items); }
    F.backShelf(-5.4, 2.6, [0.4, 0.8, 1.2, 1.6, 2.0], M(0xf2ede4, 0.5), 0.4);
    for (const y of [0.4, 0.8, 1.2, 1.6, 2.0]) { const items: number[][] = []; for (let x = -5.2; x < 2.4; x += 0.4) { const c = pal[Math.floor(F.rnd() * pal.length)]; items.push([x - 0.06, y + 0.05, -D + 0.2, 0, 1, 1, 1, c], [x + 0.06, y + 0.05, -D + 0.2, 0, 1, 1, 1, c]); } F.many(new THREE.BoxGeometry(0.1, 0.09, 0.26), new THREE.MeshStandardMaterial({ roughness: 0.5 }), items); }
    for (const [x, z] of [[-2.5, -4], [-2.5, -6.8]]) { F.box(2.4, 0.42, 0.6, x, 0, z, M(0x3a2a20, 0.6), true); F.box(2.4, 0.08, 0.6, x, 0.42, z, M(0x5a6a7a, 0.9)); }
    F.box(0.2, 0.03, 0.35, -1, 0, -5.4, M(0x2a2a2a, 0.4, 0.6));
  },
  jewelry(F) {
    // glass cases of rings, necklaces and earrings on dark velvet, a mirror on the counter
    for (const [x, z, a] of [[-4.6, -4.5, 1], [-1.6, -D + 1.2, 0], [1.2, -D + 1.2, 0], [-4.6, -7.6, 1]] as [number, number, number][]) {
      F.glassCase(x, z, 2.6, 0.32, 0x1c1c1c, (a0, a1, y, at) => {
        F.box(a ? 0.6 : 2.5, 0.02, a ? 2.5 : 0.6, x, y - 0.01, z, M(0x1a1a3a, 1));
        const items: number[][] = []; for (let p = a0; p < a1; p += 0.12) for (const d of [-0.15, 0, 0.15]) items.push(a ? [at + d, y + 0.03, p, 0, 1, 1, 1, F.rnd() < 0.5 ? 0xf0d070 : 0xe8e8f0] : [p, y + 0.03, at + d, 0, 1, 1, 1, F.rnd() < 0.5 ? 0xf0d070 : 0xe8e8f0]);
        F.many(new THREE.TorusGeometry(0.02, 0.006, 6, 12).rotateX(Math.PI / 2) as THREE.BufferGeometry, new THREE.MeshStandardMaterial({ roughness: 0.15, metalness: 1 }), items);
      }, !!a);
    }
    F.mesh(new THREE.CircleGeometry(0.18, 20), new THREE.MeshStandardMaterial({ color: 0xd8e0e8, roughness: 0.05, metalness: 1 }), 3.3, 1.35, -5, -Math.PI / 2);
    F.mannequin(-2.4, -0.9, 0x1c1c1c);
  },
  books(F) {
    // floor-to-ceiling bookshelves on the left and back walls, a table of new books, reading chairs
    shelvesOfBooks(F);
    for (const [x, z] of [[-2.2, -4], [-2.2, -6.6]]) { F.box(1.8, 0.8, 1, x, 0, z, M(0x6a4a2a, 0.5), true); const items: number[][] = []; for (let i = 0; i < 12; i++) items.push([x - 0.75 + (i % 6) * 0.3, 0.83 + Math.floor(F.rnd() * 3) * 0.04, z + (i < 6 ? -0.22 : 0.22), F.rnd() * 0.3 - 0.15, 1, 1, 1, BOOKS[i % BOOKS.length]]); F.many(new THREE.BoxGeometry(0.22, 0.04, 0.3), new THREE.MeshStandardMaterial({ roughness: 0.7 }), items); }
    F.board(['NEW & NOTEWORTHY'], -2.2, 1.2, -3.48, 0, 1.2, 0.3, '#f4ecd8', '#2a2a2a', 'bold 60px Georgia, serif');
  },
  comics(F) {
    // angled racks of new comics on the left wall, long boxes of back issues on tables, figures on the back shelves
    F.box(0.5, 1.8, 6.8, -W / 2 + 0.25, 0, -5.4, M(0x2a2a2a, 0.6), true);
    for (const y of [0.4, 0.8, 1.2, 1.6]) { const items: number[][] = []; for (let z = -8.6; z < -2.2; z += 0.22) items.push([-W / 2 + 0.52, y + 0.13, z, 0, 1, 1, 1, BRIGHT[Math.floor(F.rnd() * BRIGHT.length)]]); F.many(new THREE.BoxGeometry(0.02, 0.26, 0.17).rotateZ(-0.25) as THREE.BufferGeometry, new THREE.MeshStandardMaterial({ roughness: 0.6 }), items); }
    for (const [x, z] of [[-2.6, -4], [-2.6, -6.6]]) { F.box(2.2, 0.75, 1.1, x, 0, z, M(0x3a3a3a, 0.6), true); for (let i = 0; i < 4; i++) F.box(0.45, 0.3, 0.95, x - 0.8 + i * 0.53, 0.75, z, M(0xf2f0ea, 0.9)); }
    F.backShelf(-5.4, 1.8, [0.4, 0.9, 1.4, 1.9], M(0x1c1c1c, 0.5), 0.4);
    for (const y of [0.4, 0.9, 1.4, 1.9]) F.row(-5.2, 1.6, -D + 0.2, y, [0.18, 0.26, 0.12], BRIGHT, true, 0.06, 0.2);
    F.picture((x, w, h) => { x.fillStyle = '#f0c020'; x.fillRect(0, 0, w, h); x.fillStyle = '#e8402a'; x.beginPath(); for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2, r = i % 2 ? 30 : 60; x.lineTo(w / 2 + Math.cos(a) * r * 1.6, h / 2 + Math.sin(a) * r); } x.fill(); x.fillStyle = '#fff'; x.font = 'bold 40px Impact, sans-serif'; x.textAlign = 'center'; x.fillText('POW!', w / 2, h / 2 + 14); }, 2.5, 2.2, -D + 0.03, 0, 1.4, 0.8, 0x1c1c1c, 0.4);
  },
  games(F) {
    // shelves of game cases and consoles, a demo station with a lit screen, posters
    F.wallShelf(-1.8, -9, [0.4, 0.8, 1.2, 1.6, 2.0], M(0x2a2a2e, 0.5), 0.35);
    for (const y of [0.4, 0.8, 1.2, 1.6, 2.0]) F.row(-8.8, -2, -W / 2 + 0.18, y, [0.14, 0.19, 0.02], [0x2a6ad0, 0x107c10, 0xe60012, 0x1c1c1c, 0xe8e8e8], false, 0.012, 0);
    F.aisles([-2.2], -7.6, -3.6, 'box', 1.4);
    F.box(1.2, 0.9, 0.6, 1, 0, -D + 0.4, M(0x1c1c1c, 0.5), true); F.box(1.4, 0.8, 0.06, 1, 1.2, -D + 0.2, M(0x111111, 0.3)); F.box(1.3, 0.72, 0.02, 1, 1.24, -D + 0.24, glow(0x3a8ae0, 0.9));
  },
  stationery(F) {
    // tables of notebooks and pens, a rack of greeting cards, bags and small goods on wall shelves
    for (const [x, z] of [[-3.8, -3.6], [-1, -3.6], [-3.8, -6.6]]) { F.box(2, 0.8, 1, x, 0, z, M(0xc8b088, 0.5), true); F.row(x - 0.9, x + 0.9, z - 0.2, 0.8, [0.15, 0.03, 0.21], [0x2a3a5a, 0xe8d8b0, 0x8a2a2a, 0x2a5a3a, 0xf0a0a0, 0x1c1c1c], true, 0.05, 0.4); F.row(x - 0.9, x + 0.9, z + 0.22, 0.8, [0.21, 0.05, 0.15], [0xe8e0d0, 0xc8a040, 0x4a7aa0], true, 0.06, 0.6); }
    F.box(0.3, 1.8, 2.4, -W / 2 + 0.15, 0, -8, M(0xe8e0d0, 0.6), true);
    for (const y of [0.3, 0.65, 1.0, 1.35]) F.row(-9.1, -6.9, -W / 2 + 0.32, y, [0.01, 0.2, 0.14], [0xf4c0c0, 0xc0d8f4, 0xf4ecd8, 0xc8e8c0, 0xf0d070], false, 0.03, 0);
    F.wallShelf(-1.8, -6.4, [0.6, 1.1, 1.6], M(0xd8c8a8, 0.6), 0.4);
    for (const y of [0.6, 1.1, 1.6]) F.row(-6.2, -2, -W / 2 + 0.2, y, [0.3, 0.3, 0.3], [0x3a3a3a, 0x8a6a4a, 0x2a4a3a, 0xe8d8c0], false, 0.1, 0.3);
  },
  gifts(F) {
    // tables and shelves of handmade things: jewellery, candles, ceramics, scarves, cards
    for (const [x, z] of [[-3.8, -3.4], [-1, -3.4], [-2.4, -6.4]]) {
      F.mesh(new THREE.CylinderGeometry(0.75, 0.75, 0.05, 24), M(0x8a6440, 0.5), x, 0.78, z); F.mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.78, 10), M(0x5a4028, 0.5), x, 0.39, z); F.solid(1.4, 0.8, 1.4, x, z);
      const items: number[][] = []; for (let i = 0; i < 9; i++) { const a = i * 0.7, r = 0.2 + (i % 3) * 0.17; items.push([x + Math.cos(a) * r, 0.86, z + Math.sin(a) * r, 0, 1, 0.6 + F.rnd(), 1, [0xe8d8c0, 0x6a8aa0, 0xc8604a, 0x5a7a5a, 0xf0e0a0, 0x9a6a9a][i % 6]]); }
      F.many(new THREE.CylinderGeometry(0.06, 0.07, 0.14, 12), new THREE.MeshStandardMaterial({ roughness: 0.4 }), items);
    }
    F.wallShelf(-1.8, -9, [0.5, 1.0, 1.5, 2.0], M(0xe8e0d0, 0.6), 0.4);
    for (const y of [0.5, 1.0, 1.5, 2.0]) F.row(-8.8, -2, -W / 2 + 0.2, y, [0.18, 0.2, 0.18], [0xe8d8c0, 0x6a8aa0, 0xc8604a, 0x5a7a5a, 0xf0e0a0, 0x9a6a9a, 0x1c1c1c], false, 0.12, 0.6);
  },
  toys(F) {
    // low colourful shelves of toy boxes, a play table with blocks, stuffed animals piled in a bin
    F.wallShelf(-1.8, -9, [0.35, 0.8, 1.25, 1.7], M(0xf2f2f2, 0.4), 0.45);
    for (const y of [0.35, 0.8, 1.25, 1.7]) F.row(-8.8, -2, -W / 2 + 0.25, y, [0.35, 0.32, 0.28], BRIGHT, false, 0.06, 0.4);
    F.aisles([-2.6], -7.6, -4.2, 'box', 1.3);
    F.box(1.4, 0.45, 1, 0.4, 0, -3.4, M(0xf0c020, 0.6), true); const blocks: number[][] = []; for (let i = 0; i < 14; i++) blocks.push([0.4 - 0.5 + F.rnd(), 0.5 + Math.floor(i / 7) * 0.1, -3.4 - 0.3 + F.rnd() * 0.6, F.rnd() * 3, 1, 1, 1, BRIGHT[i % BRIGHT.length]]);
    F.many(new THREE.BoxGeometry(0.1, 0.1, 0.1), new THREE.MeshStandardMaterial({ roughness: 0.5 }), blocks);
    F.mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.6, 18, 1, true), M(0x2a7ae0, 0.6), 0.6, 0.3, -7.6); const plush: number[][] = []; for (let i = 0; i < 9; i++) plush.push([0.6 + (F.rnd() - 0.5) * 0.6, 0.55 + F.rnd() * 0.2, -7.6 + (F.rnd() - 0.5) * 0.6, 0, 1, 1, 1, [0xc8905a, 0xf0e0d0, 0xf0a0b8, 0x8a6a4a, 0xe8e0a0][i % 5]]);
    F.many(new THREE.SphereGeometry(0.15, 10, 8), new THREE.MeshStandardMaterial({ roughness: 1 }), plush);
  },
  eyewear(F) {
    // walls of frames on thin shelves, mirror tables, an eye exam machine at the back
    eyeFrames(F);
    for (const z of [-3.8, -6.6]) { F.box(1.6, 0.8, 0.8, -1.8, 0, z, M(0xf2f2f2, 0.4), true); F.mesh(new THREE.PlaneGeometry(0.4, 0.5), new THREE.MeshStandardMaterial({ color: 0xd8e0e8, roughness: 0.05, metalness: 1 }), -1.8, 1.1, z - 0.3); }
    examChair(F, 0.5, -8.6);
  },
  mattress(F) {
    // beds on low platforms with pillows and a throw, each with a little price tag stand
    for (const [x, z] of [[-4.2, -3.4], [-4.2, -7.2], [-0.8, -3.4], [-0.8, -7.2]]) {
      F.box(1.6, 0.25, 2.1, x, 0, z, M(0x3a3a3a, 0.7), true); F.box(1.55, 0.3, 2.05, x, 0.25, z, M(0xf4f4f2, 0.9), true);
      for (const dx of [-0.4, 0.4]) F.box(0.6, 0.12, 0.35, x + dx, 0.55, z - 0.75, M(0xffffff, 0.9));
      F.box(1.56, 0.03, 0.6, x, 0.55, z + 0.6, M([0x2a4a6a, 0x8a6a4a, 0x6a8a7a, 0xa85a5a][Math.floor(Math.abs(x + z)) % 4], 0.95));
      F.box(1.6, 0.9, 0.08, x, 0, z - 1.1, M(0x5a6a7a, 0.8));
    }
  },
  lighting(F) {
    // pendants and chandeliers hanging all over the ceiling, floor and table lamps lit on display
    const shades = [0xf2e8d0, 0x2a2a2a, 0xd8b048, 0xe8e8e8];
    for (let i = 0; i < 12; i++) { const x = -5 + (i % 4) * 2.2, z = -2.6 - Math.floor(i / 4) * 2.4, y = 1.9 + F.rnd() * 0.5;
      F.mesh(new THREE.CylinderGeometry(0.006, 0.006, H - y, 4), M(0x111111), x, y + (H - y) / 2, z);
      F.mesh(new THREE.ConeGeometry(0.22, 0.25, 18, 1, true), M(shades[i % 4], 0.5, i % 4 === 2 ? 0.8 : 0), x, y, z); F.mesh(new THREE.SphereGeometry(0.06, 8, 6), glow(0xffe0a0, 3), x, y - 0.08, z); }
    for (const [x, z] of [[-5.3, -1.8], [-5.3, -9], [2.2, -9]]) { F.mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.5, 8), M(0x2a2a2a, 0.3, 0.8), x, 0.75, z); F.mesh(new THREE.CylinderGeometry(0.18, 0.25, 0.3, 16, 1, true), glow(0xfff0d0, 0.8), x, 1.6, z); }
    F.light(-2, 2.2, -5, 0xffd8a0, 10, 8);
  },
  gallery(F) {
    // white walls hung with framed paintings, a bench in the middle
    art(F, 7); F.box(2, 0.45, 0.5, -1.5, 0, -5, M(0x1c1c1c, 0.5), true); F.box(2, 0.06, 0.5, -1.5, 0.45, -5, M(0x8a6440, 0.5));
    for (const z of [-3, -7]) F.light(-5, 2.6, z, 0xfff4e0, 5, 4);
  },
  pharmacy(F) {
    // aisles of medicine and toiletries, a pharmacy pick-up counter at the back
    F.aisles([-4.6, -2.2, 0.2], -7, -3, 'pack', 1.6);
    F.box(5, 1.05, 0.7, -2.2, 0, -D + 1.3, M(0xd8d8d8, 0.4), true); F.box(5, 0.05, 0.8, -2.2, 1.05, -D + 1.3, M(0xf4f4f4, 0.3));
    F.backShelf(-4.8, 0.4, [0.5, 1.0, 1.5, 2.0], M(0xe8e8e8, 0.4), 0.4); for (const y of [0.5, 1.0, 1.5, 2.0]) F.row(-4.6, 0.2, -D + 0.2, y, [0.1, 0.16, 0.12], [0xffffff, 0xf4a020, 0xe8e8e8], true, 0.03, 0.2);
    F.board(['PHARMACY'], -W / 2 + 0.03, 2.3, -5, Math.PI / 2, 2.6, 0.45, '#c8102e', '#ffffff', 'bold 120px Helvetica, Arial, sans-serif');
  },
  office(F) {
    // a building lobby: a directory board, a reception desk, chairs and a plant
    F.board(['DIRECTORY', 'SUITE 100 · 200 · 300', 'ELEVATOR AT REAR'], -W / 2 + 0.03, 1.8, -5, Math.PI / 2, 2.4, 1.4, '#1c1c1c', '#e8e0c8', 'bold 50px Helvetica, Arial, sans-serif');
    for (let i = 0; i < 4; i++) F.chair(-1.5 + i * 0.7, -3.2, 0, M(0x2a3a5a, 0.7));
    F.mesh(new THREE.CylinderGeometry(0.22, 0.18, 0.45, 14), M(0x8a6a4a, 0.7), -4.8, 0.22, -8.8); F.mesh(new THREE.SphereGeometry(0.5, 12, 10), M(0x3a6a3a, 0.9), -4.8, 1, -8.8);
    F.box(1.6, 2.3, 0.1, -1, 0, -D + 0.05, M(0x9a9a9e, 0.3, 0.8)); F.box(0.02, 2.3, 0.12, -1, 0, -D + 0.06, M(0x2a2a2a));
  },
  photo(F) {
    // a portrait studio: a paper backdrop, a stool, softbox lights on stands and a camera on a tripod
    F.box(4, 2.8, 0.05, -2.5, 0, -D + 0.3, M(0x8aa0b8, 1)); F.box(4, 0.02, 1.6, -2.5, 0, -D + 1.1, M(0x8aa0b8, 1));
    F.stools([[-2.5, -D + 1.2]], 0x1c1c1c, 0.6);
    for (const x of [-5, 0]) { F.mesh(new THREE.CylinderGeometry(0.015, 0.015, 1.8, 6), M(0x1c1c1c), x, 0.9, -6.8); F.box(0.6, 0.6, 0.3, x, 1.7, -6.8, glow(0xffffff, 1.2)); }
    F.mesh(new THREE.CylinderGeometry(0.015, 0.015, 1.3, 6), M(0x1c1c1c), -2.5, 0.65, -4); F.box(0.2, 0.14, 0.12, -2.5, 1.3, -4, M(0x111111, 0.3));
  },

  // ---------- markets ----------
  grocery(F) { F.aisles([-4.6, -2.2], -7.6, -4, 'box'); produce(F, -5.4, -1.8); F.fridges(-5.8, 6); },
  liquor(F) {
    // wine racks along the walls, aisles of bottles, a cooler of beer at the back
    F.wallShelf(-1.8, -8.4, [0.3, 0.7, 1.1, 1.5, 1.9], M(0x4a2c1a, 0.7), 0.4);
    for (const y of [0.3, 0.7, 1.1, 1.5, 1.9]) F.I.products(-W / 2 + 0.2, -8.2, -2, [y], 0.11, 0.3, 'bottle', F.rnd, false);
    F.aisles([-3, -0.6], -7, -3.6, 'bottle', 1.5); F.fridges(-5.8, 4);
    for (let i = 0; i < 3; i++) F.box(0.5, 0.3, 0.4, 1.6, i * 0.3, -2.4, M(0x8a6a4a, 0.9), i === 0);
  },
  oils(F) {
    // VOM FASS sells oils, vinegars and spirits by the measure from casks and glass jars along the walls
    const cask = M(0x7a4a2a, 0.7), band = M(0x2a2a2a, 0.4, 0.7);
    for (let i = 0; i < 8; i++) { const z = -2.4 - i * 0.85; F.mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.6, 18).rotateZ(Math.PI / 2) as THREE.BufferGeometry, cask, -W / 2 + 0.4, 1.3, z); for (const dx of [-0.2, 0.2]) F.mesh(new THREE.TorusGeometry(0.285, 0.015, 6, 18).rotateY(Math.PI / 2) as THREE.BufferGeometry, band, -W / 2 + 0.4 + dx, 1.3, z); F.mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.1, 6), M(0xd8b048, 0.2, 1), -W / 2 + 0.75, 1.2, z); }
    F.box(0.8, 1, 7, -W / 2 + 0.4, 0, -5.4, M(0x5a3a22, 0.7), true);
    F.backShelf(-5.4, 2.4, [0.5, 1.0, 1.5], M(0x6a4a2a, 0.6), 0.45);
    for (const y of [0.5, 1.0, 1.5]) { const jars: number[][] = []; for (let x = -5.2; x < 2.2; x += 0.45) jars.push([x, y + 0.2, -D + 0.25, 0, 1, 1, 1, [0xc8a020, 0x6a8a20, 0x5a1a1a, 0xe8c860, 0x3a2010][Math.floor(F.rnd() * 5)]]); F.many(new THREE.SphereGeometry(0.17, 12, 10).scale(1, 1.2, 1) as THREE.BufferGeometry, new THREE.MeshStandardMaterial({ roughness: 0.05, transparent: true, opacity: 0.8 }), jars); }
    F.box(2.4, 0.85, 1, -1.8, 0, -5, M(0x8a6440, 0.5), true); bottles(F, -2.9, -0.7, -5, 0.86, true);
  },
  vitamins(F) { F.aisles([-4.6, -2.2, 0.2], -7.6, -3.4, 'bottle', 1.7); F.board(['VITAMINS · PROTEIN · HERBS'], -W / 2 + 0.03, 2.3, -5, Math.PI / 2, 4, 0.45, '#2a8a4a', '#ffffff', 'bold 54px Helvetica, Arial, sans-serif'); },

  // ---------- services ----------
  post(F) {
    // a wall of brass-and-steel PO boxes, shipping boxes stacked by size, a packing table and a scale on the counter
    F.picture((x, w, h) => { x.fillStyle = '#9a9ea4'; x.fillRect(0, 0, w, h); const n = 12, m = 6; for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const bx = i * w / n + 2, by = j * h / m + 2; x.fillStyle = '#c8b070'; x.fillRect(bx, by, w / n - 4, h / m - 4); x.fillStyle = '#3a3a3a'; x.fillRect(bx + 4, by + 4, w / n - 12, 5); x.beginPath(); x.arc(bx + w / n - 10, by + h / m / 2, 2.5, 0, 7); x.fill(); } }, -W / 2 + 0.03, 1.3, -5.5, Math.PI / 2, 6, 2.2, 0x6a6a6a, 0.1);
    // flat-pack and ready-made shipping boxes stacked by size
    for (const [x, sz] of [[-1.4, 0.6], [-0.4, 0.45], [0.5, 0.32], [1.3, 0.25]] as const) { let y = 0; for (let i = 0; y + sz < 1.9; i++) { F.box(sz + 0.1, sz * 0.8, sz, x, y, -D + 0.5, M(i % 2 ? 0xc8a070 : 0xbf9862, 0.9), i === 0); y += sz * 0.8; } }
    F.box(2.4, 0.9, 0.8, -2.5, 0, -3.6, M(0xe8e8e8, 0.5), true); F.box(0.4, 0.05, 0.4, 3.6, 1.06, -2.4, STEEL());
    F.board(['SHIPPING', 'MAILBOXES', 'PRINTING'], -3.8, 1.6, -D + 0.02, 0, 1.8, 1.2, '#2a4a8a', '#ffffff', 'bold 46px Helvetica, Arial, sans-serif');
  },
  cleaners(F) {
    // a looping garment conveyor of clothes in plastic bags at the back, ticket tags, a lint-roller counter
    const steel = M(0xb8b8bc, 0.25, 0.9); const items: number[][] = [];
    for (const z of [-D + 0.6, -D + 1.6]) { F.mesh(new THREE.CylinderGeometry(0.02, 0.02, 7.6, 8), steel, -1.8, 2.3, z, 0, 0, Math.PI / 2); for (let x = -5.5; x < 1.9; x += 0.12) items.push([x, 1.65, z, 0, 1, 0.9 + F.rnd() * 0.3, 1, CLOTHES[Math.floor(F.rnd() * CLOTHES.length)]]); }
    F.many(new THREE.BoxGeometry(0.05, 1.2, 0.46), new THREE.MeshStandardMaterial({ roughness: 0.2, transparent: true, opacity: 0.9 }), items);
    F.many(new THREE.BoxGeometry(0.045, 1.25, 0.47), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.05, transparent: true, opacity: 0.25 }), items.map((p) => [p[0], p[1], p[2], 0, 1, p[5]]));
    F.solid(7.6, 2.4, 1.6, -1.8, -D + 1.1);
    for (const x of [-5.6, 1.9]) F.box(0.06, 2.3, 0.06, x, 0, -D + 1.1, steel);
    F.board(['DRY CLEANING', 'LAUNDRY', 'ALTERATIONS'], -W / 2 + 0.03, 1.8, -4.5, Math.PI / 2, 2, 1.2, '#1c3a5a', '#ffffff', 'bold 40px Helvetica, Arial, sans-serif');
  },
  tailor(F) {
    // sewing machines on work tables, a rack of clothes waiting for alteration, dress forms, rolls of thread
    for (const [x, z] of [[-4.4, -3.6], [-4.4, -6.4]]) { F.box(1.4, 0.75, 0.8, x, 0, z, M(0xd8c8a8, 0.6), true); F.box(0.45, 0.28, 0.2, x, 0.75, z, M(0xf2f2f0, 0.3)); F.box(0.12, 0.12, 0.2, x - 0.18, 1.03, z, M(0xf2f2f0, 0.3)); F.chair(x + 0.9, z, -Math.PI / 2, M(0x2a2a2a)); }
    F.rail(-1.2, -2.8, -7, CLOTHES, true); F.mannequin(0.8, -3.2, 0xe8e0d0); F.mannequin(0.8, -5.4, 0x2a3a5a);
    F.wallShelf(-7.6, -9.6, [0.8, 1.2, 1.6], M(0x8a6440), 0.3); for (const y of [0.8, 1.2, 1.6]) F.row(-9.4, -7.8, -W / 2 + 0.15, y, [0.05, 0.07, 0.05], BRIGHT, false, 0.02, 0, new THREE.CylinderGeometry(0.025, 0.025, 0.07, 8) as THREE.BufferGeometry);
  },
  eyedoctor(F) { eyeFrames(F); examChair(F, -2, -8.4); F.tables([[-2, -4.4]], { round: true, top: 0xf2f2f2, chair: 0x6a8aa0, seats: 3 }); },
  travel(F) {
    // desks with computers for the agents, posters of beaches and cities, a globe
    for (const [x, z] of [[-4, -4], [-1, -4], [-4, -7.4], [-1, -7.4]]) { F.box(1.6, 0.75, 0.8, x, 0, z, M(0xe8e8e8, 0.5), true); F.box(0.5, 0.35, 0.03, x, 0.95, z - 0.2, M(0x1c1c1c)); F.box(0.46, 0.3, 0.01, x, 0.97, z - 0.18, glow(0x4a9ae0, 0.6)); F.chair(x, z + 0.75, 0, M(0x2a6a9a)); F.chair(x, z - 0.8, Math.PI, M(0x1c1c1c)); }
    const sky = (top: string, sea: string, sand: string) => (x: CanvasRenderingContext2D, w: number, h: number) => { x.fillStyle = top; x.fillRect(0, 0, w, h); x.fillStyle = '#ffe07a'; x.beginPath(); x.arc(w * 0.75, h * 0.25, 18, 0, 7); x.fill(); x.fillStyle = sea; x.fillRect(0, h * 0.55, w, h * 0.2); x.fillStyle = sand; x.fillRect(0, h * 0.75, w, h); };
    F.picture(sky('#7ac8f0', '#1a7ab0', '#f0d8a0'), -W / 2 + 0.03, 1.8, -3.5, Math.PI / 2, 1.8, 1.2, 0xffffff, 0.3); F.picture(sky('#f0a070', '#3a5a8a', '#c8a878'), -W / 2 + 0.03, 1.8, -6.5, Math.PI / 2, 1.8, 1.2, 0xffffff, 0.3);
    F.mesh(new THREE.SphereGeometry(0.28, 20, 14), M(0x3a7ac8, 0.5), 1.6, 1.25, -8.8); F.mesh(new THREE.CylinderGeometry(0.03, 0.12, 0.95, 10), M(0x8a6440), 1.6, 0.48, -8.8);
  },

  // ---------- salons and studios ----------
  nails(F) {
    // manicure tables with lamps and a stool for the technician, pedicure chairs with foot basins, a wall of polish
    for (let i = 0; i < 3; i++) { const z = -2.8 - i * 2; F.box(1.2, 0.75, 0.6, -2.4, 0, z, M(0xf2f2f2, 0.3), true); F.box(0.3, 0.02, 0.2, -2.4, 0.76, z, M(0x6a6a6a, 0.8)); F.mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.5, 6), STEEL(), -2.9, 1, z - 0.2); F.mesh(new THREE.ConeGeometry(0.1, 0.12, 12, 1, true), glow(0xffffff, 1.5), -2.9, 1.25, z - 0.1);
      F.stools([[-2.4, z - 0.6]], 0x1c1c1c, 0.5); F.chair(-2.4, z + 0.65, 0, M(0xd8c0c8)); F.I.chairs.push(new THREE.Vector3(-3.1, 0, z + 0.65)); }
    for (let i = 0; i < 3; i++) { const z = -2.8 - i * 2; F.box(0.9, 0.7, 0.9, -5.3, 0, z, M(0xe8e8ec, 0.4), true); F.box(0.9, 0.5, 0.9, -5.3, 0.7, z, M(0x2a2a2e, 0.5)); F.box(0.9, 0.7, 0.15, -5.75, 1.2, z, M(0x2a2a2e, 0.5)); F.mesh(new THREE.CylinderGeometry(0.28, 0.24, 0.2, 16), STEEL(), -4.5, 0.1, z); }
    F.backShelf(-5.6, 2.6, [0.6, 0.9, 1.2, 1.5, 1.8, 2.1], M(0xffffff, 0.3), 0.15);
    const pol: number[][] = []; for (const y of [0.6, 0.9, 1.2, 1.5, 1.8, 2.1]) for (let x = -5.5; x < 2.5; x += 0.07) { col.setHSL(F.rnd(), 0.4 + F.rnd() * 0.5, 0.25 + F.rnd() * 0.5); pol.push([x, y + 0.05, -D + 0.08, 0, 1, 1, 1, col.getHex()]); }
    F.many(new THREE.CylinderGeometry(0.022, 0.025, 0.1, 6), new THREE.MeshStandardMaterial({ roughness: 0.2 }), pol);
  },
  spa(F) {
    // treatment rooms: padded beds with a rolled towel, curtains between them, a trolley with wax pots
    for (let i = 0; i < 3; i++) { const z = -2.8 - i * 2.4; F.box(0.8, 0.7, 1.9, -4, 0, z, M(0xd8d0c4, 0.6), true); F.box(0.8, 0.1, 1.9, -4, 0.7, z, M(0xf4f2ee, 0.9)); F.mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.6, 10).rotateZ(Math.PI / 2) as THREE.BufferGeometry, M(0xffffff, 1), -4, 0.86, z - 0.75);
      F.I.chairs.push(new THREE.Vector3(-3.3, 0, z));
      if (i < 2) { F.box(3.2, 2.2, 0.03, -4.4, 0.05, z - 1.2, M(0xe8e0d4, 1)); }
      F.box(0.4, 0.8, 0.4, -2.8, 0, z - 0.6, M(0xe8e8e8, 0.4)); F.mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.12, 10), M(0xc8901a, 0.3, 0.3), -2.8, 0.86, z - 0.6); }
    F.mesh(new THREE.CylinderGeometry(0.22, 0.18, 0.45, 14), M(0xe8e0d0, 0.7), 0.6, 0.22, -8.8); F.mesh(new THREE.SphereGeometry(0.45, 12, 10), M(0x5a8a5a, 0.9), 0.6, 0.95, -8.8);
    F.box(2.4, 0.42, 0.5, 0, 0, -1.2, M(0xd8c8b0, 0.7), true);
  },
  pilates(F) {
    // rows of reformers: a long wooden frame with a padded carriage, a footbar and springs, all facing a mirror
    mirrorWall(F);
    for (const z of [-2.8, -5.2, -7.6]) for (const x of [-3.6, -0.8]) {
      F.box(0.75, 0.3, 2.3, x, 0, z, M(0xc8a878, 0.5), true); F.box(0.6, 0.1, 0.8, x, 0.3, z + 0.3, M(0x2a2a2e, 0.7)); F.box(0.62, 0.06, 0.05, x, 0.6, z - 1, STEEL());
      for (const dx of [-0.3, 0.3]) F.box(0.03, 0.3, 0.03, x + dx, 0.3, z - 1, STEEL());
      F.box(0.6, 0.35, 0.05, x, 0.3, z + 1.1, M(0x2a2a2e, 0.7)); if (x < -2) F.I.chairs.push(new THREE.Vector3(x - 0.7, 0, z));
    }
  },
  barre(F) {
    // ballet barres along mirror walls, mats laid out with small weights and balls
    mirrorWall(F);
    F.mesh(new THREE.CylinderGeometry(0.025, 0.025, 7.6, 10), M(0xc8a878, 0.4), -W / 2 + 0.25, 1.05, -5, 0, Math.PI / 2);
    for (const z of [-2, -5, -8]) F.box(0.05, 1.05, 0.05, -W / 2 + 0.15, 0, z, STEEL());
    for (const z of [-2.8, -5.2, -7.6]) for (const x of [-3.6, -1.2]) { F.box(0.6, 0.01, 1.7, x, 0, z, M(0x2a2a2e, 0.9)); F.mesh(new THREE.SphereGeometry(0.12, 12, 10), M(0xf0a0b8, 0.5), x + 0.2, 0.12, z - 0.7); F.I.chairs.push(new THREE.Vector3(x - 0.5, 0, z)); }
  },
  yoga(F) {
    // wooden floor, mats in rows with blocks and straps, warm low light, plants and a small altar with a candle
    for (const z of [-2.6, -4.8, -7]) for (const x of [-4.4, -2.4, -0.4]) { F.box(0.62, 0.01, 1.8, x, 0, z, M([0x6a8aa0, 0x8a6a9a, 0x5a8a6a][Math.floor(F.rnd() * 3)], 0.9)); F.box(0.23, 0.15, 0.1, x + 0.2, 0.01, z - 0.75, M(0x8a6aa0, 0.8)); F.I.chairs.push(new THREE.Vector3(x - 0.4, 0, z)); }
    F.box(1.2, 0.4, 0.4, -2.4, 0, -D + 0.2, M(0x5a4028, 0.6), true); F.mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.12, 10), glow(0xffd8a0, 1.5), -2.4, 0.46, -D + 0.2); F.light(-2.4, 0.9, -D + 0.6, 0xffb870, 3, 3);
    for (const x of [-5.4, 0.8]) { F.mesh(new THREE.CylinderGeometry(0.22, 0.18, 0.45, 14), M(0xe8e0d0, 0.7), x, 0.22, -D + 0.4); F.mesh(new THREE.SphereGeometry(0.45, 12, 10), M(0x4a7a4a, 0.9), x, 0.95, -D + 0.4); }
  },
};

function booths(F: Fit, seat: number) {
  const sm = M(seat, 0.5), tm = M(0xe8e4dc, 0.3);
  for (const z of [-2.6, -4.8, -7]) { for (const dz of [-0.8, 0.8]) { F.box(0.9, 0.45, 0.5, -W / 2 + 0.6, 0, z + dz, sm, true); F.box(0.9, 0.6, 0.15, -W / 2 + 0.6, 0.45, z + dz + Math.sign(dz) * 0.2, sm); } F.box(0.8, 0.05, 0.9, -W / 2 + 0.6, 0.74, z, tm); F.box(0.1, 0.74, 0.1, -W / 2 + 0.6, 0, z, M(0x888888, 0.3, 0.8)); F.solid(0.8, 0.8, 0.9, -W / 2 + 0.6, z); }
  F.tables([[-1.6, -3.4], [-1.6, -6.2]], { top: 0xe8e4dc, chair: seat });
}
function produce(F: Fit, x: number, z: number) {
  // tilted crates of fruit and vegetables along the left wall starting at z
  const pal = [[0xd82a1a, 0xc82a1a], [0xf0c020, 0xe8b018], [0x4a9a2a, 0x3a8a24], [0xf08020, 0xe87018], [0x7a2a6a, 0x6a2a5a], [0x9ac83a, 0x8ab830]];
  for (let i = 0; i < 6; i++) { const cz = z - 0.65 - i * 0.62; if (cz < -D + 0.4) break; F.box(0.7, 0.75, 0.58, x - 0.3, 0, cz, M(0x8a6440, 0.9), true);
    const it: number[][] = []; for (let j = 0; j < 20; j++) it.push([x - 0.55 + (j % 5) * 0.12, 0.8 + Math.floor(j / 5) * 0.02, cz - 0.21 + Math.floor(j / 5) * 0.13, 0, 1, 1, 1, pal[i][j % 2]]);
    F.many(new THREE.SphereGeometry(0.055, 8, 6), new THREE.MeshStandardMaterial({ roughness: 0.5 }), it); }
}
function fittingRooms(F: Fit, x: number, ry: number) {
  void ry; const cur = M(0x5a4a3a, 1);
  for (const z of [-7.4, -8.7]) { F.box(1.2, 2.2, 0.05, x + 0.4, 0, z - 0.62, M(0xe8e0d4, 0.8), true); F.box(0.05, 2.1, 1.2, x + 1.0, 0.05, z, cur); F.mesh(new THREE.PlaneGeometry(0.4, 1.2), new THREE.MeshStandardMaterial({ color: 0xd8e0e8, roughness: 0.05, metalness: 1 }), x - 0.17, 1.2, z, Math.PI / 2); }
  F.box(1.2, 2.2, 0.05, x + 0.4, 0, -9.95, M(0xe8e0d4, 0.8));
}
function shelvesOfBooks(F: Fit) {
  const wood = M(0x5a4028, 0.7);
  F.wallShelf(-1.8, -9.4, [0.3, 0.75, 1.2, 1.65, 2.1], wood, 0.35);
  for (const y of [0.3, 0.75, 1.2, 1.65, 2.1]) F.row(-9.2, -2, -W / 2 + 0.18, y, [0.22, 0.28, 0.04], BOOKS, false, 0.004, 0.3);
  F.backShelf(-5.4, 2.6, [0.3, 0.75, 1.2, 1.65, 2.1], wood, 0.35);
  for (const y of [0.3, 0.75, 1.2, 1.65, 2.1]) F.row(-5.2, 2.4, -D + 0.18, y, [0.04, 0.28, 0.22], BOOKS, true, 0.004, 0.3);
}
function art(F: Fit, n: number) {
  const spots: [number, number, number][] = [[-W / 2 + 0.03, -2.6, Math.PI / 2], [-W / 2 + 0.03, -5.2, Math.PI / 2], [-W / 2 + 0.03, -7.8, Math.PI / 2], [-4, -D + 0.03, 0], [1.5, -D + 0.03, 0], [W / 2 - 0.03, -7.6, -Math.PI / 2], [W / 2 - 0.03, -9.2, -Math.PI / 2]];
  for (let i = 0; i < Math.min(n, spots.length); i++) {
    const [x, z, ry] = spots[i]; const seed = F.rnd();
    F.picture((c, w, h) => { const hue = Math.floor(seed * 360); c.fillStyle = `hsl(${hue},30%,85%)`; c.fillRect(0, 0, w, h); for (let k = 0; k < 6; k++) { c.fillStyle = `hsl(${(hue + k * 50) % 360},${40 + k * 8}%,${30 + k * 8}%)`; const r = F.rnd(); if (r < 0.5) c.fillRect(F.rnd() * w * 0.8, F.rnd() * h * 0.8, w * (0.15 + F.rnd() * 0.4), h * (0.1 + F.rnd() * 0.4)); else { c.beginPath(); c.arc(F.rnd() * w, F.rnd() * h, 10 + F.rnd() * 40, 0, 7); c.fill(); } } }, x, 1.7, z, ry, 1.2 + seed * 0.6, 0.9 + seed * 0.3, i % 2 ? 0x1c1c1c : 0xc8a060, 0.1);
  }
}
function eyeFrames(F: Fit) {
  F.box(0.1, 2.2, 7, -W / 2 + 0.05, 0, -5.4, M(0xffffff, 0.4), true);
  const it: number[][] = []; for (let y = 0.7; y < 2.3; y += 0.22) for (let z = -8.6; z < -2.2; z += 0.3) it.push([-W / 2 + 0.14, y, z, Math.PI / 2, 1, 1, 1, [0x1c1c1c, 0x6a3a1a, 0xc8a060, 0x2a3a5a, 0xa83a3a][Math.floor(F.rnd() * 5)]]);
  F.many(mergeGeometries([new THREE.TorusGeometry(0.04, 0.007, 6, 14).translate(-0.045, 0, 0), new THREE.TorusGeometry(0.04, 0.007, 6, 14).translate(0.045, 0, 0)]), new THREE.MeshStandardMaterial({ roughness: 0.3 }), it);
}
function examChair(F: Fit, x: number, z: number) {
  // an exam chair, a phoropter on an arm in front of it, and an eye chart across the room
  F.box(0.7, 0.5, 0.7, x, 0, z, M(0x2a2a2e, 0.5), true); F.box(0.7, 0.9, 0.15, x, 0.5, z - 0.3, M(0x3a5a7a, 0.5)); F.box(0.7, 0.1, 0.6, x, 0.5, z + 0.05, M(0x3a5a7a, 0.5));
  F.mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.5, 8), STEEL(), x + 0.6, 0.75, z); F.box(0.5, 0.05, 0.05, x + 0.35, 1.45, z + 0.4, STEEL()); F.box(0.36, 0.18, 0.1, x, 1.3, z + 0.45, M(0x1c1c1c, 0.4, 0.3));
  F.picture((c, w, h) => { c.fillStyle = '#ffffff'; c.fillRect(0, 0, w, h); c.fillStyle = '#111'; c.textAlign = 'center'; const L = ['E', 'F P', 'T O Z', 'L P E D', 'P E C F D', 'E D F C Z P']; L.forEach((l, i) => { c.font = `bold ${Math.round(70 / (i + 1) + 8)}px Helvetica, Arial, sans-serif`; c.fillText(l, w / 2, 30 + i * h / 7.5 + i * i * 3); }); }, x, 1.5, -1.0, Math.PI, 0.6, 0.9, 0x1c1c1c, 0.4);
}
function mirrorWall(F: Fit) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(7.6, 2.2), new THREE.MeshStandardMaterial({ color: 0xc8d4dc, roughness: 0.12, metalness: 0.35, emissive: 0x8a96a0, emissiveIntensity: 0.25 })); m.position.set(-W / 2 + 0.03, 1.35, -5); m.rotation.y = Math.PI / 2; F.room.add(m);
}
function bottles(F: Fit, a: number, b: number, at: number, y: number, alongX = false) {
  F.row(a, b, at, y, [0.08, 0.28, 0.08], [0x3a7a2a, 0x8a5a1a, 0xc8d8e0, 0x6a1a1a, 0x2050a0, 0xe0c040, 0x1c3a1c], alongX, 0.03, 0.15,
    new THREE.CylinderGeometry(0.03, 0.036, 0.28, 10), new THREE.MeshStandardMaterial({ roughness: 0.12, metalness: 0.1 }));
}
