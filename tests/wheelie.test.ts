import test from 'node:test';
import assert from 'node:assert/strict';
import { Wheelie, WHEELIE } from '../src/vehicles/wheelie.ts';

const mph = (v: number) => v / 2.237, H = 1 / 60;
const run = (w: Wheelie, secs: number, v: number, gas = true, down = true) => { let up = 0, peak = 0; for (let i = 0; i < secs * 60; i++) { const a = w.update(H, mph(v), gas, down); if (a > 0) up++; peak = Math.max(peak, a); } return { up: up * H, peak }; };

test('no wheelie at or below 100 mph', () => { const w = new Wheelie(); for (const v of [0, 40, 80, 99]) assert.equal(run(w, 3, v).peak, 0); });
test('one split-second wheelie on passing 100 mph, not repeated while fast', () => {
  const w = new Wheelie(); run(w, 1, 95); const r = run(w, 10, 110);
  assert.ok(r.peak > 0.2 && r.peak <= WHEELIE.angle); assert.ok(r.up > 0.3 && r.up <= WHEELIE.time + H);
});
test('hovering around 100 does not repeat it; slowing below 90 arms it again', () => {
  const w = new Wheelie(); run(w, 1, 105); run(w, 1, 97); assert.equal(run(w, 1, 105).peak, 0);
  run(w, 1, 85); assert.ok(run(w, 1, 105).peak > 0);
});
test('needs the gas on and a wheel on the road', () => { assert.equal(run(new Wheelie(), 1, 110, false).peak, 0); assert.equal(run(new Wheelie(), 1, 110, true, false).peak, 0); });
