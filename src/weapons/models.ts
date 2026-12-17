// Detailed weapon models, built from real proportions (metres). Every gun is modelled side-on with
// the barrel along +z, the grip under the origin (the hand), y up. weaponModel() turns it to sit in
// the hand. Profiles are extruded with bevels, so the silhouettes read like the real thing.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

// ---------------------------------------------------------------- materials
function grainTexture(base: string, dark: string, stripes = 70) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 64; const x = c.getContext('2d')!;
  x.fillStyle = base; x.fillRect(0, 0, 512, 64);
  for (let i = 0; i < stripes; i++) {
    x.strokeStyle = dark; x.globalAlpha = 0.12 + Math.random() * 0.25; x.lineWidth = 0.6 + Math.random() * 1.8;
    const y = Math.random() * 64; x.beginPath(); x.moveTo(0, y);
    for (let k = 0; k <= 512; k += 32) x.lineTo(k, y + Math.sin(k * 0.02 + i) * 3 + (Math.random() - 0.5) * 2);
    x.stroke();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; return t;
}
function stippleTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d')!;
  x.fillStyle = '#808080'; x.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 2600; i++) { x.fillStyle = Math.random() < 0.5 ? '#5a5a5a' : '#a8a8a8'; x.fillRect(Math.random() * 128, Math.random() * 128, 1.5, 1.5); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(6, 6); return t;
}
let MAT: ReturnType<typeof makeMats> | null = null;
function makeMats() {
  const S = (color: number, metalness: number, roughness: number, extra: Partial<THREE.MeshPhysicalMaterialParameters> = {}) =>
    new THREE.MeshPhysicalMaterial({ color, metalness, roughness, ...extra });
  const stip = stippleTexture();
  return {
    steel: S(0x2a2c30, 0.95, 0.32, { clearcoat: 0.3, clearcoatRoughness: 0.4 }),
    blued: S(0x1a1d24, 0.9, 0.22, { clearcoat: 0.6, clearcoatRoughness: 0.25 }),
    bright: S(0xb9bcc2, 1, 0.18),
    alu: S(0x2b2d31, 0.75, 0.45),
    polymer: S(0x18191b, 0.05, 0.62, { bumpMap: stip, bumpScale: 0.6 }),
    grip: S(0x141516, 0.0, 0.85, { bumpMap: stip, bumpScale: 1.4 }),
    tan: S(0x9d8b66, 0.05, 0.7, { bumpMap: stip, bumpScale: 0.4 }),
    olive: S(0x4d5538, 0.15, 0.6),
    walnut: S(0xffffff, 0.0, 0.45, { map: grainTexture('#6a3d1f', '#2a1408'), clearcoat: 0.8, clearcoatRoughness: 0.3 }),
    ash: S(0xffffff, 0.0, 0.5, { map: grainTexture('#c79a62', '#7a5530', 50), clearcoat: 0.5, clearcoatRoughness: 0.35 }),
    rubber: S(0x101010, 0, 0.95),
    brass: S(0xc9a24a, 1, 0.25),
    glass: S(0x203040, 0.1, 0.05, { transmission: 0, clearcoat: 1, clearcoatRoughness: 0.02, reflectivity: 1, emissive: 0x081420, emissiveIntensity: 0.4 }),
    red: S(0xff2020, 0, 0.3, { emissive: 0xff1010, emissiveIntensity: 2 }),
    warhead: S(0x5b6248, 0.3, 0.45),
    tape: S(0x2c2a25, 0, 0.9),
    orange: S(0xd5621c, 0.1, 0.5),
  };
}
const mats = () => (MAT ??= makeMats());
type MatKey = keyof ReturnType<typeof makeMats>;

