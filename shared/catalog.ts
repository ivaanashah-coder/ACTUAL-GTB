// Shop catalog shared by the game client and the multiplayer server.
// The server is the authority on prices, money and ownership; the client shows this list.

export type Category =
  | 'weapons' | 'health' | 'ammo' | 'vehicles' | 'upgrades' | 'paint' | 'clothing' | 'cosmetics' | 'progression';

export interface Item {
  id: string;
  name: string;
  cat: Category;
  price: number;
  desc: string;
  /** level needed to buy */
  level?: number;
  /** stackable items (ammo, consumables) are counted, not owned once */
  stack?: number;
  /** extra data used by game systems */
  data?: Record<string, unknown>;
}

export const CATEGORIES: { id: Category; label: string }[] = [
  { id: 'weapons', label: 'Weapons' },
  { id: 'health', label: 'Health' },
  { id: 'ammo', label: 'Ammo' },
  { id: 'vehicles', label: 'Vehicles' },
  { id: 'upgrades', label: 'Vehicle upgrades' },
  { id: 'paint', label: 'Vehicle customization' },
  { id: 'clothing', label: 'Clothing' },
  { id: 'cosmetics', label: 'Cosmetics' },
  { id: 'progression', label: 'Progression' },
];

export interface WeaponDef {
  id: string; name: string; slot: number; ammo: string; mag: number;
  /** seconds between shots */ rof: number; dmg: number; pellets: number; spread: number;
  range: number; reload: number; auto: boolean; scope?: number; projectile?: 'rocket' | 'grenade';
  splash?: number; recoil: number; sound: 'pistol' | 'smg' | 'shotgun' | 'rifle' | 'sniper' | 'rpg' | 'melee';
}

export const WEAPONS: Record<string, WeaponDef> = {
  fists:   { id: 'fists', name: 'Fists', slot: 0, ammo: '', mag: 0, rof: .45, dmg: 12, pellets: 1, spread: 0, range: 1.8, reload: 0, auto: false, recoil: 0, sound: 'melee' },
  bat:     { id: 'bat', name: 'Louisville slugger', slot: 0, ammo: '', mag: 0, rof: .6, dmg: 30, pellets: 1, spread: 0, range: 2.2, reload: 0, auto: false, recoil: 0, sound: 'melee' },
  pistol:  { id: 'pistol', name: 'Pistol', slot: 1, ammo: 'ammo_9mm', mag: 15, rof: .2, dmg: 24, pellets: 1, spread: .012, range: 120, reload: 1.3, auto: false, recoil: .02, sound: 'pistol' },
  deagle:  { id: 'deagle', name: 'Heavy revolver', slot: 1, ammo: 'ammo_magnum', mag: 6, rof: .55, dmg: 62, pellets: 1, spread: .008, range: 160, reload: 2.1, auto: false, recoil: .06, sound: 'rifle' },
  smg:     { id: 'smg', name: 'SMG', slot: 2, ammo: 'ammo_9mm', mag: 32, rof: .07, dmg: 17, pellets: 1, spread: .03, range: 90, reload: 1.8, auto: true, recoil: .012, sound: 'smg' },
  shotgun: { id: 'shotgun', name: 'Pump shotgun', slot: 3, ammo: 'ammo_shells', mag: 8, rof: .85, dmg: 14, pellets: 9, spread: .07, range: 40, reload: 2.6, auto: false, recoil: .09, sound: 'shotgun' },
  auto_shotgun: { id: 'auto_shotgun', name: 'Auto shotgun', slot: 3, ammo: 'ammo_shells', mag: 12, rof: .28, dmg: 12, pellets: 8, spread: .085, range: 35, reload: 3.0, auto: true, recoil: .07, sound: 'shotgun' },
  rifle:   { id: 'rifle', name: 'Assault rifle', slot: 4, ammo: 'ammo_rifle', mag: 30, rof: .1, dmg: 28, pellets: 1, spread: .018, range: 220, reload: 2.2, auto: true, recoil: .016, sound: 'rifle' },
  sniper:  { id: 'sniper', name: 'Sniper rifle', slot: 5, ammo: 'ammo_sniper', mag: 5, rof: 1.3, dmg: 140, pellets: 1, spread: .0008, range: 700, reload: 3.0, auto: false, scope: 6, recoil: .12, sound: 'sniper' },
  minigun: { id: 'minigun', name: 'Minigun', slot: 4, ammo: 'ammo_rifle', mag: 200, rof: .035, dmg: 22, pellets: 1, spread: .03, range: 200, reload: 4.2, auto: true, recoil: .006, sound: 'smg' },
  grenade_launcher: { id: 'grenade_launcher', name: 'Grenade launcher', slot: 6, ammo: 'ammo_grenade', mag: 6, rof: .55, dmg: 170, pellets: 1, spread: .006, range: 200, reload: 3.6, auto: false, projectile: 'grenade', splash: 7, recoil: .1, sound: 'rpg' },
  rpg:     { id: 'rpg', name: 'RPG launcher', slot: 6, ammo: 'ammo_rocket', mag: 1, rof: 1.2, dmg: 220, pellets: 1, spread: .004, range: 400, reload: 2.8, auto: false, projectile: 'rocket', splash: 9, recoil: .15, sound: 'rpg' },
};

