// The wanted level. Crimes that police see (or that someone reports) give stars; cruisers come with
// sirens, follow the street graph to where you were last seen, ram your car, and at two stars or more
// the officers get out and shoot. Stay out of sight long enough and they give up. One star on foot
// with an officer beside you and you are busted: a fine, and you start again.
import * as THREE from 'three';
import { Physics, G, groups } from '../physics/physics';
import type { Traffic } from './traffic';
import type { Peds } from './peds';
import type { Roads } from './roads';
import type { Vehicle } from '../vehicles/vehicle';

export type Crime = 'hurt' | 'kill' | 'hurtCop' | 'killCop' | 'gunfire' | 'jack' | 'shootCop' | 'ramCop' | 'rob' | 'robSeen' | 'heist' | 'steal';

export interface PoliceHost {
  phys: Physics; traffic: Traffic; peds: Peds; roads: Roads;
  player(): { pos: THREE.Vector3; vel: THREE.Vector3; car: Vehicle | null; dead: boolean };
  toast(t: string, kind?: string): void;
  stars(level: number, flash: boolean): void;
  carName(v: Vehicle): string;
  busted(fine: number): void;
}

const HEAT: Record<Crime, [number, number]> = {
  // [added heat, at least this many stars]
  hurt: [0.6, 1], kill: [1, 1], gunfire: [0.5, 1], jack: [0.8, 1],
  hurtCop: [1.4, 2], shootCop: [1.2, 2], ramCop: [0.9, 1], killCop: [2, 3], rob: [1.5, 1], robSeen: [1, 1], heist: [2.4, 2], steal: [1, 1],
};
const CRUISERS = [0, 1, 2, 3, 4, 6];
const _a = new THREE.Vector3(), _b = new THREE.Vector3();
const COMPASS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];

export class Police {
  heat = 0; level = 0; seen = false;
  lastSeen = new THREE.Vector3(); private unseenT = 0; private losT = 0; private spawnT = 0; private dispatchT = 0;
  private reports: { t: number; crime: Crime }[] = []; private bustT = 0; private ramT = 0;
  /** the car the police last saw you in, and the centre of the area they search once they lose sight of you */
  private knownCar: string | null = null; private zone = new THREE.Vector3(); private zoneSet = false; private lookT = 0; private hinted = false;
  constructor(private H: PoliceHost) {}

  /** a crime at `at`: police nearby see it at once, otherwise a passer-by calls it in */
  crime(c: Crime, at: THREE.Vector3) {
    if (this.H.player().dead) return;
    if (c === 'gunfire' && this.level > 0) return; // already wanted: gunfire alone adds nothing
    if (this.copSees(at, c === 'gunfire' ? 60 : 80)) this.raise(c);
    else if (c !== 'gunfire' && this.witness(at)) this.reports.push({ t: 4 + Math.random() * 3, crime: c });
  }
  /** a crime the police know about straight away (a silent alarm) */
  report(c: Crime) { if (!this.H.player().dead) this.raise(c); }
  private raise(c: Crime) {
    const [add, min] = HEAT[c]; const was = this.level;
    this.heat = Math.min(5.99, Math.max(this.heat + add, min)); this.level = Math.min(5, Math.floor(this.heat));
    if (this.level > was) { this.dispatchT = 0; if (was === 0) this.H.peds.panic(this.H.player().pos, 30); }
    const P = this.H.player(); this.lastSeen.copy(P.car ? P.car.pos() : P.pos); this.unseenT = -14; // time for the first cruisers to arrive
  }
  private searchR() { return 70 + this.level * 30; }
  /** the area the police are combing while they cannot see you (for the map), or null */
  search() { return this.level > 0 && !this.seen && this.zoneSet ? { x: this.zone.x, z: this.zone.z, r: this.searchR() } : null; }
  /** you got into a car: if the police never saw you in it, they are looking for the wrong one */
  switched(id: string) { if (this.level > 0 && !this.seen && this.knownCar && id !== this.knownCar) this.newLook('Police are still looking for your old car.'); }
  /** new clothes while out of sight: harder to pick out of a crowd */
  dressed() { if (this.level > 0 && !this.seen) this.newLook('New clothes. The police description no longer fits you.'); }
  private newLook(msg: string) {
    if (this.lookT > 0) return; this.lookT = 25;
    this.unseenT = Math.max(this.unseenT, 0) + (10 + this.level * 4) * 0.5; this.H.toast(msg, 'good');
  }
  clear() {
    this.heat = 0; this.level = 0; this.reports.length = 0; this.bustT = 0; this.unseenT = 0; this.zoneSet = false; this.knownCar = null; this.hinted = false;
    this.H.traffic.endChase(); this.H.peds.standDown(); this.H.stars(0, false);
  }

