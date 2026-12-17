// Fires and the fire engine. Fires are flickering flame sprites with a warm light and a column of smoke; water
// knocks them down. The fire engine's deck gun sprays a heavy arc of water wherever you look (hold Click).
// Firefighter calls, like the fire truck side jobs in the big open-world games: in a fire engine press J and
// dispatch sends you to dumpster and trash fires around town. Put them all out before time runs out; every
// level adds a fire (up to four) and pays more. Walking into a fire hurts.
import * as THREE from 'three';
import type { Roads } from '../npc/roads';

export interface FireHost {
  scene: THREE.Scene; roads: Roads;
  groundY(x: number, z: number): number;
  insideBuilding(x: number, z: number): boolean;
  puff(at: THREE.Vector3, size: number, life: number, color: number): void;
  truck(): { pos: THREE.Vector3; speed: number } | null;
  player(): { pos: THREE.Vector3; inCar: boolean; dead: boolean };
  hurt(n: number): void;
  placeName(x: number, z: number): string;
  pay(n: number): void; toast(t: string, kind?: string): void; help(t: string): void; big(t: string | null, kind?: string): void; click(): void;
}

const R = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];

let _flameTex: THREE.Texture | null = null, _dropTex: THREE.Texture | null = null;
/** a soft teardrop of flame: white-yellow core fading to orange and clear */
function flameTex() {
  if (_flameTex) return _flameTex;
  const c = document.createElement('canvas'); c.width = 64; c.height = 128; const x = c.getContext('2d')!;
  const g = x.createRadialGradient(32, 92, 2, 32, 80, 54);
  g.addColorStop(0, 'rgba(255,250,220,1)'); g.addColorStop(0.25, 'rgba(255,200,80,0.95)'); g.addColorStop(0.55, 'rgba(255,110,20,0.6)'); g.addColorStop(1, 'rgba(200,40,0,0)');
  x.fillStyle = g; x.beginPath(); x.moveTo(32, 2); x.bezierCurveTo(52, 50, 62, 80, 54, 104); x.bezierCurveTo(46, 124, 18, 124, 10, 104); x.bezierCurveTo(2, 80, 12, 50, 32, 2); x.fill();
  _flameTex = new THREE.CanvasTexture(c); _flameTex.colorSpace = THREE.SRGBColorSpace; return _flameTex;
}
function dropTex() {
  if (_dropTex) return _dropTex;
  const c = document.createElement('canvas'); c.width = c.height = 32; const x = c.getContext('2d')!;
  const g = x.createRadialGradient(16, 16, 1, 16, 16, 15); g.addColorStop(0, 'rgba(255,255,255,0.95)'); g.addColorStop(0.5, 'rgba(220,235,255,0.5)'); g.addColorStop(1, 'rgba(200,220,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 32, 32); _dropTex = new THREE.CanvasTexture(c); return _dropTex;
}

/** what's burning: a dumpster, a heap of trash bags, or a pile of pallets */
function fuel(kind: number) {
  const g = new THREE.Group();
  if (kind === 0) {
    const m = new THREE.MeshStandardMaterial({ color: 0x1f4a2a, roughness: 0.7, metalness: 0.3 });
    const box = new THREE.Mesh(new THREE.BoxGeometry(1.9, 1.15, 1.2), m); box.position.y = 0.6; g.add(box);
    const lid = new THREE.Mesh(new THREE.BoxGeometry(1.95, 0.06, 0.7), new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.8 })); lid.position.set(0, 1.25, -0.5); lid.rotation.x = -1.1; g.add(lid);
    for (const z of [0.6, -0.6]) { const w = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.06, 10).rotateX(Math.PI / 2), m); w.position.set(0.8, 0.08, z); g.add(w); }
  } else if (kind === 1) {
    const m = new THREE.MeshStandardMaterial({ color: 0x0c0c0e, roughness: 0.35, metalness: 0.1 });
    for (let i = 0; i < 7; i++) { const b = new THREE.Mesh(new THREE.SphereGeometry(R(0.3, 0.42), 10, 8).scale(1, R(0.7, 1), 1), m); b.position.set(R(-0.7, 0.7), 0.25 + (i > 4 ? 0.35 : 0), R(-0.5, 0.5)); g.add(b); }
  } else {
    const m = new THREE.MeshStandardMaterial({ color: 0x6b5236, roughness: 0.9 });
    for (let i = 0; i < 4; i++) for (let j = 0; j < 5; j++) { const p = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.03, 0.14), m); p.position.set(R(-0.05, 0.05), 0.15 + i * 0.16, -0.4 + j * 0.2); p.rotation.y = i * 0.3; g.add(p); }
  }
  g.traverse((o) => { (o as THREE.Mesh).castShadow = true; (o as THREE.Mesh).receiveShadow = true; });
  return g;
}

