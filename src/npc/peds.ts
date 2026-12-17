// Pedestrians: people walking the pavements, as in Ivaan's version. Each one is the player's procedural
// avatar, baked into a single skinned mesh (one draw call) and animated by the same code as the player.
// They walk along the street graph on the pavement, jump out of the way of fast cars, run from gunfire,
// and fall when they are hit. Knocking one down drops cash, like Ivaan's game.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Avatar } from '../player/avatar';
import { RAPIER, Physics, G, groups } from '../physics/physics';
import type { Vehicle } from '../vehicles/vehicle';
import type { Roads } from './roads';
import { Ragdoll, RagHost } from './ragdoll';

export interface PedHost {
  phys: Physics; scene: THREE.Scene; roads: Roads;
  groundY(x: number, z: number): number;
  insideBuilding(x: number, z: number): boolean;
  /** cars that can run people over: every local car, the player's included */
  cars(): Iterable<Vehicle>;
  playerCar(): Vehicle | null;
  camera: THREE.Camera;
  /** a pedestrian the player knocked down or shot dropped this much cash here */
  onDrop(x: number, y: number, z: number, amount: number): void;
  /** the player's car went close past someone who jumped clear */
  onCloseCall(): void;
  /** the player hit someone (shot, punched or ran over) */
  onHit(killed: boolean): void;
  /** the player held someone up at gunpoint and took their wallet */
  onMug?(at: THREE.Vector3): void;
  /** the player hurt or killed someone (for the wanted level) */
  onCrime?(kind: 'hurt' | 'kill' | 'hurtCop' | 'killCop', at: THREE.Vector3): void;
  /** who police officers go after: null when nobody is wanted */
  copTarget?(): { pos: THREE.Vector3; inCar: boolean; shoot: boolean } | null;
  /** an officer fires at the target; `hit` says whether the shot lands */
  copShoot?(from: THREE.Vector3, to: THREE.Vector3, hit: boolean): void;
  gunModel?(): THREE.Object3D | null;
  /** who gang members shoot at once they are angry */
  gangTarget?(): { pos: THREE.Vector3; inCar: boolean; shoot: boolean } | null;
  /** whether a spot is on a tram track bed, which people keep off */
  onTracks?(x: number, z: number): boolean;
}

const TOPS = [0x3b5f8a, 0x8a2f2f, 0x2f6b45, 0xd8d2c4, 0x23262b, 0x6d4c8a, 0xc98a2e, 0x7d8a96, 0xa8434f, 0x2d4f6b, 0xe0c15a, 0x4b5a3a, 0xf0eee8, 0x9a6a4a];
const LEGS = [0x2a3550, 0x1d2535, 0x3a3a3a, 0x8a7a5a, 0x5a6470, 0x222222, 0x4a3b2c, 0x6b7f99];
const SHOES = [0x222222, 0xf2f0ea, 0x5a3a24, 0x3a3f4a, 0x8a1f1f];
const HAIR = [0x2a1d14, 0x0e0b09, 0x6b4a2b, 0xb8925a, 0x8a8a8a, 0x5a2a14];
const SHOUTS = ['Watch it!', 'Hey!!', 'Are you crazy?!', 'Slow down!', 'Whoa!', 'Jeez!', 'Learn to drive!', 'Unbelievable!'];
const JACKED = ['Hey! My car!', 'Not again!', 'Somebody call 911!', 'Take it, take it!', 'I just washed that!'];
const SCREAMS = ['Run!', 'Help!', 'Aaah!', 'Call the cops!', 'He has a gun!', 'Get down!'];
const GANG_SHOUTS = ['This is our block!', 'Wrong street, pal!', 'Get him!', 'You picked the wrong corner!', 'Light him up!'];
const COP_SHOUTS = ['Police! Freeze!', 'Drop the weapon!', 'Get on the ground!', 'Hands where I can see them!', 'Stop right there!'];
const HANDS = ['Don\'t shoot!', 'Whoa, whoa!', 'Okay, okay!', 'Please, no!', 'I have kids!'];
const MUGGED = ['Take it, just take it!', 'Here, my wallet!', 'That is all I have!', 'Take it and go!'];
const OUCH = ['Ow!', 'Ouch!', 'Hey!', 'What the…'];

interface Variant { geo: THREE.BufferGeometry; boneInv: THREE.Matrix4[]; rig: THREE.Object3D; height: number }

export interface Ped {
  /** part of a street event: not tidied away when far from the player */
  keep?: boolean;
  root: THREE.Group; av: Avatar; sk: THREE.SkinnedMesh; col: RAPIER.Collider;
  pos: THREE.Vector3; vel: THREE.Vector3; yaw: number; spd: number; walk: number;
  edge: number; u: number; dir: 1 | -1; side: 1 | -1; off: number;
  state: 'walk' | 'flee' | 'dive' | 'down' | 'cop' | 'hands' | 'gang';
  /** a gang member at hangout `gang` (0 for everyone else) */
  gang: number; t: number; hp: number; seed: number; cop: boolean; fireT: number; aim: number; losT: number; los: boolean;
  fleeT: number; dive: THREE.Vector3; shoutCD: number; checkT: number; gy: number; gyT: number;
  rag: Ragdoll | null;
  fall: number; fallDir: number; downT: number; spin: number; nearCar: Vehicle | null; nearT: number; stopT: number; rollT: number; drop: number;
  bubble: THREE.Sprite | null; bubbleT: number; blood: THREE.Mesh | null;
  /** held up at gunpoint: how long they have been aimed at, when the gun last pointed at them, whether they already handed over the wallet */
  aimT: number; heldT: number; robbed: boolean;
  /** what they are doing on the pavement: 0 nothing, 1 on a phone call, 2 texting, 3 chatting with `mate` */
  act: number; actT: number; mate: Ped | null; actJ: { o: THREE.Object3D; clean: THREE.Quaternion }[] | null; actOn: boolean; phone: THREE.Mesh | null;
}

