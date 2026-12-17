import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BikeTricks, score, TRICK_PAY } from '../src/vehicles/bikeTricks.ts';

const fly = (t: BikeTricks, secs: number, pitchRate: number, yawRate: number) => { for (let i = 0; i < secs * 60; i++) t.update(1 / 60, true, pitchRate, yawRate, true); };

test('holding S through a full turn and landing on the wheels pays a backflip', () => {
  const t = new BikeTricks();
  fly(t, 1.0, (Math.PI * 2) / 1.0, 0);
  const r = t.update(1 / 60, false, 0, 0, true)!;
  assert.equal(r.backflips, 1); assert.equal(r.frontflips, 0); assert.equal(r.bailed, false);
  assert.equal(r.name, 'Backflip'); assert.ok(r.pay >= TRICK_PAY.backflip);
});

test('a slightly short flip still counts, a half flip does not', () => {
  assert.equal(score(1.2, Math.PI * 2 - 0.8, 0, true)!.backflips, 1);
  assert.equal(score(1.2, Math.PI, 0, true)!.backflips, 0);
});

test('frontflip plus a 360 is a combo and pays more than both alone', () => {
  const r = score(1.4, -Math.PI * 2, Math.PI * 2, true)!;
  assert.equal(r.frontflips, 1); assert.equal(r.spins, 1);
  assert.ok(r.pay > TRICK_PAY.frontflip + TRICK_PAY.spin);
  assert.equal(r.name, 'Frontflip + 360');
});

test('landing upside down bails and pays nothing', () => {
  const r = score(1.3, Math.PI * 1.5, 0, false)!;
  assert.equal(r.bailed, true); assert.equal(r.pay, 0);
});

test('two backflips are a double backflip', () => {
  assert.equal(score(2, Math.PI * 4, 0, true)!.name, 'Double backflip');
});

test('a tiny hop with no trick pays nothing', () => {
  assert.equal(score(0.4, 0, 0, true), null);
  assert.equal(score(0.9, 0.2, 0, true), null);
});
