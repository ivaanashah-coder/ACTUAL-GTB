// The game: wires the renderer, streamed world, physics, player, cars, weapons, shop, HUD and
// multiplayer together and runs the frame loop.
import * as THREE from 'three';
import { BikeTricks } from './vehicles/bikeTricks';
import { inPoly, clamp } from './core/math';
import { loadTextures, type Slot } from './render/textures';
import { Gfx, Weather } from './render/renderer';
import { U } from './render/materials';
import { Input } from './core/input';
import { Audio } from './core/audio';
import { loadSettings, Settings, LOD } from './core/settings';
import { Physics, RAPIER, G, groups } from './physics/physics';
import { Ragdoll, RagHost } from './npc/ragdoll';
import { Paramedic } from './world/paramedic';
import { StreetEvents } from './world/events';
import { Firefighter } from './world/fires';
import { Delivery } from './world/delivery';
import { Streamer, ParkedCar } from './world/streamer';
import { HomeModel, HomeSite } from './world/homes';
import { virtualLight, lightPool } from './render/lightPool';
import { glow } from './render/glowPools';
import { Region } from './world/region';
import { Showcase } from './world/showcase';
import { Demolition } from './world/demolition';
import { loadCarModels, carModels } from './vehicles/glbCars';
import { Player } from './player/player';
import { Avatar, lookFromEquip } from './player/avatar';
import { HAIR_STYLES, HAIR_COLORS } from '../shared/look';
import { CameraRig } from './player/camera';
import { Vehicle, DriveInput, typeIndex, vehicleVisual } from './vehicles/vehicle';
import { CAR_TYPES, TYPE_BY_ID } from './vehicles/carModels';
import { Weapons, weaponModel, Hit } from './weapons/weapons';
import { WEAPONS, ITEM, WeaponDef } from '../shared/catalog';
import type { NetPlayer, NetVehicle, S2C, PlayerLook } from '../shared/protocol';
import { ProfileStore } from './shop/profile';
import { Shop } from './shop/shop';
import { Hud, Blip } from './ui/hud';
import { Net, playerId } from './net/net';
import { spawnOffset } from '../shared/cloudNet';
import { Peds } from './npc/peds';
import { Cred } from './npc/cred';
import { Roads } from './npc/roads';
import { Traffic } from './npc/traffic';
import { Police } from './npc/police';
import { Robbery } from './world/robbery';
import { Trolleys, Train } from './world/trolleys';
/** the on-foot camera yaw (0 = looking down +z) that looks the way a train with model yaw y is heading (+x) */
const trainLook = (y: number) => Math.atan2(Math.cos(y), -Math.sin(y));
const angDiff = (a: number, b: number) => { let d = b - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; };
import { Respray } from './world/respray';
import { Garage, GARAGE_MAX } from './world/garage';
import { Jobs } from './world/jobs';
import { Vigilante } from './world/vigilante';
import { Gangs } from './world/gangs';
import { Gps } from './world/gps';
import { Races } from './world/races';
import { Stunts } from './world/stunts';
import { Radio } from './core/radio';
import { Exports } from './world/exports';
import { Armored } from './world/armored';
import { buildChute } from './player/parachute';

const BASE = (import.meta as any).env?.BASE_URL ?? './';
const WORLD = BASE + 'world/';
const IDLE: DriveInput = { throttle: 0, brake: 0, steer: 0, handbrake: true, nitro: false };
/** the carport in the Centre Street lot: centre and the way its open front faces */
const GARAGE_PAD = { x: 5137.4, z: 1586.4, yaw: Math.atan2(-5, 6.9) };
const SAFEHOUSES: Record<string, { label: string; x: number; z: number }> = {
  village: { label: 'Brookline Village safehouse', x: 5492.1, z: 2625.5 },
  coolidge: { label: 'Coolidge Corner loft', x: 5281.3, z: 1599.2 },
};

interface Remote { id: string; name: string; avatar: Avatar; body: RAPIER.RigidBody; collider: RAPIER.Collider; weapon: string; lookKey: string; last: THREE.Vector3; speed: number; vel: THREE.Vector3; inCar: boolean; swim?: boolean; sink?: number }
interface Pickup { mesh: THREE.Object3D; x: number; y: number; z: number; amount: number; unlight?: () => void }
interface StreetPt { x: number; z: number; s: number; dir: number }
/** Coolidge Corner Theatre (290 Harvard St, Overture address point) and the old game's start, 40 m east and 60 m south of it */
const START = new THREE.Vector3(5227.8, 0, 1591.9); // Ivaan's spawn (same frame as /classic)
const START_YAW = Math.atan2(-0.9281, 0.3722); // his heading, along Beacon Street
const CORNER = { x: 5281.3, z: 1599.2 }; // Coolidge Corner (Beacon St and Harvard St)
interface Wreck { v: Vehicle; t: number }

function el<T extends HTMLElement = HTMLElement>(id: string) { return document.getElementById(id) as T; }
function progress(msg: string, k?: number) { const m = el('load-msg'); if (m) m.textContent = msg; const b = el('load-bar'); if (b && k !== undefined) b.style.width = Math.round(k * 100) + '%'; }

export class Game {
  settings: Settings = loadSettings();
  canvas = el<HTMLCanvasElement>('game');
  gfx!: Gfx; input!: Input; phys!: Physics; streamer!: Streamer; player!: Player; cam!: CameraRig; weapons!: Weapons;
  audio = new Audio(); store!: ProfileStore; shop!: Shop; hud!: Hud; net!: Net;
  homes: HomeModel[] = []; showcase: Showcase | null = null; regions = new Map<string, Region>();
  private lastRide: string | null = null; private vT = -9;
  car: Vehicle | null = null; vehicles = new Map<string, Vehicle>(); wrecks: Wreck[] = []; delivered: string | null = null;
  private lobbyT = 0;
  remotes = new Map<string, Remote>(); colliderToRemote = new Map<number, string>(); colliderToVehicle = new Map<number, string>();
  weapon = 'pistol'; mag: Record<string, number> = {}; reloadT = 0; fireT = 0; aiming = false; scoped = false;
  pickups: Pickup[] = []; streetGrid = new Map<string, StreetPt[]>(); streetNames: string[] = [];
  home = new THREE.Vector3(); homeYaw = 0;
  private vid = 0; private lastVel = new THREE.Vector3(); private airT = 0; private deadT = 0; private prag: Ragdoll | null = null; private deathVel = new THREE.Vector3(); private _rs = new THREE.Vector3();
  private pragHost: RagHost = {
    ground: (x, z) => this.groundY(x, z),
    blocked: (a, b) => { const d = this._rs.set(b.x - a.x, 0, b.z - a.z); const L = d.length(); if (L < 1e-4) return false; d.divideScalar(L); return !!this.phys.ray({ x: a.x, y: Math.max(a.y, b.y) + 0.2, z: a.z }, d, L + 0.15, groups(G.PLAYER, G.WORLD)); },
  }; private time = 0; private wxT = 200; private incomeT = 60;
  private hudT = 0; private fps = 0; private frames = 0; private fpsT = 0; private pickupT = 0; private helpT = 18; private prevT = performance.now();
  private waitGround = true; private shopWasOpen = false;

