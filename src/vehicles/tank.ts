// A main battle tank, built in code: welded hull with sloped glacis, side skirts, six road wheels
// and return rollers per side, drive sprocket and idler, ~90 animated track links per side,
// a wedge turret with mantlet, fume extractor and muzzle brake, commander's cupola, roof MG,
// smoke dischargers, bustle rack, jerry cans and tow cables. Faces +x like the cars; ground at y = 0.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const nonIdx = (g: THREE.BufferGeometry) => { const n = g.index ? g.toNonIndexed() : g; if (!n.attributes.uv) n.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n.attributes.position.count * 2), 2)); if (n.attributes.uv1) n.deleteAttribute('uv1'); return n; };
const merge = (gs: THREE.BufferGeometry[]) => mergeGeometries(gs.map(nonIdx))!;
/** box-projected uvs in metres so the camouflage has one scale everywhere */
function worldUV(g: THREE.BufferGeometry, s = 0.22) {
  g.computeVertexNormals(); const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i)); const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    if (ay >= ax && ay >= az) uv.setXY(i, x * s, z * s); else if (ax >= az) uv.setXY(i, z * s + 0.37, y * s); else uv.setXY(i, x * s + 0.71, y * s);
  }
  return g;
}
const box = (sx: number, sy: number, sz: number, x: number, y: number, z: number, rz = 0, ry = 0) => { const g = new THREE.BoxGeometry(sx, sy, sz); if (rz) g.rotateZ(rz); if (ry) g.rotateY(ry); return g.translate(x, y, z); };
const cylX = (r: number, l: number, x: number, y: number, z: number, seg = 20, r2 = r) => new THREE.CylinderGeometry(r2, r, l, seg).rotateZ(-Math.PI / 2).translate(x, y, z);
const cylZ = (r: number, l: number, x: number, y: number, z: number, seg = 24) => new THREE.CylinderGeometry(r, r, l, seg).rotateX(Math.PI / 2).translate(x, y, z);
const cylY = (r: number, l: number, x: number, y: number, z: number, seg = 16, r2 = r) => new THREE.CylinderGeometry(r2, r, l, seg).translate(x, y, z);
/** extrude a side profile (x, y points) across z from -w/2 to w/2 */
function profile(pts: [number, number][], w: number, bevel = 0.03) {
  const s = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(s, { depth: w - 2 * bevel, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 2 });
  return g.translate(0, 0, -(w - 2 * bevel) / 2);
}
/** extrude a top-view outline (x, z points) upward from y0 by h */
function plan(pts: [number, number][], y0: number, h: number, bevel = 0.05) {
  const s = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z)));
  const g = new THREE.ExtrudeGeometry(s, { depth: h - 2 * bevel, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 2 });
  return g.rotateX(-Math.PI / 2).translate(0, y0 + bevel, 0);
}

