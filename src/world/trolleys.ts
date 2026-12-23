// Green Line trolleys on the real B, C, D and E branch tracks. Two-car trains run between the real
// stops, wait with their doors open, ring the bell at anything in the way, and turn back at the ends
// of the line. Walk up to a stopped train and press E to ride; press E again at a stop to get off.
// Riders can also take the controls (J): power and brake by hand and stop on the platform mark.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeStatic } from '../render/merge';
import { Physics, G, groups, RAPIER } from '../physics/physics';

export interface TransitData { lines: Record<string, [string, string]>; stops: [number, number, string][]; tracks: { l: string; p: [number, number][] }[] }
export interface TrolleyHost {
  phys: Physics; scene: THREE.Scene;
  height(x: number, z: number): number;
  night(): number;
  ding(vol: number): void;
}

interface Path { line: string; pts: [number, number][]; cum: number[]; len: number; stops: { u: number; name: string }[]; inEnd: number }
interface Section { g: THREE.Group; body: RAPIER.RigidBody; flip: boolean }
export interface Train {
  path: Path; u: number; d: 1 | -1; v: number; dwell: number; secs: Section[]; sign: THREE.CanvasTexture; signCtx: CanvasRenderingContext2D;
  next: THREE.CanvasTexture; nextCtx: CanvasRenderingContext2D; nextText: string;
  lookT: number; blocked: boolean; dingT: number; doors: number; atStop: string | null; lastStop: string | null; near: boolean;
  pos: THREE.Vector3; quat: THREE.Quaternion; yaw: number;
  /** set while the player drives: throttle -1..1, the stop to make next, and what happened since the last look */
  driver?: Driver;
}
export interface Driver { thr: number; target: { u: number; name: string } | null; arrived: { name: string; off: number } | null; missed: string | null }

const SL = 11.3;            // one articulated half of a car
const GAP = 0.5;            // between halves and between cars
const BOGIE = 7.2;          // bogie spacing inside a half
const SECTIONS = 4;         // two cars, two halves each
const TRAIN = SECTIONS * SL + (SECTIONS - 1) * GAP;
const VMAX = 12.5, ACC = 1.1, DEC = 1.4, DWELL = 9;
const GREEN = 0x00843d;
const BED = 0.15;           // ballast bed above the ground
const DOORS = [-2.8, 2.6];  // doorway centres along a half
const FLOOR = 0.9;          // floor height inside, in a half's frame

export class Trolleys {
  trains: Train[] = []; paths: Path[] = [];
  private proto!: THREE.Group; private glass!: THREE.MeshStandardMaterial; private lamps!: THREE.MeshStandardMaterial; private inLight!: THREE.MeshStandardMaterial;
  private railGroup = new THREE.Group(); private t = 0;

  constructor(private H: TrolleyHost, data: TransitData) {
    this.buildProto();
    for (const tr of data.tracks) {
      const pts = tr.p; const cum = [0];
      for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
      const P: Path = { line: tr.l, pts, cum, len: cum[cum.length - 1], stops: [], inEnd: pts[pts.length - 1][0] > pts[0][0] ? 1 : -1 };
      for (const s of data.stops) {
        let best = -1, bd = 32;
        for (let u = 0; u < P.len; u += 3) { const q = this.at(P, u); const dd = Math.hypot(q.x - s[0], q.z - s[1]); if (dd < bd) { bd = dd; best = u; } }
        if (best >= 0) P.stops.push({ u: best, name: s[2] });
      }
      P.stops.sort((a, b) => a.u - b.u);
      this.paths.push(P);
      this.buildRails(P);
    }
    H.scene.add(this.railGroup);
    let k = 0;
    for (const P of this.paths) {
      if (P.len < 900) continue;
      // one train per track: each line has a track each way, so trains never meet head on
      this.trains.push(this.makeTrain(P, P.len * (0.25 + 0.5 * Math.random()), (k++ % 2 ? 1 : -1) as 1 | -1, data));
    }
  }

