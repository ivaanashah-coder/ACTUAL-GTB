// Merge the many small static meshes of a hand-built model into one mesh per material, so a
// house is a handful of draw calls instead of hundreds.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export function mergeStatic(root: THREE.Object3D, keep?: (m: THREE.Mesh) => boolean) {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const groups = new Map<string, { mat: THREE.Material; cast: boolean; recv: boolean; geos: THREE.BufferGeometry[]; meshes: THREE.Mesh[] }>();
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || (m as any).isInstancedMesh || (m as any).isSkinnedMesh || Array.isArray(m.material) || !m.visible || keep?.(m)) return;
    const g = m.geometry; if (!g?.attributes.position || g.morphAttributes.position) return;
    const attrs = Object.keys(g.attributes).sort().map((k) => k + g.attributes[k].itemSize).join(',');
    const key = m.material.uuid + '|' + m.castShadow + m.receiveShadow + '|' + attrs + '|' + !!g.index + '|' + (m.renderOrder || 0);
    let e = groups.get(key); if (!e) groups.set(key, (e = { mat: m.material, cast: m.castShadow, recv: m.receiveShadow, geos: [], meshes: [] }));
    const c = g.clone(); c.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld));
    // a mirrored transform flips the winding; keep faces pointing out
    if (m.matrixWorld.determinant() < 0) flip(c);
    for (const k of Object.keys(c.morphAttributes)) delete c.morphAttributes[k];
    e.geos.push(c); e.meshes.push(m);
  });
  let removed = 0;
  for (const e of groups.values()) {
    if (e.meshes.length < 2) { e.geos.forEach((g) => g.dispose()); continue; }
    const merged = mergeGeometries(e.geos, false); e.geos.forEach((g) => g.dispose());
    if (!merged) continue;
    for (const m of e.meshes) { m.parent?.remove(m); removed++; }
    const mm = new THREE.Mesh(merged, e.mat); mm.castShadow = e.cast; mm.receiveShadow = e.recv; mm.name = 'merged'; root.add(mm);
  }
  return removed;
}

function flip(g: THREE.BufferGeometry) {
  if (g.index) { const a = g.index.array as any; for (let i = 0; i < a.length; i += 3) { const t = a[i + 1]; a[i + 1] = a[i + 2]; a[i + 2] = t; } g.index.needsUpdate = true; return; }
  for (const k of Object.keys(g.attributes)) {
    const at = g.attributes[k] as THREE.BufferAttribute; const s = at.itemSize; const a = at.array as any;
    for (let i = 0; i < at.count; i += 3) for (let j = 0; j < s; j++) { const t = a[(i + 1) * s + j]; a[(i + 1) * s + j] = a[(i + 2) * s + j]; a[(i + 2) * s + j] = t; }
    at.needsUpdate = true;
  }
}
