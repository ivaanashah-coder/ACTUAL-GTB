// What each business looks like from the street: a lit shop window painted for its kind of place
// (bookshelves in a bookstore's window, pizzas and a PIZZA neon in a pizzeria's, racks and mannequins
// in a clothing store's, barber chairs in a barber's), a glass door with an OPEN sign, and the things
// that stand outside such a shop: a chalkboard menu outside a restaurant, café tables outside a café
// or ice cream parlour, a spinning barber pole, crates of fruit outside a market, a rack of bargain
// books outside a bookstore. Sign colours follow the real chains where there is one.
import * as THREE from 'three';
import type { ShopType } from './shopTypes';
import { shopMenu } from './shopTypes';

/** sign colours for well-known chains: background, letters */
export const BRAND: Record<string, [string, string]> = {
  Starbucks: ['#00704a', '#ffffff'], "Dunkin'": ['#ff671f', '#ffffff'], "Peet's Coffee & Tea": ['#3d2314', '#ffffff'], 'CVS Pharmacy': ['#cc0000', '#ffffff'],
  Cvs: ['#cc0000', '#ffffff'], 'CVS Beauty': ['#cc0000', '#ffffff'], "Trader Joe's": ['#d21f26', '#ffffff'], "McDonald's": ['#da291c', '#ffc72c'],
  'Taco Bell': ['#702082', '#ffffff'], 'T-Mobile': ['#e20074', '#ffffff'], Verizon: ['#000000', '#ffffff'], 'At&t Store': ['#009fdb', '#ffffff'],
  AT_T: ['#009fdb', '#ffffff'], GameStop: ['#000000', '#e31837'], 'Mattress Firm': ['#d6001c', '#ffffff'], LensCrafters: ['#002f5f', '#ffffff'],
  Supercuts: ['#1d1d1d', '#ffffff'], "Jimmy John's": ['#d2232a', '#ffffff'], "Bruegger's Bagels": ['#7a2a1d', '#f4d58d'], 'J.P. Licks': ['#ffffff', '#1c1c1c'],
  'European Wax Center': ['#3c1053', '#ffffff'], 'Club Pilates': ['#1f2a44', '#ffffff'], 'Pure Barre': ['#e31c79', '#ffffff'], 'Pure Barre Brookline': ['#e31c79', '#ffffff'],
  'The UPS Store': ['#351c15', '#ffb500'], 'United States Postal Service': ['#004b87', '#ffffff'], 'Paper Source': ['#1c1c1c', '#ffffff'], 'Vitamin World': ['#2e7d32', '#ffffff'],
};

/** a word in neon in the window, as many of these shops have */
const NEON: Partial<Record<ShopType, [string, string]>> = {
  pizza: ['PIZZA', '#ff4a3a'], sushi: ['SUSHI', '#ff5a6a'], hibachi: ['HIBACHI', '#ff7a3a'], noodles: ['RAMEN', '#ffb03a'], chinese: ['DUMPLINGS', '#ff4a3a'],
  korean: ['K-BBQ', '#ff5a8a'], icecream: ['ICE CREAM', '#ff8ac8'], bakery: ['BAKERY', '#ffcf6a'], bagels: ['BAGELS', '#ffcf6a'], deli: ['DELI', '#ff4a3a'],
  burger: ['BURGERS', '#ffcf3a'], tacos: ['TACOS', '#7aff6a'], middleeast: ['FALAFEL', '#ffcf6a'], creperie: ['CRÊPES', '#7ad8ff'], juice: ['JUICE', '#9aff5a'],
  coffee: ['COFFEE', '#ffcf8a'], bubbletea: ['BOBA', '#ff9ad8'], teahouse: ['TEA', '#9aff9a'], pub: ['BEER', '#ffcf3a'], winebar: ['WINE', '#ff6a9a'],
  phone: ['5G', '#6ab0ff'], comics: ['COMICS', '#ffdf3a'], games: ['GAMES', '#ff3a4a'], pharmacy: ['PHARMACY', '#ff4a4a'], liquor: ['LIQUORS', '#ff4a4a'],
  hair: ['HAIR', '#ff6a9a'], nails: ['NAILS', '#ff6ad8'], spa: ['SPA', '#c89aff'], gym: ['OPEN 24/7', '#6ad8ff'], pilates: ['PILATES', '#ffffff'], barre: ['BARRE', '#ff8ac8'],
  yoga: ['YOGA', '#ffcf8a'], cleaners: ['CLEANERS', '#6ab0ff'], eyedoctor: ['EYE EXAMS', '#6ab0ff'], eyewear: ['EYEWEAR', '#ffffff'], indian: ['CURRY', '#ffb03a'],
  seafood: ['CRAB', '#ff6a3a'], jewelry: ['WE BUY GOLD', '#ffdf6a'], mattress: ['SALE', '#ff4a4a'], post: ['SHIPPING', '#ffb500'], tailor: ['ALTERATIONS', '#ffffff'],
};

