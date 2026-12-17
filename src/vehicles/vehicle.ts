// Drivable cars: Rapier's raycast vehicle controller (suspension, tyre friction, weight transfer)
// under Ivaan's car models, plus damage, smoke, fire, explosions, lights and a horn-free siren.
import * as THREE from 'three';
import { RAPIER, Physics, G, groups } from '../physics/physics';
import { CAR_TYPES, CarType, buildCarModel, wheelGeo, paintMaterial, glassMat, trimMat, interiorMat, headMat, tailMat, CarModel } from './carModels';
import { clamp } from '../core/math';
import { glbCar } from './glbCars';
import { buildTank, tankPaint, TankRig } from './tank';
import { buildPlane, planePaint, PlaneRig } from './plane';
import { buildHeli, heliPaint, HeliRig } from './heli';
import { buildBike, bikePaint, BikeRig, BIKE } from './bike';
import { Wheelie } from './wheelie';

export interface CarMods { engine: number; turbo: boolean; brakes: boolean; tires: boolean; suspension: boolean; armor: boolean; nitro: boolean; paint?: string; rims?: boolean; tint?: boolean; matte?: boolean }
export const NO_MODS: CarMods = { engine: 0, turbo: false, brakes: false, tires: false, suspension: false, armor: false, nitro: false };

const models = new Map<number, CarModel>();
function modelFor(t: number) {
  let m = models.get(t); if (m) return m; const T = CAR_TYPES[t];
  if (T.shape === 'tank') { m = buildCarModel({ ...T, shape: 'suv' }); m.type = T; m.seat = new THREE.Vector3(1.9, 1.25, 0); } // driver's hatch view
  else if (T.shape === 'heli') { m = buildCarModel({ ...T, shape: 'hatch', L: 4, W: 1.7, H: 1.5 }); m.type = T; m.seat = new THREE.Vector3(0.75, 1.35, -0.36); } // pilot's seat
  else if (T.shape === 'plane') { m = buildCarModel({ ...T, shape: 'hatch', L: 4, W: 1.7, H: 1.5 }); m.type = T; m.seat = new THREE.Vector3(0.45, 1.45, 0); } // pilot's seat
  else if (T.shape === 'bike') { m = buildCarModel({ ...T, shape: 'hatch', L: 4, W: 1.7, H: 1.5 }); m.type = T; m.seat = BIKE.seat.clone(); m.wr = BIKE.wr; m.wf = BIKE.wf; m.wb = BIKE.wb; m.wz = 0.2; } // rider's saddle
  else m = buildCarModel(T);
  models.set(t, m); return m;
}
const wheelCache = new Map<string, THREE.BufferGeometry>();
function wheel(wr: number, chrome: boolean) { const k = wr + ':' + chrome; let g = wheelCache.get(k); if (!g) { g = wheelGeo(wr, chrome); wheelCache.set(k, g); } return g; }
const wheelMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.5 });

export interface DriveInput { throttle: number; brake: number; steer: number; handbrake: boolean; nitro: boolean; pitch?: number }

const _dq = new THREE.Quaternion(), _dl2 = new THREE.Vector3(), _dc = new THREE.Vector3(), _dp = new THREE.Vector3(), _dl = new THREE.Vector3(), _dd = new THREE.Vector3(), _ds = new THREE.Vector3(), _ta = new THREE.Vector3(), _tb = new THREE.Vector3(), _tc = new THREE.Vector3(), _dm = new THREE.Matrix4();
/** Split the long edges of a non-indexed mesh near `c` (in its own space) until they are shorter than `thr`,
 * so a dent has vertices to bend. An edge is split only on its own length and position, so the two faces that
 * share it always agree and the surface stays closed. */
function refineNear(geo: THREE.BufferGeometry, c: THREE.Vector3, rad: number, thr: number, cap = 60000) {
  const names = Object.keys(geo.attributes);
  for (let pass = 0; pass < 5; pass++) {
    const pos = geo.attributes.position as THREE.BufferAttribute; const P = pos.array as ArrayLike<number>; const n = pos.count; if (n > cap * 3) break;
    const t2 = thr * thr;
    const long = (i: number, j: number) => {
      const ax = P[i * 3], ay = P[i * 3 + 1], az = P[i * 3 + 2], bx = P[j * 3], by = P[j * 3 + 1], bz = P[j * 3 + 2];
      const l2 = (ax - bx) ** 2 + (ay - by) ** 2 + (az - bz) ** 2; if (l2 < t2) return 0;
      const mx = (ax + bx) / 2 - c.x, my = (ay + by) / 2 - c.y, mz = (az + bz) / 2 - c.z; const h = Math.sqrt(l2) / 2;
      return mx * mx + my * my + mz * mz < (rad + h) ** 2 ? 1 : 0;
    };
    // which edges of each face split (bit 0 ab, 1 bc, 2 ca), and how many faces come out
    const nt = n / 3; const code = new Uint8Array(nt); let outT = 0;
    for (let t = 0; t < nt; t++) { const a = t * 3; const k = long(a, a + 1) | (long(a + 1, a + 2) << 1) | (long(a + 2, a) << 2); code[t] = k; outT += 1 + ((k & 1) + ((k >> 1) & 1) + ((k >> 2) & 1)); }
    if (outT === nt) break;
    const A = names.map((k) => geo.attributes[k] as THREE.BufferAttribute);
    const O = A.map((a) => new Float32Array(outT * 3 * a.itemSize)); let w = 0;
    // a corner is either an original vertex (v >= 0) or the midpoint of two, encoded as -(1 + i * 4 + j) with j in 0..2 relative
    const put = (u: number, v: number) => {
      for (let k = 0; k < A.length; k++) { const src = A[k].array as ArrayLike<number>, s = A[k].itemSize, o = O[k];
        if (v < 0) for (let q = 0; q < s; q++) o[w * s + q] = src[u * s + q]; else for (let q = 0; q < s; q++) o[w * s + q] = (src[u * s + q] + src[v * s + q]) / 2; }
      w++;
    };
    for (let t = 0; t < nt; t++) {
      const a = t * 3, b = a + 1, cc = a + 2; const k = code[t];
      // corners: [index, other] where other >= 0 makes it the midpoint
      const V = (x: number, y = -1) => [x, y];
      const tri = (p: number[], q: number[], r: number[]) => { put(p[0], p[1]); put(q[0], q[1]); put(r[0], r[1]); };
      const ab = V(a, b), bc = V(b, cc), ca = V(cc, a), va = V(a), vb = V(b), vc = V(cc);
      switch (k) {
        case 0: tri(va, vb, vc); break;
        case 7: tri(va, ab, ca); tri(ab, vb, bc); tri(ca, bc, vc); tri(ab, bc, ca); break;
        case 1: tri(va, ab, vc); tri(ab, vb, vc); break;
        case 2: tri(va, vb, bc); tri(va, bc, vc); break;
        case 4: tri(va, vb, ca); tri(ca, vb, vc); break;
        case 3: tri(ab, vb, bc); tri(va, ab, bc); tri(va, bc, vc); break;
        case 6: tri(bc, vc, ca); tri(vb, bc, ca); tri(vb, ca, va); break;
        case 5: tri(ca, va, ab); tri(vc, ca, ab); tri(vc, ab, vb); break;
      }
    }
    names.forEach((k, i) => geo.setAttribute(k, new THREE.BufferAttribute(O[i], A[i].itemSize, A[i].normalized)));
  }
  geo.clearGroups();
}