let tex: { map: THREE.Texture; bump: THREE.Texture } | null = null;
function camo() {
  if (tex) return tex;
  const n = 512, c = document.createElement('canvas'); c.width = c.height = n; const g = c.getContext('2d')!;
  const b = document.createElement('canvas'); b.width = b.height = n; const gb = b.getContext('2d')!;
  let seed = 11; const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  g.fillStyle = '#5d6340'; g.fillRect(0, 0, n, n);
  const blob = (col: string, k: number, size: number) => {
    g.fillStyle = col;
    for (let i = 0; i < k; i++) { const x = r() * n, y = r() * n; g.beginPath(); const m = 9; const k1 = r() * 6, k2 = r() * 6, a1 = 0.18 + r() * 0.2; for (let j = 0; j <= 48; j++) { const a = (j / 48) * Math.PI * 2, rr = size * (0.85 + a1 * Math.sin(a * 3 + k1) + 0.12 * Math.sin(a * 5 + k2)); g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr * 0.7); } g.closePath(); g.fill();
      // wrap so the texture tiles
      for (const [ox, oy] of [[-n, 0], [n, 0], [0, -n], [0, n]]) { g.save(); g.translate(ox, oy); g.beginPath(); for (let j = 0; j <= m; j++) { const a = (j / m) * Math.PI * 2; g.lineTo(x + Math.cos(a) * size * 0.8, y + Math.sin(a) * size * 0.56); } g.fill(); g.restore(); } }
  };
  blob('#6f5a3c', 14, 70); blob('#2f3324', 12, 55); blob('#7b7c55', 8, 40);
  // grime, dust toward the bottom, scratches
  const img = g.getImageData(0, 0, n, n); const d = img.data;
  gb.fillStyle = '#808080'; gb.fillRect(0, 0, n, n); const bi = gb.getImageData(0, 0, n, n); const bd = bi.data;
  for (let i = 0; i < n * n; i++) { const v = (r() - 0.5) * 18; d[i * 4] += v; d[i * 4 + 1] += v; d[i * 4 + 2] += v * 0.8; bd[i * 4] = bd[i * 4 + 1] = bd[i * 4 + 2] = 128 + (r() - 0.5) * 40; }
  g.putImageData(img, 0, 0); gb.putImageData(bi, 0, 0);
  g.strokeStyle = 'rgba(190,180,150,0.35)'; gb.strokeStyle = 'rgba(40,40,40,0.8)';
  for (let i = 0; i < 160; i++) { const x = r() * n, y = r() * n, a = r() * Math.PI, l = 4 + r() * 16; for (const cx of [g, gb]) { cx.lineWidth = 0.8; cx.beginPath(); cx.moveTo(x, y); cx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); cx.stroke(); } }
  // weld seams and rivets on the bump map
  gb.fillStyle = 'rgba(220,220,220,0.9)'; for (let i = 0; i < 260; i++) { gb.beginPath(); gb.arc(r() * n, r() * n, 1.4, 0, Math.PI * 2); gb.fill(); }
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.wrapS = map.wrapT = THREE.RepeatWrapping; map.anisotropy = 8;
  const bump = new THREE.CanvasTexture(b); bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
  return (tex = { map, bump });
}

export function tankPaint() {
  const t = camo();
  return new THREE.MeshPhysicalMaterial({ map: t.map, bumpMap: t.bump, bumpScale: 1.2, roughness: 0.78, metalness: 0.25, clearcoat: 0.05, envMapIntensity: 0.6 });
}
const darkMetal = new THREE.MeshStandardMaterial({ color: 0x2e2d29, roughness: 0.55, metalness: 0.75 });
const rubber = new THREE.MeshStandardMaterial({ color: 0x151514, roughness: 0.92, metalness: 0 });
const steel = new THREE.MeshStandardMaterial({ color: 0x6a6a63, roughness: 0.38, metalness: 0.9 });
const optics = new THREE.MeshPhysicalMaterial({ color: 0x0b1418, roughness: 0.05, metalness: 0.2, clearcoat: 1, envMapIntensity: 2 });
const lamp = new THREE.MeshStandardMaterial({ color: 0xfff1d0, emissive: 0xfff1d0, emissiveIntensity: 0, roughness: 0.2 });
const tailLamp = new THREE.MeshStandardMaterial({ color: 0x5a0c0c, emissive: 0xff2a1a, emissiveIntensity: 0, roughness: 0.3 });

