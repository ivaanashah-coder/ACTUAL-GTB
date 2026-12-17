// Food delivery shifts, the side job everyone ends up doing in an open-world city: on a Street Bike
// press J, ride to a lit restaurant or cafe, stop outside to grab the order (an insulated box goes
// on the back), then get it to the customer's door while it is still hot. Crashes spill the food and
// cost you the tip; quick runs chain into a streak.
import * as THREE from 'three';
import type { Roads } from '../npc/roads';

export interface Front { name: string; kind: string; x: number; y: number; z: number; fx: number; fz: number }
export interface DeliveryHost {
  scene: THREE.Scene; roads: Roads;
  groundY(x: number, z: number): number;
  bike(): { pos: THREE.Vector3; speed: number; health: number; root: THREE.Object3D } | null;
  fronts(): Front[];
  customer(): { root: THREE.Object3D; av: { animate(dt: number, speed: number, s: { grounded: boolean; aiming: boolean; pitch: number }): void }; dispose(): void };
  placeName(x: number, z: number): string;
  pay(n: number): void; toast(t: string, kind?: string): void; help(t: string): void; click(): void;
}

type Stage = 'off' | 'pickup' | 'drop';
const R = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];
const ORDERS: Record<string, string[]> = {
  food: ['a large pizza', 'two burritos', 'pad thai and dumplings', 'a family bucket of wings', 'sushi for four', 'a curry and naan'],
  cafe: ['four lattes and bagels', 'a box of pastries', 'iced coffees for the office', 'two smoothies and a wrap'],
  bar: ['burgers and fries', 'a basket of nachos', 'fish and chips'],
};
const THANKS = ['Still hot, thank you!', 'Perfect timing.', 'You are a lifesaver.', 'Five stars, easy.'];
const COLD = ['It is cold...', 'Did you stop for a nap?', 'Took a while, huh.'];
const MESSY = ['Why is the box upside down?', 'It is all over the lid.', 'Was there an accident?'];

export class Delivery {
  stage: Stage = 'off'; streak = 0; target = new THREE.Vector3();
  /** 100 = piping hot, 0 = stone cold */
  heat = 100; spill = 0;
  private T = 0; private limit = 0; private dist = 0; private hp = 100; private said = ''; private stillT = 0;
  private from: Front | null = null; private order = '';
  private box: THREE.Group; private beam: THREE.Mesh; private ring: THREE.Mesh;
  private who: ReturnType<DeliveryHost['customer']> | null = null; private whoT = 0;

  constructor(private H: DeliveryHost) {
    const m = new THREE.MeshBasicMaterial({ color: 0xff7a2a, transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.2, 26, 32, 1, true), m); this.beam.visible = false; H.scene.add(this.beam);
    this.ring = new THREE.Mesh(new THREE.RingGeometry(1.9, 2.5, 40), new THREE.MeshBasicMaterial({ color: 0xff7a2a, transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide }));
    this.ring.rotation.x = -Math.PI / 2; this.ring.visible = false; H.scene.add(this.ring);
    this.box = deliveryBox();
  }

  get active() { return this.stage !== 'off'; }
  get left() { return this.stage === 'drop' ? Math.max(0, this.limit - this.T) : 0; }

  /** J on a street bike: start a shift, or end it */
  toggle() {
    if (this.active) { this.end('Shift over.'); return; }
    const b = this.H.bike(); if (!b) return;
    const f = this.restaurant(b.pos); if (!f) { this.H.toast('No restaurants are taking orders near here. Ride toward Coolidge Corner.', 'bad'); return; }
    this.from = f; this.order = pick(ORDERS[f.kind] ?? ORDERS.food);
    this.target.set(f.x + f.fx * 2.2, f.y, f.z + f.fz * 2.2);
    this.stage = 'pickup'; this.T = 0; this.stillT = 0; this.mark(this.target); this.H.click();
    this.H.toast(`Delivery shift on. ${f.name} has ${this.order} ready. Ride over and stop outside to pick it up.`, 'radio');
  }

