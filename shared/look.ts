// How a player looks (clothes and cosmetics), derived from what they have equipped.
// Shared so the server can send everyone's look in snapshots.
import { ITEM } from './catalog.ts';
import type { PlayerLook } from './protocol.ts';

export function lookFromEquip(equip: Record<string, string>, skin = 1): PlayerLook {
  const c = (slot: string, def: number) => { const it = ITEM[equip[slot]]; return (it?.data?.color as number) ?? def; };
  const hat = ITEM[equip.hat];
  return {
    top: c('top', 0x3b5f8a), legs: c('legs', 0x2a3550), shoes: c('shoes', 0x222222), skin,
    hat: hat?.data?.kind as string | undefined, hatColor: hat?.data?.color as number | undefined,
    face: ITEM[equip.face]?.data?.kind as string | undefined, neck: ITEM[equip.neck]?.data?.kind as string | undefined, back: ITEM[equip.back]?.data?.kind as string | undefined,
    ...hairFromEquip(equip),
  };
}

/** a haircut from the barber is kept as equip.hair = "hair:<style>:<colour hex>", a beard as equip.beard = "beard" */
export const HAIR_STYLES = ['short', 'buzz', 'curly', 'long', 'bun', 'pony', 'bald'] as const;
export const HAIR_COLORS = [0x2a1d14, 0x0f0d0c, 0x5a3a22, 0x8a5a2b, 0xc9a25e, 0x9a3a1e, 0x8c8c8c, 0xe8e2d8];
function hairFromEquip(equip: Record<string, string>): Partial<PlayerLook> {
  const h = equip.hair?.split(':'); const out: Partial<PlayerLook> = {};
  if (h && h[0] === 'hair' && (HAIR_STYLES as readonly string[]).includes(h[1])) { out.hairStyle = h[1] as PlayerLook['hairStyle']; const c = parseInt(h[2], 16); if (isFinite(c)) out.hairColor = c; }
  if (equip.beard === 'beard') { out.beard = true; out.hairStyle ??= 'short'; }
  else if (out.hairStyle) out.beard = false;
  return out;
}