// track path: a stadium around the sprocket (rear) and idler (front)
const TX = 2.95, TR = 0.45, TY = 0.5, PITCH = 0.158;
const PER = 4 * TX + 2 * Math.PI * TR, LINKS = Math.floor(PER / PITCH);
function pathAt(s: number, out: { x: number; y: number; a: number }) {
  s = ((s % PER) + PER) % PER; const top = 2 * TX, arc = Math.PI * TR;
  if (s < top) { out.x = TX - s; out.y = TY - TR; out.a = 0; return out; }              // bottom, running back
  s -= top; if (s < arc) { const a = -Math.PI / 2 - s / TR; out.x = -TX + Math.cos(a) * TR; out.y = TY + Math.sin(a) * TR; out.a = a + Math.PI / 2; return out; }
  s -= arc; if (s < top) { out.x = -TX + s; out.y = TY + TR; out.a = Math.PI; return out; }       // top, running forward
  s -= top; const a = Math.PI / 2 - s / TR; out.x = TX + Math.cos(a) * TR; out.y = TY + Math.sin(a) * TR; out.a = a + Math.PI / 2; return out;
}

export interface TankRig {
  root: THREE.Group; turret: THREE.Group; gun: THREE.Group; barrel: THREE.Group; head: THREE.Mesh; tail: THREE.Mesh;
  update(dist: number, steer: number): void; muzzle(out: THREE.Vector3): THREE.Vector3;
}

