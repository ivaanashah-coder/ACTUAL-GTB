export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const hyp = Math.hypot;
export const smooth = (t: number) => t * t * (3 - 2 * t);
export function hash(n: number) { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); }
export function mulberry32(a: number) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
export const angDiff = (a: number, b: number) => { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };
export const damp = (a: number, b: number, k: number, dt: number) => lerp(a, b, 1 - Math.exp(-k * dt));
export function ringArea(r: number[][]) { let a = 0; for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; }
export function inPoly(x: number, z: number, r: number[][]) { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const a = r[i], b = r[j]; if ((a[1] > z) !== (b[1] > z) && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) c = !c; } return c; }
export function offsetRing(r: number[][], d: number, outSign: number) {
  const n = r.length, o: number[][] = [];
  for (let i = 0; i < n; i++) {
    const p = r[(i - 1 + n) % n], q = r[i], s = r[(i + 1) % n];
    const e1x = q[0] - p[0], e1z = q[1] - p[1], e2x = s[0] - q[0], e2z = s[1] - q[1];
    const l1 = hyp(e1x, e1z) || 1, l2 = hyp(e2x, e2z) || 1;
    const n1x = (e1z / l1) * outSign, n1z = (-e1x / l1) * outSign, n2x = (e2z / l2) * outSign, n2z = (-e2x / l2) * outSign;
    let mx = n1x + n2x, mz = n1z + n2z; const ml = hyp(mx, mz) || 1; mx /= ml; mz /= ml;
    const cos = Math.max(0.35, mx * n1x + mz * n1z);
    o.push([q[0] + (mx * d) / cos, q[1] + (mz * d) / cos]);
  }
  return o;
}