  async start() {
    progress('Starting the physics engine', 0.05);
    if (!document.createElement('canvas').getContext('webgl2')) throw new Error('This browser has no WebGL 2, which the game needs.');
    this.phys = await Physics.create();
    this.gfx = new Gfx(this.canvas, this.settings);
    this.textures = loadTextures(this.gfx.renderer.capabilities.getMaxAnisotropy()); // photo textures, if any were dropped in
    this.input = new Input(this.canvas);
    this.cam = new CameraRig(this.gfx.camera, this.phys, this.settings.fov);
    this.audio.setVolume(this.settings.volume);

    this.streamer = new Streamer(WORLD, this.phys); this.streamer.detail = [CORNER.x, CORNER.z, 260];
    this.streamer.radius = this.settings.tileRadius; this.streamer.physicsRadius = 1; this.streamer.lod = { ...LOD[this.settings.quality] };
    await this.streamer.init((s) => progress(s, 0.15));
    this.gfx.scene.add(this.streamer.root);
    this.indexStreets();

    const W = this.streamer.world.bounds[2] + 33, H = this.streamer.world.bounds[3] + 33;
    this.hud = new Hud(W, H, WORLD + 'overview.webp');
    const name = this.settings.name || 'Player' + Math.floor(Math.random() * 900 + 100);
    this.store = new ProfileStore(name);
    this.weapons = new Weapons(this.phys, {
      vehicleOf: (c) => this.colliderToVehicle.get(c.handle) ?? null,
      playerOf: (c) => this.colliderToRemote.get(c.handle) ?? null,
      pedOf: (c) => this.peds?.pedOf(c) ?? null,
    });
    this.weapons.onExplode = (at, owner, local, w) => {
      if (w === 'tank') { this.explosion(at, 11, 950, local); if (local) this.net.send({ t: 'boom', at: v3(at), w: 'tank' }); return; }
      this.explosion(at, WEAPONS[w]?.splash ?? 8, WEAPONS[w]?.dmg ?? 200, local);
    };
    this.gfx.scene.add(this.weapons.group);
    // buildings can be shot and blown up until they collapse
    this.demo = new Demolition(this.streamer, this.phys, this.gfx.scene);
    this.demo.puff = (at, s, l, c) => this.weapons.puff(at, s, l, c);
    this.demo.onCollapse = (id, d) => this.net?.send({ t: 'demolish', id, d });
    this.demo.onFall = (at, size) => { const d = at.distanceTo(this.gfx.camera.position); this.audio.rumble(d); this.shakeT = Math.max(this.shakeT, Math.min(1, (size * 1.5) / Math.max(12, d))); };

    // hand-built houses
    progress('Building houses', 0.4);
    const details = await (await fetch(WORLD + 'home-details.json')).json().catch(() => ({}));
    for (const site of (this.streamer.world.homeSites ?? []) as HomeSite[]) {
      const h = new HomeModel(site, details[site.id] ?? {}).build(this.streamer.terrain, this.streamer.streets, this.phys);
      this.homes.push(h); this.gfx.scene.add(h.group);
    }
    // start exactly where Ivaan's version starts: on the Beacon Street sidewalk west of Coolidge
    // Corner, facing along the street (same spot and heading as /classic)
    this.home.copy(START); this.homeYaw = START_YAW;
    const spawn = spawnOffset(playerId); this.home.x += spawn.x; this.home.z += spawn.z;
    if (!this.streetNames.length) this.indexStreets();

    // the most detailed part of the map: 300 m around the start
    await loadCarModels(BASE);
    const show = await (await fetch(WORLD + 'showcase.json')).json().catch(() => null);
    if (show?.places) this.showcase = new Showcase(show, { phys: this.phys, terrain: this.streamer.terrain, scene: this.gfx.scene, streets: this.streamer.streets, nearestStreet: (x, z, r) => this.nearestStreet(x, z, r) });

    // the Green Line: real B, C, D and E branch tracks and stops
    const transit = await (await fetch(WORLD + 'transit.json')).json().catch(() => null);
    if (transit?.tracks) this.trolleys = new Trolleys({ phys: this.phys, scene: this.gfx.scene, height: (x, z) => this.streamer.terrain.height(x, z), night: () => this.gfx.nightness, ding: (v) => this.audio.ding(v) }, transit);

    // Sudsy's Car Wash on Tappan Street (the respray from Ivaan's version)
    this.respray = new Respray({
      phys: this.phys, scene: this.gfx.scene, height: (x, z) => this.streamer.terrain.height(x, z),
      car: () => { const c = this.car; if (!c) return null; return { pos: c.pos(), speed: c.speed(), health: c.health, setColor: (k) => c.setColor(k), repair: () => { c.health = 100; c.burning = 0; c.undent(); c.paint.roughness = 0.38; c.paint.clearcoat = 0.8; } }; },
      wanted: () => this.police.level, copsNear: (p, r) => this.traffic.cops().some((d) => d.v.pos().distanceTo(p) < r) || this.peds.cops().some((o) => o.pos.distanceTo(p) < r),
      money: () => this.store.profile.money, pay: (n) => this.store.earnLocal(n, 0), clearWanted: () => this.police.clear(),
      toast: (t, k) => this.hud.toast(t, k), big: (a, b) => { this.hud.toast(`${a}  ${b}`, 'good'); this.audio.cash(); }, help: (t) => this.hud.help(t), sound: () => this.audio.click(),
    }, { x: 4781.6, z: 2770.0, front: [4784.6, 2763.2] });

    // your garage: a carport in the Centre Street lot where you keep the cars you like
    this.garage = new Garage({
      phys: this.phys, scene: this.gfx.scene, height: (x, z) => this.streamer.terrain.height(x, z),
      car: () => { const c = this.car; if (!c || c.dead) return null; return { pos: c.pos(), speed: c.speed(), type: c.T.id, color: c.color, name: carLabel(c.T.id), air: c.T.id === 'plane' || c.T.id === 'heli', kept: c.id === this.delivered }; },
      wanted: () => this.police.level, night: () => this.gfx.nightness, pressed: (c) => this.input.hit(c),
      store: () => { const c = this.car; if (!c) return; this.exitCar(); this.removeVehicle(c); },
      toast: (t, k) => this.hud.toast(t, k), help: (t) => this.hud.help(t), sound: () => this.audio.click(),
    }, GARAGE_PAD);

    // stream the neighbourhood before dropping the player in
    const focus = this.home.clone();
    const t0 = performance.now();
    while (!this.streamer.groundReady(focus.x, focus.z) && performance.now() - t0 < 60000) {
      this.streamer.update(focus, 0.05, 0, 0);
      progress(`Streaming the neighbourhood (${this.streamer.loadedCount()} tiles ready, ${this.streamer.pendingCount()} to go)`, 0.5 + Math.min(0.45, this.streamer.loadedCount() * 0.05));
      await new Promise((r) => setTimeout(r, 60));
    }
    this.player = new Player(this.phys, this.home.x, this.groundY(this.home.x, this.home.z), this.home.z);
    this.player.yaw = this.homeYaw; this.cam.yaw = this.homeYaw; this.cam.pitch = 0.12;
    this.gfx.scene.add(this.player.avatar.root);
    // at night a soft warm light from the camera side keeps the player readable, like the spill from the lit street around them
    this.fill.position.set(0.3, 2.0, -0.9); virtualLight(this.fill, this.player.avatar.root);
    this.chuteG = buildChute(); this.chuteG.visible = false; this.player.avatar.root.add(this.chuteG);
    // people on the pavements, and street cred for driving close to things, like Ivaan's version
    this.roads = new Roads(this.streamer.streets); this.gps = new Gps(this.roads);
    this.peds = new Peds({
      phys: this.phys, scene: this.gfx.scene, roads: this.roads, camera: this.gfx.camera,
      groundY: (x, z) => this.standY(x, z), insideBuilding: (x, z) => this.insideBuilding(x, z),
      cars: () => this.vehicles.values(), playerCar: () => this.car,
      onDrop: (x, y, z, amount) => this.makePickup(x, y + 0.45, z, amount),
      onCloseCall: () => this.cred.add('CLOSE CALL', undefined, 10 * (this.cred.combo + 1)),
      onHit: (killed) => { this.hud.hitMarker(); if (this.car && killed) this.cred.add('HIT'); },
      onCrime: (kind, at) => this.police?.crime(kind, at),
      onMug: (at) => { this.police?.crime('robSeen', at); this.hud.toast('Mugging: the wallet is on the ground. Grab it before the police show up.', 'good'); },
      copTarget: () => { const P = this.player; if (!this.police || this.police.level === 0 || P.dead || this.bustedT > 0 || this.robbery?.inside) return null; return { pos: this.car ? this.car.pos() : P.feet(), inCar: !!this.car, shoot: this.police.level >= 2 }; },
      copShoot: (from, to, hit) => this.copShot(from, to, hit),
      onTracks: (x, z) => this.trolleys?.onTracks(x, z) ?? false,
      gunModel: () => weaponModel('pistol'),
      gangTarget: () => { const P = this.player; if (P.dead || this.bustedT > 0 || this.robbery?.inside) return null; return { pos: this.car ? this.car.pos() : P.feet(), inCar: !!this.car, shoot: true }; },
    });
    this.peds.setQuality(this.settings.quality);
    // moving traffic: real cars with simple drivers; press F beside one to drag the driver out
    this.traffic = new Traffic({
      phys: this.phys, roads: this.roads, camera: this.gfx.camera,
      makeCar: (type, x, z, rot) => { const t = TYPE_BY_ID[type]; if (t === undefined) return null; const y = this.groundY(x, z); if (!isFinite(y)) return null; const v = new Vehicle(this.phys, t, x, y + 0.35, z, rot, { id: this.newVid() }); this.addVehicle(v); return v; },
      removeCar: (v) => { if (v !== this.car) this.removeVehicle(v); },
      people: () => this.peds.standing(), driverFigure: (cop, bike) => this.peds.driverFigure(cop, bike),
      insideBuilding: (x, z) => this.insideBuilding(x, z),
    });
    this.traffic.setQuality(this.settings.quality);
    // the wanted level: police cruisers and officers on foot
    this.police = new Police({
      phys: this.phys, traffic: this.traffic, peds: this.peds, roads: this.roads,
      player: () => ({ pos: this.player.feet(), vel: this.player.vel, car: this.car, dead: this.player.dead }),
      toast: (t, k) => this.hud.toast(t, k), stars: (n, f) => this.hud.wanted(n, f), carName: (v) => carLabel(v.T.id),
      busted: (fine) => this.busted(fine),
    });
    // walk into shops, rob registers, break open cash machines
    this.robbery = new Robbery({
      phys: this.phys, scene: this.gfx.scene, fronts: () => this.showcase?.fronts ?? [],
      player: () => ({ pos: this.player.pos, inCar: !!this.car, dead: this.player.dead, aiming: this.aiming, armed: (WEAPONS[this.weapon]?.slot ?? 0) > 0, aimDir: this.cam.aimDir() }),
      teleport: (p, yaw) => { const P = this.player; P.teleport(p.x, p.y, p.z); P.yaw = yaw; this.cam.yaw = yaw; this.lastPos.copy(P.pos); },
      pay: (amt) => this.earn('pickup', amt), drop: (x, y, z, amt) => this.makePickup(x, y + 0.45, z, amt),
      help: (t) => { if (t !== this.robHelp) { this.robHelp = t; this.hud.help(t); } },
      toast: (t, k) => this.hud.toast(t, k),
      crime: (k, at) => { if (k === 'rob') this.police.report('rob'); else this.police.crime('robSeen', at); },
      sparks: (at) => { for (let i = 0; i < 3; i++) this.weapons.puff(at.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.3, Math.random() * 0.3, (Math.random() - 0.5) * 0.3)), 0.08, 0.35, 0xffd27a); },
      pressed: (c) => this.input.hit(c),
      buy: (cost, heal) => { const P = this.player; if (this.store.profile.money < cost) return 'money'; if (heal > 0 && P.health >= 100) return 'full'; this.store.earnLocal(-cost, 0); P.health = Math.min(100, P.health + heal); this.audio.cash(); return 'ok'; },
      barber: (what) => {
        const cost = what === 'style' ? 25 : what === 'color' ? 15 : 10; const st = this.store; if (st.profile.money < cost) return { ok: false, text: 'You need $' + cost + '.' };
        const cur = (st.profile.equip.hair ?? '').split(':'); let style: string = (HAIR_STYLES as readonly string[]).includes(cur[1]) ? cur[1] : 'short'; let col = parseInt(cur[2] ?? '', 16); if (!isFinite(col)) col = HAIR_COLORS[0];
        let text = '';
        if (what === 'style') { style = HAIR_STYLES[((HAIR_STYLES as readonly string[]).indexOf(style) + 1) % HAIR_STYLES.length]; text = style === 'bald' ? 'The barber shaves your head clean.' : 'The barber gives you a ' + style + ' cut.'; }
        else if (what === 'color') { col = HAIR_COLORS[(HAIR_COLORS.indexOf(col) + 1) % HAIR_COLORS.length]; text = 'New hair colour.'; }
        if (what === 'beard') { const on = st.profile.equip.beard !== 'beard'; st.equip('beard', on ? 'beard' : null); text = on ? 'The barber shapes you a full beard.' : 'A clean shave.'; if (!st.profile.equip.hair) st.equip('hair', 'hair:' + style + ':' + col.toString(16)); }
        else st.equip('hair', 'hair:' + style + ':' + col.toString(16));
        st.earnLocal(-cost, 0); this.audio.cash(); return { ok: true, text: text + ' (-$' + cost + ')' };
      },
      lift: () => {
        const P = this.player; P.gym = 2.5; P.curl = 1; this.reps++; const set = 12;
        if (this.reps < set) return { reps: this.reps, set, fit: P.fit, done: false };
        this.reps = 0; P.fit = Math.min(10, P.fit + 0.5); localStorage.setItem('gtb_fit', String(P.fit)); P.health = 100; this.audio.cash();
        return { reps: set, set, fit: P.fit, done: true };
      },
      fitness: () => this.player.fit,
      charge: (cost) => { if (this.store.profile.money < cost) return false; this.store.earnLocal(-cost, 0); this.audio.cash(); return true; },
      sit: (p, yaw) => { const P = this.player; P.teleport(p.x, p.y, p.z); P.yaw = yaw; this.cam.yaw = yaw; this.lastPos.copy(P.pos); P.vel.set(0, 0, 0); P.seat = true; },
      seated: () => this.player.seat,
      heal: (n) => { const P = this.player; P.health = Math.min(100, P.health + n); },
    });
    this.radio = new Radio(this.audio);
    // the export yard off Harvard Street: bring the cars on the buyer's list
    { const x = 5283.9, z = 2370.1; this.streamer.clearings.push({ x, z, r: 18 }); { const n = { x: x - 0.685 * 16, z: z - 0.728 * 16, r: 10 }; this.streamer.noParking.push(n); for (const c of this.streamer.parkedNear(n.x, n.z, n.r)) this.streamer.take(c); } this.streamer.markDirty(); this.exports = new Exports({
      scene: this.gfx.scene, phys: this.phys,
      car: () => { const c = this.car; if (!c || c.dead) return null; return { id: c.id, type: c.T.id, name: carLabel(c.T.id), pos: c.pos(), speed: c.speed(), health: c.health, mine: c.id === this.delivered }; },
      take: () => { const c = this.car; if (!c) return; this.exitCar(); this.removeVehicle(c); },
      pay: (n) => this.earn('delivery', n), toast: (t, k) => this.hud.toast(t, k), help: (t) => this.hud.help(t),
    }, new THREE.Vector3(x, this.streamer.terrain.height(x, z), z), -2.38, (id) => carLabel(id)); }
    // taxi jobs: J in a Brookline Cab
    this.jobs = new Jobs({
      scene: this.gfx.scene, roads: this.roads, groundY: (x, z) => this.groundY(x, z),
      taxi: () => { const c = this.car; if (!c || c.T.id !== 'taxi' || c.dead) return null; return { pos: c.pos(), speed: c.speed(), health: c.health, group: c.group, cabin: c.chassis, seat: c.M.seat }; },
      fare: () => this.peds.figure('Taxi!'), seated: () => this.peds.driverFigure(), dropOff: (x, z) => { this.peds.walkerAt(x, z); },
      placeName: (x, z) => { const s = this.nearestStreet(x, z, 60); return (s && this.streetNames[s.s]) || this.locationName(new THREE.Vector3(x, 0, z)); },
      pay: (n) => this.earn('delivery', n), toast: (t, k) => this.hud.toast(t, k), help: (t) => this.hud.help(t), cash: () => {}, click: () => this.audio.click(),
    });
    // paramedic calls: J in an ambulance
    this.medic = new Paramedic({
      scene: this.gfx.scene, roads: this.roads, phys: this.phys, groundY: (x, z) => this.groundY(x, z), insideBuilding: (x, z) => this.insideBuilding(x, z),
      ambulance: () => { const c = this.car; if (!c || c.T.id !== 'ambulance' || c.dead) return null; return { pos: c.pos(), speed: c.speed(), health: c.health }; },
      patient: () => this.peds.figure('Help!'), rag: this.pragHost,
      placeName: (x, z) => { const s = this.nearestStreet(x, z, 60); return (s && this.streetNames[s.s]) || this.locationName(new THREE.Vector3(x, 0, z)); },
      pay: (n) => this.earn('delivery', n), toast: (t, k) => this.hud.toast(t, k), help: (t) => this.hud.help(t), big: (t, k) => this.hud.banner(t, k), click: () => this.audio.click(), night: () => this.gfx.nightness,
    });
    // fires, the fire engine's deck gun and firefighter calls (J in a fire engine)
    this.fire = new Firefighter({
      scene: this.gfx.scene, roads: this.roads, groundY: (x, z) => this.groundY(x, z), insideBuilding: (x, z) => this.insideBuilding(x, z),
      puff: (at, size, life, color) => this.weapons.puff(at, size, life, color),
      truck: () => { const c = this.car; if (!c || c.T.id !== 'firetruck' || c.dead) return null; return { pos: c.pos(), speed: c.speed() }; },
      player: () => ({ pos: this.player.pos, inCar: !!this.car, dead: this.player.dead }), hurt: (n) => this.hurtMe(n),
      placeName: (x, z) => { const s = this.nearestStreet(x, z, 60); return (s && this.streetNames[s.s]) || this.locationName(new THREE.Vector3(x, 0, z)); },
      pay: (n) => this.earn('delivery', n), toast: (t, k) => this.hud.toast(t, k), help: (t) => this.hud.help(t), big: (t, k) => this.hud.banner(t, k), click: () => this.audio.click(),
    });
    // food delivery shifts: J on a street bike
    this.delivery = new Delivery({
      scene: this.gfx.scene, roads: this.roads, groundY: (x, z) => this.groundY(x, z), fronts: () => this.showcase?.fronts ?? [],
      bike: () => { const c = this.car; if (!c || c.T.id !== 'bike' || c.dead || !c.bike) return null; return { pos: c.pos(), speed: c.speed(), health: c.health, root: c.bike.root }; },
      customer: () => this.peds.figure('Thanks!'),
      placeName: (x, z) => { const s = this.nearestStreet(x, z, 60); return (s && this.streetNames[s.s]) || this.locationName(new THREE.Vector3(x, 0, z)); },
      pay: (n) => this.earn('delivery', n), toast: (t, k) => this.hud.toast(t, k), help: (t) => this.hud.help(t), click: () => this.audio.click(),
    });
    // street events: a bag snatcher every few minutes
    this.events = new StreetEvents({
      scene: this.gfx.scene, peds: this.peds, groundY: (x, z) => this.groundY(x, z),
      player: () => ({ pos: this.car ? this.car.pos() : this.player.pos, dead: this.player.dead, inCar: !!this.car, speed: this.car ? this.car.speed() : 0 }),
      busy: () => this.medic.active || this.fire.active || this.delivery.active || this.jobs.active || this.vigilante.active || this.races.stage !== 'idle' || !!this.ride || this.shop.open,
      pay: (n) => this.earn('delivery', n), toast: (t, k) => this.hud.toast(t, k), help: (t) => this.hud.help(t), big: (t, k) => this.hud.banner(t, k), click: () => this.audio.click(),
    });
    // vigilante missions: J in a police cruiser
    this.vigilante = new Vigilante({
      scene: this.gfx.scene, traffic: this.traffic, exists: (v) => this.vehicles.get(v.id) === v,
      cruiser: () => { const c = this.car; return c && c.T.id === 'police' && !c.dead ? c : null; },
      placeName: (x, z) => { const s = this.nearestStreet(x, z, 60); return (s && this.streetNames[s.s]) || this.locationName(new THREE.Vector3(x, 0, z)); },
      pay: (n) => this.earn('delivery', n), toast: (t, k) => this.hud.toast(t, k), big: (t, k) => this.hud.banner(t, k), help: (t) => this.hud.help(t), click: () => this.audio.click(),
    });
    // gang hangouts: clear a corner for the bounty
    this.gangs = new Gangs({
      roads: this.roads, peds: this.peds, home: START, groundY: (x, z) => this.groundY(x, z), insideBuilding: (x, z) => this.insideBuilding(x, z), onWalk: (x, z) => this.streamer.walkLift(x, z) > 0,
      player: () => ({ pos: this.player.pos, dead: this.player.dead }),
      placeName: (x, z) => { const s = this.nearestStreet(x, z, 60); return (s && this.streetNames[s.s]) || this.locationName(new THREE.Vector3(x, 0, z)); },
      pay: (n) => this.earn('delivery', n), toast: (t, k) => this.hud.toast(t, k), big: (t, k) => this.hud.banner(t, k),
    });
    // street races: stop a car on a pink start ring
    this.races = new Races({
      scene: this.gfx.scene, roads: this.roads, home: START, groundY: (x, z) => this.groundY(x, z),
      car: () => { const c = this.car; if (!c || c.plane || c.heli) return null; return { pos: c.pos(), speed: c.speed(), dead: !!c.dead, air: false }; },
      placeName: (x, z) => { const s = this.nearestStreet(x, z, 60); return (s && this.streetNames[s.s]) || this.locationName(new THREE.Vector3(x, 0, z)); },
      pay: (n) => this.earn('delivery', n), toast: (t, k) => this.hud.toast(t, k), help: (t) => this.hud.help(t), big: (t, k) => this.hud.banner(t, k),
      beep: (hi) => this.audio.beep(hi), cash: () => {},
    });
    // cash trucks doing their rounds: crack one open for the bags inside
    this.armored = new Armored({
      traffic: this.traffic, exists: (v) => this.vehicles.get(v.id) === v, wanted: () => this.police.level,
      player: () => ({ pos: this.player.pos, dead: this.player.dead, busy: this.robbery.inside || !!this.ride || this.races.active || this.vigilante.active }),
      drop: (x, y, z, amt) => this.makePickup(x, y + 0.45, z, amt), alarm: () => this.police.report('heist'),
      toast: (t, k) => this.hud.toast(t, k), groundY: (x, z) => this.groundY(x, z),
    });
    this.stunts = new Stunts({
      scene: this.gfx.scene, phys: this.phys, roads: this.roads, home: START, groundY: (x, z) => this.groundY(x, z),
      clearParking: (x, z, r) => { this.streamer.noParking.push({ x, z, r }); for (const c of this.streamer.parkedNear(x, z, r)) this.streamer.take(c); this.streamer.markDirty(); },
      car: () => {
        const c = this.car; if (!c || c.plane || c.heli || c.tank) return null; let air = true; for (let i = 0; i < 4; i++) if (c.ctrl.wheelIsInContact(i)) air = false;
        const up = new THREE.Vector3(0, 1, 0).applyQuaternion(c.group.quaternion);
        return { pos: c.pos(), fwd: new THREE.Vector3(1, 0, 0).applyQuaternion(c.group.quaternion), speed: c.speed(), air, upright: up.y > 0.55, dead: !!c.dead };
      },
      pay: (n) => this.earn('stunt', n), toast: (t, k) => this.hud.toast(t, k), big: (t, k) => this.hud.banner(t, k),
    });
    this.cred = new Cred(this.hud, (amt, n) => { this.earn('stunt', amt); this.hud.toast(`Combo x${n}: +$${amt}`, 'good'); });
    let lookKey = '';
    this.store.on((p) => {
      const look = lookFromEquip(p.equip); const lk = JSON.stringify(look);
      if (lookKey && lk !== lookKey) this.police?.dressed(); lookKey = lk;
      this.player.avatar.dress(look);
      if (!this.store.weapons().includes(this.weapon)) this.selectWeapon('fists');
    });
    this.selectWeapon(this.store.weapons().includes('pistol') ? 'pistol' : 'fists');

    this.shop = new Shop(this.store, {
      spawnVehicle: (m) => this.deliverCar(m), selectWeapon: (w) => this.selectWeapon(w), consume: (id) => this.consume(id), needs: (id) => this.needsHeal(id),
      click: () => this.audio.click(), cash: () => this.audio.cash(), denied: () => this.audio.click(),
    });
    this.setupHud();
    this.setupNet(name);

    addEventListener('resize', () => this.gfx.resize());
    const wake = () => this.audio.start();
    addEventListener('pointerdown', wake); addEventListener('keydown', wake);
    progress('Preparing the graphics', 0.97);
    await Promise.race([this.textures, new Promise((r) => setTimeout(r, 8000))]); await new Promise((r) => setTimeout(r, 30));
    this.gfx.update(0.001, this.home); this.gfx.warm([...carModels(), ...CAR_TYPES.map((t) => vehicleVisual(t.id))]);
    el('loading')?.classList.add('done');
    setTimeout(() => el('loading')?.remove(), 900);
    this.hud.help('Click to play · WASD move · F take a parked car · I shop · M map · Esc menu');
    this.hud.toast('You start on Beacon Street at Coolidge Corner, where Ivaan\'s version starts. The three detailed houses are in the Esc menu under Travel.');
    (window as any).gtb = this; // for testing from the console
    // ?capture: no animation loop; a test driver calls advance() to step the game and grab a frame
    if (new URLSearchParams(location.search).has('capture')) return;
    requestAnimationFrame((t) => this.frame(t));
  }

  /** Test hook (with ?capture): run n game ticks of dt seconds, render the last one, return it as a JPEG data URL. */
  noRender = false;
  demo!: Demolition; shakeT = 0;
  /** test captures: hold the camera at p looking at t */
  debugCam: { p: THREE.Vector3; t: THREE.Vector3 } | null = null;
  textures: Promise<Slot[]> = Promise.resolve([]);
  advance(n = 1, dt = 1 / 30, render = true) {
    for (let i = 0; i < n; i++) { this.noRender = !render || i < n - 1; this.time += dt; try { this.tick(dt); } catch (e) { console.error(e); } this.input.endFrame(); }
    this.noRender = false; if (!render) return '';
    return (this.gfx.renderer.domElement as HTMLCanvasElement).toDataURL('image/jpeg', 0.92);
  }

  // ------------------------------------------------------------------ setup helpers
  private setupHud() {
    const h = this.hud;
    h.onChat = (t) => { if (this.net.online) this.net.send({ t: 'chat', text: t }); else h.chat('You', t); };
    h.onSettings = (s) => {
      this.settings = s; this.gfx.applySettings(); this.streamer.radius = s.tileRadius; this.streamer.lod = { ...LOD[s.quality] }; this.streamer.markDirty(); this.peds?.setQuality(s.quality); this.traffic?.setQuality(s.quality);
      this.cam.baseFov = s.fov; this.audio.setVolume(s.volume); if (s.name) { this.net.name = s.name; this.store.profile.name = s.name; }
    };
    h.onFullscreen = () => this.toggleFullscreen();
    h.labels = this.streetLabels();
    h.onWaypoint = (x, z) => {
      const w = h.waypoint; if (w && Math.hypot(w.x - x, w.z - z) < Math.max(25, 14 / Math.max(0.05, (h as any).mv.s))) { h.waypoint = null; h.route = null; this.hud.toast('Waypoint cleared.'); return; }
      h.waypoint = { x, z }; h.route = null; this.gpsT = 0; const s = this.nearestStreet(x, z, 120); this.hud.toast(`Waypoint set${s && this.streetNames[s.s] ? ' on ' + this.streetNames[s.s] : ''}. Follow the purple line.`);
    };
    h.onTeleport = (x, z) => { const p = this.nearestStreet(x, z, 400) ?? { x, z, dir: 0, s: -1 }; this.teleport(p.x, p.z, Math.PI / 2 - p.dir); h.toggleBig(false); };
    h.onMenuAction = (a) => {
      if (a === 'resume') { this.menu(false); return; }
      if (a === 'fullscreen') { this.toggleFullscreen(); return; }
      if (a === 'public') { this.net.connect(); this.menu(false); return; }
      if (a.startsWith('tp:')) { this.travel(a.slice(3)); this.menu(false); }
      if (a.startsWith('tpp:')) { if (this.teleportToPlayer(a.slice(4))) this.menu(false); else this.menu(true); }
    };
  }

  private setupNet(name: string) {
    const n = (this.net = new Net(name));
    n.onStatus = (s) => this.hud.net(s);
    n.setProfile(this.store.profile);
    this.store.on((p) => n.setProfile(p));
    // Casual Cloud play keeps each player's purchases and progress on their own device.
    this.store.online = false; this.store.remoteBuy = null; this.store.remoteEquip = null;
    n.onMsg = (m) => this.onNet(m);
    const q = new URLSearchParams(location.search);
    // Everyone plays in the one shared public city; old ?room= links land there too.
    if (q.get('offline') === null) n.connect();
    else this.hud.net('Offline');
  }

  toggleFullscreen() {
    const d = document as any;
    if (d.fullscreenElement || d.webkitFullscreenElement) (d.exitFullscreen ?? d.webkitExitFullscreen)?.call(d);
    else { const el = document.documentElement as any; (el.requestFullscreen ?? el.webkitRequestFullscreen)?.call(el, { navigationUI: 'hide' })?.catch?.(() => {}); }
  }
  /** One label per stretch of named street, for the full map. */
  private streetLabels() {
    const S = this.streamer.streets; const out: { x: number; z: number; a: number; n: string; L: number }[] = []; if (!S) return out;
    for (const e of S.edges as number[][]) {
      const n = S.streets[e[2]]?.n; if (!n) continue;
      let L = 0; const seg: number[] = []; for (let i = 3; i + 3 < e.length; i += 2) { const l = Math.hypot(e[i + 2] - e[i], e[i + 3] - e[i + 1]); seg.push(l); L += l; }
      if (L < 60) continue;
      let u = L / 2, k = 0; while (k < seg.length - 1 && u > seg[k]) { u -= seg[k]; k++; }
      const i = 3 + k * 2, t = seg[k] ? u / seg[k] : 0;
      out.push({ x: e[i] + (e[i + 2] - e[i]) * t, z: e[i + 1] + (e[i + 3] - e[i + 1]) * t, a: Math.atan2(e[i + 3] - e[i + 1], e[i + 2] - e[i]), n, L });
    }
    return out.sort((a, b) => b.L - a.L);
  }
  private indexStreets() {
    const S = this.streamer.streets; if (!S) return;
    this.streetNames = S.streets.map((s: any) => s.n);
    for (const e of S.edges as number[][]) {
      const si = e[2];
      for (let i = 3; i + 3 < e.length; i += 2) {
        const x = e[i], z = e[i + 1], x2 = e[i + 2], z2 = e[i + 3]; const len = Math.hypot(x2 - x, z2 - z); const dir = Math.atan2(z2 - z, x2 - x);
        for (let d = 0; d < len; d += 12) { const px = x + Math.cos(dir) * d, pz = z + Math.sin(dir) * d; const k = Math.floor(px / 100) + ',' + Math.floor(pz / 100); let a = this.streetGrid.get(k); if (!a) this.streetGrid.set(k, (a = [])); a.push({ x: px, z: pz, s: si, dir }); }
      }
    }
  }
  nearestStreet(x: number, z: number, r = 60): StreetPt | null {
    let best: StreetPt | null = null, bd = r * r; const R = Math.ceil(r / 100);
    for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) for (const p of this.streetGrid.get(Math.floor(x / 100) + i + ',' + (Math.floor(z / 100) + j)) ?? []) { const d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < bd) { bd = d; best = p; } }
    return best;
  }
  /** falling from high up (out of a helicopter or plane, off a roof): Space opens the parachute */
  private parachute(P: Player) {
    if (P.dead || this.ride || P.grounded) { P.chuteReady = false; if (P.dead) P.chute = 0; }
    else { const f = P.feet(); P.chuteReady = P.airTime > 0.35 && P.vel.y < -3 && f.y - this.groundY(f.x, f.z) > 10; }
    const open = P.chute > 0;
    if (open !== this.chuteG.visible) { this.chuteG.visible = open; P.avatar.setWeapon(open ? null : weaponModel(this.weapon), open ? 'fists' : this.weapon); } // hands on the toggles
    if (open) { const e = 1 - (1 - Math.min(1, P.chute / 0.8)) ** 3; this.chuteG.scale.set(0.15 + 0.85 * e, 0.25 + 0.75 * e, 0.15 + 0.85 * e); }
    const t = open ? 'A D: steer the parachute · W: dive · S: flare to land softly' : P.chuteReady ? 'Space: open your parachute' : '';
    if (t !== this.chuteHelp) { this.hud.help(t); this.chuteHelp = t; }
  }
  /** where a person's feet are drawn: on top of the raised sidewalk paving where there is one */
  standY(x: number, z: number) { const y = this.groundY(x, z); return y + (Math.abs(y - this.streamer.surface(x, z)) < 0.12 ? this.streamer.walkLift(x, z) : 0); }
  /** cars and bikes that drive into deep water wallow to a crawl (aircraft and bridges are left alone) */
  private waterDrag(v: Vehicle) {
    if (v.plane || v.heli) return;
    const p = v.body.translation(); const d = this.streamer.shoreDist(p.x, p.z);
    const deep = d < 0 || p.y - this.streamer.terrain.height(p.x, p.z) > 1.5 ? 0 : Math.min(1, Math.max(0, (d - 1.5) / 3));
    const damp = 0.05 + deep * 2.5; if (Math.abs(v.body.linearDamping() - damp) > 0.01) v.body.setLinearDamping(damp);
  }
  /** splashes and ripples around the player in the water */
  private swimFx = { ph: 0, kick: 0, ring: 0, lastWater: 0, vy: 0 };
  private waterFx(dt: number, P: Player) {
    const F = this.swimFx, f = P.feet(); const surf = this.streamer.terrain.height(f.x, f.z) + 0.03;
    const sp = Math.hypot(P.vel.x, P.vel.z); const fx = Math.sin(P.yaw), fz = Math.cos(P.yaw), sx = fz, sz = -fx;
    const at = (fw: number, side: number) => new THREE.Vector3(f.x + fx * fw + sx * side, surf, f.z + fz * fw + sz * side);
    // jumping or falling in
    if (P.water > 0.45 && F.lastWater < 0.2 && F.vy < -3) { const p = at(0, 0); this.weapons.splash(p, 18, Math.min(2.2, -F.vy / 5)); this.weapons.ripple(p, 3.5, 1.8); }
    F.lastWater = P.water; F.vy = P.vel.y;
    if (P.water <= 0.25) return;
    if (P.swimming) {
      const ph = P.avatar.strokePhase, c = P.avatar.swimAmount;
      if (c > 0.5 && sp > 0.4) {
        // each hand goes in in front, on its own side; the kick churns behind
        const k = Math.floor(ph / Math.PI); if (k !== F.ph) { F.ph = k; const side = k % 2 ? -0.3 : 0.3; this.weapons.splash(at(0.95, side), 5, 0.55 + sp * 0.12); }
        F.kick -= dt; if (F.kick <= 0) { F.kick = 0.11; this.weapons.splash(at(-1.15 + Math.random() * 0.2, (Math.random() - 0.5) * 0.4), 2, 0.35 + sp * 0.06); }
        F.ring -= dt; if (F.ring <= 0) { F.ring = 0.6; this.weapons.ripple(at(-0.6, 0), 1.0 + sp * 0.25, 1.3); }
      } else { F.ring -= dt; if (F.ring <= 0) { F.ring = 1.1; this.weapons.ripple(at(0, 0), 0.9, 1.5); } } // treading water
    } else if (sp > 1) { F.kick -= dt; if (F.kick <= 0) { F.kick = 0.28; this.weapons.splash(at(0.2, (Math.random() - 0.5) * 0.4), 3, 0.35 + sp * 0.08); } } // wading
  }
  /** how deep the player stands in water (0 on land and on bridges): the bed shelves down from the shore */
  waterDepth(P: Player) { const f = P.feet(); return this.waterDepthAt(f.x, f.y, f.z); }
  waterDepthAt(x: number, y: number, z: number) {
    const d = this.streamer.shoreDist(x, z); if (d < 0) return 0;
    if (y - this.streamer.terrain.height(x, z) > 0.35) return 0; // on a bridge or a boat, not in the water
    return Math.min(1.3, 0.12 + d * 0.38);
  }
  groundY(x: number, z: number) {
    const h = this.streamer.surface(x, z); // street level, on bridges the deck
    const r = this.phys.ray({ x, y: h + 2.5, z }, { x: 0, y: -1, z: 0 }, 6, groups(G.WORLD, G.WORLD | G.PROP));
    return r ? r.p.y : h;
  }
  private fpCache = new WeakMap<object, { b: number[]; p: number[][]; y0: number; y1: number }[]>();
  /** True when (x, z) at ground level lies inside a standing building's footprint. Buildings are walled
   *  by thin colliders, so a spot inside one can look open to the physics check. */
  insideBuilding(x: number, z: number) {
    const tx = Math.floor(x / 500), tz = Math.floor(z / 500);
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const t = this.streamer.tiles.get(tx + i + ',' + (tz + j)); const C = t?.data?.col as Float32Array | undefined; if (!C) continue;
      let F = this.fpCache.get(t!.data);
      if (!F) {
        F = []; let q = 0;
        while (q < C.length) {
          const n = C[q + 3], k = C[q + 4], pts: number[][] = []; let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
          for (let m = 0; m < n; m++) { const px = C[q + 5 + m * 2], pz = C[q + 6 + m * 2]; pts.push([px, pz]); x0 = Math.min(x0, px); x1 = Math.max(x1, px); z0 = Math.min(z0, pz); z1 = Math.max(z1, pz); }
          F.push({ b: [x0, x1, z0, z1, tx + i, tz + j, k], p: pts, y0: C[q + 1], y1: C[q + 2] });
          q += 5 + n * 2;
        }
        this.fpCache.set(t!.data, F);
      }
      for (const f of F) {
        if (x < f.b[0] || x > f.b[1] || z < f.b[2] || z > f.b[3]) continue;
        if (this.demo.down.has(`${f.b[4]}_${f.b[5]}:${f.b[6]}`)) continue;
        if (inPoly(x, z, f.p)) return true;
      }
    }
    return false;
  }
  /** True when a standing player at (x, z) would not overlap a building, wall or prop. */
  openAt(x: number, z: number) {
    if (this.insideBuilding(x, z)) return false;
    const y = this.groundY(x, z) + 0.95; let hit = false;
    const shape = new RAPIER.Capsule(0.55, 0.36);
    this.phys.world.intersectionsWithShape({ x, y, z }, { x: 0, y: 0, z: 0, w: 1 }, shape, () => { hit = true; return false; }, undefined, groups(G.PLAYER, G.WORLD | G.PROP | G.VEH), undefined, this.player?.body);
    return !hit;
  }
  /** The nearest spot to (x, z) where the player can stand: the point itself, else a nearby street. */
  openSpot(x: number, z: number): { x: number; z: number } {
    if (this.openAt(x, z)) return { x, z };
    // Prefer the street: walk from the nearest street toward the spot and stop at the last open ground,
    // which puts the player on the pavement in front of the building rather than in a back corner.
    const st = this.nearestStreet(x, z, 60);
    if (st && this.openAt(st.x, st.z)) {
      const L = Math.hypot(x - st.x, z - st.z); let best = { x: st.x, z: st.z };
      for (let d = 1; d < L; d += 1) { const px = st.x + (x - st.x) * d / L, pz = st.z + (z - st.z) * d / L; if (!this.openAt(px, pz)) break; best = { x: px, z: pz }; }
      return best;
    }
    for (let r = 2; r <= 30; r += 2) for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
      if (this.openAt(px, pz)) return { x: px, z: pz };
    }
    const s = this.nearestStreet(x, z, 400); return s ? { x: s.x, z: s.z } : { x, z };
  }
  private prevCarVel = new THREE.Vector3();
  private tricks = new BikeTricks(); private trickBanner = false;
  peds!: Peds; roads!: Roads; traffic!: Traffic; police!: Police; robbery!: Robbery; private robHelp = ''; private reps = 0; private trainPay = 0; private fill = new THREE.PointLight(0xffd6a8, 0, 4.5, 2); trolleys: Trolleys | null = null; respray: Respray | null = null; garage!: Garage; jobs!: Jobs; vigilante!: Vigilante; medic!: Paramedic; events!: StreetEvents; fire!: Firefighter; delivery!: Delivery; private sprayDir = new THREE.Vector3(); private sprayAt = new THREE.Vector3(); gangs!: Gangs; gps!: Gps; private gpsT = 0; private gpsAuto: { x: number; z: number } | null = null; races!: Races; stunts!: Stunts; armored!: Armored; private chuteG!: THREE.Group; private chuteHelp = ''; radio!: Radio; exports!: Exports; ride: { T: Train; sec: number } | null = null; private rideInside = true; private rideYaw = 0; private trainF = false; private rideHelp = ''; private rideNext = ''; private bustedT = 0; cred!: Cred; private driftT = 0; private parkedTmp: ParkedCar[] = [];
  private stuckT = 0; private stuckCheck = 0; private lastPos = new THREE.Vector3();
  /** If the player is caught inside geometry, or pressing to move but not moving, put them on open ground. */
  private unstick(dt: number, wantMove: boolean) {
    const P = this.player; if (!P || this.car || this.ride || P.dead || this.waitGround || this.robbery?.inside) { this.stuckT = 0; return; }
    this.stuckCheck -= dt; if (this.stuckCheck > 0) return; this.stuckCheck = 0.5;
    const inside = !this.openAt(P.pos.x, P.pos.z) && P.pos.y < this.groundY(P.pos.x, P.pos.z) + 2.5;
    const moved = Math.hypot(P.pos.x - this.lastPos.x, P.pos.z - this.lastPos.z); this.lastPos.copy(P.pos);
    if (inside || (wantMove && moved < 0.05)) this.stuckT += 0.5; else this.stuckT = 0;
    if (this.stuckT >= (inside ? 1 : 3)) { this.stuckT = 0; const o = this.openSpot(P.pos.x, P.pos.z); P.teleport(o.x, this.groundY(o.x, o.z), o.z); }
  }

  // ------------------------------------------------------------------ frame
  private frame(now: number) {
    requestAnimationFrame((t) => this.frame(t));
    const raw = (now - this.prevT) / 1000, dt = Math.min(0.1, raw); this.prevT = now; this.time += dt;
    try { this.tick(dt); this.gfx.adapt(raw); } catch (e) { console.error(e); }
    this.input.endFrame();
  }

  private uiOpen() { return this.hud.picking || this.shop.open || this.hud.menuOpen || this.hud.chatting || this.hud.bigMap; }

  private tick(dt: number) {
    const I = this.input; const P = this.player;
    I.enabled = !this.uiOpen();

    // ---- one-shot keys
    if (I.hit('Escape') && !this.hud.picking) { if (this.hud.bigMap) this.hud.toggleBig(false); else if (!this.shopWasOpen && !this.shop.open && !this.hud.chatting) this.menu(!this.hud.menuOpen); }
    this.shopWasOpen = this.shop.open;
    if (!this.hud.menuOpen && !this.hud.chatting) {
      if (I.hit('KeyI')) { this.shop.toggle(); this.audio.click(); }
      if (I.hit('KeyM') && !this.shop.open) this.hud.toggleBig();
      if (I.hit('KeyT')) { if (this.hud.swallowT) this.hud.swallowT = false; else if (!this.shop.open && !this.hud.bigMap) this.hud.toggleBig(true); }
      if (I.hit('KeyO')) this.toggleFullscreen();
    }
    if (I.enabled) {
      if (I.hit('Enter', 'KeyY')) this.hud.openChat();
      if (I.hit('KeyF')) { if (this.ride) this.leaveTrain(true); else this.car ? this.exitCar() : this.tryEnter(); }
      if (I.hit('KeyV')) this.callCar();
      if (I.hit('KeyJ') && this.car && this.car.T.id === 'taxi') this.jobs.toggle();
      if (I.hit('KeyJ') && this.car && this.car.T.id === 'bike') this.delivery.toggle();
      if (I.hit('KeyJ') && this.car && this.car.T.id === 'police') this.vigilante.toggle();
      if (I.hit('KeyJ') && this.car && this.car.T.id === 'ambulance') this.medic.toggle();
      if (I.hit('KeyJ') && this.car && this.car.T.id === 'firetruck') this.fire.toggle();
      if (I.hit('KeyQ') && this.car) this.hud.toast('Radio: ' + this.radio.next(), 'radio');
      if (I.hit('KeyH') && this.car) { if (this.car.T.id === 'police' || this.car.T.id === 'ambulance' || this.car.T.id === 'firetruck') this.car.siren = !this.car.siren; else this.car.lightsOn = !this.car.lightsOn; }
      if (I.hit('Tab') && this.car) this.cam.cycleCar();
      else if (I.hit('Tab') && this.ride) { this.rideInside = !this.rideInside; if (!this.rideInside) { this.cam.yaw = this.ride.T.yaw; this.cam.pitch = 0.2; } else { this.rideYaw = trainLook(this.ride.T.yaw); this.cam.yaw = this.rideYaw; this.cam.pitch = 0.05; } }
      if (I.hit('KeyR') && !this.car) this.reload();
      if (I.hit('KeyK')) this.quickHeal();
      const owned = this.ownedWeapons();
      for (let d = 1; d <= 7; d++) if (I.hit('Digit' + d)) { const inSlot = owned.filter((w) => WEAPONS[w].slot === d - 1); if (inSlot.length) this.selectWeapon(inSlot[(inSlot.indexOf(this.weapon) + 1) % inSlot.length]); }
      if (I.mouse.wheel && !this.car && !this.scoped) { const i = owned.indexOf(this.weapon); this.selectWeapon(owned[(i + I.mouse.wheel + owned.length) % owned.length]); }
    }
    if (I.locked && I.enabled) this.cam.mouse(I.mouse.dx, I.mouse.dy, this.settings.mouseSens, this.settings.invertY);

    // ---- waiting for the ground under us to stream in
    const fp = this.car ? (({ x, z }) => ({ x, z }))(this.car.body.translation()) : P.pos;
    const ready = this.streamer.groundReady(fp.x, fp.z) || this.inRegion(fp);
    if (!ready && !this.waitGround) { this.waitGround = true; this.hud.help('Loading this part of Brookline…'); }
    if (ready && this.waitGround) { this.waitGround = false; if (!this.car && !this.ride && !this.robbery.inside) { const o = this.openSpot(P.pos.x, P.pos.z); const y = this.groundY(o.x, o.z); if (o.x !== P.pos.x || o.z !== P.pos.z || P.pos.y < y + 0.5 || P.pos.y > y + 40) P.teleport(o.x, y, o.z); } this.hud.help(''); }

    // ---- input to the player or the car
    const wantAim = I.enabled && (I.mouse.right || I.down('ShiftLeft', 'ShiftRight')) && !this.car && !this.ride && !P.dead && !P.swimming;
    const def = WEAPONS[this.weapon]; this.aiming = wantAim && def.slot > 0; this.scoped = this.aiming && !!def.scope;
    this.unstick(dt, I.enabled && (I.down('KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight')));
    const move = { fwd: I.axis(['KeyS', 'ArrowDown'], ['KeyW', 'ArrowUp']), right: I.axis(['KeyA', 'ArrowLeft'], ['KeyD', 'ArrowRight']), sprint: I.sprinting() && !this.aiming, jump: I.hit('Space'), crouch: I.down('KeyC', 'ControlLeft'), camYaw: this.cam.footYaw(), aiming: this.aiming };
    const drive: DriveInput = { throttle: I.down('KeyW', 'ArrowUp') ? 1 : 0, brake: I.down('KeyS', 'ArrowDown') ? 1 : 0, steer: I.axis(['KeyD', 'ArrowRight'], ['KeyA', 'ArrowLeft']), handbrake: I.down('Space'), nitro: I.down('ShiftLeft', 'ShiftRight') };
    let jumped = move.jump;
    const locals = [...this.vehicles.values()].filter((v) => !v.remote);

    // ---- physics
    if (!this.waitGround) {
      this.phys.advance(dt, (h) => {
        for (const v of locals) { this.waterDrag(v); v.snap(); v.pilot = v === this.car && !P.dead; v.drive(h, v === this.car && !P.dead ? drive : v.auto ?? IDLE); }
        if (!this.car && !this.ride) { P.water = this.waterDepth(P); P.step(h, { ...move, jump: jumped }); jumped = false; }
      });
    } else if (this.car) { const p = this.car.body.translation(); this.car.body.setTranslation({ x: p.x, y: Math.max(p.y, this.streamer.surface(p.x, p.z) + 0.6), z: p.z }, true); this.car.body.setLinvel({ x: 0, y: 0, z: 0 }, true); }
    const alpha = this.phys.alpha;
    // aiming a gun at someone on the street holds them up
    if (this.aiming && !this.car && !this.ride && !P.dead && !this.robbery.inside) this.peds.threaten(this.gfx.camera.position, this.cam.aimDir(_mugDir), dt);

    // ---- car state, crashes, stunts
    if (this.car) {
      let throwOff = 0;
      const lv = this.car.body.linvel(); const v = new THREE.Vector3(lv.x, lv.y, lv.z);
      const dv = v.distanceTo(this.lastVel); this.prevCarVel.copy(this.lastVel); this.lastVel.copy(v);
      if (dv > 7 && !this.waitGround) { { const cp = this.car.body.translation(); const pv = this.prevCarVel; const sp = pv.length(); if (sp > 1) { const dir = pv.clone().divideScalar(sp); const hit = this.phys.ray({ x: cp.x, y: cp.y + 0.6, z: cp.z }, dir, 5, groups(G.WORLD, G.WORLD), this.car.body); if (hit) this.demo.ram(hit.collider, new THREE.Vector3(hit.p.x, hit.p.y, hit.p.z), dv, this.car.body.mass()); } } this.car.damage((dv - 7) * 3.2); this.crumple(this.car, dv); this.audio.crash(dv); this.cred.lose(); if (dv > 22) this.hurtMe((dv - 22) * 4); this.carCheck(this.car);
        if (this.car?.bike && dv > 11) throwOff = dv; }
      let air = true; for (let i = 0; i < 4; i++) if (this.car.ctrl.wheelIsInContact(i)) air = false;
      if (this.car.bike && !this.car.dead) throwOff = Math.max(throwOff, this.bikeTricks(dt, air)); else this.tricks.reset();
      if (air && !this.car.plane && !this.car.heli && !this.car.bike && !this.stunts.armed) this.airT += dt; else { if (this.airT > 1.1) { const amt = Math.round(this.airT * 60); this.earn('stunt', amt); this.hud.toast(`Stunt jump: ${this.airT.toFixed(1)} s in the air, +$${amt}`, 'good'); } this.airT = 0; }
      if (!this.waitGround) this.streetCred(dt, air);
      this.audio.engine(true, this.car.rpm, drive.throttle);
      if (throwOff) this.overTheBars(throwOff);
    } else this.audio.engine(false);

    // ---- render positions
    for (const v of this.vehicles.values()) v.render(alpha, this.gfx.nightness, dt, this.time);
    if (this.ride) this.rideTick(dt);
    else if (!this.car) {
      this.parachute(P);
      if (!P.dead) this.waterFx(dt, P);
      const f = P.feet(); const g = this.streamer.surface(f.x, f.z); const want = P.water > 0 ? -P.water : P.grounded && Math.abs(f.y - g) < 0.12 ? this.streamer.walkLift(f.x, f.z) : 0; // in water the figure sinks in
      if (P.dead) {
        // wasted: the body goes limp and falls the way it was moving
        if (!this.prag) { const v = this.deadT === 0 ? P.vel : this.deathVel; this.prag = new Ragdoll(P.avatar, P.avatar.root, this._rs.set(v.x, Math.max(0.5, v.y * 0.3 + 0.8), v.z), 0.8, 1.5 + Math.random()); }
        this.prag.step(Math.min(dt, 1 / 30), this.pragHost); this.prag.apply(P.avatar, P.avatar.root);
      } else { P.lift += (want - P.lift) * Math.min(1, dt * 14); P.render(alpha, dt, this.aiming, -this.cam.pitch); }
    }
    else P.avatar.animate(dt, 0, { grounded: true, aiming: false, pitch: 0, seated: true, bike: !!this.car.bike });
    this.syncRemotes(dt);

    // ---- camera
    if (this.ride) { /* placed after the trains move this frame (rideCamera), so the view never lags the car */ }
    else if (this.car) this.cam.inCar(dt, this.car.group.position, this.car.group.quaternion, this.car.yaw(), this.car.speed(), this.car.M.seat, this.car.heli ? 16 : this.car.bike ? -6 : this.car.T.L, this.car.body);
    else this.cam.onFoot(dt, P.eye(), this.aiming, this.scoped, P.body);
    if (this.debugCam) { this.gfx.camera.position.copy(this.debugCam.p); this.gfx.camera.lookAt(this.debugCam.t); }
    if (this.shakeT > 0) { this.shakeT = Math.max(0, this.shakeT - dt * 0.3); const s = this.shakeT * 0.3, c = this.gfx.camera.position; c.x += (Math.random() - 0.5) * s; c.y += (Math.random() - 0.5) * s; c.z += (Math.random() - 0.5) * s; }
    P.avatar.root.visible = !this.ride && !(this.scoped && !this.car) && !(this.car && this.cam.carView === 'interior');

    // ---- weapons
    this.fireT -= dt;
    if (this.reloadT > 0) { this.reloadT -= dt; if (this.reloadT <= 0) this.finishReload(); }
    if (!this.car && !this.ride && !P.dead && !P.chute && !P.swimming && I.enabled && I.locked && !this.waitGround) {
      const want = def.auto ? I.mouse.left : I.mouse.leftPressed;
      if (want && this.fireT <= 0 && this.reloadT <= 0) this.shoot(def);
    }
    if (this.car?.tank && !this.car.dead) this.tankGun(dt, I.enabled && I.locked && I.mouse.leftPressed);
    if (this.car?.T.id === 'firetruck' && !this.car.dead && I.enabled && I.locked && I.mouse.left) { // deck gun: water where the camera looks, lofted a little
      const v = this.car; v.group.updateMatrixWorld(); this.sprayAt.set(-v.T.L / 2 + 1.95, 3.6, 0).applyMatrix4(v.group.matrixWorld);
      this.gfx.camera.getWorldDirection(this.sprayDir); this.sprayDir.y = Math.max(this.sprayDir.y + 0.16, -0.3); this.sprayDir.normalize();
      this.fire.spray(this.sprayAt, this.sprayDir, dt);
    }
    P.avatar.spin(this.weapon === 'minigun' && I.enabled && I.mouse.left && !this.car, dt);
    this.weapons.update(dt, this.car ? this.car.body : P.body);
    this.demo.update(dt); this.shopTick(dt, U.time.value);
    this.respray?.update(dt); if (!this.ride) this.garage.update(); this.jobs.update(dt); this.vigilante.update(dt); this.medic.update(dt); this.fire.update(dt); this.delivery.update(dt); this.events.update(dt); this.gangs.update(dt); this.races.update(dt); this.stunts.update(dt); this.armored.update(dt); this.exports.update(dt); this.radio.update(!!this.car && !P.dead);
    this.trolleys?.update(dt, this.car ? this.car.pos() : P.pos, this.gfx.camera.position, this.ride?.T ?? null);
    if (this.ride) this.rideCamera(dt);
    if (!this.ride && !this.car && !P.dead && this.trolleys && !this.robbery.inside) this.trainStop(I.enabled && (I.hit('KeyE') || this.trainF));
    this.trainF = false;

    // ---- world
    const focus = this.car ? this.car.pos() : P.pos;
    this.streamer.update(focus, dt, this.gfx.nightness, U.time.value);
    this.gfx.update(dt, focus); this.fill.intensity = 3.2 * this.gfx.nightness; lightPool?.update(dt, this.gfx.camera.position, glow.lamps, this.gfx.nightness); glow.update(dt, this.gfx.camera.position, this.gfx.nightness); this.headBeams();
    for (const h of this.homes) h.update(this.gfx.nightness);
    this.showcase?.update(focus.x, focus.z, this.gfx.nightness, this.time * 1000);
    this.updateWrecks(dt);
    if (!this.waitGround) { this.peds.update(dt, focus); this.traffic.update(dt, focus, this.car); this.police.update(dt); this.updateBusted(dt); this.robbery.update(dt, performance.now() / 1000); this.audio.siren(this.sirenLevel(focus)); }
    this.cred.update(dt);
    this.updatePickups(dt, focus);
    this.updateEconomy(dt);
    this.updateWeather(dt);

    // ---- death
    if (P.dead) {
      if (this.deadT === 0) { this.hud.dead(true); if (this.car) { const lv = this.car.body.linvel(); this.deathVel.set(lv.x, lv.y + 2, lv.z); this.exitCar(true); } if (this.ride) this.leaveTrain(false, true); }
      this.deadT += dt; if (this.deadT > 4.5) this.respawn();
    }

    // ---- network
    this.netTick(dt);

    // ---- HUD
    this.frames++; this.fpsT += dt; if (this.fpsT >= 1) { this.fps = this.frames; this.frames = 0; this.fpsT = 0; }
    if (this.hud.menuOpen && this.net.online) { this.lobbyT -= dt; if (this.lobbyT <= 0) { this.lobbyT = 1; this.hud.menuPlayers(this.otherPlayers()); } }
    this.hudT -= dt; this.helpT -= dt; if (this.helpT < 0 && this.helpT > -1 && !this.waitGround) { this.hud.help(''); this.helpT = -2; }
    if (this.hudT <= 0) { this.hudT = 0.1; this.drawHud(focus); }

    if (!this.noRender) this.draw(focus);
  }

  private draw(focus: THREE.Vector3) { this.streamer.cull(this.gfx.camera, focus, this.settings.shadows ? this.gfx.shadowRadius : 0); this.gfx.render(); }

  private menu(v: boolean) { this.hud.menu(v, this.settings, { room: this.net.room, players: this.remotes.size + 1, online: this.net.online, others: this.otherPlayers() }); }
  /** everyone else in the room, nearest first, for the menu's player list */
  private otherPlayers() {
    const me = this.player.pos;
    return [...this.remotes.values()].map((r) => {
      const p = r.avatar.root.position; const st = this.nearestStreet(p.x, p.z, 80);
      return { id: r.id, name: r.name, where: (st && this.streetNames[st.s]) || this.locationName(p) || 'Brookline', dist: Math.hypot(p.x - me.x, p.z - me.z) };
    }).sort((a, b) => a.dist - b.dist);
  }
  /** land on the pavement right beside another player */
  teleportToPlayer(id: string) {
    const r = this.remotes.get(id); if (!r) { this.hud.toast('That player has left'); return false; }
    if (this.robbery.inside) this.robbery.exit();
    const p = r.avatar.root.position; const yaw = r.avatar.root.rotation.y;
    const o = this.openSpot(p.x - Math.sin(yaw) * 2.5, p.z - Math.cos(yaw) * 2.5);
    this.teleport(o.x, o.z, yaw); this.hud.toast(`Teleported to ${r.name}`, 'good');
    return true;
  }
  private inRegion(p: { x: number; z: number }) { for (const r of this.regions.values()) if (Math.hypot(p.x - r.center.x, p.z - r.center.z) < 1600) return true; return false; }

  // ------------------------------------------------------------------ HUD
  private drawHud(focus: THREE.Vector3) {
    const P = this.player; const p = this.store.profile; const def = WEAPONS[this.weapon];
    const reserve = def.ammo ? this.store.count(def.ammo) : 0;
    { const clock = (n: number) => { const s = Math.ceil(n); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
      this.hud.mission(this.medic.status() ?? this.fire.status() ?? this.delivery.status() ?? this.events.status()
        ?? (this.jobs.stage === 'ride' ? { title: 'TAXI FARE', time: clock(this.jobs.left), sub: 'Get them there before the meter runs out', warn: this.jobs.left < 15 } : null)
        ?? (this.vigilante.suspect ? { title: `VIGILANTE LV ${this.vigilante.level + 1}`, time: clock(this.vigilante.left), sub: 'Stop the suspect', warn: this.vigilante.left < 15 } : null)); }
    const ammo = def.ammo ? (this.reloadT > 0 ? 'reloading…' : `${this.mag[this.weapon] ?? 0} / ${reserve}`) : '';
    this.hud.set({ money: p.money, level: this.store.level, hp: P.health, ar: P.armor, weapon: this.car ? carLabel(this.car.T.id) : def.name, ammo: this.car ? (this.car.plane || this.car.heli ? `altitude ${Math.max(0, Math.round(this.car.pos().y - this.streamer.terrain.height(this.car.pos().x, this.car.pos().z)))} m` : this.car.tank ? (this.car.gunCool > 0 ? 'main gun loading' : 'main gun ready (click)') : this.car.health < 100 ? `car ${Math.round(this.car.health)}%` : '') : ammo,
      loc: this.locationName(focus), clock: this.gfx.clock(), speed: this.car ? this.car.speed() : null, nitro: this.car && this.car.mods.nitro ? this.car.nitroFuel : null, aiming: this.aiming, scoped: this.scoped, fps: this.settings.showFps ? this.fps : undefined });
    const blips: Blip[] = [];
    if (this.shopAt) blips.push({ x: this.shopAt.x, z: this.shopAt.z, color: '#3fe07a', label: 'Shop', size: 6 });
    for (const pk of this.pickups) blips.push({ x: pk.x, z: pk.z, color: '#3fcf6a', size: 4 });
    for (const v of this.vehicles.values()) if (!v.remote && v !== this.car && !v.auto) blips.push({ x: v.pos().x, z: v.pos().z, color: '#4aa3ff', size: 4 });
    // police: flashing red and blue while the chase is on
    blips.push({ x: this.garage.at.x, z: this.garage.at.z, color: '#f2f0e6', label: 'Your garage', size: 6 });
    if (this.respray) blips.push({ x: this.respray.at.x, z: this.respray.at.z, color: '#4fb4ff', label: "Sudsy's respray", size: 6 });
    blips.push({ x: this.exports.at.x, z: this.exports.at.z, color: '#46d0ff', label: 'Export yard', size: 6 });
    { const a = this.armored.blip(); if (a) blips.push({ x: a.x, z: a.z, color: '#e8b53a', label: 'Cash truck', size: 7 }); }
    for (const r of this.stunts.blips()) blips.push({ x: r.x, z: r.z, color: r.done ? '#9a6a3a' : '#ff9a2e', label: 'Stunt jump', size: 4 });
    for (const r of this.races.blips()) blips.push({ x: r.x, z: r.z, color: r.next ? '#ffffff' : '#ff4fd8', label: r.label || undefined, size: r.next ? 7 : 5 });
    for (const g of this.gangs.blips()) blips.push({ x: g.x, z: g.z, color: '#a855f7', label: g.fight ? 'Gang fight' : 'Gang hangout', size: 6 });
    { const v = this.vigilante.blip(); if (v) blips.push({ x: v.x, z: v.z, color: '#ff3b30', label: `Suspect (${Math.ceil(this.vigilante.left)} s)`, size: 7 }); }
    { const d = this.delivery.blip(); if (d) blips.push({ x: d.x, z: d.z, color: '#ff7a2a', label: this.delivery.stage === 'drop' ? `Customer (${Math.ceil(this.delivery.left)} s)` : 'Pick up food', size: 7 }); }
    for (const f of this.fire.blips()) blips.push({ x: f.x, z: f.z, color: '#ff7a1a', label: `Fire (${Math.ceil(this.fire.left)} s)`, size: 7 });
    for (const e of this.events.blips()) blips.push({ ...e, size: 7 });
    for (const m of this.medic.blips()) blips.push({ x: m.x, z: m.z, color: '#ff3b30', label: `Patient (${Math.ceil(this.medic.left)} s)`, size: 7 });
    blips.push({ x: this.medic.er.x, z: this.medic.er.z, color: '#ff8a80', label: this.medic.stage === 'deliver' ? `Longwood Emergency (${Math.ceil(this.medic.left)} s)` : 'Longwood Emergency', size: this.medic.stage === 'deliver' ? 7 : 5 });
    { const j = this.jobs.blip(); if (j) blips.push({ x: j.x, z: j.z, color: '#ffc83a', label: this.jobs.stage === 'ride' ? `Drop-off (${Math.ceil(this.jobs.left)} s)` : 'Fare', size: 7 }); }
    if (this.trolleys) for (const t of this.trolleys.blips()) blips.push({ x: t.x, z: t.z, color: '#00a651', size: 5 });
    for (const a of this.robbery.blips().atms) blips.push({ x: a.x, z: a.z, color: '#3fe07a', size: 3 });
    { const z = this.police.search(); if (z) blips.unshift({ x: z.x, z: z.z, color: '#4f8dff', ring: z.r }); }
    if (this.police.level > 0) { const c = Math.floor(this.time * 4) % 2 ? '#ff3b3b' : '#3b7bff'; for (const d of this.traffic.cops()) blips.push({ x: d.v.pos().x, z: d.v.pos().z, color: c, size: 5 }); for (const o of this.peds.cops()) blips.push({ x: o.pos.x, z: o.pos.z, color: c, size: 3 }); }
    for (const r of this.remotes.values()) blips.push({ x: r.avatar.root.position.x, z: r.avatar.root.position.z, color: '#ff5a5a', label: r.name, size: 5 });
    for (const id of p.owned) { const sh = ITEM[id]?.data?.safehouse as string | undefined; if (sh && SAFEHOUSES[sh]) blips.push({ x: SAFEHOUSES[sh].x, z: SAFEHOUSES[sh].z, color: '#c58cff', label: SAFEHOUSES[sh].label, size: 6 }); }
    // heading: map rotates so the way we face points up. Forward on foot is (sin yaw, cos yaw); north is -z.
    const yaw = this.car ? this.car.yaw() + Math.PI / 2 : this.cam.footYaw();
    this.gpsTick(0.1, focus);
    this.hud.drawMap(focus.x, focus.z, Math.PI - yaw, blips);
    this.hud.keys(this.ride
      ? [['E', 'get off at a stop'], ['Tab', this.rideInside ? 'view from outside' : 'view from inside'], ['J', this.ride.T.driver ? 'hand back' : 'drive'], ...(this.ride.T.driver ? [['W', 'power'], ['S', 'brake']] as [string, string][] : []), ['F', 'jump off'], ['Mouse', 'look around'], ['M', 'map'], ['I', 'shop'], ['O', 'full screen'], ['Esc', 'menu']]
      : this.car?.heli
      ? [['Space', 'climb'], ['Shift', 'descend'], ['W S', 'forward / back'], ['A D', 'turn'], ['F', 'get out'], ['Tab', 'camera'], ['M', 'map'], ['T', 'teleport'], ['I', 'shop'], ['O', 'full screen'], ['Esc', 'menu']]
      : this.car?.plane
      ? [['W', 'full power'], ['S', 'idle / brake'], ['A D', 'bank'], ['Space', 'pull up'], ['Shift', 'nose down'], ['F', 'get out'], ['Tab', 'camera'], ['M', 'map'], ['T', 'teleport'], ['I', 'shop'], ['O', 'full screen'], ['Esc', 'menu']]
      : this.car
      ? [['W', 'gas'], ['S', 'brake'], ['A D', 'steer'], ...(this.car.bike ? [['Space', 'hop'], ['S in air', 'backflip'], ['W in air', 'frontflip'], ['A D in air', 'spin']] as [string, string][] : [['Space', 'handbrake'] as [string, string]]), ['Shift', 'nitro'], ['F', 'get out'], ['H', 'lights'], ['Q', 'radio'], ...(this.car.T.id === 'taxi' ? [['J', this.jobs.active ? 'off duty' : 'taxi fares'] as [string, string]] : []), ...(this.car.T.id === 'police' ? [['J', this.vigilante.active ? 'off duty' : 'vigilante calls'] as [string, string]] : []), ...(this.car.T.id === 'ambulance' ? [['J', this.medic.active ? 'off duty' : 'paramedic calls'] as [string, string]] : []), ...(this.car.T.id === 'bike' ? [['J', this.delivery.active ? 'end shift' : 'food delivery'] as [string, string]] : []), ...(this.car.T.id === 'firetruck' ? [['Click', 'water cannon'] as [string, string], ['J', this.fire.active ? 'off duty' : 'firefighter calls'] as [string, string]] : []), ['Tab', 'camera'], ['M', 'map'], ['T', 'teleport'], ['I', 'shop'], ['O', 'full screen'], ['Esc', 'menu']]
      : this.player.swimming
      ? [['WASD', 'swim'], ['W W', 'swim faster'], ['M', 'map'], ['T', 'teleport'], ['Esc', 'menu']]
      : [['WASD', 'move'], ['W W', 'sprint'], ['Space', 'jump'], ['Click', 'shoot'], ['Shift', 'aim / scope'], ['R', 'reload'], ['K', 'heal'], ['1-7', 'weapons'], ['F', 'take a car'], ['E', 'go into a shop'], ['V', 'bring your car'], ['M', 'map'], ['T', 'teleport'], ['I', 'shop'], ['Enter', 'chat'], ['O', 'full screen'], ['Esc', 'menu']]);
  }

  locationName(p: THREE.Vector3) {
    for (const r of this.regions.values()) if (Math.hypot(p.x - r.center.x, p.z - r.center.z) < 1600) return r.info.label;
    const s = this.nearestStreet(p.x, p.z, 50); const street = s ? this.streetNames[s.s] : '';
    let place = '', bd = 1e12; for (const pl of this.streamer.world.pois?.places ?? []) { const d = (pl.x - p.x) ** 2 + (pl.z - p.z) ** 2; if (d < bd) { bd = d; place = pl.n; } }
    if (bd > 1200 * 1200) place = 'Brookline';
    return street ? `${street} · ${place}` : place;
  }

  // ------------------------------------------------------------------ weapons
  /** a crash: the player's car crumples where it hit, and so does a car it hit */
  private crumple(car: Vehicle, dv: number) {
    const pv = this.prevCarVel; const sp = Math.hypot(pv.x, pv.z); if (sp < 1) return;
    const amt = Math.min(0.32, (dv - 6) * 0.02); const dir = new THREE.Vector3(pv.x / sp, 0, pv.z / sp);
    car.dentToward(dir, amt);
    // the car it ran into takes the same hit on the side that faces us
    const c = car.pos(); const front = c.clone().addScaledVector(dir, car.T.L / 2 + 0.6);
    for (const o of this.vehicles.values()) {
      if (o === car || o.remote) continue; const q = o.pos(); if (Math.hypot(q.x - front.x, q.z - front.z) > o.T.L / 2 + 1.4) continue;
      o.dentToward(new THREE.Vector3(c.x - q.x, 0, c.z - q.z), amt * 0.9);
      o.damage((dv - 7) * 2.2); this.carCheck(o);
    }
  }

  ownedWeapons() { return this.store.weapons().filter((w) => WEAPONS[w]).sort((a, b) => WEAPONS[a].slot - WEAPONS[b].slot); }
  selectWeapon(id: string) {
    if (!WEAPONS[id] || (!this.store.weapons().includes(id) && id !== 'fists')) return;
    this.weapon = id; this.reloadT = 0;
    this.player?.avatar.setWeapon(weaponModel(id), id);
    if (this.mag[id] === undefined && WEAPONS[id].ammo) { this.mag[id] = 0; this.finishReload(true); }
  }
  private reload() { const d = WEAPONS[this.weapon]; if (!d.ammo || (this.mag[this.weapon] ?? 0) >= d.mag) return; if (this.store.count(d.ammo) <= 0) { this.hud.toast(`No ${ITEM[d.ammo]?.name ?? 'ammo'} left. Buy more in the shop (I).`); return; } this.reloadT = d.reload; this.player.avatar.reload(d.reload); this.audio.click(); }
  private finishReload(instant = false) {
    const d = WEAPONS[this.weapon]; if (!d.ammo) return; const have = this.mag[this.weapon] ?? 0;
    const n = Math.min(d.mag - have, this.store.count(d.ammo)); if (n <= 0) return;
    this.useItem(d.ammo, n); this.mag[this.weapon] = have + n; if (!instant) this.audio.click();
  }
  private useItem(id: string, n: number) { this.store.useCount(id, n); if (this.store.online) this.net.send({ t: 'use', item: id, n }); }
  /** whether a health item would help right now */
  needsHeal(id: string) { const P = this.player; return !P.dead && (id === 'armor' ? P.armor < 100 : P.health < 100); }
  consume(id: string) {
    if (this.store.count(id) <= 0) { this.hud.toast('You have none. Buy one first.'); return; }
    if (this.player.dead) return;
    if (id === 'medkit' || id === 'bandage') { if (this.player.health >= 100) { this.hud.toast('Health is already full.'); return; } this.player.health = id === 'medkit' ? 100 : Math.min(100, this.player.health + 35); }
    if (id === 'armor') { if (this.player.armor >= 100) { this.hud.toast('Armor is already full.'); return; } this.player.armor = 100; }
    this.useItem(id, 1); this.audio.cash(); this.hud.toast(id === 'armor' ? 'Armor on.' : id === 'medkit' ? 'Health restored.' : 'Patched up: +35 health.', 'good');
  }
  /** K: use the smallest heal you carry that does the job, so a scratch doesn't burn a full kit */
  private quickHeal() {
    const P = this.player; if (P.dead) return;
    if (P.health >= 100) { this.hud.toast('Health is already full.'); return; }
    const b = this.store.count('bandage'), m = this.store.count('medkit');
    if (!b && !m) { this.hud.toast('No bandages or first aid kits. Buy some in the shop (I), under Health.'); return; }
    this.consume(b && (P.health >= 65 || !m) ? 'bandage' : 'medkit');
  }

  private shoot(d: WeaponDef) {
    const P = this.player;
    if (d.ammo) {
      if ((this.mag[this.weapon] ?? 0) <= 0) { this.audio.click(); this.fireT = 0.25; this.reload(); return; }
      this.mag[this.weapon]--;
    }
    this.fireT = d.rof;
    const dir = this.cam.aimDir(); const eye = P.eye();
    // aim at what the crosshair is over, then fire from the gun
    const camHit = this.phys.ray(this.gfx.camera.position, dir, d.range + 20, groups(G.WORLD | G.VEH | G.PLAYER | G.PED | G.PROP, 0xffff), P.body);
    const target = camHit ? new THREE.Vector3(camHit.p.x, camHit.p.y, camHit.p.z) : this.gfx.camera.position.clone().addScaledVector(dir, d.range);
    const right = new THREE.Vector3(-Math.cos(this.cam.footYaw()), 0, Math.sin(this.cam.footYaw()));
    const muzzle = d.slot === 0 ? eye.clone() : eye.clone().addScaledVector(right, -0.28).add(new THREE.Vector3(0, -0.15, 0)).addScaledVector(dir, 0.6);
    const aimDir = target.clone().sub(muzzle).normalize();
    const moving = Math.hypot(P.vel.x, P.vel.z) > 1;
    const spread = (this.aiming ? 0.5 : 1.2) * (moving ? 1.6 : 1) * (P.crouch ? 0.7 : 1);
    this.audio.shot(d.sound);
    if (d.slot === 0) P.punchT = 0.3; else P.avatar.fire(d.recoil);
    if (d.slot > 0) { this.peds.panic(muzzle, 55); this.police.crime('gunfire', muzzle); }
    if (d.projectile) {
      const lob = d.projectile === 'grenade' ? aimDir.clone().add(new THREE.Vector3(0, 0.12, 0)).normalize() : aimDir;
      this.weapons.launchRocket(muzzle, lob, this.net.you || 'me', true, d.id);
      this.net.send({ t: 'shot', w: d.id, o: v3(muzzle), d: v3(aimDir) });
    } else {
      const hits: Hit[] = this.weapons.fire(d.slot === 0 ? { ...d, dmg: d.dmg * (1 + 0.08 * P.fit) } : d, muzzle, aimDir, P.body, spread);
      if (d.slot > 0) this.weapons.shotFx(d, muzzle, hits);
      const perPlayer = new Map<string, number>();
      for (const h of hits) {
        if (h.kind === 'vehicle' && h.id) { const v = this.vehicles.get(h.id); if (v && !v.remote) { v.damage(d.dmg * 0.18); v.dent(new THREE.Vector3(h.point.x, h.point.y, h.point.z), Math.min(0.06, d.dmg * 0.0012), 0.25); this.carCheck(v); if (v.T.id === 'police' && v !== this.car) this.police.crime('shootCop', h.point); } }
        if (h.kind === 'player' && h.id) perPlayer.set(h.id, (perPlayer.get(h.id) ?? 0) + 1);
        if (h.kind === 'ped' && h.ped) this.peds.hurt(h.ped as any, d.dmg, aimDir, true, d.slot === 0 ? 2 : Math.min(6, d.dmg * 0.08));
      }
      for (const h of hits) if (h.kind === 'world') { this.demo.bullet(h.point, d.dmg); this.robbery.hit(h.point, d.dmg); }
      if (perPlayer.size) this.hud.hitMarker();
      const first = hits.find((h) => h.kind !== 'none');
      if (perPlayer.size) for (const [id, n] of perPlayer) this.net.send({ t: 'shot', w: d.id, o: v3(muzzle), d: v3(aimDir), hit: id, n, at: first ? v3(first.point) : undefined });
      else this.net.send({ t: 'shot', w: d.id, o: v3(muzzle), d: v3(aimDir), at: first ? v3(first.point) : undefined });
    }
    this.cam.pitch -= d.recoil * (this.aiming ? 0.6 : 1);
  }

  /** tank: the turret and gun follow where the camera looks; a click fires the main gun */
  private tankAim = new THREE.Vector3();
  tankGun(dt: number, fire: boolean) {
    const v = this.car!, rig = v.tank!; const cam = this.gfx.camera;
    const dir = cam.getWorldDirection(new THREE.Vector3()); dir.y += 0.13; dir.normalize(); // the chase camera looks down at the hull: aim a little above that
    const hit = this.phys.ray(cam.position, dir, 800, groups(G.WORLD | G.VEH | G.PED | G.PROP, 0xffff), v.body);
    this.tankAim.copy(cam.position).addScaledVector(dir, hit ? hit.t : 800);
    // aim point in the turret's frame
    const loc = rig.turret.parent!.worldToLocal(this.tankAim.clone()).sub(rig.turret.position);
    const yaw = Math.atan2(-loc.z, loc.x); let d = yaw - rig.turret.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d));
    rig.turret.rotation.y += clamp(d, -dt * 0.9, dt * 0.9);
    const pitch = clamp(Math.atan2(loc.y - rig.gun.position.y, Math.hypot(loc.x, loc.z)), -0.12, 0.35);
    rig.gun.rotation.z += clamp(pitch - rig.gun.rotation.z, -dt * 0.6, dt * 0.6);
    v.gunCool = Math.max(0, v.gunCool - dt);
    if (fire && v.gunCool <= 0) {
      v.gunCool = 3.2;
      const mz = rig.muzzle(new THREE.Vector3()); const sd = new THREE.Vector3(1, 0, 0).applyQuaternion(rig.barrel.getWorldQuaternion(new THREE.Quaternion())).normalize();
      this.weapons.launchRocket(mz.clone().addScaledVector(sd, 0.4), sd, this.net.you || 'me', true, 'tank');
      this.weapons.explode(mz, 0.3); for (let i = 0; i < 6; i++) this.weapons.puff(mz.clone().addScaledVector(sd, i * 0.4), 0.6, 2.5, 0x8a8a80);
      rig.barrel.position.x = -0.45; this.shakeT = Math.max(this.shakeT, 1.2); this.audio.boom(4);
      const m = v.body.mass(); v.body.applyImpulseAtPoint({ x: -sd.x * m * 0.35, y: 0, z: -sd.z * m * 0.35 }, mz, true);
    }
  }

  /** splash damage and impulses from an explosion at `at` */
  explosion(at: THREE.Vector3, radius: number, dmg: number, local: boolean) {
    const P = this.player; this.audio.boom(at.distanceTo(this.gfx.camera.position));
    if (!this.car) { const d = P.pos.distanceTo(at); if (d < radius) { this.hurtMe(dmg * (1 - d / radius) ** 1.2); P.vel.addScaledVector(P.pos.clone().sub(at).normalize(), 12 * (1 - d / radius)).add(new THREE.Vector3(0, 5 * (1 - d / radius), 0)); } }
    // parked cars nearby become real physics cars so they can be thrown
    for (let i = 0; i < 6; i++) {
      const c = this.streamer.nearestParked(at.x, at.z, radius); if (!c) break;
      this.wakeParked(c);
    }
    for (const v of this.vehicles.values()) {
      if (v.remote) continue; const p = v.pos(); const d = p.distanceTo(at); if (d > radius * 1.3) continue;
      const m = v.body.mass(); const k = (1 - d / (radius * 1.3)) * Math.min(1, 2600 / m); const dir = p.clone().sub(at).normalize(); // heavy armour barely moves
      v.body.applyImpulse({ x: dir.x * m * 9 * k, y: m * (5 + 6 * k) * (m > 5000 ? k : 1), z: dir.z * m * 9 * k }, true);
      v.body.applyTorqueImpulse({ x: (Math.random() - 0.5) * m * 4 * k, y: (Math.random() - 0.5) * m * 2 * k, z: (Math.random() - 0.5) * m * 4 * k }, true);
      v.damage(dmg * 0.75 * k); v.dent(p.clone().lerp(at, Math.min(0.9, 1.6 / Math.max(d, 0.5))), 0.3 * k, 1.6); this.carCheck(v);
      if (v === this.car) this.hurtMe(dmg * 0.25 * k);
    }
    if (local) { this.demo.blast(at, radius, dmg); this.robbery.hit(at, dmg, radius); }
    this.peds?.blast(at, radius, dmg, local);
  }
  private wakeParked(c: ParkedCar) {
    this.streamer.take(c);
    const id = this.newVid(); const v = new Vehicle(this.phys, c.type, c.x, c.y - 0.9 + 0.35, c.z, c.rot, { id, color: c.color });
    this.addVehicle(v); return v;
  }
  /** blow up a car whose health reached zero */
  carCheck(v: Vehicle) {
    if (v.dead || v.health > 0) return;
    v.dead = true; v.burning = 1; const at = v.pos().clone().add(new THREE.Vector3(0, 0.8, 0));
    this.weapons.explode(at, 1.3); this.wrecks.push({ v, t: 0 });
    if (v === this.car) { this.hurtMe(120); }
    this.net.send({ t: 'boom', at: v3(at), w: 'car' });
    setTimeout(() => this.explosion(at, 7, 90, true), 0);
  }
  private beamList: { p: THREE.Vector3; d: THREE.Vector3; on: number; k: number }[] = Array.from({ length: 8 }, () => ({ p: new THREE.Vector3(), d: new THREE.Vector3(), on: 0, k: 0 }));
  /** headlights of the nearest cars light the road at night */
  private headBeams() {
    const night = this.gfx.nightness; if (night < 0.3) { glow.beams([]); return; }
    const cam = this.gfx.camera.position, out: typeof this.beamList = [];
    const cand = [...this.vehicles.values()].filter((v) => !v.dead && !v.plane && !v.heli).map((v) => ({ v, d: v.pos().distanceToSquared(cam) })).filter((c) => c.d < 120 * 120).sort((a, b) => a.d - b.d).slice(0, 4);
    for (const { v } of cand) for (const side of [-1, 1]) {
      const b = this.beamList[out.length]; const q = v.group.quaternion;
      b.d.set(1, -0.07, 0).applyQuaternion(q).normalize();
      b.p.set(v.T.L * 0.5, 0.75, side * 0.55 * (v.T.W ?? 1.8) / 1.8).applyQuaternion(q).add(v.pos()); b.on = Math.min(1, (night - 0.3) * 3); out.push(b);
    }
    glow.beams(out);
  }

  private updateWrecks(dt: number) {
    for (let i = this.wrecks.length - 1; i >= 0; i--) {
      const w = this.wrecks[i]; w.t += dt; w.v.smokeT -= dt;
      if (w.v.smokeT <= 0 && w.t < 25) { w.v.smokeT = 0.18; this.weapons.puff(w.v.pos().clone().add(new THREE.Vector3((Math.random() - 0.5) * 1.5, 1, (Math.random() - 0.5) * 1.5)), 0.6, 3, w.t < 12 ? 0x1a1a1a : 0x555555); }
      if (w.t > 60 && w.v !== this.car && w.v.pos().distanceTo(this.player.pos) > 60) { this.removeVehicle(w.v); this.wrecks.splice(i, 1); }
    }
    for (const v of this.vehicles.values()) if (!v.dead && !v.remote && v.health < 35) { v.smokeT -= dt; if (v.smokeT <= 0) { v.smokeT = 0.3; const f = new THREE.Vector3(v.T.L * 0.38, 0.9, 0).applyQuaternion(v.group.quaternion).add(v.pos()); this.weapons.puff(f, 0.3, 2, 0x8a8a8a); } }
  }
  /** an officer's pistol shot at the player: tracer, sound, and damage when it hits */
  private copShot(from: THREE.Vector3, to: THREE.Vector3, hit: boolean) {
    const d = WEAPONS.pistol; const dir = to.clone().sub(from); const L = dir.length(); dir.divideScalar(L || 1);
    let point = to.clone(); let kind: Hit['kind'] = hit ? (this.car ? 'vehicle' : 'player') : 'none';
    if (!hit) { const r = this.phys.ray(from, dir, L + 25, groups(G.WORLD | G.VEH | G.PROP, 0xffff)); if (r) { point.set(r.p.x, r.p.y, r.p.z); kind = 'world'; } else point = from.clone().addScaledVector(dir, L + 25); }
    this.weapons.shotFx(d, from, [{ kind, point, normal: dir.clone().negate() }]);
    this.audio.shot('pistol', from.distanceTo(this.gfx.camera.position));
    if (!hit) return;
    if (this.car) { this.car.damage(2.2); this.carCheck(this.car); } else { this.hurtMe(3 + this.police.level * 1.2); }
  }
  /** how loud the nearest siren is */
  private sirenLevel(at: THREE.Vector3) {
    let best = 0; for (const d of this.traffic.cops()) if (d.v.siren) best = Math.max(best, 1 - d.v.pos().distanceTo(at) / 220);
    return Math.max(0, best);
  }
  /** one star, on foot, an officer beside you: pay a fine and start over */
  private busted(fine: number) {
    if (this.car) this.exitCar(true);
    const paid = Math.min(fine, Math.floor(this.store.profile.money)); if (paid > 0) this.store.earnLocal(-paid, 0);
    this.bustedT = 3; this.hud.dead(true, 'BUSTED', paid > 0 ? 'Fine paid: ' + paid + ' dollars.' : 'Booked and released.');
  }
  private updateBusted(dt: number) {
    if (this.bustedT <= 0) return; this.bustedT -= dt;
    if (this.bustedT <= 0) { this.hud.dead(false); this.respawn(); }
  }
  hurtMe(n: number) { if (n <= 0 || this.player.dead) return; this.player.hurt(n); }

  // ------------------------------------------------------------------ vehicles
  private newVid() { return (this.net?.you || 'local') + '-' + ++this.vid; }
  private addVehicle(v: Vehicle) {
    this.vehicles.set(v.id, v); this.gfx.scene.add(v.group); this.colliderToVehicle.set(v.collider.handle, v.id);
    // keep the number of simulated cars bounded
    const locals = [...this.vehicles.values()].filter((x) => !x.remote && !x.auto && x !== this.car && x !== v && x.id !== this.delivered);
    if (locals.length > 10) { const far = locals.sort((a, b) => b.pos().distanceTo(this.player.pos) - a.pos().distanceTo(this.player.pos))[0]; this.removeVehicle(far); }
  }
  private removeVehicle(v: Vehicle) {
    if (v.auto) this.traffic?.release(v);
    this.colliderToVehicle.delete(v.collider.handle); this.vehicles.delete(v.id); v.dispose(this.gfx.scene);
    if (this.delivered === v.id) this.delivered = null;
    this.wrecks = this.wrecks.filter((w) => w.v !== v);
  }
  // ------------------------------------------------------------------ riding the Green Line
  /** the view while riding a train, set after the train has moved this frame */
  private rideCamera(dt: number) {
    const T = this.ride!.T;
    if (this.rideInside) {
      // inside the car: a seated rider's eye (or the operator's), turning with the train; the mouse looks around
      const ty = trainLook(T.yaw); this.cam.yaw += angDiff(this.rideYaw, ty); this.rideYaw = ty;
      const c = this.gfx.camera; this.trolleys!.seatEye(T, this.ride!.sec, c.position, !!T.driver);
      const cp = Math.cos(this.cam.pitch), sp = Math.sin(this.cam.pitch);
      c.lookAt(c.position.x + Math.sin(this.cam.yaw) * cp, c.position.y - sp, c.position.z + Math.cos(this.cam.yaw) * cp);
      if (c.fov !== this.cam.baseFov) { c.fov = this.cam.baseFov; c.updateProjectionMatrix(); }
    } else this.cam.inCar(dt, T.pos.clone().setY(T.pos.y + 2.6), T.quat, T.yaw, T.v, new THREE.Vector3(1.5, -0.6, 0.6), 30, T.secs[0].body);
  }

  private trainStop(pressE: boolean) {
    const P = this.player; const b = this.trolleys!.beside(P.pos, 4.2); let msg = '';
    if (!b) {
      // standing at a stop: when the next train is due
      const w = this.trolleys!.waiting(P.pos);
      if (w) msg = `Green Line ${w.line} · ${w.name} · next train to ${w.dest} ${w.secs < 20 ? 'arriving now' : `in about ${w.secs < 90 ? w.secs + ' s' : Math.round(w.secs / 60) + ' min'}`} · stand by the doors and press E to get on`;
    }
    if (b) {
      const T = b.T;
      if (this.trolleys!.stopped(T)) {
        msg = `E: get on the ${T.path.line} train to ${this.trolleys!.dest(T)} ($2)`;
        if (pressE) {
          if (this.store.profile.money < 2) { this.hud.toast('You need $2 for the fare.'); }
          else { this.store.earnLocal(-2, 0); this.audio.cash(); this.boardTrain(T, b.sec); msg = ''; }
        }
      } else msg = 'Wait for the train to stop, then press E to get on';
    }
    if (msg !== this.rideHelp) { this.rideHelp = msg; this.hud.help(msg); }
  }
  private boardTrain(T: Train, sec: number) {
    const P = this.player; this.ride = { T, sec }; P.inVehicle = true; P.setCollide(false); this.player.avatar.setWeapon(null);
    this.cam.syncFromCar(T.yaw); this.rideNext = '';
    // start inside, in a window seat, looking the way the train goes
    this.rideInside = true; this.rideYaw = trainLook(T.yaw); this.cam.yaw = this.rideYaw; this.cam.pitch = 0.05;
    this.audio.ding(0.5);
    this.hud.toast(`You step aboard the Green Line ${T.path.line} train to ${this.trolleys!.dest(T)} and take a seat. Tab: look from outside · E at a stop to get off.`, 'radio'); this.rideHelp = '';
  }
  private rideTick(dt: number) {
    const R = this.ride!; const T = R.T; const P = this.player; const g = T.secs[R.sec].g;
    P.teleport(g.position.x, g.position.y + 0.9, g.position.z); P.render(1, dt, false, 0);
    const stopped = this.trolleys!.stopped(T); let msg = '';
    const I = this.input;
    if (I.enabled && I.hit('KeyJ')) {
      if (T.driver) { T.driver = undefined; this.hud.toast('You hand the controls back to the operator and go back to your seat.'); }
      else if (this.trolleys!.trains.some((o) => o.driver)) this.hud.toast('Someone else is driving a train.');
      else {
        T.driver = { thr: 0, target: null, arrived: null, missed: null }; this.trainPay = 0;
        // walk up to the cab and sit at the console, looking down the track
        this.rideInside = true; this.rideYaw = trainLook(T.yaw); this.cam.yaw = this.rideYaw; this.cam.pitch = 0.08;
        this.hud.toast(`You walk up to the cab and take the operator's seat of the ${T.path.line} train. W for power, S to brake. Stop with the front on the platform mark to pick up passengers. Tab: outside view.`, 'good');
      }
    }
    if (T.driver) {
      const D = T.driver; D.thr = I.enabled ? (I.keys.has('KeyW') ? 1 : 0) - (I.keys.has('KeyS') ? 1 : 0) : 0;
      if (D.arrived) {
        const a = D.arrived; D.arrived = null; const off = Math.abs(a.off); const pay = Math.round(25 + 55 * Math.max(0, 1 - off / 8));
        this.trainPay += pay; this.earn('pickup', pay); this.audio.ding(0.6);
        this.hud.toast(off < 1.5 ? `Perfect stop at ${a.name}! Riders pay $${pay}.` : `${a.name}: you stopped ${off.toFixed(1)} m ${a.off > 0 ? 'short of' : 'past'} the mark. Riders pay $${pay}.`, 'good');
      }
      if (D.missed) { this.hud.toast(`You ran past ${D.missed} without stopping. The riders waiting there are not happy.`, 'bad'); D.missed = null; }
      const tg = D.target; const dist = tg ? Math.round((tg.u - T.u) * T.d) : 0;
      msg = stopped && T.atStop ? `${T.atStop}: doors open · E: get off · J: hand back` : `Driving · ${Math.round(T.v * 3.6)} km/h · ${tg ? `${tg.name} in ${dist} m` : 'end of the line ahead'} · W power · S brake · J: hand back`;
    }
    else if (stopped && T.atStop) msg = T.atStop === 'end of the line' ? `End of the line. E: get off · or stay on back to ${this.trolleys!.dest(T)}` : `${T.atStop}. E: get off here · J: drive the train`;
    else { const ns = this.trolleys!.nextStop(T); if (ns) { msg = `Next stop: ${ns.name} · J: drive the train`; if (ns.name !== this.rideNext && Math.abs(ns.u - T.u) < 160) { this.rideNext = ns.name; this.hud.toast(`Next stop: ${ns.name}.`, 'radio'); this.audio.ding(0.4); } } }
    if (msg !== this.rideHelp) { this.rideHelp = msg; this.hud.help(msg); }
    if (this.input.enabled && this.input.hit('KeyE') && stopped) this.leaveTrain(false);
  }
  leaveTrain(jump: boolean, dead = false) {
    const R = this.ride; if (!R) return; const T = R.T; const P = this.player;
    const moving = T.v > 0.5;
    if (jump && !moving) jump = false;
    // step off on whichever side is clear
    let out = this.trolleys!.stepOff(T, R.sec, 1);
    const o2 = this.trolleys!.stepOff(T, R.sec, -1);
    if (this.phys.ray({ x: out.x, y: out.y + 1.5, z: out.z }, { x: 0, y: -1, z: 0 }, 0.1, groups(G.PLAYER, G.WORLD | G.VEH | G.PROP))) out = o2;
    if (T.driver) T.driver = undefined;
    this.ride = null; this.rideHelp = ''; this.hud.help('');
    P.teleport(out.x, this.groundY(out.x, out.z), out.z); P.inVehicle = false; P.setCollide(true);
    this.player.avatar.setWeapon(weaponModel(this.weapon), this.weapon);
    if (!dead) { P.yaw = this.cam.yaw; if (jump) { this.hud.toast('You jumped off the moving train.'); if (T.v > 5) this.hurtMe((T.v - 5) * 4); } }
  }

  private tryEnter() {
    const P = this.player; if (P.dead) return;
    const tb = this.trolleys?.beside(P.pos, 4.2);
    if (tb && this.trolleys!.stopped(tb.T)) { this.trainF = true; return; }
    let best: Vehicle | null = null, bd = 4.5;
    for (const v of this.vehicles.values()) { if (v.remote || v.dead) continue; const d = v.pos().distanceTo(P.pos); if (d < bd) { bd = d; best = v; } }
    if (!best) {
      const c = this.streamer.nearestParked(P.pos.x, P.pos.z, 4.5);
      if (c) { best = this.wakeParked(c); this.hud.toast('You broke into a parked ' + carLabel(CAR_TYPES[c.type].id) + '. The alarm went off and the police are on the way.', 'warn'); this.police.report('steal'); this.audio.crash(2); }
    }
    if (!best) { this.hud.toast('No car close enough. Walk up to a parked car or a car in traffic and press F.'); return; }
    if (best.auto) this.carjack(best);
    this.enterCar(best);
  }
  /** drag the driver out of a car in traffic */
  private carjack(v: Vehicle) {
    this.traffic.release(v);
    const side = Math.sign(v.M.seat.z || 1); const door = new THREE.Vector3(v.M.seat.x, 0, side * (v.T.W / 2 + 0.8)).applyQuaternion(v.group.quaternion).add(v.pos());
    const away = door.clone().sub(this.player.pos).setY(0); if (away.lengthSq() < 0.01) away.set(1, 0, 0);
    this.peds.ejected(door.x, door.z, away);
    this.peds.panic(door, 20);
    this.hud.toast('You pulled the driver out of the ' + carLabel(v.T.id) + '. They called the police.', 'warn');
    this.police.report('jack'); // the driver calls it in, so a stolen car always brings the police
    this.audio.crash(4);
  }
  private enterCar(v: Vehicle) {
    this.police?.switched(v.id);
    const P = this.player; this.car = v; P.inVehicle = true; P.setCollide(false); if (!v.remote) this.lastRide = v.id;
    const mods = this.store.carMods(); v.mods = { ...v.mods, engine: mods.engine, turbo: mods.turbo, brakes: mods.brakes, nitro: mods.nitro, armor: mods.armor };
    const s = v.M.seat; P.avatar.root.position.set(s.x, s.y - 0.55 - 0.2, s.z); P.avatar.root.rotation.set(0, Math.PI / 2, 0); (v.bike ? v.bike.root : v.chassis).add(P.avatar.root);
    this.cam.syncFromCar(v.yaw()); this.cam.yaw = v.yaw(); this.cam.pitch = 0.18; this.lastVel.set(0, 0, 0);
    this.player.avatar.setWeapon(null);
    if (this.radio.station < 3) this.hud.toast('Radio: ' + this.radio.label + '  (Q changes station)', 'radio');
    this.hud.help(v.heli ? 'The rotor spins up in a few seconds. Space to climb, Shift to descend, W/S forward and back, A/D turn, F get out.' : v.plane ? 'Hold W for full power, then Space to lift off past about 100 km/h. A/D bank, Shift nose down, F get out.' : v.bike ? 'Space hops the bike. In the air hold S to backflip, W to frontflip, A/D to spin. Land on your wheels to get paid. F get out.' : 'W/S drive · A/D steer · Space handbrake · Shift nitro · H lights · Tab camera · F get out'); this.helpT = 8;
  }
  /** keep the GPS route to the waypoint up to date as you move; clear it when you get there */
  private gpsTick(dt: number, at: THREE.Vector3) {
    const h = this.hud, w = h.waypoint;
    if (w && Math.hypot(w.x - at.x, w.z - at.z) < 22) { h.waypoint = null; h.route = null; this.hud.toast('You reached your waypoint.', 'good'); return; }
    // with no waypoint of your own, the GPS follows whatever job you're on: a fare, a drop-off, a suspect, the next checkpoint
    let t: { x: number; z: number } | null = w;
    if (!t) { t = this.jobs.blip() ?? this.delivery.blip() ?? this.vigilante.blip() ?? (this.medic.active ? this.medic.target(this.car ? this.car.pos() : this.player.pos) : null) ?? (this.fire.active ? this.fire.target(this.car ? this.car.pos() : this.player.pos) : null) ?? this.events.target() ?? null; if (!t && this.races.stage !== 'idle') { const b = this.races.blips()[0]; if (b) t = b; } }
    if (!t || (!w && Math.hypot(t.x - at.x, t.z - at.z) < 35)) { h.route = null; this.gpsAuto = null; return; }
    h.routeColor = w ? '#c04bff' : '#ffc83a';
    const moved = !w && (!this.gpsAuto || Math.hypot(this.gpsAuto.x - t.x, this.gpsAuto.z - t.z) > 15);
    this.gpsT -= dt; if (this.gpsT > 0 && !moved && h.route) return; this.gpsT = 0.8;
    if (!w) this.gpsAuto = { x: t.x, z: t.z };
    h.route = this.gps.route(at.x, at.z, t.x, t.z);
  }
  /** flips and spins on the motorbike: count them in the air, pay them on a clean landing */
  private bikeTricks(dt: number, air: boolean): number {
    const c = this.car!; const q = c.body.rotation(); const av = c.body.angvel();
    const side = _trSide.set(0, 0, 1).applyQuaternion(q as any); const up = _trUp.set(0, 1, 0).applyQuaternion(q as any);
    const res = this.tricks.update(dt, air, av.x * side.x + av.y * side.y + av.z * side.z, av.x * up.x + av.y * up.y + av.z * up.z, up.y > 0.5);
    const live = this.tricks.live();
    if (live) { this.hud.banner(live, 'race'); this.trickBanner = true; }
    else if (this.trickBanner && !res) { this.hud.banner(null); this.trickBanner = false; }
    if (!res) return 0;
    if (res.bailed) {
      if (this.trickBanner) { this.hud.banner(null); this.trickBanner = false; }
      this.hud.toast('Bailed! Land on your wheels to get paid for tricks.', 'bad');
      return 12;
    }
    this.earn('stunt', res.pay); this.audio.click();
    this.hud.banner(`${res.name.toUpperCase()}  +$${res.pay}`, 'race'); this.trickBanner = true;
    setTimeout(() => { if (!this.tricks.live()) { this.hud.banner(null); this.trickBanner = false; } }, 2200);
    this.hud.toast(`${res.name}: +$${res.pay}`, 'good');
    return 0;
  }
  /** a hard hit on a motorbike throws the rider off, still moving the way the bike was going */
  private overTheBars(dv: number) {
    const pv = this.prevCarVel.clone(); const P = this.player; const bike = this.car!;
    this.exitCar(true);
    const sp = Math.hypot(pv.x, pv.z); const f = Math.min(0.75, 0.35 + sp * 0.012);
    P.teleport(bike.pos().x + (sp > 1 ? pv.x / sp : 0) * 1.2, bike.pos().y + 1.4, bike.pos().z + (sp > 1 ? pv.z / sp : 0) * 1.2);
    P.vel.set(pv.x * f, 3.5 + sp * 0.06, pv.z * f);
    this.hurtMe(Math.min(70, (dv - 9) * 3));
    this.hud.toast('You went over the handlebars.', 'bad');
  }
  exitCar(eject = false) {
    const v = this.car; if (!v) return; const P = this.player;
    P.avatar.root.removeFromParent(); this.gfx.scene.add(P.avatar.root);
    const side = Math.sign(v.M.seat.z || 1); const out = new THREE.Vector3(v.M.seat.x, 0, side * (v.T.W / 2 + 0.7)).applyQuaternion(v.group.quaternion).add(v.pos());
    let y = this.groundY(out.x, out.z); if (Math.abs(y - v.pos().y) > 3) y = v.pos().y;
    const blocked = this.phys.ray({ x: v.pos().x, y: v.pos().y + 1, z: v.pos().z }, out.clone().sub(v.pos()).setY(0).normalize(), v.T.W / 2 + 0.8, groups(G.WORLD, G.WORLD | G.PROP), v.body);
    if (blocked) { out.copy(new THREE.Vector3(v.M.seat.x, 0, -side * (v.T.W / 2 + 0.7)).applyQuaternion(v.group.quaternion).add(v.pos())); }
    P.teleport(out.x, y, out.z); P.inVehicle = false; P.setCollide(true); P.yaw = v.yaw() + Math.PI / 2;
    if (v.pos().y - this.groundY(v.pos().x, v.pos().z) > 6) { const lv = v.body.linvel(); P.vel.set(lv.x, Math.min(lv.y, 0), lv.z); } // bailing out in the air: keep the aircraft's speed
    this.cam.yaw = v.yaw() + Math.PI / 2; this.cam.pitch = 0.15;
    v.braking = false; this.car = null; this.audio.engine(false);
    this.player.avatar.setWeapon(weaponModel(this.weapon), this.weapon);
    if (!eject) this.net.send({ t: 'exitVeh' });
  }
  // ------------------------------------------------------------------ the shop you can walk into
  private shopAt: THREE.Vector3 | null = null; private shopMark: THREE.Group | null = null; private inShopRing = false;
  private placeShop() {
    const o = this.openSpot(START.x + 12, START.z + 3); const y = this.groundY(o.x, o.z); this.shopAt = new THREE.Vector3(o.x, y, o.z);
    const g = new THREE.Group(); g.position.copy(this.shopAt);
    const glow = (c: number, o2: number) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o2, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.3, 0.07, 10, 64).rotateX(Math.PI / 2), glow(0x3fe07a, 0.95)); ring.position.y = 0.08; g.add(ring);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(1.3, 48).rotateX(-Math.PI / 2), glow(0x3fe07a, 0.18)); disc.position.y = 0.06; g.add(disc);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.3, 4, 48, 1, true), glow(0x3fe07a, 0.12)); beam.position.y = 2; g.add(beam);
    const c = document.createElement('canvas'); c.width = 256; c.height = 256; const x = c.getContext('2d')!;
    x.fillStyle = '#3fe07a'; x.beginPath(); x.arc(128, 128, 112, 0, Math.PI * 2); x.fill(); x.fillStyle = '#0b2414'; x.font = 'bold 120px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('$', 128, 136);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const icon = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, toneMapped: false, depthWrite: false })); icon.scale.set(0.9, 0.9, 1); icon.position.y = 2.6; g.add(icon);
    g.userData = { ring, icon }; this.gfx.scene.add(g); this.shopMark = g;
  }
  private shopTick(dt: number, time: number) {
    if (!this.shopAt) { if (!this.waitGround && this.streamer.groundReady(START.x, START.z)) this.placeShop(); return; }
    const m = this.shopMark!; (m.userData.icon as THREE.Sprite).position.y = 2.6 + Math.sin(time * 2) * 0.15; (m.userData.ring as THREE.Mesh).scale.setScalar(1 + Math.sin(time * 3) * 0.04);
    const P = this.player; const inside = !this.car && !P.dead && Math.hypot(P.pos.x - this.shopAt.x, P.pos.z - this.shopAt.z) < 1.4 && Math.abs(P.pos.y - this.shopAt.y) < 3;
    if (inside && !this.inShopRing && !this.shop.open) { this.shop.toggle(true); this.audio.click(); }
    this.inShopRing = inside;
  }

  /** V: bring the vehicle you last rode (or last called) right next to you. Press V twice to pick another. */
  callCar() {
    if (this.car) { this.hud.toast('You are already in it. Get out (F) first to call a different one.'); return; }
    const again = this.time - this.vT < 2; this.vT = this.time;
    const mine = [this.lastRide, this.delivered].map((id) => (id ? this.vehicles.get(id) : undefined)).find((v) => v && !v.dead && !v.remote && !v.auto && !this.taken(v));
    if (!mine || again) { this.carMenu(); return; }
    this.bringCar(mine);
    this.hud.toast(`Your ${carLabel(mine.T.id)} is right here. Press V twice to pick a different one.`, 'good');
  }
  /** someone else (traffic or another player) is in it */
  private taken(v: Vehicle) { return v.pilot && v !== this.car; }
  /** move a vehicle beside the player, facing the way they look, stopped and level */
  private bringCar(v: Vehicle) {
    const P = this.player; const big = v.plane || v.heli || v.tank ? 6 : v.bike ? 2.2 : 3.4;
    const sx = Math.cos(P.yaw), sz = -Math.sin(P.yaw); // the player's right
    let o = this.openSpot(P.pos.x + sx * big + Math.sin(P.yaw) * 1.5, P.pos.z + sz * big + Math.cos(P.yaw) * 1.5);
    if (Math.hypot(o.x - P.pos.x, o.z - P.pos.z) > 25) o = { x: P.pos.x + sx * big, z: P.pos.z + sz * big };
    const y = this.groundY(o.x, o.z) + (v.plane || v.heli ? 0.8 : 0.4); const r = P.yaw - Math.PI / 2;
    v.body.setTranslation({ x: o.x, y, z: o.z }, true);
    v.body.setRotation({ x: 0, y: Math.sin(r / 2), z: 0, w: Math.cos(r / 2) }, true);
    v.body.setLinvel({ x: 0, y: 0, z: 0 }, true); v.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    v.settle();
    this.delivered = v.id;
  }
  /** V: bring one of your cars, bought or kept in the garage. With just one, it comes straight away. */
  carMenu() {
    if (this.car) { this.hud.toast('Get out of this car first (F).'); return; }
    const p = this.store.profile; const eq = p.equip.vehicle;
    const bought = p.owned.filter((id) => id.startsWith('v_') && ITEM[id]?.data?.model).sort((a, b) => (a === eq ? -1 : b === eq ? 1 : 0));
    const kept = this.garage.cars;
    if (!bought.length && !kept.length) { this.hud.toast('You have no cars yet. Buy one in the shop (I), or take any car (F) and keep it in your garage (white on the map).'); return; }
    if (bought.length + kept.length === 1) { if (bought.length) this.deliverCar(ITEM[bought[0]].data!.model as string); else this.deliverCar(kept[0].type, kept[0].color); return; }
    const items = [
      ...bought.map((id) => ({ label: ITEM[id].name, sub: 'bought' })),
      ...kept.map((c) => ({ label: c.name, sub: 'in your garage', swatch: c.color, del: 'Scrap' })),
    ];
    this.hud.pick(`Your cars (${kept.length}/${GARAGE_MAX} in the garage)`, items, (i) => {
      if (i < bought.length) this.deliverCar(ITEM[bought[i]].data!.model as string);
      else { const c = kept[i - bought.length]; this.deliverCar(c.type, c.color); }
    }, (i) => {
      const c = kept[i - bought.length]; if (!c) return; this.garage.scrap(i - bought.length); this.hud.toast(`You scrapped the ${c.name}.`);
    });
  }
  deliverCar(model: string, color?: string) {
    const P = this.player; if (this.car) { this.hud.toast('Get out of this car first (F).'); return; }
    if (this.delivered) { const old = this.vehicles.get(this.delivered); if (old && old !== this.car) this.removeVehicle(old); }
    const x = P.pos.x, z = P.pos.z, rot = P.yaw - Math.PI / 2;
    const mods = this.store.carMods(); if (color) mods.paint = undefined;
    const v = new Vehicle(this.phys, typeIndex(model), x, this.groundY(x, z) + 0.3, z, rot, { id: this.newVid(), mods, color });
    this.addVehicle(v); this.bringCar(v); this.lastRide = v.id;
    this.hud.toast(`Your ${ITEM['v_' + model]?.name ?? carLabel(model)} is right here (blue on the map).`, 'good');
  }

  // ------------------------------------------------------------------ travel and respawn
  teleport(x: number, z: number, yaw = this.player.yaw) {
    if (this.car) this.exitCar(true);
    const P = this.player; this.waitGround = !this.streamer.groundReady(x, z) && !this.inRegion(new THREE.Vector3(x, 0, z));
    P.teleport(x, this.streamer.surface(x, z) + 0.2, z); P.yaw = yaw; this.cam.yaw = yaw;
    if (this.waitGround) this.hud.help('Loading this part of Brookline…');
  }
  async travel(id: string) {
    if (id === 'coolidge') { const s = this.nearestStreet(5281.3, 1599.2, 200); if (s) this.teleport(s.x, s.z, Math.PI / 2 - s.dir); return; }
    const info = (this.streamer.world.regions ?? []).find((r: any) => r.id === id);
    if (info) {
      let r = this.regions.get(id);
      if (!r) { this.hud.toast('Loading ' + info.label + ' from the City of Boston 3D model…'); r = await new Region(info).load(WORLD, this.phys); this.regions.set(id, r); this.gfx.scene.add(r.group); }
      if (this.car) this.exitCar(true);
      this.player.teleport(r.spawn.x, r.spawn.y + 0.5, r.spawn.z); this.waitGround = false;
      this.hud.toast(`${info.label}: built from the Boston 3D tile you sent (${info.buildings} structures). Use the menu to travel back.`);
    }
  }
  private respawn() {
    const P = this.player; this.deadT = 0; this.prag = null; P.avatar.root.rotation.set(0, 0, 0); this.hud.dead(false); this.police.clear();
    P.dead = false; P.health = 100; P.armor = 0;
    let at: { x: number; z: number; yaw: number } = { x: this.home.x, z: this.home.z, yaw: this.homeYaw };
    for (const id of this.store.profile.owned) { const sh = ITEM[id]?.data?.safehouse as string | undefined; if (sh && SAFEHOUSES[sh]) { const s = this.nearestStreet(SAFEHOUSES[sh].x, SAFEHOUSES[sh].z, 200); if (s) at = { x: s.x, z: s.z, yaw: Math.PI / 2 - s.dir }; } }
    this.teleport(at.x, at.z, at.yaw);
    this.net.send({ t: 'respawn' });
  }

  // ------------------------------------------------------------------ economy
  earn(reason: 'delivery' | 'stunt' | 'pickup', amount: number) {
    if (this.store.online) this.net.send({ t: 'earn', reason, amount }); else this.store.earnLocal(amount, Math.round(amount / 3));
    this.audio.cash();
  }
  private updatePickups(dt: number, focus: THREE.Vector3) {
    this.pickupT -= dt;
    if (this.pickupT <= 0 && this.pickups.length < 10 && !this.inRegion(focus)) {
      this.pickupT = 3;
      const a = Math.random() * Math.PI * 2, r = 60 + Math.random() * 240; const s = this.nearestStreet(focus.x + Math.cos(a) * r, focus.z + Math.sin(a) * r, 60);
      if (s && this.streamer.groundReady(s.x, s.z)) {
        const amount = 25 * (1 + Math.floor(Math.random() * 6)); this.makePickup(s.x, this.groundY(s.x, s.z) + 0.7, s.z, amount);
      }
    }
    const P = this.car ? this.car.pos() : this.player.feet();
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const p = this.pickups[i]; p.mesh.rotation.y += dt * 2; p.mesh.position.y = p.y + Math.sin(this.time * 3 + i) * 0.12;
      const d = Math.hypot(P.x - p.x, P.z - p.z);
      if (d < (this.car ? 3 : 1.4) && Math.abs(P.y + 0.7 - p.y) < 3) { this.earn('pickup', p.amount); this.hud.toast(`+$${p.amount}`, 'good'); this.dropPickup(i); }
      else if (d > 450) this.dropPickup(i);
    }
  }
  /** a bundle of cash lying on the ground, picked up by walking or driving over it */
  makePickup(x: number, y: number, z: number, amount: number) {
    const m = new THREE.Group();
    const bills = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.14, 0.22), new THREE.MeshStandardMaterial({ color: 0x4f9a52, emissive: 0x1d5a22, emissiveIntensity: 0.6, roughness: 0.6 }));
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.15, 0.23), new THREE.MeshStandardMaterial({ color: 0xe8e0c0 }));
    m.add(bills, band); const glow = new THREE.PointLight(0x5cff7a, 6, 6, 2); glow.position.y = 0.4;
    m.position.set(x, y, z); this.gfx.scene.add(m); this.pickups.push({ mesh: m, x, y, z, amount, unlight: virtualLight(glow, m) });
  }
  /** near misses with other cars and drifts build a combo, like Ivaan's street cred */
  private streetCred(dt: number, air: boolean) {
    const c = this.car!; if (c.dead || c.plane || c.heli) return;
    const lv = c.body.linvel(); const sp = Math.hypot(lv.x, lv.z); const yaw = c.yaw(); const fx = Math.cos(yaw), fz = -Math.sin(yaw);
    const cp = c.body.translation(); const hw = c.T.W / 2, hl = c.T.L / 2;
    if (sp > 13) {
      const near = (key: string, x: number, z: number, L: number, W: number) => {
        const dx = x - cp.x, dz = z - cp.z; const l = dx * fx + dz * fz, side = Math.abs(dx * -fz + dz * fx);
        const gap = side - hw - W / 2;
        if (Math.abs(l) < hl + L / 2 - 0.5 && gap > 0.12 && gap < 1.5) this.cred.add('NEAR MISS', key);
      };
      for (const v of this.vehicles.values()) {
        if (v === c || v.dead) continue; const p = v.pos(); if ((p.x - cp.x) ** 2 + (p.z - cp.z) ** 2 > 64) continue;
        const ov = v.body.linvel(); if (Math.hypot(lv.x - ov.x, lv.z - ov.z) < 12) continue;
        near(`v${v.id}`, p.x, p.z, v.T.L, v.T.W);
      }
      for (const pc of this.streamer.parkedNear(cp.x, cp.z, 8, this.parkedTmp)) { const T = CAR_TYPES[pc.type] ?? CAR_TYPES[0]; near(`p${pc.id}`, pc.x, pc.z, T.L, T.W); }
    }
    // drifting: sliding sideways at speed
    const lat = Math.abs(lv.x * -fz + lv.z * fx);
    if (!air && lat > 3.2 && sp > 11) this.driftT += dt;
    else if (this.driftT > 0) { if (this.driftT > 1) { const t = this.driftT; this.cred.add(`DRIFT ${t.toFixed(1)}s`, undefined, t * t * 6 + t * 10); } this.driftT = 0; }
  }
  private dropPickup(i: number) { const p = this.pickups[i]; p.unlight?.(); this.gfx.scene.remove(p.mesh); p.mesh.traverse((o) => (o as THREE.Mesh).geometry?.dispose()); this.pickups.splice(i, 1); }
  private updateEconomy(dt: number) {
    // safehouse income offline (the server pays it online): income is per game hour = one real minute
    this.incomeT -= dt; if (this.incomeT > 0) return; this.incomeT = 60;
    if (this.store.online) return;
    let inc = 0; for (const id of this.store.profile.owned) inc += (ITEM[id]?.data?.income as number) ?? 0;
    if (inc) { this.store.earnLocal(inc, 0); this.hud.toast(`Safehouse income +$${inc}`, 'good'); }
  }
  private updateWeather(dt: number) {
    this.wxT -= dt; if (this.wxT > 0) return; this.wxT = 180 + Math.random() * 240;
    const r = Math.random(); const w: Weather = r < 0.45 ? 'clear' : r < 0.7 ? 'cloudy' : r < 0.85 ? 'rain' : r < 0.92 ? 'fog' : r < 0.97 ? 'snow' : 'storm';
    this.gfx.setWeather(w);
  }

  // ------------------------------------------------------------------ multiplayer
  private netTick(dt: number) {
    if (!this.net.online) return; const P = this.player;
    if (this.car) {
      const c = this.car; const t = c.body.translation(), q = c.body.rotation(), lv = c.body.linvel();
      this.net.tick(dt, { p: [t.x, t.y, t.z], r: c.yaw() + Math.PI / 2, v: [lv.x, lv.y, lv.z], m: 1, veh: c.id, vq: [q.x, q.y, q.z, q.w], vm: c.T.id, vc: new THREE.Color(c.color).getHex(), hp: P.health, ar: P.armor });
    } else {
      const f = P.feet();
      this.net.tick(dt, { p: [f.x, f.y, f.z], r: P.yaw, v: [P.vel.x, P.vel.y, P.vel.z], m: 0, w: this.weapon, a: (this.aiming ? 1 : 0) | (this.fireT > 0 ? 2 : 0) | (P.crouch ? 4 : 0) | (P.swimming ? 8 : 0), hp: P.health, ar: P.armor });
    }
  }
  private onNet(m: S2C) {
    const P = this.player;
    switch (m.t) {
      case 'welcome': this.hud.toast(m.private ? `Joined private session ${m.room}.` : 'Joined the public session.'); break;
      case 'hit': P.health = m.hp; P.armor = m.ar; if (P.health <= 0) P.dead = true; break;
      case 'died': { const who = m.who === this.net.you ? 'You' : this.remotes.get(m.who)?.name ?? 'Someone'; const by = m.by === this.net.you ? 'you' : this.remotes.get(m.by ?? '')?.name; this.hud.toast(by ? `${who} wasted by ${by}` : `${who} died`); break; }
      case 'shot': {
        if (m.by === this.net.you) break; const d = WEAPONS[m.w]; if (!d) break;
        const o = new THREE.Vector3(...m.o), dir = new THREE.Vector3(...m.d);
        if (d.projectile) this.weapons.launchRocket(o, d.projectile === 'grenade' ? dir.clone().add(new THREE.Vector3(0, 0.12, 0)).normalize() : dir, m.by, false, d.id);
        else { const hits = this.weapons.fire(d, o, dir, this.remotes.get(m.by)?.body ?? null, 1); this.weapons.shotFx(d, o, hits); }
        if (d.slot > 0) this.remotes.get(m.by)?.avatar.fire(d.recoil);
        this.audio.shot(d.sound, o.distanceTo(this.gfx.camera.position)); break;
      }
      case 'demolish': this.demo.remote(m.ids, m.d); break;
      case 'boom': if (m.by !== this.net.you) { const at = new THREE.Vector3(...m.at); this.weapons.explode(at, 1.3); this.audio.boom(at.distanceTo(this.gfx.camera.position)); } break;
      case 'chat': this.hud.chat(m.from, m.text); break;
      case 'event': this.hud.toast(m.text); break;
      case 'error': this.hud.toast(m.text, 'bad'); break;
      case 'correct': if (this.car) this.exitCar(true); P.teleport(m.p[0], m.p[1], m.p[2]); break;
    }
  }
  private syncRemotes(dt: number) {
    const s = this.net.online ? this.net.sample() : null;
    const seen = new Set<string>(); const seenV = new Set<string>();
    if (s) {
      for (const [id, b] of s.b.players) {
        if (id === this.net.you) continue; seen.add(id); const a = s.a.players.get(id) ?? b;
        const r = this.remote(b);
        const p = new THREE.Vector3(...a.p).lerp(new THREE.Vector3(...b.p), s.k);
        { const iv = p.clone().sub(r.last).divideScalar(Math.max(dt, 1e-3)); if (iv.lengthSq() > 400) iv.set(0, 0, 0); r.vel.lerp(iv, 1 - Math.exp(-10 * dt)); r.speed = Math.hypot(r.vel.x, r.vel.z); } r.last.copy(p);
        r.inCar = b.m === 1; r.avatar.root.visible = !r.inCar;
        // in the water: sink to the depth there and swim (from the swim bit, or worked out here from the water
        // map, so it shows even through a server that doesn't pass the bit on)
        const depth = r.inCar ? 0 : this.waterDepthAt(p.x, p.y, p.z); r.sink = (r.sink ?? 0) + (depth - (r.sink ?? 0)) * (1 - Math.exp(-8 * dt));
        const swim = !r.inCar && (!!((b.a ?? 0) & 8) || depth > 0.95);
        if (swim !== !!r.swim) { r.swim = swim; if (r.avatar.weaponMesh) r.avatar.weaponMesh.visible = !swim; }
        r.avatar.root.position.copy(p); r.avatar.root.position.y -= r.sink; r.avatar.root.rotation.y = lerpAngle(a.r, b.r, s.k);
        r.body.setNextKinematicTranslation({ x: p.x, y: p.y + 0.9, z: p.z }); r.collider.setEnabled(!r.inCar);
        if (b.w !== r.weapon) { r.weapon = b.w ?? 'fists'; r.avatar.setWeapon(weaponModel(r.weapon), r.weapon); if (r.swim && r.avatar.weaponMesh) r.avatar.weaponMesh.visible = false; }
        r.avatar.animate(dt, Math.min(r.speed, 8), { grounded: Math.abs(r.vel.y) < 2.5, vy: r.vel.y, vel: r.vel, aiming: !!((b.a ?? 0) & 1) && !swim, pitch: 0, crouch: !!((b.a ?? 0) & 4) && !swim, swim });
      }
      for (const [id, b] of s.b.vehicles) {
        if (b.drv === this.net.you || b.owner === this.net.you) continue; const mine = this.vehicles.get(id); if (mine && !mine.remote) continue;
        seenV.add(id); const a = s.a.vehicles.get(id) ?? b; const v = mine ?? this.remoteVehicle(b);
        const q = new THREE.Quaternion(...a.q).slerp(new THREE.Quaternion(...b.q), Math.min(1, s.k));
        v.netTarget = { p: new THREE.Vector3(...a.p).lerp(new THREE.Vector3(...b.p), s.k), q, v: new THREE.Vector3(...(b.v ?? [0, 0, 0])), t: performance.now() };
        v.health = b.hp; if (b.hp <= 0 && !v.dead) { v.dead = true; this.wrecks.push({ v, t: 0 }); }
      }
    }
    for (const [id, r] of this.remotes) if (!seen.has(id)) { this.gfx.scene.remove(r.avatar.root); this.colliderToRemote.delete(r.collider.handle); this.phys.world.removeRigidBody(r.body); this.remotes.delete(id); }
    for (const v of [...this.vehicles.values()]) if (v.remote && !seenV.has(v.id)) this.removeVehicle(v);
  }
  private remote(n: NetPlayer) {
    let r = this.remotes.get(n.id);
    if (!r) {
      const avatar = new Avatar(n.look ?? {}); avatar.setName(n.n); this.gfx.scene.add(avatar.root);
      const body = this.phys.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(n.p[0], n.p[1] + 0.9, n.p[2]));
      const collider = this.phys.world.createCollider(RAPIER.ColliderDesc.capsule(0.58, 0.32).setCollisionGroups(groups(G.PED, G.WORLD | G.VEH)), body);
      r = { id: n.id, name: n.n, avatar, body, collider, weapon: '', lookKey: '', last: new THREE.Vector3(...n.p), speed: 0, vel: new THREE.Vector3(), inCar: false };
      this.remotes.set(n.id, r); this.colliderToRemote.set(collider.handle, n.id);
      this.hud.toast(`${n.n} is here.`);
    }
    const lk = JSON.stringify(n.look ?? {}); if (lk !== r.lookKey) { r.lookKey = lk; r.avatar.dress((n.look ?? {}) as PlayerLook); }
    return r;
  }
  private remoteVehicle(n: NetVehicle) {
    const v = new Vehicle(this.phys, typeIndex(n.model), n.p[0], n.p[1] - 0.9, n.p[2], 0, { id: n.id, color: '#' + (n.paint >>> 0).toString(16).padStart(6, '0'), remote: true });
    v.group.position.set(...n.p); v.group.quaternion.set(...n.q);
    this.addVehicle(v); return v;
  }
}

const _mugDir = new THREE.Vector3();
const _trSide = new THREE.Vector3(), _trUp = new THREE.Vector3();
const LABELS: Record<string, string> = { sedan: 'Sedan', hatch: 'Hatchback', wagon: 'Wagon', hybrid: 'Hybrid', suv: 'SUV', pickup: 'Pickup truck', share: 'Car-share hatch', roadster: 'Roadster', antique: 'Antique car', police: 'Police cruiser', bike: 'Sport bike', sports: 'Sports coupe', muscle: 'Muscle car', tank: 'Tank', plane: 'Light aircraft', taxi: 'Taxi', heli: 'Helicopter', ambulance: 'Ambulance', armored: 'Cash truck', firetruck: 'Fire engine' };
function carLabel(id: string) { return LABELS[id] ?? id; }
function v3(v: THREE.Vector3): [number, number, number] { return [+v.x.toFixed(2), +v.y.toFixed(2), +v.z.toFixed(2)]; }
function lerpAngle(a: number, b: number, k: number) { let d = b - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return a + d * k; }
