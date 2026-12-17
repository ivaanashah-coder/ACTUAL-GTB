// A limp body: fifteen points (pelvis, chest, head, shoulders, elbows, wrists, hips, knees, ankles) joined
// by sticks, moved by gravity and the hit that knocked the person down, bouncing and sliding on the
// ground. Each frame the points pose the person's skeleton, so a body hit by a car tumbles over, arms
// and legs flopping, and comes to rest however it lands.
import * as THREE from 'three';
import type { Avatar } from '../player/avatar';

const N = 15;
const PEL = 0, CHE = 1, HEA = 2, SHL = 3, ELL = 4, HAL = 5, SHR = 6, ELR = 7, HAR = 8, HIL = 9, KNL = 10, FTL = 11, HIR = 12, KNR = 13, FTR = 14;
const RAD = [0.12, 0.13, 0.11, 0.07, 0.05, 0.05, 0.07, 0.05, 0.05, 0.08, 0.06, 0.05, 0.08, 0.06, 0.05];
/** sticks: [a, b, stiffness]; the trunk is braced so it keeps its shape */
const STICKS: [number, number, number][] = [
  [PEL, CHE, 1], [PEL, HIL, 1], [PEL, HIR, 1], [HIL, HIR, 1], [CHE, SHL, 1], [CHE, SHR, 1], [SHL, SHR, 1],
  [SHL, HIL, 1], [SHR, HIR, 1], [SHL, HIR, 0.6], [SHR, HIL, 0.6], [CHE, HIL, 0.8], [CHE, HIR, 0.8],
  [CHE, HEA, 1], [SHL, HEA, 0.5], [SHR, HEA, 0.5],
  [SHL, ELL, 1], [ELL, HAL, 1], [SHR, ELR, 1], [ELR, HAR, 1],
  [HIL, KNL, 1], [KNL, FTL, 1], [HIR, KNR, 1], [KNR, FTR, 1],
];
/** pairs that must not come closer than a share of their rest distance (limbs can't fold through themselves) */
const MINS: [number, number, number][] = [[SHL, HAL, 0.35], [SHR, HAR, 0.35], [HIL, FTL, 0.45], [HIR, FTR, 0.45], [HEA, PEL, 0.85], [FTL, FTR, 0.2], [KNL, KNR, 0.3], [HAL, HEA, 0.5], [HAR, HEA, 0.5]];

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3(), _f = new THREE.Vector3();
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _qi = new THREE.Quaternion();
const QH = new THREE.Quaternion(), QC = new THREE.Quaternion(), QN = new THREE.Quaternion(), QU = new THREE.Quaternion(), QL = new THREE.Quaternion();

export interface RagHost {
  ground(x: number, z: number): number;
  /** true when a straight move from a to b runs into a wall */
  blocked(a: THREE.Vector3, b: THREE.Vector3): boolean;
}

export class Ragdoll {
  p = new Float32Array(N * 3); o = new Float32Array(N * 3); private len: number[] = []; private min: number[] = [];
  t = 0; still = 0; asleep = false; private gy = new Float32Array(N); private gyT = 0;

  /** start from the skeleton's current pose, moving with velocity `v` (lower body `legs` times as fast, for a car hitting the shins) */
  constructor(av: Avatar, root: THREE.Object3D, v: THREE.Vector3, legs = 1, spin = 0) {
    root.updateMatrixWorld(true);
    const J = [av.hips, av.neck, av.head, av.armL, av.foreL, av.wristL, av.armR, av.foreR, av.wristR, av.legL, av.shinL, av.footL, av.legR, av.shinR, av.footR];
    for (let i = 0; i < N; i++) { J[i].getWorldPosition(_a); if (i === HEA) _a.y += 0.08; this.p[i * 3] = _a.x; this.p[i * 3 + 1] = _a.y; this.p[i * 3 + 2] = _a.z; }
    for (const [a, b] of STICKS) this.len.push(this.dist(a, b));
    for (const [a, b, k] of MINS) this.min.push(this.dist(a, b) * k);
    // the body's facing, to tip it about its own side axis when it spins
    _x.set(this.p[HIL * 3] - this.p[HIR * 3], 0, this.p[HIL * 3 + 2] - this.p[HIR * 3 + 2]).normalize();
    const dt = 1 / 60;
    for (let i = 0; i < N; i++) {
      const low = i >= HIL ? legs : i === PEL ? (1 + legs) / 2 : 1;
      const h = this.p[i * 3 + 1] - this.p[PEL * 3 + 1]; // above the pelvis: tips the opposite way to below
      const vx = v.x * low + (Math.random() - 0.5) * 0.6, vy = v.y * (0.8 + 0.4 * Math.random()) + spin * h * 0.5, vz = v.z * low + (Math.random() - 0.5) * 0.6;
      this.o[i * 3] = this.p[i * 3] - vx * dt; this.o[i * 3 + 1] = this.p[i * 3 + 1] - vy * dt; this.o[i * 3 + 2] = this.p[i * 3 + 2] - vz * dt;
    }
  }
  private dist(a: number, b: number) { const P = this.p; return Math.hypot(P[a * 3] - P[b * 3], P[a * 3 + 1] - P[b * 3 + 1], P[a * 3 + 2] - P[b * 3 + 2]); }
  pelvis(out: THREE.Vector3) { return out.set(this.p[0], this.p[1], this.p[2]); }
  /** shove the body (a car running into it, a blast): adds velocity `v` to points within `r` of `at` */
  push(at: THREE.Vector3, r: number, v: THREE.Vector3) {
    const P = this.p, O = this.o, dt = 1 / 60;
    const vl = Math.hypot(v.x, v.z); if (vl < 1e-3) return;
    const ux = v.x / vl, uz = v.z / vl;
    for (let i = 0; i < N; i++) {
      const d = Math.hypot(P[i * 3] - at.x, P[i * 3 + 2] - at.z); if (d > r) continue;
      // bring the point up to the pusher's speed along its direction, never past it, so a body isn't shoved faster and faster
      const cur = ((P[i * 3] - O[i * 3]) * ux + (P[i * 3 + 2] - O[i * 3 + 2]) * uz) / dt; const add = vl - cur; if (add <= 0) continue;
      const k = (1 - d / r * 0.5) * add / vl;
      O[i * 3] -= v.x * dt * k; O[i * 3 + 2] -= v.z * dt * k; if (P[i * 3 + 1] - O[i * 3 + 1] < v.y * dt) O[i * 3 + 1] -= v.y * dt * k;
    }
    this.asleep = false; this.still = 0;
  }

