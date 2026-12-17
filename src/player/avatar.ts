// Procedural humanoid used for the local player and for other players. Built from smooth primitives,
// animated procedurally (idle, walk, run, jump, aim, drive), dressed from the shop's clothing slots.
import * as THREE from 'three';
import { ITEM } from '../../shared/catalog';
import type { PlayerLook } from '../../shared/protocol';
import { holdOf, GRIP_FRAME, HoldDef } from '../weapons/weapons';

// scratch objects for the animation (no allocation per frame)
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _qr = new THREE.Quaternion(), _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion(), _qw = new THREE.Quaternion();
const _ql = new THREE.Quaternion(), _qf = new THREE.Quaternion(), _qw2 = new THREE.Quaternion(), _qp = new THREE.Quaternion(), _e = new THREE.Euler(), _mat = new THREE.Matrix4();
const V = () => new THREE.Vector3();
const _v = V(), _o = V(), _g1 = V(), _g2 = V(), _g3 = V(), _w1 = V(), _w2 = V(), _p1 = V(), _p2 = V(), _d = V(), _u = V(), _r = V(), _d2 = V(), _u2 = V(), _m1 = V(), _m2 = V();
const _s = V(), _t = V(), _pp = V(), _up = V(), _el = V(), _lo = V(), _by = V(), _bz = V(), _bx = V();
const AX = new THREE.Vector3(1, 0, 0), AY = new THREE.Vector3(0, 1, 0);
/** where a held weapon's grip sits, in the right hand's frame (inside the closed fist) */
const MOUNT = new THREE.Vector3(0, -0.07, -0.022);
const GRIP_INV = GRIP_FRAME.clone().invert();
const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const sstep = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
/** eased keyframes: [t0, v0, t1, v1, ...] */
function keys(t: number, k: number[]) {
  if (t <= k[0]) return k[1];
  for (let i = 0; i < k.length - 2; i += 2) if (t <= k[i + 2]) return lerp(k[i + 1], k[i + 3], sstep(k[i], k[i + 2], t));
  return k[k.length - 1];
}
/** rotation whose x axis is x and whose z axis is z (made square to x) */
function basisQ(x: THREE.Vector3, z: THREE.Vector3, out: THREE.Quaternion) {
  x.normalize(); z.addScaledVector(x, -z.dot(x)).normalize(); const y = _bx.crossVectors(z, x);
  return out.setFromRotationMatrix(_mat.makeBasis(x, y, z));
}

const cap = (r: number, l: number) => new THREE.CapsuleGeometry(r, l, 4, 10);
const SKINS = [0xe8c4a8, 0xd4a07a, 0xa8754f, 0x7b4f32, 0x4a2f1f];


/** Head shape: a sphere moulded into a skull with a narrower jaw, chin and cheekbones. */
function headGeo() {
  const g = new THREE.SphereGeometry(0.112, 32, 24); const p = g.attributes.position as THREE.BufferAttribute; const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i); const y = v.y / 0.112, f = Math.max(0, v.z) / 0.112;
    let sx = 0.9, sz = 1, sy = 1.1;
    if (y < 0) { const j = -y; sx *= 1 - 0.28 * j * j; sz *= 1 - 0.12 * j; v.z += 0.02 * j * f; } // jaw tapers, chin forward
    if (y > -0.2 && y < 0.35) v.x *= 1 + 0.05 * f; // cheekbones
    if (y > 0.1 && y < 0.5) v.z *= 1 - 0.04 * f; // eye sockets set back a little
    v.set(v.x * sx, v.y * sy, v.z * sz); p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals(); return g;
}
/** Short hair: a cap over the skull, roughened so it reads as hair and not a helmet. */
function hairGeo() {
  const g = new THREE.SphereGeometry(0.119, 32, 16, 0, Math.PI * 2, 0, Math.PI * 0.56); const p = g.attributes.position as THREE.BufferAttribute; const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i); const n = Math.sin(v.x * 180) * Math.sin(v.z * 160 + v.y * 90) * 0.004;
    v.multiplyScalar(1 + n / 0.12); v.x *= 0.92; v.y = v.y * 1.08 + 0.012;
    const fz = Math.max(0, v.z / 0.119), ymin = -0.035 + 0.1 * Math.pow(fz, 1.4); // hairline: high over the forehead, low at the sides
    if (v.y < ymin) v.y = ymin; p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals(); return g;
}
/** Long hair: a shell from the crown falling behind the ears to the shoulders. */
function longHairGeo() {
  const g = new THREE.SphereGeometry(0.124, 28, 18, Math.PI * 0.62, Math.PI * 1.76, Math.PI * 0.18, Math.PI * 0.62); const p = g.attributes.position as THREE.BufferAttribute; const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i); v.x *= 0.95;
    if (v.y < 0) { const d = -v.y / 0.124; v.y *= 1 + 1.9 * d; v.z -= 0.035 * d; v.x *= 1 + 0.12 * d; } // falls past the jaw to the shoulders
    v.x += Math.sin(v.y * 90) * 0.002; p.setXYZ(i, v.x, v.y + 0.012, v.z - 0.006);
  }
  g.computeVertexNormals(); return g;
}
/** Short beard over the jaw and chin, below the mouth. */
function beardGeo() {
  const g = headGeo(); const p = g.attributes.position as THREE.BufferAttribute; const v = new THREE.Vector3(); const keep: number[] = [];
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); v.multiplyScalar(1.045); p.setXYZ(i, v.x, v.y, v.z); }
  const idx = g.index!; for (let t = 0; t < idx.count; t += 3) {
    let ok = true; for (let k = 0; k < 3; k++) { v.fromBufferAttribute(p, idx.getX(t + k)); const mouth = v.z > 0.07 && v.y > -0.07 && Math.abs(v.x) < 0.03; if (v.y > -0.02 || v.z < -0.03 || mouth) ok = false; }
    if (ok) keep.push(idx.getX(t), idx.getX(t + 1), idx.getX(t + 2));
  }
  g.setIndex(keep); g.computeVertexNormals(); return g;
}
function noseGeo() {
  const g = new THREE.ConeGeometry(0.017, 0.05, 10, 2).rotateX(-Math.PI / 2 + 0.35); g.translate(0, 0.004, 0.006); g.scale(1, 1, 0.75);
  const t = new THREE.SphereGeometry(0.012, 10, 8); t.translate(0, -0.012, 0.022); return mergeSimple([g, t]);
}
function mergeSimple(gs: THREE.BufferGeometry[]) {
  const P: number[] = [], N: number[] = [];
  for (const g0 of gs) { const g = g0.index ? g0.toNonIndexed() : g0; P.push(...(g.attributes.position.array as Float32Array)); N.push(...(g.attributes.normal.array as Float32Array)); }
  const o = new THREE.BufferGeometry(); o.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); o.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); return o;
}
/** A hand with a palm, four curled fingers and a thumb. */
function buildHand(fore: THREE.Object3D, skin: THREE.Material, s: number, mesh: (g: THREE.BufferGeometry, m: THREE.Material, p: THREE.Object3D, x?: number, y?: number, z?: number) => THREE.Mesh): THREE.Group {
  const h = new THREE.Group(); h.position.set(0, -0.27, 0); fore.add(h);
  mesh(new THREE.CapsuleGeometry(0.03, 0.04, 4, 10).scale(1.15, 1, 0.55), skin, h, 0, -0.03, 0);
  for (let i = 0; i < 4; i++) {
    const f = new THREE.Group(); f.position.set((i - 1.5) * 0.017, -0.07, 0.004); f.rotation.x = 0.9; h.add(f);
    const len = [0.03, 0.034, 0.032, 0.026][i];
    mesh(new THREE.CapsuleGeometry(0.0085, len, 3, 8), skin, f, 0, -len / 2, 0);
    const tip = new THREE.Group(); tip.position.y = -len; tip.rotation.x = 0.9; f.add(tip);
    mesh(new THREE.CapsuleGeometry(0.008, len * 0.75, 3, 8), skin, tip, 0, -len * 0.37, 0);
  }
  const th = new THREE.Group(); th.position.set(-0.026 * s, -0.035, 0.016); th.rotation.set(0.6, 0, 0.6 * s); h.add(th);
  mesh(new THREE.CapsuleGeometry(0.0095, 0.03, 3, 8), skin, th, 0, -0.02, 0);
  return h;
}
let _cloth: THREE.CanvasTexture | null = null, _denim: THREE.CanvasTexture | null = null;
/** Small repeating weave used as a bump map on clothes (twill for jeans). */
function clothTex(denim = false) {
  if (denim && _denim) return _denim; if (!denim && _cloth) return _cloth;
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d')!; const d = x.createImageData(128, 128);
  for (let j = 0; j < 128; j++) for (let i = 0; i < 128; i++) {
    const w = denim ? (((i + j) % 6) < 3 ? 170 : 110) : ((i % 4 < 2) !== (j % 4 < 2) ? 160 : 120);
    const n = w + (Math.random() - 0.5) * 40; const k = (j * 128 + i) * 4; d.data[k] = d.data[k + 1] = d.data[k + 2] = n; d.data[k + 3] = 255;
  }
  x.putImageData(d, 0, 0); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(denim ? 14 : 10, denim ? 14 : 10);
  if (denim) _denim = t; else _cloth = t; return t;
}

