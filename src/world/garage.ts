// Your garage: a covered carport in the Centre Street lot. Drive any car you like into one of its bays,
// stop, and press E to keep it. Kept cars stay in your garage between visits (saved in this browser),
// and V brings any of them, or a car you bought, to wherever you are.
import * as THREE from 'three';
import { Physics, G, groups, RAPIER, quatY } from '../physics/physics';

export interface KeptCar { type: string; color: string; name: string; at: number }

export interface GarageHost {
  phys: Physics; scene: THREE.Scene;
  height(x: number, z: number): number;
  car(): { pos: THREE.Vector3; speed: number; type: string; color: string; name: string; air: boolean; kept: boolean } | null;
  wanted(): number; night(): number;
  pressed(code: string): boolean;
  store(): void; // take the player out of the car and put the car away
  toast(t: string, kind?: string): void; help(t: string): void; sound(): void;
}

const KEY = 'gtb.garage.v1';
export const GARAGE_MAX = 8;
const BAYS = 3, BW = 3.6, BD = 7, HT = 3.2;

export class Garage {
  at: THREE.Vector3; private yaw: number; private g = new THREE.Group(); private said = ''; private lamps: THREE.MeshStandardMaterial;
  cars: KeptCar[] = [];

  constructor(private H: GarageHost, pad: { x: number; z: number; yaw: number }) {
    try { const v = JSON.parse(localStorage.getItem(KEY) || '[]'); if (Array.isArray(v)) this.cars = v.filter((c) => c && typeof c.type === 'string').slice(0, GARAGE_MAX); } catch { /* ignore */ }
    this.yaw = pad.yaw;
    // sit the slab on the highest corner so no corner floats
    let y = -1e9; for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const p = this.local(a * BAYS * BW / 2, b * BD / 2, new THREE.Vector3(), pad.x, pad.z); y = Math.max(y, H.height(p.x, p.z)); }
    this.at = new THREE.Vector3(pad.x, y, pad.z);
    const g = this.g; g.position.copy(this.at); g.rotation.y = this.yaw; H.scene.add(g);
    const W = BAYS * BW;
    const steel = new THREE.MeshStandardMaterial({ color: 0x2b3a33, roughness: 0.45, metalness: 0.6 });
    const roofM = new THREE.MeshStandardMaterial({ color: 0x9aa3a8, roughness: 0.5, metalness: 0.5, map: ribTex(), side: THREE.DoubleSide });
    const wallM = new THREE.MeshStandardMaterial({ color: 0xb9bcb6, roughness: 0.85, map: ribTex(true) });
    const slabM = new THREE.MeshStandardMaterial({ color: 0x6d7073, roughness: 0.75 });
    const paint = new THREE.MeshStandardMaterial({ color: 0xf2f0e6, roughness: 0.6 });
    this.lamps = new THREE.MeshStandardMaterial({ color: 0xfff6e0, emissive: 0xfff1cf, emissiveIntensity: 0.2 });
    const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, yy: number, z: number, solid?: [number, number, number]) => {
      const o = new THREE.Mesh(geo, m); o.position.set(x, yy, z); o.castShadow = true; o.receiveShadow = true; g.add(o);
      if (solid) { const p = this.local(x, z, new THREE.Vector3()).setY(this.at.y + yy); H.phys.world.createCollider(RAPIER.ColliderDesc.cuboid(...solid).setTranslation(p.x, p.y, p.z).setRotation(quatY(this.yaw)).setCollisionGroups(groups(G.WORLD, 0xffff))); }
      return o;
    };
    // local frame: +z is the open front, bays run across x
    add(new THREE.BoxGeometry(W + 0.6, 0.12, BD + 0.8), slabM, 0, 0.04, 0);
    // posts at every bay line, front and back, with a beam along each row
    for (let i = 0; i <= BAYS; i++) {
      const x = -W / 2 + i * BW;
      for (const z of [BD / 2, -BD / 2]) add(new THREE.BoxGeometry(0.16, HT, 0.16), steel, x, HT / 2, z, [0.08, HT / 2, 0.08]);
      // bay lines and a bay number painted on the slab
      if (i < BAYS) { const n = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.8), new THREE.MeshBasicMaterial({ map: numTex(i + 1), transparent: true, depthWrite: false })); n.rotation.x = -Math.PI / 2; n.position.set(x + BW / 2, 0.111, BD / 2 - 0.9); g.add(n); }
      add(new THREE.BoxGeometry(0.1, 0.01, BD - 0.4), paint, x, 0.105, 0);
    }
    for (const z of [BD / 2, -BD / 2]) add(new THREE.BoxGeometry(W + 0.3, 0.22, 0.18), steel, 0, HT - 0.11, z);
    for (let i = 0; i <= BAYS; i++) add(new THREE.BoxGeometry(0.12, 0.18, BD + 0.2), steel, -W / 2 + i * BW, HT - 0.09, 0);
    // roof sheet, sloping down to the back, with a fascia sign over the front
    const roof = add(new THREE.BoxGeometry(W + 0.9, 0.06, BD + 1.2), roofM, 0, HT + 0.12, 0); roof.rotation.x = -0.04;
    add(new THREE.BoxGeometry(W + 0.9, 0.62, 0.08), steel, 0, HT + 0.02, BD / 2 + 0.6);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(W * 0.6, 0.48), new THREE.MeshBasicMaterial({ map: signTex() })); sign.position.set(0, HT + 0.02, BD / 2 + 0.645); g.add(sign);
    // corrugated back wall and the ends half walled
    add(new THREE.BoxGeometry(W + 0.2, HT, 0.12), wallM, 0, HT / 2, -BD / 2 - 0.08, [(W + 0.2) / 2, HT / 2, 0.06]);
    for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.1, HT * 0.55, BD * 0.6), wallM, s * (W / 2 + 0.05), HT * 0.275, -BD * 0.2, [0.05, HT * 0.275, BD * 0.3]);
    // wheel stops at the back of each bay and a light over each bay
    for (let i = 0; i < BAYS; i++) {
      const x = -W / 2 + (i + 0.5) * BW;
      add(new THREE.BoxGeometry(1.6, 0.14, 0.22), new THREE.MeshStandardMaterial({ color: 0xd8b93a, roughness: 0.7 }), x, 0.17, -BD / 2 + 0.6);
      add(new THREE.BoxGeometry(1.2, 0.05, 0.22), this.lamps, x, HT - 0.02, 0);
    }
  }

  private local(x: number, z: number, out: THREE.Vector3, ox = this.at.x, oz = this.at.z) {
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw); return out.set(ox + x * c + z * s, 0, oz - x * s + z * c);
  }
  private inside(p: THREE.Vector3) {
    const c = Math.cos(-this.yaw), s = Math.sin(-this.yaw); const dx = p.x - this.at.x, dz = p.z - this.at.z;
    const x = dx * c + dz * s, z = -dx * s + dz * c;
    return Math.abs(x) < (BAYS * BW) / 2 && Math.abs(z) < BD / 2 + 0.6 && Math.abs(p.y - this.at.y) < 3;
  }
  near(p: THREE.Vector3, r: number) { return Math.hypot(p.x - this.at.x, p.z - this.at.z) < r; }

  update() {
    const H = this.H; this.lamps.emissiveIntensity = 0.2 + H.night() * 2.2;
    const car = H.car(); let msg = '';
    if (car && this.inside(car.pos)) {
      if (car.air) msg = "Aircraft don't fit in the garage";
      else if (Math.abs(car.speed) > 1.5) msg = 'Your garage: stop in a bay to keep this car';
      else if (H.wanted() > 0) msg = 'Lose the police before you put a car away';
      else if (car.kept) {
        msg = `E: park the ${car.name} back in your garage`;
        if (H.pressed('KeyE')) { H.store(); H.sound(); H.help(''); this.said = ''; H.toast(`The ${car.name} is back in your garage.`, 'good'); return; }
      }
      else if (this.cars.length >= GARAGE_MAX) msg = `Your garage is full (${GARAGE_MAX} cars). Press V to choose one to take out or scrap.`;
      else {
        msg = `E: keep this ${car.name} in your garage (${this.cars.length}/${GARAGE_MAX})`;
        if (H.pressed('KeyE')) {
          this.cars.push({ type: car.type, color: car.color, name: car.name, at: Date.now() }); this.save();
          H.store(); H.sound(); H.help(''); this.said = '';
          H.toast(`The ${car.name} is in your garage. Press V anywhere to have it brought to you.`, 'good');
          return;
        }
      }
    }
    if (msg !== this.said) { this.said = msg; H.help(msg); }
  }
  take(i: number) { const c = this.cars[i]; if (!c) return null; return c; }
  scrap(i: number) { this.cars.splice(i, 1); this.save(); }
  private save() { try { localStorage.setItem(KEY, JSON.stringify(this.cars)); } catch { /* private mode */ } }
}