interface Flame { s: THREE.Sprite; age: number; life: number; vx: number; vz: number; r: number }
export class Fire {
  /** how hard it burns: 0 is out; it grows back slowly if left alone */
  heat = 1; out = false;
  group = new THREE.Group(); private flames: Flame[] = []; private light: THREE.PointLight; private smokeT = 0; private t = Math.random() * 10; private steamT = 0;
  constructor(public at: THREE.Vector3, public r: number, private H: FireHost, kind: number) {
    this.group.position.copy(at); H.scene.add(this.group);
    const f = fuel(kind); f.rotation.y = Math.random() * 6; this.group.add(f);
    for (let i = 0; i < 26; i++) {
      const mat = new THREE.SpriteMaterial({ map: flameTex(), color: 0xffffff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: true });
      const s = new THREE.Sprite(mat); this.group.add(s); const fl = { s, age: Math.random(), life: R(0.5, 0.9), vx: 0, vz: 0, r: 0 }; this.reset(fl); fl.age = Math.random() * fl.life; this.flames.push(fl);
    }
    this.light = new THREE.PointLight(0xff7a2a, 30, 18, 2); this.light.position.set(0, 1.6, 0); this.group.add(this.light);
  }
  private reset(f: Flame) {
    const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * this.r * 0.8; f.age = 0; f.life = R(0.45, 0.9);
    f.s.position.set(Math.cos(a) * d, R(0.6, 1.0), Math.sin(a) * d); f.vx = R(-0.25, 0.25); f.vz = R(-0.25, 0.25); f.r = R(0.9, 1.5);
  }
  /** water hitting it */
  douse(n: number) { if (this.out) return; this.heat = Math.max(0, this.heat - n); this.steamT -= n * 8; if (this.heat <= 0) this.extinguish(); }
  private extinguish() {
    this.out = true; for (const f of this.flames) f.s.visible = false; this.light.visible = false;
    for (let i = 0; i < 8; i++) this.H.puff(new THREE.Vector3(this.at.x + R(-1, 1), this.at.y + R(0.6, 1.4), this.at.z + R(-1, 1)), 1.1, 3.5, 0xdfe3e6);
  }
  private yT = 0;
  update(dt: number, grow: boolean) {
    // the ground under a far-away fire may not have loaded when it was lit: settle onto it once it has
    this.yT -= dt; if (this.yT <= 0) { this.yT = 1; const y = this.H.groundY(this.at.x, this.at.z); if (isFinite(y) && Math.abs(y - this.at.y) > 0.05) { this.at.y = y; this.group.position.y = y; } }
    this.t += dt; if (this.out) { this.smokeT -= dt; if (this.smokeT <= 0 && this.t < 9e9) { this.smokeT = 0.6; this.H.puff(new THREE.Vector3(this.at.x, this.at.y + 0.9, this.at.z), 0.5, 2.5, 0x9a9a9a); } return; }
    if (grow) this.heat = Math.min(1.3, this.heat + dt * 0.035);
    const h = Math.max(0.15, this.heat);
    for (const f of this.flames) {
      f.age += dt; if (f.age >= f.life) this.reset(f);
      const k = f.age / f.life; f.s.position.x += f.vx * dt; f.s.position.z += f.vz * dt; f.s.position.y += (1.6 + 1.4 * h) * dt;
      const sc = f.r * h * (0.6 + 1.1 * Math.sin(Math.PI * Math.min(1, k * 1.2))) * (1 - 0.4 * k);
      f.s.scale.set(sc * 0.75, sc * 1.4, 1);
      const m = f.s.material; m.opacity = Math.min(1, (1 - k) * 1.6) * 0.85; m.color.setRGB(1, 0.75 - 0.4 * k, 0.45 - 0.4 * k); m.rotation = f.vx * 0.6;
    }
    this.light.intensity = (24 + 14 * Math.sin(this.t * 17) * Math.sin(this.t * 7.3)) * h;
    this.smokeT -= dt;
    if (this.smokeT <= 0) { this.smokeT = 0.22 / h; this.H.puff(new THREE.Vector3(this.at.x + R(-0.4, 0.4), this.at.y + 2.2 * h, this.at.z + R(-0.4, 0.4)), 0.9 * h, 4.5, 0x1c1c1c); }
    if (this.steamT < 0) { this.steamT = 0.15; this.H.puff(new THREE.Vector3(this.at.x + R(-0.8, 0.8), this.at.y + 1.2, this.at.z + R(-0.8, 0.8)), 0.8, 2.2, 0xe8ecef); }
  }
  dispose() {
    this.group.removeFromParent(); this.light.dispose();
    this.group.traverse((o) => { const m = o as THREE.Mesh; if (m.geometry) m.geometry.dispose(); const mt = (m as any).material; if (mt && mt.dispose) mt.dispose(); });
  }
}