export interface FrontHost { group: THREE.Group; glow: THREE.MeshStandardMaterial[]; spin: THREE.Object3D[]; solid(hx: number, hy: number, hz: number, x: number, y: number, z: number): void }

/** the shop window, door and sidewalk props for one storefront; (cx, cz) is the middle of the sign on the facade, f the facade normal */
export function storefront(H: FrontHost, name: string, t: ShopType, cx: number, cz: number, gy: number, fx: number, fz: number, w: number, seed: number) {
  const tx = -fz, tz = fx; const rot = Math.atan2(fx, fz);
  const ww = w + 0.2, wh = 2.15;
  // the window: a lit picture of the inside, just proud of the storefront's mullions
  const tex = windowTexture(t, ww, wh, seed);
  const mat = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.45, roughness: 0.15, metalness: 0.1 }); H.glow.push(mat);
  const win = new THREE.Mesh(new THREE.PlaneGeometry(ww, wh), mat); win.position.set(cx + fx * 0.11, gy + 0.6 + wh / 2, cz + fz * 0.11); win.rotation.y = rot; H.group.add(win);
  const P = (along: number, out: number) => [cx + tx * along + fx * out, cz + tz * along + fz * out] as const;
  const add = (o: THREE.Object3D, along: number, out: number, y = 0, r = rot) => { const [x, z] = P(along, out); o.position.set(x, gy + y, z); o.rotation.y = r; H.group.add(o); return o; };
  const side = ww / 2 + 0.2; // just past the window's edge
  const rnd = mulberry(seed);

  if (['pizza', 'sushi', 'noodles', 'chinese', 'korean', 'deli', 'burger', 'tacos', 'middleeast', 'restaurant', 'indian', 'seafood', 'pub', 'winebar', 'hibachi', 'bagels', 'juice', 'bubbletea'].includes(t)) {
    add(chalkboard(shopMenu(name, t) ?? ['OPEN'], H), -ww / 2 + 0.5, 1.0, 0, rot + 0.35); H.solid(0.3, 0.5, 0.3, ...xyz(P(-ww / 2 + 0.5, 1.0), gy + 0.5));
  }
  if (['coffee', 'creperie', 'icecream', 'bakery', 'teahouse', 'bubbletea', 'juice'].includes(t)) {
    const col = t === 'icecream' ? 0xf0a0b8 : t === 'coffee' ? 0x2a4a3a : 0x2a2a2a;
    for (const a of [ww / 2 - 0.6, -ww / 2 + 1.4]) { add(bistro(col), a, 1.3); H.solid(0.35, 0.4, 0.35, ...xyz(P(a, 1.3), gy + 0.4)); }
  }
  if (t === 'hair') { const pole = barberPole(); add(pole, side, 0.26, 1.8); H.spin.push(pole.children[0]); }
  if (t === 'grocery' || t === 'juice') { add(crates(rnd), -side - 0.4, 0.55); H.solid(0.5, 0.4, 0.3, ...xyz(P(-side - 0.4, 0.55), gy + 0.4)); }
  if (t === 'books' || t === 'comics') { add(bookCart(rnd), -side - 0.3, 0.6); H.solid(0.55, 0.5, 0.3, ...xyz(P(-side - 0.3, 0.6), gy + 0.5)); }
  if (t === 'clothing') { add(saleRack(rnd), -side - 0.3, 0.6); H.solid(0.55, 0.8, 0.25, ...xyz(P(-side - 0.3, 0.6), gy + 0.8)); }
  if (t === 'spa' || t === 'yoga' || t === 'gifts' || t === 'teahouse' || t === 'nails') for (const a of [-side, side]) add(planter(), a, 0.4);
  if (t === 'pharmacy' || t === 'eyedoctor') { const c = cross(t === 'pharmacy' ? 0xff3030 : 0x3a8ae0, H); add(c, side - 0.2, 0.5, 4.75); }
}

const xyz = (p: readonly [number, number], y: number) => [p[0], y, p[1]] as [number, number, number];