  /** any officer or cruiser within `r` m with a clear line to `at` */
  private copSees(at: THREE.Vector3, r: number) {
    for (const d of this.H.traffic.cops()) { const p = d.v.pos(); if (p.distanceTo(at) < r && this.los(p, at, d.v)) return true; }
    for (const d of this.H.traffic.list) if (!d.cop && d.v.T.id === 'police') { const p = d.v.pos(); if (p.distanceTo(at) < r && this.los(p, at, d.v)) return true; }
    for (const c of this.H.peds.cops()) if (c.pos.distanceTo(at) < r && this.los(c.pos, at, null)) return true;
    return false;
  }
  private witness(at: THREE.Vector3) { for (const p of this.H.peds.standing()) if ((p.x - at.x) ** 2 + (p.z - at.z) ** 2 < 45 * 45) return true; return false; }
  private los(from: THREE.Vector3, to: THREE.Vector3, skip: Vehicle | null) {
    _a.set(from.x, from.y + 1.4, from.z); _b.set(to.x - from.x, to.y + 1 - (from.y + 1.4), to.z - from.z); const L = _b.length(); if (L < 1) return true; _b.divideScalar(L);
    return !this.H.phys.ray(_a, _b, L - 1, groups(G.PED, G.WORLD), skip?.body ?? null);
  }