export const ITEMS: Item[] = [
  // ------------------------------------------------------------ weapons
  { id: 'w_bat', name: 'Louisville slugger', cat: 'weapons', price: 150, desc: 'Ash bat. Quiet, reliable.', data: { weapon: 'bat' } },
  { id: 'w_pistol', name: 'Pistol', cat: 'weapons', price: 600, desc: '15-round semi-auto sidearm.', data: { weapon: 'pistol' } },
  { id: 'w_deagle', name: 'Heavy revolver', cat: 'weapons', price: 1800, desc: 'Six shots that end arguments.', level: 3, data: { weapon: 'deagle' } },
  { id: 'w_smg', name: 'SMG', cat: 'weapons', price: 2400, desc: 'Compact, fast-firing, 32 rounds.', level: 2, data: { weapon: 'smg' } },
  { id: 'w_shotgun', name: 'Pump shotgun', cat: 'weapons', price: 2200, desc: 'Nine pellets of close-range persuasion.', data: { weapon: 'shotgun' } },
  { id: 'w_auto_shotgun', name: 'Auto shotgun', cat: 'weapons', price: 6500, desc: 'Drum-fed, fully automatic.', level: 6, data: { weapon: 'auto_shotgun' } },
  { id: 'w_rifle', name: 'Assault rifle', cat: 'weapons', price: 5200, desc: 'Accurate to 200 m on full auto.', level: 4, data: { weapon: 'rifle' } },
  { id: 'w_sniper', name: 'Sniper rifle', cat: 'weapons', price: 9500, desc: '6x scope. Hold right mouse to aim.', level: 5, data: { weapon: 'sniper' } },
  { id: 'w_minigun', name: 'Minigun', cat: 'weapons', price: 42000, desc: 'Six spinning barrels, 200-round belt. Chews through walls.', level: 10, data: { weapon: 'minigun' } },
  { id: 'w_grenade_launcher', name: 'Grenade launcher', cat: 'weapons', price: 22000, desc: 'Six-shot revolver launcher. Lobs grenades in an arc.', level: 9, data: { weapon: 'grenade_launcher' } },
  { id: 'w_rpg', name: 'RPG launcher', cat: 'weapons', price: 18000, desc: 'Flips cars. Levels mailboxes.', level: 8, data: { weapon: 'rpg' } },
  // ------------------------------------------------------------ ammo
  { id: 'ammo_9mm', name: '9 mm rounds x60', cat: 'ammo', price: 90, stack: 60, desc: 'Pistol and SMG.' },
  { id: 'ammo_magnum', name: '.44 magnum x18', cat: 'ammo', price: 140, stack: 18, desc: 'Heavy revolver.' },
  { id: 'ammo_shells', name: '12-gauge shells x24', cat: 'ammo', price: 160, stack: 24, desc: 'Both shotguns.' },
  { id: 'ammo_rifle', name: '5.56 rounds x90', cat: 'ammo', price: 220, stack: 90, desc: 'Assault rifle. Also feeds the minigun.' },
  { id: 'ammo_sniper', name: '.308 rounds x10', cat: 'ammo', price: 260, stack: 10, desc: 'Sniper rifle.' },
  { id: 'ammo_grenade', name: '40 mm grenades x6', cat: 'ammo', price: 800, stack: 6, desc: 'Grenade launcher.' },
  { id: 'ammo_rocket', name: 'Rockets x3', cat: 'ammo', price: 900, stack: 3, desc: 'RPG launcher.' },
  { id: 'bandage', name: 'Bandages', cat: 'health', price: 80, stack: 1, desc: 'Patches you up: +35 health. Press K to use one you carry.' },
  { id: 'medkit', name: 'First aid kit', cat: 'health', price: 250, stack: 1, desc: 'Refills health to 100. Press K to use one you carry.' },
  { id: 'armor', name: 'Body armor', cat: 'health', price: 500, stack: 1, desc: 'Refills armor to 100.' },
  // ------------------------------------------------------------ vehicles (spawn your own anywhere with V)
  { id: 'v_hatch', name: 'Civic-style hatchback', cat: 'vehicles', price: 6000, desc: 'Cheap, nimble, parks anywhere in Coolidge Corner.', data: { model: 'hatch' } },
  { id: 'v_sedan', name: 'Family sedan', cat: 'vehicles', price: 11000, desc: 'The Brookline default.', data: { model: 'sedan' } },
  { id: 'v_wagon', name: 'Volvo-ish wagon', cat: 'vehicles', price: 14000, desc: 'Prefer stickers on the bumper.', data: { model: 'wagon' } },
  { id: 'v_suv', name: 'Luxury SUV', cat: 'vehicles', price: 26000, desc: 'Chestnut Hill school-run spec.', level: 2, data: { model: 'suv' } },
  { id: 'v_pickup', name: 'Pickup truck', cat: 'vehicles', price: 22000, desc: 'Landscaper approved.', level: 2, data: { model: 'pickup' } },
  { id: 'v_bike', name: 'Sport bike', cat: 'vehicles', price: 7500, level: 1, desc: 'A 1000 cc sport bike that leans into corners and threads through traffic. Space hops it; in the air hold S to backflip, W to frontflip, A/D to spin, and land on your wheels for cash. Hit something hard and you go over the bars.', data: { model: 'bike' } },
  { id: 'v_ambulance', name: 'Ambulance', cat: 'vehicles', price: 6500, desc: 'A box ambulance with flashing lights and a siren (H). Press J inside it to take paramedic calls: pick up injured people and rush them to Longwood Emergency.', data: { model: 'ambulance' } },
  { id: 'v_firetruck', name: 'Fire Engine', cat: 'vehicles', price: 9000, desc: 'A fire engine with a deck gun on the roof: hold Click to spray water. Press J inside it to take firefighter calls and put out fires around town.', data: { model: 'firetruck' } },
  { id: 'v_sports', name: 'Sports coupe', cat: 'vehicles', price: 58000, desc: '0-60 before the light changes.', level: 4, data: { model: 'sports' } },
  { id: 'v_muscle', name: 'Muscle car', cat: 'vehicles', price: 44000, desc: 'V8, rear-wheel drive, no apologies.', level: 3, data: { model: 'muscle' } },
  { id: 'v_police', name: 'Retired cruiser', cat: 'vehicles', price: 30000, desc: 'Ex-Brookline PD. Lights still work.', level: 5, data: { model: 'police' } },
  { id: 'v_tank', name: 'Main battle tank', cat: 'vehicles', price: 150000, desc: 'Tracks, a turning turret and a main gun. Click to fire; aim with the mouse.', level: 6, data: { model: 'tank' } },
  { id: 'v_plane', name: 'Light aircraft', cat: 'vehicles', price: 90000, desc: 'A four-seat single-engine plane. W for full power, take off past about 100 km/h with Space to pull up; A and D bank, Shift pushes the nose down. Needs a long straight road.', level: 5, data: { model: 'plane' } },
  { id: 'v_heli', name: 'Helicopter', cat: 'vehicles', price: 120000, desc: 'A light helicopter that takes off from any street. Space climbs, Shift descends, W and S fly forward and back, A and D turn.', level: 5, data: { model: 'heli' } },
  // ------------------------------------------------------------ upgrades (apply to every car you drive)
  { id: 'u_engine1', name: 'Engine tune stage 1', cat: 'upgrades', price: 2500, desc: '+15% power.', data: { power: 1.15 } },
  { id: 'u_engine2', name: 'Engine tune stage 2', cat: 'upgrades', price: 7000, desc: '+30% power.', level: 3, data: { power: 1.3 } },
  { id: 'u_turbo', name: 'Turbo kit', cat: 'upgrades', price: 14000, desc: '+50% power, turbo whistle.', level: 5, data: { power: 1.5 } },
  { id: 'u_brakes', name: 'Race brakes', cat: 'upgrades', price: 3000, desc: '+35% braking force.', data: { brakes: 1.35 } },
  { id: 'u_tires', name: 'Sport tires', cat: 'upgrades', price: 3500, desc: '+20% grip.', data: { grip: 1.2 } },
  { id: 'u_suspension', name: 'Coilovers', cat: 'upgrades', price: 4000, desc: 'Lower, stiffer, less body roll.', data: { suspension: 1.35 } },
  { id: 'u_armor', name: 'Armored plating', cat: 'upgrades', price: 12000, desc: 'Takes 60% less damage.', level: 4, data: { armor: .4 } },
  { id: 'u_nitro', name: 'Nitrous', cat: 'upgrades', price: 9000, desc: 'Hold Shift while driving for a boost.', level: 3, data: { nitro: 1 } },
  // ------------------------------------------------------------ paint / customization
  { id: 'p_red', name: 'Candy red paint', cat: 'paint', price: 400, desc: 'Metallic red.', data: { paint: 0xa01018, metal: .6 } },
  { id: 'p_black', name: 'Gloss black paint', cat: 'paint', price: 400, desc: 'Deep black clear coat.', data: { paint: 0x0b0c0f, metal: .3 } },
  { id: 'p_white', name: 'Pearl white paint', cat: 'paint', price: 400, desc: 'Pearl white.', data: { paint: 0xe9e8e3, metal: .2 } },
  { id: 'p_sox', name: 'Fenway green paint', cat: 'paint', price: 600, desc: 'Green Monster green.', data: { paint: 0x1f4d32, metal: .1 } },
  { id: 'p_gold', name: 'Gold chrome wrap', cat: 'paint', price: 5000, desc: 'Subtle.', level: 4, data: { paint: 0xc9a13b, metal: 1 } },
  { id: 'p_matte', name: 'Matte gray wrap', cat: 'paint', price: 1500, desc: 'Stealth look.', data: { paint: 0x4a4d52, metal: 0, rough: .85 } },
  { id: 'p_rims', name: 'Chrome rims', cat: 'paint', price: 1800, desc: 'Shiny 5-spoke wheels.', data: { rims: 'chrome' } },
  { id: 'p_tint', name: 'Limo window tint', cat: 'paint', price: 900, desc: 'Nobody sees in.', data: { tint: 1 } },
  // ------------------------------------------------------------ clothing
  { id: 'c_hoodie_gray', name: 'Gray hoodie', cat: 'clothing', price: 120, desc: 'BU dropout chic.', data: { slot: 'top', color: 0x7a7d82 } },
  { id: 'c_jacket_sox', name: 'Red Sox jacket', cat: 'clothing', price: 350, desc: 'Navy and red.', data: { slot: 'top', color: 0x1d2a4a } },
  { id: 'c_leather', name: 'Leather jacket', cat: 'clothing', price: 900, desc: 'Brown leather.', data: { slot: 'top', color: 0x4a2e1d } },
  { id: 'c_suit', name: 'Charcoal suit', cat: 'clothing', price: 2400, desc: 'For Longwood heists.', level: 3, data: { slot: 'top', color: 0x2c2e33 } },
  { id: 'c_jeans', name: 'Dark jeans', cat: 'clothing', price: 90, desc: 'Selvedge.', data: { slot: 'legs', color: 0x2a3550 } },
  { id: 'c_khakis', name: 'Khakis', cat: 'clothing', price: 80, desc: 'Brookline dad.', data: { slot: 'legs', color: 0xb19d76 } },
  { id: 'c_cargo', name: 'Black cargos', cat: 'clothing', price: 140, desc: 'Lots of pockets.', data: { slot: 'legs', color: 0x1c1d20 } },
  { id: 'c_sneakers', name: 'White sneakers', cat: 'clothing', price: 110, desc: 'Fresh.', data: { slot: 'shoes', color: 0xeeeeea } },
  { id: 'c_boots', name: 'Duck boots', cat: 'clothing', price: 160, desc: 'New England winter essential.', data: { slot: 'shoes', color: 0x5a3d22 } },
  // ------------------------------------------------------------ cosmetics
  { id: 'k_cap', name: 'B cap', cat: 'cosmetics', price: 60, desc: 'Navy ball cap.', data: { slot: 'hat', kind: 'cap', color: 0x1d2a4a } },
  { id: 'k_beanie', name: 'Pom beanie', cat: 'cosmetics', price: 45, desc: 'Keeps the T-wind out.', data: { slot: 'hat', kind: 'beanie', color: 0x9a1f2a } },
  { id: 'k_shades', name: 'Aviators', cat: 'cosmetics', price: 150, desc: 'Gold frames.', data: { slot: 'face', kind: 'shades' } },
  { id: 'k_chain', name: 'Gold chain', cat: 'cosmetics', price: 1200, desc: 'Heavy.', level: 2, data: { slot: 'neck', kind: 'chain' } },
  { id: 'k_backpack', name: 'Backpack', cat: 'cosmetics', price: 200, desc: 'For the loot.', data: { slot: 'back', kind: 'backpack', color: 0x2d4a2d } },
  { id: 'k_horn', name: 'Musical horn', cat: 'cosmetics', price: 700, desc: 'La cucaracha-ish.', data: { horn: 'musical' } },
  { id: 'k_neon', name: 'Underglow neon', cat: 'cosmetics', price: 2500, desc: 'Blue underglow on your cars.', level: 2, data: { neon: 0x2a7bff } },
  // ------------------------------------------------------------ progression
  { id: 'g_safehouse_vil', name: 'Brookline Village safehouse', cat: 'progression', price: 25000, desc: 'Respawn point + $250/hour passive income.', level: 2, data: { safehouse: 'village', income: 250 } },
  { id: 'g_safehouse_cc', name: 'Coolidge Corner loft', cat: 'progression', price: 60000, desc: 'Respawn point + $600/hour passive income.', level: 5, data: { safehouse: 'coolidge', income: 600 } },
  { id: 'g_xp2', name: 'Double XP (30 min)', cat: 'progression', price: 3000, stack: 1, desc: 'Earn XP twice as fast for 30 minutes.' },
  { id: 'g_garage', name: 'Garage slots +4', cat: 'progression', price: 8000, desc: 'Own more vehicles.', data: { garage: 4 } },
];