export { lookFromEquip } from '../../shared/look';

export class Avatar {
  root = new THREE.Group();
  hips = new THREE.Group(); torso = new THREE.Group(); head = new THREE.Group(); neck = new THREE.Group();
  armL = new THREE.Group(); armR = new THREE.Group(); foreL = new THREE.Group(); foreR = new THREE.Group();
  legL = new THREE.Group(); legR = new THREE.Group(); shinL = new THREE.Group(); shinR = new THREE.Group();
  handR = new THREE.Group(); wristL!: THREE.Group; wristR!: THREE.Group; footL!: THREE.Group; footR!: THREE.Group;
  mats: Record<string, THREE.MeshStandardMaterial> = {};
  private extras = new THREE.Group();
  weaponMesh: THREE.Object3D | null = null; private spinV = 0;
  /** spin the minigun's barrels up while firing */
  spin(firing: boolean, dt: number) { const s = this.weaponMesh?.getObjectByName('spin'); if (!s) return; this.spinV += ((firing ? 40 : 0) - this.spinV) * Math.min(1, dt * 3); s.rotation.z += this.spinV * dt; }
  look: PlayerLook = {};
  nameTag?: THREE.Sprite;

  /** joints by name, so a copy of the rig (see `rig`) can find its own */
  private static JOINTS = ['hips', 'torso', 'head', 'neck', 'armL', 'armR', 'foreL', 'foreR', 'legL', 'legR', 'shinL', 'shinR', 'handR', 'wristL', 'wristR', 'footL', 'footR'] as const;
  /** An avatar that animates `root`, a clone of another avatar's rig. Used by pedestrians, whose meshes are baked
   *  into one skinned mesh driven by these joints. */
  static rig(root: THREE.Object3D) { return new Avatar({}, root); }

