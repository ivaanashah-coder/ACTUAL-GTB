// Bridges: streets that cross water are raised into a deck that arches over the water, with ramps on
// both banks. public/world/bridges.json (scripts/bridges.mjs) lists each crossing as a street centreline
// with the stretch over water between s0 and s1 (metres along it). Shared by the main thread (ground
// height for people and traffic) and the mesh worker (lifted road surfaces, deck collider, railings).

export interface BridgeDef { name: string; hw: number; half?: number; s0: number; s1: number; pts: [number, number][] }
export interface Bridge extends BridgeDef {
  cum: number[]; len: number;
  /** deck height above the ground at the banks and in the middle of the span */
  hBank: number; hMid: number;
  /** ramp length on each bank */
  ramp: number;
  /** half width of the raised strip (carriageway plus sidewalks), and of the soft edge beyond it */
  half: number; edge: number;
  box: [number, number, number, number];
}

const sstep = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const CELL = 50;

export class Bridges {
  list: Bridge[] = [];
  private grid = new Map<string, Bridge[]>();

  static from(json: { bridges: BridgeDef[] } | null | undefined) {
    const B = new Bridges();
    for (const d of json?.bridges ?? []) {
      if (!d.pts || d.pts.length < 2) continue;
      const cum = [0]; for (let i = 1; i < d.pts.length; i++) cum.push(cum[i - 1] + Math.hypot(d.pts[i][0] - d.pts[i - 1][0], d.pts[i][1] - d.pts[i - 1][1]));
      const span = d.s1 - d.s0;
      // high enough to see the water under the deck even over a narrow stream
      const hBank = Math.min(2.4, 1.5 + span * 0.03), hMid = Math.min(3.8, hBank + 0.25 + span * 0.02);
      const ramp = Math.min(32, Math.max(16, hBank / 0.08));
      const half = d.half ?? d.hw + 3.2, edge = 1.6;
      let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (const [x, z] of d.pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
      const r = half + edge;
      const b: Bridge = { ...d, cum, len: cum[cum.length - 1], hBank, hMid, ramp, half, edge, box: [x0 - r, z0 - r, x1 + r, z1 + r] };
      B.list.push(b);
      for (let j = Math.floor(b.box[1] / CELL); j <= Math.floor(b.box[3] / CELL); j++)
        for (let i = Math.floor(b.box[0] / CELL); i <= Math.floor(b.box[2] / CELL); i++) { const k = i + ',' + j; let l = B.grid.get(k); if (!l) B.grid.set(k, (l = [])); l.push(b); }
    }
    return B;
  }

  /** bridges whose raised area may touch the box */
  near(x0: number, z0: number, x1: number, z1: number) {
    return this.list.filter((b) => b.box[0] <= x1 && b.box[2] >= x0 && b.box[1] <= z1 && b.box[3] >= z0);
  }

  /** where (x, z) lies along a bridge: distance along the centreline and from it */
  static project(b: Bridge, x: number, z: number) {
    let best = 1e18, bs = 0, bd = 0;
    for (let i = 1; i < b.pts.length; i++) {
      const [ax, az] = b.pts[i - 1], [bx, bz] = b.pts[i]; const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
      const px = ax + dx * t, pz = az + dz * t, d2 = (x - px) ** 2 + (z - pz) ** 2;
      if (d2 < best) { best = d2; bs = b.cum[i - 1] + Math.sqrt(L2) * t; bd = Math.sqrt(d2); }
    }
    return { s: bs, d: bd };
  }

  /** deck height above the ground along a bridge, at distance s along its centreline */
  static profile(b: Bridge, s: number) {
    if (s < b.s0) return b.hBank * (1 - sstep((b.s0 - s) / b.ramp));
    if (s > b.s1) return b.hBank * (1 - sstep((s - b.s1) / b.ramp));
    const u = (s - b.s0) / Math.max(1, b.s1 - b.s0);
    return b.hBank + (b.hMid - b.hBank) * Math.sin(Math.PI * u);
  }

  /** whether (x, z) is in the soft strip beside a deck, where the raised surface falls away sideways */
  besideDeck(x: number, z: number) {
    const l = this.grid.get(Math.floor(x / CELL) + ',' + Math.floor(z / CELL)); if (!l) return false;
    for (const b of l) {
      if (x < b.box[0] || x > b.box[2] || z < b.box[1] || z > b.box[3]) continue;
      const { d } = Bridges.project(b, x, z); if (d > b.half && d <= b.half + b.edge) return true;
    }
    return false;
  }
  /** how far the street surface at (x, z) is raised above the terrain (0 off bridges) */
  lift(x: number, z: number) {
    const l = this.grid.get(Math.floor(x / CELL) + ',' + Math.floor(z / CELL)); if (!l) return 0;
    let h = 0;
    for (const b of l) {
      if (x < b.box[0] || x > b.box[2] || z < b.box[1] || z > b.box[3]) continue;
      const { s, d } = Bridges.project(b, x, z); if (d > b.half + b.edge) continue;
      // beyond the ends of the stored centreline the street goes on at ground level
      if ((s <= 0.01 || s >= b.len - 0.01) && d > 0.5) continue;
      const w = 1 - sstep((d - b.half) / b.edge);
      h = Math.max(h, Bridges.profile(b, s) * w);
    }
    return h;
  }
}
