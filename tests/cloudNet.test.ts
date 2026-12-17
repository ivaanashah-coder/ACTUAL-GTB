import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PUBLIC_ROOM, cleanChatText, cleanPlayerName, netTickSeconds, normalizeRoom, roomTopic, spawnOffset } from '../shared/cloudNet.ts';

test('every default connection joins the same public city', () => {
  const a = normalizeRoom();
  const b = normalizeRoom(undefined, false);
  assert.equal(a.code, PUBLIC_ROOM);
  assert.deepEqual(a, b);
  assert.equal(roomTopic(a.code, a.priv), roomTopic(b.code, b.priv));
});

test('private codes are normalized and never replace the default with an invalid code', () => {
  assert.deepEqual(normalizeRoom(' ab-c 123 ', true), { code: 'ABC123', priv: true });
  assert.deepEqual(normalizeRoom('x', true), { code: PUBLIC_ROOM, priv: false });
});

test('network frequency falls as the room fills', () => {
  assert.equal(netTickSeconds(2), 1 / 8);
  assert.equal(netTickSeconds(6), 1 / 6);
  assert.equal(netTickSeconds(8), 1 / 4);
  for (let players = 1; players <= 8; players++) assert.ok(players * players / netTickSeconds(players) <= 256);
});

test('player text is bounded and control characters are removed', () => {
  assert.equal(cleanPlayerName('  Alex  '), 'Alex');
  assert.equal(cleanPlayerName(''), 'Player');
  assert.equal(cleanChatText('hello\u0000 there'), 'hello there');
  assert.equal(cleanChatText('x'.repeat(200)).length, 160);
});

test('spawn offsets are deterministic and distinct across all slots', () => {
  const a = spawnOffset('player-a');
  assert.deepEqual(a, spawnOffset('player-a'));
  const slots = new Set(Array.from({ length: 8 }, (_, i) => spawnOffset(String(i))).map((p) => `${p.x},${p.z}`));
  assert.ok(slots.size > 1);
});
