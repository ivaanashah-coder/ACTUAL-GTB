// The export list, like import/export in the big open-world games: a buyer wants three kinds of car.
// Find one parked or in traffic, take it, and bring it to the export lot in one piece. The cleaner the
// car, the better the price. Deliver all three and a new list comes in with a bonus.
import * as THREE from 'three';
import { Physics, G, groups, RAPIER, quatY } from '../physics/physics';

export interface ExportsHost {
  scene: THREE.Scene; phys: Physics;
  car(): { id: string; type: string; name: string; pos: THREE.Vector3; speed: number; health: number; mine: boolean } | null;
  take(): void; // the buyer's crew takes the car: the player steps out, the car is gone
  pay(n: number): void; toast(t: string, kind?: string): void; help(t: string): void;
}

const PRICE: Record<string, number> = { sedan: 300, hatch: 260, wagon: 320, hybrid: 340, suv: 420, pickup: 400, share: 240, roadster: 900, antique: 800, sports: 1100, muscle: 850, taxi: 380, police: 1300 };
const COMMON = ['sedan', 'hatch', 'wagon', 'hybrid', 'suv', 'pickup', 'share', 'taxi'];
const RARE = ['roadster', 'antique', 'sports', 'muscle', 'police'];
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];

export class Exports {
  wanted: { type: string; done: boolean }[] = []; at: THREE.Vector3; private said = ''; private lastCar = ''; private lock = false; private T = 0;
  private ring: THREE.Mesh; private beam: THREE.Mesh;

  constructor(private H: ExportsHost, at: THREE.Vector3, yaw: number, private names: (id: string) => string) {
    this.at = at.clone(); this.yard(yaw);
    const m = new THREE.MeshBasicMaterial({ color: 0x46d0ff, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(3.6, 3.6, 18, 32, 1, true), m); this.beam.position.set(at.x, at.y + 9, at.z); H.scene.add(this.beam);
    this.ring = new THREE.Mesh(new THREE.RingGeometry(3.3, 3.9, 48), new THREE.MeshBasicMaterial({ color: 0x46d0ff, transparent: true, opacity: 0.75, depthWrite: false, side: THREE.DoubleSide }));
    this.ring.rotation.x = -Math.PI / 2; this.ring.position.set(at.x, at.y + 0.12, at.z); H.scene.add(this.ring);
    const saved = (() => { try { return JSON.parse(localStorage.getItem('gtb.exports') || 'null'); } catch { return null; } })();
    if (Array.isArray(saved) && saved.length === 3 && saved.every((w) => PRICE[w?.type])) this.wanted = saved; else this.newList();
  }

  /** a fenced asphalt yard with a shipping container and a sign; the open side (local +z) faces the street */
  private yard(yaw: number) {
    const H = this.H; const g = new THREE.Group(); g.position.copy(this.at); g.rotation.y = yaw; H.scene.add(g);
    const W = 26, D = 20;
    const asphalt = new THREE.MeshStandardMaterial({ color: 0x2b2b2d, roughness: 0.92 });
    const pad = new THREE.Mesh(new THREE.BoxGeometry(W, 0.12, D), asphalt); pad.position.y = -0.02; pad.receiveShadow = true; g.add(pad);
    const paint = new THREE.MeshStandardMaterial({ color: 0xe8e4d8, roughness: 0.8 });
    for (let i = -2; i <= 2; i++) { const l = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.01, 6), paint); l.position.set(i * 3.4 - 4, 0.05, -5); g.add(l); }
    // chain-link fence on three sides
    const post = new THREE.MeshStandardMaterial({ color: 0x8a8d90, metalness: 0.7, roughness: 0.45 });
    const mesh = new THREE.MeshStandardMaterial({ map: linkTex(), transparent: true, alphaTest: 0.3, side: THREE.DoubleSide, metalness: 0.6, roughness: 0.5 });
    const run = (x0: number, z0: number, x1: number, z1: number) => {
      const L = Math.hypot(x1 - x0, z1 - z0); const n = Math.ceil(L / 3);
      for (let i = 0; i <= n; i++) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.3, 8), post); p.position.set(x0 + (x1 - x0) * i / n, 1.15, z0 + (z1 - z0) * i / n); p.castShadow = true; g.add(p); }
      const tex = (mesh.map as THREE.Texture).clone(); tex.repeat.set(L / 1.2, 2); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.needsUpdate = true;
      const f = new THREE.Mesh(new THREE.PlaneGeometry(L, 2.2), mesh.clone()); (f.material as THREE.MeshStandardMaterial).map = tex;
      f.position.set((x0 + x1) / 2, 1.15, (z0 + z1) / 2); f.rotation.y = Math.atan2(-(z1 - z0), x1 - x0); g.add(f);
      const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, L, 6).rotateZ(Math.PI / 2), post); rail.position.copy(f.position).setY(2.25); rail.rotation.y = f.rotation.y; g.add(rail);
      this.wall(g, yaw, (x0 + x1) / 2, (z0 + z1) / 2, L, f.rotation.y);
    };
    run(-W / 2, D / 2, -W / 2, -D / 2); run(-W / 2, -D / 2, W / 2, -D / 2); run(W / 2, -D / 2, W / 2, D / 2);
    run(-W / 2, D / 2, -W / 2 + 6, D / 2); run(W / 2 - 6, D / 2, W / 2, D / 2);
    // a shipping container being loaded, at the back left
    const cont = new THREE.Mesh(new THREE.BoxGeometry(12.2, 2.6, 2.45), new THREE.MeshStandardMaterial({ map: containerTex(), roughness: 0.6, metalness: 0.4 }));
    cont.position.set(-5.5, 1.36, -D / 2 + 2.2); cont.castShadow = true; cont.receiveShadow = true; g.add(cont);
    const cp = cont.position.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw).add(this.at);
    H.phys.world.createCollider(RAPIER.ColliderDesc.cuboid(6.1, 1.3, 1.225).setTranslation(cp.x, cp.y, cp.z).setRotation(quatY(yaw)).setCollisionGroups(groups(G.WORLD, 0xffff)));
    // the sign over the gap in the front fence
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(6, 1.1), new THREE.MeshBasicMaterial({ map: signTex(), side: THREE.DoubleSide })); sign.position.set(0, 3.4, D / 2); g.add(sign);
    for (const x of [-3.1, 3.1]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 4, 8), post); p.position.set(x, 2, D / 2); p.castShadow = true; g.add(p); }
    // the drop spot is in the middle of the yard
  }
  /** a thin collider along a fence run (local coordinates of the yard) */
  private wall(_g: THREE.Group, yaw: number, x: number, z: number, L: number, ry: number) {
    const p = new THREE.Vector3(x, 1.1, z).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw).add(this.at);
    this.H.phys.world.createCollider(RAPIER.ColliderDesc.cuboid(L / 2, 1.1, 0.06).setTranslation(p.x, p.y, p.z).setRotation(quatY(yaw + ry)).setCollisionGroups(groups(G.WORLD, 0xffff)));
  }

  private newList() {
    const a = [...COMMON].sort(() => Math.random() - 0.5);
    this.wanted = [{ type: a[0], done: false }, { type: a[1], done: false }, { type: pick(RARE), done: false }];
    this.save();
  }
  private save() { localStorage.setItem('gtb.exports', JSON.stringify(this.wanted)); }
  /** the list, for the help line and the map */
  text() { return this.wanted.map((w) => `${w.done ? '✓ ' : ''}${this.names(w.type)} $${PRICE[w.type]}`).join(' · '); }
  private open(type: string) { return this.wanted.find((w) => w.type === type && !w.done); }

  update(dt: number) {
    const H = this.H; this.T += dt; (this.beam.material as THREE.MeshBasicMaterial).opacity = 0.16 + 0.07 * Math.sin(this.T * 3);
    const c = H.car();
    // getting into a car on the list: say so once
    if (c && c.id !== this.lastCar) { this.lastCar = c.id; if (!c.mine && this.open(c.type)) H.toast(`The export buyer wants this ${c.name}: bring it to the export lot (blue on the map) for up to $${PRICE[c.type]}.`, 'radio'); }
    if (!c) this.lastCar = '';
    const near = c && Math.hypot(c.pos.x - this.at.x, c.pos.z - this.at.z) < 4.2;
    if (!near) { this.lock = false; this.helpOnce(''); return; }
    if (this.lock) return;
    const w = this.open(c.type);
    if (c.mine) { this.helpOnce("Export lot: they don't buy your own car"); return; }
    if (!w) { this.helpOnce(`Export lot wants: ${this.text()}`); return; }
    if (Math.abs(c.speed) > 1.5) { this.helpOnce('Export lot: stop here to hand over the car'); return; }
    this.lock = true;
    const dmg = Math.max(0, 100 - c.health); const price = Math.max(40, Math.round(PRICE[w.type] * (1 - Math.min(0.8, dmg / 100))));
    w.done = true; H.take(); H.pay(price);
    if (this.wanted.every((x) => x.done)) {
      const bonus = 500; H.pay(bonus);
      H.toast(`Export lot: +$${price} for the ${c.name}${dmg > 5 ? ` (cut for damage)` : ''}. List complete, +$${bonus} bonus. A new list is in.`, 'good');
      this.newList();
    } else {
      H.toast(`Export lot: +$${price} for the ${c.name}${dmg > 5 ? ` (cut for damage)` : ''}. Still wanted: ${this.wanted.filter((x) => !x.done).map((x) => this.names(x.type)).join(', ')}.`, 'good');
      this.save();
    }
    this.helpOnce('');
  }
  private helpOnce(t: string) { if (t !== this.said) { this.said = t; this.H.help(t); } }
}

