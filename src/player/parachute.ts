// A ram-air parachute: nine cells along an arched wing in alternating colours, with the suspension
// lines running down to the harness at the shoulders. Built once and hung on the player while it is open.
import * as THREE from 'three';

export function buildChute() {
  const g = new THREE.Group(); g.name = 'parachute';
  const canopy = new THREE.Group(); g.add(canopy);
  const R = 4.6, span = 1.6, n = 9, chord = 2.7, top = 6.2; // canopy arc radius, arc angle, cells, depth front-to-back, height above the feet
  const mats = [0xe8452c, 0xf4f1ea, 0x1d3f8f].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.75, side: THREE.DoubleSide }));
  const rib = new THREE.MeshStandardMaterial({ color: 0x2a2a2a, roughness: 0.8 });
  const lines: number[] = []; const shoulder = [[0.18, 1.48, 0.02], [-0.18, 1.48, 0.02]];
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n - 0.5, a = t * span, w = (span / n) * R * 1.1;
    // an airfoil-ish cell: thicker at the front, tapering to the trailing edge
    const s = new THREE.Shape(); s.moveTo(chord * 0.5, 0); s.quadraticCurveTo(chord * 0.5, 0.32, chord * 0.25, 0.34); s.lineTo(-chord * 0.5, 0.06); s.lineTo(-chord * 0.5, -0.02); s.lineTo(chord * 0.45, -0.05); s.closePath();
    const geo = new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: false, curveSegments: 6 }); geo.translate(0, 0, -w / 2); geo.rotateY(-Math.PI / 2); // chord along z (forward), width along x
    const m = new THREE.Mesh(geo, mats[i % 2 === 0 ? (i === 4 ? 2 : 0) : 1]); m.castShadow = true;
    m.position.set(Math.sin(a) * R, top - R + Math.cos(a) * R, 0); m.rotation.z = -a; canopy.add(m);
    const r = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.3, chord * 0.95), rib); r.position.set(Math.sin(a) * R + Math.cos(a) * w / 2, m.position.y - Math.sin(a) * w / 2 + 0.12, 0); r.rotation.z = -a; canopy.add(r);
    // two lines from the underside of each cell, front and back, down to the nearer shoulder
    const bx = Math.sin(a) * (R - 0.05), by = top - R + Math.cos(a) * (R - 0.05); const sh = shoulder[t >= 0 ? 0 : 1];
    for (const z of [chord * 0.35, -chord * 0.3]) lines.push(bx, by, z, sh[0], sh[1], sh[2]);
  }
  const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(lines, 3));
  g.add(new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0x2b2b2b, transparent: true, opacity: 0.7 })));
  // toggles: a short riser and handle above each hand
  for (const x of [0.22, -0.22]) { const h = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.35, 0.03), rib); h.position.set(x, 1.85, 0.05); g.add(h); }
  // backpack container
  const pack = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.42, 0.14), new THREE.MeshStandardMaterial({ color: 0x1b1d22, roughness: 0.85 })); pack.position.set(0, 1.25, -0.2); g.add(pack);
  return g;
}
