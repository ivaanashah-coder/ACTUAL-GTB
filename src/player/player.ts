// On-foot player: Rapier kinematic character controller (steps, slopes, sliding along walls)
// driving the procedural avatar.
import * as THREE from 'three';
import { RAPIER, Physics, G, groups } from '../physics/physics';
import { Avatar } from './avatar';
import { damp, angDiff } from '../core/math';
const _fq = new THREE.Quaternion(), _fe = new THREE.Euler();

export interface MoveInput { fwd: number; right: number; sprint: boolean; jump: boolean; crouch: boolean; camYaw: number; aiming: boolean }

export class Player {
  avatar = new Avatar();
  body: RAPIER.RigidBody; collider: RAPIER.Collider; cc: RAPIER.KinematicCharacterController;
  vel = new THREE.Vector3(); yaw = 0; grounded = false; health = 100; armor = 0; dead = false;
  pos = new THREE.Vector3(); private prev = new THREE.Vector3(); private cur = new THREE.Vector3();
  crouch = false; inVehicle = false; airTime = 0; punchT = 0;
  /** fitness from the gym, 0..10: runs faster, hits harder, bigger arms */
  fit = Math.min(10, Number(localStorage.getItem('gtb_fit')) || 0);
  /** seconds left in the lifting pose at a gym, and how high the dumbbells are (0..1) */
  gym = 0; curl = 0; private bells: THREE.Object3D[] = [];
  /** sitting in a cinema seat; walking off stands you up */
  seat = false; private seatHid = false;
  /** standing still for a while: look around, check the time, roll the neck */
  private idleT = 0; private fidget = -1; private fidT = 0; private fidJ: { o: THREE.Object3D; clean: THREE.Quaternion }[] = []; private fidOn = false;
  /** seconds the parachute has been open (0: closed); chuteReady is set by the game when high enough to open it */
  chute = 0; chuteReady = false;
  /** how deep the feet stand in water (set by the game each step; 0 on land), and whether that is out of
   *  depth: then the player swims, slowly, can't jump, and lands from a fall without getting hurt */
  water = 0; get swimming() { return this.water > 0.95; } private swimHid = false;
  readonly R = 0.32; readonly HH = 0.58;