export class Vehicle {
  T: CarType; M: CarModel;
  body: RAPIER.RigidBody; ctrl: RAPIER.DynamicRayCastVehicleController; collider: RAPIER.Collider;
  group = new THREE.Group(); chassis = new THREE.Group(); wheels: THREE.Object3D[] = [];
  paint: THREE.MeshPhysicalMaterial; head: THREE.Mesh; tail: THREE.Mesh; bar?: THREE.Mesh; glassMesh: THREE.Mesh;
  health = 100; dead = false; burning = 0; nitroFuel = 1; lightsOn = false; siren = false;
  steer = 0; rpm = 0; braking = false; driver: string | null = null; remote = false;
  /** set while a traffic driver is at the wheel */
  auto: DriveInput | null = null;
  /** someone is at the controls (a helicopter's rotor runs only then) */
  pilot = false;
  id: string; color: string; mods: CarMods;
  private conn: number[][]; private wr = 0.35; private glb = false; private rest = 0.3; private yOff = 0;
  private prev = { p: new THREE.Vector3(), q: new THREE.Quaternion() }; private cur = { p: new THREE.Vector3(), q: new THREE.Quaternion() };
  tank?: TankRig; gunCool = 0;
  plane?: PlaneRig; heli?: HeliRig; bike?: BikeRig; private wheelie = new Wheelie(); private gas = false; lean = 0; air = false; private fl = { roll: 0, pitch: 0, yaw: 0, thr: 0 };
  smokeT = 0; lastImpact = 0; dented = 0; cracked = false; private glassOrig: THREE.Material | null = null; onDamage?: (amount: number) => void;
  netTarget: { p: THREE.Vector3; q: THREE.Quaternion; v: THREE.Vector3; t: number } | null = null;

