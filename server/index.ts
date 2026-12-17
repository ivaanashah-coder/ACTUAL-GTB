// Grand Theft Brookline multiplayer server.
//
// Authoritative for money, purchases, ownership, ammo counts and player-versus-player damage.
// Players send their position at 20 Hz; the server checks speed, keeps everyone's state and sends
// snapshots of the room back at 20 Hz. Public and private sessions (by code). Profiles persist in
// server/data/profiles.json, keyed by a secret token the client keeps in localStorage.
//
//   npm run server                  (port 8787, or PORT=...)
//   GTB_DATA=/path/to/dir npm run server
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, renameSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';
import { ITEM, WEAPONS, applyPurchase, newProfile, levelForXp } from '../shared/catalog.ts';
import type { Profile } from '../shared/catalog.ts';
import { PROTOCOL, TICK_HZ, MAX_SPEED } from '../shared/protocol.ts';
import type { C2S, S2C, NetPlayer, NetVehicle } from '../shared/protocol.ts';
import { lookFromEquip } from '../shared/look.ts';

const MAX_PER_ROOM = 32;
const EARN_CAP = { pickup: 150, stunt: 600, delivery: 1500 } as const;
const EARN_PER_MIN = 2000;
const KILL_REWARD = { money: 100, xp: 60 };

interface PState { p: [number, number, number]; r: number; v: [number, number, number]; m: 0 | 1; veh?: string; w?: string; a?: number }
interface Client {
  ws: WebSocket; id: string; token: string; profile: Profile; room: Room | null; s: PState; hp: number; ar: number; dead: boolean;
  lastT: number; teleportT: number; lastShot: number; lastChat: number; lastBoom: number; earned: { t: number; amt: number }[];
}
interface VState { key: string; model: string; paint: number; p: [number, number, number]; q: [number, number, number, number]; v?: [number, number, number]; drv?: string; owner: string; hp: number; t: number }
interface Room { code: string; priv: boolean; clients: Map<string, Client>; vehicles: Map<string, VState>; tick: number; down: Set<string> }

export interface ServerOpts { port?: number; dataDir?: string; quiet?: boolean }

