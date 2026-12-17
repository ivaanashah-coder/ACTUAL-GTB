// Taxi jobs, like the side jobs in the big open-world games: in a Brookline Cab press J and a fare
// waves you down on a nearby pavement. Pull up next to them, then drive them across town before the
// meter runs out. Quick, careful driving pays best; fares chain into a streak.
import * as THREE from 'three';
import type { Roads } from '../npc/roads';

export interface JobsHost {
  scene: THREE.Scene; roads: Roads;
  groundY(x: number, z: number): number;
  taxi(): { pos: THREE.Vector3; speed: number; health: number; group: THREE.Object3D; cabin: THREE.Object3D; seat: THREE.Vector3 } | null;
  fare(): { root: THREE.Object3D; av: { animate(dt: number, speed: number, s: { grounded: boolean; aiming: boolean; pitch: number }): void }; dispose(): void };
  seated(): THREE.Object3D;
  dropOff(x: number, z: number): void;
  placeName(x: number, z: number): string;
  pay(n: number): void; toast(t: string, kind?: string): void; help(t: string): void; cash(): void; click(): void;
}

type Stage = 'off' | 'pickup' | 'ride';
type Cab = NonNullable<ReturnType<JobsHost['taxi']>>;
const R = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];
const LINES = ['Take me to {p}, and step on it.', '{p}, please. I am already late.', 'Can you get me to {p}? Thanks.', '{p}. No scenic route, okay?', 'Head for {p}. I know the meter is running.'];
const HAPPY = ['Keep the change!', 'Fastest ride I have ever had.', 'Five stars.', 'You drive like a local.'];
const SHAKEN = ['I think I left my stomach back there.', 'Never again.', 'Was all that really necessary?'];

export class Jobs {
  stage: Stage = 'off'; streak = 0; target = new THREE.Vector3();
  private T = 0; private limit = 0; private dist = 0; private hp0 = 100; private said = ''; private stillT = 0;
  private fig: ReturnType<JobsHost['fare']> | null = null; private rider: THREE.Object3D | null = null;
  private beam: THREE.Mesh; private ring: THREE.Mesh;

  constructor(private H: JobsHost) {
    const m = new THREE.MeshBasicMaterial({ color: 0xffc83a, transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.6, 26, 32, 1, true), m); this.beam.visible = false; H.scene.add(this.beam);
    this.ring = new THREE.Mesh(new THREE.RingGeometry(2.3, 2.9, 40), new THREE.MeshBasicMaterial({ color: 0xffc83a, transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide }));
    this.ring.rotation.x = -Math.PI / 2; this.ring.visible = false; H.scene.add(this.ring);
  }

  get active() { return this.stage !== 'off'; }
  /** seconds left on the meter while driving a fare */
  get left() { return this.stage === 'ride' ? Math.max(0, this.limit - this.T) : 0; }

  /** J in a cab: start looking for a fare, or go off duty */
  toggle() {
    if (this.active) { this.end('Off duty.'); return; }
    const c = this.H.taxi(); if (!c) return;
    if (!this.spot(c.pos, 120, 380, this.target)) { this.H.toast('No fares around here. Try a busier street.', 'bad'); return; }
    this.stage = 'pickup'; this.T = 0; this.stillT = 0;
    const g = this.H.fare(); this.fig = g; g.root.position.copy(this.target); g.root.rotation.y = Math.random() * 6.28; this.H.scene.add(g.root);
    this.mark(this.target); this.H.click();
    this.H.toast(`On duty. A fare is waiting on ${this.H.placeName(this.target.x, this.target.z)}, shown in yellow on the map.`, 'radio');
  }

  /** a point on the pavement of a real street, `lo` to `hi` metres from p */
  private spot(p: THREE.Vector3, lo: number, hi: number, out: THREE.Vector3) {
    const E = this.H.roads.edges; if (!E.length) return false;
    for (let i = 0; i < 600; i++) {
      const ei = Math.floor(Math.random() * E.length); const e = E[ei]; if (e.cls < 1 || e.hw < 2.2 || e.len < 20) continue;
      const u = R(5, e.len - 5); const side = Math.random() < 0.5 ? 1 : -1;
      this.H.roads.at(ei, u, 1, (e.hw + 1.4) * side, out);
      const d = Math.hypot(out.x - p.x, out.z - p.z); if (d < lo || d > hi) continue;
      const y = this.H.groundY(out.x, out.z); if (!isFinite(y)) continue; out.y = y; return true;
    }
    return false;
  }
  private mark(p: THREE.Vector3) { this.beam.position.set(p.x, p.y + 13, p.z); this.ring.position.set(p.x, p.y + 0.12, p.z); this.beam.visible = this.ring.visible = true; }