// ---------------------------------------------------------------- shape helpers
class Builder {
  g = new THREE.Group();
  put(geo: THREE.BufferGeometry, m: MatKey, x = 0, y = 0, z = 0) {
    const o = new THREE.Mesh(geo, mats()[m]); o.position.set(x, y, z); o.castShadow = true; o.receiveShadow = true; this.g.add(o); return o;
  }
  /** rounded box: width (x), height (y), length (z) */
  box(w: number, h: number, l: number, m: MatKey, x = 0, y = 0, z = 0, r = 0.003) {
    return this.put(new RoundedBoxGeometry(w, h, l, 2, Math.min(r, w / 2.01, h / 2.01, l / 2.01)), m, x, y, z);
  }
  /** cylinder along z */
  cyl(r: number, l: number, m: MatKey, x = 0, y = 0, z = 0, seg = 24, r2 = r) {
    return this.put(new THREE.CylinderGeometry(r2, r, l, seg).rotateX(Math.PI / 2), m, x, y, z);
  }
  /** lathe along z from (radius, z) pairs */
  lathe(pts: [number, number][], m: MatKey, x = 0, y = 0, z = 0, seg = 28) {
    return this.put(new THREE.LatheGeometry(pts.map(([r, zz]) => new THREE.Vector2(r, zz)), seg).rotateX(Math.PI / 2), m, x, y, z);
  }
  /** side profile in (z, y), extruded across x by width w, centred at x */
  prof(pts: [number, number][], w: number, m: MatKey, x = 0, bevel = 0.002, holes: [number, number][][] = []) {
    const s = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y)));
    for (const h of holes) s.holes.push(new THREE.Path(h.map(([z, y]) => new THREE.Vector2(z, y))));
    const geo = new THREE.ExtrudeGeometry(s, { depth: Math.max(0.001, w - bevel * 2), bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 10 });
    geo.translate(0, 0, -(w - bevel * 2) / 2); geo.rotateY(-Math.PI / 2);
    return this.put(geo, m, x);
  }
  /** torus segment in the y-z plane (trigger guards) */
  arc(R: number, r: number, from: number, to: number, m: MatKey, y: number, z: number) {
    const geo = new THREE.TorusGeometry(R, r, 8, 20, to - from).rotateZ(from).rotateY(Math.PI / 2);
    return this.put(geo, m, 0, y, z);
  }
  /** picatinny rail on top: length l from z0, at height y */
  rail(z0: number, l: number, y: number, w = 0.021, m: MatKey = 'alu') {
    this.box(w, 0.006, l, m, 0, y + 0.003, z0 + l / 2, 0.001);
    for (let z = z0 + 0.004; z < z0 + l - 0.003; z += 0.01) this.box(w + 0.001, 0.004, 0.005, m, 0, y + 0.008, z, 0.0008);
  }
  trigger(y: number, z: number) {
    this.prof([[0, 0], [0.004, -0.004], [0.006, -0.012], [0.004, -0.02], [0.0, -0.024], [-0.002, -0.018], [0.001, -0.008], [-0.002, 0]], 0.006, 'steel', 0, 0.0008).position.set(0, y, z);
  }
  done(scale = 1) { this.g.scale.setScalar(scale); return this.g; }
}

// ---------------------------------------------------------------- the guns
function pistol() {
  const b = new Builder();
  // slide with front and rear serrations, ejection port and sights
  b.prof([[-0.035, 0.012], [0.152, 0.012], [0.158, 0.018], [0.158, 0.038], [0.150, 0.044], [-0.03, 0.044], [-0.038, 0.036]], 0.026, 'blued', 0, 0.0025);
  for (let i = 0; i < 9; i++) b.box(0.0275, 0.022, 0.0018, 'steel', 0, 0.031, -0.028 + i * 0.0042, 0.0004);
  for (let i = 0; i < 5; i++) b.box(0.0275, 0.018, 0.0018, 'steel', 0, 0.031, 0.118 + i * 0.0042, 0.0004);
  b.box(0.012, 0.004, 0.034, 'polymer', 0.008, 0.044, 0.06, 0.001); // ejection port
  b.box(0.004, 0.007, 0.006, 'steel', 0, 0.048, 0.146, 0.001); b.box(0.002, 0.002, 0.002, 'red', 0, 0.051, 0.145, 0.0004);
  b.box(0.016, 0.007, 0.007, 'steel', 0, 0.048, -0.024, 0.001);
  b.cyl(0.0065, 0.006, 'bright', 0, 0.026, 0.157, 20); b.cyl(0.0045, 0.008, 'rubber', 0, 0.026, 0.159, 16);
  // frame with accessory rail, trigger guard and an angled stippled grip
  b.prof([[-0.03, 0.012], [0.15, 0.012], [0.15, -0.004], [0.06, -0.006], [0.045, -0.004], [-0.004, -0.004], [-0.012, -0.012], [-0.03, -0.004]], 0.024, 'polymer', 0, 0.002);
  for (let i = 0; i < 3; i++) b.box(0.024, 0.003, 0.006, 'polymer', 0, -0.007, 0.095 + i * 0.016, 0.001);
  b.prof([[-0.006, -0.004], [0.026, -0.004], [0.02, -0.06], [0.012, -0.112], [-0.02, -0.114], [-0.034, -0.11], [-0.03, -0.06], [-0.034, -0.012], [-0.04, 0.0]], 0.029, 'grip', 0, 0.004);
  b.box(0.031, 0.008, 0.032, 'polymer', 0, -0.116, -0.008, 0.002); // magazine base plate
  b.arc(0.019, 0.0028, -Math.PI, 0, 'polymer', -0.004, 0.04);
  b.trigger(-0.002, 0.036);
  b.box(0.004, 0.006, 0.012, 'steel', 0.0135, 0.007, 0.02, 0.001); // slide stop
  return b.done();
}

