// Coolidge Corner showcase: the most detailed part of the map, a 300 m radius around the start
// (Ivaan's start on Beacon Street at Coolidge Corner). On top of what the streamer builds everywhere,
// it adds real storefront signs (names and positions from Overture Maps places, see
// public/world/showcase.json), a marquee for the Coolidge Corner Theatre, and dense street
// furniture along the sidewalks: street trees in grates, acorn lamps that light up at night,
// parking meters, benches, trash cans, bike racks and hydrants.
import * as THREE from 'three';
import { virtualLight } from '../render/lightPool';
import { glow } from '../render/glowPools';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Physics, G, groups, RAPIER, quatY } from '../physics/physics';
import { Terrain } from './terrain';
import { mulberry32 } from '../core/math';
import { foliageMaterial } from '../render/materials';
import { leafCards, leafTexture, lampModel } from './props';
import { shopType, ShopType } from './shopTypes';
import { BTEXU } from '../render/textures';

export interface ShowPlace { n: string; k: string; x: number; z: number }
export interface ShowcaseData { center: { x: number; z: number }; radius: number; places: ShowPlace[] }
interface StreetPt { x: number; z: number; s: number; dir: number }
export interface ShowcaseHost {
  phys: Physics; terrain: Terrain; scene: THREE.Scene;
  streets: { streets: { n: string; w: number; cls?: number }[]; edges: number[][] } | null;
  nearestStreet(x: number, z: number, r?: number): StreetPt | null;
}

// sign look per kind of business: background, letters, font
const STYLE: Record<string, [string, string, string]> = {
  food: ['#5a1c16', '#f6e7c8', 'bold 60px Georgia, serif'], cafe: ['#1e3b2c', '#f1ead6', 'bold 58px Georgia, serif'],
  bar: ['#141414', '#e8c36a', 'bold 58px Georgia, serif'], market: ['#20402a', '#ffffff', 'bold 58px Helvetica, Arial, sans-serif'],
  pharmacy: ['#c8102e', '#ffffff', 'bold 62px Helvetica, Arial, sans-serif'], bank: ['#0f2d5a', '#ffffff', 'bold 56px Helvetica, Arial, sans-serif'],
  shop: ['#f3efe6', '#1d1d1d', 'bold 58px Helvetica, Arial, sans-serif'], salon: ['#efe4e4', '#3a1f2b', 'italic 58px Georgia, serif'],
  service: ['#2f3a44', '#ffffff', 'bold 54px Helvetica, Arial, sans-serif'], fitness: ['#111827', '#7dd3fc', 'bold 56px Helvetica, Arial, sans-serif'],
  theatre: ['#2a0f12', '#ffd46a', 'bold 64px Georgia, serif'], transit: ['#00843d', '#ffffff', 'bold 56px Helvetica, Arial, sans-serif'],
  hotel: ['#1b1b2a', '#e9dcc0', 'bold 56px Georgia, serif'],
};

const OPEN = new Set(['food', 'cafe', 'bar', 'market', 'pharmacy', 'shop', 'bank', 'salon', 'fitness', 'service']);

export class Showcase {
  group = new THREE.Group();
  private pending: ShowPlace[] = [];
  private placed: { x: number; z: number; tx: number; tz: number; w: number }[] = [];
  private glow: THREE.MeshStandardMaterial[] = [];
  private shopMap: ShopMap;
  private lampHeads: THREE.MeshStandardMaterial;
  private lights: THREE.PointLight[] = [];
  private furnished = false; private nextTry = 0; private tries = 0;
  private colliders: RAPIER.Collider[] = [];
  /** doors of businesses you can walk into (and banks, for their cash machines), filled in as signs go up */
  fronts: { id: number; name: string; kind: string; x: number; y: number; z: number; fx: number; fz: number; robbedAt: number }[] = [];

  constructor(public data: ShowcaseData, private host: ShowcaseHost) {
    this.group.name = 'coolidge corner showcase';
    this.pending = data.places.slice();
    this.shopMap = new ShopMap(data.center.x, data.center.z, data.radius + 60);
    this.lampHeads = new THREE.MeshStandardMaterial({ color: 0xfff6e0, emissive: 0xffd9a0, emissiveIntensity: 0, roughness: 0.3, transparent: true, opacity: 0.92 });
    host.scene.add(this.group);
  }

  inside(x: number, z: number, pad = 0) { return Math.hypot(x - this.data.center.x, z - this.data.center.z) < this.data.radius + pad; }