export function buildTank(paint: THREE.Material): TankRig {
  const root = new THREE.Group(); root.name = 'tank';
  const add = (g: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D = root, shadow = true) => { const o = new THREE.Mesh(g, m); o.castShadow = shadow; o.receiveShadow = true; parent.add(o); return o; };
  const SW = 1.47; // track centre line, |z|
  // ---------------------------------------------------------------- hull
  const hull: THREE.BufferGeometry[] = [];
  hull.push(box(6.3, 0.62, 2.2, -0.1, 0.78, 0));                                                     // lower hull tub
  hull.push(profile([[-3.35, 1.02], [-3.35, 1.52], [1.65, 1.6], [3.55, 1.1], [3.45, 0.8], [3.1, 0.62], [3.05, 1.02]], 3.62, 0.05)); // upper hull, glacis, fenders
  hull.push(profile([[3.05, 0.5], [3.35, 0.78], [3.1, 1.02], [2.9, 1.02], [2.9, 0.5]], 2.0, 0.03));        // lower nose plate
  for (const z of [-1, 1]) {
    // side skirts in four panels with a hanging lip
    for (let i = 0; i < 4; i++) hull.push(box(1.48, 0.46, 0.05, -2.32 + i * 1.53, 0.83, z * 1.82));
    hull.push(box(6.3, 0.06, 0.12, -0.1, 1.08, z * 1.78));
    // headlight guards and tow hooks
    hull.push(box(0.04, 0.22, 0.04, 3.2, 1.26, z * 1.35), box(0.25, 0.04, 0.04, 3.1, 1.36, z * 1.35));
    hull.push(box(0.18, 0.1, 0.12, 3.42, 0.72, z * 0.72), box(0.18, 0.1, 0.12, -3.42, 0.95, z * 0.72));
    // stowage boxes on the fenders
    hull.push(box(1.1, 0.34, 0.42, -2.2, 1.73, z * 1.5), box(0.8, 0.3, 0.42, 0.3, 1.71, z * 1.5));
  }
  // engine deck: raised grilles and access hatches, driver's hatch
  hull.push(box(1.5, 0.05, 2.1, -2.35, 1.55, 0), box(0.9, 0.04, 0.8, -0.95, 1.57, 0.55), box(0.9, 0.04, 0.8, -0.95, 1.57, -0.55));
  hull.push(cylY(0.32, 0.08, 2.35, 1.38, 0, 24), box(0.12, 0.08, 0.08, 2.0, 1.42, 0));
  hull.push(box(0.08, 0.6, 3.2, -3.4, 1.18, 0));                                                     // rear plate lip
  const hullG = worldUV(merge(hull)); add(hullG, paint);
  // grille slats, periscopes, exhaust
  const dark: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 9; i++) dark.push(box(0.06, 0.04, 1.9, -3.0 + i * 0.165, 1.6, 0));
  for (const z of [-1, 1]) dark.push(box(0.5, 0.22, 0.32, -3.42, 1.22, z * 1.05));
  for (const z of [-0.18, 0, 0.18]) dark.push(box(0.1, 0.08, 0.1, 2.62, 1.44, z));
  dark.push(box(0.05, 0.03, 1.6, 3.5, 1.08, 0));                                                     // glacis splash guard
  add(merge(dark), darkMetal);
  const opt: THREE.BufferGeometry[] = []; for (const z of [-0.18, 0, 0.18]) opt.push(box(0.02, 0.05, 0.08, 2.675, 1.45, z)); add(merge(opt), optics, root, false);
  const head = add(merge([cylX(0.09, 0.1, 3.23, 1.27, 1.35), cylX(0.09, 0.1, 3.23, 1.27, -1.35)]), lamp.clone(), root, false);
  const tail = add(merge([box(0.03, 0.08, 0.16, -3.45, 1.4, 1.5), box(0.03, 0.08, 0.16, -3.45, 1.4, -1.5)]), tailLamp.clone(), root, false);
  // jerry cans and tow cable on the rear
  const cans: THREE.BufferGeometry[] = [];
  for (const z of [-0.45, -0.15]) { cans.push(box(0.15, 0.46, 0.33, -3.55, 1.12, z)); cans.push(box(0.06, 0.05, 0.1, -3.55, 1.38, z)); }
  add(merge(cans), new THREE.MeshStandardMaterial({ color: 0x3f4a2c, roughness: 0.6, metalness: 0.35 }));
  const cable = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(-3.45, 1.25, 1.0), new THREE.Vector3(-3.46, 1.32, 0.4), new THREE.Vector3(-3.46, 1.18, 0.1), new THREE.Vector3(-3.45, 1.3, 0.55), new THREE.Vector3(-3.44, 1.36, 1.2)]), 40, 0.025, 8);
  add(cable, steel);

  // ---------------------------------------------------------------- running gear
  const wheelsL: THREE.Object3D[] = [];
  const rw: THREE.BufferGeometry[] = [], rwRub: THREE.BufferGeometry[] = [];
  // one road wheel: dished steel disc, hub, bolts, rubber tyre; doubled across the guide horns
  for (const dz of [-0.17, 0.17]) {
    rwRub.push(cylZ(0.36, 0.13, 0, 0, dz, 32));
    rw.push(cylZ(0.3, 0.135, 0, 0, dz, 32), cylZ(0.12, 0.17, 0, 0, dz, 16));
  }
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; rw.push(cylZ(0.018, 0.42, Math.cos(a) * 0.08, Math.sin(a) * 0.08, 0, 6)); }
  const rwSteel = merge(rw), rwRubber = merge(rwRub);
  const sprocket: THREE.BufferGeometry[] = [cylZ(0.36, 0.3, 0, 0, 0, 28), cylZ(0.14, 0.4, 0, 0, 0, 16)];
  for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; sprocket.push(box(0.1, 0.12, 0.3, Math.cos(a) * 0.4, Math.sin(a) * 0.4, 0).rotateZ(0)); }
  const sprG = merge(sprocket.map((g, i) => { if (i < 2) return g; const a = ((i - 2) / 12) * Math.PI * 2; const c = new THREE.BoxGeometry(0.1, 0.12, 0.3); c.rotateZ(a); c.translate(Math.cos(a) * 0.4, Math.sin(a) * 0.4, 0); return c; }));
  const idlerG = merge([cylZ(0.38, 0.12, 0, 0, -0.16, 28), cylZ(0.38, 0.12, 0, 0, 0.16, 28), cylZ(0.12, 0.45, 0, 0, 0, 16)]);
  const rollerG = merge([cylZ(0.11, 0.46, 0, 0, 0, 16)]);
  const spin: { o: THREE.Object3D; r: number }[] = [];
  for (const side of [-1, 1]) {
    const z = side * SW;
    for (let i = 0; i < 6; i++) {
      const g = new THREE.Group(); g.position.set(-2.32 + i * 0.93, 0.42, z); root.add(g);
      add(rwSteel, steel, g); add(rwRubber, rubber, g); spin.push({ o: g, r: 0.42 }); if (side > 0) wheelsL.push(g);
    }
    for (let i = 0; i < 3; i++) { const g = new THREE.Group(); g.position.set(-1.9 + i * 1.9, 0.86, z); root.add(g); add(rollerG, steel, g); spin.push({ o: g, r: 0.11 }); }
    const sp = new THREE.Group(); sp.position.set(-TX, TY, z); root.add(sp); add(sprG, darkMetal, sp); spin.push({ o: sp, r: TR });
    const id = new THREE.Group(); id.position.set(TX, TY + 0.03, z); root.add(id); add(idlerG, steel, id); spin.push({ o: id, r: 0.38 });
  }
  // track links: shoe, grouser and centre guide horn, rubber pads
  const link = merge([box(0.15, 0.045, 0.64, 0, 0, 0), box(0.04, 0.035, 0.64, 0, -0.035, 0), box(0.06, 0.09, 0.04, 0, 0.065, 0), box(0.11, 0.02, 0.18, 0, -0.03, 0.2), box(0.11, 0.02, 0.18, 0, -0.03, -0.2)]);
  const linkMat = new THREE.MeshStandardMaterial({ color: 0x3a3833, roughness: 0.7, metalness: 0.7 });
  const tracks = new THREE.InstancedMesh(link, linkMat, LINKS * 2); tracks.castShadow = true; tracks.receiveShadow = true; tracks.frustumCulled = false; root.add(tracks);
  const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), pos = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), zAxis = new THREE.Vector3(0, 0, 1), pt = { x: 0, y: 0, a: 0 };
  let phaseL = 0, phaseR = 0;
  const placeTracks = () => {
    for (let side = 0; side < 2; side++) {
      const ph = side ? phaseL : phaseR, z = side ? SW : -SW;
      for (let i = 0; i < LINKS; i++) {
        pathAt(ph + i * (PER / LINKS), pt);
        // the shoe's outer face points away from the loop; rotate local -y onto the outward normal
        q.setFromAxisAngle(zAxis, pt.a); pos.set(pt.x, pt.y, z);
        tracks.setMatrixAt(side * LINKS + i, mtx.compose(pos, q, one));
      }
    }
    tracks.instanceMatrix.needsUpdate = true;
  };
  placeTracks();

  // ---------------------------------------------------------------- turret
  const turret = new THREE.Group(); turret.position.set(-0.35, 1.58, 0); root.add(turret);
  const tg: THREE.BufferGeometry[] = [];
  tg.push(plan([[1.75, 0.55], [1.3, 1.35], [-1.35, 1.48], [-1.95, 1.25], [-1.95, -1.25], [-1.35, -1.48], [1.3, -1.35], [1.75, -0.55]], 0.05, 0.72, 0.08));
  tg.push(cylY(1.15, 0.1, 0, 0.04, 0, 40));                                                          // turret ring
  tg.push(plan([[-1.95, 1.1], [-2.65, 1.1], [-2.65, -1.1], [-1.95, -1.1]], 0.12, 0.42, 0.04));          // bustle
  tg.push(cylY(0.36, 0.22, -0.55, 0.87, 0.6, 24));                                                   // commander's cupola
  tg.push(cylY(0.3, 0.06, -0.55, 1.0, 0.6, 24));                                                     // cupola hatch
  tg.push(cylY(0.28, 0.06, -0.55, 0.8, -0.65, 24));                                                  // loader's hatch
  tg.push(box(0.5, 0.34, 0.42, 0.95, 0.94, -0.75));                                                  // gunner's sight housing
  tg.push(box(0.3, 0.18, 0.2, -0.35, 1.02, -1.0));                                                   // panoramic sight
  for (const z of [-1, 1]) for (let i = 0; i < 4; i++) tg.push(cylX(0.055, 0.3, 1.15, 0.55 + i * 0.09, z * (1.42 - i * 0.02), 10)); // smoke dischargers
  const turretG = worldUV(merge(tg)); add(turretG, paint, turret);
  // bustle rack of welded bars, roof machine gun, antennas, periscope glass
  const rack: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 6; i++) rack.push(box(0.035, 0.035, 2.3, -2.7 - (i % 2) * 0.01, 0.62 + (i > 2 ? 0.25 : 0), 0).translate(0, 0, 0));
  for (let i = 0; i < 5; i++) rack.push(box(0.035, 0.3, 0.035, -2.72, 0.75, -1.1 + i * 0.55));
  rack.push(cylX(0.022, 1.05, -0.25, 1.15, 0.6, 8), box(0.3, 0.14, 0.1, -0.55, 1.12, 0.6), box(0.12, 0.2, 0.1, -0.5, 1.02, 0.6));   // roof MG
  rack.push(cylY(0.012, 2.4, -2.3, 1.85, 1.05, 6), cylY(0.012, 1.8, -2.3, 1.55, -1.05, 6), cylY(0.04, 0.1, -2.3, 0.7, 1.05), cylY(0.04, 0.1, -2.3, 0.7, -1.05));
  add(merge(rack), darkMetal, turret);
  const tOpt: THREE.BufferGeometry[] = [box(0.02, 0.2, 0.32, 1.205, 0.96, -0.75)]; for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; tOpt.push(box(0.06, 0.05, 0.1, -0.55 + Math.cos(a) * 0.37, 0.92, 0.6 + Math.sin(a) * 0.37).rotateY(0)); }
  add(merge(tOpt), optics, turret, false);

  // ---------------------------------------------------------------- gun
  const gun = new THREE.Group(); gun.position.set(1.7, 0.42, 0); turret.add(gun);
  add(worldUV(merge([box(0.5, 0.52, 0.9, 0.15, 0, 0), box(0.25, 0.4, 0.6, 0.45, 0, 0), cylX(0.05, 0.35, 0.3, -0.05, 0.36, 10)])), paint, gun);
  const barrel = new THREE.Group(); gun.add(barrel);
  const bg: THREE.BufferGeometry[] = [cylX(0.11, 1.6, 1.3, 0, 0, 28, 0.095), cylX(0.095, 3.2, 3.7, 0, 0, 28, 0.085), cylX(0.145, 0.85, 3.0, 0, 0, 28), cylX(0.15, 0.06, 2.6, 0, 0, 28), cylX(0.15, 0.06, 3.4, 0, 0, 28)];
  add(merge(bg), paint, barrel);
  add(merge([cylX(0.13, 0.32, 5.45, 0, 0, 24), box(0.2, 0.09, 0.32, 5.45, 0, 0), cylX(0.06, 0.34, 5.46, 0, 0, 16)]), darkMetal, barrel);
  add(cylX(0.045, 0.06, 5.63, 0, 0, 16), new THREE.MeshBasicMaterial({ color: 0x050505 }), barrel, false);

  const tip = new THREE.Vector3(5.7, 0, 0);
  return {
    root, turret, gun, barrel, head, tail,
    update(dist: number, steer: number) {
      // left and right tracks run a little apart when steering, like skid steering
      phaseL += dist * (1 + steer * 0.35); phaseR += dist * (1 - steer * 0.35); placeTracks();
      for (const w of spin) { const side = w.o.position.z > 0 ? 1 + steer * 0.35 : 1 - steer * 0.35; w.o.rotation.z -= (dist * side) / w.r; }
      barrel.position.x *= 0.88;
    },
    muzzle(out: THREE.Vector3) { return barrel.localToWorld(out.copy(tip)); },
  };
}
