// Runs the real game server on a random port with a temporary data folder and plays two clients against it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import { startServer } from '../server/index.ts';
import { PROTOCOL } from '../shared/protocol.ts';

type Msg = Record<string, any>;
class Bot {
  ws: WebSocket; inbox: Msg[] = []; waiters: { f: (m: Msg) => boolean; r: (m: Msg) => void }[] = [];
  constructor(url: string) {
    this.ws = new WebSocket(url);
    this.ws.on('message', (d) => {
      const m = JSON.parse(String(d)); const i = this.waiters.findIndex((w) => w.f(m));
      if (i >= 0) this.waiters.splice(i, 1)[0].r(m); else this.inbox.push(m);
    });
  }
  open() { return new Promise<void>((r) => this.ws.once('open', () => r())); }
  send(m: Msg) { this.ws.send(JSON.stringify(m)); }
  wait(f: (m: Msg) => boolean, ms = 3000) {
    const i = this.inbox.findIndex(f); if (i >= 0) return Promise.resolve(this.inbox.splice(i, 1)[0]);
    return new Promise<Msg>((r, j) => { const w = { f, r }; this.waiters.push(w); setTimeout(() => j(new Error('timed out waiting')), ms); });
  }
  close() { this.ws.close(); }
}

test('multiplayer server: shop, snapshots, damage, earn cap, persistence', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'gtb-'));
  const srv = startServer({ port: 0, dataDir: dir, quiet: true });
  await new Promise((r) => srv.http.once('listening', r));
  const url = `ws://127.0.0.1:${srv.address()}`;
  try {
    const a = new Bot(url); const b = new Bot(url); await a.open(); await b.open();
    a.send({ t: 'hello', v: PROTOCOL, name: 'Alice' });
    const wa = await a.wait((m) => m.t === 'welcome');
    b.send({ t: 'hello', v: PROTOCOL, name: 'Bob' });
    const wb = await b.wait((m) => m.t === 'welcome');
    assert.equal(wa.room, wb.room, 'both in the same public room');
    assert.equal(wa.profile.money, 5000);

    // shop: shotgun costs 2200
    a.send({ t: 'buy', item: 'w_shotgun', req: 1 });
    const bought = await a.wait((m) => m.t === 'profile' && m.req === 1);
    assert.equal(bought.ok, true); assert.equal(bought.profile.money, 2800); assert.ok(bought.profile.owned.includes('w_shotgun'));
    a.send({ t: 'buy', item: 'w_auto_shotgun', req: 2 });
    const refused = await a.wait((m) => m.t === 'profile' && m.req === 2);
    assert.equal(refused.ok, false, 'cannot afford / level too low');

    // both players move; a snapshot carries both
    a.send({ t: 'state', p: [100, 10, 100], r: 0, v: [0, 0, 0], m: 0, w: 'pistol' });
    b.send({ t: 'state', p: [110, 10, 100], r: 0, v: [0, 0, 0], m: 0 });
    const snap = await a.wait((m) => m.t === 'snap' && m.players.length === 2);
    assert.deepEqual(snap.players.map((p: Msg) => p.n).sort(), ['Alice', 'Bob']);

    // pistol hit: 24 damage, no armor
    a.send({ t: 'shot', w: 'pistol', o: [100, 11, 100], d: [1, 0, 0], hit: wb.you });
    const hit = await b.wait((m) => m.t === 'hit');
    assert.equal(hit.hp, 76); assert.equal(hit.by, wa.you);
    // a weapon you do not own does nothing
    b.send({ t: 'shot', w: 'sniper', o: [110, 11, 100], d: [-1, 0, 0], hit: wa.you });

    // earn cap: a pickup claims at most 150
    a.send({ t: 'earn', reason: 'pickup', amount: 99999 });
    const earned = await a.wait((m) => m.t === 'profile' && m.profile.money === 2950);
    assert.equal(earned.profile.money, 2950);

    // reconnect with the token keeps the profile
    a.close(); await new Promise((r) => setTimeout(r, 100));
    const a2 = new Bot(url); await a2.open();
    a2.send({ t: 'hello', v: PROTOCOL, name: 'Alice', token: wa.token });
    const back = await a2.wait((m) => m.t === 'welcome');
    assert.equal(back.profile.money, 2950); assert.ok(back.profile.owned.includes('w_shotgun'));
    assert.equal(b.inbox.filter((m) => m.t === 'hit' && m.by === wb.you).length, 0);

    // wrong version is refused
    const old = new Bot(url); await old.open(); old.send({ t: 'hello', v: PROTOCOL - 1, name: 'Old' });
    const err = await old.wait((m) => m.t === 'error'); assert.match(err.text, /version/);
    a2.close(); b.close(); old.close();
  } finally {
    await srv.close(); rmSync(dir, { recursive: true, force: true });
  }
});
