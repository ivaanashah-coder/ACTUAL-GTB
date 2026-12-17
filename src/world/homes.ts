// Hand-detailed, walk-around house models for the sites in world.json homeSites. The footprint,
// height and roof planes are the real ones from the building data; facade details (windows, door,
// porch, colours) come from public/world/home-details.json.
import * as THREE from 'three';
import { Physics, RAPIER, G, groups, quatY } from '../physics/physics';
import { Terrain } from './terrain';
import { inPoly, mulberry32 } from '../core/math';
import { U, foliageMaterial } from '../render/materials';
import { leafCards, leafTexture } from './props';
import { whenTexture, useTexture } from '../render/textures';
import { virtualLight } from '../render/lightPool';
import { mergeStatic } from '../render/merge';

export interface HomeDetail {
  street?: string; siding?: string; trim?: string; shutters?: string | null; door?: string; roof?: string; foundation?: string;
  sidingType?: 'clapboard' | 'shingle' | 'brick' | 'stucco'; porch?: 'portico' | 'farmer' | 'stoop'; windowsPerFloor?: number; floors?: number;
  chimney?: 'left' | 'right' | 'none'; frontEdge?: number; muntins?: string; note?: string;
  entry?: 'front' | 'side';          // side: the door is on the side wall nearest the front (side-entrance colonial)
  garage?: number;                    // attached garage bays, doors on the ground floor with a driveway to the street
  garageSide?: 'left' | 'right';      // which end of the front wall, seen from the street
  brickFront?: boolean;               // brick on the street wall, siding on the others
  garrison?: boolean;                 // second floor overhangs the first on the front (Garrison colonial)
  deck?: boolean;                     // wood deck with railing and steps on the back wall
  style?: string; source?: string;
  // front details
  doorAt?: number;                    // door position along the front wall, 0 = left end seen from the street, 1 = right end
  stone?: number[][];                 // stone veneer panels on the front wall: [from, to (0..1 from the left), top in metres above the floor]
  bigWindow?: number;                 // a wide three-sash picture window on the ground floor at this point (0..1)
  coveredPorch?: number[];            // covered porch with white railings on the front wall: [from, to (0..1), depth in metres]
  stepRails?: boolean;                // white railings up the front steps
  sunporch?: 'left' | 'right';        // two-storey enclosed sunporch wing with ribbon windows at that end of the front wall
  dormer?: boolean;                   // gabled dormer on the front roof slope
  lampPost?: boolean;                 // black lamp post beside the front walk
  picketFence?: boolean;              // white picket fence along the front of the lot (gaps for the walk and driveway)
  ironRails?: boolean;                // black iron railings where the walk meets the street
  shed?: 'left' | 'right';            // long driveway down that side of the house to a shed in the back yard
  shrubs?: 'small' | 'large';         // foundation planting; large = big rhododendrons
  walk?: 'concrete' | 'flagstone';    // front walk and steps
  garageDoor?: string;                // garage door colour (default: trim colour)
  garageWide?: boolean;               // one wide door across all bays instead of a door per bay
  garageGlass?: boolean;              // a row of glass panels across the top of the garage door
  garageRoof?: boolean;               // small shingled roof overhang above the garage door
  entryBay?: number[];                // white vertical entry bay on the front wall [from, to] with stacked windows
  bigTree?: number[];                 // a big old oak in front of the house: [position along the front 0..1, metres out from the wall]
}

// ------------------------------------------------------------------ textures
function canvasTex(w: number, h: number, draw: (x: CanvasRenderingContext2D) => void, srgb = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t;
}
function sidingTextures(type: HomeDetail['sidingType'], seed: number) {
  const r = mulberry32(seed);
  if (type === 'brick') {
    const col = canvasTex(512, 512, (x) => { x.fillStyle = '#c8c2b6'; x.fillRect(0, 0, 512, 512); for (let j = 0; j < 16; j++) for (let i = -1; i < 8; i++) { const o = j % 2 ? 32 : 0; const v = 0.75 + r() * 0.35; x.fillStyle = `rgb(${150 * v | 0},${68 * v | 0},${50 * v | 0})`; x.fillRect(i * 64 + o + 2, j * 32 + 2, 60, 28); } });
    const bump = canvasTex(512, 512, (x) => { x.fillStyle = '#000'; x.fillRect(0, 0, 512, 512); x.fillStyle = '#fff'; for (let j = 0; j < 16; j++) for (let i = -1; i < 8; i++) x.fillRect(i * 64 + (j % 2 ? 32 : 0) + 2, j * 32 + 2, 60, 28); }, false);
    return { col, bump, repeat: [1 / 1.6, 1 / 1.2] };
  }
  if (type === 'shingle') {
    const col = canvasTex(512, 512, (x) => { x.fillStyle = '#fff'; x.fillRect(0, 0, 512, 512); for (let j = 0; j < 8; j++) { let i = 0; const off = r() * 40; while (i < 560) { const w = 30 + r() * 40; const v = 0.86 + r() * 0.14; x.fillStyle = `rgb(${255 * v | 0},${255 * v | 0},${255 * v | 0})`; x.fillRect(i - off, j * 64, w - 3, 62); i += w; } x.fillStyle = 'rgba(0,0,0,.35)'; x.fillRect(0, j * 64 + 60, 512, 4); } });
    const bump = canvasTex(512, 512, (x) => { const g = x.createLinearGradient(0, 0, 0, 64); g.addColorStop(0, '#666'); g.addColorStop(0.92, '#fff'); g.addColorStop(1, '#000'); for (let j = 0; j < 8; j++) { x.save(); x.translate(0, j * 64); x.fillStyle = g; x.fillRect(0, 0, 512, 64); x.restore(); } }, false);
    return { col, bump, repeat: [1 / 1.6, 1 / 1.6] };
  }
  // clapboard: 10 cm reveal, shadow line under each board
  const col = canvasTex(256, 512, (x) => { for (let j = 0; j < 16; j++) { const v = 0.93 + r() * 0.07; x.fillStyle = `rgb(${255 * v | 0},${255 * v | 0},${255 * v | 0})`; x.fillRect(0, j * 32, 256, 32); x.fillStyle = 'rgba(0,0,0,.22)'; x.fillRect(0, j * 32 + 28, 256, 4); x.fillStyle = 'rgba(255,255,255,.25)'; x.fillRect(0, j * 32, 256, 2); } });
  const bump = canvasTex(256, 512, (x) => { for (let j = 0; j < 16; j++) { const g = x.createLinearGradient(0, j * 32, 0, j * 32 + 32); g.addColorStop(0, '#555'); g.addColorStop(0.88, '#fff'); g.addColorStop(1, '#000'); x.fillStyle = g; x.fillRect(0, j * 32, 256, 32); } }, false);
  return { col, bump, repeat: [1 / 1.6, 1 / 1.6] };
}
function shingleRoofTex(seed: number) {
  const r = mulberry32(seed);
  const col = canvasTex(512, 512, (x) => { x.fillStyle = '#777'; x.fillRect(0, 0, 512, 512); for (let j = 0; j < 20; j++) { const off = (j % 2) * 24; for (let i = -1; i < 12; i++) { const v = 0.55 + r() * 0.45; x.fillStyle = `rgb(${255 * v | 0},${255 * v | 0},${255 * v | 0})`; x.fillRect(i * 48 + off + 1, j * 25.6, 46, 24); for (let k = 0; k < 30; k++) { x.fillStyle = `rgba(0,0,0,${r() * 0.2})`; x.fillRect(i * 48 + off + r() * 46, j * 25.6 + r() * 24, 2, 2); } } x.fillStyle = 'rgba(0,0,0,.45)'; x.fillRect(0, j * 25.6 + 22, 512, 3); } });
  const bump = canvasTex(512, 512, (x) => { for (let j = 0; j < 20; j++) { const g = x.createLinearGradient(0, j * 25.6, 0, j * 25.6 + 25.6); g.addColorStop(0, '#666'); g.addColorStop(0.85, '#fff'); g.addColorStop(1, '#000'); x.fillStyle = g; x.fillRect(0, j * 25.6, 512, 25.6); } }, false);
  return { col, bump };
}

// ------------------------------------------------------------------ geometry helpers
class Builder {
  P: number[] = []; N: number[] = []; UV: number[] = [];
  quad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, uv: number[][]) {
    const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(d, a)).normalize();
    for (const [p, t] of [[a, uv[0]], [b, uv[1]], [c, uv[2]], [a, uv[0]], [c, uv[2]], [d, uv[3]]] as [THREE.Vector3, number[]][]) { this.P.push(p.x, p.y, p.z); this.N.push(n.x, n.y, n.z); this.UV.push(t[0], t[1]); }
  }
  tri(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, uv: number[][]) {
    const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a)).normalize();
    for (const [p, t] of [[a, uv[0]], [b, uv[1]], [c, uv[2]]] as [THREE.Vector3, number[]][]) { this.P.push(p.x, p.y, p.z); this.N.push(n.x, n.y, n.z); this.UV.push(t[0], t[1]); }
  }
  geo() { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.UV, 2)); return g; }
}
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

