// Weapons: models, hitscan and pellet fire, sniper scope, RPG rockets, explosions and effects.
import * as THREE from 'three';
import { WEAPONS, WeaponDef } from '../../shared/catalog';
import { Physics, RAPIER, G, groups } from '../physics/physics';
import { WEAPON_MODELS } from './models';
import { U } from '../render/materials';

const M = (c: number, metal = 0.6, r = 0.4) => new THREE.MeshStandardMaterial({ color: c, metalness: metal, roughness: r });

/** How each weapon is held. Points are in the gun model's own space (x left, y up, z along the barrel).
 *  grip: where the right hand closes; support: where the left hand goes; butt: the point that sits in the shoulder. */
export type HoldKind = 'fists' | 'melee' | 'pistol' | 'rifle' | 'shoulder' | 'hip';
export interface HoldDef { hold: HoldKind; grip: [number, number, number]; support?: [number, number, number]; butt?: [number, number, number]; pump?: boolean }
export const HOLDS: Record<string, HoldDef> = {
  fists: { hold: 'fists', grip: [0, 0, 0] },
  bat: { hold: 'melee', grip: [0, 0, 0.07], support: [0, 0, 0.0] },
  pistol: { hold: 'pistol', grip: [0, -0.058, -0.01] },
  deagle: { hold: 'pistol', grip: [0, -0.058, -0.02] },
  smg: { hold: 'rifle', grip: [0, -0.055, 0.004], support: [0, 0.0, 0.17], butt: [0, 0.02, -0.2] },
  shotgun: { hold: 'rifle', grip: [0, -0.04, -0.08], support: [0, 0.005, 0.25], butt: [0, -0.03, -0.41], pump: true },
  auto_shotgun: { hold: 'rifle', grip: [0, -0.058, 0.0], support: [0, 0.02, 0.27], butt: [0, -0.01, -0.35] },
  rifle: { hold: 'rifle', grip: [0, -0.058, -0.036], support: [0, 0.012, 0.27], butt: [0, -0.005, -0.34] },
  sniper: { hold: 'rifle', grip: [0, -0.066, -0.05], support: [0, 0.0, 0.2], butt: [0, -0.02, -0.47] },
  grenade_launcher: { hold: 'rifle', grip: [0, -0.058, 0.0], support: [0, -0.05, 0.27], butt: [0, 0.0, -0.3] },
  rpg: { hold: 'shoulder', grip: [0, -0.03, 0.014], support: [0, -0.03, 0.215], butt: [0, 0.03, -0.12] },
  minigun: { hold: 'hip', grip: [-0.05, -0.07, -0.08], support: [0.05, -0.07, -0.08] },
};
export function holdOf(id: string): HoldDef { return HOLDS[id] ?? HOLDS.fists; }

/** The rotation that takes the gun model's frame into the hand's frame: the barrel runs along the
 *  fingers' direction (hand -y), the top of the gun along the knuckles toward the index finger (hand +x). */
export const GRIP_FRAME = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, -1), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, -1, 0)));

/** weapon model for the right hand: its grip sits at the origin, turned into the hand's frame */
export function weaponModel(id: string): THREE.Object3D | null {
  const m = WEAPON_MODELS[id]?.(); if (!m) return null;
  const h = holdOf(id); const g = new THREE.Group(); m.position.set(-h.grip[0], -h.grip[1], -h.grip[2]); g.add(m);
  g.quaternion.copy(GRIP_FRAME); return g;
}

export interface Hit { kind: 'world' | 'vehicle' | 'player' | 'ped' | 'none'; id?: string; ped?: unknown; point: THREE.Vector3; normal: THREE.Vector3; }
export interface Targets { vehicleOf(c: RAPIER.Collider): string | null; playerOf(c: RAPIER.Collider): string | null; pedOf?(c: RAPIER.Collider): unknown }

