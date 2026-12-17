// Motorcycle tricks: while the bike is in the air we add up how far it has turned end over end (flips)
// and around the vertical (spins). Land on the wheels and each full turn pays; land on your head and you
// bail. Pure maths on plain numbers so it can be tested without the game.

export interface TrickResult {
  /** what to show, e.g. "Double backflip + 360" */
  name: string;
  pay: number;
  air: number;
  backflips: number;
  frontflips: number;
  spins: number;
  bailed: boolean;
}

export const TRICK_PAY = { backflip: 250, frontflip: 300, spin: 150, perAirSecond: 40, minAir: 0.6 };

const TAU = Math.PI * 2;
/** a turn counts when it gets within this much of a whole turn (about 55 degrees) */
const SLACK = 0.95;

function whole(turned: number) { return Math.floor((Math.abs(turned) + SLACK) / TAU); }
const times = (n: number, word: string) => (n === 1 ? word : n === 2 ? 'Double ' + word.toLowerCase() : n === 3 ? 'Triple ' + word.toLowerCase() : `${n}x ${word.toLowerCase()}`);

export class BikeTricks {
  air = 0;
  /** radians turned nose-up (backflip +) and around the vertical since take-off */
  pitch = 0;
  yaw = 0;
  private flying = false;

  /** call every frame while riding. `pitchRate` is the angular velocity about the bike's own side axis
   *  (nose up +), `yawRate` about world up. Returns a result on the frame the bike lands. */
  update(dt: number, inAir: boolean, pitchRate: number, yawRate: number, upright: boolean): TrickResult | null {
    if (inAir) {
      if (!this.flying) { this.flying = true; this.air = 0; this.pitch = 0; this.yaw = 0; }
      this.air += dt; this.pitch += pitchRate * dt; this.yaw += yawRate * dt;
      return null;
    }
    if (!this.flying) return null;
    this.flying = false;
    return score(this.air, this.pitch, this.yaw, upright);
  }

  /** what the player is doing right now, for the on-screen counter while flying */
  live(): string {
    if (!this.flying || this.air < 0.25) return '';
    const deg = Math.round((this.pitch * 180) / Math.PI);
    const spin = Math.round((Math.abs(this.yaw) * 180) / Math.PI);
    const parts: string[] = [];
    if (Math.abs(deg) >= 45) parts.push(`${deg > 0 ? 'Back' : 'Front'}flip ${Math.abs(deg)}°`);
    if (spin >= 90) parts.push(`Spin ${spin}°`);
    return parts.join(' · ');
  }

  reset() { this.flying = false; this.air = 0; this.pitch = 0; this.yaw = 0; }
}

export function score(air: number, pitch: number, yaw: number, upright: boolean): TrickResult | null {
  if (air < TRICK_PAY.minAir) return null;
  const flips = whole(pitch); const spins = whole(yaw);
  const backflips = pitch > 0 ? flips : 0, frontflips = pitch < 0 ? flips : 0;
  if (!upright) return { name: 'Bailed', pay: 0, air, backflips, frontflips, spins, bailed: true };
  const parts: string[] = [];
  if (backflips) parts.push(times(backflips, 'Backflip'));
  if (frontflips) parts.push(times(frontflips, 'Frontflip'));
  if (spins) parts.push(spins === 1 ? '360' : `${spins * 360}`);
  const tricks = backflips + frontflips + spins;
  let pay = backflips * TRICK_PAY.backflip + frontflips * TRICK_PAY.frontflip + spins * TRICK_PAY.spin;
  if (tricks > 1) pay = Math.round(pay * (1 + 0.5 * (tricks - 1))); // combos pay more
  pay += Math.round(Math.max(0, air - 1) * TRICK_PAY.perAirSecond);
  if (!tricks && air < 1.1) return null; // a small hop with no trick pays nothing
  return { name: parts.length ? parts.join(' + ') : `Big air ${air.toFixed(1)} s`, pay, air, backflips, frontflips, spins, bailed: false };
}