export interface HomeSite { id: string; x: number; z: number; radius: number; note?: string; building?: any }

export class HomeModel {
  group = new THREE.Group(); colliders: RAPIER.Collider[] = []; lights: THREE.PointLight[] = []; lantern?: THREE.MeshStandardMaterial;
  front = { x: 0, z: 0, nx: 0, nz: 1, door: new THREE.Vector3() };
  constructor(public site: HomeSite, public d: HomeDetail) {}

  build(T: Terrain, streets: any, phys: Physics) {
    const b = this.site.building; if (!b) return this;
    const D = this.d; const seed = Math.floor(b.x * 13 + b.z);
    const ring: number[][] = b.ring; const n = ring.length;
    let gmin = 1e9, gmax = -1e9; for (const p of ring) { const h = T.height(p[0], p[1]); gmin = Math.min(gmin, h); gmax = Math.max(gmax, h); }
    const found = Math.max(0.55, gmax - gmin + 0.45); const g0 = gmin - 0.3; const floorY = gmin + found;
    const rects: number[][] = b.roof_rects?.length ? b.roof_rects : [];
    const mainSpan = rects.length ? Math.min(rects[0][3], rects[0][4]) * 2 : 8;
    const floors = D.floors ?? Math.max(1, Math.min(3, b.floors >= 3 ? 2 : b.floors));
    const rise = b.roof ? Math.max(b.roof_h, mainSpan * 0.375) : 0;
    const top = gmin + Math.max(b.h, floors * 3.0 + found + rise * 0.9);
    const eave = Math.max(floorY + floors * 2.95, top - rise);

    // outward normals
    const edges = ring.map((p, i) => {
      const q = ring[(i + 1) % n]; const dx = q[0] - p[0], dz = q[1] - p[1], L = Math.hypot(dx, dz);
      let nx = dz / L, nz = -dx / L; const mx = (p[0] + q[0]) / 2, mz = (p[1] + q[1]) / 2;
      if (inPoly(mx + nx * 0.2, mz + nz * 0.2, ring)) { nx = -nx; nz = -nz; }
      return { a: p, b: q, L, nx, nz, mx, mz, dx: dx / L, dz: dz / L };
    });
    // front: the chosen edge, or the long edge facing the nearest street
    let fi = D.frontEdge ?? -1;
    if (fi < 0) {
      let sp: number[] | null = null, best = 1e18;
      if (streets && D.street) {
        const idx = new Set<number>(); streets.streets.forEach((s: any, i: number) => { if (s.n === D.street) idx.add(i); });
        for (const e of streets.edges) if (idx.has(e[2])) for (let k = 3; k < e.length; k += 2) { const dd = (e[k] - b.x) ** 2 + (e[k + 1] - b.z) ** 2; if (dd < best) { best = dd; sp = [e[k], e[k + 1]]; } }
      }
      const tx = sp ? sp[0] - b.x : 0, tz = sp ? sp[1] - b.z : 1; const tl = Math.hypot(tx, tz) || 1;
      let bs = -1e9; edges.forEach((e, i) => { const s = (e.nx * tx + e.nz * tz) / tl * Math.min(1, e.L / 6); if (s > bs) { bs = s; fi = i; } });
    }
    const F = edges[fi];
    // door edge: the front, or for a side entrance the longer wall next to the front
    let di = fi;
    if (D.entry === 'side') { const l = edges[(fi + n - 1) % n], r = edges[(fi + 1) % n]; di = (l.L >= r.L ? (fi + n - 1) % n : (fi + 1) % n); }
    const DE = edges[di];
    // garage: on the front wall if it is long enough, otherwise on the side wall at the chosen end
    const bays = D.garage ?? 0; const gw = bays ? bays * 2.75 + 0.3 : 0;
    let gi = -1, gt0 = 0, gt1 = 0;
    if (bays) {
      const leftEnd = (D.garageSide ?? 'left') === 'left';
      if (F.L >= gw + 4.2) { gi = fi; gt0 = leftEnd ? 0.45 : F.L - 0.45 - gw; gt1 = gt0 + gw; }
      else {
        // side wall touching the chosen end of the front wall: edge before fi starts... edge fi-1 ends at F.a, edge fi+1 starts at F.b
        const si = leftEnd ? (fi + n - 1) % n : (fi + 1) % n; const SE = edges[si];
        if (SE.L >= gw + 0.8) { gi = si; if (leftEnd) { gt1 = SE.L - 0.45; gt0 = gt1 - gw; } else { gt0 = 0.45; gt1 = gt0 + gw; } }
      }
    }
    // door position along its wall, clear of the garage
    let doorT = DE.L / 2;
    if (D.entry === 'side') doorT = (di === (fi + 1) % n) ? Math.min(DE.L - 1.4, 2.2) : Math.max(1.4, DE.L - 2.2);
    if (D.doorAt != null && di === fi) doorT = Math.min(DE.L - 1.4, Math.max(1.4, D.doorAt * DE.L));
    if (gi === di) { if (gt0 < DE.L / 2) doorT = Math.max(doorT, gt1 + 1.6); else doorT = Math.min(doorT, gt0 - 1.6); }
    let backI = -1; { let bs = 1e9; edges.forEach((e, i) => { const sc = e.nx * F.nx + e.nz * F.nz; if (e.L >= 3.5 && sc < bs) { bs = sc; backI = i; } }); }
    const doorX = DE.a[0] + DE.dx * doorT, doorZ = DE.a[1] + DE.dz * doorT;
    this.front = { x: F.mx, z: F.mz, nx: F.nx, nz: F.nz, door: new THREE.Vector3(doorX + DE.nx * 0.1, floorY, doorZ + DE.nz * 0.1) };

    // ---------------- materials
    const st = sidingTextures(D.sidingType ?? 'clapboard', seed);
    const siding = new THREE.MeshStandardMaterial({ color: D.siding ?? '#' + (b.facade as number).toString(16).padStart(6, '0'), map: st.col, bumpMap: st.bump, bumpScale: 2.5, roughness: 0.78 });
    const trim = new THREE.MeshStandardMaterial({ color: D.trim ?? '#f3f1ea', roughness: 0.55 });
    const rt = shingleRoofTex(seed);
    const roofM = new THREE.MeshStandardMaterial({ color: D.roof ?? '#' + (b.roof_col as number).toString(16).padStart(6, '0'), map: rt.col, bumpMap: rt.bump, bumpScale: 3, roughness: 0.92, side: THREE.DoubleSide });
    const stone = new THREE.MeshStandardMaterial({ color: D.foundation ?? '#8d877c', roughness: 0.95, map: sidingTextures('brick', seed + 3).col });
    const glass = new THREE.MeshPhysicalMaterial({ color: 0x1a2430, roughness: 0.04, metalness: 0.1, envMapIntensity: 2.2, clearcoat: 1, emissive: 0xffc27a, emissiveIntensity: 0 });
    const shutterM = new THREE.MeshStandardMaterial({ color: D.shutters ?? '#1f2a22', roughness: 0.6 });
    const doorM = new THREE.MeshStandardMaterial({ color: D.door ?? '#7a1d1d', roughness: 0.35, metalness: 0.05 });
    const brass = new THREE.MeshStandardMaterial({ color: 0xc9a24a, roughness: 0.25, metalness: 1 });
    const brick = new THREE.MeshStandardMaterial({ color: 0x9a4a36, roughness: 0.9, map: sidingTextures('brick', seed + 9).col });
    this.lantern = new THREE.MeshStandardMaterial({ color: 0xfff2d0, emissive: 0xffc070, emissiveIntensity: 0, roughness: 0.2, transparent: true, opacity: 0.9 });
    U; // shared uniforms available for later weathering

    const G = this.group; G.name = 'home ' + this.site.id;
    const mesh = (g: THREE.BufferGeometry, m: THREE.Material, cast = true) => { const o = new THREE.Mesh(g, m); o.castShadow = cast; o.receiveShadow = true; G.add(o); return o; };
    const boxAt = (w: number, h: number, dd: number, x: number, y: number, z: number, rot: number, m: THREE.Material, cast = true) => { const o = mesh(new THREE.BoxGeometry(w, h, dd), m, cast); o.position.set(x, y, z); o.rotation.y = rot; return o; };

    // ---------------- foundation and walls (UV in metres for siding)
    const wall = new Builder(), fnd = new Builder(), wallB = new Builder();
    const bt = sidingTextures('brick', seed + 11);
    for (const [ei, e] of edges.entries()) {
      const a0 = V(e.a[0], g0, e.a[1]), b0 = V(e.b[0], g0, e.b[1]);
      const a1 = V(e.a[0], floorY, e.a[1]), b1 = V(e.b[0], floorY, e.b[1]);
      const out = (v: THREE.Vector3, k: number) => v.clone().add(V(e.nx * k, 0, e.nz * k));
      fnd.quad(out(a0, 0.06), out(b0, 0.06), out(b1, 0.06), out(a1, 0.06), [[0, 0], [e.L, 0], [e.L, found], [0, found]]);
      const a2 = V(e.a[0], eave, e.a[1]), b2 = V(e.b[0], eave, e.b[1]);
      const brickWall = D.brickFront && ei === fi;
      const rp = brickWall ? bt.repeat : st.repeat;
      (brickWall ? wallB : wall).quad(a1, b1, b2, a2, [[0, floorY], [e.L, floorY], [e.L, eave], [0, eave]].map((t) => [t[0] * rp[0], t[1] * rp[1]]));
    }
    // flat cap under the roofs (covers footprint parts no roof plane reaches)
    const shape = new THREE.Shape(ring.map((p) => new THREE.Vector2(p[0], -p[1])));
    const cap = new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2); cap.translate(0, eave + 0.02, 0);
    mesh(wall.geo(), siding); mesh(fnd.geo(), stone);
    const brickFrontM = new THREE.MeshStandardMaterial({ color: '#efe6dc', map: bt.col, bumpMap: bt.bump, bumpScale: 2.2, roughness: 0.9 });
    if (wallB.P.length) mesh(wallB.geo(), brickFrontM);
    // photo textures from public/textures replace the drawn ones when present (siding keeps the house's paint colour)
    const sidRep = st.repeat as [number, number];
    whenTexture('siding', (t) => useTexture(siding, t, sidRep, true));
    whenTexture('brick', (t) => { useTexture(brickFrontM, t, bt.repeat as [number, number]); useTexture(brick, t, [1, 1]); useTexture(stone, t, [1, 1]); });
    whenTexture('shingles', (t) => useTexture(roofM, t, [1 / 1.6, 1 / 1.6])); mesh(cap, new THREE.MeshStandardMaterial({ color: 0x3b3a38, roughness: 0.9, side: THREE.DoubleSide }));

