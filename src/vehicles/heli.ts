// A light helicopter, built in code: rounded cabin with a bubble canopy, engine fairing, tapered tail
// boom with a fin and tail rotor, four-blade main rotor with a blur disc when spun up, skids on struts,
// a beacon and nav lights. Faces +x like the cars; the skids touch the ground at y = 0.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const nonIdx = (g: THREE.BufferGeometry) => { const n = g.index ? g.toNonIndexed() : g; if (!n.attributes.uv) n.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n.attributes.position.count * 2), 2)); if (n.attributes.uv1) n.deleteAttribute('uv1'); return n; };
const merge = (gs: THREE.BufferGeometry[]) => { const m = mergeGeometries(gs.map(nonIdx))!; m.computeVertexNormals(); return m; };

let liveryTex: THREE.Texture | null = null;
function livery() {
  if (liveryTex) return liveryTex;
  const c = document.createElement('canvas'); c.width = 1024; c.height = 256; const g = c.getContext('2d')!;
  g.fillStyle = '#f2f1ec'; g.fillRect(0, 0, 1024, 256);
  g.fillStyle = '#16213a'; g.fillRect(0, 0, 1024, 96); // dark top half
  g.fillStyle = '#e0a21b'; g.fillRect(0, 96, 1024, 14); g.fillStyle = '#16213a'; g.fillRect(0, 118, 1024, 5);
  for (let i = 0; i < 700; i++) { g.fillStyle = `rgba(0,0,0,${Math.random() * 0.03})`; g.fillRect(Math.random() * 1024, Math.random() * 256, 2 + Math.random() * 30, 1); }
  g.fillStyle = 'rgba(0,0,0,0.13)'; for (let x = 0; x < 1024; x += 48) for (let y = 4; y < 256; y += 10) g.fillRect(x, y, 2, 2);
  liveryTex = new THREE.CanvasTexture(c); liveryTex.colorSpace = THREE.SRGBColorSpace; liveryTex.anisotropy = 8; return liveryTex;
}

export interface HeliRig { root: THREE.Group; rotor: THREE.Group; tailRotor: THREE.Group; beacon: THREE.Mesh; update(dt: number, spool: number, time: number): void }

/** cabin cross-section radius along x (tail of the cabin at -1.6, nose at 2.1) */
function cabin(x: number) {
  if (x > 1.3) return 0.92 * Math.sqrt(Math.max(0, 1 - ((x - 1.3) / 0.85) ** 2));
  if (x > -0.9) return 0.92;
  return Math.max(0.28, 0.92 - (-0.9 - x) * 0.85);
}

