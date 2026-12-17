// The street graph from streets.json, shared by pedestrians, traffic and police: edges with their
// polylines and lengths, which edges meet at each node, and a 100 m grid to find edges near a point.
import * as THREE from 'three';

export interface Edge { a: number; b: number; hw: number; oneway: boolean; cls: number; lanes: number; name: string; pts: number[]; cum: number[]; len: number }

export class Roads {
  edges: Edge[] = []; nodeEdges = new Map<number, number[]>(); grid = new Map<string, number[]>();
  constructor(S: any) {
    if (!S) return;
    (S.edges as number[][]).forEach((e, i) => {
      const st = S.streets[e[2]] ?? {}; const pts = e.slice(3); const cum = [0]; let L = 0;
      for (let k = 2; k < pts.length; k += 2) { L += Math.hypot(pts[k] - pts[k - 2], pts[k + 1] - pts[k - 1]); cum.push(L); }
      this.edges.push({ a: e[0], b: e[1], hw: (st.w ?? 8) / 2, oneway: st.o === 1, cls: st.cls ?? 1, lanes: st.lanes ?? 2, name: st.n ?? '', pts, cum, len: L });
      for (const n of [e[0], e[1]]) { let a = this.nodeEdges.get(n); if (!a) this.nodeEdges.set(n, (a = [])); a.push(i); }
      for (let k = 0; k < pts.length; k += 2) { const key = Math.floor(pts[k] / 100) + ',' + Math.floor(pts[k + 1] / 100); let a = this.grid.get(key); if (!a) this.grid.set(key, (a = [])); if (a[a.length - 1] !== i) a.push(i); }
    });
  }
  near(x: number, z: number) { return this.grid.get(Math.floor(x / 100) + ',' + Math.floor(z / 100)) ?? []; }

  /** point `u` metres along edge `ei`, walked in direction `dir`, `off` metres to the right of travel; returns the heading */
  at(ei: number, u: number, dir: number, off: number, out: THREE.Vector3) {
    const e = this.edges[ei]; const p = e.pts; u = Math.max(0, Math.min(e.len, u));
    let k = 1; while (k < e.cum.length - 1 && e.cum[k] < u) k++;
    const x0 = p[(k - 1) * 2], z0 = p[(k - 1) * 2 + 1], x1 = p[k * 2], z1 = p[k * 2 + 1]; const l = e.cum[k] - e.cum[k - 1] || 1; const t = (u - e.cum[k - 1]) / l;
    let dx = (x1 - x0) / l, dz = (z1 - z0) / l; if (dir < 0) { dx = -dx; dz = -dz; }
    out.set(x0 + (x1 - x0) * t - dz * off, 0, z0 + (z1 - z0) * t + dx * off); return Math.atan2(dx, dz);
  }

  /** nearest point on any edge within ~100 m: edge, distance along it, and the squared distance */
  nearest(x: number, z: number, filter?: (e: Edge) => boolean) {
    let best = -1, bu = 0, bd = Infinity;
    for (let gx = -1; gx <= 1; gx++) for (let gz = -1; gz <= 1; gz++) {
      for (const ei of this.near(x + gx * 100, z + gz * 100)) {
        const e = this.edges[ei]; if (filter && !filter(e)) continue; const p = e.pts;
        for (let k = 2; k < p.length; k += 2) {
          const ax = p[k - 2], az = p[k - 1], bx = p[k], bz = p[k + 1]; const vx = bx - ax, vz = bz - az; const L2 = vx * vx + vz * vz || 1;
          const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / L2)); const qx = ax + vx * t, qz = az + vz * t; const d = (qx - x) ** 2 + (qz - z) ** 2;
          if (d < bd) { bd = d; best = ei; bu = e.cum[k / 2 - 1] + Math.sqrt(L2) * t; }
        }
      }
    }
    return best < 0 ? null : { edge: best, u: bu, d2: bd };
  }
}