  /** call every frame; builds lazily once the buildings around the player have streamed in */
  update(px: number, pz: number, night: number, now: number) {
    for (const m of this.glow) m.emissiveIntensity = 0.25 + night * 1.6;
    this.lampHeads.emissiveIntensity = night * 3.2;
    for (const l of this.lights) l.intensity = night * 14;
    if (now < this.nextTry || !this.inside(px, pz, 250)) return;
    this.nextTry = now + 1500; this.tries++;
    if (!this.furnished && this.host.streets) { this.furnish(); this.furnished = true; }
    const left: ShowPlace[] = [];
    for (const p of this.pending) {
      if (Math.hypot(p.x - px, p.z - pz) > 170) { left.push(p); continue; }
      const r = this.sign(p); if (r === 'retry' && this.tries < 12) left.push(p);
    }
    this.pending = left;
  }

  // ------------------------------------------------------------------ storefront signs
  private sign(p: ShowPlace): 'ok' | 'skip' | 'retry' {
    const s = this.host.nearestStreet(p.x, p.z, 45); if (!s) return 'skip';
    const dx = Math.cos(s.dir), dz = Math.sin(s.dir); const t = (p.x - s.x) * dx + (p.z - s.z) * dz;
    const ox = s.x + dx * t, oz = s.z + dz * t; let ux = p.x - ox, uz = p.z - oz; const L = Math.hypot(ux, uz);
    if (L < 2) return 'skip'; ux /= L; uz /= L;
    const g = this.host.terrain.height(ox, oz);
    const hit = this.host.phys.ray({ x: ox, y: g + 3.2, z: oz }, { x: ux, y: 0, z: uz }, L + 10, groups(G.WORLD, G.WORLD));
    if (!hit) return 'retry';
    const nx = hit.n.x, nz = hit.n.z, nl = Math.hypot(nx, nz); if (nl < 0.5 || hit.t < 3) return 'skip';
    const fx = nx / nl, fz = nz / nl; const tx = -fz, tz = fx; // facade normal, tangent
    const [bg, fg, font] = STYLE[p.k] ?? STYLE.shop;
    const name = p.n.length > 26 ? p.n.slice(0, 25) + '…' : p.n;
    const w = Math.min(7, Math.max(2.4, name.length * 0.3 + 1.1));
    // keep clear of signs already on this facade
    let cx = hit.p.x, cz = hit.p.z;
    for (const off of [0, 1, -1, 2, -2, 3, -3]) {
      const qx = hit.p.x + tx * off * 1.6, qz = hit.p.z + tz * off * 1.6;
      if (!this.placed.some((o) => Math.hypot(o.x - qx, o.z - qz) < (o.w + w) / 2 + 0.3)) { cx = qx; cz = qz; break; }
      if (off === -3) return 'skip';
    }
    const gy = this.host.terrain.height(cx, cz);
    if (p.k === 'theatre') {
      this.marquee(cx, cz, gy, fx, fz, name); this.placed.push({ x: cx, z: cz, tx, tz, w: 9 });
      // one door under the marquee into a screening room
      if (!this.fronts.some((f) => f.kind === 'theatre')) this.fronts.push({ id: this.fronts.length + 1, name: 'Coolidge Corner Theatre', kind: 'theatre', x: cx + fx * 1.3, y: gy, z: cz + fz * 1.3, fx, fz, robbedAt: -1e9 });
      return 'ok';
    }
    const h = 0.72; const tex = signTexture(name, bg, fg, font, w / h);
    const mat = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.25, roughness: 0.5, metalness: 0.1 });
    this.glow.push(mat);
    // a sign box that sits in the band between the storefront's two stone ledges (3.3 m and 4.2 m) and
    // stands out past them, so no ledge or trim line can cross its face
    const board = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.4), [FRAME, FRAME, FRAME, FRAME, mat, FRAME]);
    board.position.set(cx + fx * 0.2, gy + 3.78, cz + fz * 0.2); board.rotation.y = Math.atan2(fx, fz); board.castShadow = true;
    this.group.add(board);
    // projecting blade sign for every other restaurant, cafe or bar, as on Harvard Street
    if ((p.k === 'food' || p.k === 'cafe' || p.k === 'bar') && this.placed.length % 2 === 0) {
      const bt = signTexture(name.length > 14 ? name.slice(0, 13) + '…' : name, bg, fg, font, 1.6);
      const bm = new THREE.MeshStandardMaterial({ map: bt, emissiveMap: bt, emissive: 0xffffff, emissiveIntensity: 0.25, roughness: 0.5 }); this.glow.push(bm);
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.6, 0.96), [bm, bm, FRAME, FRAME, FRAME, FRAME]);
      const ex = cx - tx * (w / 2 + 0.4), ez = cz - tz * (w / 2 + 0.4);
      blade.position.set(ex + fx * 0.65, gy + 4.7, ez + fz * 0.65); blade.rotation.y = Math.atan2(tx, tz); this.group.add(blade);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 1.2), FRAME); arm.position.set(ex + fx * 0.6, gy + 5.05, ez + fz * 0.6); arm.rotation.y = Math.atan2(fx, fz); this.group.add(arm);
    }
    this.placed.push({ x: cx, z: cz, tx, tz, w });
    // tell the building shader what this business is, so its shop windows show the right kind of room inside
    if (p.k !== 'bank') this.shopMap.paint(cx, cz, fx, fz, w, shopType(p.n, p.k));
    if (OPEN.has(p.k)) this.fronts.push({ id: this.fronts.length + 1, name: p.n, kind: p.k, x: cx + fx * 1.3, y: gy, z: cz + fz * 1.3, fx, fz, robbedAt: -1e9 });
    return 'ok';
  }

  /** Coolidge Corner Theatre: a lit marquee with bulbs and a tall vertical blade sign */
  private marquee(x: number, z: number, g: number, fx: number, fz: number, _name: string) {
    const rot = Math.atan2(fx, fz); const tx = -fz, tz = fx;
    const face = signTexture('NOW SHOWING · COOLIDGE CORNER THEATRE', '#1a0a0c', '#ffe9a8', 'bold 54px Georgia, serif', 9 / 1.0);
    const fm = new THREE.MeshStandardMaterial({ map: face, emissiveMap: face, emissive: 0xffffff, emissiveIntensity: 0.4, roughness: 0.4 }); this.glow.push(fm);
    const body = new THREE.MeshStandardMaterial({ color: 0x3a1418, roughness: 0.5, metalness: 0.3 });
    const box = new THREE.Mesh(new THREE.BoxGeometry(9, 1.0, 2.4), [body, body, body, body, fm, body]);
    box.position.set(x + fx * 1.25, g + 3.6, z + fz * 1.25); box.rotation.y = rot; box.castShadow = true; this.group.add(box);
    const bulbs = new THREE.MeshStandardMaterial({ color: 0xfff1c4, emissive: 0xffd27a, emissiveIntensity: 1.2 }); this.glow.push(bulbs);
    const bg = new THREE.SphereGeometry(0.05, 6, 4); const n = 40; const im = new THREE.InstancedMesh(bg, bulbs, n * 2); const M = new THREE.Matrix4();
    for (let i = 0; i < n; i++) for (const yy of [0.56, -0.56]) { const s = -4.4 + (8.8 * i) / (n - 1); M.makeTranslation(x + fx * 2.47 + tx * s, g + 3.6 + yy, z + fz * 2.47 + tz * s); im.setMatrixAt(i * 2 + (yy > 0 ? 0 : 1), M); }
    this.group.add(im);
    const vt = signTexture('COOLIDGE', '#14070a', '#ffd46a', 'bold 90px Georgia, serif', 7, true);
    const vm = new THREE.MeshStandardMaterial({ map: vt, emissiveMap: vt, emissive: 0xffffff, emissiveIntensity: 0.4, roughness: 0.4 }); this.glow.push(vm);
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.3, 5.6, 0.95), [vm, vm, body, body, body, body]);
    blade.position.set(x + fx * 0.65 - tx * 3.2, g + 7.2, z + fz * 0.65 - tz * 3.2); blade.rotation.y = rot; blade.castShadow = true; this.group.add(blade);
    const light = new THREE.PointLight(0xffc77a, 0, 16, 2); light.position.set(x + fx * 3, g + 3, z + fz * 3); virtualLight(light, this.group); this.lights.push(light);
  }

  // ------------------------------------------------------------------ street furniture
  private furnish() {
    const S = this.host.streets!; const C = this.data.center, R = this.data.radius; const T = this.host.terrain;
    const rnd = mulberry32(1913);
    const tree = leafCards(77, 2.6, 5.2, 120, 0x46742a, 0.8, 0.95); const card = foliageMaterial({ map: leafTexture() });
    const bark = new THREE.MeshStandardMaterial({ color: 0x4a3f34, roughness: 0.95 });
    const trunkG = new THREE.CylinderGeometry(0.13, 0.19, 4.4, 9).translate(0, 2.2, 0);
    const grateG = new THREE.BoxGeometry(1.3, 0.05, 1.3).translate(0, 0.03, 0); const iron = new THREE.MeshStandardMaterial({ color: 0x23272a, roughness: 0.5, metalness: 0.8 });
    const meterG = mergeGeometries([new THREE.CylinderGeometry(0.04, 0.05, 1.1, 8).translate(0, 0.55, 0), new THREE.BoxGeometry(0.22, 0.34, 0.16).translate(0, 1.27, 0)])!;
    const meterM = new THREE.MeshStandardMaterial({ color: 0x3d4247, roughness: 0.4, metalness: 0.7 });
    const benchG = mergeGeometries([new THREE.BoxGeometry(1.8, 0.06, 0.45).translate(0, 0.45, 0), new THREE.BoxGeometry(1.8, 0.4, 0.05).translate(0, 0.72, -0.22), new THREE.BoxGeometry(0.06, 0.45, 0.45).translate(-0.82, 0.22, 0), new THREE.BoxGeometry(0.06, 0.45, 0.45).translate(0.82, 0.22, 0)])!;
    const benchM = new THREE.MeshStandardMaterial({ color: 0x2c3a2f, roughness: 0.55, metalness: 0.5 });
    const binG = mergeGeometries([new THREE.BoxGeometry(0.66, 1.25, 0.62).translate(0, 0.62, 0), new THREE.BoxGeometry(0.7, 0.08, 0.66).translate(0, 1.27, 0)])!;
    const binM = new THREE.MeshStandardMaterial({ color: 0x3b5f3a, roughness: 0.45, metalness: 0.4 }); // solar compactor bins, green like Brookline's
    const rackG = mergeGeometries([0, 1].map((i) => new THREE.TorusGeometry(0.38, 0.03, 6, 14, Math.PI).translate(i * 0.8 - 0.4, 0.05, 0)))!;
    const hydG = mergeGeometries([new THREE.CylinderGeometry(0.15, 0.17, 0.62, 10).translate(0, 0.31, 0), new THREE.SphereGeometry(0.15, 8, 6).translate(0, 0.63, 0), new THREE.BoxGeometry(0.44, 0.09, 0.09).translate(0, 0.42, 0)])!;
    const hydM = new THREE.MeshStandardMaterial({ color: 0xb8a81c, roughness: 0.5, metalness: 0.3 }); // Brookline hydrants are yellow
    const lamp = lampModel(); const lampM = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.6 });
    const sets: Record<string, THREE.Matrix4[]> = { tree: [], meter: [], bench: [], bin: [], rack: [], hyd: [], lamp: [] };
    const M = (x: number, y: number, z: number, rot: number, s = 1) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rot), new THREE.Vector3(s, s, s));
    const taken: number[][] = [];
    const free = (x: number, z: number, r: number) => !taken.some((q) => (q[0] - x) ** 2 + (q[1] - z) ** 2 < r * r);
    // nothing in the way: no building and no other street's roadway at this spot
    const clear = (x: number, z: number, si: number) => {
      const g = T.height(x, z); const h = this.host.phys.ray({ x, y: g + 6, z }, { x: 0, y: -1, z: 0 }, 6.4, groups(G.WORLD, G.WORLD));
      if (h && h.p.y > g + 0.4) return false;
      const n = this.host.nearestStreet(x, z, 30); if (n && n.s !== si) { const w = S.streets[n.s]?.w ?? 8; if (Math.hypot(n.x - x, n.z - z) < w / 2 + 3.5) return false; }
      return true;
    };
    for (const e of S.edges) {
      const si = e[2]; const st = S.streets[si]; if (!st || (st.cls ?? 3) < 1 || st.w < 6) continue;
      const off = st.w / 2;
      for (let i = 3; i + 3 < e.length; i += 2) {
        const x0 = e[i], z0 = e[i + 1], x1 = e[i + 2], z1 = e[i + 3]; const L = Math.hypot(x1 - x0, z1 - z0); if (L < 1) continue;
        if (Math.hypot(x0 - C.x, z0 - C.z) > R + L && Math.hypot(x1 - C.x, z1 - C.z) > R + L) continue;
        const dx = (x1 - x0) / L, dz = (z1 - z0) / L; const nx = -dz, nz = dx; const rot = Math.atan2(dx, dz);
        for (const side of [1, -1]) for (let d = 2; d < L - 2; d += 3.25) {
          const k = Math.round(d / 3.25); const bx = x0 + dx * d, bz = z0 + dz * d;
          if (Math.hypot(bx - C.x, bz - C.z) > R) continue;
          const ex = bx + nx * side * (off + 0.6), ez = bz + nz * side * (off + 0.6);
          if (!free(ex, ez, 1.4) || !clear(ex, ez, si)) continue;
          const g = T.height(ex, ez); const fr = rot + (side > 0 ? Math.PI / 2 : -Math.PI / 2);
          let kind = '';
          if (k % 3 === 0) kind = 'tree'; else if (k % 8 === 4) kind = 'lamp'; else if (k % 2 === 1) kind = 'meter';
          else if (k % 22 === 10) kind = 'bench'; else if (k % 17 === 8) kind = 'bin'; else if (k % 25 === 14) kind = 'rack'; else if (k % 19 === 2) kind = 'hyd';
          if (!kind) continue;
          taken.push([ex, ez]);
          if (kind === 'tree') { sets.tree.push(M(ex, g, ez, rnd() * 6.28, 0.85 + rnd() * 0.35)); this.solid(0.2, 2, 0.2, ex, g + 2, ez); }
          else if (kind === 'lamp') { sets.lamp.push(M(ex, g, ez, 0)); this.solid(0.13, 2, 0.13, ex, g + 2, ez); }
          else if (kind === 'bench') { const bx2 = bx + nx * side * (off + 1.2), bz2 = bz + nz * side * (off + 1.2); sets.bench.push(M(bx2, T.height(bx2, bz2), bz2, fr + Math.PI)); }
          else if (kind === 'bin') sets.bin.push(M(ex, g, ez, fr));
          else if (kind === 'rack') sets.rack.push(M(ex, g, ez, rot));
          else if (kind === 'hyd') { sets.hyd.push(M(ex, g, ez, fr)); this.solid(0.2, 0.4, 0.2, ex, g + 0.4, ez); }
          else sets.meter.push(M(ex, g, ez, fr));
        }
      }
    }
    const inst = (geo: THREE.BufferGeometry, mat: THREE.Material | THREE.Material[], list: THREE.Matrix4[], cast = true) => {
      if (!list.length) return; const im = new THREE.InstancedMesh(geo, mat as THREE.Material, list.length);
      list.forEach((m, i) => im.setMatrixAt(i, m)); im.castShadow = cast; im.receiveShadow = true; im.computeBoundingSphere(); this.group.add(im);
    };
    inst(trunkG, bark, sets.tree); inst(tree, card, sets.tree); inst(grateG, iron, sets.tree, false);
    inst(meterG, meterM, sets.meter); inst(benchG, benchM, sets.bench); inst(binG, binM, sets.bin); inst(rackG, iron, sets.rack); inst(hydG, hydM, sets.hyd);
    inst(lamp.pole, lampM, sets.lamp); inst(lamp.head, this.lampHeads, sets.lamp, false);
    // a few real lights at the lamps nearest the start, so the corner glows at night
    const v = new THREE.Vector3();
    for (const m of sets.lamp) { v.setFromMatrixPosition(m); glow.extra.push({ x: v.x, y: v.y + 3.9, z: v.z, s: 24 }); }
    for (const f of this.fronts) glow.extra.push({ x: f.x + f.fx * 0.4, y: f.y + 2.2, z: f.z + f.fz * 0.4, s: 40 + 16 });
    sets.lamp.map((m) => v.setFromMatrixPosition(m).clone()).sort((a, b) => Math.hypot(a.x - C.x, a.z - C.z) - Math.hypot(b.x - C.x, b.z - C.z)).slice(0, 6)
      .forEach((p) => { const l = new THREE.PointLight(0xffd6a0, 0, 22, 2); l.position.set(p.x, p.y + 3.9, p.z); virtualLight(l, this.group); this.lights.push(l); });
  }

  private solid(hx: number, hy: number, hz: number, x: number, y: number, z: number) {
    const P = this.host.phys; this.colliders.push(P.world.createCollider(RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z).setRotation(quatY(0)).setCollisionGroups(groups(G.PROP, 0xffff))));
  }
}