  constructor(public phys: Physics, x: number, y: number, z: number) {
    this.body = phys.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(x, y + this.HH + this.R, z));
    this.collider = phys.world.createCollider(RAPIER.ColliderDesc.capsule(this.HH, this.R).setCollisionGroups(groups(G.PLAYER, G.WORLD | G.VEH | G.PROP)), this.body);
    this.cc = phys.world.createCharacterController(0.03);
    this.cc.enableAutostep(0.45, 0.2, true); this.cc.enableSnapToGround(0.4);
    this.cc.setMaxSlopeClimbAngle((50 * Math.PI) / 180); this.cc.setMinSlopeSlideAngle((40 * Math.PI) / 180);
    this.cc.setApplyImpulsesToDynamicBodies(true); this.cc.setCharacterMass(80);
    this.cur.set(x, y + this.HH + this.R, z); this.prev.copy(this.cur);
  }

  step(h: number, inp: MoveInput) {
    if (this.inVehicle || this.dead) return;
    this.prev.copy(this.cur);
    let speed = inp.crouch ? 1.8 : inp.sprint ? 7.2 * (1 + 0.025 * this.fit) : 4.2;
    if (this.swimming) speed = (inp.sprint ? 3.3 : 1.5) * (1 + 0.02 * this.fit); // W W: sprint the crawl
    else if (this.water > 0.25) speed *= 1 - 0.45 * (this.water / 1.3); // wading
    const fx = Math.sin(inp.camYaw), fz = Math.cos(inp.camYaw);
    let mx = fx * inp.fwd - fz * inp.right, mz = fz * inp.fwd + fx * inp.right;
    const l = Math.hypot(mx, mz); if (l > 1) { mx /= l; mz /= l; }
    if (!this.grounded && inp.jump && !this.chute && this.chuteReady) this.chute = 1e-3;
    if (this.chute > 0) {
      // under the canopy: it flies forward on its own; A and D turn it, W dives faster, S flares to slow the fall
      this.chute += h; this.airTime = 0;
      this.yaw -= inp.right * 1.25 * h;
      const fwd = 8.5 + inp.fwd * 4, sink = inp.fwd < 0 ? 2.8 : 4.8 + inp.fwd * 2.5;
      this.vel.x = damp(this.vel.x, Math.sin(this.yaw) * fwd, 1.6, h); this.vel.z = damp(this.vel.z, Math.cos(this.yaw) * fwd, 1.6, h);
      this.vel.y = damp(this.vel.y, -sink, 2.4, h);
    } else {
    const k = this.swimming ? 2.2 : this.grounded ? 12 : 2.5; // in the water you glide on between strokes
    this.vel.x = damp(this.vel.x, mx * speed * (inp.aiming && !this.swimming ? 0.6 : 1), k, h);
    this.vel.z = damp(this.vel.z, mz * speed * (inp.aiming && !this.swimming ? 0.6 : 1), k, h);
    if (this.grounded && inp.jump && this.water < 0.6) { this.vel.y = 5.6; this.grounded = false; }
    this.vel.y -= 18 * h; if (this.vel.y < -40) this.vel.y = -40;
    }
    const want = { x: this.vel.x * h, y: this.vel.y * h, z: this.vel.z * h };
    this.cc.computeColliderMovement(this.collider, want, undefined, groups(G.PLAYER, G.WORLD | G.VEH | G.PROP));
    const mv = this.cc.computedMovement(); const was = this.grounded;
    this.grounded = this.cc.computedGrounded();
    if (this.grounded && this.chute > 0) this.chute = 0; // landed: the canopy comes down
    if (this.grounded && this.vel.y < 0) { if (!was && this.airTime > 0.9 && this.water < 0.8) this.hurt(Math.min(100, (this.airTime - 0.9) * 90)); this.vel.y = -1; this.airTime = 0; } else this.airTime += h;
    if (mv.y > want.y + 1e-4 && this.vel.y > 0 && Math.abs(mv.y) < 1e-3) this.vel.y = 0; // head bump
    const t = this.body.translation();
    this.body.setNextKinematicTranslation({ x: t.x + mv.x, y: t.y + mv.y, z: t.z + mv.z });
    this.cur.set(t.x + mv.x, t.y + mv.y, t.z + mv.z);
    // facing: movement direction, or the camera while aiming
    const target = this.chute > 0 ? this.yaw : inp.aiming && !this.swimming ? inp.camYaw : l > 0.1 ? Math.atan2(mx, mz) : this.yaw;
    this.yaw += angDiff(this.yaw, target) * (1 - Math.exp(-(inp.aiming ? 25 : 10) * h));
    this.crouch = inp.crouch;
    if (this.punchT > 0) this.punchT -= h;
  }

  teleport(x: number, y: number, z: number) {
    this.body.setTranslation({ x, y: y + this.HH + this.R + 0.05, z }, true); this.body.setNextKinematicTranslation({ x, y: y + this.HH + this.R + 0.05, z });
    this.cur.set(x, y + this.HH + this.R + 0.05, z); this.prev.copy(this.cur); this.vel.set(0, 0, 0);
  }
  setCollide(on: boolean) { this.collider.setEnabled(on); }

  hurt(n: number) {
    if (this.dead) return 0; let a = Math.min(this.armor, n * 0.7); this.armor -= a; n -= a; this.health = Math.max(0, this.health - n);
    if (this.health <= 0) this.dead = true; return n;
  }

  /** how far the figure is drawn above the physics feet (standing on raised sidewalk paving) */
  lift = 0;
  /** pitch: where the player aims, positive up */
  render(alpha: number, dt: number, aiming: boolean, pitch: number) {
    this.pos.lerpVectors(this.prev, this.cur, alpha);
    this.avatar.root.position.set(this.pos.x, this.pos.y - this.HH - this.R + this.lift - (this.seat ? 0.46 : 0), this.pos.z);
    this.avatar.root.rotation.y = this.yaw;
    const sp = Math.hypot(this.vel.x, this.vel.z);
    if (this.fidOn) { for (const j of this.fidJ) j.o.quaternion.copy(j.clean); this.fidOn = false; }
    const swim = this.swimming && this.chute === 0;
    this.avatar.animate(dt, sp, { grounded: this.grounded || this.airTime < 0.15, aiming: aiming && !swim, pitch, crouch: this.crouch && !swim, punch: this.punchT, vel: this.vel, vy: this.vel.y, hang: this.chute > 0, swim });
    if (swim !== this.swimHid) { this.swimHid = swim; if (this.avatar.weaponMesh) this.avatar.weaponMesh.visible = !swim; } // the gun stays out of the water
    const A = this.avatar; const bulk = 1 + 0.018 * this.fit; A.armL.scale.set(bulk, 1, bulk); A.armR.scale.set(bulk, 1, bulk);
    if (sp > 0.6) { this.gym = 0; this.seat = false; }
    this.idleFidget(dt, sp, aiming);
    if (this.seat) this.sitPose();
    else if (this.seatHid) { this.seatHid = false; if (A.weaponMesh) A.weaponMesh.visible = true; }
    if (this.gym > 0) this.liftPose(dt);
    else if (this.bells.length && this.bells[0].visible) { for (const b of this.bells) b.visible = false; if (A.weaponMesh) A.weaponMesh.visible = true; }
  }
  private idleFidget(dt: number, sp: number, aiming: boolean) {
    const A = this.avatar;
    if (sp > 0.15 || aiming || !this.grounded || this.water > 0.3 || this.crouch || this.gym > 0 || this.seat || this.punchT > 0 || this.inVehicle || this.dead) { this.idleT = 0; this.fidget = -1; return; }
    this.idleT += dt;
    if (this.fidget < 0) { if (this.idleT > 7) { this.fidget = Math.floor(Math.random() * 3); this.fidT = 0; } else return; }
    this.fidT += dt; const D = this.fidget === 1 ? 3.2 : 3.6, t = this.fidT;
    if (t > D) { this.fidget = -1; this.idleT = 2 + Math.random() * 3; return; }
    const w = Math.min(1, t / 0.5, (D - t) / 0.5); const ss = w * w * (3 - 2 * w);
    if (!this.fidJ.length) this.fidJ = [A.head, A.neck, A.armL, A.foreL, A.torso].map((o) => ({ o, clean: new THREE.Quaternion() }));
    for (const j of this.fidJ) j.clean.copy(j.o.quaternion);
    const turn = (o: THREE.Object3D, x: number, y: number, z: number) => o.quaternion.multiply(_fq.setFromEuler(_fe.set(x * ss, y * ss, z * ss)));
    if (this.fidget === 0) { // look around: left, then right, then back
      const y = Math.sin(t / D * Math.PI * 2) * 0.75; turn(A.neck, 0, y * 0.4, 0); turn(A.head, -0.05, y * 0.6, 0); turn(A.torso, 0, y * 0.15, 0);
    } else if (this.fidget === 1) { // check the watch on the left wrist
      turn(A.armL, -0.45, -0.7, 0.05); turn(A.foreL, -1.8, 0, 0); turn(A.head, 0.45, 0.3, 0); turn(A.neck, 0.15, 0.1, 0);
    } else { // roll the neck and the shoulders
      const r = t * 2.4; turn(A.neck, 0.15 * Math.max(0, Math.sin(r)), 0, 0.28 * Math.cos(r)); turn(A.head, 0.1 * Math.sin(r), 0, 0.15 * Math.cos(r)); turn(A.torso, -0.04, 0, 0);
      turn(A.armL, 0.12 * Math.sin(r * 0.5), 0, 0.06);
    }
    this.fidOn = true;
  }
  /** sitting: thighs level, shins down, hands resting on the knees */
  private sitPose() {
    const A = this.avatar;
    A.legL.rotation.set(-1.5, 0, 0.07); A.legR.rotation.set(-1.5, 0, -0.07);
    A.shinL.rotation.set(1.45, 0, 0); A.shinR.rotation.set(1.45, 0, 0);
    A.armL.rotation.set(-0.45, 0, 0.12); A.armR.rotation.set(-0.45, 0, -0.12);
    A.foreL.rotation.set(-0.75, 0, 0); A.foreR.rotation.set(-0.75, 0, 0);
    A.torso.rotation.x = -0.06; A.hips.rotation.x = 0;
    if (A.weaponMesh) A.weaponMesh.visible = false; this.seatHid = true;
  }
  /** dumbbell curls: arms down at the sides, forearms come up on each rep */
  private liftPose(dt: number) {
    const A = this.avatar; this.gym -= dt; this.curl = Math.max(0, this.curl - dt * 1.4);
    if (!this.bells.length) {
      const iron = new THREE.MeshStandardMaterial({ color: 0x1a1a1c, roughness: 0.45, metalness: 0.6 }), bar = new THREE.MeshStandardMaterial({ color: 0xb8b8bc, roughness: 0.25, metalness: 0.9 });
      for (const w of [A.wristL, A.wristR]) {
        const g = new THREE.Group(); const b = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.26, 10), bar); b.rotation.z = Math.PI / 2; g.add(b);
        for (const x of [-0.1, 0.1]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.05, 16), iron); p.rotation.z = Math.PI / 2; p.position.x = x; g.add(p); }
        g.position.set(0, -0.07, 0.02); w.add(g); this.bells.push(g);
      }
    }
    for (const b of this.bells) b.visible = true; if (A.weaponMesh) A.weaponMesh.visible = false;
    const c = Math.sin(Math.min(1, this.curl) * Math.PI); // up and back down
    A.armL.rotation.set(0.12 - c * 0.15, 0, 0.1); A.armR.rotation.set(0.12 - c * 0.15, 0, -0.1);
    A.foreL.rotation.set(-0.25 - c * 1.9, 0, 0); A.foreR.rotation.set(-0.25 - c * 1.9, 0, 0);
    A.torso.rotation.x += (0.04 - c * 0.06 - A.torso.rotation.x) * 0.5;
  }
  feet() { return new THREE.Vector3(this.pos.x, this.pos.y - this.HH - this.R, this.pos.z); }
  eye() { return new THREE.Vector3(this.pos.x, this.pos.y + 0.6 - (this.crouch && !this.swimming ? 0.3 : 0) + Math.min(0, this.lift) * 0.75, this.pos.z); }
}