  constructor(public phys: Physics, type: number, x: number, y: number, z: number, rot: number, opts: { id: string; color?: string; mods?: CarMods; remote?: boolean }) {
    this.T = CAR_TYPES[type]; this.M = modelFor(type); this.id = opts.id; this.remote = !!opts.remote;
    this.mods = { ...NO_MODS, ...(opts.mods || {}) };
    this.color = opts.mods?.paint || opts.color || this.T.cols[0];
    const T = this.T, M = this.M;
    // ---- visual
    this.paint = paintMaterial(M.seams, M.belt, M.hl);
    this.applyPaint();
    const pick = glbCar(T.id, opts.id); const glb = pick && !(pick.baked && opts.mods?.paint) ? pick : undefined; // a repainted car keeps the built-in body
    if (T.shape === 'tank') {
      this.paint = tankPaint(); this.applyPaint();
      const rig = buildTank(this.paint); this.tank = rig; this.chassis.add(rig.root);
      this.head = rig.head; this.tail = rig.tail;
      this.glassMesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial()); this.glassMesh.visible = false;
      this.conn = [[2.35, 1.45], [2.35, -1.45], [-2.35, 1.45], [-2.35, -1.45]]; this.wr = 0.45;
      for (let i = 0; i < 4; i++) { const o = new THREE.Object3D(); this.chassis.add(o); this.wheels.push(o); }
    } else if (T.shape === 'heli') {
      this.paint = heliPaint(); this.applyPaint();
      const rig = buildHeli(this.paint); this.heli = rig; this.chassis.add(rig.root);
      const dummy = (m: THREE.Material) => { const o = new THREE.Mesh(new THREE.BufferGeometry(), m); o.visible = false; this.chassis.add(o); return o; };
      this.head = dummy(headMat.clone()); this.tail = dummy(tailMat.clone()); this.glassMesh = dummy(new THREE.MeshStandardMaterial());
      this.conn = [[1.2, 0.95], [1.2, -0.95], [-1.1, 0.95], [-1.1, -0.95]]; this.wr = 0.12;
      for (let i = 0; i < 4; i++) { const o = new THREE.Object3D(); this.chassis.add(o); this.wheels.push(o); }
    } else if (T.shape === 'bike') {
      this.paint = bikePaint(); this.applyPaint();
      const rig = buildBike(this.paint); this.bike = rig; this.chassis.add(rig.root);
      this.head = rig.head; this.tail = rig.tail;
      const dummy = (m: THREE.Material) => { const o = new THREE.Mesh(new THREE.BufferGeometry(), m); o.visible = false; this.chassis.add(o); return o; };
      this.glassMesh = dummy(new THREE.MeshStandardMaterial());
      this.conn = [[BIKE.wf, 0.17], [BIKE.wf, -0.17], [BIKE.wb, 0.17], [BIKE.wb, -0.17]]; this.wr = BIKE.wr;
      for (let i = 0; i < 4; i++) { const o = new THREE.Object3D(); this.chassis.add(o); this.wheels.push(o); }
    } else if (T.shape === 'plane') {
      this.paint = planePaint(); this.applyPaint();
      const rig = buildPlane(this.paint); this.plane = rig; this.chassis.add(rig.root);
      const dummy = (m: THREE.Material) => { const o = new THREE.Mesh(new THREE.BufferGeometry(), m); o.visible = false; this.chassis.add(o); return o; };
      this.head = dummy(headMat.clone()); this.tail = dummy(tailMat.clone()); this.glassMesh = dummy(new THREE.MeshStandardMaterial());
      this.conn = [[2.0, 0.15], [2.0, -0.15], [-0.35, 1.25], [-0.35, -1.25]]; this.wr = 0.3;
      for (let i = 0; i < 4; i++) { const o = new THREE.Object3D(); this.chassis.add(o); this.wheels.push(o); }
    } else if (glb) {
      // ready-made model: clone it, give this car its own paint, glass and light materials
      const car = glb.template.clone(true); let glass: THREE.Mesh | null = null, head: THREE.Mesh | null = null, tail: THREE.Mesh | null = null;
      const gm = new THREE.MeshPhysicalMaterial({ color: 0x1a1f24, roughness: 0.02, metalness: 0.1, transparent: true, opacity: this.mods.tint ? 0.9 : 0.5, envMapIntensity: 1.8, depthWrite: false });
      this.paint = new THREE.MeshPhysicalMaterial({ roughness: 0.3, metalness: 0.55, clearcoat: 0.9, clearcoatRoughness: 0.05, envMapIntensity: 1.1 }); this.applyPaint();
      const hm = headMat.clone(), tm = tailMat.clone();
      car.traverse((o: any) => {
        if (!o.isMesh) return; const nm = (o.material as THREE.Material).name;
        if (/^Paint 1/.test(nm)) o.material = this.paint;
        else if (nm === 'Glass') { o.material = gm; o.castShadow = false; glass = glass || o; }
        else if (nm === 'Headlight' || nm === 'Headlights') { o.material = hm; head = head || o; }
        else if (nm === 'Brakelight' || nm === 'Taillights') { o.material = tm; tail = tail || o; }
      });
      this.chassis.add(car);
      const dummy = () => { const o = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial()); o.visible = false; this.chassis.add(o); return o; };
      this.glassMesh = glass || dummy(); this.head = head || dummy(); this.tail = tail || dummy();
      if (!head) this.head.material = hm; if (!tail) this.tail.material = tm;
      this.conn = glb.conn; this.wr = glb.wr; this.glb = true;
      for (let i = 0; i < 4; i++) this.wheels.push(car.getObjectByName('pivot' + i)!);
    } else {
    const paintGeo = M.paint.clone(); const pc = paintGeo.attributes.color as THREE.BufferAttribute; for (let i = 0; i < pc.count; i++) pc.setXYZ(i, 1, 1, 1);
    const add = (g: THREE.BufferGeometry, m: THREE.Material, shadow = true) => { const o = new THREE.Mesh(g, m); o.castShadow = shadow; o.receiveShadow = true; this.chassis.add(o); return o; };
    add(paintGeo, this.paint); this.glassMesh = add(M.glass, this.mods.tint ? glassMat.clone() : glassMat, false); add(M.trim, trimMat); add(M.interior, interiorMat, false);
    if (this.mods.tint) { (this.glassMesh.material as THREE.MeshPhysicalMaterial).opacity = 0.88; }
    this.head = add(M.head, headMat.clone(), false); this.tail = add(M.tail, tailMat.clone(), false);
    if (M.bar) this.bar = add(M.bar, new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }), false);
    const wg = wheel(M.wr, !!this.mods.rims);
    this.conn = [[M.wf, M.wz], [M.wf, -M.wz], [M.wb, M.wz], [M.wb, -M.wz]];
    for (let i = 0; i < 4; i++) { const w = new THREE.Mesh(wg, wheelMat); w.castShadow = true; if (this.conn[i][1] < 0) w.scale.z = -1; this.chassis.add(w); this.wheels.push(w); }
    }
    this.group.add(this.chassis); this.group.name = 'car ' + T.id;

    // ---- physics
    if (!glb && !this.tank && !this.plane && !this.heli && !this.bike) this.wr = M.wr;
    const mass = T.mass * (this.mods.armor ? 1.12 : 1);
    const bd = (this.remote ? RAPIER.RigidBodyDesc.kinematicPositionBased() : RAPIER.RigidBodyDesc.dynamic()).setTranslation(x, y + 0.9, z).setRotation({ x: 0, y: Math.sin(rot / 2), z: 0, w: Math.cos(rot / 2) })
      .setCanSleep(false).setCcdEnabled(true).setLinearDamping(0.05).setAngularDamping(0.6)
      .setAdditionalMassProperties(mass, { x: 0, y: 0.42, z: 0 }, { x: mass * 0.55, y: mass * 1.5, z: mass * 1.25 }, { x: 0, y: 0, z: 0, w: 1 });
    this.body = phys.world.createRigidBody(bd);
    const hh = (T.H - 0.35) / 2 - 0.05;
    this.collider = phys.world.createCollider(RAPIER.ColliderDesc.roundCuboid(T.L / 2 - 0.12, hh - 0.08, T.W / 2 - 0.12, 0.1).setTranslation(0, 0.35 + hh, 0).setDensity(0).setFriction(0.35).setRestitution(0.15)
      .setCollisionGroups(groups(G.VEH, 0xffff)).setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(mass * 9), this.body);
    this.ctrl = phys.world.createVehicleController(this.body);
    const susp = this.mods.suspension ? 1.2 : 1, grip = (T.grip / 7) * (this.mods.tires ? 1.18 : 1);
    for (const [cx, cz] of this.conn) {
      this.ctrl.addWheel({ x: cx, y: 0.55, z: cz }, { x: 0, y: -1, z: 0 }, { x: 0, y: 0, z: 1 }, this.rest, this.wr);
      const i = this.ctrl.numWheels() - 1;
      this.ctrl.setWheelSuspensionStiffness(i, 30 * susp); this.ctrl.setWheelSuspensionCompression(i, 4.2 * susp); this.ctrl.setWheelSuspensionRelaxation(i, 3.4 * susp);
      this.ctrl.setWheelMaxSuspensionTravel(i, 0.24); this.ctrl.setWheelFrictionSlip(i, 2.4 * grip); this.ctrl.setWheelSideFrictionStiffness(i, 1.35 * grip);
      this.ctrl.setWheelMaxSuspensionForce(i, mass * 40);
    }
    this.yOff = 0.55 - this.rest * 0.75 - this.wr;
    // start both interpolation poses and the meshes where the body is, so a new car never reads as being at the origin
    this.snap(); this.snap(); this.group.position.copy(this.cur.p); this.group.quaternion.copy(this.cur.q);
  }

  applyPaint() {
    this.paint.color.set(this.color);
    if (this.mods.matte) { this.paint.clearcoat = 0; this.paint.roughness = 0.75; }
    if (this.mods.paint === '#c9a13b') { this.paint.metalness = 0.95; this.paint.roughness = 0.22; }
  }
  setColor(c: string) { this.color = c; this.applyPaint(); }

  get maxSpeed() { return this.T.max * (1 + this.mods.engine * 0.08 + (this.mods.turbo ? 0.06 : 0)); }
  speed() { return this.ctrl.currentVehicleSpeed(); }

  /** one fixed physics step */
  private fresh = true;
  drive(h: number, inp: DriveInput) {
    // Rapier freezes (disables) a body whose wheel controller runs before the body has been through one world step,
    // so a car taken from the kerb would hang in place: skip the controller on its first step
    if (this.fresh) { this.fresh = false; return; }
    if (!this.body.isEnabled()) this.body.setEnabled(true);
    // Rapier keeps added forces until they are reset: without this, downforce and lift piled up every step
    this.body.resetForces(false);
    if (this.dead) inp = { throttle: 0, brake: 0, steer: 0, handbrake: true, nitro: false };
    const T = this.T; const v = this.speed(); const vmax = this.maxSpeed;
    this.gas = inp.throttle > 0;
    const steerMax = clamp(0.62 - Math.abs(v) * 0.0085, 0.16, 0.62);
    this.steer += clamp(inp.steer * steerMax - this.steer, -h * 3.2, h * 3.2);
    let force = 0; let brake = 0;
    const mass = this.body.mass();
    const acc = T.acc * (1 + this.mods.engine * 0.12 + (this.mods.turbo ? 0.15 : 0)) * (this.health < 25 ? 0.55 : 1);
    const nitro = inp.nitro && this.mods.nitro && this.nitroFuel > 0;
    if (nitro) this.nitroFuel = Math.max(0, this.nitroFuel - h * 0.25); else this.nitroFuel = Math.min(1, this.nitroFuel + h * 0.04);
    if (inp.throttle > 0) {
      if (v < -1) brake = 1; else force = acc * mass * inp.throttle * Math.max(0, 1 - Math.max(0, v) / (vmax * (nitro ? 1.25 : 1))) * (nitro ? 1.7 : 1);
    }
    if (inp.brake > 0) { if (v > 1) brake = inp.brake; else force = -acc * mass * 0.45 * inp.brake * (v < -12 ? 0 : 1); }
    if (!inp.throttle && !inp.brake) brake = 0.05;
    this.braking = brake > 0.2;
    const brakeF = brake * mass * (this.mods.brakes ? 0.058 : 0.045);
    const driven = T.drive === 'fwd' ? [0, 1] : T.drive === 'rwd' ? [2, 3] : [0, 1, 2, 3];
    for (let i = 0; i < 4; i++) {
      this.ctrl.setWheelSteering(i, i < 2 ? this.steer : this.tank ? -this.steer : 0);
      this.ctrl.setWheelEngineForce(i, driven.includes(i) ? force / driven.length : 0);
      const hb = inp.handbrake && i >= 2 && !this.bike;
      this.ctrl.setWheelBrake(i, hb ? mass * 0.08 : brakeF);
      const grip = (T.grip / 7) * (this.mods.tires ? 1.18 : 1);
      this.ctrl.setWheelSideFrictionStiffness(i, (hb ? 0.45 : 1.35) * grip);
    }
    if (this.tank && !this.dead) {
      // tracks can pivot on the spot: turn the hull directly when slow
      const av = this.body.angvel(); const want = (this.steer / 0.62) * 0.75 * (v < -0.5 ? -1 : 1); const k = clamp(1 - Math.abs(v) / 14, 0.4, 1);
      if (k > 0 && Math.abs(inp.steer) > 0.01) this.body.setAngvel({ x: av.x, y: av.y + (want - av.y) * k * Math.min(1, h * 6), z: av.z }, true);
    }
    if (this.heli) { this.hover(h, inp, mass); this.ctrl.updateVehicle(h, undefined, groups(G.VEH, G.WORLD | G.VEH | G.PROP), (c) => c.parent() !== this.body); this.rpm = clamp(this.fl.thr, 0, 1); return; }
    if (this.plane) { this.fly(h, inp, mass); this.ctrl.updateVehicle(h, undefined, groups(G.VEH, G.WORLD | G.VEH | G.PROP), (c) => c.parent() !== this.body); this.rpm = clamp(this.fl.thr, 0, 1); return; }
    if (this.bike) { this.balance(h); this.bikeAir(h, inp, mass); }
    // downforce and anti-flip help at speed
    const lv = this.body.linvel();
    if (!this.bike || this.ctrl.wheelIsInContact(0) || this.ctrl.wheelIsInContact(2)) this.body.addForce({ x: 0, y: -Math.abs(v) * mass * 0.04, z: 0 }, true); // no downforce on a flying bike
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.body.rotation() as any);
    if (up.y < 0.3 && Math.hypot(lv.x, lv.z) < 2) { this.flipT = (this.flipT || 0) + h; if (this.flipT > 2.5) this.unflip(); } else this.flipT = 0;
    this.ctrl.updateVehicle(h, undefined, groups(G.VEH, G.WORLD | G.VEH | G.PROP), (c) => c.parent() !== this.body);
    this.rpm = clamp(Math.abs(v) / vmax, 0, 1);
  }
  private flipT = 0;
  private hopCD = 0; private hbWas = false; private airFor = 0;
  /** motorbike extras: Space hops the bike off the ground; in the air S pulls a backflip, W pushes a
   *  frontflip and A/D spin it, so tricks can be done off any ramp, kerb or hop */
  private bikeAir(h: number, inp: DriveInput, mass: number) {
    this.hopCD = Math.max(0, this.hopCD - h);
    let ground = 0; for (let i = 0; i < 4; i++) if (this.ctrl.wheelIsInContact(i)) ground++;
    const lv = this.body.linvel();
    const press = this.pilot && inp.handbrake && !this.hbWas; this.hbWas = inp.handbrake;
    if (this.dead || !this.pilot) return;
    if (press && ground >= 2 && this.hopCD <= 0) {
      this.body.setLinvel({ x: lv.x, y: Math.max(lv.y, 0) + 6.6, z: lv.z }, true);
      this.hopCD = 0.8;
      return;
    }
    if (ground) { this.airFor = 0; return; }
    this.airFor += h;
    if (this.airFor < 0.2) return; // bumps and kerbs: only a real jump hands the bike to the rider's flips
    const q = this.body.rotation();
    const side = new THREE.Vector3(0, 0, 1).applyQuaternion(q as any); // + about this axis lifts the nose
    const av = this.body.angvel(); const a = new THREE.Vector3(av.x, av.y, av.z);
    const pitchIn = inp.brake - inp.throttle; const k = Math.min(1, h * 9);
    const ps = a.dot(side);
    if (pitchIn) a.addScaledVector(side, (pitchIn * 7 - ps) * k);
    else a.addScaledVector(side, -ps * Math.min(1, h * 0.6)); // let a flip carry on, but slow it a little
    const upAx = new THREE.Vector3(0, 1, 0).applyQuaternion(q as any); const ys = a.dot(upAx); // spin about the bike's own up
    if (Math.abs(inp.steer) > 0.01) a.addScaledVector(upAx, (-inp.steer * 5.5 - ys) * k);
    this.body.setAngvel(a, true);
    void mass;
  }
  /** a motorbike's physics body is a narrow four-wheeler: hold it upright (the leaning is only drawn) and
   *  tip it over once it is wrecked or nobody is riding it and it has stopped */
  private balance(h: number) {
    const q = new THREE.Quaternion().copy(this.body.rotation() as any);
    const fwd = new THREE.Vector3(1, 0, 0).applyQuaternion(q), side = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
    const roll = Math.asin(clamp(side.y, -1, 1)); // + when the right side is up
    if (this.dead) return;
    const av = this.body.angvel(); const a = new THREE.Vector3(av.x, av.y, av.z);
    const along = a.dot(fwd); const want = roll * 9; // roll rate that brings it back level
    a.addScaledVector(fwd, (want - along) * Math.min(1, h * 12));
    // full gas would lift the front wheel (and hard braking the rear) until the bike flipped over: with only
    // one wheel down, turn it back toward the road. The wheelie you see at 100 mph is drawn in render()
    const f = this.ctrl.wheelIsInContact(0) || this.ctrl.wheelIsInContact(1), r = this.ctrl.wheelIsInContact(2) || this.ctrl.wheelIsInContact(3);
    if (f !== r) {
      const on = f ? 0 : 2; const n = this.ctrl.wheelContactNormal(this.ctrl.wheelIsInContact(on) ? on : on + 1);
      if (n) {
        const up = Math.asin(clamp(fwd.x * n.x + fwd.y * n.y + fwd.z * n.z, -1, 1)); // nose above the road
        const rate = a.dot(side), back = -up * 10;
        a.addScaledVector(side, (r ? Math.min(rate, back) : Math.max(rate, back)) - rate);
      }
    }
    this.body.setAngvel(a, true);
  }
  /** arcade flight: thrust along the nose, lift up to 1 g with airspeed, the air pulls the velocity
   *  toward the nose, ailerons bank, banking turns, Space pulls up and Shift pushes down */
  private fly(h: number, inp: DriveInput, mass: number) {
    const q = new THREE.Quaternion().copy(this.body.rotation() as any);
    const fwd = new THREE.Vector3(1, 0, 0).applyQuaternion(q), up = new THREE.Vector3(0, 1, 0).applyQuaternion(q), side = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
    const lv = this.body.linvel(); const vel = new THREE.Vector3(lv.x, lv.y, lv.z); const s = vel.length();
    const vf = vel.dot(fwd), vu = vel.dot(up), vs = vel.dot(side);
    let ground = false; for (let i = 0; i < 4; i++) if (this.ctrl.wheelIsInContact(i)) ground = true;
    this.air = !ground && s > 8;
    const dead = this.dead;
    const thrTarget = dead ? 0 : inp.throttle > 0 ? 1 : inp.brake > 0 || !this.air ? 0 : 0.35; // idle power only once flying
    this.fl.thr += clamp(thrTarget - this.fl.thr, -h * 0.8, h * 0.8);
    const F = new THREE.Vector3();
    F.addScaledVector(fwd, mass * 9.5 * this.fl.thr);
    F.addScaledVector(vel, -mass * 0.0019 * s);                                   // drag (top speed about 70 m/s)
    const vs0 = 27; F.addScaledVector(up, mass * 9.81 * Math.min(1, (Math.max(0, vf) / vs0) ** 2) * (this.air ? Math.min(1.5, 1 / Math.max(0.6, up.y)) : 1)); // lift, more in a banked turn
    if (s > 6) { F.addScaledVector(up, -mass * 1.6 * vu * Math.min(1, s / 25)); F.addScaledVector(side, -mass * 2.4 * vs); } // the air keeps the velocity on the nose
    this.body.addForce(F, true);
    const pitchIn = dead ? -0.3 : (inp.handbrake ? 1 : 0) - (inp.nitro ? 1 : 0) + (inp.pitch ?? 0);
    const authority = clamp(vf / 22, 0, 1);
    const roll = -Math.asin(clamp(side.y, -1, 1)); // left bank is negative
    this.fl.roll += clamp(inp.steer - this.fl.roll, -h * 3, h * 3); this.fl.pitch += clamp(pitchIn - this.fl.pitch, -h * 3, h * 3);
    if (this.air) {
      const rollRate = (-this.fl.roll * 1.5 + (Math.abs(inp.steer) < 0.05 ? -roll * 1.2 : 0)) * authority * (Math.abs(roll) > 1.0 && Math.sign(-this.fl.roll) === Math.sign(roll) ? 0 : 1);
      const pitchRate = this.fl.pitch * 0.9 * authority; // the pilot sets the attitude; the air bends the path to follow it
      const yawRate = (-roll * 0.9 + this.fl.roll * 0.15 - (vs / Math.max(8, s)) * 2) * authority;
      const want = new THREE.Vector3(rollRate, yawRate, pitchRate).applyQuaternion(q);
      const av = this.body.angvel(); const k = Math.min(1, h * 5);
      this.body.setAngvel({ x: av.x + (want.x - av.x) * k, y: av.y + (want.y - av.y) * k, z: av.z + (want.z - av.z) * k }, true);
    } else if (vf > 18 && this.fl.pitch > 0.1) {
      // rotate for take-off
      const want = new THREE.Vector3(0, 0, this.fl.pitch * 0.5).applyQuaternion(q); const av = this.body.angvel();
      this.body.setAngvel({ x: av.x * 0.8, y: av.y, z: av.z + (want.z - av.z) * Math.min(1, h * 5) }, true);
    }
    const steer = this.air ? 0 : clamp(inp.steer * 0.5 * clamp(1 - Math.abs(vf) / 30, 0.1, 1), -0.5, 0.5);
    this.steer += clamp(steer - this.steer, -h * 3, h * 3);
    const brake = !this.air && inp.brake > 0 && vf > 0.5 ? mass * 0.03 : inp.handbrake && vf < 15 && !this.air ? mass * 0.03 : 0;
    for (let i = 0; i < 4; i++) { this.ctrl.setWheelSteering(i, i < 2 ? this.steer : 0); this.ctrl.setWheelEngineForce(i, !this.air && inp.brake > 0 && vf < 0.5 ? -mass * 0.6 : 0); this.ctrl.setWheelBrake(i, brake); this.ctrl.setWheelSideFrictionStiffness(i, 1.2); }
    this.braking = brake > 0;
  }
  /** arcade helicopter: the rotor spools up once someone is at the controls; Space climbs, Shift descends and
   *  with neither it holds its height; W/S fly forward and back with the nose dipping into it, A/D turn on the spot
   *  and it banks into the turn. With nobody flying (or wrecked) the rotor winds down and it drops. */
  private hover(h: number, inp: DriveInput, mass: number) {
    const q = new THREE.Quaternion().copy(this.body.rotation() as any);
    const fwd = new THREE.Vector3(1, 0, 0).applyQuaternion(q), side = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
    const lv = this.body.linvel(); const vel = new THREE.Vector3(lv.x, lv.y, lv.z);
    let ground = 0; for (let i = 0; i < 4; i++) if (this.ctrl.wheelIsInContact(i)) ground++;
    const dead = this.dead, piloted = this.pilot && !dead;
    this.fl.thr += clamp((dead ? 0 : piloted || this.air ? 1 : 0) - this.fl.thr, -h * 0.25, h * 0.35); // about 3 s to spool up
    const lift = THREE.MathUtils.smoothstep(this.fl.thr, 0.6, 1);
    const climb = dead ? -6 : (inp.handbrake ? 7.5 : 0) - (inp.nitro ? 6 : 0);
    this.air = ground === 0 && (vel.y > 0.3 || this.air);
    if (ground > 0 && climb <= 0) this.air = false;
    const F = new THREE.Vector3();
    if (lift > 0 && (this.air || climb > 0)) F.y = mass * (9.81 + clamp((climb - vel.y) * 2.4, -7, 11)) * lift;
    const hf = new THREE.Vector3(fwd.x, 0, fwd.z).normalize(), hs = new THREE.Vector3(side.x, 0, side.z).normalize();
    const vf = vel.dot(hf), vs = vel.dot(hs), fIn = dead ? 0 : inp.throttle - inp.brake;
    const tf = fIn > 0 ? 46 * fIn : fIn < 0 ? -12 : 0;
    if (this.air) {
      F.addScaledVector(hf, mass * clamp((tf - vf) * 0.55, -7, 6) * lift);
      F.addScaledVector(hs, -mass * vs * 0.9 * lift);
      F.addScaledVector(vel, -mass * 0.002 * vel.length());
      // attitude: nose dips with forward acceleration, banks into turns; the controls set the rates
      const pitch = Math.asin(clamp(fwd.y, -1, 1)), roll = -Math.asin(clamp(side.y, -1, 1));
      const pWant = -clamp(fIn * 0.22 + (tf - vf) * 0.004, -0.3, 0.35), rWant = clamp(-inp.steer * 0.3 * clamp(Math.abs(vf) / 18, 0.25, 1), -0.4, 0.4);
      const want = new THREE.Vector3((rWant - roll) * 3, (dead ? 2.5 : inp.steer * 1.35), (pWant - pitch) * 3).applyQuaternion(q);
      const av = this.body.angvel(); const k = Math.min(1, h * 6);
      this.body.setAngvel({ x: av.x + (want.x - av.x) * k, y: av.y + (want.y - av.y) * k, z: av.z + (want.z - av.z) * k }, true);
    }
    if (F.lengthSq() > 0) this.body.addForce(F, true);
    for (let i = 0; i < 4; i++) { this.ctrl.setWheelSteering(i, 0); this.ctrl.setWheelEngineForce(i, 0); this.ctrl.setWheelBrake(i, this.air ? 0 : mass * 0.05); this.ctrl.setWheelSideFrictionStiffness(i, 2); }
    this.braking = false; this.steer = 0;
  }
  unflip() { const p = this.body.translation(); const r = this.yaw(); this.body.setTranslation({ x: p.x, y: p.y + 1.5, z: p.z }, true); this.body.setRotation({ x: 0, y: Math.sin(r / 2), z: 0, w: Math.cos(r / 2) }, true); this.body.setAngvel({ x: 0, y: 0, z: 0 }, true); this.flipT = 0; }
  yaw() { const q = this.body.rotation(); return Math.atan2(2 * (q.w * q.y + q.x * q.z), 1 - 2 * (q.y * q.y + q.z * q.z)); }

  damage(n: number) {
    if (this.dead) return; const a = n * (this.mods.armor ? 0.55 : 1);
    this.health = Math.max(0, this.health - a); this.onDamage?.(a);
    // dents: darken and roughen the paint as it takes hits
    this.paint.roughness = Math.min(0.8, 0.38 + (100 - this.health) * 0.004); this.paint.clearcoat = Math.max(0, 0.8 - (100 - this.health) * 0.008);
  }

  /** crumple the body where it was hit: `at` is the hit point in world space, `amount` how far (m) the metal goes in at the centre.
   * The panels around it are pushed in toward the middle of the car, the creased faces catch the light, and a hard hit cracks the glass. */
  dent(at: THREE.Vector3, amount: number, radius = 0.95) {
    if (this.tank || this.bike || this.heli || this.plane || this.remote || amount < 0.01) return;
    amount = Math.min(0.32, amount); this.dented = Math.min(3, this.dented + amount);
    const wheels = new Set<THREE.Object3D>(this.wheels);
    this.chassis.updateWorldMatrix(true, true);
    const centre = this.chassis.localToWorld(_dc.set(0, this.T.H * 0.45, 0));
    const push = _dp.copy(centre).sub(at); push.y *= 0.35; if (push.lengthSq() < 1e-6) push.set(0, -1, 0); push.normalize();
    const meshes: THREE.Mesh[] = [];
    this.chassis.traverse((o) => { if ((o as THREE.Mesh).isMesh && o.visible) { let w: THREE.Object3D | null = o; while (w) { if (wheels.has(w)) return; w = w.parent; } meshes.push(o as THREE.Mesh); } });
    for (const m of meshes) {
      if (!m.geometry.attributes.position || (m.material as THREE.Material & { isMeshBasicMaterial?: boolean }).isMeshBasicMaterial) continue;
      if (!m.userData.ownGeo) { m.userData.origGeo = m.geometry; m.geometry = m.geometry.clone(); m.userData.ownGeo = true; }
      const inv = _dm.copy(m.matrixWorld).invert(); const pl = _dl.copy(at).applyMatrix4(inv);
      const sc = _ds.setFromMatrixScale(m.matrixWorld).x || 1; const r = radius / sc;
      const dl = _dd.copy(push).transformDirection(inv).multiplyScalar(amount / sc);
      if (!m.geometry.index && (m.material === this.paint || m.material === trimMat || m === this.head || m === this.tail)) refineNear(m.geometry, pl, r, 0.16 / sc);
      const pos = m.geometry.attributes.position as THREE.BufferAttribute; const moved = new Uint8Array(pos.count); let any = false;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i); const d = Math.hypot(x - pl.x, y - pl.y, z - pl.z); if (d >= r) continue;
        const f = (1 - d / r) ** 2 * (0.75 + 0.55 * Math.sin(x * 13.1 + y * 7.3 + z * 9.7) * Math.sin(z * 11.3 - x * 5.1 + y * 3.7)); // uneven, like real sheet metal
        pos.setXYZ(i, x + dl.x * f, y + dl.y * f, z + dl.z * f); moved[i] = 1; any = true;
      }
      if (!any) continue;
      pos.needsUpdate = true;
      if (m.geometry.index) m.geometry.computeVertexNormals();
      else { // flat creases on the faces that moved
        const nr = m.geometry.attributes.normal as THREE.BufferAttribute | undefined;
        if (nr) for (let i = 0; i + 2 < pos.count; i += 3) {
          if (!moved[i] && !moved[i + 1] && !moved[i + 2]) continue;
          _ta.fromBufferAttribute(pos, i); _tb.fromBufferAttribute(pos, i + 1); _tc.fromBufferAttribute(pos, i + 2);
          _tb.sub(_ta); _tc.sub(_ta); _tb.cross(_tc); if (_tb.lengthSq() < 1e-12) continue; _tb.normalize();
          for (let k = 0; k < 3; k++) nr.setXYZ(i + k, _tb.x, _tb.y, _tb.z);
        }
        if (nr) nr.needsUpdate = true;
      }
      m.geometry.computeBoundingSphere();
    }
    // a hard hit cracks the windows: they go milky and stop being see-through
    if (amount > 0.12 && !this.cracked) {
      this.cracked = true; this.glassOrig = this.glassMesh.material as THREE.Material; const g = (this.glassMesh.material as THREE.MeshPhysicalMaterial).clone();
      g.color.setHex(0x9aa4ab); g.roughness = 0.55; g.opacity = Math.max(g.opacity ?? 1, 0.82); g.transparent = true;
      this.chassis.traverse((o) => { const mm = o as THREE.Mesh; if (mm.isMesh && mm.material === this.glassMesh.material && mm !== this.glassMesh) mm.material = g; });
      this.glassMesh.material = g;
    }
  }

  /** dent the body on the side that faces `dir` (world space, from the car's centre outward) */
  dentToward(dir: THREE.Vector3, amount: number) {
    const q = _dq.copy(this.group.quaternion).invert(); const l = _dl2.set(dir.x, 0, dir.z).applyQuaternion(q); l.y = 0; const n = l.length(); if (n < 1e-4) return; l.divideScalar(n);
    const hl = this.T.L / 2 - 0.05, hw = this.T.W / 2 - 0.05; const t = Math.min(hl / Math.max(Math.abs(l.x), 1e-3), hw / Math.max(Math.abs(l.z), 1e-3));
    this.chassis.updateWorldMatrix(true, false);
    this.dent(this.chassis.localToWorld(_dl2.set(l.x * t, this.T.H * 0.42, l.z * t)), amount);
  }

  /** a body shop fix: panels back in shape, new glass */
  undent() {
    if (!this.dented && !this.cracked) return;
    this.chassis.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && m.userData.ownGeo) { m.geometry.dispose(); m.geometry = m.userData.origGeo; m.userData.ownGeo = false; } });
    if (this.cracked && this.glassOrig) { const g = this.glassMesh.material; this.chassis.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && m.material === g) m.material = this.glassOrig!; }); }
    this.dented = 0; this.cracked = false; this.glassOrig = null;
  }

  /** before physics: remember the previous pose for interpolation */
  /** jump straight to the body's pose with no blend from the old one (after moving it by hand) */
  settle() { this.snap(); this.snap(); this.group.position.copy(this.cur.p); this.group.quaternion.copy(this.cur.q); }
  snap() { this.prev.p.copy(this.cur.p); this.prev.q.copy(this.cur.q); const t = this.body.translation(), q = this.body.rotation(); this.cur.p.set(t.x, t.y, t.z); this.cur.q.set(q.x, q.y, q.z, q.w); }

  /** after physics: place the meshes */
  render(alpha: number, night: number, dt: number, time: number) {
    if (this.remote && this.netTarget) {
      // remote cars: interpolated from snapshots, body kinematic-ish
      const nt = this.netTarget; this.group.position.lerp(nt.p, 1 - Math.exp(-12 * dt)); this.group.quaternion.slerp(nt.q, 1 - Math.exp(-12 * dt));
      this.body.setNextKinematicTranslation(this.group.position); this.body.setNextKinematicRotation(this.group.quaternion);
    } else {
      this.group.position.lerpVectors(this.prev.p, this.cur.p, alpha); this.group.quaternion.slerpQuaternions(this.prev.q, this.cur.q, alpha);
    }
    this.chassis.position.y = this.yOff;
    const n = this.ctrl.numWheels();
    for (let i = 0; i < n; i++) {
      const w = this.wheels[i]; const sl = this.remote ? this.rest * 0.75 : this.ctrl.wheelSuspensionLength(i) ?? this.rest;
      w.position.set(this.conn[i][0], 0.55 - sl - this.yOff, this.conn[i][1]);
      w.rotation.set(0, i < 2 ? (this.remote ? 0 : this.ctrl.wheelSteering(i) ?? 0) : 0, 0, 'YXZ');
      const spin = this.remote ? 0 : -(this.ctrl.wheelRotation(i) ?? 0);
      w.rotateZ(this.glb || this.conn[i][1] >= 0 ? spin : -spin);
    }
    if (this.heli) {
      this.heli.update(dt, this.remote ? 1 : this.fl.thr, time);
      if (!this.remote) { let sl = 0; for (let i = 0; i < n; i++) sl += this.ctrl.wheelSuspensionLength(i) ?? this.rest; this.chassis.position.y = 0.55 - sl / n - this.wr; }
    }
    if (this.plane) {
      this.plane.update(dt, this.remote ? 0.6 : this.fl.thr, this.fl.roll, this.fl.pitch, this.steer * 2);
      if (!this.remote) { let sl = 0; for (let i = 0; i < n; i++) sl += this.ctrl.wheelSuspensionLength(i) ?? this.rest; this.chassis.position.y = 0.55 - sl / n - this.wr; }
    }
    if (this.bike) {
      // lean into the turn from speed and yaw rate; the bars turn with the steering
      const v = this.remote ? 0 : this.speed(); const w = this.remote ? 0 : this.body.angvel().y;
      const want = this.dead ? 0 : clamp(-Math.atan2(v * w, 9.81), -0.72, 0.72);
      this.lean += (want - this.lean) * (1 - Math.exp(-8 * dt));
      const nose = this.remote || this.dead ? 0 : this.wheelie.update(dt, v, this.gas, !!this.ctrl.wheelIsInContact(2));
      this.bike.update(this.remote ? 0 : this.ctrl.wheelRotation(2) ?? 0, this.remote ? 0 : this.steer * 0.8, this.lean, nose);
      this.bike.root.position.set(-BIKE.wb * (Math.cos(nose) - 1), -BIKE.wb * Math.sin(nose), 0); // pivot on the rear tyre
      if (!this.remote) { let sl = 0; for (let i = 0; i < n; i++) sl += this.ctrl.wheelSuspensionLength(i) ?? this.rest; this.chassis.position.y = 0.55 - sl / n - this.wr; }
    }
    if (this.tank) {
      this.tank.update(this.remote ? 0 : this.speed() * dt, this.steer / 0.62);
      // keep the tracks on the road: follow the real suspension, not the resting guess
      if (!this.remote) { let sl = 0; for (let i = 0; i < n; i++) sl += this.ctrl.wheelSuspensionLength(i) ?? this.rest; this.chassis.position.y = 0.55 - sl / n - this.wr; }
    }
    (this.head.material as THREE.MeshStandardMaterial).emissiveIntensity = this.lightsOn || night > 0.4 ? 6 : 0;
    (this.tail.material as THREE.MeshStandardMaterial).emissiveIntensity = this.braking ? 5 : night > 0.4 ? 1.5 : 0.3;
    if (this.bar) this.bar.visible = !this.siren || Math.sin(time * 14) > 0;
    if (this.dead) this.paint.color.setRGB(0.05, 0.05, 0.05);
  }

  pos() { return this.group.position; }

  dispose(scene: THREE.Object3D) {
    scene.remove(this.group);
    this.phys.world.removeVehicleController(this.ctrl);
    this.phys.world.removeRigidBody(this.body);
    this.paint.dispose();
  }
}