const FRAME = new THREE.MeshStandardMaterial({ color: 0x1c1c1c, roughness: 0.45, metalness: 0.6 });

function signTexture(text: string, bg: string, fg: string, font: string, aspect: number, vertical = false) {
  const W = 512, H = Math.max(48, Math.round(W / Math.max(aspect, 0.2)));
  const c = document.createElement('canvas'); c.width = vertical ? 128 : W; c.height = vertical ? 768 : Math.min(512, H);
  const x = c.getContext('2d')!;
  x.fillStyle = bg; x.fillRect(0, 0, c.width, c.height);
  x.strokeStyle = fg; x.globalAlpha = 0.35; x.lineWidth = 4; x.strokeRect(6, 6, c.width - 12, c.height - 12); x.globalAlpha = 1;
  x.fillStyle = fg; x.textAlign = 'center'; x.textBaseline = 'middle';
  if (vertical) {
    x.font = font; const letters = [...text]; const step = (c.height - 40) / letters.length;
    letters.forEach((ch, i) => x.fillText(ch, c.width / 2, 20 + step * (i + 0.5)));
  } else {
    let size = parseInt(font.match(/(\d+)px/)![1]); const fit = () => { x.font = font.replace(/\d+px/, size + 'px'); return x.measureText(text).width; };
    while (fit() > c.width - 40 && size > 14) size -= 2; if (size > c.height * 0.7) { size = Math.floor(c.height * 0.7); fit(); }
    x.fillText(text, c.width / 2, c.height / 2 + 2);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

/** Which kind of room each storefront window looks into, by theme number (see SHOP in render/glsl.ts) */
const THEME: Record<ShopType, number> = {
  restaurant: 1, indian: 1, seafood: 1, korean: 1, chinese: 1, hibachi: 1, noodles: 1, sushi: 1, middleeast: 1, tacos: 1,
  pizza: 2, deli: 2, burger: 2,
  coffee: 3, bakery: 3, bagels: 3, creperie: 3, juice: 3, bubbletea: 3, teahouse: 3, icecream: 3,
  pub: 4, winebar: 4, liquor: 4,
  clothing: 5, tailor: 5, cleaners: 5,
  books: 6, comics: 6, games: 6, toys: 6, stationery: 6, gifts: 6, shoes: 6,
  hair: 7, nails: 7, spa: 7,
  gym: 8, pilates: 8, barre: 8, yoga: 8,
  phone: 9, eyewear: 9, eyedoctor: 9, gallery: 9, travel: 9, office: 9, photo: 9, mattress: 9, lighting: 9,
  jewelry: 10,
  grocery: 11, pharmacy: 11, vitamins: 11, oils: 11,
  bank: 12, post: 12,
};

/** a 1 m grid over the showcase, one byte per cell: the theme of the shop whose windows are there (0: a generic shop) */
class ShopMap {
  private size: number; private data: Uint8Array; private tex: THREE.DataTexture; private x0: number; private z0: number;
  constructor(cx: number, cz: number, r: number) {
    this.size = Math.ceil(r * 2); this.x0 = cx - r; this.z0 = cz - r; this.data = new Uint8Array(this.size * this.size);
    this.tex = new THREE.DataTexture(this.data, this.size, this.size, THREE.RedFormat, THREE.UnsignedByteType);
    this.tex.magFilter = this.tex.minFilter = THREE.NearestFilter; this.tex.generateMipmaps = false; this.tex.needsUpdate = true;
    BTEXU.tShop.value = this.tex; BTEXU.uShopBox.value.set(this.x0, this.z0, this.size, this.size);
  }
  /** mark the facade cells either side of a sign (and a little into the building) with this shop's theme */
  paint(cx: number, cz: number, fx: number, fz: number, w: number, t: ShopType) {
    const th = THEME[t] ?? 0; if (!th) return; const tx = -fz, tz = fx; const half = w / 2 + 3.2;
    for (let a = -half; a <= half; a += 0.5) for (let d = -1.5; d <= 0.6; d += 0.5) {
      const i = Math.floor(cx + tx * a + fx * d - this.x0), j = Math.floor(cz + tz * a + fz * d - this.z0);
      if (i < 0 || j < 0 || i >= this.size || j >= this.size) continue; const k = j * this.size + i;
      if (!this.data[k] || Math.abs(a) < w / 2) this.data[k] = th;
    }
    this.tex.needsUpdate = true;
  }
}
