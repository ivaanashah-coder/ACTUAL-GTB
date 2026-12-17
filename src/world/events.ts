// Random street events, the little things that happen around you in the big open-world games. For now: a bag
// snatcher. Every few minutes, somewhere near you, a thief grabs someone's bag and runs. Knock the thief down
// (tackle them with a car, punch or shoot them) and the bag drops. Pick it up, then either take it back to its
// owner for a reward, or keep walking and keep the cash inside.
import * as THREE from 'three';
import type { Peds, Ped } from '../npc/peds';

export interface EventHost {
  scene: THREE.Scene; peds: Peds;
  player(): { pos: THREE.Vector3; dead: boolean; inCar: boolean; speed: number };
  /** another job (taxi, paramedic, race...) is running, so don't start one */
  busy(): boolean;
  groundY(x: number, z: number): number;
  pay(n: number): void; toast(t: string, kind?: string): void; help(t: string): void; big(t: string | null, kind?: string): void; click(): void;
}

const R = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];
const THANKS = ['Thank you so much!', 'My bag! You are a hero!', 'Oh thank god!', 'Everything is still here!'];

/** a brown leather handbag with a strap */
function handbag() {
  const g = new THREE.Group();
  const leather = new THREE.MeshStandardMaterial({ color: 0x6b3a22, roughness: 0.55 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.22, 0.11), leather); body.position.y = 0.11; g.add(body);
  const flap = new THREE.Mesh(new THREE.BoxGeometry(0.305, 0.09, 0.115), new THREE.MeshStandardMaterial({ color: 0x5a2f1b, roughness: 0.5 })); flap.position.y = 0.19; g.add(flap);
  const clasp = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.025, 0.01), new THREE.MeshStandardMaterial({ color: 0xd4af37, metalness: 1, roughness: 0.3 })); clasp.position.set(0, 0.16, 0.06); g.add(clasp);
  const strap = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.01, 6, 20, Math.PI), leather); strap.position.y = 0.22; g.add(strap);
  g.traverse((o) => ((o as THREE.Mesh).castShadow = true));
  return g;
}

export class StreetEvents {
  stage: 'idle' | 'chase' | 'bag' | 'return' = 'idle';
  left = 0;
  private T = 75; private victim: Ped | null = null; private thief: Ped | null = null; private home = new THREE.Vector3();
  private bag: THREE.Group | null = null; private bagAt = new THREE.Vector3(); private steerT = 0; private cash = 0; private reward = 0;
  private beam: THREE.Mesh; private ring: THREE.Mesh;