// ----------------------------------------------------------------- the painted window
function windowTexture(t: ShopType, ww: number, wh: number, seed: number) {
  const W = 512, Hh = Math.round(512 * wh / ww); const c = document.createElement('canvas'); c.width = W; c.height = Hh; const x = c.getContext('2d')!;
  const rnd = mulberry(seed * 13 + 7);
  const warm = ['pub', 'winebar', 'restaurant', 'indian', 'hibachi', 'noodles', 'chinese', 'korean', 'teahouse', 'coffee', 'books', 'liquor', 'jewelry', 'lighting', 'yoga', 'spa'].includes(t);
  // the room behind the glass: back wall, floor, ceiling lights
  const g = x.createLinearGradient(0, 0, 0, Hh); g.addColorStop(0, warm ? '#4a3424' : '#9aa4ac'); g.addColorStop(0.72, warm ? '#6a4a30' : '#d8dcdc'); g.addColorStop(0.73, warm ? '#3a281a' : '#8a8a86'); g.addColorStop(1, warm ? '#2a1c12' : '#6a6a66');
  x.fillStyle = g; x.fillRect(0, 0, W, Hh);
  x.fillStyle = warm ? 'rgba(255,210,140,.9)' : 'rgba(255,255,250,.95)'; for (let i = 0; i < 5; i++) x.fillRect(30 + i * 100, 6, 50, 6);
  const fy = Hh * 0.72; // floor line
  const door = { x0: W / 2 - 50, x1: W / 2 + 50 };
  const zones: [number, number][] = [[14, door.x0 - 14], [door.x1 + 14, W - 14]];
  for (const [a, b] of zones) drawContents(x, t, a, b, fy, Hh, rnd);
  // neon word in the right-hand window
  const ne = NEON[t]; if (ne) { x.save(); x.font = `bold ${Math.min(34, Math.floor((zones[1][1] - zones[1][0]) / ne[0].length * 1.5))}px "Brush Script MT", Helvetica, Arial, sans-serif`; x.textAlign = 'center'; x.shadowColor = ne[1]; x.shadowBlur = 14; x.fillStyle = ne[1]; x.fillText(ne[0], (zones[1][0] + zones[1][1]) / 2, Hh * 0.22); x.shadowBlur = 6; x.fillStyle = '#fff'; x.globalAlpha = 0.6; x.fillText(ne[0], (zones[1][0] + zones[1][1]) / 2, Hh * 0.22); x.restore(); }
  // the door: dark frame, glass, a push bar and a red OPEN sign
  x.fillStyle = '#1c1e22'; x.fillRect(door.x0 - 4, 0, door.x1 - door.x0 + 8, Hh);
  x.fillStyle = 'rgba(120,140,150,.55)'; x.fillRect(door.x0 + 6, 10, door.x1 - door.x0 - 12, Hh - 14);
  x.fillStyle = '#c8ccd0'; x.fillRect(door.x0 + 12, Hh * 0.55, door.x1 - door.x0 - 24, 5);
  x.save(); x.shadowColor = '#ff2a2a'; x.shadowBlur = 10; x.strokeStyle = '#ff4a3a'; x.lineWidth = 3; x.strokeRect(W / 2 - 30, Hh * 0.25, 60, 24); x.fillStyle = '#ff6a5a'; x.font = 'bold 18px Helvetica, Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('OPEN', W / 2, Hh * 0.25 + 12); x.restore();
  // mullions between the panes, and reflections in the glass
  x.fillStyle = '#1c1e22'; for (const m of [0, W - 8]) x.fillRect(m, 0, 8, Hh); x.fillRect(0, 0, W, 6);
  x.save(); x.globalAlpha = 0.16; x.fillStyle = '#ffffff'; for (const s of [60, 150, 360, 430]) { x.beginPath(); x.moveTo(s, 0); x.lineTo(s + 40, 0); x.lineTo(s - 40, Hh); x.lineTo(s - 80, Hh); x.fill(); } x.restore();
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; return tex;
}

const BRIGHT = ['#e8402a', '#f0c020', '#2a7ae0', '#30b060', '#f08030', '#9040c0', '#e84a9a', '#20c0c0'];
const SPINES = ['#8a2a2a', '#2a4a7a', '#2a6a4a', '#c8a040', '#1c1c1c', '#e8e0d0', '#6a3a6a', '#d06a2a', '#3a7a8a'];
const CLOTH = ['#1c1c1c', '#e8e4dc', '#2a3a5a', '#8a2a2a', '#6a7a5a', '#c8a080', '#a8b8c8', '#d8a0a8'];
const pick = <T,>(a: T[], r: () => number) => a[Math.floor(r() * a.length)];

