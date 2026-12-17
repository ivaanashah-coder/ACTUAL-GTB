// A sport motorcycle, built in code: twin-spar frame, fuel tank and tail in the paint colour, a half
// fairing with a tinted screen, an inline-four engine block with fins, an exhaust under the tail, cast
// five-spoke wheels with brake discs, upside-down forks on a steering head, clip-on bars and mirrors.
// Faces +x like the cars; the tyres touch the ground at y = 0. The whole bike (and its rider) leans
// into corners; the physics underneath stays a narrow four-wheel body kept upright.
import * as THREE from 'three';

export interface BikeRig {
  root: THREE.Group; steer: THREE.Group; front: THREE.Group; rear: THREE.Group; head: THREE.Mesh; tail: THREE.Mesh;
  /** spin the wheels by `roll` radians, turn the bars, lean the bike */
  update(roll: number, steer: number, lean: number, pitch: number): void;
}

export const BIKE = { wr: 0.31, wf: 0.74, wb: -0.72, seat: new THREE.Vector3(-0.22, 1.12, 0) };

function wheel(r: number, metal: THREE.Material, dark: THREE.Material, rim: THREE.Material, disc: THREE.Material, front: boolean) {
  const g = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, m: THREE.Material) => { const o = new THREE.Mesh(geo, m); o.castShadow = true; g.add(o); return o; };
  // tyre: rounded profile lathed round the axle (z)
  const prof: THREE.Vector2[] = []; const tw = front ? 0.06 : 0.08;
  for (let i = 0; i <= 12; i++) { const a = -Math.PI / 2 + (i / 12) * Math.PI; prof.push(new THREE.Vector2(r - 0.075 + Math.cos(a) * 0.075, Math.sin(a) * tw)); }
  add(new THREE.LatheGeometry(prof, 40).rotateX(Math.PI / 2), dark);
  // rim and five cast spokes
  add(new THREE.CylinderGeometry(r - 0.07, r - 0.07, tw * 1.5, 36, 1, true).rotateX(Math.PI / 2), rim);
  for (let i = 0; i < 5; i++) { const s = add(new THREE.BoxGeometry(0.03, r - 0.1, 0.025).translate(0, (r - 0.1) / 2, 0), rim); s.rotation.z = (i * Math.PI * 2) / 5; }
  add(new THREE.CylinderGeometry(0.045, 0.045, tw * 2.4, 14).rotateX(Math.PI / 2), metal);
  // brake disc(s) with holes suggested by a darker ring, caliper is on the fork / swingarm
  for (const z of front ? [-1, 1] : [-1]) add(new THREE.CylinderGeometry(r * 0.66, r * 0.66, 0.008, 32).rotateX(Math.PI / 2).translate(0, 0, z * tw * 0.95), disc);
  return g;
}

export function bikePaint() { return new THREE.MeshPhysicalMaterial({ color: 0xc41e1e, roughness: 0.28, metalness: 0.35, clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 1.2 }); }

