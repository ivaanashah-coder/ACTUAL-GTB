// HUD: money, health/armor, weapon and ammo, speed, minimap (from the overview map), full map,
// location name, messages, crosshair, sniper scope, chat and the settings menu.
import { Settings, PRESETS, Quality, saveSettings } from '../core/settings';
import { isTyping } from '../core/input';

export interface Blip { x: number; z: number; color: string; label?: string; size?: number; /** draw a filled area of this radius in metres instead of a dot */ ring?: number }

export class Hud {
  el: HTMLElement; mini: HTMLCanvasElement; big: HTMLCanvasElement; mapImg: HTMLImageElement | null = null;
  private toasts: HTMLElement; private chatLog: HTMLElement; private chatIn: HTMLInputElement; chatting = false;
  menuOpen = false; bigMap = false; onChat?: (t: string) => void; onSettings?: (s: Settings) => void; onTeleport?: (x: number, z: number) => void; onWaypoint?: (x: number, z: number) => void; route: number[] | null = null; routeColor = '#c04bff'; waypoint: { x: number; z: number } | null = null; onMenuAction?: (a: string) => void; onFullscreen?: () => void; labels: { x: number; z: number; a: number; n: string; L: number }[] = []; swallowT = false;
  constructor(public W: number, public H: number, overviewUrl: string) {
    this.el = document.createElement('div'); this.el.id = 'hud';
    this.el.innerHTML = `
      <div id="hud-tl"><div id="hud-loc"></div><div id="hud-clock"></div></div>
      <div id="hud-tr"><div id="hud-wanted"><i></i><i></i><i></i><i></i><i></i></div><div id="hud-money">$0</div><div id="hud-lvl"></div><div id="hud-wep"><span id="hud-wname"></span><span id="hud-ammo"></span></div>
        <div class="hud-bar hp"><b id="hud-hp"></b></div><div class="hud-bar ar"><b id="hud-ar"></b></div></div>
      <canvas id="hud-mini" width="220" height="220"></canvas>
      <div id="hud-speed"><b id="hud-kmh">0</b><span>mph</span><div id="hud-nitro"><b></b></div></div>
      <div id="hud-cross"></div><div id="hud-scope"></div><div id="hud-hit"></div><div id="hud-combo"></div><div id="hud-banner"></div><div id="hud-pops"></div>
      <div id="hud-toasts"></div><div id="hud-help"></div><div id="hud-mission"><b></b><span></span><i></i></div>
      <div id="hud-chat"><div id="hud-chatlog"></div><input id="hud-chatin" maxlength="160" placeholder="Say something (Enter to send, Esc to cancel)"></div>
      <div id="hud-net"></div><div id="hud-fps"></div>
      <canvas id="hud-big" class="hidden"></canvas><div id="hud-keys"></div><button id="hud-fs" title="Full screen (O)">⛶</button>
      <div id="hud-dead" class="hidden"><h1>WASTED</h1><p>Respawning…</p></div>
      <div id="hud-menu" class="hidden"></div>`;
    document.body.appendChild(this.el);
    this.mini = this.el.querySelector('#hud-mini')!; this.big = this.el.querySelector('#hud-big')!;
    this.toasts = this.el.querySelector('#hud-toasts')!; this.chatLog = this.el.querySelector('#hud-chatlog')!; this.chatIn = this.el.querySelector('#hud-chatin')!;
    const img = new Image(); img.src = overviewUrl; img.onload = () => (this.mapImg = img);
    this.chatIn.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.code === 'Enter') { const t = this.chatIn.value.trim(); if (t) this.onChat?.(t); this.closeChat(); } if (e.code === 'Escape') this.closeChat(); });
    this.initMap();
  }
  openChat() { this.chatting = true; this.el.querySelector('#hud-chat')!.classList.add('open'); this.chatIn.value = ''; document.exitPointerLock?.(); setTimeout(() => this.chatIn.focus(), 0); }
  closeChat() { this.chatting = false; this.el.querySelector('#hud-chat')!.classList.remove('open'); this.chatIn.blur(); }
  chat(from: string, text: string) { const d = document.createElement('div'); d.innerHTML = `<b></b> <span></span>`; d.querySelector('b')!.textContent = from + ':'; d.querySelector('span')!.textContent = text; this.chatLog.appendChild(d); while (this.chatLog.children.length > 8) this.chatLog.firstChild!.remove(); setTimeout(() => d.classList.add('old'), 12000); }
  toast(t: string, kind = '') { const d = document.createElement('div'); d.className = 'toast ' + kind; d.textContent = t; this.toasts.appendChild(d); setTimeout(() => d.classList.add('out'), 3800); setTimeout(() => d.remove(), 4400); while (this.toasts.children.length > 5) this.toasts.firstChild!.remove(); }
  /** the mission timer at the top of the screen, or null to hide it */
  private misKey = '';
  mission(m: { title: string; time: string; sub: string; warn?: boolean } | null) {
    const k = m ? m.title + m.time + m.sub + (m.warn ? 1 : 0) : ''; if (k === this.misKey) return; this.misKey = k;
    const el = this.el.querySelector('#hud-mission') as HTMLElement; el.className = m ? 'on' + (m.warn ? ' warn' : '') : ''; this.toasts.style.top = m ? '104px' : '';
    if (m) { el.querySelector('b')!.textContent = m.title; el.querySelector('span')!.textContent = m.time; el.querySelector('i')!.textContent = m.sub; }
  }
  help(t: string) { (this.el.querySelector('#hud-help') as HTMLElement).textContent = t; }
  /** street-cred style pop on the right: "NEAR MISS x3" */
  pop(t: string, kind = '') { const box = this.el.querySelector('#hud-pops') as HTMLElement; const d = document.createElement('div'); d.className = 'pop ' + kind; d.textContent = t; box.appendChild(d); setTimeout(() => d.remove(), 1500); while (box.children.length > 4) box.firstChild!.remove(); }
  /** the running combo and its cash, or null to hide it */
  /** big centre text, e.g. a race countdown; null hides it */
  banner(t: string | null, kind = '') { const c = this.el.querySelector('#hud-banner') as HTMLElement; if (t) c.textContent = t; c.className = t ? 'on ' + kind : ''; }
  combo(t: string | null, kind = '') { const c = this.el.querySelector('#hud-combo') as HTMLElement; c.textContent = t ?? ''; c.className = t ? 'on ' + kind : kind; }
  hitMarker() { const h = this.el.querySelector('#hud-hit') as HTMLElement; h.classList.remove('on'); void h.offsetWidth; h.classList.add('on'); }
  dead(v: boolean, title = 'WASTED', sub = 'Respawning…') {
    const el = this.el.querySelector('#hud-dead')!; el.classList.toggle('hidden', !v); el.classList.toggle('busted', title === 'BUSTED');
    if (v) { el.querySelector('h1')!.textContent = title; el.querySelector('p')!.textContent = sub; }
  }
  private wantedN = -1; private wantedF = false;
  /** wanted stars, top right; they blink while the police have lost sight of you */
  wanted(n: number, flash: boolean) {
    if (n === this.wantedN && flash === this.wantedF) return; this.wantedN = n; this.wantedF = flash;
    const w = this.el.querySelector('#hud-wanted') as HTMLElement; w.classList.toggle('on', n > 0); w.classList.toggle('flash', flash);
    w.querySelectorAll('i').forEach((s, i) => s.classList.toggle('lit', i < n));
  }
  net(t: string) { (this.el.querySelector('#hud-net') as HTMLElement).textContent = t; }

  set(s: { money: number; level: number; hp: number; ar: number; weapon: string; ammo: string; loc: string; clock: string; speed: number | null; nitro: number | null; aiming: boolean; scoped: boolean; fps?: number }) {
    const q = (id: string) => this.el.querySelector('#' + id) as HTMLElement;
    q('hud-money').textContent = '$' + Math.floor(s.money).toLocaleString('en-US'); q('hud-lvl').textContent = 'Level ' + s.level;
    q('hud-hp').style.width = s.hp + '%'; q('hud-ar').style.width = s.ar + '%'; q('hud-wname').textContent = s.weapon; q('hud-ammo').textContent = s.ammo;
    q('hud-loc').textContent = s.loc; q('hud-clock').textContent = s.clock;
    q('hud-speed').style.display = s.speed === null ? 'none' : ''; if (s.speed !== null) q('hud-kmh').textContent = String(Math.round(Math.abs(s.speed) * 2.237));
    const nb = q('hud-nitro'); nb.style.display = s.nitro === null ? 'none' : ''; if (s.nitro !== null) (nb.firstChild as HTMLElement).style.width = s.nitro * 100 + '%';
    q('hud-cross').style.opacity = s.aiming && !s.scoped ? '1' : '0.35'; q('hud-scope').style.display = s.scoped ? 'block' : 'none';
    q('hud-fps').textContent = s.fps ? s.fps + ' fps' : '';
  }

  drawMap(px: number, pz: number, heading: number, blips: Blip[]) {
    const c = this.mini.getContext('2d')!; const S = this.mini.width; const R = 260; // metres shown from centre
    c.save(); c.clearRect(0, 0, S, S); c.beginPath(); c.arc(S / 2, S / 2, S / 2 - 2, 0, Math.PI * 2); c.clip();
    c.fillStyle = '#29352a'; c.fillRect(0, 0, S, S);
    c.translate(S / 2, S / 2); c.rotate(-heading); const k = S / 2 / R; c.scale(k, k); c.translate(-px, -pz);
    if (this.mapImg) c.drawImage(this.mapImg, 0, 0, this.W, this.H);
    if (this.route) { c.lineJoin = 'round'; c.lineCap = 'round'; c.strokeStyle = 'rgba(0,0,0,.55)'; c.lineWidth = 9 / k; this.path(c, this.route); c.stroke(); c.strokeStyle = this.routeColor; c.lineWidth = 5.5 / k; this.path(c, this.route); c.stroke(); }
    for (const b of blips) if (b.ring) { c.globalAlpha = 0.28; c.fillStyle = b.color; c.beginPath(); c.arc(b.x, b.z, b.ring, 0, Math.PI * 2); c.fill(); c.globalAlpha = 0.8; c.strokeStyle = b.color; c.lineWidth = 2 / k; c.stroke(); c.globalAlpha = 1; }
    for (const b of blips) if (!b.ring) { c.fillStyle = b.color; c.beginPath(); c.arc(b.x, b.z, (b.size ?? 5) / k, 0, Math.PI * 2); c.fill(); }
    if (this.waypoint) { c.fillStyle = '#c04bff'; c.strokeStyle = '#fff'; c.lineWidth = 2 / k; c.beginPath(); c.arc(this.waypoint.x, this.waypoint.z, 7 / k, 0, Math.PI * 2); c.fill(); c.stroke(); }
    c.restore();
    // a waypoint off the edge of the minimap: an arrow on the rim pointing at it
    if (this.waypoint) {
      const dx = this.waypoint.x - px, dz = this.waypoint.z - pz; const d = Math.hypot(dx, dz);
      if (d > R * 0.92) { const a = Math.atan2(dz, dx) - heading; const r = S / 2 - 12; c.save(); c.translate(S / 2 + Math.cos(a) * r, S / 2 + Math.sin(a) * r); c.rotate(a); c.fillStyle = '#c04bff'; c.strokeStyle = '#fff'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(8, 0); c.lineTo(-6, -6); c.lineTo(-6, 6); c.closePath(); c.fill(); c.stroke(); c.restore(); }
    }
    c.save(); c.translate(S / 2, S / 2); c.fillStyle = '#fff'; c.strokeStyle = '#000'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(0, -9); c.lineTo(6, 7); c.lineTo(0, 3); c.lineTo(-6, 7); c.closePath(); c.fill(); c.stroke(); c.restore();
    c.save(); c.translate(S / 2, S / 2); c.rotate(-heading); c.fillStyle = '#fff'; c.font = 'bold 13px system-ui'; c.textAlign = 'center'; c.fillText('N', 0, -S / 2 + 16); c.restore();
    c.strokeStyle = 'rgba(255,255,255,.6)'; c.lineWidth = 3; c.beginPath(); c.arc(S / 2, S / 2, S / 2 - 2, 0, Math.PI * 2); c.stroke();
    this.mv.px = px; this.mv.pz = pz;
    if (this.bigMap) this.drawBig(px, pz, heading, blips);
  }
  private path(c: CanvasRenderingContext2D, r: number[], X = (x: number) => x, Y = (z: number) => z) { c.beginPath(); c.moveTo(X(r[0]), Y(r[1])); for (let i = 2; i < r.length; i += 2) c.lineTo(X(r[i]), Y(r[i + 1])); }
  // ---- full map: scroll to zoom, drag to move, click or press T to teleport to the spot under the cursor
  private mv = { cx: 0, cz: 0, s: 0.5, drag: null as null | { x: number; y: number; cx: number; cz: number }, moved: 0, mx: -1, my: -1, px: 0, pz: 0 };
  private initMap() {
    const c = this.big; const M = this.mv;
    const world = (cx: number, cy: number) => { const r = c.getBoundingClientRect(); return { x: M.cx + (cx - r.left - r.width / 2) / M.s, z: M.cz + (cy - r.top - r.height / 2) / M.s }; };
    c.addEventListener('wheel', (e) => { e.preventDefault(); this.zoomMap(e.deltaY < 0 ? 1.25 : 0.8, e.clientX, e.clientY); }, { passive: false });
    c.addEventListener('mousedown', (e) => { if (e.button === 0) { M.drag = { x: e.clientX, y: e.clientY, cx: M.cx, cz: M.cz }; M.moved = 0; } });
    c.addEventListener('contextmenu', (e) => { e.preventDefault(); if (!this.bigMap) return; const w = world(e.clientX, e.clientY); this.onWaypoint?.(w.x, w.z); });
    addEventListener('mousemove', (e) => {
      M.mx = e.clientX; M.my = e.clientY;
      if (M.drag) { const dx = e.clientX - M.drag.x, dy = e.clientY - M.drag.y; M.moved = Math.max(M.moved, Math.hypot(dx, dy)); M.cx = M.drag.cx - dx / M.s; M.cz = M.drag.cz - dy / M.s; }
    });
    addEventListener('mouseup', (e) => {
      if (!M.drag) return; const was = M.moved; M.drag = null;
      if (this.bigMap && was < 5 && e.button === 0) { const w = world(e.clientX, e.clientY); this.onTeleport?.(w.x, w.z); }
    });
    addEventListener('keydown', (e) => {
      if (!this.bigMap || isTyping(e)) return;
      if (e.code === 'KeyG' && M.mx >= 0) { const w = world(M.mx, M.my); this.onWaypoint?.(w.x, w.z); }
      else if (e.code === 'KeyT' && M.mx >= 0) { this.swallowT = true; const w = world(M.mx, M.my); this.onTeleport?.(w.x, w.z); }
      else if (e.code === 'Equal' || e.code === 'NumpadAdd') this.zoomMap(1.5);
      else if (e.code === 'Minus' || e.code === 'NumpadSubtract') this.zoomMap(1 / 1.5);
      else if (e.code === 'Space') { M.cx = M.px; M.cz = M.pz; e.preventDefault(); }
    });
    const fs = this.el.querySelector('#hud-fs') as HTMLElement; fs.addEventListener('click', () => this.onFullscreen?.());
  }
  private zoomMap(f: number, sx?: number, sy?: number) {
    const M = this.mv; const r = this.big.getBoundingClientRect(); sx ??= r.left + r.width / 2; sy ??= r.top + r.height / 2;
    const wx = M.cx + (sx - r.left - r.width / 2) / M.s, wz = M.cz + (sy - r.top - r.height / 2) / M.s;
    M.s = Math.min(8, Math.max(0.06, M.s * f));
    M.cx = wx - (sx - r.left - r.width / 2) / M.s; M.cz = wz - (sy - r.top - r.height / 2) / M.s;
  }
  /** a small list to choose from with a click or a number key; Esc closes it. `del` adds a remove button to a row. */
  picking = false; private pickEl: HTMLDivElement | null = null; private pickKey: ((e: KeyboardEvent) => void) | null = null;
  pick(title: string, items: { label: string; sub?: string; swatch?: string; del?: string }[], onPick: (i: number) => void, onDel?: (i: number) => void) {
    this.closePick();
    const d = document.createElement('div'); d.id = 'hud-pick';
    const h = document.createElement('div'); h.className = 'pick-title'; h.textContent = title; d.appendChild(h);
    items.forEach((it, i) => {
      const r = document.createElement('div'); r.className = 'pick-row';
      const k = document.createElement('span'); k.className = 'pick-key'; k.textContent = i < 9 ? String(i + 1) : ''; r.appendChild(k);
      if (it.swatch) { const sw = document.createElement('span'); sw.className = 'pick-sw'; sw.style.background = it.swatch; r.appendChild(sw); }
      const t = document.createElement('span'); t.className = 'pick-label'; t.textContent = it.label; r.appendChild(t);
      if (it.sub) { const u = document.createElement('span'); u.className = 'pick-sub'; u.textContent = it.sub; r.appendChild(u); }
      if (it.del && onDel) { const b = document.createElement('button'); b.className = 'pick-del'; b.textContent = it.del; b.onclick = (e) => { e.stopPropagation(); this.closePick(); onDel(i); }; r.appendChild(b); }
      r.onclick = () => { this.closePick(); onPick(i); };
      d.appendChild(r);
    });
    const f = document.createElement('div'); f.className = 'pick-foot'; f.textContent = 'Click or press a number · Esc to close'; d.appendChild(f);
    this.el.appendChild(d); this.pickEl = d; this.picking = true; document.exitPointerLock?.();
    this.pickKey = (e: KeyboardEvent) => {
      if (isTyping(e)) return;
      if (e.code === 'Escape') { e.preventDefault(); this.closePick(); return; }
      const n = /^Digit([1-9])$/.exec(e.code); if (n) { const i = +n[1] - 1; if (i < items.length) { e.preventDefault(); this.closePick(); onPick(i); } }
    };
    window.addEventListener('keydown', this.pickKey, true);
  }
  closePick() {
    if (this.pickKey) window.removeEventListener('keydown', this.pickKey, true); this.pickKey = null;
    this.pickEl?.remove(); this.pickEl = null; if (this.picking) setTimeout(() => { this.picking = false; }, 0);
  }
  toggleBig(v = !this.bigMap) {
    this.bigMap = v; this.big.classList.toggle('hidden', !v);
    if (v) { document.exitPointerLock?.(); const M = this.mv; M.cx = M.px; M.cz = M.pz; M.s = Math.min(innerWidth, innerHeight) / 1400; }
  }
  private drawBig(px: number, pz: number, heading: number, blips: Blip[]) {
    const c = this.big.getContext('2d')!; const M = this.mv; const dpr = Math.min(2, devicePixelRatio || 1);
    const VW = innerWidth, VH = innerHeight;
    if (this.big.width !== Math.round(VW * dpr) || this.big.height !== Math.round(VH * dpr)) { this.big.width = Math.round(VW * dpr); this.big.height = Math.round(VH * dpr); }
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.fillStyle = '#1b2230'; c.fillRect(0, 0, VW, VH);
    const X = (x: number) => VW / 2 + (x - M.cx) * M.s, Y = (z: number) => VH / 2 + (z - M.cz) * M.s;
    c.imageSmoothingEnabled = true;
    if (this.mapImg) c.drawImage(this.mapImg, X(0), Y(0), this.W * M.s, this.H * M.s);
    // street names: more appear as you zoom in
    if (M.s > 0.35) {
      const used: number[][] = []; c.font = `600 ${Math.min(15, Math.max(10, M.s * 9))}px system-ui`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineWidth = 3; c.strokeStyle = 'rgba(0,0,0,.75)'; c.fillStyle = '#fff';
      for (const l of this.labels) {
        if (l.L * M.s < 60) continue; const x = X(l.x), y = Y(l.z); if (x < -50 || y < -20 || x > VW + 50 || y > VH + 20) continue;
        if (used.some((u) => Math.abs(u[0] - x) < 120 && Math.abs(u[1] - y) < 18)) continue; used.push([x, y]);
        let a = l.a; if (a > Math.PI / 2) a -= Math.PI; if (a < -Math.PI / 2) a += Math.PI;
        c.save(); c.translate(x, y); c.rotate(a); c.strokeText(l.n, 0, 0); c.fillText(l.n, 0, 0); c.restore();
      }
    }
    if (this.route) { c.lineJoin = 'round'; c.lineCap = 'round'; c.strokeStyle = 'rgba(0,0,0,.6)'; c.lineWidth = 8; this.path(c, this.route, X, Y); c.stroke(); c.strokeStyle = this.routeColor; c.lineWidth = 4.5; this.path(c, this.route, X, Y); c.stroke(); }
    if (this.waypoint) { const x = X(this.waypoint.x), y = Y(this.waypoint.z); c.fillStyle = '#c04bff'; c.strokeStyle = '#fff'; c.lineWidth = 2.5; c.beginPath(); c.moveTo(x, y); c.lineTo(x - 9, y - 16); c.arc(x, y - 18, 9, Math.PI * 0.8, Math.PI * 0.2); c.closePath(); c.fill(); c.stroke(); }
    for (const b of blips) if (b.ring) { const x = X(b.x), y = Y(b.z), r = Math.abs(X(b.x + b.ring) - x); c.globalAlpha = 0.26; c.fillStyle = b.color; c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill(); c.globalAlpha = 0.85; c.strokeStyle = b.color; c.lineWidth = 2; c.stroke(); c.globalAlpha = 1; }
    for (const b of blips) {
      if (b.ring) continue;
      const x = X(b.x), y = Y(b.z); c.fillStyle = b.color; c.strokeStyle = '#000'; c.lineWidth = 2; c.beginPath(); c.arc(x, y, (b.size ?? 5) + 1, 0, Math.PI * 2); c.fill(); c.stroke();
      if (b.label && M.s > 0.25) { c.font = '600 13px system-ui'; c.textAlign = 'left'; c.lineWidth = 3; c.strokeStyle = 'rgba(0,0,0,.8)'; c.fillStyle = '#fff'; c.strokeText(b.label, x + 10, y); c.fillText(b.label, x + 10, y); }
    }
    c.save(); c.translate(X(px), Y(pz)); c.rotate(heading); c.fillStyle = '#ffd84a'; c.strokeStyle = '#000'; c.lineWidth = 2; c.beginPath(); c.moveTo(0, -12); c.lineTo(8, 9); c.lineTo(0, 4); c.lineTo(-8, 9); c.closePath(); c.fill(); c.stroke(); c.restore();
    // cursor: where a click or T will take you
    if (M.mx >= 0 && !M.drag) {
      c.strokeStyle = '#7fd0ff'; c.lineWidth = 2; c.beginPath(); c.arc(M.mx, M.my, 9, 0, Math.PI * 2); c.moveTo(M.mx - 15, M.my); c.lineTo(M.mx - 5, M.my); c.moveTo(M.mx + 5, M.my); c.lineTo(M.mx + 15, M.my); c.moveTo(M.mx, M.my - 15); c.lineTo(M.mx, M.my - 5); c.moveTo(M.mx, M.my + 5); c.lineTo(M.mx, M.my + 15); c.stroke();
    }
    c.fillStyle = 'rgba(10,12,16,.82)'; c.fillRect(0, 0, VW, 42);
    c.font = '800 17px system-ui'; c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillStyle = '#ffd36e'; c.fillText('BROOKLINE', 16, 21);
    c.font = '13px system-ui'; c.fillStyle = '#dde'; c.fillText('Scroll or + / − to zoom · drag to move · click or T to teleport · right-click or G to set a GPS waypoint (again to clear) · Space to centre on you · M to close', 130, 21);
  }
  /** The keys bar along the bottom of the screen, like Ivaan's version. */
  keys(list: [string, string][]) {
    const html = list.map(([k, t]) => `<span><kbd>${k}</kbd>${t}</span>`).join('');
    const el = this.el.querySelector('#hud-keys') as HTMLElement; if (el.dataset.h !== html) { el.dataset.h = html; el.innerHTML = html; }
  }

  private playerRows(list: { id: string; name: string; where: string; dist: number }[]) {
    const esc = (t: string) => t.replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
    return list.length ? list.map((o) => `<div class="mp-row"><span class="mp-name">${esc(o.name)}</span><span class="mp-where">${esc(o.where)} · ${o.dist < 1000 ? Math.round(o.dist) + ' m' : (o.dist / 1000).toFixed(1) + ' km'} away</span><button data-a="tpp:${esc(o.id)}">Teleport</button></div>`).join('')
      : '<p class="menu-net">No one else is here yet. Friends can join the same city from their menu.</p>';
  }
  /** refresh just the player list while the menu is open, so sliders and the name box are left alone */
  menuPlayers(list: { id: string; name: string; where: string; dist: number }[]) {
    const box = this.el.querySelector('#hud-menu .menu-players') as HTMLElement | null; if (!box || !this.menuOpen) return;
    const html = this.playerRows(list); if (box.innerHTML === html) return; box.innerHTML = html;
    box.querySelectorAll('[data-a]').forEach((b) => b.addEventListener('click', () => this.onMenuAction?.((b as HTMLElement).dataset.a!)));
  }
  menu(open: boolean, s?: Settings, extra?: { room: string; players: number; online: boolean; others?: { id: string; name: string; where: string; dist: number }[] }) {
    this.menuOpen = open; const m = this.el.querySelector('#hud-menu') as HTMLElement; m.classList.toggle('hidden', !open);
    if (!open || !s) return; document.exitPointerLock?.();
    const opt = (k: string, label: string, html: string) => `<label><span>${label}</span>${html}</label>`;
    m.innerHTML = `<div class="menu-panel"><h2>Paused menu <small>(the world keeps running)</small></h2>
      <div class="menu-cols"><section><h3>Graphics</h3>
      ${opt('quality', 'Preset', `<select data-k="quality">${(['low', 'medium', 'high', 'ultra'] as Quality[]).map((q) => `<option ${s.quality === q ? 'selected' : ''}>${q}</option>`).join('')}</select>`)}
      ${opt('shadows', 'Shadows', `<input type="checkbox" data-k="shadows" ${s.shadows ? 'checked' : ''}>`)}
      ${opt('autoResolution', 'Keep it smooth (auto resolution)', `<input type="checkbox" data-k="autoResolution" ${s.autoResolution ? 'checked' : ''}>`)}
      ${opt('ambientOcclusion', 'Ambient occlusion', `<input type="checkbox" data-k="ambientOcclusion" ${s.ambientOcclusion ? 'checked' : ''}>`)}
      ${opt('antialias', 'Anti-aliasing', `<input type="checkbox" data-k="antialias" ${s.antialias ? 'checked' : ''}>`)}
      ${opt('resolutionScale', 'Resolution', `<input type="range" min="0.5" max="1.5" step="0.05" data-k="resolutionScale" value="${s.resolutionScale}">`)}
      ${opt('viewDistance', 'View distance', `<input type="range" min="600" max="4000" step="100" data-k="viewDistance" value="${s.viewDistance}">`)}
      ${opt('tileRadius', 'Detail radius', `<input type="range" min="1" max="4" step="1" data-k="tileRadius" value="${s.tileRadius}">`)}
      ${opt('fov', 'Field of view', `<input type="range" min="55" max="100" step="1" data-k="fov" value="${s.fov}">`)}
      ${opt('showFps', 'Show FPS', `<input type="checkbox" data-k="showFps" ${s.showFps ? 'checked' : ''}>`)}
      </section><section><h3>Controls and sound</h3>
      ${opt('mouseSens', 'Mouse sensitivity', `<input type="range" min="0.2" max="3" step="0.05" data-k="mouseSens" value="${s.mouseSens}">`)}
      ${opt('invertY', 'Invert mouse Y', `<input type="checkbox" data-k="invertY" ${s.invertY ? 'checked' : ''}>`)}
      ${opt('volume', 'Volume', `<input type="range" min="0" max="1" step="0.05" data-k="volume" value="${s.volume}">`)}
      ${opt('name', 'Your name', `<input type="text" maxlength="16" data-k="name" value="${s.name.replace(/"/g, '')}">`)}
      <h3>Multiplayer</h3><p class="menu-net">${extra?.online ? `Online in the <b>public city</b> with ${extra.players} player${extra.players === 1 ? '' : 's'} (8 maximum). Everyone who plays joins this same city.` : 'Not connected to the public city right now. Everyone plays in one shared city; press Join to try again.'}</p>
      <div class="menu-btns"><button data-a="public">${extra?.online ? 'Rejoin the public city' : 'Join the public city'}</button></div>
      ${extra?.online ? `<div class="menu-players">${this.playerRows(extra.others ?? [])}</div>` : ''}
      <h3>Travel</h3><div class="menu-btns"><button data-a="tp:coolidge">Coolidge Corner</button><button data-a="tp:o_7">Georges Island</button></div>
      </section></div>
      <div class="menu-foot"><button data-a="resume" class="primary">Resume</button><button data-a="fullscreen">Full screen (O)</button><a href="./">Back to the start screen</a><a href="./classic/">Play Ivaan's version</a></div>
      <details><summary>Controls</summary><p>WASD move · double-tap W (hold) sprint · Space jump · C crouch · mouse look · left click shoot · Shift or right click aim / scope · R reload · K heal (bandages or first aid kit) · 1–7 or wheel weapons · F enter/leave or take a parked car · V bring your car right to you (twice: pick another) · H lights / siren · Tab camera view · Shift nitro (driving) · Space handbrake (on a motorbike: hop; in the air S backflip, W frontflip, A/D spin) · I shop · M map · T teleport (map: click or T on a spot) · Enter chat · O full screen · Esc menu</p></details></div>`;
    m.querySelectorAll('[data-k]').forEach((el) => el.addEventListener('change', () => {
      const i = el as HTMLInputElement; const k = i.dataset.k as keyof Settings; const v = i.type === 'checkbox' ? i.checked : i.type === 'range' ? +i.value : i.value;
      let ns: Settings = { ...s, [k]: v } as Settings; if (k === 'quality') ns = { ...ns, ...PRESETS[v as Quality] };
      Object.assign(s, ns); saveSettings(s); this.onSettings?.(s); if (k === 'quality') this.menu(true, s, extra);
    }));
    m.querySelectorAll('[data-a]').forEach((b) => b.addEventListener('click', () => this.onMenuAction?.((b as HTMLElement).dataset.a!)));
  }
}
