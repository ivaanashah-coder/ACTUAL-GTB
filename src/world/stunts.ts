// Unique stunt jumps: steel ramps at the kerb of long straight streets around Brookline (orange on
// the map). Hit one fast, fly, and land on your wheels to complete it: each jump pays by distance,
// and the first time you land a jump pays a bonus. Completed jumps are kept between visits.
import * as THREE from 'three';
import type { Roads, Edge } from '../npc/roads';
import { Physics, G, groups, RAPIER } from '../physics/physics';

export interface StuntsHost {
  scene: THREE.Scene; phys: Physics; roads: Roads; home: THREE.Vector3;
  groundY(x: number, z: number): number;
  clearParking(x: number, z: number, r: number): void;
  car(): { pos: THREE.Vector3; fwd: THREE.Vector3; speed: number; air: boolean; upright: boolean; dead: boolean } | null;
  pay(n: number): void; toast(t: string, kind?: string): void; big(t: string | null, kind?: string): void;
}

interface Ramp { id: number; p: THREE.Vector3; h: number; name: string }
function rng(seed: number) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
const L = 7, W = 2.4, HT = 1.55; // ramp length, width, lip height

let deckTex: THREE.Texture | null = null, sideTex: THREE.Texture | null = null;
function textures() {
  if (deckTex && sideTex) return [deckTex, sideTex];
  // diamond-plate steel deck
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d')!;
  g.fillStyle = '#7d8187'; g.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 16) for (let x = 0; x < 128; x += 16) {
    const o = (y / 16) % 2 ? 8 : 0; g.save(); g.translate(x + o + 4, y + 8); g.rotate((y / 16) % 2 ? 0.7 : -0.7);
    g.fillStyle = '#9ba0a6'; g.fillRect(-5, -1.3, 10, 2.6); g.fillStyle = '#5c6066'; g.fillRect(-5, 1.3, 10, 0.8); g.restore();
  }
  for (let i = 0; i < 400; i++) { g.fillStyle = `rgba(60,40,20,${Math.random() * 0.08})`; g.fillRect(Math.random() * 128, Math.random() * 128, 1 + Math.random() * 6, 1 + Math.random() * 3); }
  deckTex = new THREE.CanvasTexture(c); deckTex.wrapS = deckTex.wrapT = THREE.RepeatWrapping; deckTex.repeat.set(2.4, 7); deckTex.colorSpace = THREE.SRGBColorSpace; deckTex.anisotropy = 8;
  // yellow and black chevrons for the sides
  const d = document.createElement('canvas'); d.width = 256; d.height = 64; const h = d.getContext('2d')!;
  h.fillStyle = '#f0b81c'; h.fillRect(0, 0, 256, 64); h.fillStyle = '#151515';
  for (let x = -64; x < 300; x += 32) { h.beginPath(); h.moveTo(x, 64); h.lineTo(x + 16, 64); h.lineTo(x + 48, 0); h.lineTo(x + 32, 0); h.fill(); }
  sideTex = new THREE.CanvasTexture(d); sideTex.wrapS = THREE.RepeatWrapping; sideTex.repeat.set(2, 1); sideTex.colorSpace = THREE.SRGBColorSpace;
  return [deckTex, sideTex];
}

export class Stunts {
  ramps: Ramp[] = [];
  done = new Set<number>();
  /** a jump in progress (the generic air-time bonus waits while this is set) */
  armed: { r: Ramp; t: number; air: number; from: THREE.Vector3 } | null = null;

  constructor(private H: StuntsHost) {
    try { for (const id of JSON.parse(localStorage.getItem('gtb.stunts') ?? '[]')) this.done.add(id); } catch { /* none yet */ }
    this.build();
  }

  private build() {
    const R = this.H.roads; const E = R.edges; if (!E.length) return; const h = this.H.home; const r = rng(77015);
    // the ramp sits in the kerb lane, clear of the traffic lane
    const fits = (e: Edge) => e.len >= 110 && (e.oneway ? e.lanes < 2 && e.hw >= 3.6 : e.hw >= 7.1);
    const a = new THREE.Vector3(), b = new THREE.Vector3();
    for (let tries = 0; tries < 6000 && this.ramps.length < 8; tries++) {
      const ei = Math.floor(r() * E.length); const e = E[ei]; if (!fits(e)) continue;
      const dir = e.oneway ? 1 : r() < 0.5 ? 1 : -1; const u = 50 + r() * (e.len - 100);
      const p = new THREE.Vector3(); const hd = R.at(ei, u, dir, e.hw - 1.35, p);
      const h0 = R.at(ei, u - 40 * dir, dir, 0, a), h1 = R.at(ei, u + 40 * dir, dir, 0, b); // straight run-up and landing
      const dh = (x: number, y: number) => Math.abs(Math.atan2(Math.sin(x - y), Math.cos(x - y)));
      if (dh(h0, hd) > 0.06 || dh(h1, hd) > 0.06) continue;
      const d = Math.hypot(p.x - h.x, p.z - h.z); if (d < 200 || d > 1700) continue;
      if (this.ramps.some((q) => q.p.distanceTo(p) < 260)) continue;
      p.y = this.H.groundY(p.x, p.z); if (!isFinite(p.y)) continue;
      this.ramps.push({ id: ei * 2 + (dir > 0 ? 1 : 0), p, h: hd, name: e.name || 'Stunt jump' });
    }
    for (const rp of this.ramps) this.place(rp);
  }