function revolver() {
  const b = new Builder();
  // barrel with full-length underlug and vent rib
  b.cyl(0.0105, 0.165, 'bright', 0, 0.03, 0.105, 28);
  b.box(0.019, 0.016, 0.16, 'bright', 0, 0.018, 0.105, 0.004);
  b.box(0.008, 0.006, 0.16, 'bright', 0, 0.043, 0.105, 0.002);
  for (let i = 0; i < 8; i++) b.box(0.009, 0.004, 0.006, 'steel', 0, 0.044, 0.035 + i * 0.019, 0.001);
  b.box(0.005, 0.011, 0.012, 'steel', 0, 0.05, 0.178, 0.0015); b.box(0.003, 0.003, 0.003, 'orange', 0, 0.054, 0.176, 0.0005);
  b.cyl(0.0045, 0.004, 'rubber', 0, 0.03, 0.188, 16);
  // fluted cylinder with chambers
  b.cyl(0.021, 0.042, 'bright', 0, 0.018, 0.004, 36);
  for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2 + Math.PI / 6; b.cyl(0.0045, 0.036, 'steel', Math.cos(a) * 0.021, 0.018 + Math.sin(a) * 0.021, 0.004, 10); }
  for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; b.cyl(0.0042, 0.0015, 'brass', Math.cos(a) * 0.013, 0.018 + Math.sin(a) * 0.013, -0.0175, 14); }
  // frame, top strap, hammer and rear sight
  b.prof([[-0.03, -0.006], [0.03, -0.006], [0.03, 0.044], [-0.026, 0.044], [-0.042, 0.03], [-0.046, 0.004]], 0.024, 'bright', 0, 0.003, [[[-0.022, -0.002], [0.026, -0.002], [0.026, 0.04], [-0.022, 0.04]]]);
  b.prof([[-0.04, 0.03], [-0.05, 0.048], [-0.062, 0.058], [-0.064, 0.052], [-0.05, 0.036], [-0.044, 0.024]], 0.008, 'steel', 0, 0.001);
  b.box(0.012, 0.006, 0.01, 'steel', 0, 0.048, -0.02, 0.001);
  // walnut grip with medallion
  b.prof([[-0.044, 0.004], [-0.01, -0.006], [-0.016, -0.06], [-0.024, -0.108], [-0.058, -0.11], [-0.066, -0.06], [-0.06, -0.01]], 0.032, 'walnut', 0, 0.006);
  b.cyl(0.006, 0.034, 'brass', 0, -0.05, -0.04, 18).rotation.set(0, Math.PI / 2, 0);
  b.arc(0.017, 0.0028, -Math.PI, 0, 'bright', -0.008, 0.012);
  b.trigger(-0.004, 0.008);
  return b.done();
}

function smg() {
  const b = new Builder();
  // round receiver tube with cocking tube above
  b.cyl(0.021, 0.27, 'blued', 0, 0.024, 0.05, 28);
  b.cyl(0.009, 0.25, 'blued', 0, 0.051, 0.07, 16);
  b.box(0.007, 0.018, 0.012, 'steel', -0.015, 0.05, 0.17, 0.002); // cocking handle
  // front sight hood ring and diopter drum
  b.lathe([[0, 0], [0.015, 0], [0.015, 0.02], [0.012, 0.02], [0.012, 0.002], [0, 0.002]], 'steel', 0, 0.06, 0.17, 24);
  b.cyl(0.012, 0.018, 'steel', 0, 0.066, -0.055, 18).rotation.set(0, Math.PI / 2, 0);
  // barrel, three-lug muzzle
  b.cyl(0.0085, 0.07, 'steel', 0, 0.024, 0.215, 20);
  for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2; b.box(0.004, 0.004, 0.012, 'steel', Math.cos(a) * 0.01, 0.024 + Math.sin(a) * 0.01, 0.24, 0.001); }
  // ribbed polymer handguard
  b.prof([[0.08, -0.004], [0.2, -0.004], [0.2, 0.034], [0.08, 0.034]], 0.05, 'polymer', 0, 0.008);
  for (let i = 0; i < 9; i++) b.box(0.052, 0.004, 0.004, 'polymer', 0, -0.006, 0.09 + i * 0.012, 0.001);
  // trigger group, grip and curved magazine
  b.prof([[-0.06, 0.004], [0.06, 0.004], [0.06, -0.012], [-0.06, -0.012]], 0.032, 'polymer', 0, 0.003);
  b.prof([[-0.006, -0.012], [0.022, -0.012], [0.016, -0.06], [0.01, -0.105], [-0.022, -0.107], [-0.03, -0.06], [-0.028, -0.014]], 0.03, 'grip', 0, 0.004);
  b.arc(0.016, 0.0028, -Math.PI, 0, 'polymer', -0.014, 0.04); b.trigger(-0.012, 0.038);
  const mag: [number, number][] = []; for (let i = 0; i <= 10; i++) { const t = i / 10; mag.push([0.07 + t * 0.045, -0.012 - t * 0.19 + t * t * 0.0]); }
  b.prof([[0.058, -0.005], [0.09, -0.005], ...mag.map(([z, y]) => [z + 0.03, y] as [number, number]).slice(1), [0.08, -0.2], [0.07, -0.19], [0.055, -0.1]], 0.022, 'blued', 0, 0.002);
  // collapsing stock: two rods and butt plate
  for (const x of [-0.016, 0.016]) b.cyl(0.004, 0.17, 'steel', x, 0.03, -0.16, 12);
  b.prof([[-0.25, -0.04], [-0.235, -0.04], [-0.235, 0.06], [-0.25, 0.06]], 0.045, 'rubber', 0, 0.005);
  return b.done();
}