    // corner boards, frieze board under the eave
    for (const e of edges) {
      const rot = -Math.atan2(e.dz, e.dx);
      boxAt(0.16, eave - floorY, 0.16, e.a[0] + e.nx * 0.03, (eave + floorY) / 2, e.a[1] + e.nz * 0.03, rot, trim);
      boxAt(e.L + 0.1, 0.26, 0.06, e.mx + e.nx * 0.04, eave - 0.14, e.mz + e.nz * 0.04, rot, trim);
      boxAt(e.L + 0.1, 0.12, 0.05, e.mx + e.nx * 0.04, floorY + 0.06, e.mz + e.nz * 0.04, rot, trim);
    }

    // ---------------- windows
    const fh = (eave - floorY) / floors;
    const windowAt = (e: typeof edges[0], t: number, y: number, w: number, h: number, shutters: boolean, out = 0) => {
      const rot = -Math.atan2(e.dz, e.dx); const cx = e.a[0] + e.dx * t + e.nx * (0.02 + out), cz = e.a[1] + e.dz * t + e.nz * (0.02 + out);
      const off = (k: number) => [cx + e.nx * k, cz + e.nz * k];
      let [x, z] = off(0.01); boxAt(w, h, 0.04, x, y, z, rot, glass, false);
      [x, z] = off(0.05);
      boxAt(w + 0.2, 0.1, 0.08, x, y + h / 2 + 0.05, z, rot, trim); boxAt(w + 0.24, 0.12, 0.14, x, y + h / 2 + 0.18, z, rot, trim); // head + cap
      boxAt(w + 0.24, 0.06, 0.16, x, y - h / 2 - 0.04, z, rot, trim); // sill
      for (const s of [-1, 1]) { const [px, pz] = [x + e.dx * s * (w / 2 + 0.05), z + e.dz * s * (w / 2 + 0.05)]; boxAt(0.1, h + 0.1, 0.08, px, y, pz, rot, trim); }
      // muntins: 6-over-6 sash
      [x, z] = off(0.035); boxAt(w, 0.05, 0.03, x, y, z, rot, trim);
      for (const fy of [-0.25, 0.25]) boxAt(w, 0.02, 0.02, x, y + fy * h, z, rot, trim);
      for (const fx of [-1 / 6, 1 / 6]) boxAt(0.02, h, 0.02, x + e.dx * fx * w, y, z + e.dz * fx * w, rot, trim);
      if (shutters && D.shutters !== null) for (const s of [-1, 1]) {
        const [px, pz] = [cx + e.nx * 0.05 + e.dx * s * (w / 2 + 0.33), cz + e.nz * 0.05 + e.dz * s * (w / 2 + 0.33)];
        const sh = boxAt(w * 0.5, h + 0.05, 0.04, px, y, pz, rot, shutterM);
        for (let k = -3; k <= 3; k++) { const l = boxAt(w * 0.46, 0.015, 0.03, px + e.nx * 0.02, y + k * h * 0.13, pz + e.nz * 0.02, rot, shutterM, false); l.rotation.x = 0.4; } sh;
      }
    };
    edges.forEach((e, i) => {
      if (e.L < 1.6) return;
      const isFront = i === fi; const per = isFront ? (D.windowsPerFloor ?? Math.max(2, Math.round(e.L / 2.6))) : Math.max(1, Math.floor(e.L / 3.2));
      for (let f = 0; f < floors; f++) {
        for (let k = 0; k < per; k++) {
          let t = (e.L * (k + 0.5)) / per;
          if (i === di && f === 0 && Math.abs(t - doorT) < 1.3) { if (isFront && per % 2 === 1 && Math.abs(doorT - e.L / 2) < 0.1) continue; t += t < doorT ? -0.55 : 0.55; if (Math.abs(t - doorT) < 1.1) continue; }
          if (i === gi && f === 0 && t > gt0 - 0.7 && t < gt1 + 0.7) continue;
          if (D.deck && i === backI && f === 0 && Math.abs(t - e.L / 2) < 1.5) continue;
          if (t < 0.7 || t > e.L - 0.7) continue;
          if (isFront && f === 0 && D.bigWindow != null && Math.abs(t - D.bigWindow * e.L) < 2.0) continue;
          if (isFront && D.sunporch && (D.sunporch === 'left' ? t < 3.6 : t > e.L - 3.6)) continue;
          if (isFront && D.entryBay && t > D.entryBay[0] * e.L - 0.8 && t < D.entryBay[1] * e.L + 0.8) continue;
          const wy = floorY + fh * f + fh * 0.52;
          const onStone = isFront && (D.stone ?? []).some((p) => t > p[0] * e.L - 0.8 && t < p[1] * e.L + 0.8 && wy - 0.8 < floorY + p[2]);
          const over = (D.garrison && isFront && f >= 1 ? 0.42 : 0) + (onStone ? 0.09 : 0);
          const wh = f === floors - 1 ? 1.35 : 1.55; windowAt(e, t, floorY + fh * f + fh * 0.52, 0.9, wh, isFront || e.L > 6, over);
        }
      }
    });

