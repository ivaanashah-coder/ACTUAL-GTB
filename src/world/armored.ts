// Cash trucks. Every few minutes a Beacon Vault & Trust armored truck (a made-up company) does its
// rounds somewhere near you and shows on the map. Shoot it, ram it or blow it up until the back doors
// give: the guards bail out, the cash bags spill on the road, and the alarm brings two stars at once.
import * as THREE from 'three';
import type { Vehicle } from '../vehicles/vehicle';
import type { Traffic } from '../npc/traffic';

export interface ArmoredHost {
  traffic: Traffic;
  player(): { pos: THREE.Vector3; dead: boolean; busy: boolean };
  exists(v: Vehicle): boolean;
  wanted(): number;
  drop(x: number, y: number, z: number, amount: number): void;
  alarm(at: THREE.Vector3): void;
  toast(t: string, kind?: string): void;
  groundY(x: number, z: number): number;
}

const CRACK = 58; // the doors give once the truck is down to this much health
const doorMat = new THREE.MeshStandardMaterial({ color: 0xc9cccf, roughness: 0.45, metalness: 0.55 });
const darkMat = new THREE.MeshStandardMaterial({ color: 0x0b0b0c, roughness: 0.9 });
const sackMat = new THREE.MeshStandardMaterial({ color: 0x8c7a55, roughness: 0.95 });

export class Armored {
  truck: Vehicle | null = null; private cracked = false; private nextT = 45; private age = 0;
  private doors: THREE.Object3D[] = []; private openT = 0; private told = false;
  constructor(private H: ArmoredHost) {}

  update(dt: number) {
    const P = this.H.player(); const v = this.truck;
    if (!v) {
      this.nextT -= dt;
      if (this.nextT <= 0 && !P.dead && !P.busy && this.H.wanted() === 0) {
        const d = this.H.traffic.spawnType('armored', P.pos);
        if (!d) { this.nextT = 8; return; }
        this.truck = d.v; this.cracked = false; this.age = 0; this.doors = []; this.openT = 0; this.told = false;
        d.v.mods.armor = true;
      }
      return;
    }
    this.age += dt;
    if (!this.H.exists(v)) { this.truck = null; this.nextT = this.cracked ? 240 : 150; return; }
    const dist = v.pos().distanceTo(P.pos);
    if (!this.told && dist < 320) { this.told = true; this.H.toast('A Beacon Vault & Trust cash truck is doing its rounds nearby (gold on the map). Shoot it or ram it until the back doors give.'); }
    if (!this.cracked && (v.health <= CRACK || v.dead)) this.crack(v);
    if (this.cracked) {
      if (this.openT < 1) { this.openT = Math.min(1, this.openT + dt * 1.4); const e = 1 - (1 - this.openT) ** 3; this.doors.forEach((g, i) => (g.rotation.y = (i ? -1 : 1) * 1.95 * e)); }
      if (this.age > 120 || dist > 450) { this.truck = null; this.nextT = 240; }
    } else if (dist > 600 && this.age > 20) { this.truck = null; this.nextT = 90; }
  }

  private crack(v: Vehicle) {
    this.cracked = true; this.age = 0;
    const T = this.H.traffic; if (T.driverOf(v)) T.release(v);
    // the back doors swing open on their hinges and show the dark vault inside
    const hl = v.T.L / 2, W = v.T.W, H = v.T.H, h = H - 0.8;
    const hole = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.2, h - 0.05).rotateY(-Math.PI / 2), darkMat); hole.position.set(-hl - 0.07, 0.8 + h / 2, 0); v.chassis.add(hole);
    for (const s of [1, -1]) {
      const g = new THREE.Group(); g.position.set(-hl - 0.08, 0.8 + h / 2, s * (W / 2 - 0.03));
      const leaf = new THREE.Mesh(new THREE.BoxGeometry(0.07, h, W / 2 - 0.05).translate(-0.035, 0, -s * (W / 4 - 0.02)), doorMat); leaf.castShadow = true; g.add(leaf);
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, W / 2 - 0.2).translate(-0.08, 0.1, -s * (W / 4)), darkMat); g.add(bar);
      v.chassis.add(g); this.doors.push(g);
    }
    for (let i = 0; i < 3; i++) { const sk = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8).scale(1, 0.8, 1), sackMat); sk.position.set(-hl + 0.35 + i * 0.1, 0.98, (i - 1) * 0.5); v.chassis.add(sk); }
    // bags of cash spill out behind it
    const q = v.group.quaternion; const back = new THREE.Vector3(-1, 0, 0).applyQuaternion(q).setY(0).normalize(); const side = new THREE.Vector3(-back.z, 0, back.x);
    const p = v.pos(); const n = 6 + Math.floor(Math.random() * 3); let total = 0;
    for (let i = 0; i < n; i++) {
      const r = hl + 1.2 + Math.random() * 3.5, s = (Math.random() - 0.5) * 4; const x = p.x + back.x * r + side.x * s, z = p.z + back.z * r + side.z * s;
      const amt = 200 + Math.floor(Math.random() * 11) * 25; total += amt; this.H.drop(x, this.H.groundY(x, z), z, amt);
    }
    this.H.alarm(p.clone());
    this.H.toast(`The back doors gave way: about $${Math.round(total / 50) * 50} in cash bags on the road. The truck's alarm went straight to the police.`, 'good');
  }

  blip() { const v = this.truck; return v && !this.cracked && this.told ? v.pos() : null; }
}