export const ITEM: Record<string, Item> = Object.fromEntries(ITEMS.map((i) => [i.id, i]));

export const START_MONEY = 5000;
export const START_INVENTORY = { owned: ['w_pistol'], counts: { ammo_9mm: 45 } as Record<string, number> };

export function levelForXp(xp: number): number {
  return 1 + Math.floor(Math.sqrt(Math.max(0, xp) / 250));
}

export interface Profile {
  id: string;
  name: string;
  money: number;
  xp: number;
  owned: string[];
  counts: Record<string, number>;
  /** equipped clothing / cosmetics / paint by slot */
  equip: Record<string, string>;
}

export type BuyResult = { ok: true; profile: Profile } | { ok: false; reason: string };

/** Pure purchase rule used by both server (authoritative) and offline mode. */
export function applyPurchase(p: Profile, itemId: string): BuyResult {
  const it = ITEM[itemId];
  if (!it) return { ok: false, reason: 'Unknown item' };
  if (!it.stack && p.owned.includes(itemId)) return { ok: false, reason: 'Already owned' };
  if ((it.level ?? 1) > levelForXp(p.xp)) return { ok: false, reason: `Needs level ${it.level}` };
  if (p.money < it.price) return { ok: false, reason: 'Not enough money' };
  const n: Profile = { ...p, owned: [...p.owned], counts: { ...p.counts }, equip: { ...p.equip }, money: p.money - it.price };
  if (it.stack) {
    if (it.cat === 'ammo' && it.id.startsWith('ammo_')) n.counts[it.id] = Math.min(9999, (n.counts[it.id] ?? 0) + it.stack);
    else n.counts[it.id] = (n.counts[it.id] ?? 0) + it.stack;
  } else {
    n.owned.push(itemId);
    const slot = (it.data?.slot as string) || (it.cat === 'paint' ? (it.data?.paint !== undefined ? 'paint' : it.data?.rims ? 'rims' : 'tint') : '');
    if (slot) n.equip[slot] = itemId;
  }
  return { ok: true, profile: n };
}

export function newProfile(id: string, name: string): Profile {
  return { id, name, money: START_MONEY, xp: 0, owned: [...START_INVENTORY.owned], counts: { ...START_INVENTORY.counts }, equip: {} };
}