  // ------------------------------------------------------------------ path maths
  private at(P: Path, u: number) {
    u = Math.max(0, Math.min(P.len, u));
    let lo = 0, hi = P.cum.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (P.cum[m] <= u) lo = m; else hi = m; }
    const a = P.pts[lo], b = P.pts[hi]; const L = P.cum[hi] - P.cum[lo] || 1; const f = (u - P.cum[lo]) / L;
    return { x: a[0] + (b[0] - a[0]) * f, z: a[1] + (b[1] - a[1]) * f };
  }

  // ------------------------------------------------------------------ track, ballast and overhead wire
  private buildRails(P: Path) {
    const H = this.H; const step = 1.5; const n = Math.max(2, Math.ceil(P.len / step));
    const cx: number[] = [], cz: number[] = [], cy: number[] = [], nx: number[] = [], nz: number[] = [];
    for (let i = 0; i <= n; i++) {
      const u = (i / n) * P.len; const q = this.at(P, u); const q0 = this.at(P, u - 1.5), q1 = this.at(P, u + 1.5);
      let dx = q1.x - q0.x, dz = q1.z - q0.z; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
      cx.push(q.x); cz.push(q.z); cy.push(H.height(q.x, q.z)); nx.push(-dz); nz.push(dx);
    }
    const ballast = ballastMat(), rail = railMat();
    const CH = 120; // samples per chunk, for culling
    for (let s = 0; s < n; s += CH) {
      const e = Math.min(n, s + CH);
      // ballast bed with sleepers in its texture
      const bp: number[] = [], bu: number[] = [], bi: number[] = [];
      for (let i = s; i <= e; i++) {
        const y = cy[i] + BED, w = 1.45, v = (i * step) / 0.66;
        bp.push(cx[i] + nx[i] * w, y, cz[i] + nz[i] * w, cx[i] - nx[i] * w, y, cz[i] - nz[i] * w); bu.push(0, v, 1, v);
        if (i > s) { const a = (i - s - 1) * 2; bi.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      }
      const bg = new THREE.BufferGeometry(); bg.setAttribute('position', new THREE.Float32BufferAttribute(bp, 3)); bg.setAttribute('uv', new THREE.Float32BufferAttribute(bu, 2)); bg.setIndex(bi); bg.computeVertexNormals();
      const bm = new THREE.Mesh(bg, ballast); bm.receiveShadow = true; this.railGroup.add(bm);
      // two steel rails: top and both sides
      const rp: number[] = [], ri: number[] = [];
      for (const off of [-0.7175, 0.7175]) {
        const base = rp.length / 3;
        for (let i = s; i <= e; i++) {
          const y = cy[i] + BED, x0 = cx[i] + nx[i] * (off - 0.035), z0 = cz[i] + nz[i] * (off - 0.035), x1 = cx[i] + nx[i] * (off + 0.035), z1 = cz[i] + nz[i] * (off + 0.035);
          rp.push(x0, y, z0, x0, y + 0.15, z0, x1, y + 0.15, z1, x1, y, z1);
          if (i > s) { const a = base + (i - s - 1) * 4, b = a + 4; ri.push(a, b, a + 1, b, b + 1, a + 1, a + 1, b + 1, a + 2, b + 1, b + 2, a + 2, a + 2, b + 2, a + 3, b + 2, b + 3, a + 3); }
        }
      }
      const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.Float32BufferAttribute(rp, 3)); rg.setIndex(ri); rg.computeVertexNormals();
      this.railGroup.add(new THREE.Mesh(rg, rail));
    }
    // overhead wire on poles every 35 m
    const poles: THREE.Matrix4[] = []; const wire: number[] = [];
    let prev: THREE.Vector3 | null = null;
    for (let u = 0; u <= P.len; u += 35) {
      const i = Math.min(n, Math.round(u / step)); const side = 2.6;
      const px = cx[i] + nx[i] * side, pz = cz[i] + nz[i] * side, py = cy[i];
      poles.push(new THREE.Matrix4().compose(new THREE.Vector3(px, py + 3.4, pz), new THREE.Quaternion(), new THREE.Vector3(1, 1, 1)));
      poles.push(new THREE.Matrix4().compose(new THREE.Vector3(cx[i] + nx[i] * 1.3, py + 6.0, cz[i] + nz[i] * 1.3), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(-nz[i], nx[i])), new THREE.Vector3(1, 1, 1)));
      const w = new THREE.Vector3(cx[i], py + 5.75, cz[i]);
      if (prev) wire.push(prev.x, prev.y, prev.z, w.x, w.y, w.z);
      prev = w;
    }
    const poleGeo = new THREE.CylinderGeometry(0.11, 0.14, 6.8, 8);
    const armGeo = new THREE.BoxGeometry(2.7, 0.08, 0.08);
    const pm = new THREE.InstancedMesh(poleGeo, poleMat(), Math.ceil(poles.length / 2));
    const am = new THREE.InstancedMesh(armGeo, poleMat(), Math.ceil(poles.length / 2));
    for (let i = 0; i < poles.length; i += 2) {
      pm.setMatrixAt(i / 2, poles[i]);
      am.setMatrixAt(i / 2, poles[i + 1]);
    }
    pm.castShadow = true; pm.computeBoundingSphere(); am.computeBoundingSphere(); this.railGroup.add(pm, am);
    const wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.Float32BufferAttribute(wire, 3));
    this.railGroup.add(new THREE.LineSegments(wg, new THREE.LineBasicMaterial({ color: 0x2a2a2a })));
  }

  // ------------------------------------------------------------------ the car body (one articulated half)
  private buildProto() {
    const g = new THREE.Group();
    const silver = new THREE.MeshStandardMaterial({ color: 0xd9dcdf, roughness: 0.32, metalness: 0.55 });
    const green = new THREE.MeshStandardMaterial({ color: GREEN, roughness: 0.4, metalness: 0.2 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x1d2124, roughness: 0.6, metalness: 0.3 });
    const roof = new THREE.MeshStandardMaterial({ color: 0xb9bdc0, roughness: 0.55, metalness: 0.4 });
    const door = new THREE.MeshStandardMaterial({ color: 0xc9ccd0, roughness: 0.35, metalness: 0.5 });
    // see-through tinted glass, so riders see out and people outside see the lit car inside
    this.glass = new THREE.MeshStandardMaterial({ color: 0x2a3a44, roughness: 0.05, metalness: 0.6, emissive: 0xffe6b8, emissiveIntensity: 0, transparent: true, opacity: 0.38, depthWrite: false, side: THREE.DoubleSide });
    this.lamps = new THREE.MeshStandardMaterial({ color: 0xfff6dc, emissive: 0xfff2d0, emissiveIntensity: 0.4 });
    const tail = new THREE.MeshStandardMaterial({ color: 0x700000, emissive: 0xff1010, emissiveIntensity: 0.6 });
    const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, cast = true) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = cast; o.receiveShadow = true; g.add(o); return o; };
    const W = 2.65, L = SL;
    // body shell (front end, +x, is the cab)
    add(new RoundedBoxGeometry(L, 2.55, W, 3, 0.16), silver, 0, 1.95, 0);
    // tapered cab nose and its big windscreen
    // the nose is built round the windscreen (below, above and either side), so the operator can see out
    add(new RoundedBoxGeometry(0.9, 1.05, W - 0.12, 3, 0.22), silver, L / 2 + 0.25, 1.27, 0);
    add(new RoundedBoxGeometry(0.9, 0.34, W - 0.12, 3, 0.15), silver, L / 2 + 0.25, 2.98, 0);
    for (const z of [-1, 1]) add(new THREE.BoxGeometry(0.9, 1.3, 0.24), silver, L / 2 + 0.25, 2.3, z * (W / 2 - 0.18));
    const ws = add(new THREE.PlaneGeometry(W - 0.5, 1.25), this.glass, L / 2 + 0.71, 2.35, 0, false); ws.rotation.set(0, Math.PI / 2, 0); ws.rotateX(-0.12);
    add(new THREE.BoxGeometry(0.05, 0.08, W - 0.4), dark, L / 2 + 0.72, 1.7, 0, false);
    // destination sign over the windscreen (texture set per train)
    const sign = add(new THREE.PlaneGeometry(1.7, 0.3), new THREE.MeshBasicMaterial({ color: 0xffffff }), L / 2 + 0.705, 3.12, 0, false); sign.rotation.y = Math.PI / 2; sign.name = 'sign';
    // headlights and tail lights in the lower nose
    for (const z of [-0.95, 0.95]) {
      const h = add(new THREE.CircleGeometry(0.13, 16), this.lamps, L / 2 + 0.71, 1.12, z, false); h.rotation.y = Math.PI / 2;
      const t2 = add(new THREE.CircleGeometry(0.07, 12), tail, L / 2 + 0.71, 1.12, z * 0.72, false); t2.rotation.y = Math.PI / 2;
    }
    const doorway = new THREE.MeshStandardMaterial({ color: 0x24282c, roughness: 0.8 });
    // green band and the dark window band down both sides
    for (const s of [-1, 1]) {
      // the band, windows and pillars stop at each doorway, so nothing overlaps the sliding door leaves
      const runs: [number, number][] = [[-L / 2 - 0.05, DOORS[0] - 0.72], [DOORS[0] + 0.72, DOORS[1] - 0.72], [DOORS[1] + 0.72, L / 2 + 0.55]];
      for (const [a, b] of runs) {
        add(new THREE.BoxGeometry(b - a, 0.32, 0.03), green, (a + b) / 2, 1.52, s * (W / 2 + 0.005), false);
        const ga = Math.max(a, -L / 2 + 0.2), gb2 = Math.min(b, L / 2 - 0.2);
        const wb = add(new THREE.PlaneGeometry(gb2 - ga, 1.05), this.glass, (ga + gb2) / 2, 2.3, s * (W / 2 + 0.012), false); wb.rotation.y = s > 0 ? 0 : Math.PI;
      }
      add(new THREE.BoxGeometry(L + 0.6, 0.06, 0.03), green, 0.25, 3.0, s * (W / 2 + 0.005), false);
      // window pillars, and a dark frame round each doorway
      for (let x = -L / 2 + 0.6; x < L / 2 - 0.3; x += 1.45) if (!DOORS.some((d) => Math.abs(x - d) < 0.8)) add(new THREE.BoxGeometry(0.1, 1.06, 0.02), silver, x, 2.3, s * (W / 2 + 0.022), false);
      for (const x of DOORS) {
        add(new THREE.BoxGeometry(1.44, 0.08, 0.05), dark, x, FLOOR + 2.07, s * (W / 2 + 0.03), false);
        for (const dx of [-0.71, 0.71]) add(new THREE.BoxGeometry(0.05, 2.07, 0.05), dark, x + dx, FLOOR + 1.03, s * (W / 2 + 0.03), false);
        // the dark doorway behind the leaves, seen from outside when they slide open (one-sided: riders see out through it)
        const dw = add(new THREE.PlaneGeometry(1.37, 2.03), doorway, x, FLOOR + 1.03, s * (W / 2 + 0.04), false); dw.rotation.y = s > 0 ? 0 : Math.PI;
      }
      // skirt over the bogies
      add(new THREE.BoxGeometry(L - 0.2, 0.4, 0.04), dark, 0, 0.78, s * (W / 2 - 0.06), false);
    }
    // roof: air-conditioning pod, resistor grids and a pantograph
    add(new RoundedBoxGeometry(3.6, 0.38, 1.9, 2, 0.12), roof, -2.2, 3.4, 0);
    add(new THREE.BoxGeometry(2.2, 0.22, 1.4), dark, 2.4, 3.32, 0);
    const pan = new THREE.Group(); pan.position.set(2.4, 3.45, 0);
    // single-arm pantograph: a lower arm up to the knee, an upper arm back to the shoe
    const strut = (x0: number, y0: number, x1: number, y1: number, z: number) => {
      const len = Math.hypot(x1 - x0, y1 - y0); const m = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, len, 6), dark);
      m.position.set((x0 + x1) / 2, (y0 + y1) / 2, z); m.rotation.z = -Math.atan2(x1 - x0, y1 - y0); pan.add(m);
    };
    for (const z of [-0.25, 0.25]) { strut(-0.7, 0.05, 0.55, 0.95, z); strut(0.55, 0.95, -0.15, 2.12, z * 0.4); }
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.1, 0.9), dark); base.position.y = 0; pan.add(base);
    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.06, 1.7), dark); shoe.position.set(-0.15, 2.15, 0); pan.add(shoe); g.add(pan);
    // bogies with wheels
    const wheel = new THREE.CylinderGeometry(0.36, 0.36, 0.16, 16).rotateX(Math.PI / 2);
    for (const bx of [-BOGIE / 2, BOGIE / 2]) {
      add(new THREE.BoxGeometry(2.3, 0.4, 2.0), dark, bx, 0.62, 0, false);
      for (const wx of [-0.9, 0.9]) for (const wz of [-0.72, 0.72]) add(wheel, dark, bx + wx, 0.38, wz, false);
    }
    // accordion bellows at the rear end, towards the other half
    for (let i = 0; i < 5; i++) add(new THREE.BoxGeometry(0.08, 2.3, W - 0.25 + (i % 2) * 0.06), dark, -L / 2 - 0.05 - i * 0.05, 1.95, 0, false);
    // ---- inside, after the MBTA Type 8/9 cars: white walls, a grey speckled rubber floor with yellow
    // safety edges at the doors, navy patterned fabric seats in facing pairs, stainless grab poles and
    // ceiling rails with hanging straps, ad cards and the line's strip map above the windows, an amber
    // next-stop sign at each end, and the operator's cab behind a partition at the front
    const floorM = new THREE.MeshStandardMaterial({ map: speckleTex(), roughness: 0.92 });
    const wallM = new THREE.MeshStandardMaterial({ color: 0xeef0f0, roughness: 0.55, side: THREE.DoubleSide });
    const ceilM = new THREE.MeshStandardMaterial({ color: 0xf6f7f7, roughness: 0.6, side: THREE.DoubleSide });
    const seatM = new THREE.MeshStandardMaterial({ map: moquetteTex(), roughness: 0.95 });
    const shellM = new THREE.MeshStandardMaterial({ color: 0x8c949c, roughness: 0.4, metalness: 0.2 });
    const steel = new THREE.MeshStandardMaterial({ color: 0xd2d6da, roughness: 0.22, metalness: 0.9 });
    const yellow = new THREE.MeshStandardMaterial({ color: 0xf2c12e, roughness: 0.5 });
    const strapM = new THREE.MeshStandardMaterial({ color: 0x202326, roughness: 0.7 });
    const adM = new THREE.MeshStandardMaterial({ map: adTex(), roughness: 0.5 });
    this.inLight = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff6ea, emissiveIntensity: 1.2 });
    const FL = FLOOR, IW = W / 2 - 0.09, CEIL = 3.05; const firstInside = g.children.length;
    add(new THREE.BoxGeometry(L - 0.3, 0.06, W - 0.16), floorM, 0, FL - 0.03, 0, false);
    add(new THREE.BoxGeometry(L - 0.3, 0.04, W - 0.16), ceilM, 0, CEIL + 0.07, 0, false);
    // two long diffused light strips along the ceiling coves
    for (const z of [-0.72, 0.72]) add(new THREE.BoxGeometry(L - 1.8, 0.04, 0.26), this.inLight, -0.45, CEIL + 0.02, z, false);
    const spans: [number, number][] = [[-L / 2 + 0.15, DOORS[0] - 0.75], [DOORS[0] + 0.75, DOORS[1] - 0.75], [DOORS[1] + 0.75, L / 2 - 1.1]];
    for (const sd of [-1, 1]) {
      const zw = sd * IW;
      // lower wall with a heater duct along the floor, window sill, pillars between the panes, cove panel with ad cards
      for (const [a, b] of spans) {
        add(new THREE.BoxGeometry(b - a, 0.78, 0.04), wallM, (a + b) / 2, FL + 0.39, zw, false);
        add(new THREE.BoxGeometry(b - a, 0.16, 0.12), shellM, (a + b) / 2, FL + 0.08, zw - sd * 0.06, false);
        add(new THREE.BoxGeometry(b - a, 0.04, 0.16), wallM, (a + b) / 2, 1.79, zw - sd * 0.06, false);
      }
      for (let x = -L / 2 + 0.6; x < L / 2 - 1.2; x += 1.45) add(new THREE.BoxGeometry(0.12, 1.05, 0.06), wallM, x, 2.3, zw - sd * 0.02, false);
      add(new THREE.BoxGeometry(L - 1.4, 0.3, 0.04), wallM, -0.55, 2.98, zw - sd * 0.1, false);
      for (let x = -L / 2 + 0.9; x < L / 2 - 1.6; x += 0.95) {
        if (DOORS.some((d) => Math.abs(x - d) < 0.95)) continue;
        const card = add(new THREE.PlaneGeometry(0.86, 0.26), adM, x, 2.98, zw - sd * 0.135, false); card.rotation.y = sd > 0 ? Math.PI : 0;
        const uv = card.geometry.attributes.uv as THREE.BufferAttribute; const k = Math.floor(Math.abs(x * 7.3)) % 4;
        for (let i = 0; i < uv.count; i++) uv.setY(i, (uv.getY(i) + k) / 4);
      }
      // the line's strip map over the doorway (texture set per train)
      for (const x of DOORS) { const m = add(new THREE.PlaneGeometry(1.4, 0.22), wallM, x, 2.98, zw - sd * 0.135, false); m.rotation.y = sd > 0 ? Math.PI : 0; m.name = 'strip'; }
      // ceiling rails with hanging straps
      const rail = add(new THREE.CylinderGeometry(0.017, 0.017, L - 1.6, 8), steel, -0.5, 2.82, sd * 0.58, false); rail.rotation.z = Math.PI / 2;
      for (let x = -L / 2 + 1; x < L / 2 - 1.5; x += 0.55) {
        add(new THREE.BoxGeometry(0.025, 0.2, 0.02), strapM, x, 2.7, sd * 0.58, false);
        add(new THREE.TorusGeometry(0.05, 0.012, 6, 12), strapM, x, 2.55, sd * 0.58, false);
      }
      // yellow safety edge and the stainless door posts at each doorway
      for (const x of DOORS) {
        add(new THREE.BoxGeometry(1.35, 0.008, 0.12), yellow, x, FL + 0.005, zw - sd * 0.06, false);
        for (const dx of [-0.72, 0.72]) add(new THREE.CylinderGeometry(0.02, 0.02, CEIL - FL, 10), steel, x + dx, (CEIL + FL) / 2, zw - sd * 0.22, false);
      }
    }
    // seats in facing pairs, two across on each side of the aisle, on pedestals, with grab handles on the aisle corners
    for (const [a, b] of spans) {
      const n = Math.floor((b - a - 0.1) / 0.82);
      for (let k = 0; k < n; k++) {
        const x = a + 0.46 + k * 0.82; const face = k % 2 ? 1 : -1;
        for (const sd of [-1, 1]) {
          const z = sd * (IW - 0.46);
          add(new RoundedBoxGeometry(0.48, 0.1, 0.86, 2, 0.04), seatM, x + face * 0.02, FL + 0.47, z, false);
          const back = add(new RoundedBoxGeometry(0.09, 0.66, 0.86, 2, 0.04), seatM, x - face * 0.24, FL + 0.84, z, false); back.rotation.z = face * 0.12;
          add(new THREE.BoxGeometry(0.1, 0.06, 0.84), shellM, x - face * 0.25, FL + 1.19, z, false);
          add(new THREE.BoxGeometry(0.34, 0.42, 0.7), shellM, x, FL + 0.21, z, false);
          add(new THREE.CylinderGeometry(0.016, 0.016, 0.28, 8), steel, x - face * 0.25, FL + 1.32, z - sd * 0.38, false);
        }
      }
    }
    // a vertical pole in the aisle between the seat bays
    for (const x of [(spans[1][0] + spans[1][1]) / 2, (spans[0][0] + spans[0][1]) / 2]) add(new THREE.CylinderGeometry(0.02, 0.02, CEIL - FL, 10), steel, x, (CEIL + FL) / 2, 0, false);
    // end of the half towards the bellows: a portal frame round the gangway
    for (const z of [-1.0, 1.0]) add(new THREE.BoxGeometry(0.08, CEIL - FL, 0.45), shellM, -L / 2 + 0.12, (CEIL + FL) / 2, z, false);
    add(new THREE.BoxGeometry(0.08, 0.35, W - 0.2), shellM, -L / 2 + 0.12, CEIL - 0.15, 0, false);
    // next-stop LED sign over the gangway, and one over the cab door (texture set per train)
    const ns1 = add(new THREE.PlaneGeometry(1.3, 0.2), wallM, -L / 2 + 0.17, CEIL - 0.42, 0, false); ns1.rotation.y = Math.PI / 2; ns1.name = 'next';
    // ---- the cab: partition with a door and window, the operator's seat and console under the windscreen
    const cabX = L / 2 - 1.1;
    add(new THREE.BoxGeometry(0.05, CEIL - FL, 0.75), shellM, cabX, (CEIL + FL) / 2, -(W / 2 - 0.47), false);
    add(new THREE.BoxGeometry(0.05, CEIL - FL, 0.75), shellM, cabX, (CEIL + FL) / 2, W / 2 - 0.47, false);
    add(new THREE.BoxGeometry(0.05, 0.4, 1.0), shellM, cabX, CEIL - 0.2, 0, false);
    add(new THREE.BoxGeometry(0.04, 1.0, 0.86), shellM, cabX, FL + 0.5, 0.02, false);        // lower half of the cab door
    const ns2 = add(new THREE.PlaneGeometry(1.3, 0.2), wallM, cabX - 0.04, CEIL - 0.42, 0, false); ns2.rotation.y = -Math.PI / 2; ns2.name = 'next';
    const desk = new THREE.MeshStandardMaterial({ color: 0x2a2e33, roughness: 0.55 });
    add(new THREE.BoxGeometry(0.62, 0.95, W - 0.3), desk, L / 2 - 0.1, FL + 0.47, 0, false);   // console under the windscreen
    const top = add(new THREE.BoxGeometry(0.55, 0.05, W - 0.4), desk, L / 2 - 0.15, FL + 1.0, 0, false); top.rotation.z = 0.35;
    const scrT = canvasTex(256, 160, (g2) => { g2.fillStyle = '#05080c'; g2.fillRect(0, 0, 256, 160); g2.strokeStyle = '#3aa0ff'; g2.lineWidth = 3; g2.beginPath(); g2.arc(80, 90, 52, Math.PI * 0.8, Math.PI * 2.2); g2.stroke(); g2.fillStyle = '#7fd0ff'; g2.font = 'bold 26px monospace'; g2.fillText('0', 70, 98); g2.fillStyle = '#3aa0ff'; for (let i = 0; i < 5; i++) g2.fillRect(160, 30 + i * 22, 70 - i * 9, 12); });
    const scr = new THREE.MeshStandardMaterial({ map: scrT, emissiveMap: scrT, emissive: 0xffffff, emissiveIntensity: 0.7, roughness: 0.2 });
    for (const z of [-0.35, 0.25]) { const d = add(new THREE.PlaneGeometry(0.28, 0.18), scr, L / 2 - 0.22, FL + 1.06, z, false); d.rotation.set(-0.35, -Math.PI / 2, 0, 'YXZ'); }
    // master controller: a handle on the left of the desk, pushed forward for power and back for brake
    add(new THREE.BoxGeometry(0.18, 0.1, 0.12), desk, L / 2 - 0.45, FL + 1.0, -0.62, false);
    add(new THREE.CylinderGeometry(0.018, 0.018, 0.22, 8), steel, L / 2 - 0.45, FL + 1.12, -0.62, false);
    add(new THREE.SphereGeometry(0.04, 10, 8), new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.4 }), L / 2 - 0.45, FL + 1.24, -0.62, false);
    // operator's seat
    const chair = new THREE.MeshStandardMaterial({ color: 0x1e2226, roughness: 0.8 });
    add(new RoundedBoxGeometry(0.5, 0.12, 0.5, 2, 0.05), chair, L / 2 - 0.95, FL + 0.55, -0.15, false);
    add(new RoundedBoxGeometry(0.1, 0.7, 0.48, 2, 0.05), chair, L / 2 - 1.2, FL + 0.95, -0.15, false);
    add(new THREE.CylinderGeometry(0.04, 0.05, 0.5, 8), steel, L / 2 - 0.95, FL + 0.25, -0.15, false);
    // the insides take no shadows: the moving shell's shadow map shimmers across them otherwise
    for (const o of g.children.slice(firstInside)) (o as THREE.Mesh).receiveShadow = false;
    const sign2 = g.getObjectByName('sign')!; sign2.removeFromParent();
    // the strip maps and next-stop signs get their own per-train textures, so keep them out of the merge
    const own = g.children.filter((o) => o.name === 'strip' || o.name === 'next'); for (const o of own) o.removeFromParent();
    mergeStatic(g);
    g.add(sign2); for (const o of own) g.add(o);
    // sliding door leaves, each with a window, kept separate so they can open at stops
    const leaves = new THREE.Group(); leaves.name = 'doors';
    const leafM = new THREE.MeshStandardMaterial({ color: 0xc9ccd0, roughness: 0.35, metalness: 0.5, side: THREE.DoubleSide });
    for (const sd of [-1, 1]) for (const x of DOORS) for (const dir of [-1, 1]) {
      const leaf = new THREE.Group(); leaf.position.set(x + dir * 0.34, FL + 0.03, sd * (W / 2 + 0.065)); leaf.userData = { x0: x + dir * 0.34, dir };
      const panel = new THREE.Mesh(new THREE.BoxGeometry(0.66, 2.0, 0.035), leafM); panel.position.y = 1.0; panel.castShadow = true; leaf.add(panel);
      const win = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.9), this.glass); win.position.set(0, 1.35, sd * 0.019); win.rotation.y = sd > 0 ? 0 : Math.PI; leaf.add(win);
      leaves.add(leaf);
    }
    g.add(leaves);
    this.proto = g;
  }

  private makeTrain(P: Path, u: number, d: 1 | -1, data: TransitData): Train {
    const c = document.createElement('canvas'); c.width = 512; c.height = 96; const ctx = c.getContext('2d')!;
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    const signMat = new THREE.MeshBasicMaterial({ map: tex });
    const stripMat = new THREE.MeshStandardMaterial({ map: stripTex(P, data), roughness: 0.5 });
    const nc = document.createElement('canvas'); nc.width = 512; nc.height = 80; const nctx = nc.getContext('2d')!;
    const ntex = new THREE.CanvasTexture(nc); ntex.colorSpace = THREE.SRGBColorSpace;
    const nextMat = new THREE.MeshBasicMaterial({ map: ntex });
    const secs: Section[] = [];
    for (let i = 0; i < SECTIONS; i++) {
      const g = this.proto.clone(); (g.getObjectByName('sign') as THREE.Mesh).material = signMat;
      g.traverse((o) => { if (o.name === 'strip') (o as THREE.Mesh).material = stripMat; else if (o.name === 'next') (o as THREE.Mesh).material = nextMat; });
      this.H.scene.add(g);
      const body = this.H.phys.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(0, -500, 0));
      this.H.phys.world.createCollider(RAPIER.ColliderDesc.cuboid(SL / 2 + 0.3, 1.3, 1.33).setTranslation(0, 1.95, 0).setCollisionGroups(groups(G.VEH, 0xffff)), body);
      // halves alternate: cab at the front of the first half of each car, at the back of the second
      secs.push({ g, body, flip: i % 2 === 1 });
    }
    const T: Train = { path: P, u, d, v: 0, dwell: 0, secs, sign: tex, signCtx: ctx, next: ntex, nextCtx: nctx, nextText: '', lookT: Math.random(), blocked: false, dingT: 0, doors: 0, atStop: null, lastStop: null, near: false, pos: new THREE.Vector3(), quat: new THREE.Quaternion(), yaw: 0 };
    this.drawSign(T, data);
    (T as any).data = data;
    return T;
  }
  dest(T: Train) { const L = (T as any).data.lines[T.path.line] as [string, string]; return T.d === T.path.inEnd ? L[1] : L[0]; }
  private drawSign(T: Train, data: TransitData) {
    const g = T.signCtx; g.fillStyle = '#0a0a0a'; g.fillRect(0, 0, 512, 96);
    g.fillStyle = '#00843d'; g.beginPath(); g.arc(48, 48, 34, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#fff'; g.font = 'bold 48px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(T.path.line, 48, 50);
    g.fillStyle = '#ffb21a'; g.font = 'bold 44px Arial'; g.textAlign = 'left'; const L = data.lines[T.path.line]; g.fillText((T.d === T.path.inEnd ? L[1] : L[0]).toUpperCase(), 100, 50);
    T.sign.needsUpdate = true;
  }

  /** next stop ahead of the front of the train */
  nextStop(T: Train) {
    let best: { u: number; name: string } | null = null;
    for (const s of T.path.stops) { const ds = (s.u - T.u) * T.d; if (ds > 0.5 && (!best || ds < (best.u - T.u) * T.d)) best = s; }
    return best;
  }
  stopped(T: Train) { return T.dwell > 0 && T.v < 0.2; }

  // ------------------------------------------------------------------ motion
  update(dt: number, focus: THREE.Vector3, cam: THREE.Vector3, riding: Train | null) {
    this.t += dt;
    const night = this.H.night(); this.glass.emissiveIntensity = 0.02 + night * 0.25; this.lamps.emissiveIntensity = 0.4 + night * 2.2; this.inLight.emissiveIntensity = 1.2 + night * 1.5;
    for (const T of this.trains) {
      if (T.driver) { this.drive(T, dt); this.place(T, cam); continue; }
      const P = T.path;
      // where the train's front is heading
      const front = T.u; const ns = this.nextStop(T);
      const distStop = ns ? (ns.u - front) * T.d : Infinity;
      const distEnd = T.d > 0 ? P.len - 2 - front : front - 2;
      T.near = Math.hypot(this.at(P, T.u).x - focus.x, this.at(P, T.u).z - focus.z) < 900;
      let tgt = VMAX;
      if (T.dwell > 0) {
        T.dwell -= dt; tgt = 0; T.doors = Math.min(1, T.doors + dt * 1.5);
        if (T.dwell <= 0) T.doors = 0;
      } else {
        T.doors = 0;
        const brake = Math.min(distStop, distEnd);
        tgt = Math.min(VMAX, Math.sqrt(Math.max(0, 2 * DEC * (brake - 0.3))) + 0.3);
        if (distStop < 0.6 && T.v < 1.5) { T.dwell = DWELL; T.v = 0; T.atStop = ns!.name; T.lastStop = ns!.name; T.u += distStop * T.d; }
        else if (distEnd < 0.6 && T.v < 1.5) this.turnBack(T);
        else T.atStop = null;
      }
      // something on the track ahead: brake and ring the bell
      if (T.near) {
        T.lookT -= dt;
        if (T.lookT <= 0) {
          T.lookT = 0.25;
          const head = this.at(P, T.u), ahead = this.at(P, T.u + T.d * 3);
          const dx = ahead.x - head.x, dz = ahead.z - head.z, l = Math.hypot(dx, dz) || 1;
          const y = this.H.height(head.x, head.z) + 1.2;
          const r = this.H.phys.ray({ x: head.x + dx / l * 0.9, y, z: head.z + dz / l * 0.9 }, { x: dx / l, y: 0, z: dz / l }, 14, groups(G.VEH, G.VEH | G.PLAYER | G.PED), T.secs[0].body);
          T.blocked = !!r && !T.secs.some((s) => r.collider.parent() === s.body);
          (T as any).blockD = r ? r.t : 99;
        }
        if (T.blocked && T.dwell <= 0) {
          tgt = Math.min(tgt, Math.max(0, ((T as any).blockD - 3.5) * 0.7));
          T.dingT -= dt; if (T.dingT <= 0) { T.dingT = 2.2; const dd = Math.hypot(T.pos.x - focus.x, T.pos.z - focus.z); if (dd < 120) this.H.ding(1 / (1 + dd * 0.03)); }
        }
      }
      T.v += Math.max(-DEC * 2.5 * dt, Math.min(ACC * dt, tgt - T.v));
      if (T.v < 0) T.v = 0;
      T.u += T.d * T.v * dt;
      this.place(T, cam);
    }
  }
  /** the player at the controls: power, brake, coast; doors open when stopped on a platform */
  private drive(T: Train, dt: number) {
    const D = T.driver!; const P = T.path;
    const distEnd = T.d > 0 ? P.len - 2 - T.u : T.u - 2;
    if (!D.target || D.target.name === T.lastStop) D.target = this.nextStop(T);
    if (D.target && (D.target.u - T.u) * T.d < -8) { D.missed = D.target.name; T.lastStop = D.target.name; D.target = this.nextStop(T); }
    if (T.dwell > 0) {
      T.dwell -= dt; T.v = 0; T.doors = Math.min(1, T.doors + dt * 1.5); if (T.dwell <= 0) { T.doors = 0; T.atStop = null; }
    } else {
      T.doors = 0;
      if (D.thr > 0) T.v += ACC * 1.4 * D.thr * dt; else if (D.thr < 0) T.v += DEC * 2.6 * D.thr * dt; else T.v -= 0.12 * dt;
      T.v = Math.max(0, Math.min(VMAX * 1.3, T.v));
      if (distEnd < 0.6) { T.v = 0; this.turnBack(T); T.dwell = 4; D.target = null; return; }
      if (T.v < 0.15 && D.thr <= 0 && D.target) {
        const off = (D.target.u - T.u) * T.d;
        if (Math.abs(off) < 8) { T.v = 0; T.dwell = 6; T.atStop = T.lastStop = D.target.name; D.arrived = { name: D.target.name, off }; }
      }
    }
    T.u += T.d * T.v * dt;
  }
  private turnBack(T: Train) {
    T.u -= T.d * TRAIN; T.d = (-T.d) as 1 | -1; T.dwell = 20; T.v = 0; T.atStop = 'end of the line'; T.lastStop = null;
    this.drawSign(T, (T as any).data);
  }

  private place(T: Train, cam: THREE.Vector3) {
    const P = T.path; const show = Math.hypot(this.at(P, T.u).x - cam.x, this.at(P, T.u).z - cam.z) < 750;
    for (let i = 0; i < SECTIONS; i++) {
      const S = T.secs[i]; const uc = T.u - T.d * (SL / 2 + i * (SL + GAP));
      const fb = this.at(P, uc + T.d * BOGIE / 2), rb = this.at(P, uc - T.d * BOGIE / 2);
      const yf = this.H.height(fb.x, fb.z), yr = this.H.height(rb.x, rb.z);
      const x = (fb.x + rb.x) / 2, z = (fb.z + rb.z) / 2, y = (yf + yr) / 2 + BED + 0.15;
      let yaw = Math.atan2(-(fb.z - rb.z), fb.x - rb.x); if (S.flip) yaw += Math.PI;
      const pitch = Math.atan2(yf - yr, BOGIE) * (S.flip ? -1 : 1);
      S.g.visible = show;
      if (show && i === 0) {
        const ns = this.nextStop(T); const txt = T.dwell > 0 && T.atStop ? T.atStop : ns ? 'Next stop: ' + ns.name : this.dest(T);
        if (txt !== T.nextText) { T.nextText = txt; const c = T.nextCtx; c.fillStyle = '#060606'; c.fillRect(0, 0, 512, 80); c.fillStyle = '#ffae1a'; c.font = 'bold 40px "Courier New", monospace'; c.textAlign = 'center'; c.textBaseline = 'middle';
          let f = 40; while (c.measureText(txt).width > 490 && f > 18) { f -= 2; c.font = `bold ${f}px "Courier New", monospace`; } c.fillText(txt, 256, 42); T.next.needsUpdate = true; }
      }
      if (show) { const ds = S.g.getObjectByName('doors'); if (ds) for (const l of ds.children) l.position.x = l.userData.x0 + l.userData.dir * 0.6 * T.doors; }
      S.g.position.set(x, y, z); S.g.rotation.set(0, yaw, pitch, 'YXZ');
      if (T.near) { S.body.setNextKinematicTranslation({ x, y, z }); S.body.setNextKinematicRotation(new THREE.Quaternion().setFromEuler(S.g.rotation)); }
      else if (S.body.translation().y > -400) S.body.setNextKinematicTranslation({ x, y: -500, z });
      if (i === 0) { T.pos.set(x, y, z); T.quat.setFromEuler(S.g.rotation); T.yaw = Math.atan2(-(fb.z - rb.z), fb.x - rb.x); }
    }
  }

  private segGrid: Map<string, number[]> | null = null;
  /** whether a spot is on the track bed (within r of a rail centre line): people keep off it */
  onTracks(x: number, z: number, r = 2.4) {
    if (!this.segGrid) {
      const G = new Map<string, number[]>();
      for (const P of this.paths) for (let i = 1; i < P.pts.length; i++) {
        const [ax, az] = P.pts[i - 1], [bx, bz] = P.pts[i];
        const x0 = Math.floor((Math.min(ax, bx) - 4) / 16), x1 = Math.floor((Math.max(ax, bx) + 4) / 16), z0 = Math.floor((Math.min(az, bz) - 4) / 16), z1 = Math.floor((Math.max(az, bz) + 4) / 16);
        for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) { const k = cx + ',' + cz; let l = G.get(k); if (!l) G.set(k, l = []); l.push(ax, az, bx, bz); }
      }
      this.segGrid = G;
    }
    const l = this.segGrid.get(Math.floor(x / 16) + ',' + Math.floor(z / 16)); if (!l) return false;
    for (let i = 0; i < l.length; i += 4) {
      const ax = l[i], az = l[i + 1], dx = l[i + 2] - ax, dz = l[i + 3] - az; const L = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L)); const ex = ax + dx * t - x, ez = az + dz * t - z;
      if (ex * ex + ez * ez < r * r) return true;
    }
    return false;
  }

  /** the train whose side the player is standing beside, if any */
  beside(p: THREE.Vector3, r = 3.4): { T: Train; sec: number } | null {
    let best: { T: Train; sec: number } | null = null, bd = r;
    for (const T of this.trains) {
      if (!T.near) continue;
      for (let i = 0; i < SECTIONS; i++) {
        const g = T.secs[i].g; const dx = p.x - g.position.x, dz = p.z - g.position.z;
        const c = Math.cos(g.rotation.y), s = Math.sin(g.rotation.y);
        const lx = dx * c - dz * s, lz = dx * s + dz * c; // into the half's frame (+x along it)
        if (Math.abs(lx) > SL / 2 + 0.4 || Math.abs(p.y - g.position.y) > 3) continue;
        const side = Math.abs(lz) - 1.33; if (side < bd) { bd = side; best = { T, sec: i }; }
      }
    }
    return best;
  }
  /** a spot on the platform side of a stopped train to step off to */
  stepOff(T: Train, sec: number, side: number) {
    const g = T.secs[sec].g; const c = Math.cos(g.rotation.y), s = Math.sin(g.rotation.y);
    const lx = 2.6, lz = side * 2.4; // local, beside a door
    return new THREE.Vector3(g.position.x + lx * c + lz * s, g.position.y, g.position.z - lx * s + lz * c);
  }
  /** a rider's eye inside a section: on a seat by the window, at seated height */
  seatEye(T: Train, sec: number, out = new THREE.Vector3(), cab = false) {
    // passengers sit in a window seat; the operator sits at the console in the lead half's cab
    if (cab) return out.set(SL / 2 - 0.92, FLOOR + 1.28, -0.15).applyEuler(T.secs[0].g.rotation).add(T.secs[0].g.position);
    return out.set(-0.45, FLOOR + 1.2, 0.62).applyEuler(T.secs[sec].g.rotation).add(T.secs[sec].g.position);
  }
  /** the train stop the player is standing at (within r m), with the next train due and how soon */
  waiting(p: THREE.Vector3, r = 22): { name: string; line: string; dest: string; secs: number } | null {
    let best: { name: string; line: string; dest: string; secs: number } | null = null; let bd = r;
    for (const P of this.paths) for (const st of P.stops) {
      const q = this.at(P, st.u); const d = Math.hypot(q.x - p.x, q.z - p.z); if (d > bd) continue;
      // the soonest train on this track heading for this stop
      let eta = Infinity, who: Train | null = null;
      for (const T of this.trains) {
        if (T.path !== P) continue;
        const ahead = (st.u - T.u) * T.d;
        const t = ahead >= 0 ? ahead / (VMAX * 0.7) + Math.max(0, T.dwell) : (T.d > 0 ? P.len - T.u + P.len - st.u : T.u + st.u) / (VMAX * 0.7) + 20;
        if (t < eta) { eta = t; who = T; }
      }
      if (!who) continue;
      bd = d; best = { name: st.name, line: P.line, dest: this.dest(who), secs: Math.round(eta) };
    }
    return best;
  }
  blips() { return this.trains.filter((T) => T.near).map((T) => ({ x: T.pos.x, z: T.pos.z })); }
}

