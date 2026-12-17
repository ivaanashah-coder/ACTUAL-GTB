// Sudsy's Car Wash on Tappan Street, the respray from Ivaan's version: drive in while wanted and the
// car comes out a new colour, repaired, and the police lose your description. $250.
import * as THREE from 'three';
import { Physics, G, groups, RAPIER, quatY } from '../physics/physics';

export interface ResprayHost {
  phys: Physics; scene: THREE.Scene;
  height(x: number, z: number): number;
  car(): { pos: THREE.Vector3; speed: number; health: number; setColor(c: string): void; repair(): void } | null;
  wanted(): number; copsNear(p: THREE.Vector3, r: number): boolean;
  money(): number; pay(n: number): void; clearWanted(): void;
  toast(t: string, kind?: string): void; big(title: string, sub: string): void; help(t: string): void; sound(): void;
}

const W = 6.4, L = 11, HT = 4.6, COST = 250;
const COLOURS = ['#e8e8e8', '#222222', '#7a1f24', '#3f7fbf', '#2f5d3a', '#c9b48a', '#5a5f66', '#d4a017'];

export class Respray {
  at: THREE.Vector3; private yaw: number; private g = new THREE.Group(); private brushes: THREE.Mesh[] = []; private mist: THREE.Points;
  private busy = 0; private lock = false; private said = false; private spin = 0;

