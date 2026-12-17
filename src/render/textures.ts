// Real photo textures that replace the procedural (code-drawn) ones when they are present.
//
// Drop image files into public/textures/ and list them in public/textures/textures.json
// (`npm run textures` writes that file for you from the file names). Each slot is optional:
// a missing slot keeps the procedural look. See public/textures/README.md.
import * as THREE from 'three';

export const SLOTS = ['grass', 'asphalt', 'concrete', 'brick', 'siding', 'shingles', 'wood'] as const;
export type Slot = (typeof SLOTS)[number];

/** how many metres one copy of the image covers, unless textures.json says otherwise */
export const DEFAULT_METRES: Record<Slot, number> = { grass: 3, asphalt: 4, concrete: 3, brick: 2, siding: 2.4, shingles: 3, wood: 2 };

export interface ManifestEntry { file: string; metres?: number; normal?: string; }
export interface LoadedTex { map: THREE.Texture; normal?: THREE.Texture; metres: number; }

const blank = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1); blank.needsUpdate = true;

/** uniforms the ground shader reads: samplers for grass / asphalt / concrete, on-flags and metres per image */
export const TEXU = {
  tGrass: { value: blank as THREE.Texture }, tAsph: { value: blank as THREE.Texture }, tConc: { value: blank as THREE.Texture },
  uTexOn: { value: new THREE.Vector3() }, uTexM: { value: new THREE.Vector3(DEFAULT_METRES.grass, DEFAULT_METRES.asphalt, DEFAULT_METRES.concrete) },
};

const got = new Map<Slot, LoadedTex>();
const waiting = new Map<Slot, ((t: LoadedTex) => void)[]>();

/** run cb when (or as soon as) the photo texture for a slot is loaded; never runs if the slot has no file */
export function whenTexture(slot: Slot, cb: (t: LoadedTex) => void) {
  const t = got.get(slot); if (t) { cb(t); return; }
  if (!waiting.has(slot)) waiting.set(slot, []); waiting.get(slot)!.push(cb);
}

/**
 * Point a material that used a procedural map at the photo instead. `uvPerMetre` is how many UV units the mesh
 * uses per metre (the procedural repeat); the photo is scaled so one copy spans `metres`. `keepTint` keeps the
 * material colour as a paint tint (siding), otherwise the photo shows its own colour.
 */
export function useTexture(m: THREE.MeshStandardMaterial, t: LoadedTex, uvPerMetre: [number, number], keepTint = false) {
  const old = m.map; const rx = old ? old.repeat.x : 1, ry = old ? old.repeat.y : 1;
  const map = t.map.clone(); map.repeat.set(rx / (uvPerMetre[0] * t.metres), ry / (uvPerMetre[1] * t.metres)); map.needsUpdate = true;
  m.map = map;
  if (t.normal) { const n = t.normal.clone(); n.repeat.copy(map.repeat); n.needsUpdate = true; m.normalMap = n; m.bumpMap = null; }
  if (!keepTint) m.color.set(0xffffff);
  m.needsUpdate = true;
}

export async function loadTextures(anisotropy = 8): Promise<Slot[]> {
  let man: Partial<Record<Slot, ManifestEntry>>;
  try {
    const r = await fetch('textures/textures.json', { cache: 'no-cache' });
    if (!r.ok) return [];
    man = await r.json();
  } catch { return []; }
  const loader = new THREE.TextureLoader();
  const prep = (t: THREE.Texture, srgb: boolean) => { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = anisotropy; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
  await Promise.all(SLOTS.filter((s) => man[s]?.file).map(async (s) => {
    const e = man[s]!;
    try {
      const map = prep(await loader.loadAsync('textures/' + e.file), true);
      const normal = e.normal ? prep(await loader.loadAsync('textures/' + e.normal), false) : undefined;
      const rec: LoadedTex = { map, normal, metres: e.metres ?? DEFAULT_METRES[s] };
      got.set(s, rec);
      if (s === 'grass') { TEXU.tGrass.value = map; TEXU.uTexOn.value.x = 1; TEXU.uTexM.value.x = rec.metres; }
      if (s === 'asphalt') { TEXU.tAsph.value = map; TEXU.uTexOn.value.y = 1; TEXU.uTexM.value.y = rec.metres; }
      if (s === 'concrete') { TEXU.tConc.value = map; TEXU.uTexOn.value.z = 1; TEXU.uTexM.value.z = rec.metres; }
      for (const cb of waiting.get(s) ?? []) cb(rec);
      waiting.delete(s);
    } catch (err) { console.warn(`[textures] could not load ${s} (${e.file})`, err); }
  }));
  const on = [...got.keys()];
  if (on.length) console.info('[textures] photo textures in use:', on.join(', '));
  return on;
}