function pumpShotgun() {
  const b = new Builder();
  b.prof([[-0.05, -0.006], [0.12, -0.006], [0.12, 0.05], [-0.04, 0.05], [-0.06, 0.03]], 0.03, 'blued', 0, 0.003); // receiver
  b.box(0.031, 0.002, 0.07, 'steel', 0, 0.034, 0.05, 0.0005); // ejection port edge
  b.cyl(0.011, 0.5, 'blued', 0, 0.035, 0.37, 26); // barrel
  b.cyl(0.0122, 0.02, 'steel', 0, 0.035, 0.61, 26); b.cyl(0.0095, 0.022, 'rubber', 0, 0.035, 0.613, 20);
  b.box(0.003, 0.003, 0.003, 'brass', 0, 0.048, 0.6, 0.001); // bead
  for (let i = 0; i < 18; i++) b.box(0.006, 0.003, 0.016, 'steel', 0, 0.048, 0.14 + i * 0.026, 0.001); // vent rib
  b.cyl(0.011, 0.42, 'steel', 0, 0.007, 0.33, 22); // magazine tube
  b.cyl(0.012, 0.02, 'steel', 0, 0.007, 0.55, 22);
  b.box(0.02, 0.03, 0.012, 'steel', 0, 0.02, 0.535, 0.002); // barrel clamp
  // walnut pump with grooves
  b.cyl(0.02, 0.19, 'walnut', 0, 0.012, 0.25, 26, 0.019);
  for (let i = 0; i < 9; i++) b.cyl(0.0205, 0.004, 'polymer', 0, 0.012, 0.18 + i * 0.016, 26);
  // trigger guard and stock with pistol-grip wrist and recoil pad
  b.prof([[-0.04, -0.006], [0.07, -0.006], [0.07, -0.02], [-0.04, -0.02]], 0.022, 'alu', 0, 0.002);
  b.arc(0.018, 0.003, -Math.PI, 0, 'alu', -0.02, 0.025); b.trigger(-0.02, 0.022);
  b.prof([[-0.05, 0.044], [-0.05, -0.02], [-0.07, -0.06], [-0.11, -0.065], [-0.38, -0.12], [-0.4, -0.12], [-0.4, 0.04], [-0.24, 0.035], [-0.11, 0.036]], 0.038, 'walnut', 0, 0.008);
  b.prof([[-0.4, -0.122], [-0.42, -0.122], [-0.42, 0.042], [-0.4, 0.042]], 0.04, 'rubber', 0, 0.004);
  b.cyl(0.004, 0.002, 'steel', 0.019, -0.04, -0.3, 10).rotation.set(0, Math.PI / 2, 0); // sling swivel
  return b.done();
}