  step(dt: number, H: RagHost) {
    if (this.asleep) return;
    this.t += dt; const P = this.p, O = this.o;
    // ground heights change slowly under a body: look them up a few times a second
    this.gyT -= dt; if (this.gyT <= 0) { this.gyT = 0.12; for (let i = 0; i < N; i++) this.gy[i] = H.ground(P[i * 3], P[i * 3 + 2]); }
    const sub = dt > 1 / 50 ? 2 : 1; const h = dt / sub; let moved = 0;
    _a.set(P[0], P[1], P[2]);
    for (let s = 0; s < sub; s++) {
      for (let i = 0; i < N; i++) {
        const k = i * 3; const x = P[k], y = P[k + 1], z = P[k + 2];
        const damp = 0.995;
        P[k] += (x - O[k]) * damp; P[k + 1] += (y - O[k + 1]) * damp - 9.8 * h * h; P[k + 2] += (z - O[k + 2]) * damp;
        O[k] = x; O[k + 1] = y; O[k + 2] = z;
      }
      for (let it = 0; it < 6; it++) {
        for (let j = 0; j < STICKS.length; j++) { const [a, b, st] = STICKS[j]; this.solve(a, b, this.len[j], st, false); }
        for (let j = 0; j < MINS.length; j++) { const [a, b] = MINS[j]; this.solve(a, b, this.min[j], 1, true); }
        this.hinges();
        // the ground: points rest on it and slide with friction
        for (let i = 0; i < N; i++) {
          const k = i * 3; const g = this.gy[i] + RAD[i];
          if (P[k + 1] < g) {
            const pen = g - P[k + 1]; P[k + 1] = g;
            // bounce a little off hard landings, and drag along the ground
            const vy = P[k + 1] - pen - O[k + 1]; if (vy < -0.06) O[k + 1] = P[k + 1] + vy * 0.25; else O[k + 1] = P[k + 1];
            O[k] += (P[k] - O[k]) * 0.35; O[k + 2] += (P[k + 2] - O[k + 2]) * 0.35;
          }
        }
      }
    }
    // walls: if the body's centre would pass into a building, cancel the sideways move for the whole body
    _b.set(P[0], P[1], P[2]);
    if ((_b.x - _a.x) ** 2 + (_b.z - _a.z) ** 2 > 1e-6 && H.blocked(_a, _b)) {
      const dx = _b.x - _a.x, dz = _b.z - _a.z; for (let i = 0; i < N; i++) { P[i * 3] -= dx; P[i * 3 + 2] -= dz; O[i * 3] = P[i * 3]; O[i * 3 + 2] = P[i * 3 + 2]; }
    }
    for (let i = 0; i < N * 3; i++) moved = Math.max(moved, Math.abs(P[i] - O[i]));
    if (moved < 0.004 * (dt * 60)) { this.still += dt; if (this.still > 0.8 && this.t > 1.5) this.asleep = true; } else this.still = 0;
    if (this.t > 9) this.asleep = true;
  }

  private solve(a: number, b: number, L: number, st: number, onlyMin: boolean) {
    const P = this.p; const ka = a * 3, kb = b * 3;
    const dx = P[kb] - P[ka], dy = P[kb + 1] - P[ka + 1], dz = P[kb + 2] - P[ka + 2]; const d = Math.hypot(dx, dy, dz) || 1e-6;
    if (onlyMin && d >= L) return;
    const f = ((d - L) / d) * 0.5 * st;
    P[ka] += dx * f; P[ka + 1] += dy * f; P[ka + 2] += dz * f; P[kb] -= dx * f; P[kb + 1] -= dy * f; P[kb + 2] -= dz * f;
  }