interface Drop { s: THREE.Sprite; v: THREE.Vector3; t: number }
const WHERE = ['A dumpster fire', 'Trash bags on fire', 'A pallet fire', 'Fire behind a store', 'Something burning in an alley', 'A rubbish fire'];

export class Firefighter {
  level = 0; stage: 'off' | 'call' = 'off'; left = 0;
  fires: Fire[] = []; private spent: { f: Fire; t: number }[] = [];
  private drops: Drop[] = []; private pool: THREE.Sprite[] = []; private dropMat: THREE.SpriteMaterial; private sprayAcc = 0;
  private limit = 0; private T = 0;
  constructor(private H: FireHost) {
    this.dropMat = new THREE.SpriteMaterial({ map: dropTex(), color: 0xe6f0ff, transparent: true, depthWrite: false, opacity: 0.75, fog: true });
  }
  get active() { return this.stage !== 'off'; }

  toggle() {
    if (this.active) { this.stop(); this.H.toast('Off duty'); this.level = 0; return; }
    this.level = 0; this.call();
  }
  private stop() { for (const f of this.fires) this.spent.push({ f, t: 0 }); this.fires = []; this.stage = 'off'; }

  call() {
    const tr = this.H.truck(); if (!tr) return;
    const n = Math.min(4, this.level + 1);
    const edges = this.H.roads.edges;
    for (let tries = 0; tries < 60; tries++) {
      const a = Math.random() * Math.PI * 2, d = R(140, 380); const x = tr.pos.x + Math.cos(a) * d, z = tr.pos.z + Math.sin(a) * d;
      const near = this.H.roads.nearest(x, z); if (!near || near.d2 > 60 * 60) continue; const e = edges[near.edge]; if (e.hw < 2.5 || e.len < 30) continue;
      const spots: THREE.Vector3[] = []; const side = Math.random() < 0.5 ? 1 : -1; const out = new THREE.Vector3();
      for (let i = 0; i < n; i++) {
        const u = Math.max(4, Math.min(e.len - 4, near.u + (i - (n - 1) / 2) * 7)); this.H.roads.at(near.edge, u, 1, side * (e.hw + R(2.2, 3.2)), out);
        const y = this.H.groundY(out.x, out.z); if (!isFinite(y) || this.H.insideBuilding(out.x, out.z)) break; spots.push(new THREE.Vector3(out.x, y, out.z));
      }
      if (spots.length < n) continue;
      this.fires = spots.map((p) => new Fire(p, R(1.0, 1.4), this.H, Math.floor(Math.random() * 3)));
      const dist = Math.hypot(spots[0].x - tr.pos.x, spots[0].z - tr.pos.z);
      this.limit = this.left = Math.round(dist / 8 + 35 + 22 * n); this.T = 0; this.stage = 'call';
      this.H.help(`${pick(WHERE)} on ${this.H.placeName(spots[0].x, spots[0].z)}. ${n > 1 ? `${n} fires: ` : ''}Drive there and hold Click to spray water.`); this.H.click();
      return;
    }
    this.H.toast('No calls right now', 'warn'); this.stage = 'off';
  }