function autoShotgun() {
  const b = new Builder();
  b.prof([[-0.07, -0.01], [0.17, -0.01], [0.17, 0.06], [-0.07, 0.06]], 0.045, 'polymer', 0, 0.006);
  b.rail(-0.06, 0.24, 0.06, 0.022);
  b.prof([[0.17, 0.004], [0.36, 0.004], [0.36, 0.055], [0.17, 0.055]], 0.05, 'olive', 0, 0.008); // shrouded handguard
  for (let i = 0; i < 6; i++) b.box(0.052, 0.012, 0.02, 'polymer', 0, 0.03, 0.19 + i * 0.03, 0.003);
  b.cyl(0.013, 0.12, 'blued', 0, 0.03, 0.42, 26);
  b.lathe([[0.016, 0], [0.019, 0.01], [0.019, 0.05], [0.013, 0.055], [0.0, 0.055]], 'steel', 0, 0.03, 0.45, 26); // muzzle brake
  for (let i = 0; i < 3; i++) b.box(0.04, 0.006, 0.006, 'polymer', 0, 0.03, 0.465 + i * 0.012, 0.001);
  // 20-round drum
  b.cyl(0.075, 0.07, 'polymer', 0, -0.09, 0.08, 40).rotation.set(0, Math.PI / 2, 0);
  b.cyl(0.05, 0.074, 'olive', 0, -0.09, 0.08, 32).rotation.set(0, Math.PI / 2, 0);
  for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; b.box(0.072, 0.006, 0.006, 'polymer', 0, -0.09 + Math.sin(a) * 0.074, 0.08 + Math.cos(a) * 0.074, 0.001); }
  b.box(0.03, 0.03, 0.05, 'polymer', 0, -0.02, 0.08, 0.004);
  b.prof([[-0.006, -0.01], [0.024, -0.01], [0.018, -0.06], [0.012, -0.11], [-0.022, -0.112], [-0.03, -0.06], [-0.028, -0.012]], 0.032, 'grip', 0, 0.005);
  b.arc(0.017, 0.003, -Math.PI, 0, 'polymer', -0.012, 0.04); b.trigger(-0.012, 0.037);
  b.prof([[-0.07, 0.055], [-0.07, -0.005], [-0.32, -0.08], [-0.34, -0.08], [-0.34, 0.06], [-0.2, 0.06]], 0.04, 'polymer', 0, 0.006, [[[-0.12, 0.035], [-0.26, 0.035], [-0.26, -0.02], [-0.12, 0.01]]]);
  b.prof([[-0.34, -0.082], [-0.36, -0.082], [-0.36, 0.062], [-0.34, 0.062]], 0.042, 'rubber', 0, 0.004);
  // red dot
  b.box(0.03, 0.03, 0.05, 'alu', 0, 0.085, 0.04, 0.006); b.cyl(0.012, 0.004, 'glass', 0, 0.09, 0.066, 20); b.box(0.001, 0.001, 0.001, 'red', 0, 0.09, 0.04, 0.0004);
  return b.done();
}