  constructor(private H: ResprayHost, pad: { x: number; z: number; front: [number, number] }) {
    // the bay opens towards the street: from the pad centre to its front point
    const fx = pad.front[0] - pad.x, fz = pad.front[1] - pad.z; this.yaw = Math.atan2(fx, fz);
    const y = Math.min(H.height(pad.x, pad.z), H.height(pad.front[0], pad.front[1]));
    this.at = new THREE.Vector3(pad.x, y, pad.z);
    const g = this.g; g.position.copy(this.at); g.rotation.y = this.yaw; H.scene.add(g);
    const wall = new THREE.MeshStandardMaterial({ color: 0xe7e2d6, roughness: 0.8 });
    const blue = new THREE.MeshStandardMaterial({ color: 0x1f6fc2, roughness: 0.5, metalness: 0.2 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x2a2d31, roughness: 0.7 });
    const floor = new THREE.MeshStandardMaterial({ color: 0x5d6266, roughness: 0.4, metalness: 0.1 });
    // local frame: +z is the open front (towards the street), the bay runs along z
    const box = (w: number, h: number, d: number, x: number, yy: number, z: number, m: THREE.Material, solid = true) => {
      const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, yy + h / 2, z); o.castShadow = true; o.receiveShadow = true; g.add(o);
      if (solid) {
        const p = new THREE.Vector3(x, yy + h / 2, z).applyAxisAngle(new THREE.Vector3(0, 1, 0), this.yaw).add(this.at);
        H.phys.world.createCollider(RAPIER.ColliderDesc.cuboid(w / 2, h / 2, d / 2).setTranslation(p.x, p.y, p.z).setRotation(quatY(this.yaw)).setCollisionGroups(groups(G.WORLD, 0xffff)));
      }
      return o;
    };
    box(0.3, HT, L, -W / 2, 0, 0, wall); box(0.3, HT, L, W / 2, 0, 0, wall);
    box(W + 0.3, 0.35, L + 0.4, 0, HT, 0, wall);
    box(W - 0.3, 0.08, L, 0, 0, 0, floor, false);
    // blue fascia over the open ends, with the sign
    for (const z of [L / 2, -L / 2]) box(W + 0.6, 1.0, 0.25, 0, HT - 0.9, z, blue, false);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.4, 0.8), new THREE.MeshBasicMaterial({ map: signTex() })); sign.position.set(0, HT - 0.4, L / 2 + 0.14); g.add(sign);
    const back = sign.clone(); back.rotation.y = Math.PI; back.position.z = -L / 2 - 0.14; g.add(back);
    // rotating wash brushes on each side and the spray arch
    const brushMat = new THREE.MeshStandardMaterial({ color: 0x2f8fe0, roughness: 0.9 });
    for (const s of [-1, 1]) for (const z of [-2, 2]) { const b = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 2.6, 16, 1, false), brushMat); b.position.set(s * (W / 2 - 0.7), 1.5, z); b.castShadow = true; g.add(b); this.brushes.push(b); }
    const arch = new THREE.Mesh(new THREE.TorusGeometry(2.9, 0.08, 6, 24, Math.PI), dark); arch.position.set(0, 0.6, 0); g.add(arch);
    // paint mist while a car is being resprayed
    const n = 400; const pos = new Float32Array(n * 3); for (let i = 0; i < n; i++) { pos[i * 3] = (Math.random() - 0.5) * (W - 1); pos[i * 3 + 1] = Math.random() * 3.2; pos[i * 3 + 2] = (Math.random() - 0.5) * (L - 2); }
    const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.mist = new THREE.Points(pg, new THREE.PointsMaterial({ color: 0xffffff, size: 0.18, transparent: true, opacity: 0.55, depthWrite: false })); this.mist.visible = false; g.add(this.mist);
  }

  /** true while the player's car sits inside the bay */
  private inside(p: THREE.Vector3) {
    const l = p.clone().sub(this.at).applyAxisAngle(new THREE.Vector3(0, 1, 0), -this.yaw);
    return Math.abs(l.x) < W / 2 - 0.5 && Math.abs(l.z) < L / 2 - 1.2 && Math.abs(l.y) < 3;
  }

  update(dt: number) {
    const H = this.H; const car = H.car();
    this.spin += dt * (this.busy > 0 ? 9 : 1.2); for (const b of this.brushes) b.rotation.y = this.spin;
    if (this.busy > 0) {
      this.busy -= dt; const m = this.mist.material as THREE.PointsMaterial; m.color.setHSL((this.spin * 0.05) % 1, 0.6, 0.7); this.mist.rotation.y += dt;
      if (this.busy <= 0) this.finish();
      return;
    }
    this.mist.visible = false;
    if (!car || !this.inside(car.pos)) { this.lock = false; if (this.said) { this.said = false; H.help(''); } return; }
    if (this.lock) return;
    if (Math.abs(car.speed) > 2) { H.help("Sudsy's Car Wash: stop inside for a respray"); this.said = true; return; }
    this.lock = true;
    if (H.wanted() === 0 && car.health >= 99) { H.toast("Sudsy's: Already spotless. A $250 respray loses the police when you're wanted.", 'radio'); return; }
    if (H.money() < COST) { H.toast("Sudsy's: A respray is $250. Come back with the cash.", 'bad'); return; }
    this.busy = 2.6; this.mist.visible = true; H.sound(); H.help('');
  }
  private finish() {
    const H = this.H; const car = H.car(); this.mist.visible = false; if (!car) return;
    H.pay(-COST); car.repair(); car.setColor(COLOURS[Math.floor(Math.random() * COLOURS.length)]);
    if (H.wanted() > 0) {
      if (H.copsNear(this.at, 30)) { H.big('RESPRAYED', '-$250 · The police watched you drive in'); return; }
      H.clearWanted(); H.big('RESPRAYED', '-$250 · The police lost your description');
    } else H.big('RESPRAYED', '-$250 · Good as new');
  }
}

function signTex() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 72; const g = c.getContext('2d')!;
  g.fillStyle = '#1f6fc2'; g.fillRect(0, 0, 512, 72);
  g.fillStyle = '#fff'; g.font = 'bold 44px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText("SUDSY'S CAR WASH", 256, 38);
  for (let i = 0; i < 12; i++) { g.beginPath(); g.arc(20 + Math.random() * 472, 8 + Math.random() * 56, 3 + Math.random() * 5, 0, Math.PI * 2); g.strokeStyle = 'rgba(255,255,255,0.5)'; g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