    // ---------------- front door, portico, steps
    let walkEnd = [F.mx + F.nx * 12, F.mz + F.nz * 12];
    const walkM = (() => {
      const r = mulberry32(seed + 33);
      if (D.walk === 'flagstone') return new THREE.MeshStandardMaterial({ roughness: 0.9, map: canvasTex(256, 256, (x) => { x.fillStyle = '#4a4a48'; x.fillRect(0, 0, 256, 256); for (let i = 0; i < 26; i++) { const cs = [[120, 128, 136], [150, 140, 120], [140, 92, 80], [110, 118, 112]][Math.floor(r() * 4)]; const v = 0.8 + r() * 0.35; x.fillStyle = `rgb(${cs[0] * v | 0},${cs[1] * v | 0},${cs[2] * v | 0})`; const px = r() * 256, py = r() * 256, w = 40 + r() * 50, h = 30 + r() * 40; x.beginPath(); x.moveTo(px, py); x.lineTo(px + w, py + r() * 8); x.lineTo(px + w - r() * 8, py + h); x.lineTo(px + r() * 6, py + h - r() * 6); x.closePath(); x.fill(); } }) });
      const cm = new THREE.MeshStandardMaterial({ color: 0xb9b6ae, roughness: 0.88, map: canvasTex(128, 128, (x) => { x.fillStyle = '#fff'; x.fillRect(0, 0, 128, 128); for (let i = 0; i < 400; i++) { x.fillStyle = `rgba(0,0,0,${r() * 0.08})`; x.fillRect(r() * 128, r() * 128, 2, 2); } x.fillStyle = 'rgba(0,0,0,.25)'; x.fillRect(0, 0, 128, 2); }) });
      whenTexture('concrete', (t) => useTexture(cm, t, [1, 1])); return cm;
    })();
    const cardMat = foliageMaterial({ map: leafTexture() });
    {
      const e = DE; const rot = -Math.atan2(e.dz, e.dx); const cx = doorX + e.nx * 0.03, cz = doorZ + e.nz * 0.03;
      const at = (k: number, s = 0) => [cx + e.nx * k + e.dx * s, cz + e.nz * k + e.dz * s];
      let [x, z] = at(0.02); boxAt(1.0, 2.15, 0.06, x, floorY + 1.08, z, rot, doorM);
      for (const [py, ph] of [[0.55, 0.7], [1.45, 0.8]]) for (const s of [-0.22, 0.22]) { const [qx, qz] = at(0.06, s); boxAt(0.34, ph, 0.02, qx, floorY + py, qz, rot, doorM); }
      [x, z] = at(0.08, 0.36); const knob = mesh(new THREE.SphereGeometry(0.035, 10, 8), brass); knob.position.set(x, floorY + 1.0, z);
      // fanlight transom
      [x, z] = at(0.03); const fan = mesh(new THREE.CircleGeometry(0.55, 20, 0, Math.PI), glass, false); fan.position.set(x, floorY + 2.18, z); fan.rotation.y = rot;
      boxAt(1.3, 0.12, 0.1, x, floorY + 2.2, z, rot, trim);
      for (const s of [-0.7, 0.7]) { const [px, pz] = at(0.07, s); boxAt(0.18, 2.75, 0.08, px, floorY + 1.38, pz, rot, trim); }
      const porch = D.porch ?? 'portico';
      const depth = porch === 'farmer' ? 2.4 : porch === 'stoop' ? 1.1 : 1.6, width = porch === 'farmer' ? Math.min(e.L - 0.6, 6, 2 * Math.min(doorT, e.L - doorT) - 0.3) : 2.6;
      // deck
      [x, z] = at(depth / 2 + 0.05); boxAt(width, 0.16, depth, x, floorY - 0.08, z, rot, trim);
      boxAt(width - 0.1, floorY - g0 - 0.16, depth - 0.1, x, (floorY - 0.16 + g0) / 2, z, rot, stone);
      this.colliders.push(phys.world.createCollider(RAPIER.ColliderDesc.cuboid(width / 2, (floorY - g0) / 2, depth / 2).setTranslation(x, (floorY + g0) / 2, z).setRotation(quatY(Math.atan2(e.dz, e.dx) * -1 + 0)).setCollisionGroups(groups(G_WORLD, 0xffff))));
      // steps down to the walk
      const nSteps = Math.max(1, Math.ceil((floorY - T.height(cx + e.nx * (depth + 0.6), cz + e.nz * (depth + 0.6))) / 0.19));
      for (let s = 0; s < nSteps; s++) {
        const k = depth + 0.17 + s * 0.32; const yTop = floorY - (s + 1) * ((floorY - gmin) / (nSteps + 0.5));
        [x, z] = at(k); const hh = yTop - g0; boxAt(1.6, hh, 0.34, x, g0 + hh / 2, z, rot, walkM);
        this.colliders.push(phys.world.createCollider(RAPIER.ColliderDesc.cuboid(0.8, hh / 2, 0.17).setTranslation(x, g0 + hh / 2, z).setRotation(quatY(-Math.atan2(e.dz, e.dx))).setCollisionGroups(groups(G_WORLD, 0xffff))));
      }
      if (porch !== 'stoop') {
        // columns and roof (pediment for a portico, shed roof for a farmer's porch)
        const cols = porch === 'farmer' ? 4 : 2; const ph = porch === 'farmer' ? fh - 0.2 : 2.9;
        for (let c = 0; c < cols; c++) { const s = -width / 2 + 0.2 + (c * (width - 0.4)) / (cols - 1); [x, z] = at(depth - 0.15, s); const col = mesh(new THREE.CylinderGeometry(0.1, 0.12, ph, 14), trim); col.position.set(x, floorY + ph / 2, z); }
        [x, z] = at(depth / 2); boxAt(width + 0.2, 0.22, depth + 0.1, x, floorY + ph + 0.11, z, rot, trim);
        if (porch === 'portico') {
          const pr = new THREE.Shape([new THREE.Vector2(-width / 2 - 0.15, 0), new THREE.Vector2(width / 2 + 0.15, 0), new THREE.Vector2(0, 0.8)]);
          const pg = new THREE.ExtrudeGeometry(pr, { depth: depth + 0.1, bevelEnabled: false }); pg.translate(0, 0, -(depth + 0.1) / 2);
          const pm = mesh(pg, trim); [x, z] = at(depth / 2); pm.position.set(x, floorY + ph + 0.22, z); pm.rotation.y = rot;
          const rg = new THREE.PlaneGeometry(depth + 0.3, Math.hypot(width / 2 + 0.25, 0.85)); for (const s of [-1, 1]) { const rm = mesh(rg, roofM); rm.position.set(x + e.dx * s * (width / 4 + 0.05), floorY + ph + 0.65, z + e.dz * s * (width / 4 + 0.05)); rm.rotation.set(0, rot + Math.PI / 2, 0); rm.rotateX(-Math.PI / 2 + s * -Math.atan2(0.85, width / 2 + 0.25)); }
        } else {
          const rm = mesh(new THREE.PlaneGeometry(width + 0.3, depth + 0.4), roofM); [x, z] = at(depth / 2 + 0.05); rm.position.set(x, floorY + ph + 0.35, z); rm.rotation.set(-Math.PI / 2 + 0.25, rot, 0, 'YXZ');
          for (let c = 0; c < 12; c++) { const s = -width / 2 + (c + 0.5) * (width / 12); [x, z] = at(depth - 0.15, s); boxAt(0.05, 0.6, 0.05, x, floorY + 0.4, z, rot, trim); }
          [x, z] = at(depth - 0.15); boxAt(width, 0.07, 0.1, x, floorY + 0.75, z, rot, trim);
        }
      }
      // lanterns either side of the door
      for (const s of [-0.95, 0.95]) {
        [x, z] = at(0.15, s); const l = mesh(new THREE.CylinderGeometry(0.09, 0.07, 0.32, 8), this.lantern, false); l.position.set(x, floorY + 1.85, z);
        const lc = mesh(new THREE.ConeGeometry(0.12, 0.12, 8), new THREE.MeshStandardMaterial({ color: 0x111111, metalness: 0.7, roughness: 0.4 })); lc.position.set(x, floorY + 2.07, z);
      }
      [x, z] = at(1.2); const pl = new THREE.PointLight(0xffc27a, 0, 9, 2); pl.position.set(x, floorY + 2.2, z); virtualLight(pl, G); this.lights.push(pl);
      // walkway to the street
      const walkLen = di === fi ? 14 : 5; for (let s = 0; s < walkLen; s++) { [x, z] = at(depth + 0.6 + nSteps * 0.32 + s * 0.9); const y = T.height(x, z); const slab = boxAt(1.2, 0.1, 0.85, x, y + 0.03, z, rot, walkM, false); slab.receiveShadow = true; walkEnd = [x, z]; }
      // foundation shrubs
      const rnd = mulberry32(seed + 5);
      for (let s = 0.8; s < e.L - 0.6; s += D.shrubs === 'large' ? 2.0 : 1.1) { if (Math.abs(s - doorT) < width / 2 + 0.5) continue; if (di === gi && s > gt0 - 0.6 && s < gt1 + 0.6) continue; const px = e.a[0] + e.dx * s + e.nx * 0.75, pz = e.a[1] + e.dz * s + e.nz * 0.75; const big = D.shrubs === 'large' ? 1.7 : 1; const sh = mesh(leafCards(seed + Math.floor(s * 10), (0.75 + rnd() * 0.25) * big, 0.55 * big, Math.round(50 * big), 0x2c5426, 0.78, 0.45), cardMat); sh.position.set(px + e.nx * (big - 1) * 0.5, T.height(px, pz), pz + e.nz * (big - 1) * 0.5); sh.rotation.y = rnd() * 6.28; }
    }