function assaultRifle() {
  const b = new Builder();
  // upper receiver, rail, charging handle, forward assist, dust cover
  b.prof([[-0.09, 0.012], [0.11, 0.012], [0.11, 0.05], [-0.09, 0.05]], 0.028, 'alu', 0, 0.003);
  b.rail(-0.085, 0.19, 0.05);
  b.box(0.022, 0.008, 0.03, 'alu', 0, 0.044, -0.105, 0.002);
  b.cyl(0.006, 0.02, 'alu', 0.017, 0.038, -0.03, 14);
  b.box(0.003, 0.016, 0.05, 'steel', 0.0145, 0.028, 0.03, 0.001);
  b.cyl(0.003, 0.004, 'brass', 0.017, 0.03, 0.02, 12).rotation.set(0, Math.PI / 2, 0);
  // free-float handguard with M-LOK slots and full rail
  b.prof([[0.11, 0.004], [0.4, 0.004], [0.4, 0.05], [0.11, 0.05]], 0.042, 'alu', 0, 0.006);
  for (let i = 0; i < 7; i++) for (const y of [0.016, 0.036]) for (const x of [-0.0215, 0.0215]) b.box(0.002, 0.007, 0.025, 'polymer', x, y, 0.13 + i * 0.038, 0.001);
  b.rail(0.11, 0.29, 0.05);
  // barrel, gas block, A2 flash hider
  b.cyl(0.0085, 0.2, 'blued', 0, 0.03, 0.5, 22);
  b.lathe([[0.011, 0], [0.011, 0.05], [0.0095, 0.055], [0.0, 0.055]], 'steel', 0, 0.03, 0.6, 22);
  for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2 + 0.6; b.box(0.003, 0.003, 0.03, 'polymer', Math.cos(a) * 0.0105, 0.03 + Math.sin(a) * 0.0105, 0.63, 0.0005); }
  // lower receiver, magwell, STANAG magazine, grip, trigger
  b.prof([[-0.1, 0.012], [0.06, 0.012], [0.07, -0.004], [0.06, -0.06], [0.01, -0.06], [0.0, -0.01], [-0.06, -0.01], [-0.1, 0.0]], 0.026, 'alu', 0, 0.002);
  const mag: [number, number][] = [[0.012, -0.05], [0.06, -0.05]]; for (let i = 1; i <= 8; i++) { const t = i / 8; mag.push([0.06 + t * 0.05, -0.05 - t * 0.17]); }
  b.prof([...mag, [0.072, -0.228], [0.026, -0.208], [0.016, -0.13]], 0.023, 'polymer', 0, 0.0025);
  b.box(0.026, 0.012, 0.05, 'polymer', 0, -0.224, 0.094, 0.003);
  b.prof([[-0.04, -0.01], [-0.012, -0.01], [-0.02, -0.06], [-0.03, -0.112], [-0.062, -0.112], [-0.058, -0.06], [-0.058, -0.012]], 0.03, 'grip', 0, 0.005);
  b.arc(0.017, 0.003, -Math.PI, 0, 'alu', -0.012, 0.012); b.trigger(-0.01, 0.01);
  b.box(0.004, 0.006, 0.014, 'steel', 0.0145, 0.0, -0.04, 0.001); // selector
  // buffer tube and collapsible stock
  b.cyl(0.014, 0.18, 'alu', 0, 0.034, -0.19, 22);
  b.prof([[-0.18, 0.055], [-0.32, 0.05], [-0.33, 0.045], [-0.33, -0.065], [-0.31, -0.065], [-0.22, 0.0], [-0.18, 0.015]], 0.04, 'polymer', 0, 0.006);
  b.prof([[-0.33, -0.067], [-0.345, -0.067], [-0.345, 0.052], [-0.33, 0.052]], 0.042, 'rubber', 0, 0.004);
  // holographic sight and folding front sight
  b.box(0.034, 0.042, 0.08, 'alu', 0, 0.08, 0.03, 0.006);
  b.box(0.026, 0.026, 0.002, 'glass', 0, 0.09, 0.07, 0.0005); b.box(0.026, 0.026, 0.002, 'glass', 0, 0.09, -0.008, 0.0005);
  b.box(0.0015, 0.0015, 0.001, 'red', 0, 0.09, 0.03, 0.0005);
  b.box(0.012, 0.03, 0.02, 'alu', 0, 0.07, 0.37, 0.002);
  return b.done();
}

function sniperRifle() {
  const b = new Builder();
  // fluted heavy barrel, muzzle brake
  b.cyl(0.0125, 0.56, 'blued', 0, 0.038, 0.46, 28, 0.009);
  for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; b.box(0.002, 0.002, 0.3, 'steel', Math.cos(a) * 0.012, 0.038 + Math.sin(a) * 0.012, 0.33, 0.0004); }
  b.lathe([[0.015, 0], [0.018, 0.008], [0.018, 0.07], [0.012, 0.075], [0, 0.075]], 'steel', 0, 0.038, 0.73, 28);
  for (let i = 0; i < 4; i++) for (const s of [-1, 1]) b.box(0.006, 0.014, 0.008, 'polymer', s * 0.016, 0.038, 0.745 + i * 0.016, 0.001);
  // action, bolt and bolt knob
  b.cyl(0.018, 0.2, 'steel', 0, 0.04, 0.03, 28);
  b.box(0.012, 0.004, 0.06, 'polymer', 0.016, 0.05, 0.05, 0.001);
  b.cyl(0.004, 0.05, 'steel', 0.032, 0.04, -0.03, 12).rotation.set(0, Math.PI / 2 - 0.3, 0);
  const k = b.put(new THREE.SphereGeometry(0.01, 18, 12), 'polymer'); k.position.set(0.056, 0.03, -0.036);
  // chassis stock with thumbhole, adjustable cheek piece, rail and folding bipod
  b.prof([[0.29, 0.02], [0.29, 0.0], [0.06, -0.01], [0.04, -0.03], [-0.01, -0.03], [-0.03, -0.11], [-0.07, -0.11], [-0.07, -0.04], [-0.12, -0.02], [-0.44, -0.11], [-0.46, -0.11], [-0.46, 0.06], [-0.2, 0.05], [-0.1, 0.035], [0.0, 0.02]], 0.045, 'tan', 0, 0.007, [[[-0.08, 0.0], [-0.16, 0.0], [-0.16, 0.025], [-0.08, 0.03]]]);
  b.box(0.04, 0.018, 0.14, 'polymer', 0, 0.065, -0.3, 0.005);
  for (const x of [-0.008, 0.008]) b.cyl(0.003, 0.04, 'steel', x, 0.05, -0.3, 8).rotation.set(Math.PI / 2, 0, 0);
  b.prof([[-0.46, -0.112], [-0.48, -0.112], [-0.48, 0.062], [-0.46, 0.062]], 0.047, 'rubber', 0, 0.004);
  b.arc(0.018, 0.0032, -Math.PI, 0, 'polymer', -0.03, 0.02); b.trigger(-0.028, 0.018);
  for (const s of [-1, 1]) { const l = b.cyl(0.0045, 0.2, 'alu', s * 0.014, 0.005, 0.38, 12); l.rotation.set(0, s * 0.06, 0); b.box(0.012, 0.01, 0.02, 'rubber', s * 0.02, 0.005, 0.48, 0.003); }
  // 5-25x scope with turrets, rings and lens covers
  b.rail(-0.06, 0.2, 0.058);
  b.lathe([[0.0, 0], [0.026, 0], [0.026, 0.07], [0.016, 0.1], [0.016, 0.22], [0.022, 0.26], [0.03, 0.27], [0.03, 0.34], [0.0, 0.34]], 'blued', 0, 0.105, -0.12, 36);
  b.cyl(0.024, 0.003, 'glass', 0, 0.105, 0.222, 30); b.cyl(0.021, 0.003, 'glass', 0, 0.105, -0.12, 30);
  b.cyl(0.011, 0.022, 'blued', 0, 0.128, 0.03, 22).rotation.set(Math.PI / 2, 0, 0);
  b.cyl(0.011, 0.022, 'blued', 0.024, 0.105, 0.03, 22).rotation.set(0, Math.PI / 2, 0);
  for (const z of [-0.02, 0.1]) { b.box(0.044, 0.05, 0.018, 'alu', 0, 0.084, z, 0.004); }
  return b.done();
}

