// Things to do at the shops: walk in (E at a lit doorway), point a gun at the clerk to empty the
// register, and break open the cash machines outside the banks with bullets, a bat or a blast. The
// clerk hits the silent alarm, and people who see an ATM go are quick to call the police.
import * as THREE from 'three';
import { Physics, G, groups, RAPIER, quatY } from '../physics/physics';
import { Interiors, StoreFront } from './interior';
import { BUY, ShopType } from './shopTypes';

export interface RobberyHost {
  phys: Physics; scene: THREE.Scene;
  fronts(): StoreFront[];
  player(): { pos: THREE.Vector3; inCar: boolean; dead: boolean; aiming: boolean; armed: boolean; aimDir: THREE.Vector3 };
  teleport(p: THREE.Vector3, yaw: number): void;
  pay(amount: number, why: string): void;
  drop(x: number, y: number, z: number, amount: number): void;
  help(t: string): void;
  toast(t: string, kind?: string): void;
  crime(kind: 'rob' | 'robSeen', at: THREE.Vector3): void;
  sparks(at: THREE.Vector3): void;
  pressed(code: string): boolean;
  buy(cost: number, heal: number): 'ok' | 'money' | 'full';
  /** the barber: next haircut, next colour, or beard on/off. Returns what happened for a toast. */
  barber(what: 'style' | 'color' | 'beard'): { ok: boolean; text: string };
  /** one dumbbell rep at the gym */
  lift(): { reps: number; set: number; fit: number; done: boolean };
  fitness(): number;
  /** take money for something that isn't food; false if there isn't enough */
  charge(cost: number): boolean;
  /** sit the player down at p facing yaw, and whether they are still sitting */
  sit(p: THREE.Vector3, yaw: number): void;
  seated(): boolean;
  heal(n: number): void;
}

interface Atm { front: StoreFront; mesh: THREE.Group; screen: THREE.MeshStandardMaterial; col: RAPIER.Collider; at: THREE.Vector3; hp: number; brokeAt: number }

const LOOT: Record<string, [number, number]> = { market: [350, 700], pharmacy: [400, 900], shop: [300, 800], food: [150, 450], cafe: [120, 380], bar: [250, 650], salon: [180, 420], fitness: [150, 380] };
// what each kind of shop sells over the counter, and how much health it gives back
const MENU: Record<string, [string, number, number]> = {
  food: ['a meal', 12, 50], cafe: ['a coffee and a muffin', 7, 30], bar: ['a burger and a soda', 15, 50],
  market: ['a sandwich and a drink', 9, 35], theatre: ['popcorn and a soda', 8, 30], fitness: ['a protein shake', 6, 25], pharmacy: ['a first aid kit', 40, 100], shop: ['a snack', 3, 12],
};
const WORKOUT: Record<string, string> = { gym: 'Dumbbells', pilates: 'Reformer', barre: 'Barre', yoga: 'Yoga flow' };
const REFILL = 300; // seconds before a robbed register or broken ATM has cash again

export class Robbery {
  rooms: Interiors; private marks = new Map<number, THREE.Group>(); private atms: Atm[] = [];
  private markMat: THREE.MeshBasicMaterial; private iconMat: THREE.SpriteMaterial; private t = 0;
  private outside: { p: THREE.Vector3; yaw: number } | null = null; private bagT = 0;
  constructor(private H: RobberyHost) {
    this.rooms = new Interiors(H.phys); H.scene.add(this.rooms.group);
    this.markMat = new THREE.MeshBasicMaterial({ color: 0xffc04a, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false });
    const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d')!;
    x.fillStyle = '#ffc04a'; x.beginPath(); x.arc(64, 64, 56, 0, Math.PI * 2); x.fill(); x.fillStyle = '#2a1a00'; x.fillRect(46, 34, 36, 60); x.fillStyle = '#ffc04a'; x.fillRect(70, 62, 6, 6);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; this.iconMat = new THREE.SpriteMaterial({ map: t, toneMapped: false, depthWrite: false, transparent: true });
  }
  get inside() { return !!this.rooms.active; }

