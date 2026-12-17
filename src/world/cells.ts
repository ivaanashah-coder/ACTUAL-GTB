// Splits one big triangle list into square cells so only the cells in view get drawn. The vertices stay where
// they are (demolition edits them in place by building); only an index sorted by cell is added.
export interface Cells { index: Uint32Array; /** per cell: first index, index count, min x y z, max x y z */ cells: Float32Array }
export const CELL_STRIDE = 8;

/** @param key cell number of triangle t @param src the mesh's index, if it has one */
export function splitCells(pos: ArrayLike<number>, key: (t: number) => number, src?: ArrayLike<number>): Cells {
  const nt = Math.floor((src ? src.length : pos.length / 3) / 3);
  const ids = new Map<number, number>(), of = new Uint32Array(nt), counts: number[] = [];
  for (let t = 0; t < nt; t++) { const k = key(t); let c = ids.get(k); if (c === undefined) { c = counts.length; ids.set(k, c); counts.push(0); } of[t] = c; counts[c]++; }
  const n = counts.length, cells = new Float32Array(n * CELL_STRIDE), at = new Uint32Array(n);
  for (let c = 0, s = 0; c < n; c++) { const o = c * CELL_STRIDE; cells[o] = s; cells[o + 1] = counts[c] * 3; at[c] = s; s += counts[c] * 3; for (let a = 0; a < 3; a++) { cells[o + 2 + a] = Infinity; cells[o + 5 + a] = -Infinity; } }
  const index = new Uint32Array(nt * 3);
  for (let t = 0; t < nt; t++) {
    const c = of[t], o = c * CELL_STRIDE;
    for (let v = 0; v < 3; v++) {
      const i = src ? src[t * 3 + v] : t * 3 + v; index[at[c]++] = i;
      for (let a = 0; a < 3; a++) { const p = pos[i * 3 + a]; if (p < cells[o + 2 + a]) cells[o + 2 + a] = p; if (p > cells[o + 5 + a]) cells[o + 5 + a] = p; }
    }
  }
  return { index, cells };
}

/** cell number of a triangle by the position of its first vertex */
export const gridKey = (pos: ArrayLike<number>, size: number, src?: ArrayLike<number>) => (t: number) => {
  const i = (src ? src[t * 3] : t * 3) * 3; return (Math.floor(pos[i] / size) + 4096) * 8192 + Math.floor(pos[i + 2] / size) + 4096;
};
