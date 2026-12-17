// Shops you can walk into. Every storefront around Coolidge Corner has a door: press E there and you
// step inside a lit shop built for its kind of business (aisles and fridges for a market or pharmacy,
// tables and a menu board for a restaurant or cafe, a back bar for a bar), with a clerk behind the
// counter. Point a gun at the clerk to rob the register. The room is built high above the store's own
// spot, so the map and the world around keep going while you are in it.
import * as THREE from 'three';
import { Physics, G, groups, RAPIER, quatY } from '../physics/physics';
import { Avatar } from '../player/avatar';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';

export interface StoreFront { id: number; name: string; kind: string; x: number; y: number; z: number; fx: number; fz: number; robbedAt: number }

const LIFT = 900; // how far above the street the room is built
const W = 12, D = 10, H = 3.3;
const WALL: Record<string, number> = { market: 0xe9e4d6, pharmacy: 0xf2f2f0, shop: 0xe8e1d4, food: 0x8a3b2a, cafe: 0xc9b28f, bar: 0x2f2320, salon: 0xe9dede, fitness: 0x2b2f36, theatre: 0x3a1418 };
const _v = new THREE.Vector3();

function tileTexture(a: string, b: string, n = 8) {
  const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d')!;
  const s = 256 / n; for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { x.fillStyle = (i + j) % 2 ? a : b; x.fillRect(i * s, j * s, s, s); }
  x.strokeStyle = 'rgba(0,0,0,.18)'; x.lineWidth = 2; for (let i = 0; i <= n; i++) { x.beginPath(); x.moveTo(i * s, 0); x.lineTo(i * s, 256); x.stroke(); x.beginPath(); x.moveTo(0, i * s); x.lineTo(256, i * s); x.stroke(); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
function textTexture(lines: string[], bg: string, fg: string, w = 512, h = 256, font = 'bold 54px Helvetica, Arial, sans-serif') {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d')!; x.fillStyle = bg; x.fillRect(0, 0, w, h);
  x.fillStyle = fg; x.font = font; x.textAlign = 'center'; x.textBaseline = 'middle'; lines.forEach((l, i) => x.fillText(l, w / 2, (h / (lines.length + 1)) * (i + 1)));
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const M = (c: number, r = 0.7, m = 0) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m });

export class Interiors {
  group = new THREE.Group(); active: StoreFront | null = null; clerk: Avatar;
  private room = new THREE.Group(); private cols: RAPIER.Collider[] = []; private lights: THREE.PointLight[] = [];
  /** barber chairs in a salon, in the room's frame */
  chairs: THREE.Vector3[] = [];
  /** cinema seats, in the room's frame */
  seats: THREE.Vector3[] = [];
  /** the film on the cinema screen */
  private film: { c: HTMLCanvasElement; tex: THREE.CanvasTexture; t: number; next: number } | null = null;
  private clerkSpot = new THREE.Vector3(); private clerkYaw = 0; private hands = 0; private calm = 0;
  /** robbery in progress: 0..1 */
  progress = 0; alarmed = false; private said = false;
  constructor(private phys: Physics) {
    this.group.visible = false; this.group.add(this.room);
    this.clerk = new Avatar({ top: 0x2c5f8a, legs: 0x2b2b30, shoes: 0x151515, skin: 2 } as any);
    this.group.add(this.clerk.root);
  }

  /** world position and yaw of a point in the room's frame (door at the origin, room toward -z) */
  private world(s: StoreFront, x: number, y: number, z: number, out = new THREE.Vector3()) {
    const r = Math.atan2(s.fx, s.fz); const c = Math.cos(r), n = Math.sin(r);
    return out.set(s.x + x * c + z * n, s.y + LIFT + y, s.z - x * n + z * c);
  }
  /** walk in: build the room for this store, return where to put the player */
  enter(s: StoreFront) {
    this.leave(); this.active = s; this.progress = 0; this.alarmed = false; this.said = false; this.hands = 0; this.calm = 0;
    this.build(s);
    const r = Math.atan2(s.fx, s.fz); this.group.position.set(s.x, s.y + LIFT, s.z); this.group.rotation.y = r; this.group.visible = true;
    return { p: this.world(s, 0, 0.2, -1.4), yaw: Math.atan2(-s.fx, -s.fz) };
  }
  /** walk out: remove the room, return the spot on the pavement outside the door */
  leave() {
    const s = this.active; this.phys.remove(this.cols); this.group.visible = false;
    for (const o of [...this.room.children]) { this.room.remove(o); if ((o as any).isReflector) (o as any).dispose(); o.traverse((m) => { if ((m as THREE.Mesh).geometry) (m as THREE.Mesh).geometry.dispose(); }); }
    this.lights.length = 0; this.chairs.length = 0; this.seats.length = 0; this.film?.tex.dispose(); this.film = null; this.active = null;
    return s ? { p: new THREE.Vector3(s.x + s.fx * 0.8, s.y + 0.1, s.z + s.fz * 0.8), yaw: Math.atan2(s.fx, s.fz) } : null;
  }
  /** close to the door inside the room */
  atDoor(p: THREE.Vector3) { const s = this.active; if (!s) return false; this.world(s, 0, 0, -0.6, _v); return Math.hypot(p.x - _v.x, p.z - _v.z) < 1.5 && Math.abs(p.y - _v.y) < 2.5; }
  /** the nearest barber chair within reach of p (world space), or -1 */
  chairNear(p: THREE.Vector3) { const s = this.active; if (!s) return -1; let best = -1, bd = 1.3; this.chairs.forEach((c, i) => { this.world(s, c.x + 0.7, 0, c.z, _v); const d = Math.hypot(p.x - _v.x, p.z - _v.z); if (d < bd && Math.abs(p.y - _v.y) < 2.5) { bd = d; best = i; } }); return best; }
  /** the cinema seat whose row space p is standing in, or -1 */
  seatNear(p: THREE.Vector3) { const s = this.active; if (!s) return -1; let best = -1, bd = 0.55; this.seats.forEach((c, i) => { this.world(s, c.x, 0, c.z - 0.3, _v); const d = Math.hypot(p.x - _v.x, p.z - _v.z); if (d < bd && Math.abs(p.y - _v.y) < 2.5) { bd = d; best = i; } }); return best; }
  /** where to put someone sitting in seat i, facing the screen */
  seatAt(i: number) { const s = this.active!; const c = this.seats[i]; return { p: this.world(s, c.x, 0.15, c.z - 0.12, new THREE.Vector3()), yaw: Math.atan2(-s.fx, -s.fz) }; }
  clerkPos() { const p = this.clerk.root.position; return this.active ? this.world(this.active, p.x, p.y, p.z, new THREE.Vector3()) : p.clone(); }

  private box(w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material | THREE.Material[], solid = true, cast = true) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y + h / 2, z); m.castShadow = cast; m.receiveShadow = true; this.room.add(m);
    if (solid && this.active) {
      const s = this.active; this.world(s, x, y + h / 2, z, _v);
      this.cols.push(this.phys.world.createCollider(RAPIER.ColliderDesc.cuboid(w / 2, h / 2, d / 2).setTranslation(_v.x, _v.y, _v.z).setRotation(quatY(Math.atan2(s.fx, s.fz))).setCollisionGroups(groups(G.WORLD, 0xffff)).setFriction(0.6)));
    }
    return m;
  }

  private build(s: StoreFront) {
    const k = s.kind; const rnd = mulberry(s.id * 7919 + 17);
    const wall = M(WALL[k] ?? 0xe6e0d2, 0.9); const trim = M(0x2a2a2a, 0.6);
    const floor = new THREE.MeshStandardMaterial({ map: k === 'theatre' ? tileTexture('#5a1a24', '#521720', 24) : tileTexture(k === 'fitness' ? '#26272a' : k === 'salon' ? '#ecebe8' : k === 'bar' ? '#3a2a20' : k === 'food' || k === 'cafe' ? '#7a5a3a' : '#d9d6cf', k === 'fitness' ? '#202124' : k === 'salon' ? '#161616' : k === 'bar' ? '#2c2018' : k === 'food' || k === 'cafe' ? '#6c4e32' : '#bcb8b0'), roughness: 0.35, metalness: 0.05 });
    floor.map!.repeat.set(W / 2, D / 2);
    // shell: floor, ceiling, walls (solid)
    this.box(W, 0.2, D, 0, -0.2, -D / 2, floor);
    this.box(W, 0.2, D, 0, H, -D / 2, M(0xf4f4f2, 0.95), true, true);
    this.box(0.2, H, D, -W / 2 - 0.1, 0, -D / 2, wall); this.box(0.2, H, D, W / 2 + 0.1, 0, -D / 2, wall); this.box(W, H, 0.2, 0, 0, -D - 0.1, wall);
    // front wall with the door and shop windows looking out at the street
    const night = false; // the game is always daytime
    const glass = new THREE.MeshStandardMaterial({ color: night ? 0x1a2238 : 0xbfd8f0, emissive: night ? 0x0c1220 : 0x9fc4e8, emissiveIntensity: night ? 0.6 : 0.9, roughness: 0.1, metalness: 0.2 });
    this.box(W / 2 - 1, 0.7, 0.2, -(W / 4 + 0.5), 0, 0.1, trim); this.box(W / 2 - 1, 0.7, 0.2, W / 4 + 0.5, 0, 0.1, trim);
    this.box(W / 2 - 1, 1.9, 0.08, -(W / 4 + 0.5), 0.7, 0.1, glass, true, false); this.box(W / 2 - 1, 1.9, 0.08, W / 4 + 0.5, 0.7, 0.1, glass, true, false);
    this.box(W, H - 2.6, 0.2, 0, 2.6, 0.1, wall);
    this.box(2, 2.6, 0.06, 0, 0, 0.12, glass, true, false); // the door
    this.box(0.08, 2.6, 0.16, -1, 0, 0.1, trim); this.box(0.08, 2.6, 0.16, 1, 0, 0.1, trim);
    for (const x of [-W / 4 - 0.5, W / 4 + 0.5]) for (const dx of [-1.25, 0, 1.25]) this.box(0.06, 1.9, 0.12, x + dx * 2, 0.7, 0.1, trim, false, false);
    // a mat inside the door
    this.box(1.8, 0.01, 1.2, 0, 0, -0.8, M(0x2a2622, 1), false, false);
    // ceiling light panels and lights
    const dim = k === 'theatre';
    const panel = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: k === 'bar' || dim ? 0xffc98a : 0xfff6e6, emissiveIntensity: dim ? 0.35 : k === 'bar' ? 1.2 : 2.2 });
    for (const x of [-3.5, 0, 3.5]) for (const z of [-2.8, -6.8]) this.box(1.6, 0.05, 0.6, x, H - 0.05, z, panel, false, false);
    for (const z of [-3, -7]) { const L = new THREE.PointLight(k === 'bar' || dim ? 0xffb070 : 0xfff2dd, dim ? 5 : k === 'bar' ? 14 : 22, 14, 1.6); L.position.set(0, H - 0.4, z); this.room.add(L); this.lights.push(L); }
    // counter, register and the clerk on the right near the door
    const wood = M(k === 'bar' ? 0x4a2c1a : 0x7a5a3c, 0.55); const top = M(k === 'bar' ? 0x23140c : 0x3a3a3a, 0.3, 0.1);
    this.box(1, 1, 4.2, 3.6, 0, -3.6, wood); this.box(1.15, 0.06, 4.35, 3.6, 1, -3.6, top, false);
    const reg = this.box(0.42, 0.18, 0.36, 3.5, 1.06, -3.4, M(0x1c1c1e, 0.4, 0.3), false);
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.2), new THREE.MeshStandardMaterial({ color: 0x103018, emissive: 0x3fe07a, emissiveIntensity: 0.6 })); scr.position.set(3.3, 1.4, -3.4); scr.rotation.y = -Math.PI / 2; scr.rotation.x = 0; this.room.add(scr); void reg;
    this.box(0.04, 0.3, 0.04, 3.38, 1.06, -3.4, trim, false, false);
    this.clerkSpot.set(4.7, 0, -3.5); this.clerkYaw = -Math.PI / 2; this.clerk.root.position.copy(this.clerkSpot); this.clerk.root.rotation.y = this.clerkYaw;
    this.clerk.dress({ top: [0x2c5f8a, 0x7a2a2a, 0x2f5a3a, 0x444444][s.id % 4], legs: 0x26262c } as any);
    // shelves behind the clerk: cigarettes and lottery for a shop, bottles for a bar
    this.box(0.4, 2.2, 5, 5.8, 0, -3.8, wood, true);
    this.products(5.55, -6.2, -1.4, [0.35, 0.8, 1.25, 1.7], 0.12, 0.18, k === 'bar' ? 'bottle' : 'pack', rnd, true);
    // a sign over the counter with the store's name
    const sign = textTexture([s.name], '#151515', '#f4e7c8', 1024, 160, 'bold 72px Georgia, serif');
    const sm = new THREE.Mesh(new THREE.PlaneGeometry(4, 0.62), new THREE.MeshStandardMaterial({ map: sign, emissiveMap: sign, emissive: 0xffffff, emissiveIntensity: 0.35 })); sm.position.set(0, H - 0.55, -D + 0.02); this.room.add(sm);

    if (k === 'theatre') {
      // a small screening room: rows of red seats facing a screen with curtains, the concession stand by the door
      const red = M(0x8a1420, 0.75), dark = M(0x1a1416, 0.8), velvet = M(0x6a0c16, 0.85);
      const c = document.createElement('canvas'); c.width = 768; c.height = 216;
      const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; this.film = { c, tex, t: 0, next: 0 }; this.drawFilm();
      const sx = -1, sw = 6.4, sh = 1.8, sy = 0.5;
      const scr = new THREE.Mesh(new THREE.PlaneGeometry(sw, sh), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
      scr.position.set(sx, sy + sh / 2, -D + 0.06); this.room.add(scr);
      this.box(sw + 0.4, 0.2, 0.06, sx, sy - 0.2, -D + 0.04, dark, false, false); this.box(sw + 0.4, 0.2, 0.06, sx, sy + sh, -D + 0.04, dark, false, false);
      for (const side of [-1, 1]) { // gathered curtains either side of the screen
        for (let i = 0; i < 5; i++) { const x = sx + side * (sw / 2 + 0.25 + i * 0.17); const m = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, H, 10), velvet); m.position.set(x, H / 2, -D + 0.2 + (i % 2) * 0.06); this.room.add(m); }
      }
      this.box(sw + 1.8, 0.35, 0.5, sx, H - 0.35, -D + 0.25, velvet, false, false); // valance
      const L2 = new THREE.PointLight(0x9fb8ff, 9, 11, 1.4); L2.position.set(sx, 1.6, -D + 1.4); this.room.add(L2); this.lights.push(L2);
      // four rows of twelve seats; the back of each row is solid, so you reach a seat from the aisles
      const xs: number[] = []; for (let i = 0; i < 12; i++) xs.push(-5 + i * 0.6);
      const rows = [-8.1, -6.7, -5.3, -3.9];
      const cush = new THREE.InstancedMesh(new THREE.BoxGeometry(0.5, 0.12, 0.48), red, xs.length * rows.length);
      const back = new THREE.InstancedMesh(new THREE.BoxGeometry(0.52, 0.62, 0.1), red, xs.length * rows.length);
      const arm = new THREE.InstancedMesh(new THREE.BoxGeometry(0.07, 0.22, 0.46), dark, (xs.length + 1) * rows.length);
      const m4 = new THREE.Matrix4(); let n = 0, a = 0;
      for (const z of rows) {
        for (const x of xs) { this.seats.push(new THREE.Vector3(x, 0, z)); m4.makeTranslation(x, 0.42, z); cush.setMatrixAt(n, m4); m4.makeRotationX(-0.12).setPosition(x, 0.78, z + 0.27); back.setMatrixAt(n, m4); n++; }
        for (let i = 0; i <= xs.length; i++) { m4.makeTranslation(xs[0] - 0.3 + i * 0.6, 0.6, z); arm.setMatrixAt(a++, m4); }
        this.box(xs.length * 0.6 + 0.1, 0.45, 0.12, xs[0] + (xs.length - 1) * 0.3, 0, z + 0.27, dark, false); // base under the row
        this.cols.push(this.phys.world.createCollider(RAPIER.ColliderDesc.cuboid(xs.length * 0.3 + 0.05, 0.5, 0.06).setTranslation(...this.world(s, xs[0] + (xs.length - 1) * 0.3, 0.5, z + 0.3, _v).toArray() as [number, number, number]).setRotation(quatY(Math.atan2(s.fx, s.fz))).setCollisionGroups(groups(G.WORLD, 0xffff))));
      }
      for (const im of [cush, back, arm]) { im.castShadow = true; im.receiveShadow = true; this.room.add(im); }
      // aisle lights on the floor along the left wall, a popcorn machine on the counter
      for (const z of rows) { const st = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, 0.2), new THREE.MeshStandardMaterial({ color: 0xffe0a0, emissive: 0xffc060, emissiveIntensity: 1.5 })); st.position.set(-5.85, 0.1, z + 0.6); this.room.add(st); }
      const glassP = new THREE.MeshStandardMaterial({ color: 0xfff2c0, emissive: 0xffd060, emissiveIntensity: 0.6, transparent: true, opacity: 0.75, roughness: 0.1 });
      this.box(0.5, 0.6, 0.5, 3.6, 1.03, -2.3, glassP, false); this.box(0.56, 0.08, 0.56, 3.6, 1.63, -2.3, M(0xb01a1a, 0.4), false);
      const ptex = textTexture(['POPCORN  5', 'SODA  3', 'CANDY  3'], '#1a0a0c', '#ffe9a8', 768, 420, 'bold 64px Georgia, serif');
      const pm = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 1.0), new THREE.MeshStandardMaterial({ map: ptex, emissiveMap: ptex, emissive: 0xffffff, emissiveIntensity: 0.5 })); pm.position.set(W / 2 - 0.02, 2.2, -3.6); pm.rotation.y = -Math.PI / 2; this.room.add(pm);
    } else if (k === 'food' || k === 'cafe' || k === 'bar') {
      // tables and chairs, a menu board
      const tm = M(0x3a2a1e, 0.5), cm = M(0x1e1e1e, 0.6);
      for (const [x, z] of [[-4, -3], [-4, -6.5], [-0.8, -3], [-0.8, -6.5]]) {
        this.box(1.1, 0.05, 1.1, x, 0.74, z, tm, false); this.box(0.12, 0.74, 0.12, x, 0, z, cm, false); this.box(0.7, 0.04, 0.7, x, 0, z, cm, false);
        this.cols.push(this.phys.world.createCollider(RAPIER.ColliderDesc.cylinder(0.4, 0.55).setTranslation(...this.world(s, x, 0.4, z, _v).toArray() as [number, number, number]).setCollisionGroups(groups(G.WORLD, 0xffff))));
        for (const a of [0, Math.PI]) { const cx = x + Math.sin(a) * 0.85, cz = z + Math.cos(a) * 0.85; this.box(0.45, 0.05, 0.45, cx, 0.45, cz, cm, false); this.box(0.45, 0.5, 0.05, cx, 0.5, cz + Math.cos(a) * 0.22, cm, false); for (const lx of [-0.18, 0.18]) for (const lz of [-0.18, 0.18]) this.box(0.04, 0.45, 0.04, cx + lx, 0, cz + lz, cm, false, false); }
      }
      const menu = textTexture(k === 'bar' ? ['DRAFTS  7', 'WELL DRINKS  9', 'WINGS  13'] : k === 'cafe' ? ['ESPRESSO  3.50', 'LATTE  5.25', 'CROISSANT  4'] : ['SPECIALS', 'SOUP OF THE DAY  6', 'SANDWICH  11'], '#1c1c1c', '#f0f0e8', 768, 420, 'bold 56px Helvetica, Arial, sans-serif');
      const mm = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.3), new THREE.MeshStandardMaterial({ map: menu, emissiveMap: menu, emissive: 0xffffff, emissiveIntensity: 0.2 })); mm.position.set(-4.2, 2.1, -D + 0.02); this.room.add(mm);
      if (k === 'cafe') this.box(0.6, 0.45, 0.45, 3.6, 1.03, -5, M(0x9a9a9a, 0.25, 0.8), false);
      if (k === 'bar') for (let i = 0; i < 5; i++) { const x = 2.8, z = -2 - i * 0.8; this.box(0.4, 0.05, 0.4, x - 0.2, 0.75, z, M(0x8a1c1c, 0.6), false); this.box(0.06, 0.75, 0.06, x - 0.2, 0, z, M(0x888888, 0.3, 0.8), false, false); }
    } else if (k === 'salon') {
      // three barber chairs facing a long mirror on the left wall, a wash basin, a bench to wait on
      const leather = M(0x7a1414, 0.38, 0.05), chrome = M(0xd8d8dc, 0.12, 1), black = M(0x161616, 0.5);
      // a real mirror: you can watch the barber's work
      const mir = new Reflector(new THREE.PlaneGeometry(7.2, 1.5), { textureWidth: 1024, textureHeight: 256, color: 0xb8bcc0, multisample: 0, clipBias: 0.003 });
      mir.position.set(-W / 2 + 0.04, 1.7, -4.8); mir.rotation.y = Math.PI / 2; this.room.add(mir);
      this.box(0.08, 0.06, 7.4, -W / 2 + 0.06, 2.45, -4.8, chrome, false, false); this.box(0.08, 0.06, 7.4, -W / 2 + 0.06, 0.92, -4.8, chrome, false, false);
      this.box(0.5, 0.05, 7.2, -W / 2 + 0.25, 0.9, -4.8, M(0xf2efe8, 0.3), false); // counter under the mirror
      this.box(0.46, 0.85, 7.2, -W / 2 + 0.23, 0, -4.8, M(0x2a2a2e, 0.5), true);
      this.products(-W / 2 + 0.2, -8, -1.6, [0.95], 0.1, 0.16, 'bottle', rnd, false);
      for (const z of [-2.5, -4.8, -7.1]) {
        const x = -4.3; this.chairs.push(new THREE.Vector3(x, 0, z));
        const base = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 0.06, 24), chrome); base.position.set(x, 0.03, z); this.room.add(base);
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.42, 16), chrome); post.position.set(x, 0.27, z); this.room.add(post);
        this.box(0.62, 0.14, 0.6, x, 0.46, z, leather, false); this.box(0.12, 0.82, 0.6, x + 0.3, 0.55, z, leather, false); this.box(0.14, 0.2, 0.42, x + 0.31, 1.38, z, leather, false);
        for (const dz of [-0.33, 0.33]) { this.box(0.56, 0.06, 0.08, x - 0.02, 0.76, z + dz, black, false); this.box(0.05, 0.22, 0.05, x - 0.22, 0.56, z + dz, chrome, false, false); }
        this.box(0.36, 0.04, 0.4, x - 0.55, 0.2, z, chrome, false, false); // footrest
        this.cols.push(this.phys.world.createCollider(RAPIER.ColliderDesc.cylinder(0.4, 0.3).setTranslation(...this.world(s, x + 0.1, 0.4, z, _v).toArray() as [number, number, number]).setCollisionGroups(groups(G.WORLD, 0xffff))));
        const L = new THREE.PointLight(0xfff0e0, 6, 4, 1.8); L.position.set(-5.3, 2.6, z); this.room.add(L); this.lights.push(L);
      }
      // wash basin at the back and a waiting bench by the window
      this.box(0.9, 0.85, 0.6, -4.6, 0, -D + 0.32, M(0x1c1c1c, 0.4), true); this.box(0.7, 0.12, 0.45, -4.6, 0.85, -D + 0.32, M(0xf4f4f4, 0.15), false);
      this.box(0.04, 0.35, 0.04, -4.6, 0.97, -D + 0.12, chrome, false, false);
      this.box(2.6, 0.45, 0.5, 0.6, 0, -1.2, M(0x3a2a20, 0.6), true); this.box(2.6, 0.1, 0.5, 0.6, 0.45, -1.2, leather, false);
      const price = textTexture(['HAIRCUT  25', 'COLOUR  15', 'BEARD  10'], '#1c1414', '#f3e6d8', 768, 420, 'italic bold 60px Georgia, serif');
      const pm = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 1.2), new THREE.MeshStandardMaterial({ map: price, emissiveMap: price, emissive: 0xffffff, emissiveIntensity: 0.2 })); pm.position.set(-3.6, 1.9, -D + 0.02); this.room.add(pm);
      // a barber pole beside the door
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.9, 24), new THREE.MeshStandardMaterial({ map: poleTexture(), emissive: 0xffffff, emissiveIntensity: 0.25, emissiveMap: poleTexture(), roughness: 0.2 }));
      pole.position.set(-1.4, 1.7, -0.25); pole.userData.spin = true; this.room.add(pole);
    } else if (k === 'fitness') {
      // a mirror wall with dumbbell racks in front of it, treadmills at the back, a bench press and a punching bag
      const steel = M(0x9a9da3, 0.3, 0.9), iron = M(0x18181a, 0.45, 0.6), pad = M(0x111111, 0.6), accent = M(0xd83a2a, 0.5);
      const mir = new Reflector(new THREE.PlaneGeometry(7.6, 2.0), { textureWidth: 1024, textureHeight: 288, color: 0xb8bcc0, multisample: 0, clipBias: 0.003 });
      mir.position.set(-W / 2 + 0.04, 1.45, -4.9); mir.rotation.y = Math.PI / 2; this.room.add(mir);
      for (const z of [-2.5, -4.8, -7.1]) {
        this.chairs.push(new THREE.Vector3(-4.6, 0, z)); // workout spots, in front of each rack
        this.box(0.5, 0.06, 1.6, -5.55, 0.35, z, steel, false); this.box(0.5, 0.06, 1.6, -5.55, 0.7, z, steel, false);
        for (const dz of [-0.75, 0.75]) this.box(0.05, 0.76, 0.05, -5.55, 0, z + dz, steel, false, false);
        this.cols.push(this.phys.world.createCollider(RAPIER.ColliderDesc.cuboid(0.25, 0.4, 0.8).setTranslation(...this.world(s, -5.55, 0.4, z, _v).toArray() as [number, number, number]).setRotation(quatY(Math.atan2(s.fx, s.fz))).setCollisionGroups(groups(G.WORLD, 0xffff))));
        for (const [y, n] of [[0.41, 5], [0.76, 5]] as const) for (let i = 0; i < n; i++) {
          const g = new THREE.Group(); const zz = z - 0.6 + i * 0.3; const r = 0.035 + i * 0.006;
          const b = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.3, 8), steel); b.rotation.x = Math.PI / 2; g.add(b);
          for (const d of [-0.11, 0.11]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.05, 6), iron); p.rotation.x = Math.PI / 2; p.position.z = d; g.add(p); }
          g.position.set(-5.55, y + r, zz); g.rotation.y = Math.PI / 2; this.room.add(g);
        }
      }
      for (const x of [-2.2, 0, 2.2]) { // treadmills facing the back wall
        this.box(0.8, 0.2, 1.8, x, 0, -D + 1.6, iron, true); this.box(0.62, 0.02, 1.5, x, 0.2, -D + 1.65, pad, false);
        for (const dx of [-0.36, 0.36]) this.box(0.05, 1.1, 0.05, x + dx, 0.2, -D + 0.85, steel, false, false);
        this.box(0.78, 0.3, 0.1, x, 1.15, -D + 0.82, iron, false); this.box(0.4, 0.2, 0.02, x, 1.2, -D + 0.88, new THREE.MeshStandardMaterial({ color: 0x102030, emissive: 0x3fb0ff, emissiveIntensity: 0.7 }), false, false);
      }
      this.box(0.4, 0.45, 1.3, 0.2, 0, -4.6, pad, true); this.box(0.42, 0.08, 1.3, 0.2, 0.45, -4.6, accent, false); // bench
      for (const dx of [-0.45, 0.45]) this.box(0.06, 1.15, 0.06, 0.2 + dx, 0, -5.15, steel, false, false);
      { const g = new THREE.Group(); const b = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 2, 10), steel); b.rotation.z = Math.PI / 2; g.add(b); for (const d of [-0.8, -0.7, 0.7, 0.8]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.05, 20), iron); p.rotation.z = Math.PI / 2; p.position.x = d; g.add(p); } g.position.set(0.2, 1.1, -5.15); this.room.add(g); }
      { const bag = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.75, 4, 16), M(0x7a1a14, 0.55)); bag.position.set(1.8, 1.25, -2.2); bag.castShadow = true; bag.userData.swing = true; this.room.add(bag);
        const ch = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 1.5, 6), steel); ch.position.set(1.8, 2.56, -2.2); this.room.add(ch); }
      this.box(5, 0.02, 2.2, 0.6, 0, -4.6, M(0x30343a, 0.95), false, false); // rubber mat
      const sign = textTexture(['NO PAIN', 'NO GAIN'], '#111827', '#7dd3fc', 768, 360, 'bold 96px Helvetica, Arial, sans-serif');
      const sm2 = new THREE.Mesh(new THREE.PlaneGeometry(2.0, 0.94), new THREE.MeshStandardMaterial({ map: sign, emissiveMap: sign, emissive: 0xffffff, emissiveIntensity: 0.5 })); sm2.position.set(-3.9, 2.15, -D + 0.02); this.room.add(sm2);
    } else {
      // aisles of shelves and a row of fridges along the back wall
      const shelf = M(0xd8d8d8, 0.5, 0.3);
      for (const x of [-4.6, -2.2, 0.2]) {
        this.box(0.9, 1.7, 4.4, x, 0, -5.6, shelf, true);
        for (const side of [-1, 1]) this.products(x + side * 0.5, -7.6, -3.6, [0.12, 0.55, 0.98, 1.41], 0.22, 0.28, 'box', rnd, side < 0);
      }
      const fr = M(0x2a2e33, 0.4, 0.5);
      const fg = new THREE.MeshStandardMaterial({ color: 0xdfefff, emissive: 0xcfe6ff, emissiveIntensity: 0.55, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.35 });
      this.box(9, 2.3, 0.8, -1.5, 0, -D + 0.4, fr, true);
      for (let i = 0; i < 6; i++) { const x = -5.5 + i * 1.5 + 0.75; this.box(1.4, 2, 0.04, x, 0.15, -D + 0.82, fg, false, false); this.box(0.04, 0.5, 0.05, x + 0.6, 0.9, -D + 0.86, M(0xcccccc, 0.2, 0.9), false, false); }
      this.products(-5.8, 2.8, -D + 0.55, [0.25, 0.75, 1.25, 1.75], 0.12, 0.2, 'bottle', rnd, false, true);
    }
  }

  /** rows of products on shelves: little boxes, packs or bottles in shop colours (instanced) */
  private products(x0: number, a: number, b: number, levels: number[], w: number, h: number, kind: 'box' | 'pack' | 'bottle', rnd: () => number, faceLeft: boolean, alongX = false) {
    const geo = kind === 'bottle' ? new THREE.CylinderGeometry(w * 0.32, w * 0.36, h, 10).translate(0, h / 2, 0) : new THREE.BoxGeometry(alongX ? w : 0.18, h, alongX ? 0.18 : w).translate(0, h / 2, 0);
    const mat = new THREE.MeshStandardMaterial({ roughness: kind === 'bottle' ? 0.15 : 0.6, metalness: kind === 'bottle' ? 0.1 : 0 });
    const L = Math.abs(b - a); const per = Math.floor(L / (w * 1.15)); const n = per * levels.length;
    const im = new THREE.InstancedMesh(geo, mat, n); const m4 = new THREE.Matrix4(); const col = new THREE.Color();
    const pal = kind === 'bottle' ? [0x3a7a2a, 0x8a5a1a, 0xc8d8e0, 0xb02020, 0x2050a0, 0xe0c040] : [0xd03030, 0xf0c020, 0x2a6ad0, 0x30a050, 0xf08030, 0xffffff, 0x8040a0, 0x202020];
    let i = 0;
    for (const y of levels) for (let j = 0; j < per; j++) {
      const t = Math.min(a, b) + (j + 0.5) * (L / per); const s = 0.85 + rnd() * 0.3; if (rnd() < 0.06) { m4.makeScale(0, 0, 0); im.setMatrixAt(i++, m4); continue; }
      m4.makeScale(1, s, 1); if (alongX) m4.setPosition(t, y, b); else m4.setPosition(x0, y, t); im.setMatrixAt(i++, m4);
      col.setHex(pal[Math.floor(rnd() * pal.length)]); im.setColorAt(i - 1, col);
    }
    void faceLeft; im.castShadow = false; im.receiveShadow = true; this.room.add(im);
  }

  /** the clerk: raises their hands while a gun is pointed at them */
  update(dt: number, threatened: boolean) {
    if (!this.active) return;
    if (this.film) { this.film.t += dt; if (this.film.t > this.film.next) { this.film.next = this.film.t + 1 / 12; this.drawFilm(); } }
    for (const o of this.room.children) { if (o.userData.spin) o.rotation.y += dt * 2; if (o.userData.swing) o.rotation.z = Math.sin(performance.now() / 700) * 0.04; }
    if (threatened) { this.calm = 0; this.hands = Math.min(1, this.hands + dt * 4); } else { this.calm += dt; if (this.calm > 6) this.hands = Math.max(0, this.hands - dt); }
    this.clerk.animate(dt, 0, { grounded: true, aiming: false, pitch: 0 });
    if (this.hands > 0) {
      const h = this.hands; const A = this.clerk;
      A.armL.rotation.x += (-2.7 - A.armL.rotation.x) * h; A.armR.rotation.x += (-2.7 - A.armR.rotation.x) * h;
      A.armL.rotation.z += (0.35 - A.armL.rotation.z) * h; A.armR.rotation.z += (-0.35 - A.armR.rotation.z) * h;
      A.foreL.rotation.x += (-0.5 - A.foreL.rotation.x) * h; A.foreR.rotation.x += (-0.5 - A.foreR.rotation.x) * h;
      A.head.rotation.x += (0.15 - A.head.rotation.x) * h;
    }
  }
}

