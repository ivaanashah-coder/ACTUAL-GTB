// The motorbike's wheelie: one quick lift of the front wheel as it passes 100 mph, and none below that.
export const WHEELIE = { speed: 100 / 2.237, rearm: 90 / 2.237, time: 0.5, angle: 0.3 }; // m/s, m/s, s, rad
export class Wheelie {
  private t = -1; private ready = true;
  /** call every frame; returns how far the nose is up, in radians */
  update(dt: number, speed: number, gas: boolean, grounded: boolean): number {
    if (speed < WHEELIE.rearm) this.ready = true;
    if (this.t < 0 && this.ready && gas && grounded && speed > WHEELIE.speed) { this.t = 0; this.ready = false; }
    if (this.t < 0) return 0;
    this.t += dt;
    if (this.t >= WHEELIE.time) { this.t = -1; return 0; }
    return WHEELIE.angle * Math.sin((Math.PI * this.t) / WHEELIE.time) ** 2;
  }
}