  /** knees only bend backwards and elbows only forwards: a joint pointing the wrong way is pushed back through the line */
  private hinges() {
    const P = this.p;
    this.frame(_x, _y, _z); // _z: body forward
    for (const [a, m, b, sgn] of [[HIL, KNL, FTL, 1], [HIR, KNR, FTR, 1], [SHL, ELL, HAL, -1], [SHR, ELR, HAR, -1]] as const) {
      _a.set(P[a * 3], P[a * 3 + 1], P[a * 3 + 2]); _b.set(P[b * 3], P[b * 3 + 1], P[b * 3 + 2]); _c.set(P[m * 3], P[m * 3 + 1], P[m * 3 + 2]);
      _f.subVectors(_b, _a); const L2 = _f.lengthSq() || 1e-6; const t = ((_c.x - _a.x) * _f.x + (_c.y - _a.y) * _f.y + (_c.z - _a.z) * _f.z) / L2;
      const off = _c.sub(_a.addScaledVector(_f, t)); const s = off.dot(_z) * sgn;
      if (s < 0) { const k = m * 3; P[k] -= _z.x * s * sgn * 1.2; P[k + 1] -= _z.y * s * sgn * 1.2; P[k + 2] -= _z.z * s * sgn * 1.2; }
    }
  }
  /** the trunk's axes from the points: x to the left, y up the spine, z forward */
  private frame(x: THREE.Vector3, y: THREE.Vector3, z: THREE.Vector3) {
    const P = this.p;
    y.set(P[CHE * 3] - P[PEL * 3], P[CHE * 3 + 1] - P[PEL * 3 + 1], P[CHE * 3 + 2] - P[PEL * 3 + 2]).normalize();
    x.set(P[HIL * 3] - P[HIR * 3] + P[SHL * 3] - P[SHR * 3], P[HIL * 3 + 1] - P[HIR * 3 + 1] + P[SHL * 3 + 1] - P[SHR * 3 + 1], P[HIL * 3 + 2] - P[HIR * 3 + 2] + P[SHL * 3 + 2] - P[SHR * 3 + 2]);
    x.addScaledVector(y, -x.dot(y)).normalize(); z.crossVectors(x, y);
  }
  /** a rotation whose -y runs from point a to point b, turned about that line to face the body's left `left` */
  private limb(a: number, b: number, left: THREE.Vector3, out: THREE.Quaternion) {
    const P = this.p; _y.set(P[a * 3] - P[b * 3], P[a * 3 + 1] - P[b * 3 + 1], P[a * 3 + 2] - P[b * 3 + 2]).normalize();
    _x.copy(left).addScaledVector(_y, -left.dot(_y)); if (_x.lengthSq() < 1e-6) _x.set(1, 0, 0).addScaledVector(_y, -_y.x); _x.normalize(); _z.crossVectors(_x, _y);
    return out.setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
  }

  /** pose the skeleton from the points. `root` holds the rig (scaled), `av` its joints. */
  apply(av: Avatar, root: THREE.Object3D) {
    const P = this.p;
    root.position.set(P[0], P[1], P[2]); root.rotation.set(0, 0, 0); av.hips.position.set(0, 0, 0);
    const L = new THREE.Vector3(); const Y = new THREE.Vector3(), Z = new THREE.Vector3(); this.frame(L, Y, Z);
    QH.setFromRotationMatrix(_m.makeBasis(L, Y, Z));
    av.hips.quaternion.copy(QH); av.torso.quaternion.identity(); QC.copy(QH);
    // neck and head: the head point gives the neck's direction (+y)
    _y.set(P[HEA * 3] - P[CHE * 3], P[HEA * 3 + 1] - P[CHE * 3 + 1], P[HEA * 3 + 2] - P[CHE * 3 + 2]).normalize();
    _x.copy(L).addScaledVector(_y, -L.dot(_y)).normalize(); _z.crossVectors(_x, _y); QN.setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
    av.neck.quaternion.copy(_qi.copy(QC).invert().multiply(QN)); av.head.quaternion.identity();
    const set = (j: THREE.Object3D, parentW: THREE.Quaternion, w: THREE.Quaternion) => j.quaternion.copy(_q.copy(parentW).invert().multiply(w));
    for (const [arm, fore, wrist, s, e, h] of [[av.armL, av.foreL, av.wristL, SHL, ELL, HAL], [av.armR, av.foreR, av.wristR, SHR, ELR, HAR]] as const) {
      this.limb(s, e, L, QU); set(arm, QC, QU); this.limb(e, h, L, QL); set(fore, QU, QL); wrist.quaternion.identity();
    }
    for (const [leg, shin, foot, a, k, f] of [[av.legL, av.shinL, av.footL, HIL, KNL, FTL], [av.legR, av.shinR, av.footR, HIR, KNR, FTR]] as const) {
      this.limb(a, k, L, QU); set(leg, QH, QU); this.limb(k, f, L, QL); set(shin, QU, QL); foot.quaternion.set(0.2, 0, 0, 1).normalize();
    }
  }
}
