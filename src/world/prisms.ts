// Buildings as simplified prisms (walls and a roof fan) with the far-facade attributes: the far city
// (far.bin) and the city past the map's edge (backdrop.bin) use the same format.
import * as THREE from 'three';
import { hash } from '../core/math';

/** far.bin / backdrop.bin buildings as simplified prisms: walls and a roof fan, with the far-facade attributes */
export function prismArrays(header: any, arrays: any) {
  const ring = arrays.ring as Int32Array, pt = arrays.pt as Uint16Array, info = arrays.info as Float32Array, col = arrays.col as Int32Array;
  const off = header.offset ?? -200, sc = header.scale ?? 0.25;
  const P: number[] = [], N: number[] = [], C: number[] = [], Wl: number[] = [], I: number[] = [], B: number[] = [];
  const nb = ring.length / 2;
  for (let b = 0; b < nb; b++) {
    const ps = ring[b * 2], pn = ring[b * 2 + 1];
    const h = info[b * 4], gnd = info[b * 4 + 1], rh = info[b * 4 + 3];
    const fac = col[b * 3], rc = col[b * 3 + 1], style = col[b * 3 + 2] & 255, roof = col[b * 3 + 2] >> 8;
    const xs: number[] = [], zs: number[] = []; let cxs = 0, czs = 0;
    for (let v = 0; v < pn; v++) { const x = pt[(ps + v) * 2] * sc + off, z = pt[(ps + v) * 2 + 1] * sc + off; xs.push(x); zs.push(z); cxs += x; czs += z; }
    cxs /= pn; czs /= pn;
    let area = 0; for (let v = 0; v < pn; v++) { const u = (v + 1) % pn; area += xs[v] * zs[u] - xs[u] * zs[v]; }
    const ccw = area > 0; // in x-east/z-south a positive shoelace means clockwise seen from above
    const eave = roof === 0 ? h : Math.max(2.6, h - rh);
    const fr = ((fac >> 16) & 255) / 255, fg = ((fac >> 8) & 255) / 255, fb = (fac & 255) / 255;
    const rr = ((rc >> 16) & 255) / 255, rg = ((rc >> 8) & 255) / 255, rbb = (rc & 255) / 255;
    const seed = hash(b * 1.37) * 100;
    let along = 0;
    for (let v = 0; v < pn; v++) {
      const u = (v + 1) % pn; let ax = xs[v], az = zs[v], bx = xs[u], bz = zs[u];
      if (ccw) { [ax, bx] = [bx, ax]; [az, bz] = [bz, az]; }
      const len = Math.hypot(bx - ax, bz - az); if (len < 0.05) continue;
      const nx = (bz - az) / len, nz = -(bx - ax) / len;
      const y0 = gnd - 1.5, y1 = gnd + eave;
      const quad = [[ax, y0, az, 0], [bx, y0, bz, len], [bx, y1, bz, len], [ax, y0, az, 0], [bx, y1, bz, len], [ax, y1, az, 0]];
      for (const q of quad) { P.push(q[0], q[1], q[2]); N.push(nx, 0, nz); C.push(fr, fg, fb); Wl.push(along + q[3], czs); I.push(style, along + q[3], seed, gnd); B.push(cxs); }
      along += len;
    }
    // roof: fan from centroid, raised to a point for pitched roofs
    const top = gnd + eave, apex = roof === 0 ? top : gnd + h;
    for (let v = 0; v < pn; v++) {
      const u = (v + 1) % pn; const tri = ccw ? [[xs[u], zs[u]], [xs[v], zs[v]]] : [[xs[v], zs[v]], [xs[u], zs[u]]];
      const a = new THREE.Vector3(tri[0][0], top, tri[0][1]), bb = new THREE.Vector3(tri[1][0], top, tri[1][1]), c = new THREE.Vector3(cxs, apex, czs);
      const n = new THREE.Vector3().subVectors(c, a).cross(new THREE.Vector3().subVectors(bb, a)).normalize(); if (n.y < 0) n.negate();
      for (const p of [a, c, bb]) { P.push(p.x, p.y, p.z); N.push(n.x, n.y, n.z); C.push(rr, rg, rbb); Wl.push(0, czs); I.push(style, 0, seed, gnd); B.push(cxs); }
    }
  }
  return { P, N, C, Wl, I, B };
}