export function buildBike(paint: THREE.MeshPhysicalMaterial): BikeRig {
  const root = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({ color: 0xb9bcc2, roughness: 0.22, metalness: 1 });
  const alloy = new THREE.MeshStandardMaterial({ color: 0x7d8086, roughness: 0.35, metalness: 0.9 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x141518, roughness: 0.78, metalness: 0.1 });
  const black = new THREE.MeshStandardMaterial({ color: 0x0c0c0e, roughness: 0.4, metalness: 0.6 });
  const rim = new THREE.MeshStandardMaterial({ color: 0x1c1d20, roughness: 0.3, metalness: 0.8 });
  const disc = new THREE.MeshStandardMaterial({ color: 0x9a9da3, roughness: 0.4, metalness: 1 });
  const gold = new THREE.MeshStandardMaterial({ color: 0xc89b3c, roughness: 0.3, metalness: 1 });
  const seatM = new THREE.MeshStandardMaterial({ color: 0x1b1b1d, roughness: 0.95 });
  const screen = new THREE.MeshPhysicalMaterial({ color: 0x223040, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide });
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.07, 0.2).translate(0.98, 0.98, 0), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff2d8, emissiveIntensity: 0 }));
  const tail = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.05, 0.14).translate(-0.86, 0.98, 0), new THREE.MeshStandardMaterial({ color: 0x5a0606, emissive: 0xff1a10, emissiveIntensity: 0.4 }));
  const add = (g: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D = root, shadow = true) => { const o = new THREE.Mesh(g, m); o.castShadow = shadow; o.receiveShadow = true; parent.add(o); return o; };
  const tube = (a: number[], b: number[], r: number, m: THREE.Material, parent: THREE.Object3D = root) => {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b); const d = B.clone().sub(A); const L = d.length();
    const o = add(new THREE.CylinderGeometry(r, r, L, 12), m, parent); o.position.copy(A).addScaledVector(d, 0.5); o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()); return o;
  };
  const { wr, wf, wb } = BIKE;

  // twin aluminium spars from the steering head down to the swingarm pivot
  for (const s of [-1, 1]) tube([0.5, 0.92, s * 0.05], [-0.18, 0.6, s * 0.15], 0.035, alloy);
  for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.62, 0.1, 0.04).rotateZ(-0.42).translate(0.16, 0.76, s * 0.13), alloy);
  // engine: crankcase, cylinder block with fins leaning forward, clutch cover, sump
  add(new THREE.BoxGeometry(0.42, 0.24, 0.3).translate(0.08, 0.36, 0), black);
  const blk = add(new THREE.BoxGeometry(0.2, 0.26, 0.28), alloy); blk.position.set(0.24, 0.58, 0); blk.rotation.z = -0.45;
  for (let i = 0; i < 5; i++) { const f = add(new THREE.BoxGeometry(0.24, 0.012, 0.31), alloy); f.position.set(0.24 + i * 0.022, 0.5 + i * 0.045, 0); f.rotation.z = -0.45; }
  add(new THREE.CylinderGeometry(0.11, 0.11, 0.04, 22).rotateX(Math.PI / 2).translate(0.02, 0.38, 0.17), metal);
  add(new THREE.CylinderGeometry(0.08, 0.08, 0.04, 18).rotateX(Math.PI / 2).translate(0.16, 0.34, -0.17), metal);
  // radiator behind the front wheel
  add(new THREE.BoxGeometry(0.05, 0.3, 0.34).rotateZ(0.25).translate(0.45, 0.62, 0), dark);
  // exhaust: headers from the cylinders, collector under the engine, silencer up beside the tail
  for (const z of [-0.09, -0.03, 0.03, 0.09]) tube([0.34, 0.5, z], [0.32, 0.24, z * 0.6], 0.018, metal);
  tube([0.32, 0.22, 0], [-0.25, 0.26, 0.1], 0.04, metal); tube([-0.25, 0.26, 0.1], [-0.42, 0.42, 0.17], 0.04, metal);
  const can = add(new THREE.CylinderGeometry(0.065, 0.075, 0.42, 18), black); can.position.set(-0.58, 0.52, 0.18); can.rotation.z = Math.PI / 2 + 0.38;
  add(new THREE.CylinderGeometry(0.04, 0.04, 0.03, 14).rotateZ(Math.PI / 2 + 0.38).translate(-0.78, 0.6, 0.18), metal);
  // fuel tank: a squashed rounded box in the paint, with a filler cap
  const tank = new THREE.SphereGeometry(0.25, 28, 18); tank.scale(1.3, 0.55, 0.78); tank.translate(0.16, 0.93, 0); add(tank, paint);
  add(new THREE.CylinderGeometry(0.035, 0.035, 0.015, 16).translate(0.24, 1.1, 0), metal);
  // seat and pillion, tail section with a number-plate hanger
  const seat = new THREE.BoxGeometry(0.42, 0.07, 0.26, 4, 1, 4); { const p = seat.attributes.position; for (let i = 0; i < p.count; i++) { const z = p.getZ(i); p.setY(i, p.getY(i) - z * z * 0.6); } seat.computeVertexNormals(); }
  seat.translate(-0.2, 0.9, 0); add(seat, seatM);
  add(new THREE.BoxGeometry(0.18, 0.06, 0.18).translate(-0.52, 0.98, 0), seatM);
  const tl = new THREE.CylinderGeometry(0.1, 0.16, 0.55, 4, 1).rotateY(Math.PI / 4).rotateZ(Math.PI / 2 - 0.12); tl.scale(1, 0.7, 0.85); tl.translate(-0.56, 0.88, 0); add(tl, paint);
  add(new THREE.BoxGeometry(0.02, 0.12, 0.16).translate(-0.86, 0.7, 0), dark); tube([-0.75, 0.86, 0], [-0.86, 0.72, 0], 0.012, dark);
  // swingarm from the pivot back to the rear axle, chain line, rear shock
  for (const s of [-1, 1]) tube([-0.16, 0.45, s * 0.12], [wb, wr, s * 0.1], 0.03, alloy);
  tube([-0.16, 0.42, -0.12], [wb, wr - 0.02, -0.12], 0.01, black);
  tube([-0.12, 0.72, 0], [-0.32, 0.4, 0], 0.03, gold);
  // footpegs and rear-sets
  for (const s of [-1, 1]) { tube([-0.12, 0.36, s * 0.14], [-0.12, 0.36, s * 0.23], 0.015, metal); tube([-0.38, 0.5, s * 0.13], [-0.38, 0.5, s * 0.2], 0.012, metal); }
  // half fairing in the paint with a dark lower lip, screen, headlights
  const fair = new THREE.SphereGeometry(0.26, 28, 16, -Math.PI / 2, Math.PI, 0, Math.PI); fair.rotateZ(-Math.PI / 2); fair.scale(1.35, 0.62, 0.72); fair.translate(0.74, 0.86, 0); add(fair, paint);
  // side panels: swept fairing sides with rounded edges, open at the back to show the engine
  const sideShape = new THREE.Shape(); sideShape.moveTo(0.74, 0.8); sideShape.quadraticCurveTo(0.45, 0.86, 0.12, 0.8); sideShape.quadraticCurveTo(0.2, 0.62, 0.1, 0.44);
  sideShape.quadraticCurveTo(0.3, 0.33, 0.52, 0.36); sideShape.quadraticCurveTo(0.74, 0.5, 0.74, 0.8);
  const sideG = new THREE.ExtrudeGeometry(sideShape, { depth: 0.012, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.014, bevelSegments: 3, curveSegments: 16 });
  for (const s of [-1, 1]) { const sp = add(sideG, paint); sp.position.z = s * 0.2 - 0.006; sp.rotation.y = -s * 0.12; }
  // a dark vent cut in each side and a thin pinstripe
  for (const s of [-1, 1]) { const v = add(new THREE.BoxGeometry(0.18, 0.04, 0.01), black); v.position.set(0.5, 0.6, s * 0.225); v.rotation.set(0, -s * 0.12, 0.25); }
  const lip = add(new THREE.BoxGeometry(0.4, 0.05, 0.36), dark); lip.position.set(0.3, 0.38, 0); lip.rotation.z = -0.1;
  const scr = add(new THREE.PlaneGeometry(0.34, 0.24), screen, root, false); scr.position.set(0.72, 1.1, 0); scr.rotation.set(0, Math.PI / 2, -0.95, 'YXZ');
  for (const s of [-1, 1]) { const hl = add(new THREE.CircleGeometry(0.05, 18), head.material as THREE.Material, root, false); hl.position.set(1.02, 0.9, s * 0.08); hl.rotation.y = Math.PI / 2; }
  head.visible = true; root.add(head); root.add(tail);

  // steering: forks, yokes, clip-ons, mirrors and the front wheel turn about a raked axis
  const rake = 0.42; const steerPivot = new THREE.Group(); steerPivot.position.set(0.55, 0.95, 0); steerPivot.rotation.z = rake; root.add(steerPivot);
  const steer = new THREE.Group(); steerPivot.add(steer);
  const axleLocal = new THREE.Vector3(wf - 0.55, wr - 0.95, 0).applyAxisAngle(new THREE.Vector3(0, 0, 1), -rake); // the front axle in the steering frame
  for (const s of [-1, 1]) { tube([0, 0.05, s * 0.1], [axleLocal.x, axleLocal.y + 0.3, s * 0.1], 0.035, gold, steer); tube([axleLocal.x, axleLocal.y + 0.32, s * 0.1], [axleLocal.x, axleLocal.y, s * 0.1], 0.028, black, steer); }
  add(new THREE.BoxGeometry(0.1, 0.04, 0.3).translate(0, 0.02, 0), alloy, steer); add(new THREE.BoxGeometry(0.1, 0.03, 0.28).translate(0, -0.1, 0), alloy, steer);
  for (const s of [-1, 1]) { tube([0, 0.0, s * 0.11], [-0.06, 0.02, s * 0.33], 0.014, black, steer); tube([-0.06, 0.02, s * 0.3], [-0.06, 0.02, s * 0.37], 0.019, dark, steer); }
  for (const s of [-1, 1]) { tube([0.12, 0.1, s * 0.16], [0.13, 0.2, s * 0.26], 0.007, black, steer); const m = add(new THREE.BoxGeometry(0.02, 0.06, 0.11).translate(0.13, 0.21, s * 0.29), black, steer); m.castShadow = false; }
  for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.08, 0.06, 0.04).translate(axleLocal.x + 0.05, axleLocal.y + 0.1, s * 0.1), gold, steer);
  // mudguard over the front tyre
  const guard = new THREE.CylinderGeometry(wr + 0.04, wr + 0.04, 0.12, 20, 1, true, -0.3, 1.9); guard.rotateX(Math.PI / 2); guard.translate(axleLocal.x, axleLocal.y, 0); add(guard, paint, steer).material = paint;
  const front = wheel(wr, metal, dark, rim, disc, true); front.position.copy(axleLocal); front.rotation.z = rake * 0; steer.add(front);
  const rear = wheel(wr, metal, dark, rim, disc, false); rear.position.set(wb, wr, 0); root.add(rear);
  // the front wheel's frame is raked; undo the rake so it spins about its own axle only
  front.rotation.set(0, 0, 0);

  return {
    root, steer, front, rear, head, tail,
    update(roll, st, lean, pitch) {
      front.rotation.z = -roll; rear.rotation.z = -roll;
      steer.rotation.y = st; root.rotation.x = lean; root.rotation.z = pitch;
    },
  };
}