export function typeIndex(id: string) { const i = CAR_TYPES.findIndex((t) => t.id === id); return i < 0 ? 0 : i; }

/** a parked, physics-free copy of a vehicle's model (for shop pictures) */
export function vehicleVisual(id: string, color?: string): THREE.Group {
  const t = typeIndex(id), T = CAR_TYPES[t]; const g = new THREE.Group(); const col = color || T.cols[0];
  if (T.shape === 'tank') { g.add(buildTank(tankPaint()).root); return g; }
  if (T.shape === 'plane') { g.add(buildPlane(planePaint()).root); return g; }
  if (T.shape === 'heli') { g.add(buildHeli(heliPaint()).root); return g; }
  if (T.shape === 'bike') { const pm = bikePaint(); pm.color.set(col); g.add(buildBike(pm).root); return g; }
  const glb = glbCar(T.id);
  if (glb) {
    const paint = new THREE.MeshPhysicalMaterial({ color: col, roughness: 0.3, metalness: 0.55, clearcoat: 0.9, clearcoatRoughness: 0.05 });
    const car = glb.template.clone(true); car.traverse((o: any) => { if (o.isMesh && /^Paint 1/.test((o.material as THREE.Material).name)) o.material = paint; }); g.add(car); return g;
  }
  const M = modelFor(t); const pm = paintMaterial(M.seams, M.belt, M.hl); pm.color.set(col);
  const pg = M.paint.clone(); const pc = pg.attributes.color as THREE.BufferAttribute; for (let i = 0; i < pc.count; i++) pc.setXYZ(i, 1, 1, 1);
  for (const [geo, mat] of [[pg, pm], [M.glass, glassMat], [M.trim, trimMat], [M.interior, interiorMat], [M.head, headMat], [M.tail, tailMat]] as [THREE.BufferGeometry, THREE.Material][]) g.add(new THREE.Mesh(geo, mat));
  const wg = wheel(M.wr, false);
  for (const [cx, cz] of [[M.wf, M.wz], [M.wf, -M.wz], [M.wb, M.wz], [M.wb, -M.wz]]) { const w = new THREE.Mesh(wg, wheelMat); w.position.set(cx, M.wr, cz); if (cz < 0) w.scale.z = -1; g.add(w); }
  return g;
}