function linkTex() {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d')!;
  g.strokeStyle = 'rgba(200,204,208,1)'; g.lineWidth = 3;
  g.beginPath(); g.moveTo(0, 0); g.lineTo(64, 64); g.moveTo(64, 0); g.lineTo(0, 64); g.moveTo(-32, 32); g.lineTo(32, -32); g.moveTo(32, 96); g.lineTo(96, 32); g.moveTo(-32, 32); g.lineTo(32, 96); g.moveTo(32, -32); g.lineTo(96, 32); g.stroke();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function containerTex() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 128; const g = c.getContext('2d')!;
  g.fillStyle = '#9b3a26'; g.fillRect(0, 0, 512, 128);
  for (let x = 0; x < 512; x += 8) { g.fillStyle = x % 16 ? 'rgba(0,0,0,0.18)' : 'rgba(255,255,255,0.06)'; g.fillRect(x, 0, 4, 128); }
  for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(60,30,15,${Math.random() * 0.25})`; g.fillRect(Math.random() * 512, Math.random() * 128, 6 + Math.random() * 30, 2 + Math.random() * 12); }
  g.fillStyle = 'rgba(255,255,255,0.85)'; g.font = 'bold 22px Arial'; g.fillText('BKLU 401229 4', 24, 36);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function signTex() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 96; const g = c.getContext('2d')!;
  g.fillStyle = '#10324a'; g.fillRect(0, 0, 512, 96); g.strokeStyle = '#46d0ff'; g.lineWidth = 6; g.strokeRect(6, 6, 500, 84);
  g.fillStyle = '#fff'; g.font = 'bold 46px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('EXPORT YARD', 256, 50);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
