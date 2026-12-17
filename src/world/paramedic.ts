// Paramedic calls, like the ambulance side jobs in the big open-world games: in an ambulance press J and
// dispatch sends you to people lying hurt on the pavement nearby. Stop next to each one to load them, then
// rush them all to Longwood Emergency (a made-up emergency department on Longwood Avenue) before time runs
// out. Every level adds a patient (up to three) and pays more; hard knocks on the way hurt your patients.
import * as THREE from 'three';
import type { Roads } from '../npc/roads';
import { Ragdoll, type RagHost } from '../npc/ragdoll';
import { Physics, G, groups, RAPIER, quatY } from '../physics/physics';

type Fig = { root: THREE.Object3D; av: any; dispose(): void };
export interface MedicHost {
  scene: THREE.Scene; roads: Roads; phys: Physics;
  groundY(x: number, z: number): number;
  insideBuilding(x: number, z: number): boolean;
  ambulance(): { pos: THREE.Vector3; speed: number; health: number } | null;
  patient(): Fig;
  rag: RagHost;
  placeName(x: number, z: number): string;
  pay(n: number): void; toast(t: string, kind?: string): void; help(t: string): void; big(t: string | null, kind?: string): void; click(): void;
  night(): number;
}

interface Patient { at: THREE.Vector3; fig: Fig | null; beam: THREE.Mesh; ring: THREE.Mesh; aboard: boolean }

const R = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];
const WHAT = ['a cyclist who came off their bike', 'someone who collapsed at a bus stop', 'a jogger with a bad fall', 'a pedestrian clipped by a car', 'someone with chest pains', 'a kid who fell off a wall', 'a worker who fell off a ladder'];
/** the curb at Longwood Emergency, next to the big medical buildings on Longwood Avenue */
const ER_NEAR = { x: 6404, z: 1937 };

export class Paramedic {
  level = 0; stage: 'off' | 'collect' | 'deliver' = 'off';
  er = new THREE.Vector3();
  private list: Patient[] = []; private T = 0; private limit = 0; private hp = 100; private hp0 = 100; private stillT = 0; private said = ''; private ring: THREE.Mesh; private beam: THREE.Mesh;
  private signM: THREE.MeshStandardMaterial; private beamM: THREE.MeshBasicMaterial; private ringM: THREE.MeshBasicMaterial;

