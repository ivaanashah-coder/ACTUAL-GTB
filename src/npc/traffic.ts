// Moving traffic. Each car is a real physics car (the same Vehicle the player drives) steered by a
// simple driver: it follows its lane along the street graph, slows for corners, brakes for cars,
// people and the player ahead, picks a new street at each junction and keeps to one-way streets.
// Pull up next to one and press F to drag the driver out and take it.
import * as THREE from 'three';
import { Physics, G, groups } from '../physics/physics';
import type { Vehicle, DriveInput } from '../vehicles/vehicle';
import type { Roads, Edge } from './roads';

export interface TrafficHost {
  phys: Physics; roads: Roads; camera: THREE.Camera;
  makeCar(type: string, x: number, z: number, rot: number): Vehicle | null;
  removeCar(v: Vehicle): void;
  /** people standing in the road ahead make drivers stop */
  people(): Iterable<{ x: number; z: number }>;
  driverFigure(cop?: boolean, bike?: boolean): THREE.Object3D;
  insideBuilding(x: number, z: number): boolean;
}

interface Driver {
  v: Vehicle; edge: number; u: number; dir: 1 | -1; next: { edge: number; dir: 1 | -1 } | null;
  cruise: number; stuckT: number; panicT: number; hp: number; inp: DriveInput; seed: number; waitT: number; dbg?: number[]; fig: THREE.Object3D; revT: number; tries: number; passT: number; blockT: number;
  /** a police cruiser in a chase; `out` once its officers got out on foot */
  cop?: boolean; out?: boolean; hpSeen?: number; losT?: number; los?: boolean;
}

const TYPES = ['taxi', 'taxi', 'sedan', 'sedan', 'hatch', 'hatch', 'wagon', 'hybrid', 'hybrid', 'suv', 'suv', 'pickup', 'share', 'antique', 'roadster', 'sports', 'muscle', 'bike', 'bike', 'ambulance', 'firetruck'];
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();
const drivable = (e: Edge) => e.cls >= 1 && e.hw >= 2.2 && e.len > 3;

export type { Driver };
export class Traffic {
  list: Driver[] = []; max = 16; private spawnT = 0; private time = 0;
  /** where the police are heading (the player, or where they were last seen) and whether to ram */
  chase: { at: THREE.Vector3; ram: boolean; foot: boolean } | null = null;
  private field = new Map<number, number>(); private fieldT = 0; goalEdge = -1;
  constructor(private H: TrafficHost) {}

  setQuality(q: string) { this.max = q === 'low' ? 8 : q === 'medium' ? 14 : q === 'high' ? 20 : 26; }
  driverOf(v: Vehicle) { return this.list.find((d) => d.v === v) ?? null; }
  /** the player took this car: it is no longer traffic */
  release(v: Vehicle) { const i = this.list.findIndex((d) => d.v === v); if (i >= 0) { const d = this.list[i]; d.fig.parent?.remove(d.fig); this.list.splice(i, 1); v.auto = null; } }
  /** put a driver in the seat, the same way the player sits */
  private seat(v: Vehicle, cop = false) { const f = this.H.driverFigure(cop, !!v.bike); const s = v.M.seat; f.position.set(s.x, s.y - 0.75, s.z); f.rotation.set(0, Math.PI / 2, 0); (v.bike ? v.bike.root : v.chassis).add(f); return f; }

  private laneOff(e: Edge) {
    if (e.oneway) return e.lanes >= 2 ? Math.min(e.hw * 0.4, 2.2) : 0;
    return Math.max(1.1, Math.min(e.hw * 0.5, 3.6));
  }
  private cruiseFor(e: Edge) { return e.cls >= 3 ? 14 : e.cls === 2 ? 12 : 9.5; }

