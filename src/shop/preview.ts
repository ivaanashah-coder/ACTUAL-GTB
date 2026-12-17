// Renders shop pictures of the weapons from their real 3D models: a still for each card and a
// slowly turning view in the detail panel. One small WebGL renderer, used only while the shop is open.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { WEAPON_MODELS } from '../weapons/models';
import { vehicleVisual } from '../vehicles/vehicle';

export class WeaponPreview {
  private r: THREE.WebGLRenderer | null = null; private scene = new THREE.Scene(); private cam = new THREE.PerspectiveCamera(22, 1.6, 0.01, 20);
  private models = new Map<string, THREE.Object3D>(); private stills = new Map<string, string>();
  private live: { id: string; canvas: HTMLCanvasElement } | null = null; private raf = 0; private t = 0;

  private init() {
    if (this.r) return this.r;
    const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true, powerPreference: 'low-power' });
    r.setPixelRatio(1); r.setSize(480, 300, false); r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.45; r.outputColorSpace = THREE.SRGBColorSpace;
    const pm = new THREE.PMREMGenerator(r); this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.03).texture; pm.dispose();
    const key = new THREE.DirectionalLight(0xffffff, 2.2); key.position.set(-2, 3, 2); this.scene.add(key);
    const rim = new THREE.DirectionalLight(0x9fc8ff, 1.6); rim.position.set(2, 1, -3); this.scene.add(rim);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x505058, 0.9)); const fill = new THREE.DirectionalLight(0xfff2e0, 1.2); fill.position.set(-3, -1, -1); this.scene.add(fill);
    this.r = r; return r;
  }
  private model(id: string) {
    let m = this.models.get(id); if (m) return m;
    let g: THREE.Object3D | null = WEAPON_MODELS[id]?.() ?? null;
    if (!g && id.startsWith('car:')) { const v = vehicleVisual(id.slice(4)); v.rotation.y = -Math.PI / 2; g = new THREE.Group(); g.add(v); } // vehicles face +x; turn them side-on like the weapons
    if (!g) return null;
    const box = new THREE.Box3().setFromObject(g); const c = box.getCenter(new THREE.Vector3());
    const pivot = new THREE.Group(); g.position.sub(c); pivot.add(g); pivot.userData.size = box.getSize(new THREE.Vector3()); m = pivot; this.models.set(id, m); return m;
  }
  private render(id: string, w: number, h: number, turn: number) {
    const r = this.init(); const m = this.model(id); if (!m) return null;
    r.setSize(w, h, false); this.cam.aspect = w / h;
    this.scene.add(m); m.rotation.set(0, turn, 0);
    const s = m.userData.size as THREE.Vector3; const span = Math.max(s.z * 1.08, s.y * 1.8 * this.cam.aspect);
    const d = span / 2 / Math.tan(THREE.MathUtils.degToRad(this.cam.fov / 2)) / this.cam.aspect * 1.05;
    this.cam.near = d * 0.02; this.cam.far = d * 3; this.cam.position.set(-d * 0.96, d * 0.2, d * 0.12); this.cam.lookAt(0, 0, 0); this.cam.updateProjectionMatrix();
    r.render(this.scene, this.cam); this.scene.remove(m); return r.domElement;
  }
  /** a still picture of the weapon (data URL), or null when it has no model */
  still(id: string) {
    let u = this.stills.get(id); if (u) return u;
    const c = this.render(id, 320, 200, 0.18); if (!c) return null;
    u = c.toDataURL('image/png'); this.stills.set(id, u); return u;
  }
  /** turn the weapon slowly in this canvas until stop() or another start() */
  start(id: string, canvas: HTMLCanvasElement) {
    this.live = { id, canvas }; if (this.raf) return;
    let last = performance.now();
    const loop = (now: number) => {
      if (!this.live || !this.live.canvas.isConnected) { this.raf = 0; this.live = null; return; }
      this.t += Math.min(0.05, (now - last) / 1000); last = now;
      const { id, canvas } = this.live; const src = this.render(id, canvas.width, canvas.height, Math.sin(this.t * 0.7) * 0.75 + 0.15);
      const x = canvas.getContext('2d')!; x.clearRect(0, 0, canvas.width, canvas.height); if (src) x.drawImage(src, 0, 0);
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }
  stop() { this.live = null; }
}