let _rib: THREE.CanvasTexture | null = null, _ribW: THREE.CanvasTexture | null = null;
/** corrugated sheet: light and dark stripes */
function ribTex(wall = false) {
  if (wall && _ribW) return _ribW; if (!wall && _rib) return _rib;
  const c = document.createElement('canvas'); c.width = 128; c.height = 8; const x = c.getContext('2d')!;
  const gr = x.createLinearGradient(0, 0, 16, 0); gr.addColorStop(0, '#d8d8d8'); gr.addColorStop(0.5, '#ffffff'); gr.addColorStop(1, '#bdbdbd');
  for (let i = 0; i < 8; i++) { x.fillStyle = gr; x.save(); x.translate(i * 16, 0); x.fillRect(0, 0, 16, 8); x.restore(); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(wall ? 5 : 6, 1); if (wall) t.rotation = 0; t.colorSpace = THREE.SRGBColorSpace;
  if (wall) _ribW = t; else _rib = t; return t;
}
function signTex() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 80; const g = c.getContext('2d')!;
  g.fillStyle = '#16352a'; g.fillRect(0, 0, 512, 80); g.strokeStyle = '#e9c75a'; g.lineWidth = 4; g.strokeRect(6, 6, 500, 68);
  g.fillStyle = '#f4efe2'; g.font = 'bold 46px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('YOUR GARAGE', 256, 42);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function numTex(n: number) {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d')!;
  g.fillStyle = '#f2f0e6'; g.font = 'bold 54px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(n), 32, 35);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
