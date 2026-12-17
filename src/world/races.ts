// Street races, like the time-trial races of the big open-world games. Three race starts sit on main
// streets around the start (pink on the map). Stop a car on a start ring, wait for the countdown, then
// drive through every checkpoint along real Brookline streets to the finish. Medal times pay cash, and
// your best time for each race is kept.
import * as THREE from 'three';
import type { Roads, Edge } from '../npc/roads';

export interface RacesHost {
  scene: THREE.Scene; roads: Roads; home: THREE.Vector3;
  groundY(x: number, z: number): number;
  car(): { pos: THREE.Vector3; speed: number; dead: boolean; air: boolean } | null;
  placeName(x: number, z: number): string;
  pay(n: number): void; toast(t: string, kind?: string): void; help(t: string): void; big(t: string | null, kind?: string): void;
  beep(hi: boolean): void; cash(): void;
}

interface Race { key: string; name: string; start: THREE.Vector3; dir: number; cps: THREE.Vector3[]; rad: number[]; len: number }
type Stage = 'idle' | 'count' | 'run';

/** a small fixed random sequence, so every player gets the same routes */
function rng(seed: number) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
const fmt = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
const PINK = 0xff4fd8;

export class Races {
  races: Race[] = [];
  stage: Stage = 'idle'; cur: Race | null = null; next = 0; T = 0;
  private best: Record<string, number> = {};
  private still = 0; private count = 0; private lastBeep = -1; private cpT = 0;
  private startMarks: THREE.Group[] = [];
  private beam: THREE.Mesh; private core: THREE.Mesh; private ring: THREE.Mesh; private ghost: THREE.Mesh;

