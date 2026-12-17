// Stand-alone regions built from the City of Boston 3D model (public/world/regions/*.bin).
// Each holds the tile's terrain mesh with its aerial photo and the real building meshes.
// The one tile supplied (O_7) is Georges Island in Boston Harbor, so it is a trip, not part of
// the streamed Brookline map.
import * as THREE from 'three';
import { unpack } from '../core/binfmt';
import { Physics, RAPIER, G, groups } from '../physics/physics';

export interface RegionInfo { id: string; label: string; f: string; center: [number, number]; buildings: number }

export class Region {
  group = new THREE.Group(); colliders: RAPIER.Collider[] = []; center = new THREE.Vector3(); spawn = new THREE.Vector3();
  constructor(public info: RegionInfo) {}

  async load(base: string, phys: Physics) {
    const buf = await (await fetch(base + this.info.f)).arrayBuffer();
    const { header, arrays } = unpack(buf);
    const [cx, cz] = header.center as [number, number]; const y0 = header.baseElev as number;
    this.center.set(cx, y0, cz); this.group.position.copy(this.center); this.group.name = 'region ' + this.info.id;

    // terrain with the aerial photo
    const tv = arrays.t_v as Float32Array, tuv = arrays.t_uv as Float32Array, ti = arrays.t_i as Uint32Array;
    const tg = new THREE.BufferGeometry();
    tg.setAttribute('position', new THREE.BufferAttribute(tv, 3));
    const uv = new Float32Array(tuv.length); for (let i = 0; i < tuv.length; i += 2) { uv[i] = tuv[i]; uv[i + 1] = tuv[i + 1]; }
    tg.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); tg.setIndex(new THREE.BufferAttribute(ti, 1)); tg.computeVertexNormals();
    const tmat = new THREE.MeshStandardMaterial({ color: 0x8a9a6a, roughness: 0.95 });
    if (header.texture) {
      const tex = await new THREE.TextureLoader().loadAsync(base + 'regions/' + header.texture).catch(() => null);
      if (tex) { tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; tex.flipY = false; tmat.map = tex; tmat.color.set(0xffffff); }
    }
    const tm = new THREE.Mesh(tg, tmat); tm.receiveShadow = true; this.group.add(tm);

    // buildings: one merged mesh with per-building facade colours
    const mb = arrays.m_b as Int32Array, mv = arrays.m_v as Float32Array, mi = arrays.m_i as Uint32Array;
    const pos = mv; const col = new Float32Array(mv.length); const idx = new Uint32Array(mi.length); const c = new THREE.Color();
    for (let b = 0; b < mb.length; b += 6) {
      const v0 = mb[b], vn = mb[b + 1], i0 = mb[b + 2], inn = mb[b + 3], facade = mb[b + 5];
      c.setHex(facade || 0xb8b0a0).convertSRGBToLinear();
      for (let k = 0; k < vn; k++) { col[(v0 + k) * 3] = c.r; col[(v0 + k) * 3 + 1] = c.g; col[(v0 + k) * 3 + 2] = c.b; }
      for (let k = 0; k < inn; k++) idx[i0 + k] = mi[i0 + k] + v0;
    }
    const bg = new THREE.BufferGeometry(); bg.setAttribute('position', new THREE.BufferAttribute(pos, 3)); bg.setAttribute('color', new THREE.BufferAttribute(col, 3));
    bg.setIndex(new THREE.BufferAttribute(idx, 1)); bg.computeVertexNormals();
    const bm = new THREE.Mesh(bg, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, flatShading: true, side: THREE.DoubleSide }));
    bm.castShadow = bm.receiveShadow = true; this.group.add(bm);

    // physics: triangle meshes in world space
    const toWorld = (src: Float32Array) => { const o = new Float32Array(src.length); for (let i = 0; i < src.length; i += 3) { o[i] = src[i] + cx; o[i + 1] = src[i + 1] + y0; o[i + 2] = src[i + 2] + cz; } return o; };
    this.colliders.push(phys.world.createCollider(RAPIER.ColliderDesc.trimesh(toWorld(tv), ti).setCollisionGroups(groups(G.WORLD, 0xffff)).setFriction(1)));
    if (idx.length) this.colliders.push(phys.world.createCollider(RAPIER.ColliderDesc.trimesh(toWorld(pos), idx).setCollisionGroups(groups(G.WORLD, 0xffff))));

    // spawn on the highest open ground near the middle (the island's centre is the fort)
    const ray = phys.ray({ x: cx + 60, y: y0 + 300, z: cz }, { x: 0, y: -1, z: 0 }, 600);
    this.spawn.set(cx + 60, ray ? ray.p.y : y0 + 5, cz);
    return this;
  }

  dispose(scene: THREE.Object3D, phys: Physics) { scene.remove(this.group); phys.remove(this.colliders); this.group.traverse((o) => (o as THREE.Mesh).geometry?.dispose()); }
}