function drawContents(x: CanvasRenderingContext2D, t: ShopType, a: number, b: number, fy: number, H: number, r: () => number) {
  const w = b - a; const mid = (a + b) / 2;
  const shelves = (cols: string[], rows = 4, item = 10, gap = 2, top = H * 0.3, kind: 'spine' | 'box' | 'bottle' | 'shoe' | 'jar' = 'box') => {
    x.fillStyle = '#5a4a3a'; for (let i = 0; i <= rows; i++) x.fillRect(a, top + (i * (fy - top)) / rows, w, 3);
    for (let i = 0; i < rows; i++) { const y1 = top + ((i + 1) * (fy - top)) / rows; const hh = (fy - top) / rows - 6;
      for (let p = a + 2; p < b - item; p += item + gap) { x.fillStyle = pick(cols, r); const h = kind === 'spine' ? hh * (0.7 + r() * 0.3) : kind === 'shoe' ? 8 : kind === 'bottle' ? hh * 0.9 : hh * (0.5 + r() * 0.4);
        if (kind === 'bottle') { x.fillRect(p + 2, y1 - h * 0.7, item - 4, h * 0.7); x.fillRect(p + item / 2 - 1.5, y1 - h, 3, h * 0.3); }
        else if (kind === 'jar') { x.beginPath(); x.arc(p + item / 2, y1 - item / 2, item / 2, 0, 7); x.fill(); }
        else x.fillRect(p, y1 - h, item, h); } }
  };
  const table = (cx: number, tw: number, top: string) => { x.fillStyle = '#2a2a2a'; x.fillRect(cx - 2, fy - 34, 4, 34); x.fillStyle = top; x.fillRect(cx - tw / 2, fy - 36, tw, 5); };
  const chair = (cx: number, col: string) => { x.fillStyle = col; x.fillRect(cx - 7, fy - 20, 14, 3); x.fillRect(cx - 7, fy - 40, 3, 40); x.fillRect(cx + 5, fy - 20, 2, 20); };
  const person = (cx: number, col: string, sit = false) => { x.fillStyle = '#e0b090'; x.beginPath(); x.arc(cx, fy - (sit ? 52 : 74), 7, 0, 7); x.fill(); x.fillStyle = col; x.fillRect(cx - 9, fy - (sit ? 44 : 66), 18, sit ? 24 : 34); if (!sit) { x.fillStyle = '#2a2a30'; x.fillRect(cx - 8, fy - 32, 7, 32); x.fillRect(cx + 1, fy - 32, 7, 32); } };
  const pendant = (cx: number) => { x.fillStyle = '#222'; x.fillRect(cx - 0.5, 10, 1, 20); x.fillStyle = '#ffd890'; x.beginPath(); x.arc(cx, 34, 8, Math.PI, 0); x.fill(); };
  const dining = (top: string, ch: string, cloth = false) => { for (let i = 0; i < 2; i++) { const cx = a + w * (0.28 + i * 0.46); pendant(cx); table(cx, 46, cloth ? '#f4f2ec' : top); if (cloth) { x.fillStyle = '#f4f2ec'; x.fillRect(cx - 23, fy - 34, 46, 14); } chair(cx - 30, ch); chair(cx + 30, ch); if (r() < 0.6) person(cx + 30, pick(CLOTH, r), true); } };
  switch (t) {
    case 'pizza': { dining('#b02a2a', '#2a2a2a'); x.fillStyle = '#e0a040'; x.beginPath(); x.arc(mid, H * 0.32, 22, 0, 7); x.fill(); x.fillStyle = '#c8402a'; x.beginPath(); x.arc(mid, H * 0.32, 18, 0, 7); x.fill(); x.fillStyle = '#f4e0a0'; for (let i = 0; i < 6; i++) { x.beginPath(); x.arc(mid + Math.cos(i) * 10, H * 0.32 + Math.sin(i) * 10, 3, 0, 7); x.fill(); } break; }
    case 'sushi': case 'hibachi': case 'noodles': case 'chinese': case 'korean': {
      for (let i = 0; i < 3; i++) { x.fillStyle = t === 'sushi' || t === 'hibachi' ? '#f4e8cc' : '#d8302a'; x.beginPath(); x.ellipse(a + w * (0.2 + i * 0.3), 30, 9, 12, 0, 0, 7); x.fill(); }
      dining(t === 'korean' ? '#3a3a3a' : '#5a3a22', '#2a1a12'); break; }
    case 'restaurant': case 'indian': case 'seafood': dining('#5a3a22', '#2a1a12', true); break;
    case 'deli': case 'burger': case 'tacos': case 'middleeast': case 'bagels': {
      x.fillStyle = '#1c1c1c'; x.fillRect(a + 6, H * 0.12, w - 12, H * 0.2); x.fillStyle = '#f4f0e4'; for (let i = 0; i < 4; i++) x.fillRect(a + 14, H * 0.15 + i * 10, (w - 28) * (0.5 + r() * 0.5), 4);
      table(a + w * 0.3, 40, '#e8e4dc'); chair(a + w * 0.3 - 26, '#8a2a2a'); table(a + w * 0.72, 40, '#e8e4dc'); chair(a + w * 0.72 + 26, '#8a2a2a'); person(a + w * 0.5, pick(CLOTH, r)); break; }
    case 'coffee': case 'teahouse': case 'creperie': case 'bubbletea': case 'juice': {
      x.fillStyle = '#5a3a22'; x.fillRect(a, fy - 48, w, 6); x.fillRect(a, fy - 42, 6, 42); x.fillRect(b - 6, fy - 42, 6, 42);
      for (let i = 0; i < 3; i++) { const cx = a + w * (0.2 + i * 0.3); x.fillStyle = '#f4f4f4'; x.fillRect(cx - 5, fy - 58, 10, 10); if (r() < 0.7) person(cx, pick(CLOTH, r), true); }
      pendant(a + w * 0.25); pendant(a + w * 0.75); break; }
    case 'icecream': { for (let i = 0; i < 4; i++) { const cx = a + w * (0.15 + i * 0.23); x.fillStyle = '#c8904a'; x.beginPath(); x.moveTo(cx - 8, fy - 70); x.lineTo(cx + 8, fy - 70); x.lineTo(cx, fy - 44); x.fill(); x.fillStyle = ['#fff4e0', '#6a3a22', '#f8a0b0', '#a8e0a0'][i]; x.beginPath(); x.arc(cx, fy - 74, 10, 0, 7); x.fill(); } table(mid, 40, '#ffffff'); chair(mid - 26, '#f0a0b8'); chair(mid + 26, '#f0a0b8'); break; }
    case 'bakery': { x.fillStyle = '#e8dcc8'; x.fillRect(a, fy - 40, w, 40); for (let s = 0; s < 3; s++) for (let p = a + 8; p < b - 12; p += 20) { x.fillStyle = pick(['#d89a50', '#c8804a', '#8a4a2a', '#f0d8a8'], r); x.beginPath(); x.ellipse(p + 6, H * 0.3 + s * 24, 8, 5, 0, 0, 7); x.fill(); } break; }
    case 'pub': case 'winebar': case 'liquor': shelves(['#3a7a2a', '#8a5a1a', '#c8d8e0', '#6a1a1a', '#2050a0', '#e0c040'], 4, 8, 3, H * 0.12, 'bottle'); if (t !== 'liquor') { x.fillStyle = '#3a2418'; x.fillRect(a, fy - 42, w, 42); } break;
    case 'books': shelves(SPINES, 4, 5, 1, H * 0.1, 'spine'); break;
    case 'comics': case 'games': case 'toys': shelves(BRIGHT, 3, 22, 6, H * 0.12, 'box'); break;
    case 'stationery': case 'gifts': shelves(['#e8d8c0', '#6a8aa0', '#c8604a', '#5a7a5a', '#f0e0a0', '#9a6a9a', '#2a3a5a'], 3, 14, 10, H * 0.18, 'box'); table(mid, w * 0.6, '#8a6440'); break;
    case 'clothing': case 'tailor': {
      x.fillStyle = '#9a9a9e'; x.fillRect(a + 4, H * 0.3, w - 8, 3); for (let p = a + 8; p < b - 8; p += 7) { x.fillStyle = pick(CLOTH, r); x.fillRect(p, H * 0.3 + 3, 6, 40 + r() * 30); }
      for (const cx of [a + w * 0.25, a + w * 0.75]) { x.fillStyle = '#e8e0d4'; x.beginPath(); x.arc(cx, fy - 82, 8, 0, 7); x.fill(); x.fillStyle = pick(CLOTH, r); x.beginPath(); x.moveTo(cx - 14, fy - 72); x.lineTo(cx + 14, fy - 72); x.lineTo(cx + 18, fy - 20); x.lineTo(cx - 18, fy - 20); x.fill(); x.fillStyle = '#222'; x.fillRect(cx - 1, fy - 20, 2, 20); } break; }
    case 'shoes': shelves(['#1c1c1c', '#6a3a1a', '#e8e4dc', '#2a3a5a', '#8a2a2a', '#c8a080', '#d04a4a', '#4aa0d0'], 5, 16, 8, H * 0.12, 'shoe'); break;
    case 'jewelry': { for (let i = 0; i < 3; i++) { const cx = a + w * (0.2 + i * 0.3); x.fillStyle = '#1a1a3a'; x.beginPath(); x.moveTo(cx - 12, fy - 40); x.lineTo(cx - 6, fy - 90); x.lineTo(cx + 6, fy - 90); x.lineTo(cx + 12, fy - 40); x.fill(); x.strokeStyle = '#f0d070'; x.lineWidth = 2; x.beginPath(); x.arc(cx, fy - 78, 9, 0.2, Math.PI - 0.2); x.stroke(); } x.fillStyle = '#1c1c1c'; x.fillRect(a, fy - 40, w, 40); x.fillStyle = 'rgba(220,230,255,.5)'; x.fillRect(a, fy - 40, w, 4); break; }
    case 'phone': { for (const cx of [a + w * 0.3, a + w * 0.7]) { table(cx, 60, '#d8c4a0'); for (let i = -2; i <= 2; i++) { x.fillStyle = '#111'; x.fillRect(cx + i * 11 - 3, fy - 46, 7, 11); x.fillStyle = '#6ab0ff'; x.fillRect(cx + i * 11 - 2, fy - 45, 5, 9); } } x.fillStyle = '#2a3a8a'; x.fillRect(mid - 30, H * 0.12, 60, 50); x.fillStyle = '#111'; x.fillRect(mid - 8, H * 0.15, 16, 40); x.fillStyle = '#6ab0ff'; x.fillRect(mid - 6, H * 0.17, 12, 34); break; }
    case 'eyewear': case 'eyedoctor': { x.fillStyle = '#ffffff'; x.fillRect(a, H * 0.12, w, fy - H * 0.12 - 40); x.strokeStyle = '#1c1c1c'; x.lineWidth = 2; for (let y = H * 0.18; y < fy - 50; y += 16) for (let p = a + 10; p < b - 20; p += 26) { x.strokeStyle = pick(['#1c1c1c', '#6a3a1a', '#c8a060', '#2a3a5a'], r); x.beginPath(); x.arc(p, y, 4, 0, 7); x.stroke(); x.beginPath(); x.arc(p + 10, y, 4, 0, 7); x.stroke(); } table(mid, w * 0.5, '#f2f2f2'); break; }
    case 'mattress': { x.fillStyle = '#5a6a7a'; x.fillRect(a + 10, fy - 70, 10, 70); x.fillStyle = '#f4f4f2'; x.fillRect(a + 10, fy - 34, w - 20, 22); x.fillStyle = '#3a3a3a'; x.fillRect(a + 10, fy - 12, w - 20, 12); x.fillStyle = '#ffffff'; x.fillRect(a + 24, fy - 42, 30, 8); x.fillStyle = '#2a4a6a'; x.fillRect(b - 60, fy - 36, 50, 6); break; }
    case 'lighting': { for (let i = 0; i < 6; i++) { const cx = a + w * (0.1 + i * 0.16), cy = 30 + r() * 40; x.fillStyle = '#222'; x.fillRect(cx, 0, 1, cy); x.save(); x.shadowColor = '#ffd890'; x.shadowBlur = 16; x.fillStyle = '#ffe8b0'; x.beginPath(); x.arc(cx, cy + 6, 7, 0, 7); x.fill(); x.restore(); } break; }
    case 'gallery': { x.fillStyle = '#f8f8f6'; x.fillRect(a, 0, w, fy); for (let i = 0; i < 2; i++) { const cx = a + w * (0.28 + i * 0.44); x.fillStyle = '#1c1c1c'; x.fillRect(cx - 26, H * 0.2, 52, 40); for (let k = 0; k < 4; k++) { x.fillStyle = `hsl(${Math.floor(r() * 360)},50%,50%)`; x.fillRect(cx - 22 + r() * 30, H * 0.2 + 4 + r() * 22, 10 + r() * 14, 8 + r() * 10); } } break; }
    case 'pharmacy': case 'vitamins': shelves(['#ffffff', '#f4a020', '#e8e8e8', '#cc0000', '#2a6ad0', '#30a050'], 4, 9, 3, H * 0.18, t === 'vitamins' ? 'bottle' : 'box'); break;
    case 'grocery': { shelves(BRIGHT, 2, 12, 4, H * 0.2, 'box'); for (let p = a + 8; p < b - 8; p += 9) { x.fillStyle = pick(['#d82a1a', '#f0c020', '#4a9a2a', '#f08020'], r); x.beginPath(); x.arc(p, fy - 6, 4, 0, 7); x.fill(); } break; }
    case 'oils': { for (let i = 0; i < 3; i++) { const cx = a + w * (0.2 + i * 0.3); x.fillStyle = '#7a4a2a'; x.beginPath(); x.ellipse(cx, H * 0.35, 18, 22, 0, 0, 7); x.fill(); x.strokeStyle = '#2a2a2a'; x.lineWidth = 2; x.stroke(); } shelves(['#c8a020', '#6a8a20', '#5a1a1a', '#e8c860'], 1, 7, 4, fy - 50, 'bottle'); break; }
    case 'post': { x.fillStyle = '#9a9ea4'; x.fillRect(a, H * 0.12, w * 0.55, fy - H * 0.12 - 4); x.fillStyle = '#c8b070'; for (let y = H * 0.14; y < fy - 14; y += 13) for (let p = a + 3; p < a + w * 0.55 - 12; p += 14) x.fillRect(p, y, 11, 10); for (let s = 0; s < 4; s++) { x.fillStyle = s % 2 ? '#c8a070' : '#b89060'; x.fillRect(a + w * 0.65, fy - 22 - s * 22, w * 0.3, 20); } break; }
    case 'cleaners': { x.fillStyle = '#9a9a9e'; x.fillRect(a, H * 0.2, w, 3); for (let p = a + 4; p < b - 6; p += 8) { x.fillStyle = pick(CLOTH, r); x.fillRect(p, H * 0.2 + 3, 7, 70); x.fillStyle = 'rgba(255,255,255,.35)'; x.fillRect(p, H * 0.2 + 3, 7, 72); } break; }
    case 'travel': case 'office': case 'photo': { for (let i = 0; i < 2; i++) { const cx = a + w * (0.28 + i * 0.44); const gg = x.createLinearGradient(0, H * 0.15, 0, H * 0.45); gg.addColorStop(0, '#7ac8f0'); gg.addColorStop(0.6, '#1a7ab0'); gg.addColorStop(1, '#f0d8a0'); x.fillStyle = gg; x.fillRect(cx - 26, H * 0.15, 52, 40); table(cx, 46, '#e8e8e8'); } person(mid, pick(CLOTH, r), true); break; }
    case 'hair': { x.fillStyle = '#c8d0d8'; x.fillRect(a, H * 0.15, w, 50); for (let i = 0; i < 2; i++) { const cx = a + w * (0.3 + i * 0.4); x.fillStyle = '#7a1414'; x.fillRect(cx - 12, fy - 44, 24, 10); x.fillRect(cx + 8, fy - 74, 6, 34); x.fillStyle = '#c8c8cc'; x.fillRect(cx - 2, fy - 34, 4, 34); if (r() < 0.7) person(cx, pick(CLOTH, r), true); } break; }
    case 'nails': { shelves(['#e84a6a', '#c8102e', '#f4a0c0', '#9040c0', '#2a7ae0', '#f0c020', '#1c1c1c', '#f4e8d8'], 3, 4, 2, H * 0.12, 'bottle'); break; }
    case 'spa': case 'yoga': case 'pilates': case 'barre': { x.fillStyle = 'rgba(244,240,234,.9)'; x.fillRect(a, 0, w, fy); x.fillStyle = '#4a7a4a'; x.beginPath(); x.arc(a + 20, fy - 40, 18, 0, 7); x.fill(); x.fillStyle = '#8a6a4a'; x.fillRect(a + 12, fy - 22, 16, 22);
      if (t !== 'spa') for (let i = 0; i < 2; i++) { const cx = a + w * (0.45 + i * 0.3); x.fillStyle = ['#6a8aa0', '#8a6a9a'][i]; x.fillRect(cx - 24, fy - 4, 48, 4); x.fillStyle = '#e0b090'; x.beginPath(); x.arc(cx - 16, fy - 16, 6, 0, 7); x.fill(); x.fillStyle = '#2a2a30'; x.beginPath(); x.moveTo(cx - 10, fy - 14); x.lineTo(cx + 22, fy - 8); x.lineTo(cx + 22, fy - 4); x.lineTo(cx - 10, fy - 8); x.fill(); } else { x.fillStyle = '#e8e0d4'; x.fillRect(mid - 30, fy - 30, 60, 12); } break; }
    case 'gym': { for (let i = 0; i < 2; i++) { const cx = a + w * (0.3 + i * 0.4); x.fillStyle = '#18181a'; x.fillRect(cx - 24, fy - 8, 48, 8); x.fillRect(cx + 18, fy - 50, 4, 44); x.fillStyle = '#3fb0ff'; x.fillRect(cx + 12, fy - 54, 14, 8); person(cx, pick(CLOTH, r)); } break; }
    default: shelves(BRIGHT, 3, 14, 8, H * 0.2, 'box');
  }
}