  private pickNext(edge: number, dir: 1 | -1, cop = false): { edge: number; dir: 1 | -1 } | null {
    const R = this.H.roads; const e = R.edges[edge]; const node = dir > 0 ? e.b : e.a;
    if (cop && this.chase && this.field.size) {
      let best: { edge: number; dir: 1 | -1 } | null = null, bd = Infinity;
      for (const ni of R.nodeEdges.get(node) ?? []) {
        if (ni === edge) continue; const n = R.edges[ni]; if (!drivable(n)) continue; const nd: 1 | -1 = n.a === node ? 1 : -1;
        const d = (this.field.get(nd > 0 ? n.b : n.a) ?? Infinity) + n.len; if (d < bd) { bd = d; best = { edge: ni, dir: nd }; }
      }
      if (best) return best;
    }
    R.at(edge, dir > 0 ? e.len : 0, dir, 0, _a); const hIn = R.at(edge, dir > 0 ? e.len - 1 : 1, dir, 0, _b);
    const opts: { edge: number; dir: 1 | -1; w: number }[] = [];
    for (const ni of R.nodeEdges.get(node) ?? []) {
      if (ni === edge) continue; const n = R.edges[ni]; if (!drivable(n)) continue;
      const nd: 1 | -1 = n.a === node ? 1 : -1; if (n.oneway && nd < 0) continue;
      const h = R.at(ni, nd > 0 ? 1.5 : n.len - 1.5, nd, 0, _c); let d = h - hIn; d = Math.atan2(Math.sin(d), Math.cos(d));
      opts.push({ edge: ni, dir: nd, w: 0.35 + Math.max(0, Math.cos(d)) * 1.5 + (n.cls >= e.cls ? 0.3 : 0) });
    }
    if (!opts.length) return e.oneway ? null : { edge, dir: (dir > 0 ? -1 : 1) as 1 | -1 };
    let t = Math.random() * opts.reduce((s, o) => s + o.w, 0);
    for (const o of opts) { t -= o.w; if (t <= 0) return { edge: o.edge, dir: o.dir }; }
    return opts[0];
  }

  private spawn(fx: number, fz: number, byCam: boolean, cop = false, type?: string): Driver | null {
    const R = this.H.roads;
    for (let tries = 0; tries < 10; tries++) {
      const a = Math.random() * Math.PI * 2, r = 70 + Math.random() * 150;
      const cand = R.near(fx + Math.cos(a) * r, fz + Math.sin(a) * r).filter((i) => drivable(R.edges[i]) && R.edges[i].len > 25);
      if (!cand.length) continue;
      const ei = cand[Math.floor(Math.random() * cand.length)]; const e = R.edges[ei];
      const u = 8 + Math.random() * (e.len - 16);
      let dir: 1 | -1 = e.oneway ? 1 : Math.random() < 0.5 ? 1 : -1;
      if (cop && this.field.size) { const fa = this.field.get(e.a) ?? Infinity, fb = this.field.get(e.b) ?? Infinity; if (fa === Infinity && fb === Infinity) continue; dir = fb + (e.len - u) <= fa + u ? 1 : -1; }
      const yaw = R.at(ei, u, dir, this.laneOff(e), _a);
      const d = Math.hypot(_a.x - fx, _a.z - fz); if (d < 60) continue;
      if (byCam && d < 140) { _b.set(_a.x, 1, _a.z); _b.y = this.H.camera.position.y - 2; const c = _b.clone().project(this.H.camera); if (c.z < 1 && Math.abs(c.x) < 1.2 && Math.abs(c.y) < 1.2) continue; }
      if (this.H.insideBuilding(_a.x, _a.z)) continue;
      // keep a gap to other traffic
      if (this.list.some((o) => { const p = o.v.pos(); return (p.x - _a.x) ** 2 + (p.z - _a.z) ** 2 < 144; })) continue;
      // heading: the car's nose is its local +x; atan2(dx, dz) is the travel direction
      const rot = yaw - Math.PI / 2;
      const v = this.H.makeCar(cop ? 'police' : type ?? TYPES[Math.floor(Math.random() * TYPES.length)], _a.x, _a.z, rot); if (!v) return null;
      const sp = this.cruiseFor(e) * 0.7; v.body.setLinvel({ x: Math.sin(yaw) * sp, y: 0, z: Math.cos(yaw) * sp }, true);
      const drv: Driver = { v, edge: ei, u, dir, next: null, cruise: this.cruiseFor(e) * (0.85 + Math.random() * 0.25), stuckT: 0, panicT: 0, hp: v.health,
        inp: { throttle: 0, brake: 0, steer: 0, handbrake: false, nitro: false }, seed: Math.random(), waitT: 0, fig: this.seat(v, cop), revT: 0, tries: 0, passT: 0, blockT: 0 };
      if (cop) { drv.cop = true; drv.cruise = 19; drv.hpSeen = v.health; v.siren = true; v.lightsOn = true; }
      drv.next = this.pickNext(ei, dir, cop); v.auto = drv.inp; this.list.push(drv); return drv;
    }
    return null;
  }

