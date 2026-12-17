// Ready-made car models (glTF). A car type listed in GLB_FILES uses one of its downloaded models when they have
// loaded; otherwise it falls back to the procedural body in carModels.ts. Credits: public/models/CREDITS.md
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

export interface GlbCar {
  template: THREE.Group; wr: number; conn: number[][];
  /** true when the paint is in the model's own texture, so the car keeps its own colour */
  baked: boolean;
}
interface GlbSpec {
  file: string; wheels: string[];
  /** larger textures to swap in: material name -> file in public/models */
  hd?: Record<string, string>;
  /** scale the model so it is this long (m) */
  len?: number;
}
/** car type id -> models in public/models. A model's front must face +z (glTF convention) with its wheels on y = 0.
 *  With `mix`, that share of the cars of that type keep the built-in body, for variety. */
export const GLB_FILES: Record<string, { mix?: number; models: GlbSpec[] }> = {
  sports: { models: [{ file: 'sports-coupe.glb', wheels: ['WheelFrontL', 'WheelFrontR', 'WheelRearL', 'WheelRearR'] }] },
  // street cars from kayquer/rally-cars-low-poly-3d-models on GitHub (CC0), with their HD textures
  hatch: { mix: 0.25, models: ['brigadeiro', 'fosforo', 'lampejo', 'pirulito', 'rastilho', 'cocada', 'dengo', 'bombom', 'jujuba', 'polvora'].map((n) => street(n === 'dengo' ? 'street_coupe_' + n : 'street_hatchback_' + n, 4.15)) },
  wagon: { mix: 0.5, models: [street('street_wagon_rapadura', 4.75)] },
  hybrid: { mix: 0.5, models: [street('street_minivan_pudim', 4.55)] },
};
function street(id: string, len: number): GlbSpec {
  return { file: 'street/' + id + '.glb', wheels: ['Wheel_FL', 'Wheel_FR', 'Wheel_RL', 'Wheel_RR'], len,
    hd: { Body: 'street/' + id + '_body.webp', Wheel: 'street/' + id + '_wheel.webp', Plate: 'street/' + id + '_plate.webp' } };
}
const ready = new Map<string, GlbCar[]>();
function hash(s: string) { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return (h >>> 0) / 4294967296; }
/** the model a car of this type uses; `key` (the car's id) picks one of several, and may pick the built-in body */
export function glbCar(id: string, key = ''): GlbCar | undefined {
  const list = ready.get(id); if (!list || !list.length) return undefined;
  if (!key) return list[0];
  const r = hash(key); const mix = GLB_FILES[id]?.mix ?? 0;
  if (r < mix) return undefined;
  return list[Math.min(list.length - 1, Math.floor(((r - mix) / (1 - mix)) * list.length))];
}

/** every loaded car model, for drawing them once before play starts */
export const carModels = () => [...ready.values()].flatMap((l) => l.map((c) => c.template));

export async function loadCarModels(base: string) {
  const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
  const tex = new THREE.TextureLoader();
  await Promise.all(Object.entries(GLB_FILES).map(async ([id, set]) => {
    const out: (GlbCar | null)[] = await Promise.all(set.models.map(async (spec) => {
      try {
        const g = await loader.loadAsync(base + 'models/' + spec.file);
        g.scene.getObjectByName('Shadow')?.removeFromParent(); // the game draws real shadows
        if (spec.len) {
          const b = new THREE.Box3().setFromObject(g.scene); const L = b.max.z - b.min.z;
          if (L > 0.5) g.scene.scale.setScalar(spec.len / L);
        }
        const template = new THREE.Group(); const turn = new THREE.Group(); turn.rotation.y = Math.PI / 2; // glTF +z front -> game +x front
        turn.add(g.scene); template.add(turn); template.updateMatrixWorld(true);
        const conn: number[][] = []; let wr = 0.35;
        spec.wheels.forEach((name, i) => {
          const w = g.scene.getObjectByName(name); if (!w) throw new Error('no wheel ' + name);
          const b = new THREE.Box3().setFromObject(w); const c = b.getCenter(new THREE.Vector3());
          wr = (b.max.y - b.min.y) / 2;
          const pivot = new THREE.Group(); pivot.name = 'pivot' + i; pivot.position.copy(c); template.add(pivot); template.updateMatrixWorld(true); pivot.attach(w);
          conn.push([c.x, c.z]);
        });
        const swaps: Promise<void>[] = []; const swapped = new Map<THREE.Material, THREE.Material>();
        template.traverse((o: any) => {
          if (!o.isMesh) return; o.castShadow = true; o.receiveShadow = true;
          let m = o.material as THREE.MeshStandardMaterial;
          if (m.name === 'Glass') o.userData.glass = true;
          if ((m as any).transmission) (m as any).transmission = 0;
          if (spec.hd && m.name === 'Body') {
            // the paint is in the texture: give it a clear coat so it reads as car paint, not plastic
            let p = swapped.get(m);
            if (!p) { p = new THREE.MeshPhysicalMaterial({ name: 'Body', map: m.map, roughness: 0.42, metalness: 0.15, clearcoat: 0.8, clearcoatRoughness: 0.12 }); swapped.set(m, p); }
            o.material = p; m = p as any;
          }
          const hd = spec.hd?.[m.name];
          if (hd && m.map && !m.userData.hd) {
            m.userData.hd = true; const mm = m;
            swaps.push(tex.loadAsync(base + 'models/' + hd).then((t) => {
              t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; t.anisotropy = 8; t.wrapS = mm.map!.wrapS; t.wrapT = mm.map!.wrapT;
              mm.map = t; mm.needsUpdate = true;
            }).catch(() => undefined));
          }
        });
        await Promise.all(swaps);
        return { template, wr, conn, baked: !!spec.hd };
      } catch (e) { console.warn('car model', spec.file, 'not loaded', e); return null; }
    }));
    const ok = out.filter((c): c is GlbCar => !!c);
    if (ok.length) ready.set(id, ok);
  }));
}
