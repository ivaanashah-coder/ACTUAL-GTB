// The player's profile (money, XP, owned items, ammo, equipped items). Online the server owns it and
// this mirrors it; offline it lives in localStorage and the same purchase rule runs locally.
import { Profile, applyPurchase, newProfile, ITEM, levelForXp } from '../../shared/catalog';

const KEY = 'gtb.profile.v2';
export type BuyFn = (item: string) => Promise<{ ok: boolean; reason?: string }>;

/** typing "admin" in the shop: endless money and the top level, kept on this device */
export const ADMIN_MONEY = 999_999_999;
export const ADMIN_LEVEL = 50;
const ADMIN_KEY = 'gtb.admin';

export class ProfileStore {
  profile: Profile; online = false; remoteBuy: BuyFn | null = null; remoteEquip: ((slot: string, item: string | null) => void) | null = null;
  private subs: ((p: Profile) => void)[] = [];
  constructor(name: string) {
    let p: Profile | null = null; try { p = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { /* ignore */ }
    this.profile = p && p.owned ? p : newProfile('local-' + Math.random().toString(36).slice(2, 10), name);
  }
  on(f: (p: Profile) => void) { this.subs.push(f); f(this.profile); }
  set(p: Profile) {
    if (this.admin && p.money < ADMIN_MONEY) p = { ...p, money: ADMIN_MONEY }; // spending never runs it down
    this.profile = p; if (!this.online) this.save(); for (const f of this.subs) f(p);
  }
  get admin() { if (this.adminNow) return true; try { return localStorage.getItem(ADMIN_KEY) === '1'; } catch { return false; } }
  /** endless money and the top level */
  makeAdmin() {
    try { localStorage.setItem(ADMIN_KEY, '1'); } catch { /* private mode: still applies for this visit */ }
    const xp = Math.max(this.profile.xp, (ADMIN_LEVEL - 1) ** 2 * 250);
    this.adminNow = true;
    this.set({ ...this.profile, money: ADMIN_MONEY, xp });
  }
  private adminNow = false;
  save() { try { localStorage.setItem(KEY, JSON.stringify(this.profile)); } catch { /* private mode */ } }
  get level() { return levelForXp(this.profile.xp); }
  owns(id: string) { return this.profile.owned.includes(id); }
  count(id: string) { return this.profile.counts[id] ?? 0; }

  async buy(id: string) {
    if (this.online && this.remoteBuy) return this.remoteBuy(id);
    const r = applyPurchase(this.profile, id); if (!r.ok) return { ok: false, reason: r.reason };
    this.set(r.profile); return { ok: true };
  }
  equip(slot: string, id: string | null) {
    const p = { ...this.profile, equip: { ...this.profile.equip } }; if (id) p.equip[slot] = id; else delete p.equip[slot];
    if (this.online && this.remoteEquip) this.remoteEquip(slot, id);
    this.set(p);
  }
  /** local-only changes (offline mode): spending ammo, earning money */
  useCount(id: string, n = 1) { if (this.online) { this.profile.counts[id] = Math.max(0, this.count(id) - n); return; } const p = { ...this.profile, counts: { ...this.profile.counts } }; p.counts[id] = Math.max(0, (p.counts[id] ?? 0) - n); this.set(p); }
  earnLocal(money: number, xp: number) { if (this.online) return; this.set({ ...this.profile, money: this.profile.money + money, xp: this.profile.xp + xp }); }

  /** car modifications from owned upgrades and equipped paint */
  carMods() {
    const o = (id: string) => this.owns(id); const eq = this.profile.equip;
    const paint = eq.paint ? '#' + ((ITEM[eq.paint]?.data?.paint as number) ?? 0).toString(16).padStart(6, '0') : undefined;
    return { engine: o('u_engine2') ? 2 : o('u_engine1') ? 1 : 0, turbo: o('u_turbo'), brakes: o('u_brakes'), tires: o('u_tires'), suspension: o('u_suspension'), armor: o('u_armor'), nitro: o('u_nitro'),
      paint, rims: !!eq.rims, tint: !!eq.tint, matte: eq.paint === 'p_matte' };
  }
  weapons() { const w = ['fists']; for (const id of this.profile.owned) { const d = ITEM[id]?.data?.weapon as string | undefined; if (d) w.push(d); } return w; }
}