  update(dt: number, now: number) {
    this.t += dt; const P = this.H.player();
    // door markers and ATMs for storefronts that have appeared
    for (const f of this.H.fronts()) {
      if (f.kind === 'bank') { if (!this.atms.some((a) => a.front === f)) this.makeAtm(f); continue; }
      if (this.marks.has(f.id)) continue;
      const g = new THREE.Group(); g.position.set(f.x, f.y + 0.05, f.z);
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.68, 40).rotateX(-Math.PI / 2), this.markMat); g.add(ring);
      const icon = new THREE.Sprite(this.iconMat); icon.scale.set(0.45, 0.45, 1); icon.position.y = 2.2; g.add(icon);
      g.visible = false; this.H.scene.add(g); this.marks.set(f.id, g);
    }
    for (const [id, g] of this.marks) { const d = Math.hypot(g.position.x - P.pos.x, g.position.z - P.pos.z); g.visible = !this.inside && d < 35 && d > 3.5; if (g.visible) (g.children[1] as THREE.Sprite).position.y = 2.2 + Math.sin(this.t * 2 + id) * 0.08; }
    for (const a of this.atms) { const broken = a.hp <= 0; if (broken && now - a.brokeAt > REFILL) { a.hp = 60; a.screen.emissiveIntensity = 0.8; a.mesh.children[2]!.rotation.y = 0; } }
    if (P.dead) { if (this.inside) this.exit(); return; }

    if (this.inside) { this.insideTick(dt, now); return; }
    if (P.inCar) { if (this.said) { this.said = false; this.H.help(''); } return; }
    // near a door: offer to go in
    let near: StoreFront | null = null, bd = 1.6;
    for (const f of this.H.fronts()) { if (f.kind === 'bank') continue; const d = Math.hypot(f.x - P.pos.x, f.z - P.pos.z); if (d < bd && Math.abs(f.y - (P.pos.y - 1)) < 3) { bd = d; near = f; } }
    if (near) {
      this.H.help(`E: go into ${near.name}`);
      if (this.H.pressed('KeyE')) this.enter(near);
    }
    const atm = this.atms.find((a) => a.hp > 0 && a.at.distanceTo(P.pos) < 2.2);
    if (atm && !near) this.H.help('Cash machine: shoot it or hit it with a bat to break it open');
    if (near || atm) this.said = true; else if (this.said) { this.said = false; this.H.help(''); }
  }

  private enter(f: StoreFront) {
    const P = this.H.player(); this.outside = { p: P.pos.clone(), yaw: 0 };
    const spot = this.rooms.enter(f); this.H.teleport(spot.p, spot.yaw); this.bagT = 0; this.ticket = false;
    const open = (performance.now() / 1000) - f.robbedAt > REFILL;
    if (f.kind === 'theatre') { this.H.toast('Coolidge Corner Theatre. Buy popcorn at the counter, take a seat for the film, or walk back to the door and press E to leave.'); return; }
    this.H.toast(open ? `${f.name}. Walk back to the door and press E to leave.` : `${f.name}. The register was emptied not long ago.`);
  }
  private said = false; private gymHelp = ''; private ticket = false;
  exit() {
    const f = this.rooms.active; const r = this.rooms.leave(); if (!r) return;
    this.H.teleport(r.p, r.yaw); this.H.help('');
    if (f && this.rooms.alarmed) this.H.crime('rob', r.p);
  }

  private insideTick(dt: number, now: number) {
    const P = this.H.player(); const f = this.rooms.active!; const clerk = this.rooms.clerkPos();
    if (this.rooms.chairNear(P.pos) < 0) this.gymHelp = '';
    const to = clerk.clone().setY(clerk.y + 1.2).sub(P.pos); const d = to.length(); to.divideScalar(d || 1);
    const pointing = P.armed && P.aiming && d < 10 && to.dot(P.aimDir) > 0.93;
    this.rooms.update(dt, pointing || this.bagT > 0);
    const open = now - f.robbedAt > REFILL && f.kind !== 'theatre';
    if (f.kind === 'theatre' && this.H.seated()) {
      this.H.heal(dt * 4);
      this.H.help('Watching the film. Your health comes back while you sit. Walk to stand up.');
    }
    else if (pointing && open) {
      if (!this.rooms.alarmed) { this.rooms.alarmed = true; this.H.toast(`Clerk: "Okay, okay! Don't shoot! Take it!"`, 'bad'); }
      this.rooms.progress = Math.min(1, this.rooms.progress + dt / 4);
      this.H.help(`Keep your gun on the clerk: emptying the register ${Math.round(this.rooms.progress * 100)}%`);
      if (this.rooms.progress >= 1) {
        const [lo, hi] = LOOT[f.kind] ?? [200, 500]; const amt = Math.round((lo + Math.random() * (hi - lo)) / 5) * 5;
        f.robbedAt = now; this.bagT = 3; this.H.pay(amt, 'robbery');
        this.H.toast(`You took $${amt} from the register. The clerk hit the silent alarm, so the police are on the way.`, 'good');
      }
    } else if (this.rooms.atDoor(P.pos)) this.H.help('E: leave');
    else if (f.kind === 'theatre' && this.rooms.seatNear(P.pos) >= 0) {
      this.H.help(this.ticket ? 'E: sit down and watch the film' : 'E: buy a ticket for $12 and sit down to watch the film');
      if (this.H.pressed('KeyE')) {
        if (!this.ticket && !this.H.charge(12)) this.H.toast('A ticket is $12.');
        else { if (!this.ticket) this.H.toast('Ticket bought. Enjoy the film.', 'good'); this.ticket = true; const s = this.rooms.seatAt(this.rooms.seatNear(P.pos)); this.H.sit(s.p, s.yaw); }
      }
    }
    else if (f.kind === 'fitness' && !this.rooms.alarmed && this.rooms.chairNear(P.pos) >= 0) {
      const how = WORKOUT[this.rooms.type] ?? 'Dumbbells';
      if (this.H.pressed('KeyE')) {
        const r = this.H.lift();
        if (r.done) this.H.toast('Set done. Fitness ' + r.fit.toFixed(1) + '/10: you sprint faster and hit harder, and you are back to full health.', 'good');
        this.gymHelp = how + ' · keep tapping E: rep ' + r.reps + '/' + r.set;
      } else if (!this.gymHelp) this.gymHelp = how + ' · tap E to do reps · fitness ' + this.H.fitness().toFixed(1) + '/10';
      this.H.help(this.gymHelp);
    }
    else if (f.kind === 'salon' && this.rooms.type !== 'hair' && !this.rooms.alarmed && this.rooms.chairNear(P.pos) >= 0) {
      const [what, cost] = this.rooms.type === 'nails' ? ['a manicure', 25] as const : ['a treatment', 40] as const;
      this.H.help(`E: get ${what} for $${cost}`);
      if (this.H.pressed('KeyE')) { const r = this.H.buy(cost, 0); this.H.toast(r === 'ok' ? `You got ${what}. Looking good.` : `You need $${cost}.`, r === 'ok' ? 'good' : ''); }
    }
    else if (f.kind === 'salon' && !this.rooms.alarmed && this.rooms.chairNear(P.pos) >= 0) {
      this.H.help('Barber chair · E: new haircut $25 · G: hair colour $15 · B: beard on/off $10');
      const what = this.H.pressed('KeyE') ? 'style' : this.H.pressed('KeyG') ? 'color' : this.H.pressed('KeyB') ? 'beard' : null;
      if (what) { const r = this.H.barber(what); this.H.toast(r.text, r.ok ? 'good' : ''); }
    }
    else if (!this.rooms.alarmed && (BUY[this.rooms.type as ShopType] ?? MENU[f.kind]) && clerk.distanceTo(P.pos) < 3.4) {
      const [what, cost, heal] = BUY[this.rooms.type as ShopType] ?? MENU[f.kind];
      this.H.help(`E: buy ${what} for $${cost}${heal ? ` (+${heal} health)` : ''}${open ? ' · or aim a gun at the clerk to rob the register' : ''}`);
      if (this.H.pressed('KeyE')) {
        const r = this.H.buy(cost, heal);
        this.H.toast(r === 'ok' ? `You bought ${what}.` : r === 'money' ? `You need $${cost}.` : 'You are already at full health.', r === 'ok' ? 'good' : '');
      }
    }
    else if (this.rooms.progress > 0 && this.rooms.progress < 1 && open) this.H.help('Aim at the clerk again to finish the robbery');
    else this.H.help(open ? 'Aim a gun at the clerk to rob the register' : f.kind === 'theatre' ? 'Pick a seat to watch the film, or get popcorn at the counter' : '');
    this.bagT = Math.max(0, this.bagT - dt);
    if (this.rooms.atDoor(P.pos) && this.H.pressed('KeyE')) this.exit();
  }

  // ------------------------------------------------------------------ cash machines
  private makeAtm(f: StoreFront) {
    // set into the bank's facade beside the door, at waist height
    const tx = -f.fz, tz = f.fx; const x = f.x - f.fx * 1.15 + tx * 1.6, z = f.z - f.fz * 1.15 + tz * 1.6; const y = f.y;
    const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = Math.atan2(f.fx, f.fz);
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.85, 1.75, 0.5), new THREE.MeshStandardMaterial({ color: 0x5a6068, roughness: 0.35, metalness: 0.7 })); body.position.y = 0.875; body.castShadow = true; g.add(body);
    const screen = new THREE.MeshStandardMaterial({ color: 0x0d2a4a, emissive: 0x3a8ae0, emissiveIntensity: 0.8, roughness: 0.2 });
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.3), screen); scr.position.set(0, 1.35, 0.255); g.add(scr);
    const door = new THREE.Group(); door.position.set(-0.3, 0.9, 0.26); const plate = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.3, 0.03), new THREE.MeshStandardMaterial({ color: 0x30343a, roughness: 0.4, metalness: 0.8 })); plate.position.x = 0.3; door.add(plate); g.add(door);
    const keys = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.16, 0.06), new THREE.MeshStandardMaterial({ color: 0x1c1c1c, roughness: 0.5 })); keys.position.set(0, 1.08, 0.27); keys.rotation.x = -0.5; g.add(keys);
    const lit = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.14), new THREE.MeshStandardMaterial({ color: 0x0b3d91, emissive: 0x1f6fff, emissiveIntensity: 0.6 })); lit.position.set(0, 1.64, 0.255); g.add(lit);
    this.H.scene.add(g);
    const col = this.H.phys.world.createCollider(RAPIER.ColliderDesc.cuboid(0.42, 0.87, 0.25).setTranslation(x, y + 0.875, z).setRotation(quatY(Math.atan2(f.fx, f.fz))).setCollisionGroups(groups(G.PROP, 0xffff)));
    this.atms.push({ front: f, mesh: g, screen, col, at: new THREE.Vector3(x + f.fx * 0.3, y + 1, z + f.fz * 0.3), hp: 60, brokeAt: 0 });
  }
  /** a bullet, a swing or a blast at `p` doing `dmg`: break any cash machine it lands on */
  hit(p: THREE.Vector3, dmg: number, radius = 0.9) {
    for (const a of this.atms) {
      if (a.hp <= 0 || a.at.distanceTo(p) > radius) continue;
      a.hp -= dmg; this.H.sparks(p);
      if (a.hp <= 0) {
        a.brokeAt = performance.now() / 1000; a.screen.emissiveIntensity = 0; (a.mesh.children[2] as THREE.Group).rotation.y = -1.3;
        const n = 3 + Math.floor(Math.random() * 3); const f = a.front;
        for (let i = 0; i < n; i++) { const s = (Math.random() - 0.5) * 2; this.H.drop(a.at.x + f.fx * (0.8 + Math.random()) - f.fz * s, a.at.y - 0.4, a.at.z + f.fz * (0.8 + Math.random()) + f.fx * s, 50 + Math.floor(Math.random() * 4) * 25); }
        this.H.toast('The cash machine burst open. Grab the money before the police get here.', 'good');
        this.H.crime('robSeen', a.at);
      }
    }
  }
  /** cash machines and store doors for the map */
  blips() { return { doors: [...this.marks.values()].filter((g) => g.visible).map((g) => g.position), atms: this.atms.filter((a) => a.hp > 0).map((a) => a.at) }; }
}