  private restaurant(p: THREE.Vector3) {
    const all = this.H.fronts().filter((f) => f.kind === 'food' || f.kind === 'cafe' || f.kind === 'bar');
    const near = all.map((f) => ({ f, d: Math.hypot(f.x - p.x, f.z - p.z) })).filter((o) => o.d > 40 && o.d < 900);
    if (!near.length) { const any = all.map((f) => ({ f, d: Math.hypot(f.x - p.x, f.z - p.z) })).sort((a, b) => a.d - b.d)[0]; return any && any.d < 2500 ? any.f : null; }
    near.sort((a, b) => a.d - b.d); return pick(near.slice(0, 6)).f;
  }

  /** a doorstep on the pavement of a real street, lo to hi metres from p */
  private spot(p: THREE.Vector3, lo: number, hi: number, out: THREE.Vector3) {
    const E = this.H.roads.edges; if (!E.length) return false;
    for (let i = 0; i < 600; i++) {
      const ei = Math.floor(Math.random() * E.length); const e = E[ei]; if (e.cls < 1 || e.hw < 2 || e.len < 20) continue;
      const u = R(5, e.len - 5); const side = Math.random() < 0.5 ? 1 : -1;
      this.H.roads.at(ei, u, 1, (e.hw + 1.6) * side, out);
      const d = Math.hypot(out.x - p.x, out.z - p.z); if (d < lo || d > hi) continue;
      const y = this.H.groundY(out.x, out.z); if (!isFinite(y)) continue; out.y = y; return true;
    }
    return false;
  }
  private mark(p: THREE.Vector3) { this.beam.position.set(p.x, p.y + 13, p.z); this.ring.position.set(p.x, p.y + 0.12, p.z); this.beam.visible = this.ring.visible = true; }

  update(dt: number) {
    if (this.who) { this.whoT -= dt; this.who.av.animate(dt, 0, { grounded: true, aiming: false, pitch: 0 }); if (this.whoT <= 0) { this.who.dispose(); this.who = null; } }
    if (!this.active) return;
    const H = this.H; const b = H.bike();
    if (!b) { this.end(this.stage === 'drop' ? 'You left the bike. The order was cancelled.' : 'Shift over.'); return; }
    this.T += dt; (this.beam.material as THREE.MeshBasicMaterial).opacity = 0.2 + 0.1 * Math.sin(this.T * 4);
    const d = Math.hypot(b.pos.x - this.target.x, b.pos.z - this.target.z);
    if (this.stage === 'drop') {
      // the food cools, faster once the clock runs low; a hard knock spills some of it
      this.heat = Math.max(0, this.heat - dt * (this.T > this.limit * 0.6 ? 1.6 : 0.55));
      const hit = this.hp - b.health; if (hit > 2) { this.spill = Math.min(100, this.spill + hit * 2.2); if (hit > 6) H.toast(this.spill > 60 ? 'The food is everywhere. Keep going, they might still pay.' : 'The box took a knock. Easy does it.', 'bad'); }
      this.hp = b.health;
      if (this.left <= 0) { this.end('Too late. The customer cancelled the order.'); return; }
    }
    if (d >= 7) { this.helpOnce(''); return; }
    if (Math.abs(b.speed) > 2) { this.helpOnce(this.stage === 'pickup' ? 'Stop outside to pick up the order' : 'Stop here to hand over the food'); this.stillT = 0; return; }
    this.stillT += dt; if (this.stillT >= 0.6) { if (this.stage === 'pickup') this.pickUp(b); else this.handOver(b); }
  }

  private helpOnce(t: string) { if (t !== this.said) { this.said = t; this.H.help(t); } }

  private pickUp(b: NonNullable<ReturnType<DeliveryHost['bike']>>) {
    const H = this.H; this.stillT = 0;
    if (!this.spot(b.pos, 260, 950, this.target)) { this.end('The order was cancelled.'); return; }
    this.box.position.set(-0.8, 1.05, 0); this.box.rotation.set(0, 0, 0); b.root.add(this.box);
    this.dist = Math.hypot(this.target.x - b.pos.x, this.target.z - b.pos.z);
    this.limit = Math.round(this.dist * 1.3 / 13 + 22); this.T = 0; this.heat = 100; this.spill = 0; this.hp = b.health;
    this.stage = 'drop'; this.mark(this.target); H.click();
    H.toast(`Picked up ${this.order} from ${this.from?.name ?? 'the kitchen'}. Deliver to ${H.placeName(this.target.x, this.target.z)} while it is hot: ${this.limit} seconds.`, 'radio');
  }