const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _f = new THREE.Vector3(), _s = new THREE.Vector3(), _r = new THREE.Vector3();
const _aq = new THREE.Quaternion(), _ae = new THREE.Euler();
const PHONE_GEO = new THREE.BoxGeometry(0.075, 0.15, 0.012);
const PHONE_MAT = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.25, metalness: 0.4, emissive: 0x24384a, emissiveIntensity: 0.35 });
/** arm and head poses for what people do on the pavement (euler offsets on top of the walk animation) */
export const ACT_POSE = {
  call: { armR: [-0.4, 0, -0.6], foreR: [-2.7, 0, 0], head: [0, 0, -0.12], phone: [0.02, -0.08, 0.05, 0.4, 0, 0] },
  text: { armR: [-0.1, 0, 0], foreR: [-1.8, 0, 0.8], armL: [-0.1, -0.3, 0.15], foreL: [-1.8, 0, 0], head: [0.5, 0, 0], neck: [0.2, 0, 0], phone: [0, -0.06, 0.03, -0.4, 1.57, 0] },
};
const PED_MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0 });
const BLOOD_MAT = new THREE.MeshBasicMaterial({ color: 0x4a0606, transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
const BLOOD_GEO = new THREE.CircleGeometry(0.7, 18).rotateX(-Math.PI / 2);
const bubbleTex = new Map<string, THREE.Texture>();
function bubble(text: string) {
  let t = bubbleTex.get(text);
  if (!t) {
    const c = document.createElement('canvas'); c.width = 256; c.height = 64; const x = c.getContext('2d')!;
    x.font = '700 30px system-ui, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.lineWidth = 6; x.strokeStyle = 'rgba(0,0,0,.75)'; x.strokeText(text, 128, 34); x.fillStyle = '#fff'; x.fillText(text, 128, 34);
    t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; bubbleTex.set(text, t);
  }
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthWrite: false, transparent: true })); s.scale.set(1.6, 0.4, 1); s.renderOrder = 5; return s;
}
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];
const R = (a: number, b: number) => a + Math.random() * (b - a);
const angDiff = (a: number, b: number) => { let d = a - b; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; };

/** Bake an avatar's meshes into one skinned geometry whose bones are the avatar's joints. */
function bake(look: any, hair: number, scale: number): Variant {
  const a = new Avatar(look); a.mats.hair.color.setHex(hair);
  const root = a.root; root.scale.setScalar(1); root.updateMatrixWorld(true);
  const bones: THREE.Object3D[] = []; const index = new Map<THREE.Object3D, number>();
  const underMesh = (o: THREE.Object3D) => { for (let q: THREE.Object3D | null = o; q; q = q.parent) if ((q as THREE.Mesh).isMesh || (q as THREE.Sprite).isSprite) return true; return false; };
  root.traverse((o) => { if (!underMesh(o)) { index.set(o, bones.length); bones.push(o); } });
  const parts: THREE.BufferGeometry[] = [];
  root.traverse((o) => {
    const m = o as THREE.Mesh; if (!m.isMesh) return;
    let b: THREE.Object3D | null = m.parent; while (b && !index.has(b)) b = b.parent; const bi = b ? index.get(b)! : 0;
    let g = m.geometry.clone(); if (g.index) g = g.toNonIndexed();
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    if (!g.attributes.normal) g.computeVertexNormals();
    g.applyMatrix4(m.matrixWorld);
    const n = g.attributes.position.count; const col = (m.material as THREE.MeshStandardMaterial).color ?? new THREE.Color(0x888888);
    const c = new Float32Array(n * 3), si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { c[i * 3] = col.r; c[i * 3 + 1] = col.g; c[i * 3 + 2] = col.b; si[i * 4] = bi; sw[i * 4] = 1; }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3)); g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
    parts.push(g);
  });
  const geo = mergeGeometries(parts)!; for (const p of parts) p.dispose();
  const boneInv = bones.map((b) => b.matrixWorld.clone().invert());
  // keep only the joints for the rig that each pedestrian copies
  const meshes: THREE.Object3D[] = []; root.traverse((o) => { if (((o as THREE.Mesh).isMesh || (o as THREE.Sprite).isSprite) && !underMesh(o.parent!)) meshes.push(o); });
  for (const m of meshes) { m.removeFromParent(); (m as THREE.Mesh).geometry?.dispose?.(); }
  return { geo, boneInv, rig: root, height: scale };
}

export class Peds {
  /** the activity poses, open for tuning */
  readonly pose = ACT_POSE;
  list: Ped[] = []; private byCollider = new Map<number, Ped>();
  private variants: Variant[] = [];
  max = 36; time = 0; private spawnT = 0;

  constructor(private H: PedHost) {}
  private get edges() { return this.H.roads.edges; }
  private get nodeEdges() { return this.H.roads.nodeEdges; }
  private get grid() { return this.H.roads.grid; }

  /** how many people walk around: scaled by the graphics quality */
  setQuality(q: string) { this.max = q === 'low' ? 24 : q === 'medium' ? 44 : q === 'high' ? 60 : 72; }

  private variant() {
    if (this.variants.length < 16) {
      const look: any = { top: pick(TOPS), legs: pick(LEGS), shoes: pick(SHOES), skin: Math.floor(Math.random() * 5) };
      // a mix of builds and clothes; it's Brookline in winter, so coats and hoodies are common
      const fem = Math.random() < 0.48; look.body = fem ? 1 : Math.random() < 0.18 ? 2 : 0;
      look.style = pick(['coat', 'coat', 'jacket', 'hoodie', 'hoodie', 'tee']);
      look.pants = fem ? pick(['jeans', 'jeans', 'skirt', 'jeans']) : pick(['jeans', 'jeans', 'jeans', 'shorts']);
      look.hairStyle = fem ? pick(['long', 'long', 'bun', 'pony', 'curly', 'short']) : pick(['short', 'short', 'buzz', 'curly', 'bald']);
      if (!fem && Math.random() < 0.3) look.beard = true;
      const r = Math.random(); if (r < 0.18) { look.hat = 'cap'; look.hatColor = pick(TOPS); } else if (r < 0.28) { look.hat = 'beanie'; look.hatColor = pick(TOPS); }
      if (Math.random() < 0.22) look.back = 'backpack'; if (Math.random() < 0.12) look.face = 'shades';
      this.variants.push(bake(look, pick(HAIR), R(0.92, 1.06)));
    }
    return pick(this.variants);
  }

  private at(ei: number, u: number, dir: number, off: number, out: THREE.Vector3) { return this.H.roads.at(ei, u, dir, off, out); }
  private sidewalk(w: number) { return w < 1.6 ? 0 : w + 1.5; } // w is the street's half width

  private spawn(cx: number, cz: number) {
    for (let tries = 0; tries < 12; tries++) {
      const a = Math.random() * Math.PI * 2, r = 16 + 150 * Math.random() ** 1.8; const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r; // more people close by than far away
      const cand = this.grid.get(Math.floor(x / 100) + ',' + Math.floor(z / 100)); if (!cand || !cand.length) continue;
      const ei = pick(cand); const e = this.edges[ei]; if (e.len < 8) continue;
      const dir: 1 | -1 = Math.random() < 0.5 ? 1 : -1, side: 1 | -1 = Math.random() < 0.5 ? 1 : -1; const u = R(2, e.len - 2);
      let off = this.sidewalk(e.hw) * side; this.at(ei, u, dir, off, _v);
      if (this.H.insideBuilding(_v.x, _v.z)) { off = (e.hw + 0.6) * side; this.at(ei, u, dir, off, _v); if (this.H.insideBuilding(_v.x, _v.z)) continue; }
      if (this.H.onTracks?.(_v.x, _v.z)) continue; // the tram reservation in the middle of Beacon Street is no pavement
      const d = Math.hypot(_v.x - cx, _v.z - cz); if (d < 14) continue;
      // don't pop into view right in front of the camera (except while the street first fills up)
      if (d < 70 && this.time > 6) { _w.copy(_v).setY(this.H.groundY(_v.x, _v.z) + 1); const c = _w.project(this.H.camera); if (c.z < 1 && Math.abs(c.x) < 1.1 && Math.abs(c.y) < 1.1) continue; }
      const y = this.H.groundY(_v.x, _v.z); if (!isFinite(y)) continue;
      return this.add(_v.x, y, _v.z, ei, u, dir, Math.sign(off) as 1 | -1 || 1, Math.abs(off));
    }
    return null;
  }

