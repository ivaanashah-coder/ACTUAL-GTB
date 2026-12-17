// Terrain heights from public/world/terrain.bin. Shared by the main thread and the mesh worker.
// Inside a grid cell the surface is two triangles split along the (x0,z0)-(x0+S,z0+S) diagonal,
// the same split the ground draping and the terrain mesh use, so every layer lies exactly on it.
import { unpack } from '../core/binfmt';

export interface Block { x0: number; z0: number; step: number; w: number; n: number; base: number; h: Float32Array; }

export class Terrain {
  blocks: Block[] = [];
  minH = 0; maxH = 0;
  static fromBuffer(buf: ArrayBuffer) {
    const t = new Terrain();
    const { header, arrays } = unpack(buf);
    for (const b of header.blocks) {
      const raw = arrays[b.a] as Uint16Array;
      const h = new Float32Array(raw.length);
      for (let i = 0; i < raw.length; i++) h[i] = b.base + raw[i] * header.unit;
      t.blocks.push({ x0: b.x0, z0: b.z0, step: b.step, w: b.w, n: b.n, base: b.base, h });
    }
    let mn = 1e9, mx = -1e9; for (const v of t.blocks[0].h) { if (v < mn) mn = v; if (v > mx) mx = v; }
    t.minH = mn; t.maxH = mx;
    return t;
  }
  private blockAt(x: number, z: number) {
    for (const b of this.blocks) if (x >= b.x0 && z >= b.z0 && x < b.x0 + (b.w - 1) * b.step && z < b.z0 + (b.n - 1) * b.step) return b;
    return null;
  }
  /** fine grid (step, origin) used for draping */
  get grid() { const b = this.blocks[0]; return { S: b.step, X0: b.x0, Z0: b.z0 }; }
  height(x: number, z: number): number {
    const b = this.blockAt(x, z);
    if (!b) return this.blocks.length ? this.blocks[this.blocks.length - 1].base : 0;
    const fx = (x - b.x0) / b.step, fz = (z - b.z0) / b.step;
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
    const H = b.h, w = b.w;
    const h00 = H[j * w + i], h10 = H[j * w + i + 1], h01 = H[(j + 1) * w + i], h11 = H[(j + 1) * w + i + 1];
    return u >= v ? h00 + (h10 - h00) * u + (h11 - h10) * v : h00 + (h11 - h01) * u + (h01 - h00) * v;
  }
  normal(x: number, z: number, out: number[] = [0, 1, 0]) {
    const e = 1.5;
    const dx = this.height(x + e, z) - this.height(x - e, z), dz = this.height(x, z + e) - this.height(x, z - e);
    const l = Math.hypot(dx, 2 * e, dz); out[0] = -dx / l; out[1] = (2 * e) / l; out[2] = -dz / l; return out;
  }
}
