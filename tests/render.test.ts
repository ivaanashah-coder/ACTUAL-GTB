import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AdaptiveResolution } from '../src/core/adaptive.ts';
import { splitCells, gridKey, CELL_STRIDE } from '../src/world/cells.ts';

const run = (a: AdaptiveResolution, secs: number, ft: (scale: number) => number) => { let low = 1; for (let t = 0; t < secs;) { const d = ft(a.scale); t += d; a.sample(d); low = Math.min(low, a.scale); } return low; };

test('resolution stays full when frames are fast, with occasional hitches and a hidden tab', () => {
  const a = new AdaptiveResolution(); let i = 0;
  assert.equal(run(a, 60, () => (++i % 40 === 0 ? 0.12 : i % 500 === 0 ? 1 : 1 / 60)), 1);
});
test('resolution drops when that makes the game faster', () => {
  const a = new AdaptiveResolution(); run(a, 30, (s) => 0.026 * s * s); assert.ok(a.scale < 1 && a.scale >= 0.75, String(a.scale));
});
test('resolution comes back when lowering it did not help', () => {
  const a = new AdaptiveResolution(); assert.equal(run(a, 30, () => 1 / 30), 0.75); assert.equal(a.scale, 1);
});
test('cells keep every triangle once, inside its bounds', () => {
  const pos = new Float32Array(900).map((_, i) => ((i * 7919) % 1000) - 200);
  const { index, cells } = splitCells(pos, gridKey(pos, 125));
  assert.deepEqual([...index].sort((x, y) => x - y), Array.from({ length: 300 }, (_, i) => i));
  let n = 0;
  for (let o = 0; o < cells.length; o += CELL_STRIDE) { assert.equal(cells[o], n); n += cells[o + 1]; for (let k = cells[o]; k < n; k++) for (let a = 0; a < 3; a++) { const p = pos[index[k] * 3 + a]; assert.ok(p >= cells[o + 2 + a] && p <= cells[o + 5 + a]); } }
  assert.equal(n, 300);
});