  constructor(private H: EventHost) {
    const bm = new THREE.MeshBasicMaterial({ color: 0x3fcf6a, transparent: true, opacity: 0.25, depthWrite: false, side: THREE.FrontSide, blending: THREE.AdditiveBlending });
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 24, 24, 1, true), bm); this.beam.visible = false; H.scene.add(this.beam);
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.8, 1.05, 40), new THREE.MeshBasicMaterial({ color: 0x3fcf6a, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide }));
    this.ring.rotation.x = -Math.PI / 2; this.ring.visible = false; H.scene.add(this.ring);
  }

  get active() { return this.stage !== 'idle'; }

  /** start one right away (used by tests) */
  start() {
    const P = this.H.player(); const s = this.H.peds.snatch(P.pos); if (!s) return false;
    this.victim = s.victim; this.thief = s.thief; this.home.copy(s.victim.pos);
    this.bag = handbag(); this.bag.position.set(0.24, 0.62, 0.05); this.bag.rotation.z = 0.15; this.thief.root.add(this.bag);
    this.cash = Math.round(R(60, 220)); this.reward = Math.round(R(220, 380));
    this.stage = 'chase'; this.left = 75; this.steerT = 0;
    this.H.big('BAG SNATCHER'); setTimeout(() => this.H.big(null), 1800); this.H.help('A thief grabbed someone\'s bag. Chase them down and knock them over to get it back.'); this.H.click();
    return true;
  }

  private mark(p: THREE.Vector3 | null) {
    this.beam.visible = this.ring.visible = !!p; if (!p) return;
    this.beam.position.set(p.x, p.y + 12, p.z); this.ring.position.set(p.x, p.y + 0.08, p.z);
  }

  private end() {
    const pd = this.H.peds;
    if (this.thief && pd.alive(this.thief)) pd.release(this.thief);
    if (this.victim && pd.alive(this.victim)) pd.release(this.victim);
    if (this.bag) { this.bag.removeFromParent(); this.bag = null; }
    this.victim = this.thief = null; this.stage = 'idle'; this.T = R(150, 260); this.mark(null);
    this.H.help(''); // the chase is over, so its instructions go too
  }

  update(dt: number) {
    const H = this.H, P = H.player();
    if (this.stage === 'idle') {
      this.T -= dt;
      if (this.T <= 0) { if (P.dead || H.busy() || !this.start()) this.T = R(20, 40); }
      return;
    }
    if (P.dead) { H.toast('The thief got away', 'warn'); this.end(); return; }
    this.left -= dt;
    const pd = H.peds;
    if (this.stage === 'chase') {
      const t = this.thief!;
      if (!pd.alive(t)) { H.toast('The thief got away', 'warn'); this.end(); return; }
      if (t.state === 'down') { // the bag falls out of their hands onto the pavement
        this.bag!.removeFromParent(); this.bagAt.set(t.pos.x + 0.5, H.groundY(t.pos.x + 0.5, t.pos.z), t.pos.z);
        if (!isFinite(this.bagAt.y)) this.bagAt.y = t.pos.y;
        this.bag!.position.copy(this.bagAt); this.bag!.rotation.set(0, Math.random() * 6, Math.PI / 2); this.bag!.position.y += 0.06; H.scene.add(this.bag!);
        pd.release(t); this.thief = null; this.stage = 'bag'; this.left = 60; this.mark(this.bagAt);
        H.toast('The thief dropped the bag', 'good'); H.help('Pick up the bag.'); return;
      }
      if (Math.hypot(t.pos.x - P.pos.x, t.pos.z - P.pos.z) > 200 || this.left <= 0) { H.toast('The thief got away', 'warn'); this.end(); return; }
      // keep running away from the player, never into their arms
      this.steerT -= dt;
      if (this.steerT <= 0) { this.steerT = R(0.6, 1.2); const a = Math.atan2(t.pos.x - P.pos.x, t.pos.z - P.pos.z) + R(-0.5, 0.5); t.vel.set(Math.sin(a), 0, Math.cos(a)); t.state = 'flee'; t.fleeT = 30; }
      return;
    }
    if (this.stage === 'bag') {
      const d = Math.hypot(this.bagAt.x - P.pos.x, this.bagAt.z - P.pos.z);
      if (d < (P.inCar ? 3 : 1.7) && (!P.inCar || P.speed < 6)) {
        this.bag!.removeFromParent(); this.stage = 'return'; this.left = 90; H.click();
        H.toast(`Got the bag: $${this.cash} inside`, 'good');
        H.help(`Take the bag back to its owner for a $${this.reward} reward, or keep it and the $${this.cash} is yours.`);
        return;
      }
      if (this.left <= 0) { H.toast('Someone else picked up the bag', 'warn'); this.end(); }
      return;
    }
    // return: the owner waits where it happened
    const v = this.victim && pd.alive(this.victim) ? this.victim : null; const at = v ? v.pos : this.home;
    this.mark(at);
    if (v && this.left > 0 && Math.hypot(at.x - P.pos.x, at.z - P.pos.z) < 6) { // turn to face you as you come over
      v.yaw = Math.atan2(P.pos.x - at.x, P.pos.z - at.z);
    }
    if (Math.hypot(at.x - P.pos.x, at.z - P.pos.z) < (P.inCar ? 4 : 2.6)) {
      if (v) pd.shout(v, pick(THANKS));
      H.pay(this.reward); H.big(`BAG RETURNED  +$${this.reward}`); setTimeout(() => H.big(null), 1800); this.end(); return;
    }
    if (this.left <= 0) { H.pay(this.cash); H.toast(`You kept the bag: +$${this.cash}`, 'good'); this.end(); }
  }

  blips() {
    if (this.stage === 'chase' && this.thief) return [{ x: this.thief.pos.x, z: this.thief.pos.z, color: '#ff3b30', label: 'Bag snatcher' }];
    if (this.stage === 'bag') return [{ x: this.bagAt.x, z: this.bagAt.z, color: '#3fcf6a', label: 'Dropped bag' }];
    if (this.stage === 'return') { const at = this.victim && this.H.peds.alive(this.victim) ? this.victim.pos : this.home; return [{ x: at.x, z: at.z, color: '#ffc83a', label: 'Bag owner' }]; }
    return [];
  }
  target() { const b = this.blips()[0]; return b ? { x: b.x, z: b.z } : null; }
  status() {
    if (this.stage === 'idle') return null;
    const s = Math.max(0, Math.ceil(this.left)); const t = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    if (this.stage === 'chase') return { title: 'BAG SNATCHER', time: t, sub: 'Knock the thief down', warn: s < 15 };
    if (this.stage === 'bag') return { title: 'BAG SNATCHER', time: t, sub: 'Pick up the bag', warn: s < 15 };
    return { title: 'RETURN THE BAG', time: t, sub: `+$${this.reward} reward, or keep the $${this.cash}`, warn: s < 15 };
  }
}
