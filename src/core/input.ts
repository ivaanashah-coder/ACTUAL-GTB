// Keyboard, mouse (pointer lock) and gamepad state.
/** true when the key press is going into a text box, so no game shortcut may use it */
export function isTyping(e: Event) {
  const t = e.target as HTMLElement | null;
  if (!t) return false;
  return t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable;
}
/** tap a key twice quickly, holding the second tap: stays on until that key is let go */
export class DoubleTap {
  on = false;
  private code = ''; private at = -Infinity;
  private gap: number;
  constructor(gap = 350) { this.gap = gap; }
  press(code: string, t: number) { this.on = code === this.code && t - this.at <= this.gap; this.code = code; this.at = t; }
  release(code: string) { if (code === this.code) this.on = false; }
  /** focus went elsewhere: forget the taps */
  reset() { this.on = false; this.at = -Infinity; }
}
export class Input {
  keys = new Set<string>();
  pressed = new Set<string>();      // went down this frame
  mouse = { dx: 0, dy: 0, left: false, right: false, leftPressed: false, wheel: 0 };
  private run = new DoubleTap();     // forward twice = sprint
  locked = false;
  enabled = true;                    // false while menus capture input
  private canvas: HTMLElement;
  constructor(canvas: HTMLElement) {
    this.canvas = canvas;
    addEventListener('keydown', (e) => {
      if (isTyping(e)) return;
      if (!this.keys.has(e.code)) { this.pressed.add(e.code); if (!e.repeat && (e.code === 'KeyW' || e.code === 'ArrowUp')) this.run.press(e.code, e.timeStamp); }
      this.keys.add(e.code);
      if (['Space', 'ArrowUp', 'ArrowDown', 'Tab'].includes(e.code)) e.preventDefault();
    });
    addEventListener('keyup', (e) => { this.keys.delete(e.code); this.run.release(e.code); });
    addEventListener('focusin', (e) => { if (isTyping(e)) { this.keys.clear(); this.pressed.clear(); this.run.reset(); } });
    addEventListener('blur', () => { this.keys.clear(); this.run.reset(); this.mouse.left = this.mouse.right = false; });
    addEventListener('mousemove', (e) => { if (this.locked) { this.mouse.dx += e.movementX; this.mouse.dy += e.movementY; } });
    canvas.addEventListener('mousedown', (e) => {
      if (!this.locked && this.enabled) { this.lock(); return; }
      if (e.button === 0) { this.mouse.left = true; this.mouse.leftPressed = true; }
      if (e.button === 2) this.mouse.right = true;
    });
    addEventListener('mouseup', (e) => { if (e.button === 0) this.mouse.left = false; if (e.button === 2) this.mouse.right = false; });
    addEventListener('wheel', (e) => { this.mouse.wheel += Math.sign(e.deltaY || (e.shiftKey ? e.deltaX : 0)); }, { passive: true });
    addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('pointerlockchange', () => { this.locked = document.pointerLockElement === this.canvas; });
  }
  lock() { (this.canvas as any).requestPointerLock?.({ unadjustedMovement: true })?.catch?.(() => (this.canvas as any).requestPointerLock()); }
  unlock() { if (document.pointerLockElement) document.exitPointerLock(); }
  down(...codes: string[]) { return this.enabled && codes.some((c) => this.keys.has(c)); }
  sprinting() { return this.enabled && this.run.on; }
  hit(...codes: string[]) { return codes.some((c) => this.pressed.has(c)); }
  axis(neg: string[], pos: string[]) { return (this.down(...pos) ? 1 : 0) - (this.down(...neg) ? 1 : 0); }
  endFrame() { this.pressed.clear(); this.mouse.dx = this.mouse.dy = 0; this.mouse.leftPressed = false; this.mouse.wheel = 0; }
}