export function buildHeli(paint: THREE.MeshPhysicalMaterial): HeliRig {
  const root = new THREE.Group();
  paint.map = livery(); paint.needsUpdate = true;
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x1b2633, roughness: 0.03, metalness: 0.1, transparent: true, opacity: 0.6, clearcoat: 1, envMapIntensity: 2.4, depthWrite: false });
  const metal = new THREE.MeshStandardMaterial({ color: 0x8d9095, roughness: 0.3, metalness: 0.95 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x1a1b1e, roughness: 0.55, metalness: 0.35 });
  const blade = new THREE.MeshStandardMaterial({ color: 0x202226, roughness: 0.45, metalness: 0.4, side: THREE.DoubleSide });
  const seat = new THREE.MeshStandardMaterial({ color: 0x2b2b2e, roughness: 0.9 });
  const add = (g: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D = root, shadow = true) => { const o = new THREE.Mesh(g, m); o.castShadow = shadow; o.receiveShadow = true; parent.add(o); return o; };
  const Y = 1.45; // cabin centre line height

  // cabin: lathe along x, a bit narrower than tall, flat-ish belly
  const pts: THREE.Vector2[] = []; for (let x = 2.15; x >= -1.6; x -= 0.08) pts.push(new THREE.Vector2(cabin(x), -x));
  const cab = new THREE.LatheGeometry(pts, 40).rotateZ(Math.PI / 2);
  { const p = cab.attributes.position, uv = cab.attributes.uv; for (let i = 0; i < p.count; i++) { p.setZ(i, p.getZ(i) * 0.82); if (p.getY(i) < -0.5) p.setY(i, -0.5 + (p.getY(i) + 0.5) * 0.45); uv.setXY(i, (p.getX(i) + 1.6) / 3.75 * 0.45, 0.5 + p.getY(i) * 0.45); } }
  cab.translate(0, Y, 0); add(cab, paint);
  // canopy glazing over the front: a stretched half-sphere slightly outside the cabin skin
  const can = new THREE.SphereGeometry(0.95, 36, 20, -Math.PI * 0.5, Math.PI, Math.PI * 0.12, Math.PI * 0.5).rotateZ(-0.5);
  can.scale(1.25, 0.95, 0.84); can.translate(0.95, Y + 0.05, 0); add(can, glass, root, false);
  // side door windows
  for (const s of [-1, 1]) { const w = new THREE.Mesh(new THREE.PlaneGeometry(1.05, 0.62), glass); w.position.set(-0.35, Y + 0.28, s * 0.77); w.rotation.y = s > 0 ? 0 : Math.PI; root.add(w); }
  // door seams and handles
  for (const s of [-1, 1]) for (const x of [0.4, -1.05]) add(new THREE.BoxGeometry(0.02, 1.15, 0.02).translate(x, Y + 0.05, s * 0.77), dark);
  for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.16, 0.03, 0.04).translate(-0.85, Y - 0.05, s * 0.78), metal);
  // seats and a pilot's panel seen through the canopy
  for (const z of [-0.36, 0.36]) { add(new THREE.BoxGeometry(0.5, 0.12, 0.5).translate(0.55, Y - 0.32, z), seat); add(new THREE.BoxGeometry(0.12, 0.65, 0.5).translate(0.25, Y, z), seat); }
  add(new THREE.BoxGeometry(0.25, 0.3, 1.1).rotateZ(0.5).translate(1.55, Y - 0.2, 0), dark);
  // engine fairing and exhaust on the roof
  const fair = new THREE.CapsuleGeometry(0.42, 1.2, 6, 20).rotateZ(Math.PI / 2); fair.scale(1, 0.75, 0.9); fair.translate(-0.6, Y + 0.82, 0); add(fair, paint);
  for (const s of [-1, 1]) add(new THREE.CylinderGeometry(0.09, 0.11, 0.35, 12).rotateZ(Math.PI / 2 + 0.3).translate(-1.35, Y + 0.85, s * 0.2), metal);
  for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.35, 0.12, 0.02).translate(-0.3, Y + 0.85, s * 0.38), dark); // intakes
  // tail boom: tapered tube from the cabin back to the fin
  const boom = new THREE.CylinderGeometry(0.13, 0.3, 4.6, 20).rotateZ(Math.PI / 2); boom.translate(-3.75, Y + 0.32, 0); add(boom, paint);
  // horizontal stabiliser with end plates, vertical fin
  add(new THREE.BoxGeometry(0.55, 0.05, 1.7).translate(-4.9, Y + 0.32, 0), paint);
  for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.4, 0.32, 0.03).translate(-4.9, Y + 0.36, s * 0.85), paint);
  const fin = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(-0.75, 0), new THREE.Vector2(-0.95, 1.15), new THREE.Vector2(-0.55, 1.15)]);
  const finG = new THREE.ExtrudeGeometry(fin, { depth: 0.06, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02, bevelSegments: 2 }); finG.translate(-5.45, Y + 0.25, -0.03);
  add(finG, paint);
  // tail rotor on the left of the fin
  const tailRotor = new THREE.Group(); tailRotor.position.set(-6.05, Y + 1.05, -0.16); root.add(tailRotor);
  add(new THREE.CylinderGeometry(0.06, 0.06, 0.12, 10).rotateX(Math.PI / 2), metal, tailRotor);
  for (const a of [0, Math.PI]) { const b = add(new THREE.BoxGeometry(0.1, 0.62, 0.015).translate(0, 0.32, 0), blade, tailRotor); b.rotation.z = a; }
  const tdisc = new THREE.Mesh(new THREE.CircleGeometry(0.64, 28), new THREE.MeshBasicMaterial({ color: 0x333333, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide })); tailRotor.add(tdisc); tailRotor.userData.disc = tdisc;
  // main rotor: mast, hub, four blades, blur disc
  add(new THREE.CylinderGeometry(0.07, 0.09, 0.55, 12).translate(-0.3, Y + 1.3, 0), metal);
  const rotor = new THREE.Group(); rotor.position.set(-0.3, Y + 1.58, 0); root.add(rotor);
  add(new THREE.CylinderGeometry(0.22, 0.22, 0.12, 16), dark, rotor);
  const bladeG = merge([new THREE.BoxGeometry(4.9, 0.035, 0.26).translate(2.6, 0, 0), new THREE.BoxGeometry(0.25, 0.04, 0.3).translate(4.95, 0, 0.01)]);
  for (let i = 0; i < 4; i++) { const b = add(bladeG.clone(), blade, rotor); b.rotation.y = (i * Math.PI) / 2; b.rotation.x = 0.04; }
  const disc = new THREE.Mesh(new THREE.RingGeometry(0.3, 5.15, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x2a2c30, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide })); rotor.add(disc); rotor.userData.disc = disc;
  // skids on struts
  for (const s of [-1, 1]) {
    const skid = new THREE.CylinderGeometry(0.05, 0.05, 3.3, 10).rotateZ(Math.PI / 2); skid.translate(0.05, 0.05, s * 0.95); add(skid, metal);
    const tip = new THREE.TorusGeometry(0.2, 0.05, 8, 12, Math.PI / 2).rotateZ(-Math.PI / 2); tip.translate(1.7, 0.25, s * 0.95); add(tip, metal);
    for (const x of [0.75, -0.75]) add(new THREE.CylinderGeometry(0.04, 0.04, 0.95, 8).rotateX(s * 0.35).translate(x, 0.5, s * 0.8), metal);
  }
  // lights: anti-collision beacon on the tail, red/green nav lights
  const beacon = add(new THREE.SphereGeometry(0.07, 10, 8).translate(-5.4, Y + 1.42, 0), new THREE.MeshStandardMaterial({ color: 0x400000, emissive: 0xff2010, emissiveIntensity: 0 }), root, false);
  add(new THREE.SphereGeometry(0.05, 8, 6).translate(0.6, Y - 0.25, -0.78), new THREE.MeshStandardMaterial({ color: 0x300000, emissive: 0xff1a10, emissiveIntensity: 2 }), root, false);
  add(new THREE.SphereGeometry(0.05, 8, 6).translate(0.6, Y - 0.25, 0.78), new THREE.MeshStandardMaterial({ color: 0x003000, emissive: 0x10ff40, emissiveIntensity: 2 }), root, false);

  let ang = 0, tang = 0;
  return {
    root, rotor, tailRotor, beacon,
    update(dt, spool, time) {
      const w = spool * 38; ang += w * dt; tang += w * 4.5 * dt; rotor.rotation.y = ang; tailRotor.rotation.z = tang;
      const blur = THREE.MathUtils.smoothstep(spool, 0.35, 0.8);
      (rotor.userData.disc.material as THREE.MeshBasicMaterial).opacity = 0.3 * blur; (tailRotor.userData.disc.material as THREE.MeshBasicMaterial).opacity = 0.35 * blur;
      for (const c of rotor.children) if (c !== rotor.userData.disc && (c as THREE.Mesh).geometry?.type !== 'CylinderGeometry') c.visible = blur < 0.85;
      for (const c of tailRotor.children) if (c !== tailRotor.userData.disc && (c as THREE.Mesh).geometry?.type === 'BoxGeometry') c.visible = blur < 0.85;
      (beacon.material as THREE.MeshStandardMaterial).emissiveIntensity = spool > 0.05 && (time * 1.3) % 1 < 0.12 ? 8 : 0;
    },
  };
}

export function heliPaint() { return new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.3, metalness: 0.2, clearcoat: 0.9, clearcoatRoughness: 0.06, envMapIntensity: 1.1 }); }