  private handOver(b: NonNullable<ReturnType<DeliveryHost['bike']>>) {
    const H = this.H; this.streak++;
    const base = Math.round(25 + this.dist * 0.06);
    const tip = Math.round(base * 0.9 * (this.heat / 100) * (1 - this.spill / 100));
    const bonus = this.streak > 1 ? Math.min(6, this.streak - 1) * 12 : 0;
    const total = base + tip + bonus;
    H.pay(total);
    const line = this.spill > 40 ? pick(MESSY) : this.heat < 45 ? pick(COLD) : pick(THANKS);
    H.toast(`Delivered: +$${total} (pay $${base}, tip $${tip}${bonus ? `, streak x${this.streak} $${bonus}` : ''}). "${line}"`, 'good');
    // the customer waits at the door, takes the bag and goes back in
    this.who?.dispose(); const c = H.customer(); c.root.position.copy(this.target); c.root.rotation.y = Math.atan2(b.pos.x - this.target.x, b.pos.z - this.target.z); H.scene.add(c.root); this.who = c; this.whoT = 4;
    this.box.removeFromParent();
    this.stage = 'off'; this.hide(); this.said = ''; H.help('');
    const s = this.streak; this.toggle(); this.streak = s;
  }

  private end(msg: string) {
    this.box.removeFromParent();
    if (this.stage !== 'off') this.H.toast(msg, msg.startsWith('Shift') ? 'radio' : 'bad');
    this.stage = 'off'; this.hide(); this.streak = 0; this.said = ''; this.H.help('');
  }
  private hide() { this.beam.visible = this.ring.visible = false; }
  blip() { return this.active ? { x: this.target.x, z: this.target.z } : null; }
  status() {
    if (this.stage !== 'drop') return null;
    const s = Math.ceil(this.left);
    return { title: 'FOOD DELIVERY', time: `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`, sub: `Food ${Math.round(this.heat)}% hot${this.spill > 5 ? `, ${Math.round(this.spill)}% spilled` : ''}`, warn: this.left < 15 || this.heat < 40 };
  }
}

/** an insulated courier backpack-box: orange shell, dark lid seam, reflective strip and a logo panel */
function deliveryBox() {
  const g = new THREE.Group(); g.name = 'delivery box';
  const shell = new THREE.MeshStandardMaterial({ color: 0xe8641c, roughness: 0.55 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x1d1d1f, roughness: 0.7 });
  const refl = new THREE.MeshStandardMaterial({ color: 0xd8dde0, roughness: 0.2, metalness: 0.6, emissive: 0x30363a });
  const cv = document.createElement('canvas'); cv.width = 128; cv.height = 128; const x = cv.getContext('2d')!;
  x.fillStyle = '#e8641c'; x.fillRect(0, 0, 128, 128); x.fillStyle = '#fff'; x.font = 'bold 30px sans-serif'; x.textAlign = 'center'; x.fillText('BROOK', 64, 56); x.fillText('EATS', 64, 92);
  const logo = new THREE.MeshStandardMaterial({ map: new THREE.CanvasTexture(cv), roughness: 0.5 }); (logo.map as THREE.Texture).colorSpace = THREE.SRGBColorSpace;
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.42, 0.44), shell); g.add(body);
  const lid = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.03, 0.46), dark); lid.position.y = 0.2; g.add(lid);
  const strip = new THREE.Mesh(new THREE.BoxGeometry(0.43, 0.03, 0.45), refl); strip.position.y = -0.08; g.add(strip);
  for (const s of [-1, 1]) { const p = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.3), logo); p.position.set(0, 0.04, s * 0.221); if (s < 0) p.rotation.y = Math.PI; g.add(p); }
  const rack = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.025, 0.36), dark); rack.position.y = -0.225; g.add(rack);
  g.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
  return g;
}
