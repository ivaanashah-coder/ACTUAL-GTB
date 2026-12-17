// Vigilante missions, like the police side jobs in the big open-world games: in a police cruiser press J
// and dispatch radios in a suspect fleeing in a stolen car nearby. Catch them and either box them in
// until they stop, or ram them until the car gives up. Each arrest raises the level: faster cars,
// bigger rewards, less time.
import * as THREE from 'three';
import type { Vehicle } from '../vehicles/vehicle';
import type { Traffic, Driver } from '../npc/traffic';

export interface VigilanteHost {
  scene: THREE.Scene; traffic: Traffic;
  cruiser(): Vehicle | null;
  exists(v: Vehicle): boolean;
  placeName(x: number, z: number): string;
  pay(n: number): void; toast(t: string, kind?: string): void; big(t: string, kind?: string): void; help(t: string): void; click(): void;
}

const CARS = [['hatch', 'sedan', 'wagon'], ['sedan', 'suv', 'pickup', 'hybrid'], ['muscle', 'roadster', 'suv'], ['sports', 'muscle', 'roadster'], ['sports', 'sports', 'muscle']];
const LABEL: Record<string, string> = { hatch: 'hatchback', sedan: 'sedan', wagon: 'station wagon', suv: 'SUV', pickup: 'pickup truck', hybrid: 'hybrid', muscle: 'muscle car', roadster: 'roadster', sports: 'sports coupe' };
const WHY = ['wanted for a string of car break-ins', 'who just held up a gas station', 'wanted on an outstanding warrant', 'who drove off from a traffic stop', 'seen leaving a burglary', 'who stole the car an hour ago'];
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];

export class Vigilante {
  level = 0; suspect: Vehicle | null = null;
  private drv: Driver | null = null; private T = 0; private limit = 0; private boxT = 0; private said = ''; private hp0 = 100; private seen = false; private nextIn = 0;
  private mark: THREE.Mesh;

  constructor(private H: VigilanteHost) {
    const g = new THREE.ConeGeometry(0.75, 1.5, 4).rotateX(Math.PI); g.translate(0, 0.75, 0);
    this.mark = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0xff3b30, transparent: true, opacity: 0.85, depthWrite: false }));
    this.mark.visible = false; H.scene.add(this.mark);
  }

  get active() { return !!this.suspect || this.nextIn > 0; }
  get left() { return Math.max(0, this.limit - this.T); }

  /** J in a police cruiser: take the next call, or go off duty */
  toggle() {
    if (this.active) { if (this.suspect) this.end('You signed off. The suspect got away.', 'radio'); else this.H.toast('Off duty.', 'radio'); this.nextIn = 0; this.level = 0; return; }
    this.next();
  }

  private next() {
    const c = this.H.cruiser(); if (!c) return;
    const lv = Math.min(this.level, CARS.length - 1); const type = pick(CARS[lv]);
    const d = this.H.traffic.spawnType(type, c.pos());
    if (!d) { this.H.toast('Dispatch: quiet around here. Try a busier street.', 'bad'); return; }
    this.drv = d; this.suspect = d.v; d.cruise = 15 + lv * 2.2; d.panicT = 0;
    this.T = 0; this.boxT = 0; this.seen = false; this.hp0 = d.v.health;
    this.limit = Math.max(75, 150 - this.level * 10);
    this.mark.visible = true; this.H.click();
    const p = d.v.pos();
    this.H.toast(`Dispatch: a suspect ${pick(WHY)}, in a ${LABEL[type] ?? 'car'} on ${this.H.placeName(p.x, p.z)} (red on the map). Box them in until they stop, or ram them off the road. ${this.limit} seconds.`, 'radio');
  }

  update(dt: number) {
    const H = this.H; const c = H.cruiser();
    if (this.nextIn > 0) { this.nextIn -= dt; if (!c) { this.nextIn = 0; this.level = 0; } else if (this.nextIn <= 0) { this.nextIn = 0; this.next(); } }
    const v = this.suspect; if (!v) return;
    if (!c) { this.end('You left the cruiser. The suspect got away.', 'bad'); this.level = 0; return; }
    if (!H.exists(v)) { this.end('The suspect got away. You lost them.', 'bad'); this.level = 0; return; }
    this.T += dt;
    const p = v.pos(), q = c.pos(); const dist = Math.hypot(p.x - q.x, p.z - q.z);
    this.mark.position.set(p.x, p.y + v.T.H + 1.4 + Math.sin(this.T * 4) * 0.25, p.z); this.mark.rotation.y += dt * 2;
    // they floor it once they see you coming, or once you hit them
    const d = this.drv;
    if (d && this.H.traffic.driverOf(v) === d) {
      if (!this.seen && (dist < 70 || v.health < this.hp0 - 1)) { this.seen = true; H.toast('The suspect spotted you and is making a run for it!', 'bad'); }
      if (this.seen) d.panicT = 2;
    }
    if (this.left <= 0) { this.end('Out of time. Dispatch called off the chase.', 'bad'); this.level = 0; return; }
    if (dist > 260) { this.end('The suspect got away. You lost them.', 'bad'); this.level = 0; return; }
    // wrecked, or brought to a stop with the cruiser right on them
    if (v.dead || v.health < 22) { this.arrest(v, true); return; }
    const sp = Math.abs(v.speed());
    if (dist < 11 && sp < 2.5) { this.boxT += dt; this.help(`Keep them pinned: ${Math.max(0, 2.5 - this.boxT).toFixed(1)} s`); if (this.boxT >= 2.5) this.arrest(v, false); }
    else { this.boxT = Math.max(0, this.boxT - dt * 2); this.help(''); }
  }

  private arrest(v: Vehicle, wrecked: boolean) {
    const H = this.H; this.level++;
    const base = 120 + this.level * 80; const quick = Math.round(base * 0.5 * (this.left / this.limit)); const clean = wrecked ? 0 : 60;
    const total = base + quick + clean;
    H.pay(total);
    H.big(`Suspect ${wrecked ? 'taken down' : 'arrested'}`, 'good');
    H.toast(`+$${total} (reward $${base}, speed $${quick}${clean ? `, clean arrest $${clean}` : ''}). Vigilante level ${this.level}. Next call coming in.`, 'good');
    const T = H.traffic; if (T.driverOf(v)) T.release(v);
    this.suspect = null; this.drv = null; this.mark.visible = false; this.help('');
    this.nextIn = 4;
  }

  private end(msg: string, kind: string) {
    const v = this.suspect; if (v && this.drv && this.H.traffic.driverOf(v) === this.drv) this.drv.panicT = 0;
    this.suspect = null; this.drv = null; this.mark.visible = false; this.help('');
    this.H.toast(msg, kind);
  }
  private help(t: string) { if (t !== this.said) { this.said = t; this.H.help(t); } }
  blip() { const v = this.suspect; return v ? v.pos() : null; }
}
