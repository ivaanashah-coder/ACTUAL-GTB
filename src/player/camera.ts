// Third-person camera: over-the-shoulder on foot (with aim and sniper scope), chase and
// in-car views when driving. Pulls in when a wall is between the camera and the player.
import * as THREE from 'three';
import { Physics, G, groups } from '../physics/physics';
import { clamp, damp, angDiff } from '../core/math';

export type CarView = 'chase' | 'far' | 'hood' | 'interior';
export class CameraRig {
  yaw = 0; pitch = 0.15; dist = 4.2; aim = 0; carView: CarView = 'chase'; scope = 0;
  private pos = new THREE.Vector3(); private look = new THREE.Vector3(); private carYaw = 0; private free = 0;
  constructor(public cam: THREE.PerspectiveCamera, public phys: Physics, public baseFov = 70) {}

  mouse(dx: number, dy: number, sens: number, invert: boolean) {
    const s = sens * 0.0022 * (this.scope > 0.5 ? 0.18 : this.aim > 0.5 ? 0.6 : 1);
    this.yaw -= dx * s; this.pitch = clamp(this.pitch + (invert ? -dy : dy) * s, -1.2, 1.35); if (Math.abs(dx) + Math.abs(dy) > 0) this.free = 1.6;
  }
  cycleCar() { const order: CarView[] = ['chase', 'far', 'hood', 'interior']; this.carView = order[(order.indexOf(this.carView) + 1) % order.length]; }

  /** forward vector of the aim (where bullets go) */
  aimDir(out = new THREE.Vector3()) { return out.set(0, 0, -1).applyQuaternion(this.cam.quaternion); }

  onFoot(dt: number, eye: THREE.Vector3, aiming: boolean, scoped: boolean, exclude: any) {
    this.aim = damp(this.aim, aiming ? 1 : 0, 12, dt); this.scope = damp(this.scope, scoped ? 1 : 0, 14, dt);
    const d = THREE.MathUtils.lerp(this.dist, 1.6, this.aim);
    const side = 0.55 * this.aim + 0.25;
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const back = new THREE.Vector3(-Math.sin(this.yaw) * cp, sp, -Math.cos(this.yaw) * cp);
    const right = new THREE.Vector3(-Math.cos(this.yaw), 0, Math.sin(this.yaw));
    const pivot = eye.clone().addScaledVector(right, side).add(new THREE.Vector3(0, 0.1, 0));
    let want = pivot.clone().addScaledVector(back, d);
    if (this.scope > 0.5) want = eye.clone().add(new THREE.Vector3(0, 0.05, 0)).addScaledVector(back, -0.4);
    const dir = want.clone().sub(pivot); const len = dir.length(); dir.normalize();
    const hit = this.phys.ray(pivot, dir, len + 0.3, groups(G.WORLD, G.WORLD | G.VEH | G.PROP), exclude);
    if (hit && this.scope < 0.5) want = pivot.clone().addScaledVector(dir, Math.max(0.3, hit.t - 0.3));
    this.pos.copy(want);
    this.cam.position.copy(this.pos);
    this.look.copy(pivot).addScaledVector(back, -20);
    this.cam.lookAt(this.look);
    this.cam.fov = THREE.MathUtils.lerp(THREE.MathUtils.lerp(this.baseFov, this.baseFov * 0.75, this.aim), 70 / 6, this.scope);
    this.cam.updateProjectionMatrix();
  }

  inCar(dt: number, carPos: THREE.Vector3, carQuat: THREE.Quaternion, carYaw: number, speed: number, seat: THREE.Vector3, len: number, exclude: any) {
    this.free = Math.max(0, this.free - dt);
    this.carYaw += angDiff(this.carYaw, carYaw) * (1 - Math.exp(-4 * dt));
    if (this.free <= 0) { this.yaw += angDiff(this.yaw, this.carYaw + Math.PI / 2 * 0 ) * (1 - Math.exp(-3 * dt)); this.pitch = damp(this.pitch, 0.18, 2, dt); }
    const spd = Math.abs(speed);
    if (this.carView === 'interior' || this.carView === 'hood') {
      const local = this.carView === 'interior' ? seat.clone().add(new THREE.Vector3(0, 0.55, 0)) : new THREE.Vector3(len * 0.18, 1.25, 0);
      this.cam.position.copy(local.applyQuaternion(carQuat).add(carPos));
      const fwd = new THREE.Vector3(1, 0, 0).applyQuaternion(carQuat);
      const yawOff = this.free > 0 ? angDiff(Math.atan2(fwd.x, fwd.z), this.yaw) : 0;
      const look = fwd.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), yawOff); look.y -= this.free > 0 ? this.pitch - 0.18 : 0.05;
      this.cam.lookAt(this.cam.position.clone().add(look));
      this.cam.fov = this.baseFov + spd * 0.12;
    } else {
      const d = (this.carView === 'far' ? 11 : 6.8) + len * 0.4 + spd * 0.03; const h = this.carView === 'far' ? 3.6 : 2.1;
      const yaw = this.free > 0 ? this.yaw : this.carYaw;
      // car model faces +x: behind the car is -x rotated by yaw
      const back = new THREE.Vector3(-Math.cos(yaw), 0, Math.sin(yaw));
      if (this.free <= 0) this.yaw = yaw;
      const pivot = carPos.clone().add(new THREE.Vector3(0, 1.3, 0));
      let want = pivot.clone().addScaledVector(back, d * Math.cos(this.pitch * 0.6)).add(new THREE.Vector3(0, h - 1.3 + Math.sin(this.pitch) * d * 0.5, 0));
      const dir = want.clone().sub(pivot); const l = dir.length(); dir.normalize();
      const hit = this.phys.ray(pivot, dir, l, groups(G.WORLD, G.WORLD | G.PROP), exclude);
      if (hit) want = pivot.clone().addScaledVector(dir, Math.max(1, hit.t - 0.4));
      this.pos.lerp(want, 1 - Math.exp(-10 * dt)); if (this.pos.distanceToSquared(want) > 400) this.pos.copy(want);
      this.cam.position.copy(this.pos); this.cam.lookAt(pivot.clone().addScaledVector(back, -4));
      this.cam.fov = this.baseFov + spd * 0.18;
    }
    this.cam.updateProjectionMatrix();
  }
  /** camera yaw in the on-foot convention (0 = looking down +z) */
  footYaw() { return this.yaw; }
  syncFromCar(carYaw: number) { this.carYaw = carYaw; }
}