  constructor(look: PlayerLook = {}, rigRoot?: THREE.Object3D) {
    if (rigRoot) {
      this.root = rigRoot as THREE.Group;
      for (const k of Avatar.JOINTS) (this as any)[k] = rigRoot.getObjectByName(k);
      return;
    }
    const m = (c: number, r = 0.8) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: 0 });
    this.mats = { skin: m(SKINS[1], 0.6), top: m(0x3b5f8a), legs: m(0x2a3550), shoes: m(0x222222, 0.5), hair: m(0x2a1d14, 0.9), eye: m(0x101010, 0.3) };
    const mesh = (g: THREE.BufferGeometry, mat: THREE.Material, parent: THREE.Object3D, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(g, mat); o.position.set(x, y, z); o.castShadow = true; parent.add(o); return o; };
    const M = this.mats;
    M.sole = m(0xf2f0ea, 0.7); M.white = m(0xd9d3ca, 0.3); M.iris = m(0x3a2a1c, 0.2); M.lip = m(0xa86a5c, 0.55); M.metal = new THREE.MeshStandardMaterial({ color: 0xb9b9b9, metalness: 1, roughness: 0.3 });
    M.trim = m(0x1c2430, 0.9); M.lace = m(0xe8e8e8, 0.9);
    // cloth weave on the clothes, pores on the skin
    M.top.bumpMap = clothTex(); M.top.bumpScale = 0.6; M.legs.bumpMap = clothTex(true); M.legs.bumpScale = 0.8;
    // smooth limbs: a lathe through (radius, height) points, optionally squashed into an oval
    const lathe = (pts: number[][], sx = 1, sz = 1, seg = 22) => { const g = new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg); g.scale(sx, 1, sz); g.computeVertexNormals(); return g; };
    const ball = (r: number, sx = 1, sy = 1, sz = 1, w = 14, h = 10) => new THREE.SphereGeometry(r, w, h).scale(sx, sy, sz);
    // skeleton (metres; character faces +z in local space)
    this.root.add(this.hips); this.hips.position.y = 0.95;
    // body shape and clothing cut (pedestrians vary these; the player keeps the default jacket and jeans)
    const fem = look.body === 1, heavy = look.body === 2;
    const style = look.style ?? 'jacket', pants = look.pants ?? 'jeans', hs = look.hairStyle ?? 'short';
    const longSleeve = style !== 'tee', coat = style === 'coat', hoodie = style === 'hoodie';
    const waist = heavy ? 1.2 : fem ? 0.86 : 1, chest = heavy ? 1.08 : fem ? 0.97 : 1, hipW = heavy ? 1.12 : fem ? 1.08 : 1, wide = heavy ? 1.12 : fem ? 1.0 : 1.12;
    const shoulderX = fem ? 0.195 : heavy ? 0.235 : 0.22;
    const legsSkin = pants !== 'jeans' ? M.skin : M.legs;
    // pelvis and belt (a skirt covers them)
    mesh(lathe([[0.001, -0.12], [0.12 * hipW, -0.11], [0.165 * hipW, -0.04], [0.172 * hipW, 0.04], [0.165 * waist, 0.1], [0.001, 0.1]], 1, 0.7), M.legs, this.hips);
    if (pants !== 'skirt') {
      mesh(new THREE.TorusGeometry(0.166 * hipW, 0.022, 6, 28).rotateX(Math.PI / 2).scale(1, 1, 0.71), M.trim, this.hips, 0, 0.075, 0);
      mesh(new THREE.BoxGeometry(0.05, 0.036, 0.012), M.metal, this.hips, 0, 0.075, 0.122 * hipW);
      mesh(new THREE.BoxGeometry(0.008, 0.14, 0.006), M.trim, this.hips, 0, -0.02, 0.121 * hipW); // fly seam
      for (const s of [1, -1]) mesh(new THREE.BoxGeometry(0.07, 0.07, 0.006).rotateZ(0.2 * s), M.trim, this.hips, 0.1 * s, -0.04, -0.118 * hipW); // back pockets
    } else { // A-line skirt to the knee, wide enough for the legs to swing inside
      mesh(lathe([[0.001, 0.1], [0.168 * hipW, 0.1], [0.18 * hipW, 0.0], [0.2, -0.16], [0.235, -0.36], [0.24, -0.4], [0.226, -0.405]], 1, 0.82, 28), M.legs, this.hips);
      mesh(new THREE.TorusGeometry(0.24, 0.008, 5, 28).rotateX(Math.PI / 2).scale(1, 1, 0.82), M.trim, this.hips, 0, -0.4, 0);
    }
    // chest and top
    this.hips.add(this.torso); this.torso.position.y = 0.08;
    const tp = fem
      ? [[0.001, 0.0], [0.15 * waist, 0.0], [0.15 * waist, 0.08], [0.158 * waist, 0.2], [0.185, 0.3], [0.19, 0.36], [0.17, 0.44], [0.15, 0.5], [0.08, 0.545], [0.001, 0.55]]
      : [[0.001, 0.0], [0.15 * hipW, 0.0], [0.158 * waist, 0.08], [0.17 * waist, 0.2], [0.19 * chest, 0.33], [0.2 * chest, 0.42], [0.17, 0.5], [0.09, 0.545], [0.001, 0.55]];
    mesh(lathe(tp, wide, fem ? 0.72 : heavy ? 0.8 : 0.68, 28), M.top, this.torso);
    // shoulder line: carries the chest out to the arms so they don't hang off a coat hanger
    mesh(ball(0.1, (shoulderX + 0.035) / 0.1, 0.52, fem ? 0.75 : heavy ? 0.82 : 0.72, 24, 12), M.top, this.torso, 0, 0.47, -0.005);
    if (fem) mesh(ball(0.1, 1.25, 0.5, 0.42, 18, 10), M.top, this.torso, 0, 0.34, 0.07); // bust
    const front = (fem ? 0.72 : heavy ? 0.8 : 0.68) * (heavy ? 0.2 : 0.19) + 0.003;
    if (style === 'jacket' || coat) {
      mesh(new THREE.BoxGeometry(0.012, coat ? 0.52 : 0.5, 0.012), coat ? M.top : M.metal, this.torso, 0, 0.27, front - 0.003); // zip / placket
      mesh(new THREE.TorusGeometry(0.075, 0.022, 8, 20, Math.PI * 1.4).rotateX(Math.PI / 2).rotateY(Math.PI * 0.8), M.top, this.torso, 0, 0.54, 0.005); // collar
    }
    if (style === 'jacket') for (const s of [1, -1]) { mesh(new THREE.BoxGeometry(0.09, 0.008, 0.02).rotateZ(-0.35 * s), M.trim, this.torso, 0.09 * s, 0.13, front - 0.018); } // pocket flaps
    if (coat) {
      for (let i = 0; i < 4; i++) mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.006, 10).rotateX(Math.PI / 2), M.trim, this.torso, 0.03, 0.1 + i * 0.1, front + 0.002); // buttons
      for (const s of [1, -1]) mesh(new THREE.BoxGeometry(0.06, 0.16, 0.012).rotateZ(0.5 * s), M.top, this.torso, 0.06 * s, 0.45, front - 0.012); // lapels
      // the coat's skirt hangs from the hips past mid-thigh
      mesh(lathe([[0.16 * hipW, 0.1], [0.175 * hipW, 0.0], [0.2, -0.18], [0.215, -0.3], [0.2, -0.305]], wide * 0.95, 0.82, 26), M.top, this.hips);
    }
    if (hoodie) {
      mesh(new THREE.TorusGeometry(0.1, 0.04, 8, 18, Math.PI * 1.3).rotateX(Math.PI / 2).rotateZ(Math.PI).rotateY(Math.PI * 0.85 + Math.PI), M.top, this.torso, 0, 0.53, -0.04); // hood bunched at the back
      mesh(new THREE.BoxGeometry(0.2, 0.12, 0.02), M.top, this.torso, 0, 0.11, front - 0.004); // front pocket
      mesh(new THREE.BoxGeometry(0.2, 0.006, 0.022), M.trim, this.torso, 0, 0.17, front - 0.002);
      for (const s of [1, -1]) mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.14, 6), M.lace, this.torso, 0.03 * s, 0.45, front + 0.004); // drawstrings
    }
    if (style === 'tee') {
      mesh(new THREE.TorusGeometry(0.07, 0.01, 6, 20).rotateX(Math.PI / 2).scale(1, 1, 0.9), M.trim, this.torso, 0, 0.545, 0.004); // crew neck
      if (!fem) mesh(new THREE.BoxGeometry(0.05, 0.05, 0.004), M.trim, this.torso, 0.08, 0.38, front - 0.006); // chest pocket
    }
    mesh(new THREE.TorusGeometry(0.152 * (fem ? waist : hipW), 0.018, 6, 28).rotateX(Math.PI / 2).scale(wide, 1, fem ? 0.72 : 0.69), M.top, this.torso, 0, 0.01, 0); // hem
    // neck and head
    this.torso.add(this.neck); this.neck.position.y = 0.56;
    mesh(lathe([[0.058, -0.04], [0.054, 0.04], [0.05, 0.1]], fem ? 0.88 : heavy ? 1.12 : 1, 0.95, 14), M.skin, this.neck);
    this.neck.add(this.head); this.head.position.y = 0.17;
    const hg = headGeo(); if (fem) hg.scale(0.95, 0.97, 0.96); else if (heavy) hg.scale(1.05, 1, 1.02);
    mesh(hg, M.skin, this.head);
    this.setHair(hs, !!look.beard);
    for (const s of [1, -1]) {
      mesh(ball(0.026, 0.45, 1, 0.75, 10, 8), M.skin, this.head, 0.108 * s, 0.0, -0.005); // ears
      mesh(ball(0.0125, 1.15, 0.7, 0.5, 12, 10), M.white, this.head, 0.035 * s, 0.022, 0.097);
      mesh(ball(0.0072, 1, 1, 0.5, 10, 8), M.iris, this.head, 0.035 * s, 0.022, 0.1025);
      mesh(ball(0.0035, 1, 1, 0.5, 6, 5), M.eye, this.head, 0.035 * s, 0.022, 0.106); // pupil
      // upper lid: skin shell over the top of the eye, and a lash line
      mesh(new THREE.SphereGeometry(0.0145, 12, 6, 0, Math.PI * 2, 0, Math.PI * 0.42).rotateX(0.5).scale(1.15, 0.75, 0.62), M.skin, this.head, 0.035 * s, 0.024, 0.097);
      mesh(new THREE.TorusGeometry(0.0135, 0.0018, 4, 12, Math.PI).rotateZ(0).scale(1.1, 0.55, 1), M.eye, this.head, 0.035 * s, 0.022, 0.1028);
      // arched brow
      mesh(new THREE.TorusGeometry(0.022, fem ? 0.0028 : 0.0042, 5, 10, Math.PI * 0.7).rotateZ(Math.PI * 0.15).scale(1, 0.45, 1).rotateY(-0.25 * s), M.hair, this.head, 0.038 * s, 0.036, 0.103);
    }
    mesh(noseGeo(), M.skin, this.head, 0, -0.008, 0.108);
    // lips: fuller lower lip, thinner upper lip, a dark line between
    mesh(new THREE.CapsuleGeometry(0.0055, 0.028, 3, 8).rotateZ(Math.PI / 2).scale(1, 0.9, 0.6), M.lip, this.head, 0, -0.047, 0.1);
    mesh(new THREE.CapsuleGeometry(0.0072, 0.024, 3, 8).rotateZ(Math.PI / 2).scale(1, 0.9, 0.6), M.lip, this.head, 0, -0.058, 0.098);
    mesh(new THREE.BoxGeometry(0.034, 0.0016, 0.004), M.eye, this.head, 0, -0.0525, 0.1025);
    // arms, hands
    for (const [arm, fore, s] of [[this.armL, this.foreL, 1], [this.armR, this.foreR, -1]] as const) {
      this.torso.add(arm); arm.position.set(shoulderX * s, 0.46, 0);
      const aw = heavy ? 1.15 : fem ? 0.86 : 1;
      mesh(ball(0.06 * aw, 1, 0.9, 0.95), M.top, arm, -0.012 * s, -0.02, 0); // shoulder
      if (longSleeve) mesh(lathe([[0.001, -0.3], [0.048, -0.3], [0.052, -0.24], [0.057, -0.12], [0.058, -0.03], [0.001, -0.01]], aw, aw, 16), M.top, arm);
      else {
        mesh(lathe([[0.001, -0.15], [0.06, -0.15], [0.062, -0.1], [0.062, -0.03], [0.001, -0.01]], aw, aw, 16), M.top, arm); // short sleeve
        mesh(lathe([[0.001, -0.3], [0.044, -0.3], [0.048, -0.24], [0.052, -0.12], [0.001, -0.1]], aw, aw, 16), M.skin, arm);
      }
      arm.add(fore); fore.position.y = -0.29;
      mesh(lathe([[0.001, -0.25], [0.032, -0.25], [0.038, -0.19], [0.047, -0.08], [0.046, -0.01], [0.001, 0.0]], 1.05 * aw, 0.9 * aw, 16), M.skin, fore);
      if (style === 'jacket') mesh(new THREE.TorusGeometry(0.047, 0.012, 6, 16).rotateX(Math.PI / 2), M.top, fore, 0, -0.17, 0); // pushed-up cuff
      else if (longSleeve) { // sleeve down to the wrist
        mesh(lathe([[0.001, -0.23], [0.042, -0.23], [0.046, -0.19], [0.053, -0.08], [0.052, -0.01], [0.001, 0.0]], 1.05 * aw, 0.95 * aw, 16), M.top, fore);
        mesh(new THREE.TorusGeometry(0.04, 0.009, 6, 16).rotateX(Math.PI / 2), hoodie ? M.trim : M.top, fore, 0, -0.225, 0);
      }
      if (s > 0 && (style === 'jacket' || style === 'tee')) mesh(new THREE.CylinderGeometry(0.037, 0.037, 0.022, 14), M.trim, fore, 0, -0.215, 0); // watch
      const w = buildHand(fore, M.skin, s, mesh); if (s > 0) this.wristL = w; else this.wristR = w;
    }
    // the weapon mount sits in the closed right fist
    this.wristR.add(this.handR); this.handR.position.copy(MOUNT);
    // legs, trousers / shorts / bare legs under a skirt, shoes
    for (const [leg, shin, s] of [[this.legL, this.shinL, 1], [this.legR, this.shinR, -1]] as const) {
      this.hips.add(leg); leg.position.set((fem ? 0.095 : 0.1) * s * (heavy ? 1.08 : 1), -0.06, 0);
      const lw = heavy ? 1.15 : fem ? 0.92 : 1;
      if (pants === 'shorts') { // shorts over the thigh, bare knee below
        mesh(lathe([[0.001, -0.34], [0.07, -0.34], [0.08, -0.18], [0.093, -0.04], [0.088, 0.02], [0.001, 0.03]], lw * 1.04, lw * 1.04, 18), M.legs, leg);
        mesh(new THREE.TorusGeometry(0.07 * lw * 1.04, 0.009, 6, 16).rotateX(Math.PI / 2), M.legs, leg, 0, -0.335, 0);
        mesh(lathe([[0.001, -0.43], [0.058, -0.43], [0.064, -0.36], [0.068, -0.3], [0.001, -0.28]], lw, lw, 16), M.skin, leg);
      } else mesh(lathe([[0.001, -0.43], [0.06, -0.43], [0.066, -0.34], [0.08, -0.18], [0.09, -0.04], [0.085, 0.02], [0.001, 0.03]], lw, lw, 18), pants === 'skirt' ? M.skin : M.legs, leg);
      if (pants === 'jeans') mesh(new THREE.BoxGeometry(0.004, 0.4, 0.004), M.trim, leg, 0.088 * s * lw, -0.2, 0); // seam
      leg.add(shin); shin.position.y = -0.42;
      mesh(lathe([[0.001, -0.4], [0.058, -0.4], [0.054, -0.3], [0.06, -0.15], [0.064, -0.04], [0.062, 0.02], [0.001, 0.03]], lw, lw * 1.05, 18), legsSkin, shin);
      if (pants === 'jeans') mesh(new THREE.TorusGeometry(0.057, 0.01, 6, 16).rotateX(Math.PI / 2), M.legs, shin, 0, -0.39, 0); // hem
      else mesh(new THREE.TorusGeometry(0.054, 0.012, 6, 16).rotateX(Math.PI / 2), M.lace, shin, 0, -0.38, 0); // sock
      const shoe = new THREE.Group(); shoe.position.set(0, -0.43, 0.035); shin.add(shoe); if (s > 0) this.footL = shoe; else this.footR = shoe;
      const fs = fem ? 0.9 : 1;
      mesh(new THREE.CapsuleGeometry(0.052 * fs, 0.16 * fs, 4, 14).rotateX(Math.PI / 2).scale(1, 0.42, 1), M.sole, shoe, 0, -0.012, 0.005);
      mesh(new THREE.CapsuleGeometry(0.047 * fs, 0.13 * fs, 4, 14).rotateX(Math.PI / 2).scale(1, 0.75, 1), M.shoes, shoe, 0, 0.02, -0.005);
      for (let i = 0; i < 4; i++) mesh(new THREE.BoxGeometry(0.05 * fs, 0.005, 0.008), M.lace, shoe, 0, 0.054 - i * 0.004, (0.06 - i * 0.022) * fs);
    }
    this.torso.add(this.extras);
    for (const k of Avatar.JOINTS) (this as any)[k].name = k;
    this.dress(look);
  }

  /** hair cut and beard (a barber can change them); the meshes hang off the head */
  hairStyle = ''; hasBeard = false;
  setHair(hs: NonNullable<PlayerLook['hairStyle']>, beard: boolean) {
    if (hs === this.hairStyle && beard === this.hasBeard) return;
    this.hairStyle = hs; this.hasBeard = beard;
    for (const c of [...this.head.children]) if (c.userData.hair) this.head.remove(c);
    const M = this.mats; const put = (g: THREE.BufferGeometry, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(g, M.hair); o.position.set(x, y, z); o.castShadow = true; o.userData.hair = true; this.head.add(o); };
    const hair = hairGeo(); if (hs === 'buzz') hair.scale(0.975, 0.96, 0.975); if (hs === 'curly') hair.scale(1.12, 1.12, 1.1); if (hs !== 'bald') put(hair);
    if (hs === 'long') put(longHairGeo());
    if (hs === 'bun') put(new THREE.SphereGeometry(0.052, 12, 10).scale(1, 0.9, 1), 0, 0.1, -0.09);
    if (hs === 'pony') put(new THREE.CapsuleGeometry(0.028, 0.16, 4, 10).rotateX(0.35), 0, -0.03, -0.14);
    if (beard) { put(beardGeo()); put(new THREE.CapsuleGeometry(0.007, 0.04, 3, 8).rotateZ(Math.PI / 2).scale(1, 1.2, 0.7), 0, -0.038, 0.105); }
  }
  dress(look: PlayerLook) {
    this.look = look;
    if (look.hairStyle) this.setHair(look.hairStyle, !!look.beard);
    if (look.hairColor !== undefined) this.mats.hair.color.setHex(look.hairColor);
    this.mats.top.color.setHex(look.top ?? 0x3b5f8a); this.mats.legs.color.setHex(look.legs ?? 0x2a3550); this.mats.shoes.color.setHex(look.shoes ?? 0x222222);
    this.mats.skin.color.setHex(SKINS[(look.skin ?? 1) % SKINS.length]);
    for (const c of [...this.extras.children]) this.extras.remove(c);
    for (const c of [...this.head.children]) if (c.userData.extra) this.head.remove(c);
    const add = (o: THREE.Object3D, p: THREE.Object3D) => { o.userData.extra = true; o.traverse((k) => ((k as THREE.Mesh).castShadow = true)); p.add(o); };
    if (look.hat === 'cap') {
      const g = new THREE.Group(); const mt = new THREE.MeshStandardMaterial({ color: look.hatColor ?? 0x1d2a4a, roughness: 0.8 });
      g.add(new THREE.Mesh(new THREE.SphereGeometry(0.125, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.5), mt)); const b = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.012, 14, 1, false, -Math.PI / 2, Math.PI).scale(1, 1, 1.3), mt); b.position.set(0, 0.0, 0.07); g.add(b);
      g.position.y = 0.04; add(g, this.head);
    } else if (look.hat === 'beanie') {
      const mt = new THREE.MeshStandardMaterial({ color: look.hatColor ?? 0x9a1f2a, roughness: 0.95 });
      const g = new THREE.Mesh(new THREE.SphereGeometry(0.128, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), mt); const pom = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 6), mt); pom.position.y = 0.13; g.add(pom); g.position.y = 0.03; add(g, this.head);
    }
    if (look.face === 'shades') { const g = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.04, 0.02), new THREE.MeshStandardMaterial({ color: 0x111111, metalness: 0.9, roughness: 0.1 })); g.position.set(0, 0.02, 0.11); add(g, this.head); }
    if (look.neck === 'chain') { const g = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.012, 6, 20).rotateX(Math.PI / 2.4), new THREE.MeshStandardMaterial({ color: 0xd4af37, metalness: 1, roughness: 0.25 })); g.position.set(0, 0.44, 0.06); add(g, this.extras); }
    if (look.back === 'backpack') { const g = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.38, 0.14), new THREE.MeshStandardMaterial({ color: 0x2d4a2d, roughness: 0.9 })); g.position.set(0, 0.28, -0.17); add(g, this.extras); }
  }

  /** put a weapon model in the right hand; id picks how it is held (see HOLDS) */
  setWeapon(model: THREE.Object3D | null, id = 'fists') {
    if (this.weaponMesh) this.handR.remove(this.weaponMesh);
    this.weaponMesh = model; if (model) this.handR.add(model);
    this.hold = holdOf(model ? id : 'fists'); this.reloadT = 0;
  }

  setName(name: string) {
    const c = document.createElement('canvas'); c.width = 256; c.height = 64; const x = c.getContext('2d')!;
    x.font = '600 30px system-ui, sans-serif'; x.textAlign = 'center'; x.fillStyle = 'rgba(0,0,0,.45)'; x.fillRect(0, 10, 256, 44); x.fillStyle = '#fff'; x.fillText(name.slice(0, 16), 128, 43);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    if (!this.nameTag) { this.nameTag = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true })); this.nameTag.scale.set(1.2, 0.3, 1); this.nameTag.position.y = 2.15; this.nameTag.renderOrder = 10; this.root.add(this.nameTag); }
    else { (this.nameTag.material as THREE.SpriteMaterial).map = t; }
  }

  // ------------------------------------------------------------------ animation
  // Everything is computed from smoothly blended weights (walk, run, air, crouch, aim...), so states
  // flow into each other: gait from distance travelled with knee and ankle roll, hips that turn toward
  // the direction of travel, arms by two-bone IK onto the gun's own grip points, a recoil spring,
  // reloads, punches, jumps and landings.
  hold: HoldDef = holdOf('fists');
  private phase = 0; private t = Math.random() * 10;
  /** swimming: how far into the front crawl (0 treading water, 1 swimming) and the stroke cycle */
  private swimM = 0; private swimPh = 0;
  /** the crawl's stroke cycle (radians, grows with each stroke): the game splashes as each hand goes in */
  get strokePhase() { return this.swimPh; }
  /** how far into the crawl the body is (0 treading water .. 1 swimming flat out) */
  get swimAmount() { return this.swimM; }
  private W = { hang: 0, hands: 0, walk: 0, run: 0, air: 0, crouch: 0, aim: 0, ik: 0, guard: 0, swing: 0, step: 0 };
  private hipYaw = 0; private lastYaw: number | null = null; private yawRate = 0; private lastSpeed = 0; private accel = 0;
  private wasGrounded = true; private lastVy = 0; private landT = 9; private landAmt = 0;
  private rec = 0; private recV = 0; private hipT = 0; private pumpT = 9; private reloadT = 0; private reloadDur = 1;
  private lastPunch = 0; private punchSide = 1; private guardT = 0;
  private glance = { y: 0, p: 0, ty: 0, tp: 0, next: 3 };

  /** a shot: kick the recoil spring and bring the gun up if it was low */
  fire(kick: number) {
    if (this.hold.hold === 'fists' || this.hold.hold === 'melee') return;
    this.recV += 2.2 + kick * 55; this.hipT = 0.8; if (this.hold.pump) this.pumpT = -0.12;
  }
  /** a reload taking `dur` seconds */
  reload(dur: number) { if (this.hold.hold === 'fists' || this.hold.hold === 'melee') return; this.reloadT = dur; this.reloadDur = Math.max(0.3, dur); }

  private P(o: THREE.Object3D, x: number, y: number, z: number, k: number) { _e.set(x, y, z); _q.setFromEuler(_e); o.quaternion.slerp(_q, k); }

  /** In the water: treading water upright when still (arms sculling, legs eggbeater-kicking), the front
   *  crawl when moving: face down along the surface, arms turning over in turn with the body rolling to
   *  each stroke, and a flutter kick. The figure's root is placed by the caller so the head stays up. */
  private swimPose(dt: number, speed: number) {
    const PI = Math.PI;
    this.swimM += (sstep(0.35, 1.3, speed) - this.swimM) * (1 - Math.exp(-3.5 * dt)); const c = this.swimM;
    this.swimPh += dt * (2.4 + speed * 1.2); const ph = this.swimPh, tr = this.t * 3.4;
    const k = 1 - Math.exp(-14 * dt), kf = 1 - Math.exp(-30 * dt);
    // body: upright -> lying along the surface, rolling to each stroke
    this.P(this.hips, lerp(0.1, 1.4, c), 0, 0, k);
    // bob: treading water rises and sinks with the kicks; swimming the body lifts a little with each pull
    const bob = lerp(0.045 * Math.sin(tr * 0.5), 0.03 * Math.abs(Math.sin(ph)), c);
    this.hips.position.set(0, lerp(0.95, 1.16, c) + bob, lerp(0, -0.3, c));
    this.P(this.torso, lerp(0.06, 0, c), 0.38 * Math.sin(ph) * c, 0, k);
    this.P(this.neck, lerp(0, -0.8, c), 0.3 * Math.max(0, Math.sin(ph)) * c, 0, k); // breathe to the side every other stroke
    this.P(this.head, lerp(0.05, -0.4, c), 0, 0, k);
    // arms
    const crawl = (off: number) => {
      const a = (((ph + off) % (2 * PI)) + 2 * PI) % (2 * PI); // 0 reaching forward, pi at the hip, 3pi/2 over the water
      return [-PI + a, a > PI ? -1.25 * Math.sin(a - PI) - 0.2 : -0.3];
    };
    const [cL, fCL] = crawl(0), [cR, fCR] = crawl(PI);
    const sc = Math.sin(tr);
    const tread = c < 0.5;
    this.P(this.armL, tread ? -0.35 + 0.15 * sc : cL, 0, tread ? 1.05 + 0.3 * sc : 0.12, tread ? k : kf);
    this.P(this.armR, tread ? -0.35 - 0.15 * sc : cR, 0, tread ? -1.05 - 0.3 * sc : -0.12, tread ? k : kf);
    this.P(this.foreL, tread ? -0.55 : fCL, 0, 0, tread ? k : kf); this.P(this.foreR, tread ? -0.55 : fCR, 0, 0, tread ? k : kf);
    this.P(this.wristL, tread ? 0.3 * sc : 0, 0, 0, k); this.P(this.wristR, tread ? -0.3 * sc : 0, 0, 0, k);
    // legs: eggbeater when treading, flutter kick when swimming
    const kick = ph * 3;
    this.P(this.legL, lerp(-0.6 + 0.3 * Math.sin(tr), 0.2 * Math.sin(kick), c), 0, lerp(0.3, 0.04, c), kf);
    this.P(this.legR, lerp(-0.6 + 0.3 * Math.sin(tr + PI), 0.2 * Math.sin(kick + PI), c), 0, lerp(-0.3, -0.04, c), kf);
    this.P(this.shinL, lerp(1.15 + 0.35 * Math.sin(tr + 1.2), 0.15 + 0.2 * Math.max(0, Math.sin(kick + 0.7)), c), 0, 0, kf);
    this.P(this.shinR, lerp(1.15 + 0.35 * Math.sin(tr + 1.2 + PI), 0.15 + 0.2 * Math.max(0, Math.sin(kick + 0.7 + PI)), c), 0, 0, kf);
    this.P(this.footL, lerp(0.5, 1.0, c), 0, 0, k); this.P(this.footR, lerp(0.5, 1.0, c), 0, 0, k);
  }
  /** speed in m/s; vel (world, optional) lets the legs strafe and backpedal; vy for jumps and landings.
   *  pitch is where the player aims, positive up. */
  animate(dt: number, speed: number, s: { grounded: boolean; aiming: boolean; pitch: number; seated?: boolean; crouch?: boolean; punch?: number; vel?: THREE.Vector3; vy?: number; hang?: boolean; hands?: boolean; bike?: boolean; swim?: boolean }) {
    dt = Math.min(Math.max(dt, 1e-4), 0.1); this.t += dt;
    const k = 1 - Math.exp(-24 * dt), W = this.W, PI = Math.PI;
    const yaw = this.root.rotation.y; if (this.lastYaw === null) this.lastYaw = yaw;
    const dyaw = Math.atan2(Math.sin(yaw - this.lastYaw), Math.cos(yaw - this.lastYaw)); this.lastYaw = yaw;
    this.yawRate += (dyaw / dt - this.yawRate) * (1 - Math.exp(-10 * dt));
    this.recV += (-260 * this.rec - 26 * this.recV) * dt; this.rec += this.recV * dt; // recoil spring
    this.hipT -= dt; this.pumpT += dt; if (this.reloadT > 0) this.reloadT -= dt;

    if (s.seated && s.bike) {
      // astride a sport bike: tucked over the tank, knees gripping it, feet on the pegs, hands on the clip-ons
      this.P(this.hips, 0, 0, 0, k); this.hips.position.set(0, 0.55, 0);
      this.P(this.legL, -0.85, 0, 0.22, k); this.P(this.legR, -0.85, 0, -0.22, k); this.P(this.shinL, 1.75, 0, 0, k); this.P(this.shinR, 1.75, 0, 0, k);
      this.P(this.footL, -0.35, 0, 0, k); this.P(this.footR, -0.35, 0, 0, k);
      this.P(this.torso, 0.62, 0, 0, k); this.P(this.neck, -0.45, 0, 0, k); this.P(this.head, -0.15, 0, 0, k);
      this.P(this.armL, -1.25, 0, 0.18, k); this.P(this.armR, -1.25, 0, -0.18, k); this.P(this.foreL, -0.55, 0, 0, k); this.P(this.foreR, -0.55, 0, 0, k);
      this.P(this.wristL, 0.2, 0, 0, k); this.P(this.wristR, 0.2, 0, 0, k); return;
    }
    if (s.swim) { this.swimPose(dt, speed); return; }
    if (s.seated) {
      this.P(this.hips, 0, 0, 0, k); this.hips.position.set(0, 0.55, 0);
      this.P(this.legL, -1.45, 0, 0.05, k); this.P(this.legR, -1.45, 0, -0.05, k); this.P(this.shinL, 1.45, 0, 0, k); this.P(this.shinR, 1.45, 0, 0, k);
      this.P(this.footL, 0.1, 0, 0, k); this.P(this.footR, 0.1, 0, 0, k);
      this.P(this.armL, -0.9, 0, 0.1, k); this.P(this.armR, -0.9, 0, -0.1, k); this.P(this.foreL, -0.5, 0, 0, k); this.P(this.foreR, -0.5, 0, 0, k);
      this.P(this.wristL, 0, 0, 0, k); this.P(this.wristR, 0, 0, 0, k);
      this.P(this.torso, 0.05, 0, 0, k); this.P(this.neck, 0, 0, 0, k); this.P(this.head, 0, 0, 0, k); return;
    }

    // ---- blend weights
    const v = speed, grounded = s.grounded;
    const f6 = 1 - Math.exp(-6 * dt), f12 = 1 - Math.exp(-12 * dt);
    W.walk += (sstep(0.12, 1.2, v) - W.walk) * f12;
    W.run += (sstep(2.6, 6.4, v) - W.run) * f6;
    W.hang += ((s.hang ? 1 : 0) - W.hang) * (1 - Math.exp(-6 * dt));
    W.hands += ((s.hands ? 1 : 0) - W.hands) * (1 - Math.exp(-9 * dt));
    W.air += ((grounded ? 0 : 1) - W.air) * (1 - Math.exp(-(grounded ? 16 : 9) * dt));
    W.crouch += ((s.crouch ? 1 : 0) - W.crouch) * (1 - Math.exp(-9 * dt));
    this.accel += ((v - this.lastSpeed) / dt - this.accel) * (1 - Math.exp(-5 * dt)); this.lastSpeed = v;
    W.step += (sstep(0.9, 2.6, Math.abs(this.yawRate)) * (1 - W.walk) - W.step) * f12; // stepping round on the spot
    const g = Math.max(W.walk, W.step * 0.45), idle = 1 - W.walk;

    // direction of travel relative to facing: hips turn toward it, backpedal runs the cycle backwards
    let lx = 0, lz = v;
    if (s.vel) { const c = Math.cos(yaw), sn = Math.sin(yaw); lx = s.vel.x * c - s.vel.z * sn; lz = s.vel.x * sn + s.vel.z * c; }
    let mAng = v > 0.3 ? Math.atan2(lx, lz) : 0, dir = 1;
    if (Math.abs(mAng) > 1.95) { dir = -1; mAng = Math.atan2(Math.sin(mAng - PI), Math.cos(mAng - PI)); }
    this.hipYaw += (clamp(mAng, -1.05, 1.05) * W.walk - this.hipYaw) * f12;
    if (grounded) this.phase += dir * (2 * PI * v * dt) / (1.2 + v * 0.32) + W.step * dt * 7.5;
    const ph = this.phase;

    // landings
    if (grounded && !this.wasGrounded && this.lastVy < -2.5) { this.landT = 0; this.landAmt = clamp((-this.lastVy - 2) / 9, 0.25, 1); }
    if (!grounded) this.lastVy = s.vy ?? 0;
    this.wasGrounded = grounded; this.landT += dt;
    const land = this.landAmt * (this.landT < 0.07 ? this.landT / 0.07 : Math.exp(-(this.landT - 0.07) * 7));

    // ---- legs
    const A = (0.3 + 0.42 * W.run) * g * (1 - 0.35 * W.crouch);
    const leg = (p: number, idleBend: number) => {
      let th = -A * Math.cos(p) - 0.1 * W.run * g;
      let kn = (0.1 + 0.22 * W.run) * Math.max(0, Math.sin(p)) * g + (0.5 + 1.35 * W.run) * Math.pow(Math.max(0, -Math.sin(p + 0.35)), 1.3) * g + idleBend * idle;
      th += -0.9 * W.crouch; kn += 1.45 * W.crouch;
      th -= 0.5 * land; kn += 1.0 * land;
      let ft = -(th + kn) * (0.6 + 0.4 * Math.max(0, Math.sin(p)) + 0.4 * idle * (1 - g)) + g * (0.45 + 0.35 * W.run) * Math.pow(Math.max(0, Math.cos(p - (PI - 0.35))), 6) - 0.25 * W.walk * (1 - W.run) * Math.pow(Math.max(0, Math.cos(p + 0.3)), 8);
      return [th, kn, ft];
    };
    const shift = Math.sin(this.t * 0.45);
    let [tL, kL, fL] = leg(ph, 0.05 + 0.06 * shift), [tR, kR, fR] = leg(ph + PI, 0.05 - 0.06 * shift);
    if (W.air > 0.001) { // jump: lead leg tucked while rising, legs reach for the ground while falling
      const r = sstep(-3, 3, s.vy ?? 0), lead = Math.cos(ph) >= 0;
      const a1 = [lerp(-0.45, -1.0, r), lerp(0.5, 1.4, r)], a2 = [lerp(-0.1, 0.25, r), lerp(0.3, 0.75, r)];
      const [la, ra] = lead ? [a1, a2] : [a2, a1];
      tL = lerp(tL, la[0], W.air); kL = lerp(kL, la[1], W.air); fL = lerp(fL, 0.3 - 0.3 * r, W.air);
      tR = lerp(tR, ra[0], W.air); kR = lerp(kR, ra[1], W.air); fR = lerp(fR, 0.3 - 0.3 * r, W.air);
    }
    if (W.hang > 0.001) { // hanging in the harness: legs loose, one a little ahead of the other, toes down
      const hg = W.hang, sway = 0.08 * Math.sin(this.t * 1.3);
      tL = lerp(tL, -0.3 + sway, hg); kL = lerp(kL, 0.4, hg); fL = lerp(fL, 0.45, hg);
      tR = lerp(tR, -0.08 - sway, hg); kR = lerp(kR, 0.25, hg); fR = lerp(fR, 0.4, hg);
    }
    const kl = 1 - Math.exp(-40 * dt); // legs follow the gait closely
    this.P(this.legL, tL, 0, 0.03 + 0.02 * W.walk, kl); this.P(this.legR, tR, 0, -0.03 - 0.02 * W.walk, kl);
    this.P(this.shinL, kL, 0, 0, kl); this.P(this.shinR, kR, 0, 0, kl);
    this.P(this.footL, fL, 0, 0, kl); this.P(this.footR, fR, 0, 0, kl);
    // pelvis: height from the planted leg, so the body bobs with every step; sways and turns with the stride
    const ext = (a: number, b: number) => 0.06 + 0.42 * Math.cos(a) + 0.47 * Math.cos(a + b);
    const hy = Math.max(ext(this.legL.rotation.x, this.shinL.rotation.x), ext(this.legR.rotation.x, this.shinR.rotation.x));
    this.hips.position.y = lerp(hy, 0.97, W.air) + 0.03 * W.run * W.walk * Math.max(0, -Math.cos(2 * ph));
    this.hips.position.x = 0.018 * shift * idle;
    const lean = -clamp(this.yawRate * v * 0.028, -0.3, 0.3);
    const hipOsc = -0.12 * g * Math.cos(ph) * (1 - 0.5 * W.run);
    this.P(this.hips, 0, this.hipYaw + hipOsc, lean + 0.03 * shift * idle + 0.035 * Math.sin(ph) * g, k);

    // ---- what the hands are doing
    const H = this.hold.hold, gun = H === 'pistol' || H === 'rifle' || H === 'shoulder' || H === 'hip', twoHand = gun && H !== 'pistol';
    const reloading = this.reloadT > 0, rp = reloading ? clamp(1 - this.reloadT / this.reloadDur, 0, 1) : 0;
    const aimWant = gun && (s.aiming || this.hipT > 0);
    W.aim += ((aimWant ? 1 : 0) - W.aim) * (1 - Math.exp(-(aimWant ? 15 : 6) * dt));
    W.ik += ((twoHand ? 1 : 0) - W.ik) * (1 - Math.exp(-10 * dt));
    if (s.punch && s.punch > this.lastPunch + 0.01) { this.punchSide = -this.punchSide; this.guardT = 1.4; }
    this.lastPunch = s.punch ?? 0; this.guardT -= dt;
    const punchP = s.punch && s.punch > 0 ? clamp(1 - s.punch / 0.3, 0, 1) : 1;
    W.guard += ((H === 'fists' && this.guardT > 0 ? 1 : 0) - W.guard) * (1 - Math.exp(-12 * dt));
    W.swing += ((H === 'melee' && punchP < 1 ? 1 : 0) - W.swing) * (1 - Math.exp(-20 * dt));
    const ext1 = punchP < 0.12 ? -0.3 * punchP / 0.12 : punchP < 0.42 ? lerp(-0.3, 1, sstep(0.12, 0.42, punchP)) : 1 - sstep(0.42, 1, punchP);
    const punchExt = H === 'fists' && s.punch && s.punch > 0 ? ext1 : 0;
    const aimP = clamp(s.pitch, -1.2, 1.3);

    // ---- torso and head
    let twist = 0;
    if (twoHand && H !== 'hip') twist = -0.22 * W.aim;
    twist += 0.5 * punchExt * this.punchSide * -1;
    if (W.swing > 0.01) twist += W.swing * keys(punchP, [0, 0, 0.3, -0.55, 0.6, 0.7, 1, 0]);
    const tYaw = -this.hipYaw - hipOsc * 1.4 * (1 - 0.7 * W.aim) + twist;
    const tLean = 0.03 + 0.26 * W.run * W.walk + clamp(this.accel * 0.02, -0.08, 0.12) + 0.3 * W.crouch + 0.35 * land + 0.012 * Math.sin(this.t * 1.7) * idle
      - aimP * 0.22 * W.aim + (W.air * (0.08 - 0.18 * sstep(-3, 3, s.vy ?? 0))) + 0.12 * W.guard;
    this.P(this.torso, tLean, tYaw, -lean * 0.5 - 0.02 * shift * idle, k);
    // glances around while standing still
    this.glance.next -= dt;
    if (this.glance.next <= 0) { this.glance.next = 2.5 + Math.random() * 4; const look = Math.random() < 0.6; this.glance.ty = look ? (Math.random() - 0.5) * 1.1 : 0; this.glance.tp = look ? (Math.random() - 0.5) * 0.25 : 0; }
    const gk = 1 - Math.exp(-4 * dt), calm = idle * (1 - W.aim) * (1 - W.guard);
    this.glance.y += (this.glance.ty * calm - this.glance.y) * gk; this.glance.p += (this.glance.tp * calm - this.glance.p) * gk;
    const hYaw = this.glance.y - (this.hipYaw + hipOsc + tYaw) * 0.85;
    const sight = (H === 'rifle' ? 1 : 0) * W.aim;
    this.P(this.neck, -tLean * 0.25 + 0.22 * sight, hYaw * 0.35, 0, k);
    this.P(this.head, -aimP * (0.45 + 0.3 * W.aim) - tLean * 0.45 + this.glance.p - 0.12 * sight, hYaw * 0.65, (H === 'rifle' ? 0.14 : 0.04) * W.aim + lean * 0.3, k);

    // ---- arms: natural swing (FK)
    const sw = (0.3 * W.walk + 0.62 * W.run) * g * (1 - 0.5 * W.crouch), c = Math.cos(ph);
    const elb = 0.16 + 0.1 * W.walk + 1.15 * W.run * W.walk;
    const airUp = W.air * (0.5 - 0.3 * sstep(-3, 3, s.vy ?? 0));
    const breathe = 0.012 * Math.sin(this.t * 1.7) * idle;
    let aLx = sw * c - 0.12 * W.run - 0.3 * W.crouch - 0.45 * land, aRx = -sw * c - 0.12 * W.run - 0.3 * W.crouch - 0.45 * land;
    let fLx = -elb - 0.3 * W.run * Math.max(0, -c) - 0.4 * W.crouch, fRx = -elb - 0.3 * W.run * Math.max(0, c) - 0.4 * W.crouch;
    let wRx = 0.1, aRz = -0.07 - 0.06 * W.run - airUp - breathe;
    if (H === 'pistol') { aRx = aRx * 0.5 + 0.05; fRx = -0.35; wRx = -0.75; } // pistol down at the side, pointing ahead of the feet
    if (H === 'melee') { wRx = -0.45; }
    if (W.swing > 0.01) { // bat swing: wind up over the shoulder, swing through, follow through
      const q = punchP, sw2 = W.swing;
      aRx = lerp(aRx, keys(q, [0, -0.3, 0.3, -2.5, 0.6, -1.35, 1, -0.4]), sw2); fRx = lerp(fRx, keys(q, [0, -0.4, 0.3, -1.7, 0.6, -0.15, 1, -0.4]), sw2);
      aRz = lerp(aRz, keys(q, [0, -0.1, 0.3, -0.75, 0.6, 0.8, 1, 0.1]), sw2); wRx = lerp(wRx, keys(q, [0, -0.4, 0.3, -0.6, 0.6, -0.1, 1, -0.4]), sw2);
    }
    let aLz = 0.07 + 0.06 * W.run + airUp + breathe;
    if (W.hang > 0.001) { // both hands up on the steering toggles
      const hg = W.hang; aLx = lerp(aLx, -2.75, hg); aRx = lerp(aRx, -2.75, hg); fLx = lerp(fLx, -0.3, hg); fRx = lerp(fRx, -0.3, hg); aLz = lerp(aLz, 0.28, hg); aRz = lerp(aRz, -0.28, hg);
    }
    let fLz = 0, fRz = 0;
    if (W.hands > 0.001) { // hands up: elbows out at shoulder height, palms forward by the head, a little shaky
      const hd = W.hands, sh = 0.04 * Math.sin(this.t * 23);
      aLx = lerp(aLx, -0.3, hd); aRx = lerp(aRx, -0.3, hd); aLz = lerp(aLz, 1.3 + sh, hd); aRz = lerp(aRz, -1.3 - sh, hd);
      fLx = lerp(fLx, -0.25, hd); fRx = lerp(fRx, -0.25, hd); fLz = 1.75 * hd; fRz = -1.75 * hd;
    }
    this.P(this.armL, aLx, 0, aLz, k); this.P(this.foreL, fLx, 0, fLz, k); this.P(this.wristL, 0.12, 0, 0, k);
    this.P(this.armR, aRx, W.swing * -0.3, aRz, k); this.P(this.foreR, fRx, 0, fRz, k); this.P(this.wristR, wRx, 0, 0, k);

    // ---- arms: IK onto the gun, the guard, or the bat
    const ikR = (gun ? (twoHand ? W.ik : W.aim) : W.guard) * (1 - W.hang) * (1 - W.hands);
    const ikL = (gun ? (twoHand ? W.ik : W.aim) : Math.max(W.guard, W.swing)) * (1 - W.hang) * (1 - W.hands);
    if (ikR < 0.002 && ikL < 0.002) return;
    const root = this.root; root.updateWorldMatrix(true, false); this.torso.updateWorldMatrix(true, false);
    const Qr = root.getWorldQuaternion(_qr);
    const tw = (x: number, y: number, z: number, out: THREE.Vector3) => this.torso.localToWorld(out.set(x, y, z));
    const dirW = (x: number, y: number, z: number, out: THREE.Vector3) => out.set(x, y, z).applyQuaternion(Qr).normalize();

    if (gun) {
      const h = this.hold;
      // gun orientation: low ready (two-handed guns point down across the body) blended to the aim
      const Qaim = _qa.copy(Qr).multiply(_q.setFromAxisAngle(AX, -(aimP + this.rec)));
      const Qready = _qb.copy(Qr).multiply(_q.setFromEuler(_e.set(H === 'shoulder' ? -0.5 : 0.62, H === 'shoulder' ? 0 : H === 'hip' ? 0.25 : 0.55, 0, 'YXZ')));
      const Qg = twoHand ? Qready.slerp(Qaim, W.aim) : Qaim;
      const rl = reloading ? sstep(0, 0.15, rp) * (1 - sstep(0.85, 1, rp)) : 0;
      if (rl > 0) Qg.multiply(_q.setFromEuler(_e.set(0.35 * rl, 0, (H === 'pistol' ? 0.2 : 0.55) * rl)));
      // where the gun sits
      const O = _o; // model origin, world
      if (H === 'rifle' || H === 'shoulder') {
        const a1 = H === 'rifle' ? [-0.125, 0.5, 0.07] : [-0.17, 0.585, 0.03], a0 = H === 'rifle' ? [-0.15, 0.28, 0.14] : [-0.17, 0.56, -0.02];
        const m = W.aim; tw(lerp(a0[0], a1[0], m), lerp(a0[1], a1[1], m), lerp(a0[2], a1[2], m), O);
        const b = h.butt ?? [0, 0, -0.3]; O.sub(_v.set(b[0], b[1], b[2]).applyQuaternion(Qg));
        O.addScaledVector(_v.set(0, 0, 1).applyQuaternion(Qg), -this.rec * 0.35);
      } else if (H === 'hip') {
        tw(-0.17, 0.05 + 0.08 * W.aim, 0.3, O); O.sub(_v.set(h.grip[0], h.grip[1], h.grip[2]).applyQuaternion(Qg));
      } else { // pistol: both arms out in front, gun at eye line
        tw(-0.035, 0.42, 0.0, O); O.add(_v.set(0.02, 0.1, 0.5 - this.rec * 0.5).applyQuaternion(_q.copy(Qr).multiply(_q2.setFromAxisAngle(AX, -aimP))));
        O.sub(_v.set(h.grip[0], h.grip[1], h.grip[2]).applyQuaternion(Qg));
      }
      const gripW = _g1.set(h.grip[0], h.grip[1], h.grip[2]).applyQuaternion(Qg).add(O);
      const QwR = _qw.copy(Qg).multiply(GRIP_INV);
      const wristR = _w1.copy(MOUNT).applyQuaternion(QwR); wristR.subVectors(gripW, wristR);
      this.ik(this.armR, this.foreR, this.wristR, wristR, dirW(-0.9, -0.7, -0.25, _p1), ikR, QwR);
      // left hand: support grip, pump, or the reload
      const D = _d.set(0, 0, 1).applyQuaternion(Qg), U = _u.set(0, 1, 0).applyQuaternion(Qg), Rt = _r.set(-1, 0, 0).applyQuaternion(Qg);
      let supW: THREE.Vector3, QwL: THREE.Quaternion;
      if (h.support) {
        const pump = this.pumpT >= 0 && this.pumpT < 0.45 ? Math.sin(PI * this.pumpT / 0.45) : 0;
        supW = _g2.set(h.support[0], h.support[1], h.support[2] - 0.085 * pump).applyQuaternion(Qg).add(O);
        if (H === 'hip') QwL = _ql.copy(QwR);
        else QwL = basisQ(_d2.copy(D).negate(), _u2.copy(U).multiplyScalar(0.8).addScaledVector(Rt, 0.6).negate(), _ql);
      } else { // pistol: left hand cups the right
        supW = _g2.copy(gripW).addScaledVector(Rt, -0.045).addScaledVector(U, -0.035).addScaledVector(D, -0.01);
        QwL = basisQ(_d2.copy(D).negate(), _u2.copy(Rt).multiplyScalar(0.9).addScaledVector(U, -0.3).negate(), _ql);
      }
      if (reloading) { // out to the belt for a fresh magazine, into the magazine well, then back to the grip
        const mag = _m1.set(0, -0.12, h.grip[2] + 0.09).applyQuaternion(Qg).add(O);
        const belt = tw(0.1, -0.02, 0.14, _m2);
        const pts = [supW, mag, belt, belt, mag, mag, supW], ts = [0, 0.15, 0.35, 0.45, 0.65, 0.8, 0.95];
        let i = 0; while (i < ts.length - 2 && rp > ts[i + 1]) i++;
        supW = _g3.lerpVectors(pts[i], pts[i + 1], sstep(ts[i], ts[i + 1], rp));
      }
      const wristL = _w2.copy(MOUNT).applyQuaternion(QwL); wristL.subVectors(supW, wristL);
      this.ik(this.armL, this.foreL, this.wristL, wristL, dirW(0.35, -1, -0.1, _p2), ikL, QwL);
      return;
    }
    if (H === 'fists' && W.guard > 0.002) { // boxing guard, punches extend and corkscrew
      const side = this.punchSide; // +1: left hand punches, -1: right
      for (const s2 of [1, -1]) {
        const e = s2 === side ? Math.max(0, punchExt) : -0.15 * Math.max(0, punchExt);
        const gx = 0.12 * s2, gy = 0.37, gz = 0.27;
        const tgt = tw(lerp(gx, 0.03 * s2, e), lerp(gy, 0.4, e), lerp(gz, 0.66, e), s2 > 0 ? _w2 : _w1);
        const Qf = _qf.copy(Qr).multiply(_q.setFromAxisAngle(AX, -PI / 2)).multiply(_q2.setFromAxisAngle(AY, (s2 > 0 ? PI / 2 : -PI / 2) * (1 - e)));
        tgt.sub(_v.set(0, -0.06, 0).applyQuaternion(Qf));
        if (s2 > 0) this.ik(this.armL, this.foreL, this.wristL, tgt, dirW(0.5, -1, -0.3, _p2), W.guard, Qf);
        else this.ik(this.armR, this.foreR, this.wristR, tgt, dirW(-0.5, -1, -0.3, _p1), W.guard, Qf);
      }
      return;
    }
    if (H === 'melee' && W.swing > 0.002 && this.weaponMesh) { // second hand on the bat handle
      this.handR.updateWorldMatrix(true, false);
      const h = this.hold; const sup = this.weaponMesh.localToWorld(_g2.set(h.support![0] - h.grip[0], h.support![1] - h.grip[1], h.support![2] - h.grip[2]));
      const Qh = this.wristR.getWorldQuaternion(_ql);
      const tgt = _w2.copy(MOUNT).applyQuaternion(Qh); tgt.subVectors(sup, tgt);
      this.ik(this.armL, this.foreL, this.wristL, tgt, dirW(0.4, -1, -0.2, _p2), W.swing, Qh);
    }
  }

  /** two-bone arm IK: shoulder to wrist target, elbow toward pole; blends by w; optional wrist orientation */
  private ik(arm: THREE.Object3D, fore: THREE.Object3D, wrist: THREE.Object3D, target: THREE.Vector3, pole: THREE.Vector3, w: number, wq?: THREE.Quaternion) {
    if (w < 0.002) return;
    const L1 = 0.29, L2 = 0.27;
    arm.updateWorldMatrix(true, false);
    const S = arm.getWorldPosition(_s);
    const d0 = _t.subVectors(target, S); let d = d0.length(); const u = d0.divideScalar(d || 1);
    d = clamp(d, 0.08, L1 + L2 - 0.003);
    const a1 = Math.acos(clamp((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1));
    const pp = _pp.copy(pole).addScaledVector(u, -pole.dot(u)); if (pp.lengthSq() < 1e-6) pp.set(0, -1, 0); pp.normalize();
    const upper = _up.copy(u).multiplyScalar(Math.cos(a1)).addScaledVector(pp, Math.sin(a1));
    const E = _el.copy(S).addScaledVector(upper, L1);
    const lower = _lo.copy(S).addScaledVector(u, d).sub(E).normalize();
    const y = _by.copy(upper).negate(), z = _bz.copy(lower).addScaledVector(upper, -lower.dot(upper));
    if (z.lengthSq() < 1e-6) z.copy(pp); z.normalize();
    const x = _bx.crossVectors(y, z);
    const qW = _qw2.setFromRotationMatrix(_mat.makeBasis(x, y, z));
    const qP = arm.parent!.getWorldQuaternion(_qp).invert();
    arm.quaternion.slerp(qP.multiply(qW), w);
    const phi = Math.acos(clamp(upper.dot(lower), -1, 1));
    fore.quaternion.slerp(_q.setFromAxisAngle(AX, -phi), w);
    if (wq) { fore.updateWorldMatrix(true, false); const qf = fore.getWorldQuaternion(_qp).invert(); wrist.quaternion.slerp(qf.multiply(wq), w); }
  }
}
