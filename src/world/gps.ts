// GPS: the shortest way along the street graph from where you are to a waypoint you set on the map, drawn
// as a purple line on the minimap and the full map like GTA's. A* over the street nodes; the route starts
// and ends part-way along the nearest streets, and is worked out again as you move.
import type { Roads, Edge } from '../npc/roads';

export class Gps {
  private nx = new Map<number, number[]>(); // node -> [x, z]
  constructor(private roads: Roads) {
    for (const e of roads.edges) {
      if (!this.nx.has(e.a)) this.nx.set(e.a, [e.pts[0], e.pts[1]]);
      if (!this.nx.has(e.b)) this.nx.set(e.b, [e.pts[e.pts.length - 2], e.pts[e.pts.length - 1]]);
    }
  }

  /** nearest point on any street, searching wider when nothing is within ~100 m */
  near(x: number, z: number) {
    const n = this.roads.nearest(x, z); if (n) return n;
    let best = -1, bu = 0, bd = Infinity;
    this.roads.edges.forEach((e, ei) => {
      const p = e.pts;
      for (let k = 2; k < p.length; k += 2) {
        const ax = p[k - 2], az = p[k - 1], vx = p[k] - ax, vz = p[k + 1] - az; const L2 = vx * vx + vz * vz || 1;
        const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / L2)); const d = (ax + vx * t - x) ** 2 + (az + vz * t - z) ** 2;
        if (d < bd) { bd = d; best = ei; bu = e.cum[k / 2 - 1] + Math.sqrt(L2) * t; }
      }
    });
    return best < 0 ? null : { edge: best, u: bu, d2: bd };
  }

  /** points of edge `e` between distances u0 and u1 along it (either direction), as flat x,z */
  private slice(e: Edge, u0: number, u1: number, out: number[]) {
    const pt = (u: number) => { let k = 1; while (k < e.cum.length - 1 && e.cum[k] < u) k++; const l = e.cum[k] - e.cum[k - 1] || 1, t = Math.max(0, Math.min(1, (u - e.cum[k - 1]) / l)); const p = e.pts; return [p[(k - 1) * 2] + (p[k * 2] - p[(k - 1) * 2]) * t, p[(k - 1) * 2 + 1] + (p[k * 2 + 1] - p[(k - 1) * 2 + 1]) * t]; };
    out.push(...pt(u0));
    if (u1 > u0) { for (let k = 1; k < e.cum.length; k++) if (e.cum[k] > u0 && e.cum[k] < u1) out.push(e.pts[k * 2], e.pts[k * 2 + 1]); }
    else { for (let k = e.cum.length - 1; k >= 0; k--) if (e.cum[k] < u0 && e.cum[k] > u1) out.push(e.pts[k * 2], e.pts[k * 2 + 1]); }
    out.push(...pt(u1));
  }

  /** the route from (x0,z0) to (x1,z1) as a flat [x,z,x,z,...] polyline, or null */
  route(x0: number, z0: number, x1: number, z1: number): number[] | null {
    const A = this.near(x0, z0), B = this.near(x1, z1); if (!A || !B) return null;
    const E = this.roads.edges; const ea = E[A.edge], eb = E[B.edge];
    const out: number[] = [x0, z0];
    if (A.edge === B.edge) { this.slice(ea, A.u, B.u, out); out.push(x1, z1); return out; }
    // A* from both ends of the start edge to either end of the goal edge
    const gx = this.nx.get(eb.a)!, h = (n: number) => { const p = this.nx.get(n)!; return Math.hypot(p[0] - gx[0], p[1] - gx[1]) * 0.9; };
    const g = new Map<number, number>(), from = new Map<number, [number, number]>(); // node -> [prev node, edge]
    const open = new Heap();
    const push = (n: number, cost: number, prev: number, edge: number) => { if (cost >= (g.get(n) ?? Infinity)) return; g.set(n, cost); from.set(n, [prev, edge]); open.push(cost + h(n), n); };
    push(ea.a, A.u, -1, A.edge); push(ea.b, ea.len - A.u, -1, A.edge);
    const goals = new Map<number, number>([[eb.a, B.u], [eb.b, eb.len - B.u]]);
    let best = -1, bestCost = Infinity, iter = 0;
    while (open.size && iter++ < 200000) {
      const f = open.topKey(), n = open.pop();
      if (f >= bestCost) break;
      const gn = g.get(n)!; if (f - h(n) > gn + 1e-6) continue;
      const tail = goals.get(n); if (tail !== undefined && gn + tail < bestCost) { bestCost = gn + tail; best = n; }
      for (const ei of this.roads.nodeEdges.get(n) ?? []) { const e = E[ei]; const m = e.a === n ? e.b : e.a; push(m, gn + e.len, n, ei); }
    }
    if (best < 0) return null;
    // walk back from the goal node to the start edge
    const chain: [number, number][] = []; let n = best; while (true) { const [p, ei] = from.get(n)!; chain.push([n, ei]); if (p < 0) break; n = p; }
    chain.reverse();
    // start: along the start edge to the first node
    const first = chain[0][0]; this.slice(ea, A.u, first === ea.a ? 0 : ea.len, out);
    for (let i = 1; i < chain.length; i++) { const [m, ei] = chain[i]; const e = E[ei]; this.slice(e, m === e.b ? 0 : e.len, m === e.b ? e.len : 0, out); }
    this.slice(eb, best === eb.a ? 0 : eb.len, B.u, out); out.push(x1, z1);
    return out;
  }

  /** length of a flat polyline */
  static length(r: number[]) { let L = 0; for (let i = 2; i < r.length; i += 2) L += Math.hypot(r[i] - r[i - 2], r[i + 1] - r[i - 1]); return L; }
}

/** a small binary min-heap of (key, value) pairs */
class Heap {
  private k: number[] = []; private v: number[] = [];
  get size() { return this.k.length; }
  topKey() { return this.k[0]; }
  push(key: number, val: number) {
    const k = this.k, v = this.v; let i = k.length; k.push(key); v.push(val);
    while (i > 0) { const p = (i - 1) >> 1; if (k[p] <= key) break; k[i] = k[p]; v[i] = v[p]; i = p; }
    k[i] = key; v[i] = val;
  }
  pop() {
    const k = this.k, v = this.v; const top = v[0]; const lk = k.pop()!, lv = v.pop()!; const n = k.length; if (!n) return top;
    let i = 0; while (true) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && k[c + 1] < k[c]) c++; if (k[c] >= lk) break; k[i] = k[c]; v[i] = v[c]; i = c; }
    k[i] = lk; v[i] = lv; return top;
  }
}
