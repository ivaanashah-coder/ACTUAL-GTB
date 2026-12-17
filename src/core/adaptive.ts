// Automatic resolution. Lowering the resolution only helps when pixels are what makes a frame slow, so every
// reduction is checked: if the picture got softer and the game did not get faster, full resolution comes back.
const SLOW = 1 / 50, FAST = 1 / 57, FLOOR = 0.75, WINDOW = 75, SETTLE = 12, HOLD = 60;

export class AdaptiveResolution {
  scale = 1;
  private frames: number[] = []; private skip = SETTLE; private before = 0; private good = 0; private hold = 0;

  reset() { this.scale = 1; this.frames.length = 0; this.skip = SETTLE; this.before = 0; this.good = 0; this.hold = 0; }

  /** feed one frame time in seconds; true when `scale` changed */
  sample(dt: number) {
    if (!(dt > 0) || dt > 0.25) { this.frames.length = 0; this.skip = SETTLE; return false; } // the tab was hidden or the page stalled
    this.hold = Math.max(0, this.hold - dt);
    if (this.skip > 0) { this.skip--; return false; }
    this.frames.push(dt); if (this.frames.length < WINDOW) return false;
    // the median ignores single long frames, which a lower resolution would not fix
    const mid = this.frames.sort((a, b) => a - b)[WINDOW >> 1]; this.frames.length = 0;
    if (mid > SLOW) {
      this.good = 0;
      if (this.scale > FLOOR) { if (this.hold > 0 && !this.before) return false; if (!this.before) this.before = mid; return this.set(Math.max(FLOOR, this.scale - 0.125)); }
      if (this.before && mid > this.before * 0.92) { this.before = 0; this.hold = HOLD; return this.set(1); }
      return false;
    }
    if (this.before) { this.before = 0; this.hold = HOLD; } // the reduction worked: keep it for a while
    if (mid < FAST && this.scale < 1 && this.hold <= 0 && ++this.good >= 4) { this.good = 0; return this.set(Math.min(1, this.scale + 0.125)); }
    return false;
  }
  private set(s: number) { this.skip = SETTLE; if (s === this.scale) return false; this.scale = s; return true; }
}