export function startServer(opts: ServerOpts = {}) {
  const port = opts.port ?? Number(process.env.PORT ?? 8787);
  const dataDir = opts.dataDir ?? process.env.GTB_DATA ?? join(dirname(fileURLToPath(import.meta.url)), 'data');
  const log = (...a: unknown[]) => { if (!opts.quiet) console.log(new Date().toISOString().slice(11, 19), ...a); };
  mkdirSync(dataDir, { recursive: true });
  const file = join(dataDir, 'profiles.json');

  // ---------------------------------------------------------------- persistence
  let profiles: Record<string, Profile> = {};
  if (existsSync(file)) { try { profiles = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { log('could not read profiles, starting empty', e); } }
  let dirty = false;
  const save = () => { if (!dirty) return; dirty = false; const tmp = file + '.tmp'; writeFileSync(tmp, JSON.stringify(profiles)); renameSync(tmp, file); };
  const saveTimer = setInterval(save, 5000);

  // ---------------------------------------------------------------- rooms
  const rooms = new Map<string, Room>();
  const room = (code: string, priv: boolean) => { let r = rooms.get(code); if (!r) { r = { code, priv, clients: new Map(), vehicles: new Map(), tick: 0, down: new Set() }; rooms.set(code, r); } return r; };
  const publicRoom = () => {
    for (let i = 1; ; i++) { const r = room('PUBLIC-' + i, false); if (r.clients.size < MAX_PER_ROOM) return r; }
  };
  const send = (c: Client, m: S2C) => { if (c.ws.readyState === WebSocket.OPEN) c.ws.send(JSON.stringify(m)); };
  const broadcast = (r: Room, m: S2C, except?: Client) => { const s = JSON.stringify(m); for (const c of r.clients.values()) if (c !== except && c.ws.readyState === WebSocket.OPEN) c.ws.send(s); };
  const setProfile = (c: Client, p: Profile) => { c.profile = p; profiles[c.token] = p; dirty = true; };
  const pushProfile = (c: Client, extra: Partial<Extract<S2C, { t: 'profile' }>> = {}) => send(c, { t: 'profile', profile: c.profile, ...extra });

  const leave = (c: Client) => {
    const r = c.room; if (!r) return; r.clients.delete(c.id);
    for (const [k, v] of r.vehicles) if (v.owner === c.id) r.vehicles.delete(k);
    broadcast(r, { t: 'event', text: `${c.profile.name} left.` });
    if (!r.clients.size) rooms.delete(r.code);
    c.room = null;
  };

  // ---------------------------------------------------------------- validation helpers
  const fin = (n: unknown) => typeof n === 'number' && Number.isFinite(n);
  const vec = (a: unknown, n: number) => Array.isArray(a) && a.length === n && a.every(fin);
  const cleanName = (s: unknown) => String(s ?? '').replace(/[^\p{L}\p{N} _.'-]/gu, '').trim().slice(0, 16) || 'Player';
  const cleanText = (s: unknown) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 160);
  const ownsWeapon = (p: Profile, w: string) => w === 'fists' || p.owned.includes('w_' + w);

  function handle(c: Client, m: C2S) {
    const now = Date.now();
    switch (m.t) {
      case 'state': {
        if (!c.room || !vec(m.p, 3) || !fin(m.r) || !vec(m.v, 3)) return;
        const dt = Math.max(0.03, (now - c.lastT) / 1000); c.lastT = now;
        const d = Math.hypot(m.p[0] - c.s.p[0], m.p[2] - c.s.p[2]);
        const limit = (m.m === 1 || c.s.m === 1 ? MAX_SPEED.car * 1.35 : MAX_SPEED.foot * 1.8) * dt + 4;
        if (d > limit && c.s.p[0] !== 0) {
          // teleports (menu travel, respawn, map) are allowed now and then; constant speeding is not
          if (now - c.teleportT < 4000) { send(c, { t: 'correct', p: c.s.p, reason: 'moving too fast' }); return; }
          c.teleportT = now;
        }
        c.s = { p: m.p, r: m.r, v: m.v, m: m.m === 1 ? 1 : 0, veh: m.veh, w: typeof m.w === 'string' && ownsWeapon(c.profile, m.w) ? m.w : 'fists', a: fin(m.a) ? m.a! & 15 : 0 };
        // health only goes down from the client's side; it goes up through use/respawn
        if (fin(m.hp)) c.hp = Math.max(0, Math.min(c.hp, m.hp!)); if (fin(m.ar)) c.ar = Math.max(0, Math.min(c.ar, m.ar!));
        if (m.m === 1 && typeof m.veh === 'string' && vec(m.vq, 4) && typeof m.vm === 'string') {
          const key = c.id + '/' + m.veh.slice(0, 40);
          const mine = [...c.room.vehicles.values()].filter((v) => v.owner === c.id && v.key !== key).sort((a, b) => a.t - b.t);
          while (mine.length >= 2) c.room.vehicles.delete(mine.shift()!.key);
          for (const v of c.room.vehicles.values()) if (v.drv === c.id && v.key !== key) v.drv = undefined;
          const prev = c.room.vehicles.get(key);
          c.room.vehicles.set(key, { key, model: m.vm.slice(0, 20), paint: fin(m.vc) ? m.vc! >>> 0 : 0x888888, p: m.p, q: m.vq!, v: m.v, drv: c.id, owner: c.id, hp: prev?.hp ?? 100, t: now });
        }
        return;
      }
      case 'buy': {
        const r = applyPurchase(c.profile, String(m.item));
        if (r.ok) { setProfile(c, r.profile); pushProfile(c, { req: m.req, ok: true }); log(`${c.profile.name} bought ${m.item}`); }
        else pushProfile(c, { req: m.req, ok: false, reason: r.reason });
        return;
      }
      case 'equip': {
        const slot = String(m.slot); const p = { ...c.profile, equip: { ...c.profile.equip } };
        if (m.item === null) delete p.equip[slot];
        else if (slot === 'hair' || slot === 'beard') { const v = String(m.item); if (slot === 'beard' ? v !== 'beard' : !/^hair:(short|buzz|curly|long|bun|pony|bald):[0-9a-f]{1,6}$/.test(v)) return; p.equip[slot] = v; } // the barber
        else { const it = ITEM[String(m.item)]; if (!it || !p.owned.includes(it.id)) return; p.equip[slot] = it.id; }
        setProfile(c, p); pushProfile(c); return;
      }
      case 'use': {
        const it = ITEM[String(m.item)]; const n = Math.max(1, Math.min(200, Math.floor(Number(m.n) || 1))); if (!it || !it.stack) return;
        const have = c.profile.counts[it.id] ?? 0; if (have <= 0) return;
        const p = { ...c.profile, counts: { ...c.profile.counts, [it.id]: Math.max(0, have - n) } }; setProfile(c, p);
        if (it.id === 'medkit') c.hp = 100; if (it.id === 'armor') c.ar = 100;
        return;
      }
      case 'shot': {
        if (!c.room || c.dead) return; const w = WEAPONS[String(m.w)]; if (!w || !ownsWeapon(c.profile, w.id)) return;
        if (now - c.lastShot < w.rof * 1000 * 0.6) return; c.lastShot = now;
        if (!vec(m.o, 3) || !vec(m.d, 3)) return;
        broadcast(c.room, { t: 'shot', by: c.id, w: w.id, o: m.o, d: m.d }, c);
        if (typeof m.hit === 'string' && !w.projectile) {
          const t = c.room.clients.get(m.hit); if (!t || t.dead || t === c) return;
          const dist = Math.hypot(t.s.p[0] - c.s.p[0], t.s.p[1] - c.s.p[1], t.s.p[2] - c.s.p[2]); if (dist > w.range + 8) return;
          const pellets = Math.max(1, Math.min(w.pellets, Math.floor(Number(m.n) || 1)));
          let dmg = w.dmg * pellets; const ab = Math.min(t.ar, dmg * 0.7); t.ar -= ab; dmg -= ab; t.hp = Math.max(0, t.hp - dmg);
          send(t, { t: 'hit', by: c.id, dmg: Math.round(dmg), hp: t.hp, ar: t.ar, w: w.id });
          if (t.hp <= 0) {
            t.dead = true; broadcast(c.room, { t: 'died', who: t.id, by: c.id, w: w.id });
            setProfile(c, { ...c.profile, money: c.profile.money + KILL_REWARD.money, xp: c.profile.xp + KILL_REWARD.xp }); pushProfile(c);
          }
        }
        return;
      }
      case 'boom': { if (!c.room || now - c.lastBoom < 800 || !vec(m.at, 3)) return; c.lastBoom = now; broadcast(c.room, { t: 'boom', by: c.id, at: m.at, w: String(m.w).slice(0, 12) }, c); return; }
      case 'demolish': {
        // a building collapsed for this player: everyone in the room sees it fall, late joiners see the rubble
        if (!c.room || typeof m.id !== 'string' || !/^\d+_\d+:\d+$/.test(m.id) || c.room.down.size > 5000) return;
        if (c.room.down.has(m.id)) return; c.room.down.add(m.id);
        broadcast(c.room, { t: 'demolish', by: c.id, ids: [m.id], d: vec(m.d, 3) ? m.d : undefined }, c); return;
      }
      case 'enterVeh': return;
      case 'exitVeh': { if (c.room) for (const v of c.room.vehicles.values()) if (v.drv === c.id) v.drv = undefined; return; }
      case 'spawnVeh': return;
      case 'chat': {
        if (!c.room || now - c.lastChat < 700) return; c.lastChat = now; const text = cleanText(m.text); if (!text) return;
        broadcast(c.room, { t: 'chat', from: c.profile.name, text }); return;
      }
      case 'earn': {
        const cap = EARN_CAP[m.reason as keyof typeof EARN_CAP]; if (!cap) return;
        const amt = Math.max(0, Math.min(cap, Math.floor(Number(m.amount) || 0)));
        c.earned = c.earned.filter((e) => now - e.t < 60000); const sum = c.earned.reduce((s, e) => s + e.amt, 0);
        const ok = Math.min(amt, Math.max(0, EARN_PER_MIN - sum)); if (!ok) return;
        c.earned.push({ t: now, amt: ok });
        setProfile(c, { ...c.profile, money: c.profile.money + ok, xp: c.profile.xp + Math.round(ok / 3) }); pushProfile(c); return;
      }
      case 'respawn': { c.dead = false; c.hp = 100; c.ar = 0; return; }
      case 'ping': send(c, { t: 'pong', ts: m.ts, now }); return;
    }
  }

  // ---------------------------------------------------------------- snapshots and passive income
  const snapTimer = setInterval(() => {
    const now = Date.now();
    for (const r of rooms.values()) {
      r.tick++;
      for (const [k, v] of r.vehicles) if (!v.drv && now - v.t > 10 * 60000) r.vehicles.delete(k);
      const players: NetPlayer[] = [...r.clients.values()].filter((c) => c.s.p[0] !== 0 || c.s.p[2] !== 0).map((c) => ({
        id: c.id, n: c.profile.name, p: c.s.p, r: +c.s.r.toFixed(3), v: c.s.v, m: c.s.m, veh: c.s.veh ? c.id + '/' + c.s.veh : undefined,
        hp: Math.round(c.hp), ar: Math.round(c.ar), w: c.s.w, look: lookFromEquip(c.profile.equip), a: c.s.a,
      }));
      const vehicles: NetVehicle[] = [...r.vehicles.values()].map((v) => ({ id: v.key, model: v.model, paint: v.paint, p: v.p, q: v.q, v: v.v, d: -1, drv: v.drv, hp: v.hp, owner: v.owner }));
      broadcast(r, { t: 'snap', tick: r.tick, ts: now, players, vehicles });
    }
  }, 1000 / TICK_HZ);

  const incomeTimer = setInterval(() => {
    for (const r of rooms.values()) for (const c of r.clients.values()) {
      let inc = 0; for (const id of c.profile.owned) inc += (ITEM[id]?.data?.income as number) ?? 0;
      if (inc) { setProfile(c, { ...c.profile, money: c.profile.money + inc }); pushProfile(c); send(c, { t: 'event', text: `Safehouse income +$${inc}` }); }
    }
  }, 60000);

  // ---------------------------------------------------------------- transport
  const http = createServer((req: IncomingMessage, res: ServerResponse) => {
    const players = [...rooms.values()].reduce((s, r) => s + r.clients.size, 0);
    res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
    res.end(JSON.stringify({ game: 'Grand Theft Brookline', protocol: PROTOCOL, rooms: rooms.size, players }));
    void req;
  });
  const wss = new WebSocketServer({ server: http, maxPayload: 8 * 1024 });
  let nextId = 1;
  wss.on('connection', (ws) => {
    let c: Client | null = null;
    const hello = setTimeout(() => { if (!c) ws.close(); }, 5000);
    ws.on('message', (raw) => {
      let m: C2S; try { m = JSON.parse(String(raw)); } catch { return; }
      if (!m || typeof m !== 'object') return;
      if (!c) {
        if (m.t !== 'hello') return; clearTimeout(hello);
        if (m.v !== PROTOCOL) { ws.send(JSON.stringify({ t: 'error', text: `Game version mismatch (server ${PROTOCOL}, game ${m.v}). Reload the page.` } satisfies S2C)); ws.close(); return; }
        const id = 'p' + (nextId++).toString(36) + randomBytes(2).toString('hex');
        let token = typeof m.token === 'string' && profiles[m.token] ? m.token : '';
        if (!token) { token = randomBytes(18).toString('base64url'); profiles[token] = newProfile(randomBytes(6).toString('hex'), cleanName(m.name)); dirty = true; }
        const profile = { ...profiles[token], name: cleanName(m.name) };
        c = { ws, id, token, profile, room: null, s: { p: [0, 0, 0], r: 0, v: [0, 0, 0], m: 0 }, hp: 100, ar: 0, dead: false, lastT: Date.now(), teleportT: 0, lastShot: 0, lastChat: 0, lastBoom: 0, earned: [] };
        setProfile(c, profile);
        const code = m.private && typeof m.room === 'string' ? m.room.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) : '';
        const r = code.length >= 3 ? room(code, true) : publicRoom();
        if (r.clients.size >= MAX_PER_ROOM) { send(c, { t: 'error', text: 'That session is full.' }); ws.close(); return; }
        // only one connection per profile
        for (const other of r.clients.values()) if (other.token === token) { other.ws.close(); leave(other); }
        c.room = r; r.clients.set(id, c);
        send(c, { t: 'welcome', v: PROTOCOL, you: id, token, room: r.code, private: r.priv, profile: c.profile, tick: r.tick });
        if (r.down.size) send(c, { t: 'demolish', by: '', ids: [...r.down] });
        broadcast(r, { t: 'event', text: `${c.profile.name} joined.` }, c);
        log(`${c.profile.name} joined ${r.code} (${r.clients.size} in room, level ${levelForXp(c.profile.xp)})`);
        return;
      }
      try { handle(c, m); } catch (e) { log('message error', e); }
    });
    ws.on('close', () => { clearTimeout(hello); if (c) { log(`${c.profile.name} left`); leave(c); } });
    ws.on('error', () => { /* close follows */ });
  });

  http.listen(port, () => log(`Grand Theft Brookline server on port ${(http.address() as any)?.port} · data in ${dataDir}`));
  const close = () => new Promise<void>((res) => {
    clearInterval(saveTimer); clearInterval(snapTimer); clearInterval(incomeTimer); dirty = true; save();
    for (const c of wss.clients) c.terminate();
    wss.close(); http.close(() => res());
  });
  return { http, wss, close, address: () => (http.address() as any)?.port as number };
}

// run directly: node --experimental-strip-types server/index.ts
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const s = startServer();
  const stop = () => { s.close().then(() => process.exit(0)); };
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
}
