// Rapier physics world: terrain heightfields, building footprints, vehicles, characters.
import RAPIER from '@dimforge/rapier3d-compat';

export { RAPIER };
export const G = { WORLD: 1, VEH: 2, PLAYER: 4, PED: 8, DEBRIS: 16, PROP: 32 };
/** collision groups: membership in the high 16 bits, filter in the low 16 bits */
export const groups = (member: number, filter: number) => (member << 16) | filter;

export class Physics {
  world!: RAPIER.World;
  eventQueue!: RAPIER.EventQueue;
  private acc = 0;
  readonly step = 1 / 60;
  alpha = 0;
  static async create() {
    await RAPIER.init();
    const p = new Physics();
    p.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    p.world.integrationParameters.numSolverIterations = 6;
    p.eventQueue = new RAPIER.EventQueue(true);
    return p;
  }
  /** run fixed steps; returns how many ran */
  advance(dt: number, beforeStep: (h: number) => void, onContact?: (a: number, b: number, started: boolean) => void) {
    this.acc = Math.min(this.acc + dt, 0.25);
    let n = 0;
    while (this.acc >= this.step) {
      beforeStep(this.step);
      this.world.step(this.eventQueue);
      if (onContact) this.eventQueue.drainCollisionEvents((a, b, s) => onContact(a, b, s));
      this.acc -= this.step; n++;
    }
    this.alpha = this.acc / this.step;
    return n;
  }

  /** terrain patch: heights[j*n+i] on a grid of n x n points, spacing S, origin (x0,z0) */
  addHeightfield(x0: number, z0: number, n: number, S: number, heights: Float32Array) {
    const h = new Float32Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) h[i * n + j] = heights[j * n + i];
    const size = (n - 1) * S;
    const desc = RAPIER.ColliderDesc.heightfield(n - 1, n - 1, h, { x: size, y: 1, z: size })
      .setTranslation(x0 + size / 2, 0, z0 + size / 2).setFriction(1.0).setCollisionGroups(groups(G.WORLD, 0xffff));
    return this.world.createCollider(desc);
  }

  /** a building: convex hull when the footprint is (nearly) convex, otherwise one thin box per wall */
  addFootprint(pts: number[], y0: number, y1: number, out: RAPIER.Collider[]) {
    const n = pts.length / 2; if (n < 3) return;
    let area = 0; for (let i = 0; i < n; i++) { const j = (i + 1) % n; area += pts[i * 2] * pts[j * 2 + 1] - pts[j * 2] * pts[i * 2 + 1]; }
    area = Math.abs(area) / 2;
    const hull = convexHull2(pts); let ha = 0; for (let i = 0; i < hull.length; i++) { const p = hull[i], q = hull[(i + 1) % hull.length]; ha += p[0] * q[1] - q[0] * p[1]; }
    ha = Math.abs(ha) / 2;
    const grp = groups(G.WORLD, 0xffff);
    if (ha > 0 && area / ha > 0.9) {
      const v = new Float32Array(hull.length * 6);
      hull.forEach((p, i) => { v.set([p[0], y0, p[1], p[0], y1, p[1]], i * 6); });
      const d = RAPIER.ColliderDesc.convexHull(v); if (d) { out.push(this.world.createCollider(d.setCollisionGroups(grp).setFriction(0.6))); return; }
    }
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n; const ax = pts[i * 2], az = pts[i * 2 + 1], bx = pts[j * 2], bz = pts[j * 2 + 1];
      const L = Math.hypot(bx - ax, bz - az); if (L < 0.1) continue;
      const ang = Math.atan2(bz - az, bx - ax);
      const d = RAPIER.ColliderDesc.cuboid(L / 2 + 0.15, (y1 - y0) / 2, 0.2)
        .setTranslation((ax + bx) / 2, (y0 + y1) / 2, (az + bz) / 2)
        .setRotation(quatY(-ang)).setCollisionGroups(grp).setFriction(0.6);
      out.push(this.world.createCollider(d));
    }
  }

  addSegmentWall(ax: number, az: number, bx: number, bz: number, y0: number, h: number, thick: number, out: RAPIER.Collider[], member = G.WORLD) {
    const L = Math.hypot(bx - ax, bz - az); if (L < 0.1) return;
    const ang = Math.atan2(bz - az, bx - ax);
    const d = RAPIER.ColliderDesc.cuboid(L / 2, h / 2, thick / 2).setTranslation((ax + bx) / 2, y0 + h / 2, (az + bz) / 2).setRotation(quatY(-ang)).setCollisionGroups(groups(member, 0xffff));
    out.push(this.world.createCollider(d));
  }

  remove(cs: RAPIER.Collider[]) { for (const c of cs) if (this.world.getCollider(c.handle)) this.world.removeCollider(c, false); cs.length = 0; }

  ray(o: { x: number; y: number; z: number }, d: { x: number; y: number; z: number }, max: number, filterGroups?: number, excludeBody?: RAPIER.RigidBody | null, predicate?: (c: RAPIER.Collider) => boolean) {
    const r = new RAPIER.Ray(o, d);
    const hit = this.world.castRayAndGetNormal(r, max, true, undefined, filterGroups, undefined, excludeBody ?? undefined, predicate);
    return hit ? { t: hit.timeOfImpact, n: hit.normal, collider: hit.collider, p: { x: o.x + d.x * hit.timeOfImpact, y: o.y + d.y * hit.timeOfImpact, z: o.z + d.z * hit.timeOfImpact } } : null;
  }
}

export function quatY(a: number) { return { x: 0, y: Math.sin(a / 2), z: 0, w: Math.cos(a / 2) }; }

function convexHull2(pts: number[]): number[][] {
  const P: number[][] = []; for (let i = 0; i < pts.length; i += 2) P.push([pts[i], pts[i + 1]]);
  P.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: number[][] = [], up: number[][] = [];
  for (const p of P) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (let i = P.length - 1; i >= 0; i--) { const p = P[i]; while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  up.pop(); lo.pop(); return lo.concat(up);
}