// ------------------------------------------------------------------ textures
let _ballast: THREE.MeshStandardMaterial | null = null;
function ballastMat() {
  if (_ballast) return _ballast;
  const c = document.createElement('canvas'); c.width = 256; c.height = 256; const g = c.getContext('2d')!;
  g.fillStyle = '#6d6a64'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 9000; i++) { const v = 70 + Math.random() * 90; g.fillStyle = `rgb(${v},${v * 0.97},${v * 0.92})`; g.fillRect(Math.random() * 256, Math.random() * 256, 2 + Math.random() * 3, 2 + Math.random() * 3); }
  // one sleeper per texture repeat, weathered wood
  const grd = g.createLinearGradient(0, 70, 0, 186); grd.addColorStop(0, '#4a3a2c'); grd.addColorStop(0.5, '#5a4733'); grd.addColorStop(1, '#3e3125');
  g.fillStyle = grd; g.fillRect(14, 84, 228, 88);
  for (let i = 0; i < 40; i++) { g.strokeStyle = `rgba(20,14,8,${0.15 + Math.random() * 0.25})`; g.beginPath(); const y = 86 + Math.random() * 84; g.moveTo(14, y); g.lineTo(242, y + (Math.random() - 0.5) * 6); g.stroke(); }
  g.fillStyle = '#2b2b2b'; for (const x of [46, 194]) g.fillRect(x - 9, 82, 18, 92);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  _ballast = new THREE.MeshStandardMaterial({ map: t, roughness: 0.95, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  return _ballast;
}
let _rail: THREE.MeshStandardMaterial | null = null;
function railMat() { return _rail ??= new THREE.MeshStandardMaterial({ color: 0x8a8580, roughness: 0.3, metalness: 0.9, side: THREE.DoubleSide }); }
let _pole: THREE.MeshStandardMaterial | null = null;
function poleMat() { return _pole ??= new THREE.MeshStandardMaterial({ color: 0x3d4a3f, roughness: 0.6, metalness: 0.5 }); }

// ------------------------------------------------------------------ inside textures
function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, repeat = false) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}
/** grey rubber floor with flecks */
function speckleTex() {
  const t = canvasTex(256, 256, (g) => { g.fillStyle = '#5b6066'; g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 4000; i++) { const v = Math.random(); g.fillStyle = v < 0.5 ? '#3e4247' : v < 0.85 ? '#7a8087' : '#b9bec4'; g.fillRect(Math.random() * 256, Math.random() * 256, 1.5, 1.5); } }, true);
  t.repeat.set(6, 1.5); return t;
}
/** navy transit moquette with a small repeating pattern */
function moquetteTex() {
  const t = canvasTex(128, 128, (g) => { g.fillStyle = '#1d2c4f'; g.fillRect(0, 0, 128, 128);
    for (let y = 0; y < 128; y += 16) for (let x = (y / 16) % 2 ? 8 : 0; x < 128; x += 16) {
      g.fillStyle = '#3f6fb0'; g.fillRect(x + 3, y + 6, 6, 2); g.fillStyle = '#27a06a'; g.fillRect(x + 6, y + 3, 2, 6); }
    for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(255,255,255,${Math.random() * 0.06})`; g.fillRect(Math.random() * 128, Math.random() * 128, 1, 1); } }, true);
  t.repeat.set(2, 2); return t;
}
/** four generic ad cards stacked in one texture (no real brands) */
function adTex() {
  return canvasTex(512, 512, (g) => {
    const cards: [string, string, string][] = [['#0b5fa5', '#ffffff', 'SEE SOMETHING? SAY SOMETHING.'], ['#f3f0e6', '#1c1c1c', 'COMMUNITY COLLEGE · ENROLL NOW'], ['#00843d', '#ffffff', 'OFFER YOUR SEAT TO THOSE WHO NEED IT'], ['#1c1c1c', '#ffcc33', 'LEARN TO CODE · NIGHT CLASSES']];
    cards.forEach(([bg, fg, txt], i) => { const y = i * 128; g.fillStyle = bg; g.fillRect(0, y, 512, 128); g.fillStyle = fg; g.font = 'bold 34px Helvetica, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      let f = 34; while (g.measureText(txt).width > 480 && f > 16) { f -= 2; g.font = `bold ${f}px Helvetica, Arial, sans-serif`; } g.fillText(txt, 256, y + 64); g.strokeStyle = 'rgba(0,0,0,.25)'; g.strokeRect(2, y + 2, 508, 124); });
  });
}
/** the strip map over the doors: this branch's stops in order, on a green line */
function stripTex(P: Path, data: TransitData) {
  return canvasTex(1024, 160, (g) => {
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, 1024, 160);
    g.fillStyle = '#00843d'; g.fillRect(20, 78, 984, 10);
    g.beginPath(); g.arc(46, 40, 26, 0, Math.PI * 2); g.fill(); g.fillStyle = '#fff'; g.font = 'bold 34px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(P.line, 46, 42);
    const L = data.lines[P.line]; g.fillStyle = '#1c1c1c'; g.font = 'bold 22px Arial'; g.textAlign = 'left'; g.fillText(`${L[0]}  ↔  ${L[1]}`, 84, 40);
    const st = P.stops; const n = st.length;
    st.forEach((s, i) => { const x = 40 + (i / Math.max(1, n - 1)) * 944; g.fillStyle = '#fff'; g.strokeStyle = '#00843d'; g.lineWidth = 4; g.beginPath(); g.arc(x, 83, 9, 0, Math.PI * 2); g.fill(); g.stroke();
      g.save(); g.translate(x, 100); g.rotate(0.6); g.fillStyle = '#1c1c1c'; g.font = '15px Arial'; g.textAlign = 'left'; g.fillText(s.name, 0, 4); g.restore(); });
  });
}