function rpg() {
  const b = new Builder();
  // launch tube with wooden heat guards
  b.cyl(0.021, 0.95, 'olive', 0, 0.06, 0.08, 28);
  b.lathe([[0.021, 0], [0.045, 0.02], [0.048, 0.16], [0.021, 0.2], [0, 0.2]], 'olive', 0, 0.06, -0.6, 28); // venturi bell
  b.cyl(0.032, 0.25, 'walnut', 0, 0.06, -0.02, 28);
  for (let i = 0; i < 6; i++) b.cyl(0.0325, 0.004, 'steel', 0, 0.06, -0.13 + i * 0.045, 28);
  // grips, trigger and optic
  b.prof([[0.0, 0.04], [0.04, 0.04], [0.032, -0.02], [0.028, -0.07], [-0.005, -0.072], [-0.006, -0.02]], 0.028, 'walnut', 0, 0.004);
  b.prof([[0.2, 0.04], [0.235, 0.04], [0.23, -0.02], [0.226, -0.06], [0.198, -0.062], [0.196, -0.02]], 0.026, 'walnut', 0, 0.004);
  b.arc(0.018, 0.003, -Math.PI, 0, 'steel', 0.03, 0.06); b.trigger(0.03, 0.058);
  b.box(0.03, 0.04, 0.09, 'polymer', -0.035, 0.1, 0.05, 0.006); b.cyl(0.012, 0.03, 'polymer', -0.035, 0.105, -0.005, 18); b.cyl(0.01, 0.002, 'glass', -0.035, 0.105, -0.02, 18);
  b.box(0.006, 0.022, 0.006, 'steel', 0, 0.09, 0.45, 0.001);
  // PG-7 grenade: warhead cone, body and stabiliser
  b.lathe([[0, 0], [0.004, 0], [0.012, 0.04], [0.035, 0.14], [0.042, 0.17], [0.042, 0.22], [0.024, 0.25], [0.02, 0.26], [0, 0.26]].map(([r, z]) => [r, -z + 0.26] as [number, number]), 'warhead', 0, 0.06, 0.56, 32);
  b.cyl(0.0055, 0.02, 'bright', 0, 0.06, 0.82, 12);
  b.lathe([[0.042, 0], [0.042, 0.005], [0, 0.005]], 'tape', 0, 0.06, 0.73, 32);
  return b.done();
}