  constructor(private H: MedicHost) {
    this.beamM = new THREE.MeshBasicMaterial({ color: 0xff3b30, transparent: true, opacity: 0.28, depthWrite: false, side: THREE.FrontSide, blending: THREE.AdditiveBlending });
    this.ringM = new THREE.MeshBasicMaterial({ color: 0xff3b30, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide });
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.2, 30, 32, 1, true), this.beamM); this.beam.visible = false; H.scene.add(this.beam);
    this.ring = new THREE.Mesh(new THREE.RingGeometry(3.0, 3.6, 48), this.ringM); this.ring.rotation.x = -Math.PI / 2; this.ring.visible = false; H.scene.add(this.ring);
    this.signM = new THREE.MeshStandardMaterial({ map: signTex(), emissive: 0xffffff, emissiveMap: signTex(), emissiveIntensity: 0.15, roughness: 0.5 });
    this.buildER();
  }

  get active() { return this.stage !== 'off'; }
  get left() { return Math.max(0, this.limit - this.T); }

  /** the curbside entrance: a canopy over the pavement with a lit EMERGENCY sign and a red drop-off box in the lane */
  private buildER() {
    const H = this.H; const n = H.roads.nearest(ER_NEAR.x, ER_NEAR.z); if (!n) return;
    const e = H.roads.edges[n.edge]; const a = new THREE.Vector3(), b = new THREE.Vector3();
    const t = new THREE.Vector3(); H.roads.at(n.edge, n.u, 1, 0, a); H.roads.at(n.edge, Math.min(e.len, n.u + 1), 1, 0, t);
    // which side the building is on
    H.roads.at(n.edge, n.u, 1, e.hw + 8, b); const side = H.insideBuilding(b.x, b.z) ? 1 : -1;
    const fx = t.x - a.x, fz = t.z - a.z; const fl = Math.hypot(fx, fz) || 1;
    H.roads.at(n.edge, n.u, 1, side * (e.hw - 1.7), this.er); this.er.y = H.groundY(this.er.x, this.er.z);
    const out = new THREE.Vector3(); H.roads.at(n.edge, n.u, 1, side * (e.hw + 2.6), out); const gy = H.groundY(out.x, out.z);
    const g = new THREE.Group(); g.position.set(out.x, gy, out.z);
    const nx = (out.x - a.x), nz = (out.z - a.z); g.rotation.y = Math.atan2(nx, nz); // local +z points from the road to the building
    const W = 11, D = 4.6, Ht = 4.0;
    const steel = new THREE.MeshStandardMaterial({ color: 0xd9dcde, roughness: 0.35, metalness: 0.6 });
    const roofM = new THREE.MeshStandardMaterial({ color: 0xeef0f0, roughness: 0.6 });
    const glow = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff4e0, emissiveIntensity: 1.2 });
    const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, solid?: [number, number, number]) => {
      const me = new THREE.Mesh(geo, m); me.position.set(x, y, z); me.castShadow = true; me.receiveShadow = true; g.add(me);
      if (solid) { g.updateMatrixWorld(true); const p = me.getWorldPosition(new THREE.Vector3()); H.phys.world.createCollider(RAPIER.ColliderDesc.cuboid(...solid).setTranslation(p.x, p.y, p.z).setRotation(quatY(g.rotation.y)).setCollisionGroups(groups(G.WORLD, 0xffff))); }
      return me;
    };
    for (const x of [-W / 2 + 0.3, W / 2 - 0.3]) add(new THREE.CylinderGeometry(0.14, 0.16, Ht, 16), steel, x, Ht / 2, -D / 2 + 0.6, [0.16, Ht / 2, 0.16]);
    add(new THREE.BoxGeometry(W, 0.28, D + 0.6), roofM, 0, Ht + 0.1, 0.2);
    add(new THREE.BoxGeometry(W + 0.1, 0.12, D + 0.7), steel, 0, Ht - 0.06, 0.2);
    // the sign on the canopy's front edge, readable from the street, and a smaller one on each end
    const sg = add(new THREE.BoxGeometry(W - 1, 1.05, 0.16), this.signM, 0, Ht + 0.76, -D / 2 + 0.05);
    sg.rotation.y = Math.PI;
    for (const s of [-1, 1]) { const e2 = add(new THREE.BoxGeometry(D - 0.6, 0.5, 0.12), this.signM, s * (W / 2 + 0.02), Ht + 0.45, 0.3); e2.rotation.y = s * Math.PI / 2; e2.scale.set(0.6, 1, 1); }
    for (let i = 0; i < 4; i++) add(new THREE.BoxGeometry(1.2, 0.04, 0.3), glow, -W / 2 + 1.4 + i * ((W - 2.8) / 3), Ht - 0.13, 0.2);
    // bollards and a painted ambulance-only bay
    for (let i = 0; i < 5; i++) add(new THREE.CylinderGeometry(0.11, 0.11, 0.9, 12), new THREE.MeshStandardMaterial({ color: 0xc81e1e, roughness: 0.5 }), -W / 2 + 0.4 + i * ((W - 0.8) / 4), 0.45, -D / 2 + 0.25);
    H.scene.add(g);
    // painted bay in the curb lane
    const bay = new THREE.Mesh(new THREE.PlaneGeometry(10, 3.0), new THREE.MeshStandardMaterial({ map: bayTex(), transparent: true, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2 }));
    bay.rotation.x = -Math.PI / 2; bay.receiveShadow = true; const bg = new THREE.Group(); bg.add(bay); bg.position.set(this.er.x, this.er.y + 0.03, this.er.z); bg.rotation.y = Math.atan2(-fz, fx); H.scene.add(bg);
  }

  /** J in an ambulance: take a call, or go off duty */
  toggle() {
    if (this.active) { this.end('Off duty.', 'radio'); this.level = 0; return; }
    this.call();
  }

  private call() {
    const c = this.H.ambulance(); if (!c) return;
    const n = Math.min(3, this.level + 1); const from = c.pos.clone(); let route = 0; let at = from;
    for (let i = 0; i < n; i++) {
      const p = new THREE.Vector3(); if (!this.spot(c.pos, 90, 380, p)) break;
      route += Math.hypot(p.x - at.x, p.z - at.z); at = p;
      const fig = this.H.patient(); this.H.scene.add(fig.root); fig.root.position.copy(p); fig.root.rotation.y = Math.random() * 6.28;
      for (let k = 0; k < 6; k++) fig.av.animate(0.1, 0, { grounded: true, aiming: false, pitch: 0 });
      // let them crumple to the ground where they are
      const rag = new Ragdoll(fig.av, fig.root, new THREE.Vector3(R(-1, 1), 0, R(-1, 1)), 0.6, 0.5);
      for (let k = 0; k < 150 && !rag.asleep; k++) rag.step(1 / 60, this.H.rag);
      rag.apply(fig.av, fig.root); fig.root.traverse((o) => { if ((o as THREE.Sprite).isSprite) o.position.y = 1.1; });
      const beam = this.beam.clone(); const ring = this.ring.clone(); beam.position.set(p.x, p.y + 15, p.z); ring.position.set(p.x, p.y + 0.12, p.z); beam.visible = ring.visible = true;
      this.H.scene.add(beam, ring);
      this.list.push({ at: p, fig, beam, ring, aboard: false });
    }
    if (!this.list.length) { this.H.toast('Dispatch: no calls around here. Try a busier street.', 'bad'); return; }
    route += Math.hypot(this.er.x - at.x, this.er.z - at.z);
    this.limit = Math.round(route * 1.35 / 12 + 20 + this.list.length * 8); this.T = 0; this.hp = 100; this.hp0 = c.health; this.stillT = 0;
    this.stage = 'collect'; this.H.click();
    const p0 = this.list[0].at;
    this.H.toast(this.list.length > 1
      ? `Dispatch: ${this.list.length} patients hurt around ${this.H.placeName(p0.x, p0.z)} (red crosses on the map). Pick them all up and get them to Longwood Emergency. ${this.limit} seconds.`
      : `Dispatch: ${pick(WHAT)} on ${this.H.placeName(p0.x, p0.z)} (red cross on the map). Pick them up and get them to Longwood Emergency. ${this.limit} seconds.`, 'radio');
  }

  /** a point on the pavement of a real street, `lo` to `hi` metres from p */
  private spot(p: THREE.Vector3, lo: number, hi: number, out: THREE.Vector3) {
    const E = this.H.roads.edges; if (!E.length) return false;
    for (let i = 0; i < 800; i++) {
      const ei = Math.floor(Math.random() * E.length); const e = E[ei]; if (e.cls < 1 || e.hw < 2.2 || e.len < 20) continue;
      const u = R(5, e.len - 5); const side = Math.random() < 0.5 ? 1 : -1;
      this.H.roads.at(ei, u, 1, (e.hw + 1.6) * side, out);
      const d = Math.hypot(out.x - p.x, out.z - p.z); if (d < lo || d > hi) continue;
      if (this.H.insideBuilding(out.x, out.z)) continue;
      if (this.list.some((q) => q.at.distanceTo(out) < 40)) continue;
      const y = this.H.groundY(out.x, out.z); if (!isFinite(y)) continue; out.y = y; return true;
    }
    return false;
  }

  update(dt: number) {
    const H = this.H; const n = H.night(); this.signM.emissiveIntensity = 0.15 + n * 1.1;
    if (!this.active) return;
    const c = H.ambulance();
    if (!c) { this.end(this.aboard() ? 'You left the ambulance. Your patients didn\'t make it.' : 'You left the ambulance. Off duty.', 'bad'); this.level = 0; return; }
    this.T += dt; const pulse = 0.2 + 0.1 * Math.sin(this.T * 4); this.beamM.opacity = pulse;
    // knocks in the back hurt the patients on board
    if (c.health < this.hp0) { const d = this.hp0 - c.health; this.hp0 = c.health; if (this.aboard()) { this.hp -= d * 1.6; if (d > 2) H.toast('Your patients took a knock. Drive gently!', 'bad'); } }
    if (this.hp <= 0) { this.end('Your patient didn\'t make it.', 'bad'); this.level = 0; return; }
    if (this.left <= 0) { this.end('Out of time. Your patients didn\'t make it.', 'bad'); this.level = 0; return; }
    if (this.stage === 'collect') {
      let best: Patient | null = null, bd = 1e9;
      for (const p of this.list) if (!p.aboard) { const d = Math.hypot(c.pos.x - p.at.x, c.pos.z - p.at.z); if (d < bd) { bd = d; best = p; } }
      if (!best) return;
      if (bd >= 9) { this.helpOnce(''); return; }
      if (Math.abs(c.speed) > 2) { this.helpOnce('Stop next to the patient to load them'); this.stillT = 0; return; }
      this.stillT += dt; if (this.stillT >= 0.9) this.load(best);
      return;
    }
    const d = Math.hypot(c.pos.x - this.er.x, c.pos.z - this.er.z);
    if (d >= 8) { this.helpOnce(''); return; }
    if (Math.abs(c.speed) > 2) { this.helpOnce('Stop in the red bay to hand over your patients'); this.stillT = 0; return; }
    this.stillT += dt; if (this.stillT >= 0.6) this.deliver();
  }

  private aboard() { return this.list.some((p) => p.aboard); }
  private helpOnce(t: string) { if (t !== this.said) { this.said = t; this.H.help(t); } }

  private load(p: Patient) {
    const H = this.H; p.fig?.dispose(); p.fig = null; p.aboard = true; this.stillT = 0; this.helpOnce('');
    p.beam.removeFromParent(); p.ring.removeFromParent(); H.click();
    const left = this.list.filter((q) => !q.aboard).length;
    if (left) { this.T = Math.max(0, this.T - 6); H.toast(`Patient loaded. ${left} more to pick up. +6 seconds.`, 'radio'); return; }
    this.stage = 'deliver'; this.beam.position.set(this.er.x, this.er.y + 15, this.er.z); this.ring.position.set(this.er.x, this.er.y + 0.12, this.er.z); this.beam.visible = this.ring.visible = true;
    H.toast(this.list.length > 1 ? 'All patients aboard. Get them to Longwood Emergency, fast but smooth.' : 'Patient aboard. Get them to Longwood Emergency, fast but smooth.', 'radio');
  }

  private deliver() {
    const H = this.H; this.level++; const n = this.list.length;
    const base = n * (90 + this.level * 35); const quick = Math.round(base * 0.5 * (this.left / this.limit)); const care = Math.round(base * 0.3 * Math.max(0, this.hp) / 100);
    let total = base + quick + care; let extra = '';
    if (this.level === 5 || this.level === 10) { total += this.level * 200; extra = ` Paramedic level ${this.level} bonus: $${this.level * 200}.`; }
    H.pay(total); H.big(`PARAMEDIC LEVEL ${this.level}`); setTimeout(() => H.big(null), 1800);
    H.toast(`${n > 1 ? `${n} patients` : 'Patient'} handed over: +$${total} (call $${base}, speed $${quick}, care $${care}).${extra} Next call coming in.`, 'good');
    this.clear(); this.stage = 'off'; this.said = ''; H.help('');
    setTimeout(() => { if (this.stage === 'off' && this.level > 0 && this.H.ambulance()) this.call(); }, 2500);
  }

  private end(msg: string, kind: string) {
    if (this.stage !== 'off') this.H.toast(msg, kind);
    this.clear(); this.stage = 'off'; this.said = ''; this.H.help('');
  }
  private clear() {
    for (const p of this.list) { p.fig?.dispose(); p.beam.removeFromParent(); p.ring.removeFromParent(); }
    this.list = []; this.beam.visible = this.ring.visible = false;
  }

  /** what the GPS should head for: the nearest patient still waiting, or the hospital */
  target(from: THREE.Vector3) {
    if (this.stage === 'deliver') return { x: this.er.x, z: this.er.z };
    let best: Patient | null = null, bd = 1e9; for (const p of this.list) if (!p.aboard) { const d = Math.hypot(from.x - p.at.x, from.z - p.at.z); if (d < bd) { bd = d; best = p; } }
    return best ? { x: best.at.x, z: best.at.z } : null;
  }
  blips() { return this.list.filter((p) => !p.aboard).map((p) => ({ x: p.at.x, z: p.at.z })); }
  /** the line for the mission timer */
  status() {
    if (!this.active) return null;
    const s = Math.ceil(this.left); const t = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    const cond = !this.aboard() ? '' : this.hp > 70 ? 'stable' : this.hp > 35 ? 'serious' : 'critical';
    const waiting = this.list.filter((p) => !p.aboard).length;
    return { title: `PARAMEDIC LV ${this.level + 1}`, time: t, sub: waiting ? `${waiting} to pick up` : `Patient ${cond}`, warn: s < 15 || this.hp <= 35 };
  }
}

function signTex() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 128; const x = c.getContext('2d')!;
  x.fillStyle = '#f7f7f5'; x.fillRect(0, 0, 1024, 128);
  x.fillStyle = '#c8102e'; x.font = '900 92px system-ui, Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('EMERGENCY', 560, 68);
  x.fillStyle = '#c8102e'; x.fillRect(48, 34, 60, 60); x.fillStyle = '#fff'; x.fillRect(70, 40, 16, 48); x.fillRect(54, 56, 48, 16);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
function bayTex() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 160; const x = c.getContext('2d')!;
  x.strokeStyle = '#e8d24a'; x.lineWidth = 10; x.strokeRect(8, 8, 496, 144);
  for (let i = 0; i < 9; i++) { x.beginPath(); x.moveTo(20 + i * 56, 148); x.lineTo(60 + i * 56, 12); x.stroke(); }
  x.fillStyle = 'rgba(0,0,0,.0)'; x.fillStyle = '#f2f2ee'; x.font = '900 54px system-ui, Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.lineWidth = 8; x.strokeStyle = '#2a2a2a'; x.strokeText('AMBULANCE', 256, 82); x.fillText('AMBULANCE', 256, 82);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
