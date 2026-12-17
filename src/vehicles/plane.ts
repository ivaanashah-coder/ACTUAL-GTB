// A single-engine light aircraft, built in code: lathed fuselage with cowling and spinner,
// tapered high wing with struts, ailerons and flaps, swept fin with rudder, tailplane with
// elevators, tricycle gear with wheel fairings, a two-blade propeller, cabin glazing,
// nav lights and a painted stripe. Faces +x like the cars; wheels touch the ground at y = 0.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const nonIdx = (g: THREE.BufferGeometry) => { const n = g.index ? g.toNonIndexed() : g; if (!n.attributes.uv) n.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n.attributes.position.count * 2), 2)); if (n.attributes.uv1) n.deleteAttribute('uv1'); return n; };
const merge = (gs: THREE.BufferGeometry[]) => { const m = mergeGeometries(gs.map(nonIdx))!; m.computeVertexNormals(); return m; };
const box = (sx: number, sy: number, sz: number, x: number, y: number, z: number) => new THREE.BoxGeometry(sx, sy, sz).translate(x, y, z);
const cylZ = (r: number, l: number, x: number, y: number, z: number, seg = 20) => new THREE.CylinderGeometry(r, r, l, seg).rotateX(Math.PI / 2).translate(x, y, z);
const cylY = (r: number, l: number, x: number, y: number, z: number, seg = 12, r2 = r) => new THREE.CylinderGeometry(r2, r, l, seg).translate(x, y, z);

/** fuselage radius along its length (x from tail at -5.1 to nose at 2.75) */
function body(x: number) {
  if (x > 2.2) return 0.62 - (x - 2.2) * 0.35;
  if (x > 0.4) return 0.66;
  if (x > -1.2) return 0.66 - (0.4 - x) * 0.05;
  return Math.max(0.09, 0.58 - (-1.2 - x) * 0.125);
}
/** airfoil-ish wing panel: chord c at root, ct at tip, span from z0 to z1, thickness t */
function wing(c: number, ct: number, z0: number, z1: number, t: number, x0: number, y: number, sweep = 0, dihedral = 0) {
  const af: [number, number][] = [[0, 0], [0.06, 0.55], [0.25, 0.95], [0.5, 0.8], [0.8, 0.35], [1, 0.02], [0.8, -0.1], [0.4, -0.2], [0.1, -0.2], [0.02, -0.12]];
  const g = new THREE.BufferGeometry(); const pos: number[] = []; const n = af.length; const steps = 10;
  const pt = (i: number, s: number) => { const cc = c + (ct - c) * s; const [u, v] = af[i % n]; const z = z0 + (z1 - z0) * s; return [x0 - u * cc - sweep * Math.abs(z - z0), y + v * t * (cc / c) + dihedral * Math.abs(z - z0), z]; };
  for (let k = 0; k < steps; k++) for (let i = 0; i < n; i++) {
    const a = pt(i, k / steps), b = pt(i + 1, k / steps), cc = pt(i, (k + 1) / steps), d = pt(i + 1, (k + 1) / steps);
    pos.push(...a, ...cc, ...b, ...b, ...cc, ...d);
  }
  for (const s of [0, 1]) { const c0 = pt(0, s); for (let i = 1; i < n - 1; i++) pos.push(...c0, ...pt(i, s), ...pt(i + 1, s)); }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); return g;
}