  constructor(private H: RacesHost) {
    try { this.best = JSON.parse(localStorage.getItem('gtb.races') ?? '{}') ?? {}; } catch { this.best = {}; }
    const add = (c: number, o: number) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o, depthWrite: false, fog: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 80, 40, 1, true), add(PINK, 0.3)); this.beam.visible = false; H.scene.add(this.beam);
    // a bright thin core so the next checkpoint reads from a few blocks away
    this.core = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 80, 12, 1, true), add(PINK, 0.7)); this.beam.add(this.core);
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.88, 1, 48), new THREE.MeshBasicMaterial({ color: PINK, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide }));
    this.ring.rotation.x = -Math.PI / 2; this.ring.visible = false; H.scene.add(this.ring);
    this.ghost = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 18, 32, 1, true), add(PINK, 0.1)); this.ghost.visible = false; H.scene.add(this.ghost);
    this.build();
  }

  // ------------------------------------------------------------------ routes
  private build() {
    const R = this.H.roads; const E = R.edges; if (!E.length) return;
    const h = this.H.home; const r = rng(20261215);
    const main = (e: Edge) => e.cls >= 2 && e.hw >= 3 && e.len >= 60;
    const used: THREE.Vector3[] = [];
    for (let tries = 0; tries < 4000 && this.races.length < 3; tries++) {
      const ei = Math.floor(r() * E.length); const e = E[ei]; if (!main(e)) continue;
      const p = new THREE.Vector3(); const dir = e.oneway ? 1 : (r() < 0.5 ? 1 : -1); const u = e.len / 2;
      R.at(ei, u, dir, 0, p); const d = Math.hypot(p.x - h.x, p.z - h.z); if (d < 150 || d > 900) continue;
      if (used.some((q) => q.distanceTo(p) < 350)) continue;
      const route = this.route(ei, u, dir, 1700 + this.races.length * 500, r); if (!route) continue;
      p.y = this.H.groundY(p.x, p.z); if (!isFinite(p.y)) p.y = 0;
      used.push(p);
      const name = (e.name || this.H.placeName(p.x, p.z)) + ' ' + ['Sprint', 'Dash', 'Run'][this.races.length];
      this.races.push({ key: `${ei}:${dir}`, name, start: p, dir: Math.atan2(route.cps[0].x - p.x, route.cps[0].z - p.z), ...route });
    }
    for (const rc of this.races) this.startMarks.push(this.startMark(rc));
  }

  /** follow the street graph from edge ei for about `want` metres, and drop checkpoints every ~170 m */
  private route(ei: number, u0: number, dir: number, want: number, r: () => number) {
    const R = this.H.roads; const E = R.edges; const seen = new Set<number>([ei]);
    const pts: THREE.Vector3[] = []; const hws: number[] = [];
    const v = new THREE.Vector3();
    let e = ei, d = dir, u = u0, total = 0;
    const walk = (from: number, to: number, ed: number, de: number) => {
      const step = 8; const n = Math.max(1, Math.ceil(Math.abs(to - from) / step));
      for (let i = 1; i <= n; i++) { const uu = from + (to - from) * i / n; R.at(ed, de > 0 ? uu : uu, de, 0, v); pts.push(v.clone()); hws.push(E[ed].hw); }
    };
    // first leg: to the end of the start edge
    { const end = d > 0 ? E[e].len : 0; walk(u, end, e, d); total += Math.abs(end - u); }
    for (let legs = 0; legs < 60 && total < want; legs++) {
      const node = d > 0 ? E[e].b : E[e].a;
      // heading at the end of this edge
      const a0 = new THREE.Vector3(), a1 = new THREE.Vector3(); const L = E[e].len;
      R.at(e, d > 0 ? L - 6 : 6, d, 0, a0); R.at(e, d > 0 ? L : 0, d, 0, a1); const hx = a1.x - a0.x, hz = a1.z - a0.z; const hl = Math.hypot(hx, hz) || 1;
      let best = -1, bd = 1, bs = -Infinity;
      for (const ce of R.nodeEdges.get(node) ?? []) {
        if (ce === e || seen.has(ce)) continue; const c = E[ce]; if (c.cls < 1 || c.hw < 2.6 || c.len < 15) continue;
        const cd = c.a === node ? 1 : -1; if (c.a === c.b) continue; if (c.oneway && cd < 0) continue;
        const b0 = new THREE.Vector3(), b1 = new THREE.Vector3(); R.at(ce, cd > 0 ? 0 : c.len, cd, 0, b0); R.at(ce, cd > 0 ? Math.min(c.len, 8) : Math.max(0, c.len - 8), cd, 0, b1);
        const ox = b1.x - b0.x, oz = b1.z - b0.z; const ol = Math.hypot(ox, oz) || 1; const cos = (hx * ox + hz * oz) / (hl * ol);
        if (cos < -0.3) continue; // no hairpins
        const s = cos * 1.2 + (c.cls >= 2 ? 0.8 : 0) + r() * 0.9;
        if (s > bs) { bs = s; best = ce; bd = cd; }
      }
      if (best < 0) break;
      e = best; d = bd; seen.add(e); u = d > 0 ? 0 : E[e].len;
      const end = d > 0 ? E[e].len : 0; walk(u, end, e, d); total += E[e].len;
    }
    if (total < want * 0.7 || pts.length < 10) return null;
    // checkpoints every ~170 m along the walked line, the last one is the finish
    const cps: THREE.Vector3[] = []; const rad: number[] = []; let acc = 0;
    for (let i = 1; i < pts.length; i++) {
      acc += pts[i].distanceTo(pts[i - 1]);
      if (acc >= 170 || i === pts.length - 1) { const p = pts[i].clone(); p.y = this.H.groundY(p.x, p.z); if (!isFinite(p.y)) p.y = 0; cps.push(p); rad.push(Math.max(7, hws[i] + 4)); acc = 0; }
    }
    // a too-short last gap reads as a double checkpoint
    if (cps.length > 2 && cps[cps.length - 1].distanceTo(cps[cps.length - 2]) < 60) { cps.splice(cps.length - 2, 1); rad.splice(rad.length - 2, 1); }
    return { cps, rad, len: total };
  }

  private startMark(rc: Race) {
    const g = new THREE.Group(); g.position.copy(rc.start);
    const ring = new THREE.Mesh(new THREE.RingGeometry(4.2, 5, 48), new THREE.MeshBasicMaterial({ color: PINK, transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.12; g.add(ring);
    // chequered flag banner on two poles over the road
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 64; const x = cv.getContext('2d')!;
    for (let i = 0; i < 16; i++) for (let j = 0; j < 4; j++) { x.fillStyle = (i + j) % 2 ? '#111' : '#f4f4f4'; x.fillRect(i * 16, j * 16, 16, 16); }
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    const ban = new THREE.Mesh(new THREE.PlaneGeometry(9, 1.2), new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide })); ban.position.y = 4.6; g.add(ban);
    const poleM = new THREE.MeshStandardMaterial({ color: 0xdddddd, metalness: 0.6, roughness: 0.4 });
    for (const s of [-4.6, 4.6]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 5.2, 8), poleM); p.position.set(s, 2.6, 0); g.add(p); }
    g.rotation.y = rc.dir;
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.2, 22, 40, 1, true), new THREE.MeshBasicMaterial({ color: PINK, transparent: true, opacity: 0.07, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
    beam.position.y = 11; g.add(beam);
    this.H.scene.add(g); return g;
  }

  // ------------------------------------------------------------------ play
  get active() { return this.stage !== 'idle'; }

  update(dt: number) {
    const H = this.H; const c = H.car();
    if (this.stage === 'idle') {
      if (!c) { this.still = 0; return; }
      for (const rc of this.races) {
        const d = Math.hypot(c.pos.x - rc.start.x, c.pos.z - rc.start.z); if (d > 6) continue;
        const best = this.best[rc.key];
        if (Math.abs(c.speed) > 1.5) { H.help(`${rc.name}: stop on the ring to start (${(rc.len / 1000).toFixed(1)} km${best ? ', your best ' + fmt(best) : ''})`); this.still = 0; return; }
        this.still += dt; if (this.still > 0.7) this.begin(rc);
        return;
      }
      this.still = 0; return;
    }
    const rc = this.cur!;
    if (!c || c.dead) { this.end(c?.dead ? 'Race over: your car is wrecked.' : 'Race abandoned.'); return; }
    if (this.stage === 'count') {
      this.count -= dt; const n = Math.ceil(this.count);
      if (n !== this.lastBeep && n > 0) { this.lastBeep = n; H.big(String(n), 'race'); H.beep(false); }
      if (this.count <= 0) { this.stage = 'run'; this.T = 0; this.cpT = 0; H.big('GO!', 'race'); H.beep(true); setTimeout(() => { if (this.stage === 'run') H.big(null); }, 900); }
      return;
    }
    this.T += dt; this.cpT += dt;
    const p = rc.cps[this.next];
    const d = Math.hypot(c.pos.x - p.x, c.pos.z - p.z);
    if (d < rc.rad[this.next] && Math.abs(c.pos.y - p.y) < 8) {
      this.next++; this.cpT = 0;
      if (this.next >= rc.cps.length) { this.finish(); return; }
      H.beep(this.next === rc.cps.length - 1); this.show();
    }
    if (this.cpT > 90) { this.end('Race over: you lost the route.'); return; }
    (this.beam.material as THREE.MeshBasicMaterial).opacity = 0.22 + 0.08 * Math.sin(this.T * 5);
    const best = this.best[rc.key];
    H.help(`${rc.name} · checkpoint ${this.next + 1}/${rc.cps.length} · ${fmt(this.T)}${best ? ' · best ' + fmt(best) : ''} · get out of the car to quit`);
  }

  private begin(rc: Race) {
    this.cur = rc; this.next = 0; this.stage = 'count'; this.count = 3; this.lastBeep = -1; this.still = 0;
    for (const m of this.startMarks) m.visible = false;
    this.show();
    const [g, s, b] = this.medals(rc);
    this.H.toast(`${rc.name}: ${rc.cps.length} checkpoints, ${(rc.len / 1000).toFixed(1)} km. Gold ${fmt(g)}, silver ${fmt(s)}, bronze ${fmt(b)}.`, 'radio');
  }

  /** gold, silver and bronze times for a race */
  medals(rc: Race) { return [rc.len / 21, rc.len / 17, rc.len / 13.5]; }

  private show() {
    const rc = this.cur!; const p = rc.cps[this.next]; const last = this.next === rc.cps.length - 1; const r = rc.rad[this.next];
    (this.beam.material as THREE.MeshBasicMaterial).color.set(last ? 0xffffff : PINK); (this.core.material as THREE.MeshBasicMaterial).color.set(last ? 0xffffff : PINK); (this.ring.material as THREE.MeshBasicMaterial).color.set(last ? 0xffffff : PINK);
    this.beam.scale.set(r * 0.55, 1, r * 0.55); this.beam.position.set(p.x, p.y + 40, p.z); this.beam.visible = true;
    this.ring.scale.setScalar(r); this.ring.position.set(p.x, p.y + 0.15, p.z); this.ring.visible = true;
    const q = rc.cps[this.next + 1];
    if (q) { this.ghost.scale.set(rc.rad[this.next + 1] * 0.45, 1, rc.rad[this.next + 1] * 0.45); this.ghost.position.set(q.x, q.y + 9, q.z); this.ghost.visible = true; } else this.ghost.visible = false;
  }

  private finish() {
    const rc = this.cur!; const t = this.T; const [g, s, b] = this.medals(rc);
    const medal = t <= g ? 'GOLD' : t <= s ? 'SILVER' : t <= b ? 'BRONZE' : '';
    let pay = medal === 'GOLD' ? 600 : medal === 'SILVER' ? 350 : medal === 'BRONZE' ? 200 : 60;
    const prev = this.best[rc.key]; const record = !prev || t < prev;
    if (record) { if (prev) pay += 100; this.best[rc.key] = t; try { localStorage.setItem('gtb.races', JSON.stringify(this.best)); } catch { /* private mode */ } }
    this.H.big(medal ? `${medal} ${fmt(t)}` : `FINISHED ${fmt(t)}`, 'race'); setTimeout(() => this.H.big(null), 3500);
    this.H.pay(pay); this.H.cash();
    this.H.toast(`${rc.name} finished in ${fmt(t)}${medal ? ' for ' + medal.toLowerCase() : ''}: +$${pay}${record && prev ? ' (new record, was ' + fmt(prev) + ')' : ''}.`, 'good');
    this.stage = 'idle'; this.cur = null; this.hide();
  }

  end(msg: string) { if (!this.active) return; this.H.toast(msg, 'bad'); this.H.big(null); this.stage = 'idle'; this.cur = null; this.hide(); }
  private hide() { this.beam.visible = this.ring.visible = this.ghost.visible = false; for (const m of this.startMarks) m.visible = true; this.H.help(''); }

  /** map blips: race starts when idle, the next two checkpoints while racing */
  blips() {
    if (this.stage === 'idle') return this.races.map((r) => ({ x: r.start.x, z: r.start.z, label: r.name, next: false }));
    const rc = this.cur!; const out = [{ x: rc.cps[this.next].x, z: rc.cps[this.next].z, label: this.next === rc.cps.length - 1 ? 'Finish' : `Checkpoint ${this.next + 1}`, next: true }];
    const q = rc.cps[this.next + 1]; if (q) out.push({ x: q.x, z: q.z, label: '', next: false });
    return out;
  }
}