    // ---------------- roofs: gabled or hipped over each roof rectangle
    const roofB = new Builder(); const gable = new Builder();
    rects.forEach((r, ri) => {
      const [rcx, rcz, ang, ha, hb] = r; const ca = Math.cos(ang), sa = Math.sin(ang);
      const along = ha >= hb; const L2 = (along ? ha : hb) + 0.3, W2 = (along ? hb : ha) + 0.35; // overhangs
      const ux = along ? ca : -sa, uz = along ? sa : ca; const vx = -uz, vz = ux; // u: ridge direction, v: across
      const rr = ri === 0 ? rise : rise * Math.min(1, (along ? hb : ha) / (mainSpan / 2));
      const ey = ri === 0 ? eave : Math.min(eave, eave - 0.1); const ry = ey + rr;
      const P = (u: number, v: number, y: number) => V(rcx + ux * u + vx * v, y, rcz + uz * u + vz * v);
      const hip = b.roof === 2 || b.roof === 3;
      const inset = hip ? Math.min(L2, W2) : 0;
      for (const s of [-1, 1]) {
        const e0 = P(-L2 * s, W2 * s, ey - 0.1), e1 = P(L2 * s, W2 * s, ey - 0.1), r1 = P((L2 - inset) * s, 0, ry), r0 = P(-(L2 - inset) * s, 0, ry);
        const sl = Math.hypot(W2, rr);
        roofB.quad(e0, e1, r1, r0, [[0, 0], [2 * L2 / 1.6, 0], [2 * L2 / 1.6, sl / 1.6], [0, sl / 1.6]]);
        // fascia and gutter
        const fa = P(0, W2 * s, ey - 0.2); boxAt(2 * L2, 0.2, 0.04, fa.x, fa.y, fa.z, -Math.atan2(uz, ux), trim);
        const gu = mesh(new THREE.CylinderGeometry(0.06, 0.06, 2 * L2, 8, 1, true).rotateZ(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xeeeeea, roughness: 0.4, metalness: 0.3, side: THREE.DoubleSide }));
        const gp = P(0, (W2 + 0.06) * s, ey - 0.2); gu.position.copy(gp); gu.rotation.y = -Math.atan2(uz, ux);
        if (hip) roofB.tri(P(L2 * s, W2 * s, ey - 0.1), P(L2 * s, -W2 * s, ey - 0.1), P((L2 - inset) * s, 0, ry), [[0, 0], [2 * W2 / 1.6, 0], [W2 / 1.6, 1.5]]);
        else {
          // gable end wall in siding, with a rake trim board and an attic window
          const g0p = P(L2 * s - 0.3 * s, W2 - 0.35, ey), g1p = P(L2 * s - 0.3 * s, -(W2 - 0.35), ey), gt = P(L2 * s - 0.3 * s, 0, ry - 0.08);
          gable.tri(g0p, g1p, gt, [[0, ey * st.repeat[1]], [2 * (W2 - 0.35) * st.repeat[0], ey * st.repeat[1]], [(W2 - 0.35) * st.repeat[0], (ry - 0.08) * st.repeat[1]]]);
          gable.tri(g1p, g0p, gt, [[0, ey * st.repeat[1]], [2 * (W2 - 0.35) * st.repeat[0], ey * st.repeat[1]], [(W2 - 0.35) * st.repeat[0], (ry - 0.08) * st.repeat[1]]]);
          if (rr > 1.6 && ri === 0) { const wp = P((L2 - 0.27) * s, 0, ey + rr * 0.42); const aw = boxAt(0.7, 0.9, 0.05, wp.x, wp.y, wp.z, -Math.atan2(uz, ux) + Math.PI / 2, glass, false); aw; const af = boxAt(0.85, 1.05, 0.04, wp.x - ux * s * 0.01, wp.y, wp.z - uz * s * 0.01, -Math.atan2(uz, ux) + Math.PI / 2, trim); af; }
        }
      }
      // ridge cap
      if (!hip || L2 - inset > 0.1) { const rp = P(0, 0, ry + 0.03); boxAt(2 * (L2 - inset) + 0.05, 0.08, 0.3, rp.x, rp.y, rp.z, -Math.atan2(uz, ux), roofM); }
      // chimney on one gable end of the main roof
      if (ri === 0 && (D.chimney ?? 'right') !== 'none') {
        const s = D.chimney === 'left' ? -1 : 1; const cp = P((L2 - 1.0) * s, W2 * 0.25, 0); const ch = ry + 0.9 - g0;
        boxAt(0.75, ch, 0.6, cp.x, g0 + ch / 2, cp.z, -Math.atan2(uz, ux), brick); boxAt(0.85, 0.12, 0.7, cp.x, g0 + ch, cp.z, -Math.atan2(uz, ux), stone);
      }
    });
    mesh(roofB.geo(), roofM); { const gm = new THREE.MeshStandardMaterial({ color: siding.color, map: st.col, bumpMap: st.bump, bumpScale: 2.5, roughness: 0.78, side: THREE.DoubleSide }); mesh(gable.geo(), gm); whenTexture('siding', (t) => useTexture(gm, t, sidRep, true)); }

    // mailbox and lamp post at the street end of the walk
    { const [x, z] = [F.mx + F.nx * 12, F.mz + F.nz * 12]; const y = T.height(x, z);
      const post = mesh(new THREE.BoxGeometry(0.1, 1.1, 0.1), trim); post.position.set(x + F.dx * 1.2, y + 0.55, z + F.dz * 1.2);
      const box = mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.48, 12, 1, false, 0, Math.PI).rotateZ(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x1a1a1a, metalness: 0.6, roughness: 0.4 })); box.position.set(x + F.dx * 1.2, y + 1.15, z + F.dz * 1.2); box.rotation.y = -Math.atan2(F.dz, F.dx) + Math.PI / 2; }


    // ---------------- Garrison overhang: the second floor sits 42 cm proud of the first on the front
    if (D.garrison && floors >= 2) {
      const e = F; const rot = -Math.atan2(e.dz, e.dx); const y0 = floorY + fh, h = eave - y0, o = 0.42;
      const tex = st.col.clone(); tex.repeat.set((e.L + 0.2) * st.repeat[0], h * st.repeat[1]); tex.needsUpdate = true;
      const bmp = st.bump.clone(); bmp.repeat.copy(tex.repeat); bmp.needsUpdate = true;
      const sm = new THREE.MeshStandardMaterial({ color: siding.color, map: tex, bumpMap: bmp, bumpScale: 2.5, roughness: 0.78 });
      whenTexture('siding', (t) => useTexture(sm, t, sidRep, true));
      boxAt(e.L + 0.2, h, o, e.mx + e.nx * o / 2, y0 + h / 2, e.mz + e.nz * o / 2, rot, sm);
      boxAt(e.L + 0.24, 0.14, o + 0.04, e.mx + e.nx * o / 2, y0 + 0.07, e.mz + e.nz * o / 2, rot, trim); // band board
      // carved drops under the corners of the overhang
      for (const t of [0.05, e.L - 0.05]) { const px = e.a[0] + e.dx * t + e.nx * (o - 0.08), pz = e.a[1] + e.dz * t + e.nz * (o - 0.08); const dr = mesh(new THREE.CylinderGeometry(0.02, 0.08, 0.32, 10), trim); dr.position.set(px, y0 - 0.16, pz); }
    }

    // ---------------- attached garage doors and the driveway to the street
    if (gi >= 0) {
      const e = edges[gi]; const rot = -Math.atan2(e.dz, e.dx); const dh = 2.15, dw = bays === 1 ? 2.6 : 2.45; const y0 = gmin;
      const cols = D.garageWide ? 8 : 4;
      const gdTex = canvasTex(512, 256, (x) => { x.fillStyle = '#f1efe9'; x.fillRect(0, 0, 512, 256); const cw = 512 / cols; for (let j = 0; j < 4; j++) { x.fillStyle = 'rgba(0,0,0,.3)'; x.fillRect(0, j * 64 + 60, 512, 4); for (let i = 0; i < cols; i++) { if (D.garageGlass && j === 0) { x.fillStyle = '#1c2228'; x.fillRect(i * cw + 10, 14, cw - 20, 34); x.fillStyle = 'rgba(160,190,210,.35)'; x.fillRect(i * cw + 12, 16, cw - 30, 8); continue; } x.strokeStyle = 'rgba(0,0,0,.2)'; x.lineWidth = 3; x.strokeRect(i * cw + 8, j * 64 + 10, cw - 16, 42); x.strokeStyle = 'rgba(255,255,255,.12)'; x.strokeRect(i * cw + 11, j * 64 + 13, cw - 22, 36); } } });
      const gdM = new THREE.MeshStandardMaterial({ color: D.garageDoor ?? D.trim ?? '#f3f1ea', map: gdTex, roughness: 0.45 });
      const doors = D.garageWide ? 1 : bays; const dW = D.garageWide ? gw - 0.6 : dw;
      if (D.garageRoof) {
        const [rx, rz] = [e.a[0] + e.dx * (gt0 + gt1) / 2 + e.nx * 0.45, e.a[1] + e.dz * (gt0 + gt1) / 2 + e.nz * 0.45];
        const pent = boxAt(gw + 0.5, 0.07, 1.0, rx, y0 + dh + 0.62, rz, rot, roofM); pent.rotation.x = 0; pent.rotateX(-0.32);
        boxAt(gw + 0.55, 0.2, 0.05, rx + e.nx * 0.5, y0 + dh + 0.44, rz + e.nz * 0.5, rot, trim); // fascia
      }
      for (let k = 0; k < doors; k++) {
        const t = gt0 + 0.3 + dW / 2 + k * (dW + 0.3); const px = e.a[0] + e.dx * t + e.nx * 0.09, pz = e.a[1] + e.dz * t + e.nz * 0.09; const dw = dW;
        boxAt(dw, dh, 0.08, px, y0 + dh / 2, pz, rot, gdM);
        boxAt(dw + 0.3, 0.16, 0.14, px + e.nx * 0.03, y0 + dh + 0.1, pz + e.nz * 0.03, rot, trim);
        for (const s of [-1, 1]) boxAt(0.14, dh, 0.14, px + e.dx * s * (dw / 2 + 0.08) + e.nx * 0.03, y0 + dh / 2, pz + e.dz * s * (dw / 2 + 0.08) + e.nz * 0.03, rot, trim);
        // carriage light over each door
        const lp = mesh(new THREE.CylinderGeometry(0.08, 0.06, 0.26, 8), this.lantern!, false); lp.position.set(px + e.nx * 0.18, y0 + dh + 0.5, pz + e.nz * 0.18);
      }
      // driveway: asphalt slabs from the doors toward the street, following the ground
      const asph = new THREE.MeshStandardMaterial({ color: 0x2b2c2e, roughness: 0.88 });
      const mid = (gt0 + gt1) / 2; const len = gi === fi ? 13 : 9;
      for (let s = 0; s < len; s++) {
        const k = 0.6 + s * 1.0; const x = e.a[0] + e.dx * mid + e.nx * k, z = e.a[1] + e.dz * mid + e.nz * k; const y = T.height(x, z);
        const slab = boxAt(gw + 0.4, 0.08, 1.02, x, y + 0.02, z, rot, asph, false); slab.receiveShadow = true;
      }
      // a side-wall garage still needs a drive out to the street: turn toward the front
      if (gi !== fi) for (let s = 0; s < 12; s++) {
        const bx = e.a[0] + e.dx * mid + e.nx * (len - 0.4), bz = e.a[1] + e.dz * mid + e.nz * (len - 0.4);
        const x = bx + F.nx * s, z = bz + F.nz * s; const y = T.height(x, z);
        const slab = boxAt(gw + 0.4, 0.08, 1.02, x, y + 0.02, z, -Math.atan2(F.dz, F.dx), asph, false); slab.receiveShadow = true;
      }
    }

    // ---------------- back deck with railing and steps to the yard
    if (D.deck) {
      const bi = backI;
      if (bi >= 0) {
        const e = edges[bi]; const rot = -Math.atan2(e.dz, e.dx); const w = Math.min(e.L - 0.8, 6.5), dp = 3.6; const top = floorY - 0.05;
        const wood = new THREE.MeshStandardMaterial({ color: 0x8a6a4a, roughness: 0.8, map: canvasTex(256, 256, (x) => { x.fillStyle = '#fff'; x.fillRect(0, 0, 256, 256); for (let i = 0; i < 16; i++) { x.fillStyle = `rgba(0,0,0,${0.05 + (i % 3) * 0.04})`; x.fillRect(i * 16, 0, 2, 256); } }) });
        whenTexture('wood', (t) => useTexture(wood, t, [0.5, 0.5]));
        const at = (k: number, sAlong: number) => [e.mx + e.nx * k + e.dx * sAlong, e.mz + e.nz * k + e.dz * sAlong];
        let [x, z] = at(dp / 2 + 0.05, 0); boxAt(w, 0.12, dp, x, top - 0.06, z, rot, wood);
        this.colliders.push(phys.world.createCollider(RAPIER.ColliderDesc.cuboid(w / 2, 0.06, dp / 2).setTranslation(x, top - 0.06, z).setRotation(quatY(rot)).setCollisionGroups(groups(G_WORLD, 0xffff))));
        // posts under, railing around the three open sides (gap for the stairs)
        for (const [k, sa] of [[0.2, -w / 2 + 0.1], [0.2, w / 2 - 0.1], [dp - 0.05, -w / 2 + 0.1], [dp - 0.05, w / 2 - 0.1], [dp - 0.05, 0]] as number[][]) {
          [x, z] = at(k, sa); const gy = T.height(x, z); const ph = top - gy; if (ph > 0.05) boxAt(0.14, ph, 0.14, x, gy + ph / 2, z, rot, wood);
        }
        const railH = 0.95;
        const railSeg = (k0: number, s0: number, k1: number, s1: number) => {
          const [x0, z0] = at(k0, s0), [x1, z1] = at(k1, s1); const L = Math.hypot(x1 - x0, z1 - z0); const r = -Math.atan2(z1 - z0, x1 - x0);
          boxAt(L, 0.06, 0.1, (x0 + x1) / 2, top + railH, (z0 + z1) / 2, r, trim);
          for (let q = 0.12; q < L; q += 0.13) boxAt(0.035, railH, 0.035, x0 + (x1 - x0) * q / L, top + railH / 2, z0 + (z1 - z0) * q / L, r, trim, false);
          this.colliders.push(phys.world.createCollider(RAPIER.ColliderDesc.cuboid(L / 2, railH / 2, 0.05).setTranslation((x0 + x1) / 2, top + railH / 2, (z0 + z1) / 2).setRotation(quatY(r)).setCollisionGroups(groups(G_WORLD, 0xffff))));
        };
        railSeg(0.1, -w / 2, dp, -w / 2); railSeg(0.1, w / 2, dp, w / 2); railSeg(dp, -w / 2, dp, -0.6); railSeg(dp, 0.6, dp, w / 2);
        // stairs down from the gap
        const gy = T.height(...(at(dp + 1.2, 0) as [number, number])); const nS = Math.max(1, Math.ceil((top - gy) / 0.19));
        for (let s = 0; s < nS; s++) {
          const yTop = top - (s + 1) * ((top - gy) / (nS + 0.3)); [x, z] = at(dp + 0.15 + s * 0.28, 0); const hh = Math.max(0.05, yTop - g0);
          boxAt(1.1, hh, 0.3, x, g0 + hh / 2, z, rot, wood);
          this.colliders.push(phys.world.createCollider(RAPIER.ColliderDesc.cuboid(0.55, hh / 2, 0.15).setTranslation(x, g0 + hh / 2, z).setRotation(quatY(rot)).setCollisionGroups(groups(G_WORLD, 0xffff))));
        }
        // sliding door onto the deck
        [x, z] = at(0.05, 0); boxAt(1.8, 2.1, 0.04, x, floorY + 1.05, z, rot, glass, false); boxAt(1.95, 2.2, 0.03, x - e.nx * 0.01, floorY + 1.1, z - e.nz * 0.01, rot, trim);
      }
    }

    // collision: the house walls
    const pts: number[] = []; for (const p of ring) pts.push(p[0], p[1]);
    phys.addFootprint(pts, g0, eave, this.colliders);

    // ================= front details (home-details.json) =================
    const Fr = -Math.atan2(F.dz, F.dx);
    const fAt = (t: number, k: number) => [F.a[0] + F.dx * t + F.nx * k, F.a[1] + F.dz * t + F.nz * k];
    const solid = (hx: number, hy: number, hz: number, x: number, y: number, z: number, rot: number) =>
      this.colliders.push(phys.world.createCollider(RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z).setRotation(quatY(rot)).setCollisionGroups(groups(G_WORLD, 0xffff))));
    const black = new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.45, metalness: 0.6 });

    // stone veneer panels (flagstone laid in courses)
    if (D.stone?.length) {
      const r = mulberry32(seed + 21);
      const stTex = canvasTex(512, 512, (x) => {
        x.fillStyle = '#6d655a'; x.fillRect(0, 0, 512, 512); let y = 0;
        while (y < 512) { const h = 18 + r() * 34; let xx = -r() * 40; while (xx < 512) { const w = 40 + r() * 110; const v = 0.75 + r() * 0.4, tone = r();
          x.fillStyle = `rgb(${(190 + tone * 30) * v | 0},${(170 + tone * 20) * v | 0},${(135 + tone * 10) * v | 0})`; x.fillRect(xx + 3, y + 3, w - 6, h - 5); xx += w; } y += h; }
      });
      const vm = new THREE.MeshStandardMaterial({ map: stTex, roughness: 0.92, bumpMap: stTex, bumpScale: 1.5 });
      const vb = new Builder();
      for (const [t0, t1, yt] of D.stone) {
        const a = t0 * F.L, b = t1 * F.L, y1 = floorY + yt, o = 0.07;
        const p = (t: number, y: number) => V(F.a[0] + F.dx * t + F.nx * o, y, F.a[1] + F.dz * t + F.nz * o);
        vb.quad(p(a, g0), p(b, g0), p(b, y1), p(a, y1), [[0, g0 / 1.8], [(b - a) / 1.8, g0 / 1.8], [(b - a) / 1.8, y1 / 1.8], [0, y1 / 1.8]]);
        const [cx, cz] = fAt((a + b) / 2, o / 2 + 0.005); boxAt(b - a, 0.06, o + 0.03, cx, y1 + 0.03, cz, Fr, trim, false); // cap
      }
      mesh(vb.geo(), vm);
    }

    // wide picture window: three sashes in one frame
    if (D.bigWindow != null) {
      const t = Math.min(F.L - 2, Math.max(2, D.bigWindow * F.L)); const y = floorY + fh * 0.52;
      const onStone = (D.stone ?? []).some((p) => t > p[0] * F.L - 1.5 && t < p[1] * F.L + 1.5 && y - 0.9 < floorY + p[2]) ? 0.09 : 0;
      windowAt(F, t - 1.05, y, 0.85, 1.55, false, onStone); windowAt(F, t, y, 1.15, 1.55, false, onStone); windowAt(F, t + 1.05, y, 0.85, 1.55, false, onStone);
      if (D.shutters) for (const s of [-1, 1]) { const [x, z] = fAt(t + s * 1.95, 0.08 + onStone); boxAt(0.5, 1.6, 0.04, x, y, z, Fr, shutterM); }
    }

    // covered porch with posts, white railings and a shed roof
    if (D.coveredPorch) {
      const [p0, p1, dp] = D.coveredPorch; const a = p0 * F.L, b = p1 * F.L, w = b - a, ph = Math.min(fh - 0.2, 2.6);
      let [x, z] = fAt((a + b) / 2, dp / 2); boxAt(w, 0.14, dp, x, floorY - 0.07, z, Fr, trim);
      boxAt(w - 0.1, floorY - g0 - 0.14, dp - 0.1, x, (floorY - 0.14 + g0) / 2, z, Fr, stone); solid(w / 2, (floorY - g0) / 2, dp / 2, x, (floorY + g0) / 2, z, Fr);
      const posts = Math.max(2, Math.round(w / 2) + 1);
      for (let c = 0; c < posts; c++) { const t = a + 0.12 + (c * (w - 0.24)) / (posts - 1); [x, z] = fAt(t, dp - 0.12); boxAt(0.16, ph, 0.16, x, floorY + ph / 2, z, Fr, trim); }
      [x, z] = fAt((a + b) / 2, dp - 0.12); boxAt(w, 0.07, 0.09, x, floorY + 0.9, z, Fr, trim); boxAt(w, 0.05, 0.07, x, floorY + 0.12, z, Fr, trim);
      for (let k = 0.15; k < w - 0.1; k += 0.14) { [x, z] = fAt(a + k, dp - 0.12); boxAt(0.045, 0.78, 0.045, x, floorY + 0.51, z, Fr, trim, false); }
      for (const t of [a + 0.06, b - 0.06]) for (let k = 0.15; k < dp - 0.2; k += 0.14) { [x, z] = fAt(t, k); boxAt(0.045, 0.78, 0.045, x, floorY + 0.51, z, Fr, trim, false); }
      [x, z] = fAt((a + b) / 2, dp - 0.12); solid(w / 2, 0.5, 0.06, x, floorY + 0.5, z, Fr);
      const rm = mesh(new THREE.PlaneGeometry(w + 0.35, dp + 0.45), roofM); [x, z] = fAt((a + b) / 2, dp / 2 + 0.05); rm.position.set(x, floorY + ph + 0.32, z); rm.rotation.set(-Math.PI / 2 + 0.26, Fr, 0, 'YXZ');
      [x, z] = fAt((a + b) / 2, dp - 0.1); boxAt(w + 0.2, 0.22, 0.12, x, floorY + ph + 0.05, z, Fr, trim);
    }

    // white railings up the front steps (both sides)
    if (D.stepRails) {
      const e = DE; const r2 = -Math.atan2(e.dz, e.dx); const drop = floorY - T.height(doorX + e.nx * 3.5, doorZ + e.nz * 3.5);
      const dp0 = D.porch === 'stoop' ? 1.1 : 1.6;
      for (const s of [-0.85, 0.85]) {
        const pt = (k: number) => [doorX + e.nx * k + e.dx * s, doorZ + e.nz * k + e.dz * s];
        const L = Math.hypot(drop, Math.max(1, drop / 0.19) * 0.32); const run = Math.max(1, drop / 0.19) * 0.32;
        let [x, z] = pt(dp0 + run / 2 + 0.1); const rail = boxAt(0.07, 0.07, L, x, floorY - drop / 2 + 0.85, z, r2 + Math.PI / 2, trim); rail.rotateX(Math.atan2(drop, run));
        for (let k = 0; k <= 4; k++) { [x, z] = pt(dp0 + 0.1 + (run * k) / 4); const y = floorY - (drop * k) / 4; boxAt(0.1, 0.95, 0.1, x, y + 0.47 - 0.15, z, r2, trim); }
      }
    }

    // two-storey sunporch wing with ribbon windows, flush with the front at one end
    if (D.sunporch) {
      const left = D.sunporch === 'left'; const wW = Math.min(3.4, F.L * 0.35), dpt = 0.45, h = eave - floorY;
      const t = left ? wW / 2 : F.L - wW / 2; let [x, z] = fAt(t, dpt / 2);
      const tex = st.col.clone(); tex.repeat.set(wW * st.repeat[0], h * st.repeat[1]); tex.needsUpdate = true;
      const sm2 = new THREE.MeshStandardMaterial({ color: siding.color, map: tex, roughness: 0.78 }); whenTexture('siding', (tt) => useTexture(sm2, tt, sidRep, true));
      boxAt(wW, h, dpt, x, floorY + h / 2, z, Fr, sm2); solid(wW / 2, h / 2, dpt / 2, x, floorY + h / 2, z, Fr);
      for (let f = 0; f < floors; f++) {
        const y = floorY + fh * f + fh * 0.55; const nW = 3;
        for (let k = 0; k < nW; k++) { const tt = t - wW / 2 + 0.3 + (k + 0.5) * ((wW - 0.6) / nW); [x, z] = fAt(tt, dpt + 0.02); boxAt((wW - 0.6) / nW - 0.14, 1.25, 0.04, x, y, z, Fr, glass, false); [x, z] = fAt(tt, dpt + 0.05); boxAt(0.04, 1.25, 0.05, x, y, z, Fr, trim, false); boxAt((wW - 0.6) / nW - 0.1, 0.04, 0.05, x, y + 0.2, z, Fr, trim, false); }
        [x, z] = fAt(t, dpt + 0.05); boxAt(wW - 0.4, 0.1, 0.1, x, y + 0.68, z, Fr, trim); boxAt(wW - 0.4, 0.08, 0.14, x, y - 0.68, z, Fr, trim);
      }
      [x, z] = fAt(t, dpt / 2); boxAt(wW + 0.1, 0.24, dpt + 0.12, x, eave - 0.12, z, Fr, trim);
    }

    // gabled dormer on the front slope of the main roof
    if (D.dormer && b.roof) {
      const dw = 2.4, dh = 1.9, dd = 2.2; const t = F.L / 2; let [x, z] = fAt(t, -dd / 2 - 0.9); const y0 = eave + 0.15;
      const tex = st.col.clone(); tex.repeat.set(dw * st.repeat[0], dh * st.repeat[1]); tex.needsUpdate = true;
      const dm = new THREE.MeshStandardMaterial({ color: siding.color, map: tex, roughness: 0.78 }); whenTexture('siding', (tt) => useTexture(dm, tt, sidRep, true));
      boxAt(dw, dh, dd, x, y0 + dh / 2, z, Fr, dm);
      const shp = new THREE.Shape([new THREE.Vector2(-dw / 2 - 0.2, 0), new THREE.Vector2(dw / 2 + 0.2, 0), new THREE.Vector2(0, 1.0)]);
      const dg = new THREE.ExtrudeGeometry(shp, { depth: dd + 0.3, bevelEnabled: false }); dg.translate(0, 0, -(dd + 0.3) / 2);
      const dr = mesh(dg, roofM); [x, z] = fAt(t, -dd / 2 - 0.75); dr.position.set(x, y0 + dh, z); dr.rotation.y = Fr;
      const dt = mesh(new THREE.ExtrudeGeometry(new THREE.Shape([new THREE.Vector2(-dw / 2, 0), new THREE.Vector2(dw / 2, 0), new THREE.Vector2(0, 0.9)]), { depth: 0.05, bevelEnabled: false }), dm);
      [x, z] = fAt(t, -0.82); dt.position.set(x, y0 + dh, z); dt.rotation.y = Fr;
      // the window in the dormer, with shutters
      const DF = { ...F, a: [F.a[0] - F.nx * 0.92, F.a[1] - F.nz * 0.92] as number[] };
      windowAt(DF as any, t, y0 + dh * 0.5, 0.85, 1.25, true);
    }

    // black lamp post beside the walk, near the street
    if (D.lampPost) {
      const [wx, wz] = walkEnd; const px = wx + DE.dx * 1.0, pz = wz + DE.dz * 1.0; const y = T.height(px, pz);
      const post = mesh(new THREE.CylinderGeometry(0.045, 0.06, 2.1, 10), black); post.position.set(px, y + 1.05, pz);
      const base = mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.25, 10), black); base.position.set(px, y + 0.12, pz);
      const head = mesh(new THREE.CylinderGeometry(0.17, 0.1, 0.42, 6), this.lantern!, false); head.position.set(px, y + 2.33, pz);
      const cap = mesh(new THREE.ConeGeometry(0.22, 0.2, 6), black); cap.position.set(px, y + 2.64, pz);
      solid(0.08, 1.2, 0.08, px, y + 1.2, pz, 0);
      const pl = new THREE.PointLight(0xffc27a, 0, 12, 2); pl.position.set(px, y + 2.3, pz); virtualLight(pl, G); this.lights.push(pl);
    }

    // black iron railings where the walk starts at the street
    if (D.ironRails) {
      const [wx, wz] = walkEnd; const e = DE; const r2 = -Math.atan2(e.dz, e.dx);
      for (const s of [-0.75, 0.75]) {
        const pt = (k: number) => [wx + e.nx * k + e.dx * s, wz + e.nz * k + e.dz * s];
        for (let k = 0; k <= 4; k++) { const [x, z] = pt(-k * 0.5); const y = T.height(x, z); boxAt(0.035, 0.9, 0.035, x, y + 0.45, z, r2, black, false); }
        const [x0, z0] = pt(0), [x1, z1] = pt(-2); const y0 = T.height(x0, z0) + 0.9, y1 = T.height(x1, z1) + 0.9;
        const rl = boxAt(0.05, 0.05, Math.hypot(2, y1 - y0), (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, r2 + Math.PI / 2, black); rl.rotateX(Math.atan2(y1 - y0, 2) * -1);
        const sc = mesh(new THREE.TorusGeometry(0.1, 0.02, 6, 12, Math.PI * 1.5), black); sc.position.set(x0, y0 - 0.08, z0); sc.rotation.y = r2 + Math.PI / 2;
      }
    }

    // white picket fence along the front of the lot, with gaps for the walk and the driveway
    if (D.picketFence) {
      const fk = Math.hypot(walkEnd[0] - F.a[0], walkEnd[1] - F.a[1]) > 0 ? ((walkEnd[0] - F.a[0]) * F.nx + (walkEnd[1] - F.a[1]) * F.nz) + 0.6 : 12;
      const walkT = (walkEnd[0] - F.a[0]) * F.dx + (walkEnd[1] - F.a[1]) * F.dz;
      const gaps: number[][] = [[walkT - 0.9, walkT + 0.9]]; if (gi === fi) gaps.push([gt0 - 0.6, gt1 + 0.6]);
      const pick = new THREE.BoxGeometry(0.075, 1.0, 0.025); const pickTop = new THREE.ConeGeometry(0.055, 0.09, 4).rotateY(Math.PI / 4);
      const t0 = -5, t1 = F.L + 5; const list: number[][] = [];
      for (let t = t0; t < t1; t += 0.15) if (!gaps.some((g) => t > g[0] && t < g[1])) list.push(fAt(t, fk).concat(t));
      const im = new THREE.InstancedMesh(pick, trim, list.length), it = new THREE.InstancedMesh(pickTop, trim, list.length); const m4 = new THREE.Matrix4(), q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Fr);
      list.forEach(([x, z], i) => { const y = T.height(x, z); m4.compose(V(x, y + 0.5, z), q, V(1, 1, 1)); im.setMatrixAt(i, m4); m4.compose(V(x, y + 1.04, z), q, V(1, 1, 1)); it.setMatrixAt(i, m4); });
      im.castShadow = true; im.receiveShadow = true; G.add(im, it);
      // rails and a collider per run between gaps
      const runs: number[][] = []; let rs = t0; for (const g of [...gaps].sort((p, q2) => p[0] - q2[0])) { if (g[0] > rs) runs.push([rs, g[0]]); rs = Math.max(rs, g[1]); } runs.push([rs, t1]);
      for (const [a, c] of runs) { const L = c - a; if (L < 0.3) continue; const [x, z] = fAt((a + c) / 2, fk + 0.03); const y = T.height(x, z);
        for (const ry of [0.28, 0.78]) boxAt(L, 0.07, 0.035, x, y + ry, z, Fr, trim, false); solid(L / 2, 0.55, 0.05, x, y + 0.55, z, Fr); }
    }

    // long driveway down one side of the house to a shed in the back yard
    if (D.shed) {
      const right = D.shed === 'right'; const SE = edges[right ? (fi + 1) % n : (fi + n - 1) % n];
      const startT = right ? F.L + 1.9 : -1.9; const asph = new THREE.MeshStandardMaterial({ color: 0x2e2f31, roughness: 0.86 });
      const fk = (walkEnd[0] - F.a[0]) * F.nx + (walkEnd[1] - F.a[1]) * F.nz;
      const depthBack = SE.L + 6;
      for (let k = fk; k > -depthBack; k -= 1) { const [x, z] = fAt(startT, k); const y = T.height(x, z); const s2 = boxAt(2.8, 0.08, 1.04, x, y + 0.02, z, Fr, asph, false); s2.receiveShadow = true; }
      const [sx, sz] = fAt(startT, -depthBack - 1.6); const sy = T.height(sx, sz);
      const shedM = new THREE.MeshStandardMaterial({ color: 0xb58653, roughness: 0.8, map: canvasTex(128, 128, (x) => { x.fillStyle = '#fff'; x.fillRect(0, 0, 128, 128); for (let i = 0; i < 8; i++) { x.fillStyle = 'rgba(0,0,0,.18)'; x.fillRect(i * 16, 0, 2, 128); } }) });
      whenTexture('wood', (tt) => useTexture(shedM, tt, [0.5, 0.5]));
      boxAt(2.6, 2.1, 3.0, sx, sy + 1.05, sz, Fr, shedM); solid(1.3, 1.05, 1.5, sx, sy + 1.05, sz, Fr);
      const sr = new THREE.ExtrudeGeometry(new THREE.Shape([new THREE.Vector2(-1.5, 0), new THREE.Vector2(1.5, 0), new THREE.Vector2(0, 0.9)]), { depth: 3.3, bevelEnabled: false }); sr.translate(0, 0, -1.65);
      const srm = mesh(sr, new THREE.MeshStandardMaterial({ color: 0x5a3f2a, roughness: 0.9 })); srm.position.set(sx, sy + 2.1, sz); srm.rotation.y = Fr + Math.PI / 2;
      const [dx2, dz2] = fAt(startT, -depthBack - 0.08); boxAt(1.6, 1.8, 0.05, dx2, sy + 0.95, dz2, Fr, trim);
    }

    // white vertical entry bay with stacked windows
    if (D.entryBay) {
      const a = D.entryBay[0] * F.L, b = D.entryBay[1] * F.L, o = 0.1; const bm = new THREE.MeshStandardMaterial({ color: D.trim ?? '#f3f1ea', roughness: 0.6 }); // smooth panels
      let [x, z] = fAt((a + b) / 2, o / 2); boxAt(b - a, eave - g0, o, x, (eave + g0) / 2, z, Fr, bm);
      for (const t of [a + 0.04, b - 0.04]) { [x, z] = fAt(t, o + 0.03); boxAt(0.14, eave - g0, 0.06, x, (eave + g0) / 2, z, Fr, trim); }
      for (let f = 0; f < floors; f++) { [x, z] = fAt((a + b) / 2, o + 0.03); boxAt(b - a, 0.12, 0.06, x, floorY + fh * f + 0.05, z, Fr, trim); }
      const ww = Math.min(1.2, (b - a) - 0.5);
      for (let f = 0; f < floors; f++) windowAt(F, (a + b) / 2, floorY + fh * f + fh * 0.55, ww, f === floors - 1 ? 1.25 : 1.4, false, o);
      [x, z] = fAt((a + b) / 2, o / 2); solid((b - a) / 2, (eave - g0) / 2, o / 2, x, (eave + g0) / 2, z, Fr);
    }

    // big old oak in front of the house
    if (D.bigTree) {
      const [tt, out] = D.bigTree; const [x, z] = fAt(tt * F.L, out); const y = T.height(x, z);
      const r = mulberry32(seed + 77);
      const bark = new THREE.MeshStandardMaterial({ color: 0x4f4840, roughness: 0.95, map: canvasTex(128, 256, (c) => { c.fillStyle = '#8a8178'; c.fillRect(0, 0, 128, 256); for (let i = 0; i < 70; i++) { c.fillStyle = `rgba(0,0,0,${0.15 + r() * 0.3})`; const px = r() * 128; c.fillRect(px, 0, 2 + r() * 4, 256); } for (let i = 0; i < 120; i++) { c.fillStyle = `rgba(255,255,255,${r() * 0.12})`; c.fillRect(r() * 128, r() * 256, 6 + r() * 10, 3); } }) });
      bark.map!.repeat.set(2, 3);
      const trunk = mesh(new THREE.CylinderGeometry(0.42, 0.62, 6.5, 14, 4), bark); trunk.position.set(x, y + 3.2, z); trunk.rotation.z = 0.04;
      const flare = mesh(new THREE.CylinderGeometry(0.62, 0.95, 0.6, 14), bark); flare.position.set(x, y + 0.3, z);
      for (let i = 0; i < 5; i++) { const a = i * 1.26 + r(); const l = 3.5 + r() * 2.5; const limb = mesh(new THREE.CylinderGeometry(0.12, 0.3, l, 8), bark); limb.position.set(x + Math.cos(a) * l * 0.32, y + 6 + l * 0.35, z + Math.sin(a) * l * 0.32); limb.rotation.set(Math.sin(a) * 0.75, 0, -Math.cos(a) * 0.75); }
      const cm = foliageMaterial({ map: leafTexture() });
      for (let i = 0; i < 4; i++) { const a = i * 1.57 + r(); const c = mesh(leafCards(seed + 90 + i, 4.2 + r() * 1.2, 0, 230, 0x355a26, 0.7, 1.15), cm); c.position.set(x + Math.cos(a) * 2.6, y + 9.6 + r() * 1.5, z + Math.sin(a) * 2.6); }
      const top = mesh(leafCards(seed + 99, 4.6, 0, 240, 0x3b6229, 0.75, 1.15), cm); top.position.set(x, y + 11.8, z);
      solid(0.55, 3.5, 0.55, x, y + 3.5, z, 0);
    }

    mergeStatic(G);
    return this;
  }

  update(night: number) {
    if (this.lantern) this.lantern.emissiveIntensity = night * 4;
    for (const l of this.lights) l.intensity = night * 8;
  }
  dispose(phys: Physics) { phys.remove(this.colliders); this.group.traverse((o) => (o as THREE.Mesh).geometry?.dispose()); }
}
const G_WORLD = G.WORLD;
