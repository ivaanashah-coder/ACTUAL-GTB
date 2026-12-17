import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DoubleTap } from '../src/core/input.ts';

test('two quick taps sprint until the key is let go', () => {
  const d = new DoubleTap();
  d.press('KeyW', 0); assert.equal(d.on, false); d.release('KeyW');
  d.press('KeyW', 200); assert.equal(d.on, true);
  d.release('KeyS'); assert.equal(d.on, true);
  d.release('KeyW'); assert.equal(d.on, false);
});
test('slow taps, different keys and taps before losing focus do not sprint', () => {
  const d = new DoubleTap();
  d.press('KeyW', 0); d.release('KeyW'); d.press('KeyW', 600); assert.equal(d.on, false);
  d.press('ArrowUp', 700); assert.equal(d.on, false);
  d.reset(); d.press('ArrowUp', 800); assert.equal(d.on, false);
});