  /** the deck gun: water leaves `from` along `dir` (unit vector), as long as it's held */
  spray(from: THREE.Vector3, dir: THREE.Vector3, dt: number) {
    this.sprayAcc += dt * 140;
    while (this.sprayAcc >= 1) {
      this.sprayAcc -= 1;
      const s = this.pool.pop() ?? new THREE.Sprite(this.dropMat); s.position.copy(from).addScaledVector(dir, R(0, 0.4)); s.visible = true; this.H.scene.add(s);
      const v = dir.clone().multiplyScalar(R(24, 28)); v.x += R(-0.9, 0.9); v.y += R(-0.6, 0.9); v.z += R(-0.9, 0.9);
      this.drops.push({ s, v, t: 0 });
    }
  }

  update(dt: number) {
    const H = this.H;
    // water drops: arc under gravity, spread into mist, splash on the ground, put out what they land on
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i]; d.t += dt; d.v.y -= 9.8 * dt; d.s.position.addScaledVector(d.v, dt); d.s.scale.setScalar(0.25 + d.t * 0.9);
      let gone = d.t > 2;
      for (const f of this.fires) if (!f.out) { const p = d.s.position; if (Math.hypot(p.x - f.at.x, p.z - f.at.z) < f.r + 1.0 && p.y < f.at.y + 4.5 && p.y > f.at.y - 0.5) { f.douse(0.0042); gone = true; break; } }
      if (!gone && d.t > 0.15) { const p = d.s.position; const gy = H.groundY(p.x, p.z); if (isFinite(gy) && p.y < gy + 0.05) { if (Math.random() < 0.06) H.puff(new THREE.Vector3(p.x, gy + 0.2, p.z), 0.35, 0.9, 0xdfe6ee); gone = true; } }
      if (gone) { d.s.removeFromParent(); this.pool.push(d.s); this.drops.splice(i, 1); }
    }
    for (let i = this.spent.length - 1; i >= 0; i--) { const s = this.spent[i]; s.t += dt; s.f.update(dt, false); if (s.t > 25) { s.f.dispose(); this.spent.splice(i, 1); } }
    if (this.stage !== 'call') return;
    this.T += dt; this.left = this.limit - this.T;
    const P = H.player();
    for (const f of this.fires) {
      f.update(dt, true);
      if (!f.out && !P.inCar && !P.dead && Math.hypot(P.pos.x - f.at.x, P.pos.z - f.at.z) < f.r * 0.9) H.hurt(dt * 22 * f.heat);
    }
    if (this.fires.every((f) => f.out)) {
      this.level++; const n = this.fires.length;
      const pay = n * (110 + this.level * 40) + Math.round(Math.max(0, this.left) * 3) + (this.level % 5 === 0 ? 500 : 0);
      for (const f of this.fires) this.spent.push({ f, t: 0 }); this.fires = []; this.stage = 'off';
      H.pay(pay); H.big(`FIREFIGHTER LEVEL ${this.level}`); setTimeout(() => H.big(null), 1800); H.toast(`All fires out: +$${pay}`, 'good');
      setTimeout(() => { if (this.stage === 'off' && this.level > 0 && this.H.truck()) this.call(); }, 3000);
      return;
    }
    if (this.left <= 0) { H.toast('The fire spread too far. Call over.', 'bad'); this.stop(); this.level = 0; return; }
    if (!H.truck() && P.inCar) { /* in another vehicle: keep going, they can come back */ }
  }

  blips() { return this.fires.filter((f) => !f.out).map((f) => ({ x: f.at.x, z: f.at.z })); }
  target(from: THREE.Vector3) {
    let best: { x: number; z: number } | null = null, bd = 1e18;
    for (const f of this.fires) if (!f.out) { const d = (f.at.x - from.x) ** 2 + (f.at.z - from.z) ** 2; if (d < bd) { bd = d; best = { x: f.at.x, z: f.at.z }; } }
    return best;
  }
  status() {
    if (!this.active) return null;
    const s = Math.max(0, Math.ceil(this.left)); const t = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    const lit = this.fires.filter((f) => !f.out).length;
    return { title: `FIREFIGHTER LV ${this.level + 1}`, time: t, sub: `${lit} fire${lit === 1 ? '' : 's'} burning`, warn: s < 15 };
  }
}