let liveryTex: THREE.Texture | null = null;
function livery() {
  if (liveryTex) return liveryTex;
  const c = document.createElement('canvas'); c.width = 1024; c.height = 256; const g = c.getContext('2d')!;
  g.fillStyle = '#f4f3ee'; g.fillRect(0, 0, 1024, 256);
  g.fillStyle = '#1d3f73'; g.fillRect(0, 150, 1024, 26); g.fillStyle = '#c23a2b'; g.fillRect(0, 180, 1024, 9);
  for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(0,0,0,${Math.random() * 0.025})`; g.fillRect(Math.random() * 1024, Math.random() * 256, 2 + Math.random() * 30, 1); }
  // rivet lines
  g.fillStyle = 'rgba(0,0,0,0.12)'; for (let x = 0; x < 1024; x += 64) for (let y = 4; y < 256; y += 9) g.fillRect(x, y, 2, 2);
  liveryTex = new THREE.CanvasTexture(c); liveryTex.colorSpace = THREE.SRGBColorSpace; liveryTex.anisotropy = 8; return liveryTex;
}

export interface PlaneRig { root: THREE.Group; prop: THREE.Group; ail: THREE.Object3D[]; elev: THREE.Object3D; rud: THREE.Object3D; nav: THREE.Mesh[]; update(dt: number, throttle: number, roll: number, pitch: number, yaw: number): void }

export function buildPlane(paint: THREE.MeshPhysicalMaterial): PlaneRig {
  const root = new THREE.Group();
  const skin = paint; skin.map = livery(); skin.needsUpdate = true;
  const trim = new THREE.MeshPhysicalMaterial({ color: 0x1d3f73, roughness: 0.35, metalness: 0.2, clearcoat: 0.8 });
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x223040, roughness: 0.04, metalness: 0.1, transmission: 0.25, transparent: true, opacity: 0.72, clearcoat: 1, envMapIntensity: 2.2 });
  const metal = new THREE.MeshStandardMaterial({ color: 0x9a9da2, roughness: 0.3, metalness: 0.95 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x1c1c1e, roughness: 0.6, metalness: 0.3 });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x121212, roughness: 0.95 });
  const add = (g: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D = root) => { const o = new THREE.Mesh(g, m); o.castShadow = true; o.receiveShadow = true; parent.add(o); return o; };
  const Y = 1.25; // fuselage centre line height

  // fuselage: lathe along x, slightly flattened sides
  const pts: THREE.Vector2[] = []; for (let x = 2.75; x >= -5.1; x -= 0.15) pts.push(new THREE.Vector2(body(x), -x));
  const fus = new THREE.LatheGeometry(pts, 40).rotateZ(Math.PI / 2); // axis along x
  { const p = fus.attributes.position; for (let i = 0; i < p.count; i++) { p.setZ(i, p.getZ(i) * 0.9); const x = p.getX(i); if (x < -1.2) p.setY(i, p.getY(i) + (-1.2 - x) * 0.07); } }
  { const p = fus.attributes.position, uv = fus.attributes.uv; for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) + 5.1) / 7.9, 0.5 + p.getY(i) * 0.38); }
  fus.translate(0, Y, 0); add(fus, skin);
  // cowling seam, exhausts, air intakes
  add(new THREE.TorusGeometry(0.62, 0.012, 6, 48).rotateY(Math.PI / 2).translate(1.7, Y, 0), dark);
  add(box(0.32, 0.18, 0.5, 2.35, Y - 0.42, 0), dark);
  for (const z of [-0.5, 0.5]) add(cylY(0.04, 0.35, 1.75, Y - 0.55, z, 8).rotateZ(0.6), metal);
  // spinner + propeller
  const prop = new THREE.Group(); prop.position.set(2.75, Y, 0); root.add(prop);
  add(new THREE.ConeGeometry(0.22, 0.45, 24).rotateZ(-Math.PI / 2).translate(0.2, 0, 0), metal, prop);
  const blade = new THREE.BufferGeometry(); { const bp: number[] = []; const N = 10; for (let i = 0; i < N; i++) { const r0 = 0.15 + i * 0.095, r1 = r0 + 0.095; const w0 = 0.09 * Math.sin(Math.PI * (0.25 + i / N * 0.7)) + 0.02, w1 = 0.09 * Math.sin(Math.PI * (0.25 + (i + 1) / N * 0.7)) + 0.02; const t0 = 0.35 - i * 0.025, t1 = 0.35 - (i + 1) * 0.025; const q = (r: number, w: number, t: number, s: number) => [Math.sin(t) * w * s, r, Math.cos(t) * w * s]; const a = q(r0, w0, t0, -1), b = q(r0, w0, t0, 1), c = q(r1, w1, t1, -1), d = q(r1, w1, t1, 1); bp.push(...a, ...c, ...b, ...b, ...c, ...d, ...b, ...c, ...a, ...d, ...c, ...b); } blade.setAttribute('position', new THREE.Float32BufferAttribute(bp, 3)); blade.computeVertexNormals(); }
  const bladeMat = new THREE.MeshStandardMaterial({ color: 0x18181a, roughness: 0.5, metalness: 0.4, side: THREE.DoubleSide });
  for (const a of [0, Math.PI]) { const b = add(blade.clone(), bladeMat, prop); b.rotation.x = a; }
  const disc = new THREE.Mesh(new THREE.CircleGeometry(1.1, 40).rotateY(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x222222, transparent: true, opacity: 0, depthWrite: false })); disc.position.x = 0.06; prop.add(disc); prop.userData.disc = disc;

  // cabin glazing: windscreen and side windows
  const ws = new THREE.SphereGeometry(0.66, 32, 16, -Math.PI * 0.5, Math.PI, Math.PI * 0.05, Math.PI * 0.32).rotateZ(-0.15); ws.scale(1.4, 1, 0.92); ws.translate(0.55, Y + 0.02, 0); add(ws, glass);
  for (const s of [-1, 1]) { const w = new THREE.Shape([new THREE.Vector2(0.9, 0.05), new THREE.Vector2(-0.55, 0.05), new THREE.Vector2(-0.8, 0.42), new THREE.Vector2(0.55, 0.48)]); const g = new THREE.ShapeGeometry(w).translate(0, Y, 0); if (s < 0) g.rotateY(Math.PI).translate(0, 0, 0); g.translate(0, 0, s * 0.607); const m = add(g, glass); if (s < 0) m.scale.x = -1; }
  // door seams and handles
  for (const s of [-1, 1]) add(box(1.5, 0.012, 0.01, 0.1, Y - 0.35, s * 0.6), dark);

  // high wing: two panels with dihedral, ailerons and flaps as separate pieces
  const WY = Y + 0.6, SPAN = 5.6;
  for (const s of [-1, 1]) {
    add(wing(1.6, 1.15, s * 0.3, s * SPAN, 0.16, 1.0, WY, 0.03, 0.03), skin);
    add(box(0.5, 0.04, 0.03, 0.75, WY + 0.02 + 0.03 * SPAN, s * (SPAN - 0.02)), s > 0 ? trim : trim); // wingtip edge
    // struts from fuselage to mid wing
    const st = new THREE.CylinderGeometry(0.04, 0.05, 2.4, 10); st.scale(2.2, 1, 1); st.rotateX(s * -0.98); st.translate(0.25, Y - 0.05 + 0.65, s * 1.3); add(st, skin);
  }
  // wing root fairing over the cabin
  add(box(1.6, 0.18, 0.62, 0.2, WY - 0.04, 0), skin);
  const ail: THREE.Object3D[] = [];
  for (const s of [-1, 1]) {
    const piv = new THREE.Group(); piv.position.set(-0.05 - 0.03 * 4, WY + 0.03 * 4.2, s * 4.2); root.add(piv);
    add(box(0.32, 0.04, 2.4, -0.14, 0, 0), skin, piv); ail.push(piv);
    add(box(0.34, 0.045, 2.6, -0.17, WY + 0.03 * 1.8, s * 1.75), skin); // flap
  }
  // nav lights: red left (-z), green right
  const navR = add(new THREE.SphereGeometry(0.06, 10, 8).translate(0.55, WY + 0.03 * SPAN, -SPAN), new THREE.MeshStandardMaterial({ color: 0x400000, emissive: 0xff1a10, emissiveIntensity: 3 }));
  const navG = add(new THREE.SphereGeometry(0.06, 10, 8).translate(0.55, WY + 0.03 * SPAN, SPAN), new THREE.MeshStandardMaterial({ color: 0x003000, emissive: 0x20ff40, emissiveIntensity: 3 }));
  const bcn = add(new THREE.SphereGeometry(0.07, 10, 8).translate(-4.55, Y + 1.85, 0), new THREE.MeshStandardMaterial({ color: 0x400000, emissive: 0xff2010, emissiveIntensity: 0 }));
  // landing light in the left wing
  add(new THREE.CircleGeometry(0.09, 16).rotateY(Math.PI / 2).translate(1.0, WY + 0.06, -2.2), new THREE.MeshStandardMaterial({ color: 0xfff5dd, emissive: 0xfff5dd, emissiveIntensity: 2 }));

  // tail: fin with rudder, tailplane with elevator
  const fin = new THREE.Shape([new THREE.Vector2(-3.7, 0), new THREE.Vector2(-4.85, 1.45), new THREE.Vector2(-5.2, 1.45), new THREE.Vector2(-5.0, 0)]);
  add(new THREE.ExtrudeGeometry(fin, { depth: 0.08, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 2 }).translate(0, Y + 0.25, -0.04), skin);
  const rud = new THREE.Group(); rud.position.set(-5.02, Y + 0.25, 0); root.add(rud);
  add(new THREE.ExtrudeGeometry(new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(-0.18, 1.45), new THREE.Vector2(-0.5, 1.4), new THREE.Vector2(-0.4, 0)]), { depth: 0.06, bevelEnabled: false }).translate(0, 0, -0.03), trim, rud);
  for (const s of [-1, 1]) add(wing(0.85, 0.6, s * 0.12, s * 1.75, 0.08, -4.15, Y + 0.32), skin);
  const elev = new THREE.Group(); elev.position.set(-4.95, Y + 0.33, 0); root.add(elev);
  add(box(0.28, 0.035, 3.3, -0.14, 0, 0), skin, elev);
  // dorsal fin + antenna
  add(new THREE.ExtrudeGeometry(new THREE.Shape([new THREE.Vector2(-2.3, 0), new THREE.Vector2(-3.8, 0.4), new THREE.Vector2(-3.8, 0)]), { depth: 0.05, bevelEnabled: false }).translate(0, Y + 0.25, -0.025), skin);
  add(cylY(0.012, 0.5, -1.2, Y + 0.78, 0, 6).rotateZ(0.3), dark);

  // tricycle gear with spats
  const legs = (x: number, z: number, h: number) => {
    add(cylY(0.035, h, x, h / 2 + 0.25, z, 8), metal);
    add(cylZ(0.3, 0.16, x, 0.3, z, 24), rubber); add(cylZ(0.14, 0.18, x, 0.3, z, 16), metal);
    const sp = new THREE.SphereGeometry(0.36, 20, 12); sp.scale(1.6, 0.95, 0.5); sp.translate(x, 0.36, z); add(sp, skin);
  };
  legs(2.0, 0, Y - 0.75); for (const s of [-1, 1]) { legs(-0.35, s * 1.25, 0.5); const lg = new THREE.CylinderGeometry(0.05, 0.05, 1.3, 8).rotateX(s * 1.0).translate(-0.35, 0.55 + 0.25, s * 0.75); add(lg, metal); }

  const nav = [navR, navG, bcn]; let t = 0;
  return {
    root, prop, ail, elev, rud, nav,
    update(dt, throttle, roll, pitch, yaw) {
      t += dt; const rpm = 6 + throttle * 60; prop.rotation.x += rpm * dt;
      (disc.material as THREE.MeshBasicMaterial).opacity = Math.min(0.28, throttle * 0.3 + 0.05);
      ail[0].rotation.z = roll * 0.35; ail[1].rotation.z = -roll * 0.35;
      elev.rotation.z = pitch * 0.4; rud.rotation.y = -yaw * 0.4;
      (bcn.material as THREE.MeshStandardMaterial).emissiveIntensity = (t % 1.2) < 0.12 ? 8 : 0;
    },
  };
}
export function planePaint() { return new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.3, metalness: 0.15, clearcoat: 0.9, clearcoatRoughness: 0.06, envMapIntensity: 1.1 }); }