export interface Interiors { drawFilm(): void }
/** the film: a title card, then a drive past Brookline rooftops at sunset, on a 40 second loop with a flickering old-film look */
Interiors.prototype.drawFilm = function (this: Interiors) {
  const f = (this as any).film as { c: HTMLCanvasElement; tex: THREE.CanvasTexture; t: number } | null; if (!f) return;
  const x = f.c.getContext('2d')!; const w = f.c.width, h = f.c.height; const T = f.t % 40;
  if (T < 6) {
    x.fillStyle = '#0c0a08'; x.fillRect(0, 0, w, h);
    const a = Math.min(1, T / 1.2, (6 - T) / 1.2);
    x.globalAlpha = a; x.fillStyle = '#f2e6c8'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.font = 'italic 26px Georgia, serif'; x.fillText('Coolidge Corner Theatre presents', w / 2, h * 0.3);
    x.font = 'bold 64px Georgia, serif'; x.fillText('THE LAST TROLLEY', w / 2, h * 0.6); x.globalAlpha = 1;
  } else {
    const s = T - 6; const sun = Math.max(0, 1 - s / 34);
    const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, `rgb(${40 + 60 * sun},${30 + 40 * sun},${70 + 30 * sun})`); g.addColorStop(1, `rgb(${230 * sun + 40},${120 * sun + 30},${60 * sun + 40})`);
    x.fillStyle = g; x.fillRect(0, 0, w, h);
    x.fillStyle = `rgba(255,${200 * sun + 40},${120 * sun},0.9)`; x.beginPath(); x.arc(w * 0.72, h * (0.35 + 0.5 * (1 - sun)), 26, 0, Math.PI * 2); x.fill();
    for (const [sp, base, col, step] of [[14, 0.62, '#3a2a38', 46], [40, 0.74, '#241a22', 30], [90, 0.86, '#120c10', 22]] as [number, number, string, number][]) {
      x.fillStyle = col; const off = (s * sp) % (step * 7);
      for (let i = -1; i < w / step + 8; i++) {
        const bx = i * step - off; const r = Math.abs(Math.sin(i * 12.9898 + step) * 43758.5453) % 1; const bh = h * (0.12 + r * 0.22);
        x.fillRect(bx, h * base - bh, step - 3, bh + h);
        if (r > 0.6) { x.beginPath(); x.moveTo(bx - 2, h * base - bh); x.lineTo(bx + step / 2, h * base - bh - 18); x.lineTo(bx + step + 1, h * base - bh); x.fill(); }
      }
    }
    // a trolley rolling along in the foreground, its windows lit
    const tx = ((s * 70) % (w + 260)) - 200, ty = h * 0.8;
    x.fillStyle = '#0a0607'; x.fillRect(tx, ty - 34, 190, 34); x.fillRect(tx + 92, ty - 56, 3, 22);
    x.fillStyle = `rgba(255,214,140,${0.5 + 0.5 * (1 - sun)})`; for (let i = 0; i < 7; i++) x.fillRect(tx + 10 + i * 25, ty - 28, 16, 12);
    x.fillStyle = '#0a0607'; x.fillRect(0, ty, w, h - ty);
  }
  // film grain, scratches and a flicker
  const fl = 0.04 + Math.random() * 0.05; x.fillStyle = `rgba(0,0,0,${fl})`; x.fillRect(0, 0, w, h);
  x.fillStyle = 'rgba(255,255,255,0.08)'; for (let i = 0; i < 40; i++) x.fillRect(Math.random() * w, Math.random() * h, 2, 2);
  if (Math.random() < 0.3) { x.fillStyle = 'rgba(255,255,240,0.15)'; x.fillRect(Math.random() * w, 0, 1, h); }
  f.tex.needsUpdate = true;
};

function poleTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d')!; x.fillStyle = '#f4f4f4'; x.fillRect(0, 0, 128, 128);
  for (let i = -4; i < 8; i++) { x.fillStyle = i % 2 ? '#c8102e' : '#1f3f8f'; x.beginPath(); x.moveTo(i * 32, 128); x.lineTo(i * 32 + 16, 128); x.lineTo(i * 32 + 144, 0); x.lineTo(i * 32 + 128, 0); x.fill(); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t;
}
function mulberry(a: number) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