  private add(x: number, y: number, z: number, edge: number, u: number, dir: 1 | -1, side: 1 | -1, off: number, variant?: Variant) {
    const V = variant ?? this.variant();
    const rigRoot = V.rig.clone(true) as THREE.Group; const bones: THREE.Object3D[] = []; rigRoot.traverse((o) => bones.push(o));
    const av = Avatar.rig(rigRoot);
    const sk = new THREE.SkinnedMesh(V.geo, PED_MAT); sk.castShadow = true; sk.receiveShadow = false;
    sk.bind(new THREE.Skeleton(bones as THREE.Bone[], V.boneInv), new THREE.Matrix4()); sk.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 1.4);
    const root = new THREE.Group(); root.add(rigRoot); rigRoot.add(sk); rigRoot.scale.setScalar(V.height); root.position.set(x, y, z); root.rotation.order = 'YXZ';
    this.H.scene.add(root);
    const col = this.H.phys.world.createCollider(RAPIER.ColliderDesc.capsule(0.55, 0.3).setTranslation(x, y + 0.9, z).setCollisionGroups(groups(G.PED, G.WORLD)));
    const p: Ped = { root, av, sk, col, pos: new THREE.Vector3(x, y, z), vel: new THREE.Vector3(), yaw: 0, spd: R(1.15, 1.6), walk: 0, edge, u, dir, side, off,
      state: 'walk', t: 0, hp: 60, seed: Math.random(), fleeT: 0, dive: new THREE.Vector3(), shoutCD: 0, checkT: Math.random() * 0.4, gy: y, gyT: 0,
      rag: null, fall: 0, fallDir: 1, downT: 0, spin: 0, nearCar: null, nearT: 0, stopT: 0, rollT: 0, drop: 0, bubble: null, bubbleT: 0, blood: null, cop: false, fireT: R(0.8, 1.6), aim: 0, losT: 0, los: false, aimT: 0, heldT: 0, robbed: false, gang: 0, act: Math.random() < 0.12 ? 1 : 0, actT: R(8, 30), mate: null, actJ: null, actOn: false, phone: null };
    this.at(edge, u, dir, off * side, _v); p.yaw = this.at(edge, Math.min(this.edges[edge].len, u + 1), dir, off * side, _w); p.yaw = Math.atan2(_w.x - _v.x, _w.z - _v.z) || p.yaw;
    this.byCollider.set(col.handle, p); this.list.push(p); return p;
  }

  private remove(p: Ped) {
    if (p.mate) { p.mate.mate = null; p.mate = null; }
    this.H.scene.remove(p.root); this.byCollider.delete(p.col.handle); this.H.phys.world.removeCollider(p.col, false);
    if (p.blood) this.H.scene.remove(p.blood); if (p.bubble) p.bubble.material.dispose();
    p.sk.skeleton.dispose(); this.list.splice(this.list.indexOf(p), 1);
  }

  /** say something now, even if they spoke a moment ago */
  shout(p: Ped, text: string) { p.shoutCD = 0; this.say(p, text); }
  /** a bag snatching near `at`: picks a walker 25 to 70 m away as the victim and spawns the thief beside them, already running */
  snatch(at: THREE.Vector3) {
    const cands = this.list.filter((p) => p.state === 'walk' && !p.cop && !p.gang && !p.keep && (() => { const d = Math.hypot(p.pos.x - at.x, p.pos.z - at.z); return d > 25 && d < 70; })());
    if (!cands.length) return null; const v = pick(cands);
    const n = this.H.roads.nearest(v.pos.x, v.pos.z); if (!n) return null;
    const t = this.add(v.pos.x + 0.6, v.pos.y, v.pos.z + 0.6, n.edge, n.u, 1, 1, 0);
    const away = _s.set(v.pos.x - at.x, 0, v.pos.z - at.z).normalize();
    t.state = 'flee'; t.fleeT = 90; t.spd = 5.3; t.vel.copy(away); t.yaw = Math.atan2(away.x, away.z); t.keep = true; t.hp = 30;
    v.keep = true; v.stopT = 1e6; v.yaw = Math.atan2(-away.x, -away.z) + Math.PI; this.shout(v, 'Stop, thief!!');
    return { victim: v, thief: t };
  }
  alive(p: Ped) { return this.list.includes(p); }
  /** stop a street event's hold on someone: they go back to normal life (and can be tidied away) */
  release(p: Ped) { p.keep = false; if (p.state === 'walk') p.stopT = 0; else if (p.state === 'flee') p.fleeT = Math.min(p.fleeT, 6); }

  /** a driver dragged out of their car: they land by the door, shout and run off */
  ejected(x: number, z: number, away: THREE.Vector3) {
    const n = this.H.roads.nearest(x, z); const y = this.H.groundY(x, z); if (!n || !isFinite(y)) return null;
    const p = this.add(x, y, z, n.edge, n.u, 1, 1, 0); p.state = 'flee'; p.fleeT = R(8, 12); p.spd = R(4.6, 5.4); p.vel.set(away.x, 0, away.z).normalize();
    this.say(p, pick(JACKED)); return p;
  }

  private copV: Variant | null = null;
  private copVariant() { return (this.copV ??= bake({ top: 0x1b2742, legs: 0x1a2236, shoes: 0x101010, skin: Math.floor(Math.random() * 5), hat: 'cap', hatColor: 0x141c30 }, pick(HAIR), 1.02)); }
  /** a police officer with a drawn pistol, by a cruiser's door */
  spawnCop(x: number, z: number, yaw: number) {
    const y = this.H.groundY(x, z); const n = this.H.roads.nearest(x, z); if (!isFinite(y) || !n) return null;
    const p = this.add(x, y, z, n.edge, n.u, 1, 1, 0, this.copVariant()); p.cop = true; p.state = 'cop'; p.hp = 100; p.spd = R(4.8, 5.4); p.yaw = yaw;
    const g = this.H.gunModel?.(); if (g) p.av.setWeapon(g, 'pistol');
    this.say(p, pick(COP_SHOUTS)); return p;
  }
  private gangV: Variant[] = [];
  private gangVariant() {
    if (this.gangV.length < 3) this.gangV.push(bake({ top: pick([0x4a1a63, 0x2b0f3a, 0x111114]), legs: pick([0x15151a, 0x2a2a30]), shoes: pick([0xf2f0ea, 0x101010]), skin: Math.floor(Math.random() * 5), hat: 'cap', hatColor: 0x5b1f7a }, pick(HAIR), R(0.98, 1.05)));
    return pick(this.gangV);
  }
  /** a gang member hanging out at a corner with a pistol in their belt */
  spawnThug(x: number, z: number, yaw: number, gang: number) {
    const y = this.H.groundY(x, z); const n = this.H.roads.nearest(x, z); if (!isFinite(y) || !n) return null;
    const p = this.add(x, y, z, n.edge, n.u, 1, 1, 0, this.gangVariant()); p.gang = gang; p.state = 'gang'; p.hp = 80; p.spd = R(4.6, 5.3); p.yaw = yaw; p.fireT = R(0.6, 1.4);
    const g = this.H.gunModel?.(); if (g) p.av.setWeapon(g, 'pistol');
    return p;
  }
  gangAlive(gang: number) { let n = 0; for (const p of this.list) if (p.gang === gang && p.state !== 'down') n++; return n; }
  /** the whole crew turns on the player */
  gangAlert(gang: number) { for (const p of this.list) if (p.gang === gang && p.state === 'gang') { p.state = 'cop'; p.fireT = R(0.4, 1.2); if (Math.random() < 0.5) this.say(p, pick(GANG_SHOUTS)); } }
  dismissGang(gang: number) { for (const p of [...this.list]) if (p.gang === gang) this.remove(p); }
  /** officers on foot, for the wanted level's line of sight checks */
  cops() { return this.list.filter((p) => p.cop && p.state !== 'down'); }
  /** the chase is over: officers holster and walk off */
  standDown() { for (const p of this.list) if (p.cop && p.state === 'cop') { p.av.setWeapon(null); this.rejoin(p); } }

  /** a standing person outside the crowd (a taxi fare): animate it with the returned rig */
  figure(text = '') {
    const V = this.variant();
    const rigRoot = V.rig.clone(true) as THREE.Group; const bones: THREE.Object3D[] = []; rigRoot.traverse((o) => bones.push(o));
    const av = Avatar.rig(rigRoot);
    const sk = new THREE.SkinnedMesh(V.geo, PED_MAT); sk.castShadow = true;
    sk.bind(new THREE.Skeleton(bones as THREE.Bone[], V.boneInv), new THREE.Matrix4()); sk.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 1.4);
    const root = new THREE.Group(); root.add(rigRoot); rigRoot.add(sk); rigRoot.scale.setScalar(V.height); root.rotation.order = 'YXZ';
    if (text) { const b = bubble(text); b.position.set(0, 2.15, 0); root.add(b); }
    return { root, av, dispose: () => { root.removeFromParent(); sk.skeleton.dispose(); } };
  }
  /** someone stepping out of a car on the curb: they join the crowd and walk off */
  walkerAt(x: number, z: number) {
    const n = this.H.roads.nearest(x, z); const y = this.H.groundY(x, z); if (!n || !isFinite(y)) return null;
    const e = this.edges[n.edge]; const off = this.sidewalk(e.hw); this.at(n.edge, n.u, 1, 0, _v);
    this.at(n.edge, Math.min(e.len, n.u + 1), 1, 0, _w); const dx = _w.x - _v.x, dz = _w.z - _v.z; // right of travel is (-dz, dx)
    const side: 1 | -1 = (x - _v.x) * -dz + (z - _v.z) * dx >= 0 ? 1 : -1;
    return this.add(x, y, z, n.edge, n.u, 1, side, off);
  }

  /** a seated figure for a traffic car's driver's seat; posed once, no collider */
  driverFigure(cop = false, bike = false) {
    const V = cop ? this.copVariant() : this.variant();
    const rigRoot = V.rig.clone(true) as THREE.Group; const bones: THREE.Object3D[] = []; rigRoot.traverse((o) => bones.push(o));
    const av = Avatar.rig(rigRoot);
    const sk = new THREE.SkinnedMesh(V.geo, PED_MAT); sk.castShadow = false;
    sk.bind(new THREE.Skeleton(bones as THREE.Bone[], V.boneInv), new THREE.Matrix4()); sk.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 1.4);
    const root = new THREE.Group(); root.add(rigRoot); rigRoot.add(sk); rigRoot.scale.setScalar(V.height);
    for (let i = 0; i < 12; i++) av.animate(0.1, 0, { grounded: true, aiming: false, pitch: 0, seated: true, bike });
    return root;
  }

  /** people on their feet, for drivers to brake for */
  *standing() { for (const p of this.list) if (p.state !== 'down') yield p.pos; }

  pedOf(c: RAPIER.Collider) { const p = this.byCollider.get(c.handle); return p && p.state !== 'down' ? p : null; }

  private say(p: Ped, text: string) {
    if (p.shoutCD > 0) return; p.shoutCD = 4;
    if (p.bubble) { p.root.remove(p.bubble); p.bubble.material.dispose(); }
    p.bubble = bubble(text); p.bubble.position.set(0, 2.15, 0); p.root.add(p.bubble); p.bubbleT = 1.6;
  }

  /** gunfire, an explosion or a crash: people nearby run */
  /** the player points a gun: the person in the line of fire puts their hands up, and hands over their wallet if you keep it on them */
  threaten(from: THREE.Vector3, dir: THREE.Vector3, dt: number) {
    let best: Ped | null = null, bd = 16;
    for (const p of this.list) {
      if (p.cop || p.gang || (p.state !== 'walk' && p.state !== 'hands')) continue;
      // the aim line passes through their body: within a hand's width of them sideways, between the knees and the top of the head
      const dx = p.pos.x - from.x, dz = p.pos.z - from.z; const hl = Math.hypot(dir.x, dir.z); if (hl < 0.2) continue;
      const t = (dx * dir.x + dz * dir.z) / (hl * hl); if (t < 0.5 || t > bd) continue;
      const lx = dx - dir.x * t, lz = dz - dir.z * t; if (lx * lx + lz * lz > 0.75 * 0.75) continue;
      const y = from.y + dir.y * t - p.pos.y; if (y < 0.3 || y > 2.1) continue;
      best = p; bd = t;
    }
    if (!best) return null;
    const p = best;
    if (p.state !== 'hands') { p.state = 'hands'; p.aimT = 0; this.say(p, pick(HANDS)); }
    p.heldT = 0; p.dive.set(from.x, 0, from.z); p.aimT += dt;
    if (!p.robbed && p.aimT > 1.6) {
      p.robbed = true; this.say(p, pick(MUGGED));
      const yaw = Math.atan2(from.x - p.pos.x, from.z - p.pos.z);
      this.H.onDrop(p.pos.x + Math.sin(yaw) * 0.8, p.pos.y, p.pos.z + Math.cos(yaw) * 0.8, Math.round(R(25, 140)));
      this.H.onMug?.(p.pos);
    }
    return p.pos;
  }

  panic(at: THREE.Vector3, r: number) {
    for (const p of this.list) { if (p.state === 'down' || p.cop) continue; if (p.gang) { if (p.state === 'gang' && p.pos.distanceToSquared(at) < r * r) this.gangAlert(p.gang); continue; } if (p.pos.distanceToSquared(at) < r * r) { if (p.state !== 'flee' && Math.random() < 0.35) this.say(p, pick(SCREAMS)); p.state = 'flee'; p.fleeT = R(7, 11); p.spd = R(4.6, 5.6); p.vel.set(p.pos.x - at.x, 0, p.pos.z - at.z).normalize(); } }
  }

  /** damage from a bullet, a punch or a blast; `dir` is the way the hit pushes them */
  hurt(p: Ped, dmg: number, dir: THREE.Vector3, byPlayer: boolean, fling = 0) {
    if (p.state === 'down') return;
    p.hp -= dmg; if (byPlayer) { this.H.onHit(p.hp <= 0); if (!p.gang) this.H.onCrime?.(p.cop ? (p.hp <= 0 ? 'killCop' : 'hurtCop') : p.hp <= 0 ? 'kill' : 'hurt', p.pos); }
    if (p.hp <= 0) { this.knockDown(p, dir, fling, byPlayer); return; }
    if (p.gang) { this.gangAlert(p.gang); p.state = 'cop'; p.fireT = Math.min(p.fireT, 0.3); return; }
    if (p.cop) { if (p.state !== 'cop') { p.state = 'cop'; } p.fireT = Math.min(p.fireT, 0.3); return; }
    this.say(p, pick(OUCH)); p.state = 'flee'; p.fleeT = R(8, 12); p.spd = R(4.8, 5.6); p.vel.set(dir.x, 0, dir.z).normalize();
    this.panic(p.pos, 18);
  }

  private knockDown(p: Ped, dir: THREE.Vector3, fling: number, byPlayer: boolean) {
    p.state = 'down'; p.downT = 0; p.fall = 0; p.hp = 0;
    const h = _v.set(dir.x, 0, dir.z); const L = h.length() || 1; h.divideScalar(L);
    // fall away from the hit: backwards if hit from the front
    const fwdX = Math.sin(p.yaw), fwdZ = Math.cos(p.yaw); p.fallDir = h.x * fwdX + h.z * fwdZ > 0 ? 1 : -1;
    p.vel.set(h.x * fling, fling > 4 ? fling * 0.35 : 0, h.z * fling); p.spin = fling > 4 ? R(-3, 3) : 0;
    p.col.setEnabled(false); if (p.bubble) p.bubble.visible = false;
    // go limp: a car throws the legs out from under them, a shot or a punch folds them over backwards
    const car = fling > 4;
    _r.set(h.x * fling, car ? fling * 0.3 + 1 : 0.4, h.z * fling);
    p.rag = new Ragdoll(p.av, p.root, _r, car ? 1.35 : 0.45, car ? 4 : 0);
    this.panic(p.pos, 25);
    if (byPlayer && Math.random() < 0.85) p.drop = Math.round(R(10, 45)); // cash falls out once they land
  }

  /** an explosion: people inside the radius are thrown, people nearby run */
  blast(at: THREE.Vector3, radius: number, dmg: number, byPlayer: boolean) {
    for (const p of [...this.list]) {
      if (p.state === 'down') continue; const d = p.pos.distanceTo(at); if (d > radius * 1.2) continue;
      const k = 1 - d / (radius * 1.2); _w.copy(p.pos).sub(at).setY(0); if (_w.lengthSq() < 1e-4) _w.set(1, 0, 0);
      this.hurt(p, dmg * k, _w, byPlayer, 6 + 10 * k);
    }
    this.panic(at, radius * 4);
  }

  update(dt: number, focus: THREE.Vector3) {
    this.time += dt;
    // keep the street populated around the player, a few new people at a time
    this.spawnT -= dt; let alive = 0; for (const p of this.list) if (p.state !== 'down') alive++;
    if (this.spawnT <= 0 && alive < this.max && this.edges.length) { this.spawnT = 0.1; for (let k = alive < this.max * 0.6 ? 3 : 1; k > 0; k--) this.spawn(focus.x, focus.z); }
    const camPos = this.H.camera.position; const my = this.H.playerCar();
    for (const p of [...this.list]) {
      const dist = Math.hypot(p.pos.x - focus.x, p.pos.z - focus.z);
      if ((dist > 240 && !p.keep) || (p.state === 'down' && (p.downT > 45 || (p.downT > 12 && dist > 90)))) { this.remove(p); continue; }
      p.shoutCD -= dt; p.rollT -= dt; if (p.bubble) { p.bubbleT -= dt; if (p.bubbleT <= 0) { p.root.remove(p.bubble); p.bubble.material.dispose(); p.bubble = null; } }
      if (p.state === 'down') { this.updateDown(p, dt); continue; }
      const far = camPos.distanceToSquared(p.pos) > 70 * 70;
      // cars: get hit or jump clear
      for (const c of this.H.cars()) {
        if (c.dead) continue; const cp = c.pos(); const dx = p.pos.x - cp.x, dz = p.pos.z - cp.z; if (dx * dx + dz * dz > 100) continue;
        const lv = c.body.linvel(); const sp = Math.hypot(lv.x, lv.z); if (sp < 3) continue;
        const yaw = c.yaw(); const fx = Math.cos(yaw), fz = -Math.sin(yaw); // the car's nose is its local +x
        const l = dx * fx + dz * fz, s = dx * -fz + dz * fx; const hl = c.T.L / 2, hw = c.T.W / 2;
        if (Math.abs(l) < hl + 0.25 && Math.abs(s) < hw + 0.3 && Math.abs(p.pos.y - cp.y) < 2.5) {
          // hit
          const dmg = sp * 5.5; _w.set(lv.x, 0, lv.z);
          if (c === my && p.nearCar === c) p.nearCar = null;
          if (p.hp - dmg <= 0) { if (c === my) this.H.onHit(true); this.knockDown(p, _w, Math.min(14, sp * 0.75), c === my); if (c === my) this.say(p, ''); }
          else this.hurt(p, dmg, _w, c === my);
          break;
        }
        // about to be hit: dive out of the way, sideways from the car's path
        const ahead = (lv.x * dx + lv.z * dz) / sp; const lat = Math.abs((lv.x * dz - lv.z * dx) / sp);
        // most people jump clear; some freeze in the headlights
        if (sp > 7 && ahead > -1 && ahead < 3 + sp * 0.35 && lat < hw + 2.2 && p.state !== 'dive' && p.rollT <= 0) {
          p.rollT = 2; if (Math.random() > 0.7) { p.stopT = 1.2; if (p.state === 'walk') this.say(p, pick(SCREAMS)); continue; }
          const sgn = Math.sign(lv.x * dz - lv.z * dx) || 1; p.dive.set(-lv.z / sp * sgn, 0, lv.x / sp * sgn).multiplyScalar(R(6.5, 8.5));
          if (this.H.phys.ray({ x: p.pos.x, y: p.pos.y + 0.8, z: p.pos.z }, _s.copy(p.dive).normalize(), 3, groups(G.PED, G.WORLD))) p.dive.negate();
          p.state = 'dive'; p.t = 0.42; p.yaw = Math.atan2(p.dive.x, p.dive.z);
          if (c === my) { p.nearCar = c; p.nearT = 1.2; this.say(p, pick(SHOUTS)); }
          continue;
        }
      }
      if ((p.state as string) === 'down') continue;
      // a close call pays once the car has gone past and they are still standing
      if (p.nearCar) { p.nearT -= dt; if (p.nearT <= 0) { if (p.nearCar === my) this.H.onCloseCall(); p.nearCar = null; } }

      let speed = 0;
      if (p.state === 'dive') {
        p.t -= dt; const k = Math.max(0, p.t / 0.42); this.move(p, p.dive.x * k * dt, p.dive.z * k * dt); speed = 6 * k;
        if (p.t <= 0) { if (p.cop || p.gang) p.state = 'cop'; else { p.state = 'flee'; p.fleeT = R(4, 7); p.spd = R(4.6, 5.4); p.vel.copy(p.dive).normalize(); } }
      } else if (p.state === 'gang') {
        // hanging out: shift weight, look around now and then
        if (Math.random() < dt * 0.25) p.stopT = p.yaw + R(-1.2, 1.2);
        if (p.stopT) p.yaw += angDiff(p.stopT, p.yaw) * Math.min(1, dt * 2);
      } else if (p.state === 'hands') {
        // frozen with their hands up, facing the gun; once it stops pointing at them they run
        p.heldT += dt; const want = Math.atan2(p.dive.x - p.pos.x, p.dive.z - p.pos.z); p.yaw += angDiff(want, p.yaw) * Math.min(1, dt * 6);
        if (p.heldT > (p.robbed ? 0.6 : 1.4)) { p.state = 'flee'; p.fleeT = R(8, 12); p.spd = R(4.8, 5.6); p.vel.set(p.pos.x - p.dive.x, 0, p.pos.z - p.dive.z).normalize(); if (!p.robbed || Math.random() < 0.5) this.say(p, pick(SCREAMS)); }
      } else if (p.state === 'cop') {
        speed = this.copThink(p, dt);
      } else if (p.state === 'flee') {
        p.fleeT -= dt; const wob = Math.sin(this.time * 2 + p.seed * 9) * 0.4; const a = Math.atan2(p.vel.x, p.vel.z) + wob * dt;
        p.vel.set(Math.sin(a), 0, Math.cos(a)); p.yaw += angDiff(a, p.yaw) * Math.min(1, dt * 8);
        if (!this.move(p, p.vel.x * p.spd * dt, p.vel.z * p.spd * dt)) { const turn = (p.seed > 0.5 ? 1 : -1) * R(0.8, 1.6); p.vel.applyAxisAngle(_s.set(0, 1, 0), turn); }
        speed = p.spd;
        if (p.fleeT <= 0) this.rejoin(p);
      } else {
        // walk the pavement, looking a couple of metres ahead
        const e = this.edges[p.edge];
        if (p.stopT > 0) {
          p.stopT -= dt;
          if (p.mate) { // face the person they are talking to
            const m = p.mate; if (m.state !== 'walk' || m.mate !== p || p.pos.distanceTo(m.pos) > 3) { p.mate = null; if (p.act === 3) p.act = 0; p.stopT = Math.min(p.stopT, 0.4); }
            else p.yaw += angDiff(Math.atan2(m.pos.x - p.pos.x, m.pos.z - p.pos.z), p.yaw) * Math.min(1, dt * 4);
          }
          if (p.stopT <= 0) { if (p.act === 3) { p.act = 0; p.mate = null; } if (p.act === 2) p.act = 0; }
        }
        else {
          p.u += p.dir * p.spd * dt;
          if (p.u > e.len || p.u < 0) this.nextEdge(p);
          const look = p.u + p.dir * 2.2; this.at(p.edge, look, p.dir, p.off * p.side, _v);
          if (this.H.onTracks && Math.random() < dt * 3 && this.H.onTracks(_v.x, _v.z)) { // the pavement here is the tram bed: use the other side of the street
            this.at(p.edge, look, p.dir, -p.off * p.side, _w); if (!this.H.onTracks(_w.x, _w.z)) { p.side = (p.side === 1 ? -1 : 1); _v.copy(_w); }
          }
          const want = Math.atan2(_v.x - p.pos.x, _v.z - p.pos.z); p.yaw += angDiff(want, p.yaw) * Math.min(1, dt * 5);
          const ok = this.move(p, Math.sin(p.yaw) * p.spd * dt, Math.cos(p.yaw) * p.spd * dt);
          if (!ok) { p.dir = (p.dir === 1 ? -1 : 1); p.yaw += Math.PI; }
          // drift back onto the pavement line
          this.at(p.edge, p.u, p.dir, p.off * p.side, _v); const off = Math.hypot(_v.x - p.pos.x, _v.z - p.pos.z);
          if (off > 8) this.rejoin(p); // pushed far off the pavement: pick it up again from where they stand
          else { const k = Math.min(dt * 0.8, (dt * 0.6) / Math.max(off, 1e-3)); p.pos.x += (_v.x - p.pos.x) * k; p.pos.z += (_v.z - p.pos.z) * k; }
          speed = p.spd;
          if (Math.random() < dt * 0.02) { // stop now and then: look at a shop window, check the phone or chat with someone passing
            p.stopT = R(1.5, 5); const r = Math.random();
            if (r < 0.35) { p.act = 2; p.stopT = R(4, 9); }
            else if (r < 0.75) {
              let best: Ped | null = null, bd = 4;
              for (const o of this.list) { if (o === p || o.state !== 'walk' || o.mate || o.cop || o.gang) continue; const d = o.pos.distanceTo(p.pos); if (d < bd) { bd = d; best = o; } }
              if (best) { const T = R(6, 14); p.mate = best; best.mate = p; p.act = best.act = 3; p.stopT = best.stopT = T; p.actT = best.actT = 0; }
            }
          }
          // phone calls come and go while walking
          p.actT -= dt; if (p.actT <= 0 && p.act <= 1) { p.act = p.act === 1 ? 0 : (Math.random() < 0.3 ? 1 : 0); p.actT = p.act ? R(10, 25) : R(15, 40); }
        }
      }
      // feet on the ground
      p.gyT -= dt; if (p.gyT <= 0) { p.gyT = far ? 0.6 : 0.2; p.gy = this.H.groundY(p.pos.x, p.pos.z); }
      p.pos.y += (p.gy - p.pos.y) * Math.min(1, dt * 12);
      p.walk += (speed - p.walk) * Math.min(1, dt * 6);
      p.root.position.copy(p.pos); p.root.rotation.set(0, p.yaw, 0);
      p.col.setTranslation({ x: p.pos.x, y: p.pos.y + 0.9, z: p.pos.z });
      // animation: full rate up close, a few times a second far away
      p.t += dt;
      if (!far || (this.time * 10 + p.seed * 10) % 3 < 1) {
        _f.set(Math.sin(p.yaw) * p.walk, 0, Math.cos(p.yaw) * p.walk);
        if (p.actOn) { for (const j of p.actJ!) j.o.quaternion.copy(j.clean); p.actOn = false; }
        p.av.animate(far ? dt * 3 : dt, p.walk, { grounded: true, aiming: p.state === 'cop' && p.aim > 0, pitch: p.state === 'cop' ? p.aim : 0, vel: _f, vy: 0, crouch: p.state === 'dive', hands: p.state === 'hands' });
        if (!far) this.actPose(p);
      }
      p.sk.castShadow = !far;
      if (p.phone) p.phone.visible = !far && p.state === 'walk' && (p.act === 1 || p.act === 2);
      if (p.state !== 'walk' && p.act) { p.act = 0; if (p.mate) { p.mate.mate = null; p.mate = null; } }
    }
  }

  /** layer what they are doing (a phone call, texting, chatting) over the walk; undone before the next animate */
  private actPose(p: Ped) {
    if (p.state !== 'walk' || !p.act) return;
    const A = p.av;
    if (!p.actJ) p.actJ = [A.armR, A.foreR, A.armL, A.foreL, A.head, A.neck, A.torso].map((o) => ({ o, clean: new THREE.Quaternion() }));
    for (const j of p.actJ) j.clean.copy(j.o.quaternion);
    const turn = (o: THREE.Object3D, e: number[], k = 1) => o.quaternion.multiply(_aq.setFromEuler(_ae.set(e[0] * k, e[1] * k, e[2] * k)));
    const t = p.t + p.seed * 10;
    if (p.act === 1 || p.act === 2) {
      const P = p.act === 1 ? ACT_POSE.call : ACT_POSE.text;
      turn(A.armR, P.armR); turn(A.foreR, P.foreR); turn(A.head, P.head);
      if (p.act === 2) { const T = ACT_POSE.text; turn(A.armL, T.armL); turn(A.foreL, T.foreL); turn(A.neck, T.neck); turn(A.foreR, [0.04 * Math.sin(t * 9), 0, 0]); }
      else turn(A.head, [0.06 * Math.sin(t * 0.9), 0.12 * Math.sin(t * 0.5), 0]);
      if (!p.phone) { p.phone = new THREE.Mesh(PHONE_GEO, PHONE_MAT); A.wristR.add(p.phone); }
      const q = P.phone; p.phone.position.set(q[0], q[1], q[2]); p.phone.rotation.set(q[3], q[4], q[5]);
    } else if (p.act === 3) { // talking: hands move with the words, a nod now and then
      const talk = Math.sin(t * 0.7 + p.seed * 6) > -0.1; const g = talk ? 1 : 0.25;
      turn(A.armR, [-0.25 * g + 0.15 * g * Math.sin(t * 2.3), 0.2, -0.12]); turn(A.foreR, [(-0.9 + 0.35 * Math.sin(t * 3.1)) * g, 0, 0]);
      turn(A.armL, [-0.12 * g * (1 + Math.sin(t * 1.7)), -0.15, 0.1]); turn(A.foreL, [-0.5 * g * (1 + 0.5 * Math.sin(t * 2.6 + 1)), 0, 0]);
      turn(A.head, [0.08 * Math.sin(t * (talk ? 4 : 1.6)), 0.1 * Math.sin(t * 0.6), 0.05 * Math.sin(t * 0.9)]);
      turn(A.torso, [0, 0.06 * Math.sin(t * 0.8), 0]);
    }
    p.actOn = true;
  }

  /** an officer on foot: run at the target, stop at pistol range, aim and fire when there is a clear line */
  private copThink(p: Ped, dt: number) {
    const T = p.gang ? this.H.gangTarget?.() : this.H.copTarget?.();
    if (!T) { if (p.gang) { p.state = 'gang'; p.aim = 0; return 0; } p.av.setWeapon(null); this.rejoin(p); return 0; }
    const dx = T.pos.x - p.pos.x, dz = T.pos.z - p.pos.z; const d = Math.hypot(dx, dz);
    const want = Math.atan2(dx, dz); p.yaw += angDiff(want, p.yaw) * Math.min(1, dt * 7);
    // line of sight, a few times a second
    p.losT -= dt;
    if (p.losT <= 0) { p.losT = 0.25; _v.set(p.pos.x, p.pos.y + 1.5, p.pos.z); _s.set(dx, T.pos.y + 1 - (p.pos.y + 1.5), dz).normalize(); p.los = !this.H.phys.ray(_v, _s, Math.max(0, d - 1.5), groups(G.PED, G.WORLD)); }
    // one star: walk up and make an arrest; two or more: keep pistol range and shoot
    const range = !T.shoot ? 1.3 : T.inCar ? 22 : 14;
    let speed = 0;
    if (d > range || !p.los) {
      const ok = this.move(p, Math.sin(p.yaw) * p.spd * dt, Math.cos(p.yaw) * p.spd * dt); speed = ok ? p.spd : 0;
      if (!ok) p.yaw += (p.seed > 0.5 ? 1 : -1) * dt * 3;
    }
    p.aim = T.shoot && p.los && d < 45 ? Math.atan2(T.pos.y + 1 - (p.pos.y + 1.45), d) : 0;
    p.fireT -= dt;
    if (T.shoot && p.los && d < 45 && p.fireT <= 0) {
      p.fireT = R(0.55, 1.2) * (d > range ? 1.6 : 1);
      const hit = Math.random() < Math.max(0.1, 0.42 - d * 0.01) * (T.inCar ? 0.7 : 1) * (speed > 0 ? 0.6 : 1);
      _v.set(p.pos.x + Math.sin(p.yaw) * 0.55, p.pos.y + 1.4, p.pos.z + Math.cos(p.yaw) * 0.55);
      _w.set(T.pos.x + (hit ? 0 : R(-1.5, 1.5)), T.pos.y + (hit ? 1 : R(0.2, 2.2)), T.pos.z + (hit ? 0 : R(-1.5, 1.5)));
      this.H.copShoot?.(_v, _w, hit); p.av.fire(0.35);
    }
    if (Math.random() < dt * 0.15) this.say(p, pick(p.gang ? GANG_SHOUTS : COP_SHOUTS));
    return speed;
  }

  /** move by (dx, dz) unless that walks into a building */
  private move(p: Ped, dx: number, dz: number) {
    const nx = p.pos.x + dx, nz = p.pos.z + dz;
    const hit = this.H.phys.ray({ x: p.pos.x, y: p.pos.y + 0.8, z: p.pos.z }, _s.set(dx, 0, dz).normalize(), Math.hypot(dx, dz) + 0.35, groups(G.PED, G.WORLD));
    if (hit) return false;
    p.pos.x = nx; p.pos.z = nz; return true;
  }

  private nextEdge(p: Ped) {
    const e = this.edges[p.edge]; const node = p.dir > 0 ? e.b : e.a; const opts = (this.nodeEdges.get(node) ?? []).filter((i) => i !== p.edge && this.edges[i].len > 4);
    if (!opts.length) { p.dir = p.dir > 0 ? -1 : 1; p.u = Math.max(0, Math.min(e.len, p.u)); return; }
    const ni = pick(opts); const n = this.edges[ni]; p.edge = ni; p.dir = n.a === node ? 1 : -1; p.u = p.dir > 0 ? 0 : n.len; p.off = this.sidewalk(n.hw);
  }

  /** after running away, go back to walking along the nearest street */
  private rejoin(p: Ped) {
    const cand = this.grid.get(Math.floor(p.pos.x / 100) + ',' + Math.floor(p.pos.z / 100)) ?? [];
    let best = -1, bu = 0, bd = 1e9;
    for (const ei of cand) { const e = this.edges[ei]; for (let k = 0; k < e.pts.length; k += 2) { const d = (e.pts[k] - p.pos.x) ** 2 + (e.pts[k + 1] - p.pos.z) ** 2; if (d < bd) { bd = d; best = ei; bu = e.cum[k / 2]; } } }
    p.state = 'walk'; p.spd = R(1.15, 1.6);
    if (best < 0) return; p.edge = best; p.u = bu; p.dir = Math.random() < 0.5 ? 1 : -1; p.off = this.sidewalk(this.edges[best].hw);
    this.at(best, bu, p.dir, p.off, _v); const r = (_v.x - p.pos.x) ** 2 + (_v.z - p.pos.z) ** 2; this.at(best, bu, p.dir, -p.off, _w);
    p.side = r < (_w.x - p.pos.x) ** 2 + (_w.z - p.pos.z) ** 2 ? 1 : -1;
  }

  private ragHost: RagHost = {
    ground: (x, z) => this.H.groundY(x, z),
    blocked: (a, b) => { _s.set(b.x - a.x, 0, b.z - a.z); const L = _s.length(); if (L < 1e-4) return false; _s.divideScalar(L); return !!this.H.phys.ray({ x: a.x, y: Math.max(a.y, b.y) + 0.2, z: a.z }, _s, L + 0.15, groups(G.PED, G.WORLD)); },
  };
  /** falling over and lying still */
  private updateDown(p: Ped, dt: number) {
    p.downT += dt;
    if (p.rag) {
      const r = p.rag;
      if (!r.asleep) {
        // a car running into the body shoves it along
        for (const c of this.H.cars()) { if (c.dead) continue; const cp = c.pos(); r.pelvis(_r); if ((cp.x - _r.x) ** 2 + (cp.z - _r.z) ** 2 > 9) continue; const lv = c.body.linvel(); if (lv.x * lv.x + lv.z * lv.z < 9) continue; const lying = _r.y - this.H.groundY(_r.x, _r.z) < 0.45, k = lying ? 0.3 : 0.9; r.push(cp, 2.4, _s.set(lv.x * k, lying ? 0.6 : 1.5, lv.z * k)); }
        r.step(Math.min(dt, 1 / 30), this.ragHost); r.apply(p.av, p.root);
      } else if (!p.blood) r.apply(p.av, p.root);
      r.pelvis(p.pos); p.gy = this.H.groundY(p.pos.x, p.pos.z);
      if (p.drop && p.downT > 0.7) { this.H.onDrop(p.pos.x, p.gy, p.pos.z, p.drop); p.drop = 0; }
      if (!p.blood && r.still > 0.3 && p.pos.y - p.gy < 0.35) {
        const b = new THREE.Mesh(BLOOD_GEO, BLOOD_MAT); b.position.set(p.pos.x, p.gy + 0.03, p.pos.z); b.scale.setScalar(0.2); this.H.scene.add(b); p.blood = b;
      }
      if (p.blood && p.blood.scale.x < 1) p.blood.scale.setScalar(Math.min(1, p.blood.scale.x + dt * 0.15));
      return;
    }
    if (p.drop && p.downT > 0.7) { this.H.onDrop(p.pos.x + R(-0.5, 0.5), p.gy, p.pos.z + R(-0.5, 0.5), p.drop); p.drop = 0; }
    if (p.downT < 3) {
      p.vel.y -= 9.8 * dt; this.move(p, p.vel.x * dt, p.vel.z * dt); p.pos.y += p.vel.y * dt; p.yaw += p.spin * dt;
      if (p.downT > 0.1) { p.gy = this.H.groundY(p.pos.x, p.pos.z); }
      if (p.pos.y < p.gy) { p.pos.y = p.gy; p.vel.y = Math.abs(p.vel.y) > 3 ? -p.vel.y * 0.25 : 0; p.vel.x *= 0.6; p.vel.z *= 0.6; p.spin *= 0.5; }
      p.vel.x *= 1 - Math.min(1, dt * 1.2); p.vel.z *= 1 - Math.min(1, dt * 1.2);
      p.fall = Math.min(1, p.fall + dt * (2.2 + p.fall * 4));
      // go limp: knees and arms fold
      p.av.animate(dt, 0, { grounded: true, aiming: false, pitch: 0, crouch: p.fall < 0.6 });
    }
    if (!p.blood && p.downT > 0.6 && Math.abs(p.pos.y - p.gy) < 0.2) {
      const b = new THREE.Mesh(BLOOD_GEO, BLOOD_MAT); b.position.set(p.pos.x - Math.sin(p.yaw) * 0.8 * p.fallDir, p.gy + 0.03, p.pos.z - Math.cos(p.yaw) * 0.8 * p.fallDir); b.scale.setScalar(0.2);
      this.H.scene.add(b); p.blood = b;
    }
    if (p.blood && p.blood.scale.x < 1) p.blood.scale.setScalar(Math.min(1, p.blood.scale.x + dt * 0.15));
    const e = p.fall * p.fall * (3 - 2 * p.fall);
    p.root.position.set(p.pos.x, p.pos.y + 0.13 * e, p.pos.z); p.root.rotation.set(-p.fallDir * e * Math.PI / 2 * 0.97, p.yaw, 0);
  }
}