  /** a police cruiser joins the chase, somewhere out of sight around `at` */
  spawnCop(at: THREE.Vector3) { if (this.chase && !this.field.size) { this.buildField(this.chase.at); this.fieldT = 1.5; } return this.spawn(at.x, at.z, true, true); }
  cops() { return this.list.filter((d) => d.cop); }
  /** a car of a given kind joins the traffic somewhere out of sight around `at` */
  spawnType(type: string, at: THREE.Vector3) { const d = this.spawn(at.x, at.z, true, false, type); if (d) d.cruise *= 0.85; return d; }
  /** officers get out: the cruiser stops where it is with its lights going */
  park(d: Driver) { d.out = true; d.fig.parent?.remove(d.fig); d.inp.throttle = 0; d.inp.brake = 0; d.inp.handbrake = true; d.inp.steer = 0; }
  /** the chase is over: cruisers with drivers go back to patrolling; empty ones stay where they are, free to take */
  endChase() {
    this.chase = null; this.field.clear();
    for (const d of [...this.list]) if (d.cop) {
      d.v.siren = false;
      if (d.out) { const i = this.list.indexOf(d); this.list.splice(i, 1); d.v.auto = null; }
      else { d.cop = false; d.cruise = this.cruiseFor(this.H.roads.edges[d.edge]); }
    }
  }
  /** shortest road distance from every junction within ~1.6 km to the chase point (Dijkstra) */
  private buildField(at: THREE.Vector3) {
    const R = this.H.roads; const n = R.nearest(at.x, at.z, drivable); this.field.clear(); this.goalEdge = -1; if (!n) return; this.goalEdge = n.edge;
    const e0 = R.edges[n.edge]; const heap: [number, number][] = [];
    const push = (node: number, d: number) => { const o = this.field.get(node); if (o !== undefined && o <= d) return; this.field.set(node, d); heap.push([d, node]); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
    const pop = () => { const top = heap[0]; const last = heap.pop()!; if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = i * 2 + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
    push(e0.a, n.u); push(e0.b, e0.len - n.u);
    while (heap.length) {
      const [d, node] = pop(); if (d > (this.field.get(node) ?? Infinity) || d > 1600) continue;
      for (const ei of R.nodeEdges.get(node) ?? []) { const e = R.edges[ei]; if (!drivable(e)) continue; push(e.a === node ? e.b : e.a, d + e.len); }
    }
  }

  /** where along the current edge the car is now */
  private track(d: Driver) {
    const e = this.H.roads.edges[d.edge]; const p = d.v.body.translation(); const P = e.pts; let bu = d.u, bd = Infinity;
    for (let k = 2; k < P.length; k += 2) {
      const ax = P[k - 2], az = P[k - 1], vx = P[k] - ax, vz = P[k + 1] - az; const L2 = vx * vx + vz * vz || 1;
      const t = Math.max(0, Math.min(1, ((p.x - ax) * vx + (p.z - az) * vz) / L2)); const dd = (ax + vx * t - p.x) ** 2 + (az + vz * t - p.z) ** 2;
      if (dd < bd) { bd = dd; bu = e.cum[k / 2 - 1] + Math.sqrt(L2) * t; }
    }
    d.u = bu; return bd;
  }

  /** the point `L` metres ahead along the route, in the driver's lane */
  private ahead(d: Driver, L: number, out: THREE.Vector3) {
    const R = this.H.roads; const e = R.edges[d.edge]; const rem = d.dir > 0 ? e.len - d.u : d.u;
    if (L <= rem || !d.next) return R.at(d.edge, d.u + d.dir * L, d.dir, this.laneOff(e) - (d.passT > 0 ? d.v.T.W + 1.2 : 0), out);
    const n = R.edges[d.next.edge]; const s = L - rem;
    return R.at(d.next.edge, d.next.dir > 0 ? s : n.len - s, d.next.dir, this.laneOff(n) - (d.passT > 0 ? d.v.T.W + 1.2 : 0), out);
  }

  update(dt: number, focus: THREE.Vector3, playerCar: Vehicle | null) {
    this.time += dt; const R = this.H.roads; if (!R.edges.length) return;
    this.spawnT -= dt;
    if (this.spawnT <= 0 && this.list.filter((d) => !d.cop).length < this.max) { this.spawnT = 0.25; this.spawn(focus.x, focus.z, this.time > 4); }
    const people = [...this.H.people()];
    this.fieldT -= dt;
    if (this.chase && this.fieldT <= 0) {
      this.fieldT = 1.5; this.buildField(this.chase.at);
      for (const d of this.list) if (d.cop && !d.out) {
        d.next = this.pickNext(d.edge, d.dir, true);
      }
    }
    for (const d of [...this.list]) {
      const v = d.v; const p = v.body.translation(); const dist = Math.hypot(p.x - focus.x, p.z - focus.z);
      if (v === playerCar) { this.release(v); continue; }
      if (dist > (d.cop ? 420 : 300) || v.dead && dist > 120) { this.remove(d); continue; }
      if (d.out) continue;
      if (v.dead) { d.inp.throttle = 0; d.inp.brake = 0; d.inp.handbrake = true; continue; }
      const off2 = this.track(d);
      // lost the road (pushed off, crashed into a yard): find the nearest street again
      if (off2 > 100) { const n = R.nearest(p.x, p.z, drivable); if (n) { d.edge = n.edge; d.u = n.u; const e = R.edges[n.edge]; d.dir = e.oneway ? 1 : (R.at(n.edge, n.u, 1, 0, _a), Math.cos(R.at(n.edge, n.u, 1, 0, _a) - this.heading(v)) >= 0 ? 1 : -1); d.next = this.pickNext(d.edge, d.dir); } }
      const e = R.edges[d.edge];
      if ((d.dir > 0 ? e.len - d.u : d.u) < 1.2) {
        if (d.next) { d.edge = d.next.edge; d.dir = d.next.dir; d.u = d.dir > 0 ? 0 : R.edges[d.edge].len; d.next = this.pickNext(d.edge, d.dir, !!d.cop); }
      }
      const sp = v.speed();
      // hit or shot at: drive off fast for a while
      if (v.health < d.hp - 1 && !d.cop) { d.panicT = 8; d.hp = v.health; }
      d.panicT -= dt;
      // steering toward a point ahead in the lane
      const L = 5 + Math.max(0, sp) * 0.55;
      const C = d.cop ? this.chase : null; const cd = C ? Math.hypot(C.at.x - p.x, C.at.z - p.z) : Infinity;
      // close, or on the street nearest the target with a clear view: leave the road and go straight at it
      if (C && cd < 110) { d.losT = (d.losT ?? 0) - dt; if (d.losT <= 0) { d.losT = 0.4; _b.set(C.at.x - p.x, 0, C.at.z - p.z).normalize(); d.los = !this.H.phys.ray({ x: p.x, y: p.y + 0.6, z: p.z }, _b, Math.max(0, cd - 2), groups(G.VEH, G.WORLD), v.body); } } else d.los = false;
      const direct = !!C && (cd < 38 || (d.los === true && cd < 90 && (d.edge === this.goalEdge || d.next?.edge === this.goalEdge || cd < 60)));
      if (direct) _a.set(C!.at.x, 0, C!.at.z); else this.ahead(d, L, _a);
      const yaw = v.yaw(); const fx = Math.cos(yaw), fz = -Math.sin(yaw);
      const dx = _a.x - p.x, dz = _a.z - p.z; const lon = dx * fx + dz * fz, left = dx * fz - dz * fx;
      const ang = Math.atan2(left, Math.max(0.1, lon));
      d.inp.steer = Math.max(-1, Math.min(1, ang * 2.1));
      // target speed: slower into corners
      let tgt = d.cruise * (d.panicT > 0 ? 1.6 : 1);
      const h0 = this.ahead(d, 2, _b), h1 = this.ahead(d, 6 + Math.max(0, sp) * 1.4, _c); let turn = h1 - h0; turn = Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn)));
      tgt *= Math.max(0.32, 1 - turn / 1.5);
      if (Math.abs(ang) > 0.5) tgt = Math.min(tgt, direct ? 7 : 5);
      // a chase: ram a car, pull up a few metres short of someone on foot
      if (direct) tgt = C!.foot ? Math.min(tgt, Math.max(0, (cd - 7) * 0.9)) : Math.max(tgt, C!.ram ? 20 : 10);
      // obstacles ahead: cars, the player, people in the road
      const look = 4 + Math.max(0, sp) * 1.3; const hl = v.T.L / 2;
      const hit = this.H.phys.ray({ x: p.x + fx * (hl + 0.2), y: p.y + 0.4, z: p.z + fz * (hl + 0.2) }, { x: fx, y: 0, z: fz }, look, groups(G.VEH, G.VEH | G.PLAYER | G.PROP), v.body);
      let gap = hit ? hit.t : Infinity;
      for (const q of people) { const qx = q.x - p.x, qz = q.z - p.z; const l = qx * fx + qz * fz - hl; if (l < 0 || l > look) continue; const s = Math.abs(qx * fz - qz * fx); if (s < v.T.W / 2 + 0.8) gap = Math.min(gap, l); }
      if (gap < Infinity && d.panicT <= 0 && !(direct && !C!.foot && gap > cd - 6)) tgt = Math.min(tgt, Math.max(0, (gap - 2.2) * 0.9));
      // speed control
      const err = tgt - sp;
      d.inp.throttle = err > 0.3 ? Math.min(1, err * 0.35 + 0.2) : 0;
      d.inp.brake = sp > 1 && err < -1 ? Math.min(1, -err * 0.3) : 0;
      d.inp.handbrake = tgt < 0.3 && sp < 1.2;
      // a stopped car or a parked one in the lane: after a few seconds, pull out and go round it
      const blockedByCar = hit && gap < 8 && sp < 1.5 && d.panicT <= 0;
      if (blockedByCar) d.blockT += dt; else d.blockT = Math.max(0, d.blockT - dt * 0.5);
      if (d.blockT > 3.5 && d.passT <= 0) { d.passT = 5; d.blockT = 0; }
      d.passT -= dt;
      // wedged against a wall, a tree or a kerb: back up with the wheels turned the other way, then try again
      if (d.revT > 0) {
        d.revT -= dt; d.inp.throttle = 0; d.inp.brake = 1; d.inp.handbrake = false; d.inp.steer = -Math.sign(ang || 1) * 0.8;
        continue;
      }
      if (sp < 0.5 && tgt > 2) d.stuckT += dt; else d.stuckT = Math.max(0, d.stuckT - dt);
      if (d.stuckT > 2.5) { d.stuckT = 0; d.tries++; d.revT = 1.4; }
      if (sp > 4) d.tries = 0;
      // still stuck after several tries: tow it away quietly when nobody is watching
      if ((d.tries >= 4 || d.blockT > 40) && dist > (d.cop ? 90 : 50)) { this.remove(d); continue; }
    }
  }
  private heading(v: Vehicle) { const y = v.yaw(); return Math.atan2(Math.cos(y), -Math.sin(y)); }
  private remove(d: Driver) { this.release(d.v); this.H.removeCar(d.v); }
}