  update(dt: number) {
    if (!this.active) return;
    const H = this.H; const c = H.taxi();
    if (!c) { this.end(this.stage === 'ride' ? 'Your fare got out and walked. No pay.' : 'Off duty.'); return; }
    this.T += dt; (this.beam.material as THREE.MeshBasicMaterial).opacity = 0.2 + 0.1 * Math.sin(this.T * 4);
    const d = Math.hypot(c.pos.x - this.target.x, c.pos.z - this.target.z);
    if (this.stage === 'pickup') {
      const f = this.fig!; f.av.animate(dt, 0, { grounded: true, aiming: false, pitch: 0 });
      // the fare turns to watch the cab come
      if (d < 60) f.root.rotation.y = Math.atan2(c.pos.x - f.root.position.x, c.pos.z - f.root.position.z);
      if (d >= 9) { this.helpOnce(''); return; }
      if (Math.abs(c.speed) > 2) { this.helpOnce('Stop next to the fare to let them in'); this.stillT = 0; return; }
      this.stillT += dt; if (this.stillT >= 0.6) this.pickUp(c);
      return;
    }
    // riding: the meter is ticking
    if (this.left <= 0) { this.end('Out of time. Your fare got out and walked. No pay.'); return; }
    if (d >= 9) { this.helpOnce(''); return; }
    if (Math.abs(c.speed) > 2) { this.helpOnce('Stop here to drop off your fare'); this.stillT = 0; return; }
    this.stillT += dt; if (this.stillT >= 0.5) this.arrive(c);
  }

  private helpOnce(t: string) { if (t !== this.said) { this.said = t; this.H.help(t); } }

  private pickUp(c: Cab) {
    const H = this.H; this.fig?.dispose(); this.fig = null; this.stillT = 0;
    // a passenger in the back seat, behind the empty front passenger seat
    const r = H.seated(); r.position.set(c.seat.x - 0.95, c.seat.y - 0.75, -c.seat.z); r.rotation.set(0, Math.PI / 2, 0); c.cabin.add(r); this.rider = r;
    const from = c.pos.clone();
    if (!this.spot(from, 320, 1100, this.target)) { this.end('Your fare changed their mind.'); return; }
    this.dist = Math.hypot(this.target.x - from.x, this.target.z - from.z); this.limit = Math.round(this.dist * 1.25 / 11 + 25); this.T = 0; this.hp0 = c.health;
    this.stage = 'ride'; this.mark(this.target); H.click();
    const place = H.placeName(this.target.x, this.target.z);
    H.toast(`"${pick(LINES).replace('{p}', place)}"  ${this.limit} seconds on the meter.`, 'radio');
  }

  private arrive(c: Cab) {
    const H = this.H; this.streak++;
    const base = Math.round(20 + this.dist * 0.07); const quick = Math.round(base * 0.6 * (this.left / this.limit));
    const dmg = Math.max(0, this.hp0 - c.health); const cut = Math.round(Math.min(0.6, dmg / 60) * base);
    const bonus = this.streak > 1 ? Math.min(5, this.streak - 1) * 15 : 0;
    const total = Math.max(5, base + quick + bonus - cut);
    H.pay(total); H.cash();
    const line = dmg > 8 ? pick(SHAKEN) : pick(HAPPY);
    H.toast(`Fare paid: +$${total} (fare $${base}, speed $${quick}${bonus ? `, streak x${this.streak} $${bonus}` : ''}${cut ? `, damage -$${cut}` : ''}). "${line}"`, 'good');
    this.rider?.removeFromParent(); this.rider = null;
    // they step out onto the pavement and walk off, and the next fare is already waving
    const side = new THREE.Vector3(0, 0, -2.2).applyQuaternion(c.group.quaternion);
    H.dropOff(c.pos.x + side.x, c.pos.z + side.z);
    this.stage = 'off'; this.hide(); this.said = ''; H.help('');
    const s = this.streak; this.toggle(); this.streak = s;
  }

  private end(msg: string) {
    this.fig?.dispose(); this.fig = null; this.rider?.removeFromParent(); this.rider = null;
    if (this.stage !== 'off') this.H.toast(msg, msg.startsWith('Off') ? 'radio' : 'bad');
    this.stage = 'off'; this.hide(); this.streak = 0; this.said = ''; this.H.help('');
  }
  private hide() { this.beam.visible = this.ring.visible = false; }
  blip() { return this.active ? { x: this.target.x, z: this.target.z } : null; }
}
