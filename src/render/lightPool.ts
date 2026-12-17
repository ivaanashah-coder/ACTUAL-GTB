// A fixed set of real point lights shared by every lamp, porch light and glow in the world.
// Three.js compiles the number of lights into every shader, so adding and removing lights makes
// the game stall while all shaders recompile, and each light costs every pixel. Instead, world
// objects register "virtual" lights here and the few real lights move to the brightest ones
// nearest the camera.
import * as THREE from 'three';

interface Virtual { light: THREE.PointLight; parent: THREE.Object3D | null }

export class LightPool {
  readonly real: THREE.PointLight[] = [];
  private virt = new Set<Virtual>();
  private t = 0;
  private _p = new THREE.Vector3();

  constructor(scene: THREE.Scene, n = 4) {
    for (let i = 0; i < n; i++) { const l = new THREE.PointLight(0xffffff, 0, 10, 2); l.castShadow = false; this.real.push(l); scene.add(l); }
  }

  /** register a light; its position is local to `parent` (or world when parent is null). Returns it for intensity updates. */
  add(light: THREE.PointLight, parent: THREE.Object3D | null = null) { const v = { light, parent }; this.virt.add(v); return () => this.virt.delete(v); }

  /** street lamps at night: the nearest also light people and cars, not only the ground */
  private lampLight = new THREE.PointLight(0xffb36a, 0, 15, 2);
  update(dt: number, cam: THREE.Vector3, lamps: { x: number; y: number; z: number }[] = [], night = 0) {
    this.t -= dt; if (this.t > 0) return; this.t = 0.25;
    const cands: { v: Virtual; s: number; p: THREE.Vector3 }[] = [];
    if (night > 0.05) { this.lampLight.intensity = 16 * night; const lv = { light: this.lampLight, parent: null }; for (const l of lamps) { const d = Math.hypot(l.x - cam.x, l.y - cam.y, l.z - cam.z); if (d < 45) cands.push({ v: lv, s: d / 15, p: new THREE.Vector3(l.x, l.y - 0.3, l.z) }); } }
    for (const v of this.virt) {
      if (v.light.intensity <= 0.01) continue;
      const p = v.parent ? v.parent.localToWorld(this._p.copy(v.light.position)).clone() : v.light.position.clone();
      const d = p.distanceTo(cam); if (d > 140) continue;
      cands.push({ v, s: d / Math.max(1, v.light.distance), p });
    }
    cands.sort((a, b) => a.s - b.s);
    this.real.forEach((r, i) => {
      const c = cands[i]; if (!c) { r.intensity = 0; return; }
      r.position.copy(c.p); r.color.copy(c.v.light.color); r.distance = c.v.light.distance; r.decay = c.v.light.decay; r.intensity = c.v.light.intensity;
    });
  }
}

/** the game's pool, set up by the renderer */
export let lightPool: LightPool | null = null;
export function setLightPool(p: LightPool) { lightPool = p; }
/** register a light with the pool instead of adding it to the scene */
export function virtualLight(light: THREE.PointLight, parent: THREE.Object3D | null = null) { return lightPool ? lightPool.add(light, parent) : () => {}; }