// ----------------------------------------------------------------- sidewalk things
const M = (c: number, r = 0.6, m = 0) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m });
function chalkboard(lines: string[], H: FrontHost) {
  const g = new THREE.Group();
  const c = document.createElement('canvas'); c.width = 256; c.height = 320; const x = c.getContext('2d')!;
  x.fillStyle = '#26302a'; x.fillRect(0, 0, 256, 320); x.fillStyle = '#f4f0e4'; x.textAlign = 'center'; x.font = 'bold 30px "Comic Sans MS", "Chalkboard", sans-serif'; x.fillText('TODAY', 128, 50);
  x.font = '22px "Comic Sans MS", "Chalkboard", sans-serif'; lines.slice(0, 4).forEach((l, i) => { let s = 22; while (x.measureText(l).width > 230 && s > 12) { s -= 2; x.font = `${s}px "Comic Sans MS", "Chalkboard", sans-serif`; } x.fillText(l, 128, 110 + i * 52); x.font = '22px "Comic Sans MS", "Chalkboard", sans-serif'; });
  x.strokeStyle = '#f4f0e4'; x.globalAlpha = 0.5; x.strokeRect(10, 10, 236, 300);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const face = new THREE.MeshStandardMaterial({ map: t, roughness: 0.95 }); const wood = M(0x6a4a2a, 0.8); void H;
  for (const s of [1, -1]) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.85, 0.03), [wood, wood, wood, wood, s > 0 ? face : wood, s > 0 ? wood : face]); b.position.set(0, 0.42, s * 0.12); b.rotation.x = s * -0.14; b.castShadow = true; g.add(b); }
  return g;
}
function bistro(col: number) {
  const g = new THREE.Group(); const metal = M(col, 0.4, 0.6);
  const top = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.03, 20), metal); top.position.y = 0.74; top.castShadow = true; g.add(top);
  const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.74, 8), metal); leg.position.y = 0.37; g.add(leg);
  for (const s of [-1, 1]) { const ch = new THREE.Group(); const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.03, 14), metal); seat.position.y = 0.45; ch.add(seat); const back = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.35, 0.03), metal); back.position.set(0, 0.65, 0.18); ch.add(back);
    for (const lx of [-0.13, 0.13]) for (const lz of [-0.13, 0.13]) { const l = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.45, 5), metal); l.position.set(lx, 0.22, lz); ch.add(l); }
    ch.position.x = s * 0.55; ch.rotation.y = s * Math.PI / 2; g.add(ch); }
  return g;
}
function barberPole() {
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d')!; x.fillStyle = '#f4f4f4'; x.fillRect(0, 0, 128, 128);
  for (let i = -4; i < 8; i++) { x.fillStyle = i % 2 ? '#c8102e' : '#1f3f8f'; x.beginPath(); x.moveTo(i * 32, 128); x.lineTo(i * 32 + 16, 128); x.lineTo(i * 32 + 144, 0); x.lineTo(i * 32 + 128, 0); x.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1, 2);
  const g = new THREE.Group(); const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.8, 24), new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: 0.3, roughness: 0.2 })); g.add(pole);
  const chrome = M(0xd8d8dc, 0.15, 1); for (const y of [-0.45, 0.45]) { const cap = new THREE.Mesh(new THREE.SphereGeometry(0.12, 14, 10, 0, Math.PI * 2, y > 0 ? 0 : Math.PI / 2, Math.PI / 2), chrome); cap.position.y = y * 0.92; g.add(cap); }
  const arm = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 0.2), chrome); arm.position.set(0, 0, -0.12); g.add(arm);
  return g;
}
function crates(r: () => number) {
  const g = new THREE.Group(); const wood = M(0x8a6440, 0.9); const pal = [0xd82a1a, 0xf0c020, 0x4a9a2a, 0xf08020, 0x7a2a6a];
  const stand = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.7, 0.55), wood); stand.position.y = 0.35; stand.castShadow = true; g.add(stand);
  for (let c = 0; c < 2; c++) { const col = pal[Math.floor(r() * pal.length)]; const im = new THREE.InstancedMesh(new THREE.SphereGeometry(0.05, 8, 6), M(col, 0.5), 20); const m4 = new THREE.Matrix4();
    for (let i = 0; i < 20; i++) { m4.makeTranslation(-0.45 + c * 0.5 + (i % 5) * 0.09 + 0.04, 0.74 + Math.floor(i / 5) * 0.015, -0.2 + Math.floor(i / 5) * 0.12); im.setMatrixAt(i, m4); } g.add(im); }
  return g;
}
function bookCart(r: () => number) {
  const g = new THREE.Group(); const wood = M(0x5a4028, 0.7); const cart = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.75, 0.5), wood); cart.position.y = 0.45; cart.castShadow = true; g.add(cart);
  const im = new THREE.InstancedMesh(new THREE.BoxGeometry(0.035, 0.22, 0.16), new THREE.MeshStandardMaterial({ roughness: 0.7 }), 26); const m4 = new THREE.Matrix4(); const col = new THREE.Color();
  for (let i = 0; i < 26; i++) { m4.makeTranslation(-0.5 + i * 0.04, 0.94, 0); im.setMatrixAt(i, m4); im.setColorAt(i, col.setHex([0x8a2a2a, 0x2a4a7a, 0x2a6a4a, 0xc8a040, 0x1c1c1c, 0xe8e0d0][Math.floor(r() * 6)])); } g.add(im);
  for (const s of [-1, 1]) { const wh = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.03, 12).rotateX(Math.PI / 2), M(0x1c1c1c)); wh.position.set(s * 0.45, 0.06, 0.26); g.add(wh); }
  return g;
}
function saleRack(r: () => number) {
  const g = new THREE.Group(); const steel = M(0xb8b8bc, 0.25, 0.9);
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 1.1, 8).rotateZ(Math.PI / 2), steel); bar.position.y = 1.4; g.add(bar);
  for (const s of [-1, 1]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 1.4, 6), steel); p.position.set(s * 0.55, 0.7, 0); g.add(p); }
  const im = new THREE.InstancedMesh(new THREE.BoxGeometry(0.05, 0.65, 0.42), new THREE.MeshStandardMaterial({ roughness: 0.9 }), 11); const m4 = new THREE.Matrix4(); const col = new THREE.Color();
  for (let i = 0; i < 11; i++) { m4.makeTranslation(-0.45 + i * 0.09, 1.06, 0); im.setMatrixAt(i, m4); im.setColorAt(i, col.setHex([0x1c1c1c, 0xe8e4dc, 0x2a3a5a, 0x8a2a2a, 0x6a7a5a, 0xc8a080][Math.floor(r() * 6)])); } im.castShadow = true; g.add(im);
  return g;
}
function planter() {
  const g = new THREE.Group(); const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.17, 0.45, 14), M(0x3a3a3a, 0.7)); pot.position.y = 0.22; g.add(pot);
  const bush = new THREE.Mesh(new THREE.SphereGeometry(0.32, 12, 10), M(0x3e6e32, 0.9)); bush.position.y = 0.7; bush.scale.y = 1.2; bush.castShadow = true; g.add(bush); return g;
}
function cross(col: number, H: FrontHost) {
  const g = new THREE.Group(); const m = new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.6 }); H.glow.push(m);
  const a = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.6, 0.2), m), b = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.2, 0.6), m); g.add(a, b);
  const arm = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 0.7), M(0x1c1c1c, 0.4, 0.6)); arm.position.set(0, 0.32, 0); arm.rotation.y = Math.PI / 2; void arm; return g;
}
function mulberry(a: number) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