  private place(rp: Ramp) {
    const [deck, side] = textures();
    const g = new THREE.Group(); g.position.copy(rp.p); g.rotation.y = rp.h;
    // wedge: back edge on the road, lip at the front (+z)
    const shape = new THREE.Shape([new THREE.Vector2(-L / 2, 0), new THREE.Vector2(L / 2, 0), new THREE.Vector2(L / 2, HT), new THREE.Vector2(L / 2 - 0.25, HT)]);
    const wedge = new THREE.ExtrudeGeometry(shape, { depth: W, bevelEnabled: false }); wedge.translate(0, 0, -W / 2); wedge.rotateY(-Math.PI / 2); // x was along the ramp: now z
    const deckM = new THREE.MeshStandardMaterial({ map: deck, roughness: 0.45, metalness: 0.85 });
    const sideM = new THREE.MeshStandardMaterial({ map: side, roughness: 0.6, metalness: 0.2 });
    const m = new THREE.Mesh(wedge, [sideM, deckM]); m.castShadow = true; m.receiveShadow = true; g.add(m);
    // a real deck surface on top with the plate texture (UVs along the slope)
    const top = new THREE.BufferGeometry(); const zl = L / 2 - 0.25;
    top.setAttribute('position', new THREE.Float32BufferAttribute([-W / 2, 0.01, -L / 2, W / 2, HT + 0.01, zl, W / 2, 0.01, -L / 2, -W / 2, 0.01, -L / 2, -W / 2, HT + 0.01, zl, W / 2, HT + 0.01, zl], 3));
    top.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 1, 1, 0, 0, 0, 0, 1, 1, 1], 2)); top.computeVertexNormals();
    const t = new THREE.Mesh(top, deckM); t.receiveShadow = true; g.add(t);
    // steel frame under the lip and orange marker posts with reflectors
    const frame = new THREE.MeshStandardMaterial({ color: 0x3a3d42, roughness: 0.5, metalness: 0.8 });
    for (const s of [-1, 1]) for (const z of [L / 2 - 0.15, L / 6]) { const ht = HT * ((z + L / 2) / L); const c = new THREE.Mesh(new THREE.BoxGeometry(0.12, ht, 0.12), frame); c.position.set(s * (W / 2 - 0.08), ht / 2, z); c.castShadow = true; g.add(c); }
    const post = new THREE.MeshStandardMaterial({ color: 0xff7a1a, emissive: 0xff5a00, emissiveIntensity: 0.25, roughness: 0.5 });
    for (const s of [-1, 1]) { const c = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 1.1, 10), post); c.position.set(s * (W / 2 + 0.3), 0.55, -L / 2 - 1.2); g.add(c); }
    this.H.scene.add(g);
    // physics: a convex wedge
    const ph = this.H.phys; const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rp.h);
    const body = ph.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(rp.p.x, rp.p.y, rp.p.z).setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }));
    const pts = new Float32Array([-W / 2, 0, -L / 2, W / 2, 0, -L / 2, -W / 2, 0, L / 2, W / 2, 0, L / 2, -W / 2, HT, L / 2 - 0.25, W / 2, HT, L / 2 - 0.25, -W / 2, HT, L / 2, W / 2, HT, L / 2]);
    const cd = RAPIER.ColliderDesc.convexHull(pts); if (cd) ph.world.createCollider(cd.setFriction(0.9).setCollisionGroups(groups(G.WORLD, 0xffff)), body);
    this.H.clearParking(rp.p.x, rp.p.z, 9);
  }

  blips() { return this.ramps.map((r) => ({ x: r.p.x, z: r.p.z, done: this.done.has(r.id) })); }

  update(dt: number) {
    const c = this.H.car();
    if (!c || c.dead) { this.armed = null; return; }
    const A = this.armed;
    if (!A) {
      if (c.speed < 12) return;
      for (const r of this.ramps) {
        const dx = c.pos.x - r.p.x, dz = c.pos.z - r.p.z; if (dx * dx + dz * dz > 100) continue;
        const fz = Math.sin(r.h), fx = Math.cos(r.h); // ramp forward is (sin h, cos h)
        const along = dx * fz + dz * fx, across = dx * fx - dz * fz;
        if (Math.abs(across) < W / 2 + 0.6 && along > -L / 2 && along < L / 2 + 1 && c.fwd.x * fz + c.fwd.z * fx > 0.8) { this.armed = { r, t: 0, air: 0, from: c.pos.clone() }; return; }
      }
      return;
    }
    A.t += dt;
    if (c.air) { if (A.air === 0) A.from.copy(c.pos); A.air += dt; return; }
    if (A.air > 0.45) {
      const dist = Math.hypot(c.pos.x - A.from.x, c.pos.z - A.from.z); this.armed = null;
      if (!c.upright) { this.H.toast('Stunt jump failed: land on your wheels.', 'bad'); return; }
      const first = !this.done.has(A.r.id); let pay = Math.round(80 + dist * 9); if (first) pay += 500;
      if (first) { this.done.add(A.r.id); try { localStorage.setItem('gtb.stunts', JSON.stringify([...this.done])); } catch { /* private mode */ } }
      this.H.pay(pay);
      this.H.big(first ? `UNIQUE STUNT JUMP ${this.done.size}/${this.ramps.length}` : `STUNT JUMP ${Math.round(dist)} m`, 'race'); setTimeout(() => this.H.big(null), 2600);
      this.H.toast(`Stunt jump: ${Math.round(dist)} m, ${A.air.toFixed(1)} s in the air: +$${pay}${first ? ' (first time bonus)' : ''}.`, 'good');
      return;
    }
    if (A.t > 2.5) this.armed = null; // drove off the side, or stopped on the ramp
  }
}
