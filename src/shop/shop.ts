// The in-game shop, opened with I. The game keeps running behind it.
import { CATEGORIES, ITEMS, Item, ITEM, WEAPONS, Category, levelForXp } from '../../shared/catalog';
import { isTyping } from '../core/input';
import { ProfileStore } from './profile';
import { WeaponPreview } from './preview';

const ICON: Record<Category, string> = { weapons: '🔫', health: '❤️', ammo: '🎯', vehicles: '🚗', upgrades: '🔧', paint: '🎨', clothing: '👕', cosmetics: '🧢', progression: '🏠' };
const money = (n: number) => '$' + n.toLocaleString('en-US');

export interface ShopHooks { spawnVehicle(model: string): void; selectWeapon(id: string): void; consume(id: string): void; needs(id: string): boolean; click(): void; cash(): void; denied(): void }

export class Shop {
  private pv = new WeaponPreview();
  el: HTMLElement; open = false; cat: Category = 'weapons'; private sel: string | null = null; private msgT = 0;
  constructor(public store: ProfileStore, public hooks: ShopHooks) {
    this.el = document.createElement('div'); this.el.id = 'shop'; this.el.className = 'hidden';
    this.el.innerHTML = `<div class="shop-panel"><header><div class="shop-title">Brookline Supply Co.</div><div class="shop-wallet"><span id="shop-money"></span><span id="shop-level"></span></div><div id="shop-codebox"><button id="shop-code-btn" type="button">Enter code</button><form id="shop-code-form" class="hidden"><input id="shop-code" type="text" maxlength="16" placeholder="Type a code" autocomplete="off" spellcheck="false"><button type="submit">OK</button></form></div><button class="shop-x" title="Close (I or Esc)">✕</button></header>
      <nav id="shop-tabs"></nav><div class="shop-body"><div id="shop-grid"></div><aside id="shop-detail"></aside></div><footer id="shop-msg">Press I or Esc to close. The game keeps running.</footer></div>`;
    document.body.appendChild(this.el);
    this.el.querySelector('.shop-x')!.addEventListener('click', () => this.toggle(false));
    const tabs = this.el.querySelector('#shop-tabs')!;
    for (const c of CATEGORIES) { const b = document.createElement('button'); b.dataset.cat = c.id; b.innerHTML = `<span>${ICON[c.id]}</span>${c.label}`; b.onclick = () => { this.cat = c.id; this.sel = null; hooks.click(); this.render(); }; tabs.appendChild(b); }
    store.on(() => this.open && this.render());
    const code = this.el.querySelector('#shop-code') as HTMLInputElement;
    const form = this.el.querySelector('#shop-code-form') as HTMLFormElement;
    const btn = this.el.querySelector('#shop-code-btn') as HTMLButtonElement;
    const showBox = (v: boolean) => { form.classList.toggle('hidden', !v); btn.classList.toggle('hidden', v); if (v) { code.value = ''; code.focus(); } else code.blur(); };
    this.closeCode = () => showBox(false);
    btn.addEventListener('click', () => { hooks.click(); showBox(true); });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (code.value.trim().toLowerCase() === 'admin') { showBox(false); this.admin(); }
      else { code.value = ''; code.focus(); this.msg('That code does nothing.'); }
    });
    // keys typed in the box stay in the box: no shop or game shortcut sees them
    for (const ev of ['keydown', 'keyup', 'keypress']) code.addEventListener(ev, (e) => e.stopPropagation());
    code.addEventListener('keydown', (e) => { if ((e as KeyboardEvent).code === 'Escape') showBox(false); });
    addEventListener('keydown', (e) => { if (!this.open || isTyping(e)) return; if (e.code === 'Escape') { this.toggle(false); e.preventDefault(); } if (e.code.startsWith('Digit')) { const i = +e.code.slice(5) - 1; const c = CATEGORIES[i]; if (c) { this.cat = c.id; this.sel = null; this.render(); } } });
  }
  private closeCode = () => {};
  private admin() {
    this.store.makeAdmin();
    this.hooks.click();
    this.render();
    this.msg('Admin on: endless money and level 50. Everything in the shop is unlocked.');
  }
  toggle(v = !this.open) { this.open = v; if (!v) this.closeCode(); this.el.classList.toggle('hidden', !v); if (v) { document.exitPointerLock?.(); this.render(); } else this.pv.stop(); }
  private pid(it: Item) { const w = it.data?.weapon as string | undefined; if (w) return w; const m = it.data?.model as string | undefined; return it.cat === 'vehicles' && m ? 'car:' + m : undefined; }
  private pic(it: Item) { const id = this.pid(it); return id ? this.pv.still(id) : null; }

  private status(it: Item) {
    const p = this.store.profile; const lvl = levelForXp(p.xp);
    if (it.stack) return { owned: false, count: p.counts[it.id] ?? 0, locked: (it.level ?? 1) > lvl };
    return { owned: p.owned.includes(it.id), count: 0, locked: (it.level ?? 1) > lvl };
  }
  private equippedSlot(it: Item): string | null {
    const d = it.data || {}; if (d.slot) return d.slot as string;
    if (it.cat === 'paint') return d.paint !== undefined ? 'paint' : d.rims ? 'rims' : 'tint';
    return null;
  }

  render() {
    const p = this.store.profile; const lvl = levelForXp(p.xp);
    this.el.querySelector('#shop-money')!.textContent = money(p.money);
    this.el.querySelector('#shop-level')!.textContent = `Level ${lvl}`;
    this.el.querySelectorAll('#shop-tabs button').forEach((b) => b.classList.toggle('on', (b as HTMLElement).dataset.cat === this.cat));
    const grid = this.el.querySelector('#shop-grid')!; grid.innerHTML = '';
    for (const it of ITEMS.filter((i) => i.cat === this.cat)) {
      const s = this.status(it); const slot = this.equippedSlot(it); const eq = slot && p.equip[slot] === it.id;
      const c = document.createElement('button'); c.className = 'shop-card' + (this.sel === it.id ? ' sel' : '') + (s.locked ? ' locked' : '') + (s.owned ? ' owned' : '');
      const img = this.pic(it);
      c.innerHTML = `<div class="sc-ic${img ? ' pic' : ''}">${img ? `<img src="${img}" alt="">` : ICON[it.cat]}</div><div class="sc-n">${it.name}</div><div class="sc-p">${s.owned ? (eq ? 'Equipped' : 'Owned') : s.locked ? 'Level ' + it.level : money(it.price)}</div>${it.stack ? `<div class="sc-c">have ${s.count}</div>` : ''}`;
      c.onclick = () => { this.sel = it.id; this.hooks.click(); this.render(); };
      c.ondblclick = () => this.primary(it);
      grid.appendChild(c);
    }
    const det = this.el.querySelector('#shop-detail')! as HTMLElement;
    const it = this.sel ? ITEM[this.sel] : null;
    if (!it) { det.innerHTML = `<div class="sd-empty">Pick an item to see details.<br><br><b>Tips</b><br>Weapons: 1–7 or mouse wheel to switch.<br>Vehicles you own: press V to bring yours to you, twice to pick another.<br>Upgrades apply to every car you drive.</div>`; return; }
    const s = this.status(it); const slot = this.equippedSlot(it); const eq = slot && p.equip[slot] === it.id;
    const w = it.data?.weapon ? WEAPONS[it.data.weapon as string] : null;
    const stats = w ? `<div class="sd-stats">${bar('Damage', (w.dmg * w.pellets) / 220)}${bar('Fire rate', Math.min(1, 0.07 / w.rof * 1.2))}${bar('Range', Math.min(1, w.range / 700))}${bar('Accuracy', 1 - Math.min(1, w.spread * 12))}<div class="sd-ammo">Magazine ${w.mag || '—'} · ${w.ammo ? ITEM[w.ammo]?.name.replace(/ x\d+$/, '') : 'no ammo'}</div></div>` : '';
    let btn = '';
    if (s.locked) btn = `<button disabled>Unlocks at level ${it.level}</button>`;
    else if (it.cat === 'health') btn = (this.hooks.needs(it.id) ? `<button class="heal" ${p.money < it.price ? 'disabled' : ''}>${it.id === 'armor' ? 'Put it on now' : 'Heal now'} for ${money(it.price)}</button>` : '')
      + `<button class="buy" ${p.money < it.price ? 'disabled' : ''}>Buy one to carry</button>` + (s.count > 0 ? `<button class="use">Use one (${s.count})</button>` : '');
    else if (it.stack) btn = `<button class="buy">Buy for ${money(it.price)}</button>`;
    else if (!s.owned) btn = `<button class="buy" ${p.money < it.price ? 'disabled' : ''}>Buy for ${money(it.price)}</button>`;
    else if (it.cat === 'vehicles') btn = `<button class="use">Deliver it here</button>`;
    else if (it.cat === 'weapons') btn = `<button class="use">Hold it</button>`;
    else if (slot) btn = `<button class="use">${eq ? 'Take off' : 'Equip'}</button>`;
    else btn = `<button disabled>Owned</button>`;
    const wid = this.pid(it); const has3d = !!(wid && this.pic(it));
    det.innerHTML = `${has3d ? '<canvas class="sd-view" width="480" height="300"></canvas>' : `<div class="sd-ic">${ICON[it.cat]}</div>`}<h3>${it.name}</h3><p>${it.desc}</p>${stats}<div class="sd-act">${btn}</div>`;
    const cv = det.querySelector('.sd-view') as HTMLCanvasElement | null; if (cv && wid) this.pv.start(wid, cv); else this.pv.stop();
    det.querySelector('.buy')?.addEventListener('click', () => this.buy(it));
    det.querySelector('.heal')?.addEventListener('click', async () => { if (await this.buy(it)) this.hooks.consume(it.id); });
    det.querySelector('.use')?.addEventListener('click', () => this.use(it));
  }
  private primary(it: Item) { const s = this.status(it); if (it.cat === 'health' && this.hooks.needs(it.id)) { void this.buy(it).then((ok) => ok && this.hooks.consume(it.id)); return; } if (!s.owned || it.stack) this.buy(it); else this.use(it); }
  private async buy(it: Item) {
    const r = await this.store.buy(it.id);
    if (r.ok) { this.hooks.cash(); this.msg(`Bought ${it.name}.`); const w = it.data?.weapon as string | undefined; if (w) this.hooks.selectWeapon(w); return true; }
    this.hooks.denied(); this.msg(r.reason || 'Could not buy that.'); return false;
  }
  private use(it: Item) {
    const slot = this.equippedSlot(it); const p = this.store.profile;
    if (it.cat === 'vehicles') { this.hooks.spawnVehicle(it.data!.model as string); this.toggle(false); return; }
    if (it.cat === 'weapons') { this.hooks.selectWeapon(it.data!.weapon as string); this.msg(`Holding ${it.name}.`); return; }
    if (it.cat === 'health') { this.hooks.consume(it.id); return; }
    if (slot) { this.store.equip(slot, p.equip[slot] === it.id ? null : it.id); this.hooks.click(); }
  }
  msg(t: string) { const m = this.el.querySelector('#shop-msg')!; m.textContent = t; clearTimeout(this.msgT); this.msgT = window.setTimeout(() => (m.textContent = 'Press I or Esc to close. The game keeps running.'), 3500); }
}
function bar(label: string, v: number) { return `<div class="sd-bar"><span>${label}</span><i><b style="width:${Math.round(Math.max(0.04, Math.min(1, v)) * 100)}%"></b></i></div>`; }
