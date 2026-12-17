// Gang hangouts. A made-up crew, the Purple Caps, holds a few street corners around town (purple on the
// map). Walk or drive up and they are hanging out with pistols in their belts; get close, or start
// shooting, and the whole crew turns on you. Take them all down to clear the corner and collect the
// bounty. A cleared corner stays quiet for a while, then the crew moves back in.
import * as THREE from 'three';
import type { Roads } from '../npc/roads';
import type { Peds } from '../npc/peds';

const _p = new THREE.Vector3();

export interface GangsHost {
  roads: Roads; peds: Peds; home: THREE.Vector3;
  groundY(x: number, z: number): number;
  insideBuilding(x: number, z: number): boolean;
  /** true where raised sidewalk paving is */
  onWalk(x: number, z: number): boolean;
  player(): { pos: THREE.Vector3; dead: boolean };
  placeName(x: number, z: number): string;
  pay(n: number): void; toast(t: string, kind?: string): void; big(t: string, kind?: string): void;
}

interface Spot { id: number; at: THREE.Vector3; ei: number; u: number; side: number; name: string; state: 'idle' | 'out' | 'fight' | 'cool'; coolT: number; crew: number; told: boolean }

/** a small seeded random, so the corners are the same every game */
function rng(seed: number) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

export class Gangs {
  spots: Spot[] = []; private ready = false;
  constructor(private H: GangsHost) {}

  /** pick the corners once the street map is in */
  init() {
    const E = this.H.roads.edges; if (!E.length || this.ready) return; this.ready = true;
    const r = rng(20261215); const home = this.H.home; const out = new THREE.Vector3();
    const dirs = [0.4, 2.0, 3.6, 5.2]; // one corner roughly in each direction from the start
    for (const a of dirs) {
      let best: THREE.Vector3 | null = null; let bei = 0, bu = 0, bside = 1;
      for (let i = 0; i < 4000 && !best; i++) {
        const ei = Math.floor(r() * E.length); const e = E[ei]; if (e.cls < 1 || e.cls > 2 || e.len < 40) continue;
        const u = 10 + r() * (e.len - 20); const side = r() < 0.5 ? 1 : -1;
        this.H.roads.at(ei, u, 1, (e.hw + 1.8) * side, out);
        const dx = out.x - home.x, dz = out.z - home.z; const d = Math.hypot(dx, dz); if (d < 320 || d > 900) continue;
        let da = Math.atan2(dz, dx) - a; da = Math.atan2(Math.sin(da), Math.cos(da)); if (Math.abs(da) > 0.7) continue;
        if (this.H.insideBuilding(out.x, out.z)) continue;
        // keep clear of buildings that sit right on the sidewalk (they would hide the crew)
        const far = new THREE.Vector3(); this.H.roads.at(ei, u, 1, (e.hw + 6) * side, far); if (this.H.insideBuilding(far.x, far.z)) continue;
        this.H.roads.at(ei, u, 1, (e.hw + 1.8) * side, out);
        best = out.clone(); bei = ei; bu = u; bside = side;
      }
      if (best) this.spots.push({ id: this.spots.length + 1, at: best, ei: bei, u: bu, side: bside, name: '', state: 'idle', coolT: 0, crew: 0, told: false });
    }
  }

  update(dt: number) {
    if (!this.ready) this.init();
    const P = this.H.player(); const peds = this.H.peds;
    for (const s of this.spots) {
      const d = Math.hypot(P.pos.x - s.at.x, P.pos.z - s.at.z);
      if (s.state === 'cool') { s.coolT -= dt; if (s.coolT <= 0) s.state = 'idle'; continue; }
      if (s.state === 'idle') {
        if (d > 95 || P.dead) continue;
        // the crew is out on the corner
        const y = this.H.groundY(s.at.x, s.at.z); if (!isFinite(y)) continue;
        s.at.y = y; s.crew = 5 + Math.floor(Math.random() * 3);
        for (let i = 0; i < s.crew; i++) {
          // spread along the sidewalk, a couple leaning on the fence line behind it
          const e = this.H.roads.edges[s.ei]; const u = s.u + (i - s.crew / 2) * 1.6 + Math.random() * 0.6;
          // the drawn street can be wider than the map says: step out from the centre line to the paving
          let off = e.hw + 1.5;
          for (let o = e.hw * 0.8; o < e.hw + 10; o += 0.5) { this.H.roads.at(s.ei, u, 1, o * s.side, _p); if (this.H.onWalk(_p.x, _p.z)) { off = o + 0.5 + Math.random() * 1.2; break; } }
          this.H.roads.at(s.ei, u, 1, off * s.side, _p);
          const x = _p.x, z = _p.z;
          if (this.H.insideBuilding(x, z)) continue;
          peds.spawnThug(x, z, Math.atan2(s.at.x - x, s.at.z - z) + (Math.random() - 0.5), s.id);
        }
        s.crew = peds.gangAlive(s.id); if (!s.crew) continue;
        s.state = 'out'; s.name = this.H.placeName(s.at.x, s.at.z);
        if (!s.told) { s.told = true; this.H.toast(`The Purple Caps hang out on ${s.name} (purple on the map). Clear the corner for a $${this.bounty(s)} bounty, but they shoot back.`, 'radio'); }
        continue;
      }
      // out or fighting
      const alive = peds.gangAlive(s.id);
      if (alive === 0) {
        const pay = this.bounty(s); this.H.pay(pay);
        this.H.big('Corner cleared', 'good'); this.H.toast(`You cleared the Purple Caps off ${s.name}: +$${pay}. They will be back in a while.`, 'good');
        s.state = 'cool'; s.coolT = 480; continue;
      }
      if (s.state === 'out' && d < 24) { peds.gangAlert(s.id); s.state = 'fight'; }
      if (d > 170 || P.dead) { peds.dismissGang(s.id); s.state = P.dead && s.state === 'fight' ? 'cool' : 'idle'; s.coolT = 60; }
    }
  }

  private bounty(s: Spot) { return 300 + Math.max(5, s.crew) * 90; }
  blips() { return this.spots.filter((s) => s.state !== 'cool').map((s) => ({ x: s.at.x, z: s.at.z, fight: s.state === 'fight' })); }
}