  update(dt: number) {
    const P = this.H.player(); const T = this.H.traffic;
    for (let i = this.reports.length - 1; i >= 0; i--) { const r = this.reports[i]; r.t -= dt; if (r.t <= 0) { this.reports.splice(i, 1); this.raise(r.crime); this.H.toast('Someone called the police on you.', 'bad'); } }
    // ramming a police car while not yet wanted: a cruiser that loses health with your car right beside it
    this.ramT -= dt;
    if (P.car) for (const d of T.list) if (d.v.T.id === 'police' && d.hpSeen !== undefined) {
      if (d.v.health < d.hpSeen - 2 && d.v.pos().distanceTo(P.car.pos()) < 7 && this.ramT <= 0) { this.ramT = 3; this.raise('ramCop'); }
      d.hpSeen = d.v.health;
    } else if (d.v.T.id === 'police') d.hpSeen = d.v.health;
    if (this.level === 0) { this.H.stars(0, false); return; }
    if (P.dead) { this.clear(); return; }
    const me = P.car ? P.car.pos() : P.pos;
    // line of sight a few times a second
    this.losT -= dt;
    if (this.losT <= 0) { this.losT = 0.3; this.seen = this.copSees(me, 90); }
    this.lookT -= dt;
    if (this.seen) { this.lastSeen.copy(me); this.unseenT = Math.min(this.unseenT, 0); this.zoneSet = false; this.knownCar = P.car ? P.car.id : null; }
    else { // hiding: the clock runs slower while officers are searching close by, faster once you are out of the search area
      if (!this.zoneSet) { const r = this.searchR() * 0.45, a = Math.random() * Math.PI * 2; this.zone.set(this.lastSeen.x + Math.cos(a) * r, 0, this.lastSeen.z + Math.sin(a) * r); this.zoneSet = true; }
      if (!this.hinted && this.unseenT > 1) { this.hinted = true; this.H.toast('Out of sight. Get out of the blue search area, switch cars or change clothes to lose them.', 'radio'); }
      let near = false; for (const c of this.H.peds.cops()) if (c.pos.distanceTo(me) < 50) { near = true; break; }
      const out = Math.hypot(me.x - this.zone.x, me.z - this.zone.z) > this.searchR();
      this.unseenT += (near ? 0.4 : 1) * (out ? 2.2 : 1) * dt;
    }
    const give = 10 + this.level * 4;
    if (this.unseenT > give) { this.clear(); this.H.toast('You lost the police.', 'good'); return; }
    this.H.stars(this.level, !this.seen);
    T.chase = { at: this.seen ? me.clone() : this.lastSeen.clone(), ram: !!P.car && this.level >= 2, foot: !P.car };
    // keep the right number of cruisers on the case
    this.spawnT -= dt;
    const cops = T.cops();
    if (this.spawnT <= 0 && cops.filter((d) => !d.out).length < CRUISERS[this.level]) { this.spawnT = 2; T.spawnCop(this.lastSeen); }
    // officers get out when a cruiser pulls up beside you on foot
    // (or beside your car once it has stopped, from two stars)
    const stopped = !P.car || (this.level >= 2 && Math.abs(P.car.speed()) < 2);
    if (stopped) for (const d of cops) if (!d.out && Math.abs(d.v.speed()) < 3 && d.v.pos().distanceTo(me) < (P.car ? 22 : 45)) {
      T.park(d); const v = d.v; const yaw = v.yaw(); const fx = Math.cos(yaw), fz = -Math.sin(yaw); const W = v.T.W / 2 + 0.7;
      const face = Math.atan2(me.x - v.pos().x, me.z - v.pos().z);
      for (let k = 0; k < (this.level >= 2 ? 2 : 1); k++) { const s = k === 0 ? 1 : -1; const lon = k === 0 ? 0.3 : -0.6; this.H.peds.spawnCop(v.pos().x + fx * lon + fz * W * s, v.pos().z + fz * lon - fx * W * s, face); }
    }
    // busted: one star, on foot, an officer right beside you and you are not getting away
    if (this.level === 1 && !P.car) {
      const near = this.H.peds.cops().some((c) => c.state === 'cop' && Math.hypot(c.pos.x - me.x, c.pos.z - me.z) < 2.2);
      const slow = Math.hypot(P.vel.x, P.vel.z) < 2.5;
      this.bustT = near && slow ? this.bustT + dt : Math.max(0, this.bustT - dt * 2);
      if (this.bustT > 1.6) { const fine = 250; this.clear(); this.H.busted(fine); return; }
    } else this.bustT = 0;
    // police radio
    this.dispatchT -= dt;
    if (this.dispatchT <= 0 && this.seen) { this.dispatchT = 14; this.H.toast('DISPATCH: ' + this.describe(P.car, me, P.car ? P.car.body.linvel() : P.vel), 'radio'); }
  }

  private describe(car: Vehicle | null, at: THREE.Vector3, v: { x: number; z: number }) {
    const n = this.H.roads.nearest(at.x, at.z); const street = n ? this.H.roads.edges[n.edge].name : '';
    const sp = Math.hypot(v.x, v.z); const where = street ? ` on ${street}` : '';
    // x is east, z is south: compass bearing from the velocity
    const dir = COMPASS[Math.round(((Math.atan2(v.x, -v.z) + Math.PI * 2) % (Math.PI * 2)) / (Math.PI / 4)) % 8];
    if (car) return sp > 3 ? `Suspect in a ${this.H.carName(car)}, heading ${dir}${where}.` : `Suspect in a ${this.H.carName(car)}${where}.`;
    return sp > 2 ? `Suspect on foot, heading ${dir}${where}.` : `Suspect on foot${where}.`;
  }
}