function minigun() {
  const b = new Builder();
  // six rotating barrels around a central spindle with clamps
  const barrels = new THREE.Group(); barrels.name = 'spin';
  const sub = new Builder();
  for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; sub.cyl(0.0085, 0.56, 'blued', Math.cos(a) * 0.027, Math.sin(a) * 0.027, 0.36, 18); sub.cyl(0.0045, 0.004, 'rubber', Math.cos(a) * 0.027, Math.sin(a) * 0.027, 0.641, 12); }
  sub.cyl(0.008, 0.6, 'steel', 0, 0, 0.36, 14);
  for (const z of [0.2, 0.45, 0.62]) sub.cyl(0.042, 0.018, 'steel', 0, 0, z, 30);
  barrels.add(sub.g); barrels.position.y = 0.03; b.g.add(barrels);
  // housing, motor, feed chute and grips
  b.cyl(0.055, 0.2, 'polymer', 0, 0.03, 0.0, 32);
  b.cyl(0.03, 0.08, 'alu', 0.05, 0.06, -0.05, 20);
  b.box(0.04, 0.12, 0.08, 'olive', -0.06, -0.03, 0.0, 0.01);
  for (let i = 0; i < 8; i++) b.box(0.042, 0.012, 0.03, 'brass', -0.065, -0.09 - i * 0.016, -0.01 + i * 0.003, 0.002);
  b.prof([[-0.12, 0.05], [-0.1, 0.05], [-0.1, -0.11], [-0.12, -0.11]], 0.12, 'polymer', 0, 0.01);
  for (const x of [-0.05, 0.05]) b.cyl(0.013, 0.1, 'grip', x, -0.07, -0.08, 16).rotation.set(Math.PI / 2, 0, 0);
  b.box(0.13, 0.02, 0.06, 'alu', 0, -0.02, -0.08, 0.004);
  b.trigger(-0.04, -0.03);
  return b.done();
}

function grenadeLauncher() {
  const b = new Builder();
  // six-shot revolving cylinder
  b.cyl(0.07, 0.15, 'olive', 0, -0.03, 0.08, 36);
  for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; b.cyl(0.021, 0.152, 'polymer', Math.cos(a) * 0.044, -0.03 + Math.sin(a) * 0.044, 0.08, 18); b.cyl(0.0205, 0.004, 'brass', Math.cos(a) * 0.044, -0.03 + Math.sin(a) * 0.044, 0.004, 18); }
  b.cyl(0.075, 0.012, 'alu', 0, -0.03, 0.16, 36);
  // short wide barrel with rail, ladder sight, vertical grip and folding stock
  b.cyl(0.028, 0.28, 'alu', 0, 0.025, 0.3, 30); b.cyl(0.022, 0.282, 'polymer', 0, 0.025, 0.3, 24);
  b.rail(0.17, 0.25, 0.053);
  b.box(0.03, 0.05, 0.04, 'alu', 0, 0.09, 0.2, 0.004);
  b.prof([[0.26, -0.004], [0.29, -0.004], [0.285, -0.1], [0.255, -0.1]], 0.03, 'grip', 0, 0.006);
  b.prof([[-0.02, 0.05], [0.004, 0.05], [0.004, -0.01], [-0.02, -0.01]], 0.03, 'alu', 0, 0.004);
  b.prof([[-0.006, -0.01], [0.022, -0.01], [0.016, -0.06], [0.01, -0.108], [-0.022, -0.11], [-0.03, -0.06], [-0.028, -0.012]], 0.03, 'grip', 0, 0.005);
  b.arc(0.016, 0.003, -Math.PI, 0, 'alu', -0.012, 0.03); b.trigger(-0.01, 0.028);
  for (const x of [-0.012, 0.012]) b.cyl(0.005, 0.2, 'alu', x, 0.03, -0.11, 10);
  b.prof([[-0.21, -0.07], [-0.195, -0.07], [-0.195, 0.06], [-0.21, 0.06]], 0.045, 'rubber', 0, 0.005);
  return b.done();
}

function bat() {
  const b = new Builder();
  b.lathe([[0, -0.03], [0.026, -0.03], [0.03, -0.02], [0.016, -0.012], [0.013, 0.08], [0.0135, 0.25], [0.022, 0.45], [0.031, 0.62], [0.033, 0.74], [0.03, 0.8], [0.016, 0.81], [0, 0.81]], 'ash', 0, 0, 0, 36);
  for (let i = 0; i < 10; i++) b.cyl(0.0145, 0.012, 'tape', 0, 0, 0.0 + i * 0.013, 24);
  return b.done();
}

function knuckles() { return null; }

/** Every model by weapon id. Each call builds a fresh copy (they're small). */
export const WEAPON_MODELS: Record<string, () => THREE.Group | null> = {
  fists: knuckles as () => null, bat, pistol, deagle: revolver, smg, shotgun: pumpShotgun, auto_shotgun: autoShotgun,
  rifle: assaultRifle, sniper: sniperRifle, rpg, minigun, grenade_launcher: grenadeLauncher,
};
