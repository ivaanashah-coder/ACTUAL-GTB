// Street cred, like Ivaan's version: near misses, close calls with people and drifts build a combo.
// Each event adds 8 x the combo count to the bank; the bank pays out when 3.2 s pass with nothing new,
// and a crash loses it.
import type { Hud } from '../ui/hud';

export class Cred {
  combo = 0; bank = 0; t = 0; private hideT = 0;
  private cool = new Map<string, number>();
  constructor(private hud: Hud, private pay: (amount: number, combo: number) => void) {}

  /** a near miss, close call, drift or hit; `key` stops the same car or person counting twice */
  add(label: string, key?: string, amount?: number) {
    if (key) { if ((this.cool.get(key) ?? 0) > 0) return false; this.cool.set(key, 2.5); }
    this.combo++; this.t = 3.2; const v = Math.round(amount ?? 8 * this.combo); this.bank += v;
    this.hud.pop(`${label} x${this.combo}  +$${v}`, 'good');
    this.hud.combo(`COMBO x${this.combo}  $${this.bank}`); this.hideT = 0;
    return true;
  }
  /** a crash: the combo is gone */
  lose() {
    if (!this.combo) return;
    this.hud.combo('COMBO LOST', 'lost'); this.hideT = 1.6; this.combo = 0; this.bank = 0; this.t = 0;
  }
  update(dt: number) {
    for (const [k, v] of this.cool) { if (v - dt <= 0) this.cool.delete(k); else this.cool.set(k, v - dt); }
    if (this.hideT > 0) { this.hideT -= dt; if (this.hideT <= 0) this.hud.combo(null); }
    if (!this.combo) return;
    this.t -= dt;
    if (this.t <= 0) {
      const amt = this.bank, n = this.combo; this.combo = 0; this.bank = 0;
      this.pay(amt, n); this.hud.combo(`+$${amt}  COMBO x${n}`, 'paid'); this.hideT = 2;
    }
  }
}