interface Fx { obj: THREE.Object3D; t: number; life: number; update?: (k: number, dt: number) => void }
interface Rocket { mesh: THREE.Object3D; pos: THREE.Vector3; vel: THREE.Vector3; t: number; owner: string; local: boolean; w: string }

export class Weapons {
  group = new THREE.Group();
  private fx: Fx[] = []; private rockets: Rocket[] = [];
  private tracerMat = new THREE.LineBasicMaterial({ color: 0xffe2a0, transparent: true, opacity: 0.9, toneMapped: false });
  private flashMat = new THREE.SpriteMaterial({ color: 0xffc070, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  private fireMat = new THREE.MeshBasicMaterial({ color: 0xff8a2a, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  private sparkGeo = new THREE.SphereGeometry(0.04, 4, 3);
  private sparkMat = new THREE.MeshBasicMaterial({ color: 0xffd080, toneMapped: false });
  private flashLight = new THREE.PointLight(0xffb060, 0, 12, 2);
  private boomLight = new THREE.PointLight(0xff8030, 0, 60, 2);
  onExplode?: (at: THREE.Vector3, owner: string, local: boolean, w: string) => void;
  onRocketHit?: (at: THREE.Vector3) => void;

  constructor(public phys: Physics, public targets: Targets) { this.group.add(this.flashLight, this.boomLight); }

  def(id: string): WeaponDef { return WEAPONS[id] ?? WEAPONS.fists; }

  /** hitscan: returns one hit per pellet */
  fire(w: WeaponDef, origin: THREE.Vector3, dir: THREE.Vector3, exclude: RAPIER.RigidBody | null, spreadMul = 1): Hit[] {
    const hits: Hit[] = [];
    if (w.projectile === 'rocket') return hits;
    const filter = groups(G.WORLD | G.VEH | G.PLAYER | G.PED | G.PROP, 0xffff);
    for (let i = 0; i < w.pellets; i++) {
      const d = dir.clone();
      const s = w.spread * spreadMul; if (s > 0) { d.x += (Math.random() - 0.5) * 2 * s; d.y += (Math.random() - 0.5) * 2 * s; d.z += (Math.random() - 0.5) * 2 * s; d.normalize(); }
      const r = this.phys.ray(origin, d, w.range, filter, exclude);
      if (r) {
        const p = new THREE.Vector3(r.p.x, r.p.y, r.p.z), n = new THREE.Vector3(r.n.x, r.n.y, r.n.z);
        const v = this.targets.vehicleOf(r.collider), pl = this.targets.playerOf(r.collider);
        const pd = !pl && !v ? this.targets.pedOf?.(r.collider) : null;
        hits.push({ kind: pl ? 'player' : v ? 'vehicle' : pd ? 'ped' : 'world', id: pl ?? v ?? undefined, ped: pd ?? undefined, point: p, normal: n });
      } else hits.push({ kind: 'none', point: origin.clone().addScaledVector(d, w.range), normal: d.clone().negate() });
    }
    return hits;
  }

  /** visible effects of a shot (also used for other players' shots) */
  shotFx(w: WeaponDef, muzzle: THREE.Vector3, hits: Hit[]) {
    if (w.sound === 'melee') return;
    const f = new THREE.Sprite(this.flashMat); f.position.copy(muzzle); f.scale.setScalar(w.pellets > 1 ? 0.7 : 0.45); this.add(f, 0.05);
    this.flashLight.position.copy(muzzle); this.flashLight.intensity = 30;
    for (const h of hits) {
      if (Math.random() < (w.pellets > 1 ? 0.35 : 1)) {
        const g = new THREE.BufferGeometry().setFromPoints([muzzle, h.point]); const l = new THREE.Line(g, this.tracerMat); this.add(l, 0.06, (k) => ((l.material as THREE.LineBasicMaterial).opacity = 1 - k), () => g.dispose());
      }
      if (h.kind === 'ped' || h.kind === 'player') { this.puff(h.point, 0.16, 0.45, 0x6a0c0c); continue; }
      if (h.kind !== 'none') for (let i = 0; i < 4; i++) {
        const s = new THREE.Mesh(this.sparkGeo, this.sparkMat); s.position.copy(h.point);
        const v = h.normal.clone().multiplyScalar(2 + Math.random() * 2).add(new THREE.Vector3(Math.random() - 0.5, Math.random(), Math.random() - 0.5).multiplyScalar(3));
        this.add(s, 0.3, (k, dt) => { s.position.addScaledVector(v, dt); v.y -= 9.8 * dt; s.scale.setScalar(1 - k); });
      }
      if (h.kind === 'world') this.puff(h.point, 0.25, 0.6, 0x8a8478);
    }
  }

  launchRocket(origin: THREE.Vector3, dir: THREE.Vector3, owner: string, local: boolean, w = 'rpg') {
    const m = new THREE.Group(); const gren = WEAPONS[w]?.projectile === 'grenade'; const shell = w === 'tank';
    if (shell) {
      // tank round: a finned dart with a bright tracer
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.7, 12).rotateX(Math.PI / 2), M(0x3a3a36, 0.8, 0.35)); m.add(body);
      const tipM = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.14, 12).rotateX(Math.PI / 2), M(0x9a8a5a, 0.9, 0.3)); tipM.position.z = 0.42; m.add(tipM);
      const tr = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.01, 2.4, 8).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffb060, transparent: true, opacity: 0.85, toneMapped: false })); tr.position.z = -1.5; m.add(tr);
    } else if (gren) {
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.09, 12).rotateX(Math.PI / 2), M(0x4b5236, 0.3, 0.5)); m.add(body);
      const tip = new THREE.Mesh(new THREE.SphereGeometry(0.02, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2), M(0xc9a24a, 1, 0.3)); tip.position.z = 0.045; m.add(tip);
    } else {
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.55, 16).rotateX(Math.PI / 2), M(0x5b6248, 0.3, 0.45)); m.add(body);
      const war = new THREE.Mesh(new THREE.ConeGeometry(0.042, 0.22, 16).rotateX(Math.PI / 2), M(0x5b6248, 0.3, 0.45)); war.position.z = 0.38; m.add(war);
      for (let i = 0; i < 4; i++) { const f = new THREE.Mesh(new THREE.BoxGeometry(0.002, 0.07, 0.08), M(0x333333, 0.6, 0.4)); f.rotation.z = (i * Math.PI) / 2; f.position.z = -0.26; m.add(f); }
      const flame = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.5, 10).rotateX(-Math.PI / 2), this.fireMat); flame.position.z = -0.55; m.add(flame);
    }
    m.position.copy(origin); m.lookAt(origin.clone().add(dir)); this.group.add(m);
    this.rockets.push({ mesh: m, pos: origin.clone(), vel: dir.clone().multiplyScalar(shell ? 190 : gren ? 38 : 70), t: 0, owner, local, w });
  }

  explode(at: THREE.Vector3, size = 1) {
    // fireball: a cluster of glowing, billowing flame sprites that burn from white-yellow to deep orange and die out
    for (let i = 0; i < 12; i++) {
      const mat = new THREE.SpriteMaterial({ map: smokeTexture(), color: 0xffd9a0, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, rotation: Math.random() * Math.PI * 2 });
      const f = new THREE.Sprite(mat); const off = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.7, Math.random() - 0.5).multiplyScalar(2.4 * size);
      f.position.copy(at).add(off); const v = off.clone().multiplyScalar(2.2).add(new THREE.Vector3(0, 2.5 * size, 0)); const s0 = (1.6 + Math.random() * 1.6) * size, life = 0.5 + Math.random() * 0.45, spin = (Math.random() - 0.5) * 2;
      const hot = new THREE.Color(0xfff0c8), mid = new THREE.Color(0xff8a2a), cool = new THREE.Color(0x7a1e06);
      this.add(f, life, (k, dt) => {
        f.position.addScaledVector(v, dt); v.multiplyScalar(Math.exp(-3 * dt)); f.scale.setScalar(s0 * (0.6 + 2.2 * Math.sqrt(k))); mat.rotation += spin * dt;
        mat.color.copy(k < 0.35 ? hot.clone().lerp(mid, k / 0.35) : mid.clone().lerp(cool, (k - 0.35) / 0.65)).multiplyScalar(2.4 * (1 - k) ** 1.5);
      }, () => mat.dispose());
    }
    this.boomLight.position.copy(at); this.boomLight.intensity = 3000 * size;
    for (let i = 0; i < 14; i++) this.puff(at.clone().add(new THREE.Vector3((Math.random() - 0.5) * 3, Math.random() * 2, (Math.random() - 0.5) * 3).multiplyScalar(size)), 1.2 * size, 3.5, 0x2a2a2a);
    for (let i = 0; i < 20; i++) {
      const s = new THREE.Mesh(this.sparkGeo, this.sparkMat); s.position.copy(at); s.scale.setScalar(2);
      const v = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.9 + 0.2, Math.random() - 0.5).normalize().multiplyScalar(10 + Math.random() * 14);
      this.add(s, 1.2, (k, dt) => { s.position.addScaledVector(v, dt); v.y -= 9.8 * dt; });
    }
  }

  /** a billowing smoke or dust puff: a soft lit sprite that grows, drifts up and fades */
  puff(at: THREE.Vector3, size: number, life: number, color: number) {
    const mat = new THREE.SpriteMaterial({ map: smokeTexture(), color, transparent: true, opacity: 0, depthWrite: false, rotation: Math.random() * Math.PI * 2, fog: true });
    const m = new THREE.Sprite(mat); m.position.copy(at); m.scale.setScalar(size * 2.2);
    const v = new THREE.Vector3((Math.random() - 0.5) * 0.6, 0.8 + Math.random() * 0.8, (Math.random() - 0.5) * 0.6); const spin = (Math.random() - 0.5) * 0.6;
    const c0 = new THREE.Color(color);
    this.add(m, life, (k, dt) => {
      m.position.addScaledVector(v, dt); v.multiplyScalar(Math.exp(-0.4 * dt)); m.scale.setScalar(size * 2.2 * (1 + k * 2.2)); mat.rotation += spin * dt;
      mat.opacity = 0.62 * Math.min(1, k * 12) * (1 - k) ** 1.4;
      // lit by the sky: a little brighter on top as it rises, darker when thick
      mat.color.copy(c0).multiplyScalar((0.85 + 0.3 * k) * (1 - 0.8 * U.night.value));
    }, () => mat.dispose());
  }

  /** water thrown up where something hits or breaks the surface: droplets that arc and fall back */
  splash(at: THREE.Vector3, n: number, power: number) {
    for (let i = 0; i < n; i++) {
      const mat = new THREE.SpriteMaterial({ map: smokeTexture(), color: 0xf2f7f8, transparent: true, opacity: 0, depthWrite: false, rotation: Math.random() * 6.28, fog: true });
      const m = new THREE.Sprite(mat); m.position.copy(at); const s0 = (0.06 + Math.random() * 0.1) * (0.6 + power * 0.5);
      const a = Math.random() * 6.28, r = Math.random() * 0.9 * power;
      const v = new THREE.Vector3(Math.cos(a) * r, (1.2 + Math.random() * 1.8) * power, Math.sin(a) * r);
      this.add(m, 0.45 + Math.random() * 0.35 * power, (k, dt) => {
        v.y -= 9.8 * dt; m.position.addScaledVector(v, dt); if (m.position.y < at.y) { m.position.y = at.y; v.set(0, 0, 0); }
        m.scale.setScalar(s0 * (1 + k * 2.5)); mat.opacity = 0.85 * Math.min(1, k * 20) * (1 - k);
      }, () => mat.dispose());
    }
  }
  /** a ring spreading out on the water */
  ripple(at: THREE.Vector3, size: number, life = 1.4) {
    const mat = new THREE.MeshBasicMaterial({ color: 0xe6eef0, transparent: true, opacity: 0, depthWrite: false, fog: true });
    const m = new THREE.Mesh(RING, mat); m.position.copy(at); m.position.y += 0.03; m.rotation.x = -Math.PI / 2;
    this.add(m, life, (k) => { m.scale.setScalar(0.25 + size * Math.sqrt(k)); mat.opacity = 0.22 * Math.min(1, k * 10) * (1 - k) ** 1.5; }, () => mat.dispose());
  }
  private add(obj: THREE.Object3D, life: number, update?: (k: number, dt: number) => void, dispose?: () => void) {
    this.group.add(obj); const f: Fx & { dispose?: () => void } = { obj, t: 0, life, update }; (f as any).dispose = dispose; this.fx.push(f);
  }

  update(dt: number, exclude: RAPIER.RigidBody | null) {
    this.flashLight.intensity *= Math.exp(-40 * dt); this.boomLight.intensity *= Math.exp(-5 * dt);
    for (let i = this.fx.length - 1; i >= 0; i--) {
      const f = this.fx[i]; f.t += dt; const k = Math.min(1, f.t / f.life); f.update?.(k, dt);
      if (f.t >= f.life) { this.group.remove(f.obj); (f as any).dispose?.(); this.fx.splice(i, 1); }
    }
    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const r = this.rockets[i]; r.t += dt;
      const step = r.vel.clone().multiplyScalar(dt); const len = step.length();
      const hit = this.phys.ray(r.pos, step.clone().normalize(), len, groups(G.WORLD | G.VEH | G.PLAYER | G.PED | G.PROP, 0xffff), r.local ? exclude : null);
      const gren = WEAPONS[r.w]?.projectile === 'grenade';
      if (r.w !== 'tank' && Math.random() < (gren ? 0.25 : 0.6)) this.puff(r.pos.clone(), gren ? 0.08 : 0.18, gren ? 0.8 : 1.6, 0xb0b0b0);
      if (hit || r.t > 6) {
        const at = hit ? new THREE.Vector3(hit.p.x, hit.p.y, hit.p.z) : r.pos.clone();
        this.group.remove(r.mesh); this.rockets.splice(i, 1);
        this.explode(at, r.w === 'tank' ? 1.7 : gren ? 0.8 : 1); this.onExplode?.(at, r.owner, r.local, r.w);
        continue;
      }
      r.pos.add(step); r.vel.y -= (gren ? 9.8 : 1.2) * dt; r.mesh.position.copy(r.pos); r.mesh.lookAt(r.pos.clone().add(r.vel));
    }
  }
}

// soft, lumpy smoke texture shared by every puff
let SMOKE: THREE.Texture | null = null;
const RING = new THREE.RingGeometry(0.95, 1, 48);
function smokeTexture() {
  if (SMOKE) return SMOKE;
  const n = 128, c = document.createElement('canvas'); c.width = c.height = n; const g = c.getContext('2d')!;
  const blob = (x: number, y: number, r: number, a: number) => { const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, `rgba(255,255,255,${a})`); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); };
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  blob(64, 64, 56, 0.55);
  for (let i = 0; i < 26; i++) { const a = rnd() * Math.PI * 2, d = rnd() * 30; blob(64 + Math.cos(a) * d, 64 + Math.sin(a) * d, 14 + rnd() * 20, 0.18 + rnd() * 0.22); }
  // fade the edge so it never shows a square
  const img = g.getImageData(0, 0, n, n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const d = Math.hypot(x - 63.5, y - 63.5) / 63.5; const f = Math.max(0, 1 - d) ** 0.8; img.data[(y * n + x) * 4 + 3] *= f; }
  g.putImageData(img, 0, 0);
  SMOKE = new THREE.CanvasTexture(c); SMOKE.colorSpace = THREE.SRGBColorSpace;
  return SMOKE;
}
