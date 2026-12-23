// World: the engine layer behind the interface the mission/UI layer already uses
// (init, teleport, applyConsequence, setQuality, citizens, visited, listeners, S, player, nearCase).
// New, optional members (focusTalk, celebrate, cards, audio, …) are used by the restyled HUD.
import { treeUniforms } from './trees';
import { NightLights } from './nightlights';
import { Skids } from './skids';
import { Traffic, type Honk, type TrafficCar } from './traffic';
import { severity } from './damage';
import * as THREE from 'three';
import { DS } from '../legacy/engine.js';
import { DISTRICTS, ROADS_H, ROADS_V, ROAD_W, BOUNDS, BAY, RIVER_Z, SIDEWALK, CITIZEN_SPOTS, HOODS, hoodAt, type Hood } from './layout';
import { Renderer, PRESETS, type Quality } from './render';
import { Physics } from './physics';
import { CameraRig } from './camera';
import { buildCity, type City } from './city';
import { Humanoid, randomLook, type Look, type State } from './characters';
import { loadPeople, loadWorkAnims, Person, Crowd, CrowdHandle, randomPersonLook, type PeopleLib, type Gender } from './people';
import { Audio } from './audio';
import { loadCityKit, type CityKit } from './citykit';
import { loadNature, type NatureKit } from './nature';
import { loadTexKit, type TexKit } from './kits';
import { loadFurniture, buildOffice, buildTerraces, type FurnitureKit, type Interior } from './furniture';
import { loadCitizens, loadCharacter, hasCharacter, MixamoPerson, CITIZEN_MODELS, PLAYER_CHOICES, type CitizenLib, type CitizenModel } from './mixamo';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { type Movable, Garage, Fleet, loadVehicles, proceduralVehicles, SPECS, CAR_SPOTS, type Obstacle, type Kind, type VehicleLib, type Ramp, type Landing } from './vehicle';
import { mergeParts, M } from './geom';
import * as TX from './textures';
import { FieldWork, skyPoint, skyDot, type FieldKind, type FieldEvent } from './field';
import { Race, GRID, GATES, type LapResult } from './race';
import { Jobs, DEPOT, marker } from './jobs';
import { Pursuit } from './pursuit';
import { Radio } from './radio';
import { Thrills, Particles } from './thrills';
import { Missions, ACT1 } from './missions';
import { Weather, Flood } from './emergency';
import { RoadGraph } from './roadgraph';
import { SurfPark, PORTAL } from './surf';
import { ContactShadows, Gaze } from './motion';

export { DISTRICTS, ROADS_H, ROADS_V, ROAD_W, BOUNDS, BAY, HOODS };
let curHood: Hood | null = null;

type CaseLike = { id: string; district: string; citizen: string; title: string; difficulty: number; coat?: number; skin?: number; spot?: number[] };
/** A character: Quaternius model when people.glb loaded, otherwise the code-built fallback. */
type Char = Humanoid | Person | MixamoPerson | CrowdHandle;
type Citizen = { group: THREE.Object3D; pos: [number, number]; c: CaseLike; h: Char; idx: number; waved: boolean; waveT: number; solved: boolean; show: boolean; standard: () => Char; waiting: State; met: boolean; shakeT: number; clapT: number };

const S = { yaw: 0.77, pitch: 0.36, keys: {} as Record<string, boolean>, paused: false, reduceMotion: false, quality: 'high' as Quality, joy: [0, 0], talking: null as string | null, perf: false, boostTouch: false };
/** Driving thrills (thrills.ts): combo scoring and nitro; sparks and flame (additive) and tyre smoke. */
const thrills = new Thrills(); let sparks: Particles | null = null, smoke: Particles | null = null, boostOn = false;
const boostHeld = () => !!(S.keys.ShiftLeft || S.keys.ShiftRight || S.keys.KeyN || S.boostTouch);
const listeners = { near: [] as ((c: CaseLike | null) => void)[], visit: [] as ((d: any) => void)[], area: [] as ((h: Hood | null) => void)[], collect: [] as ((id: number) => void)[], car: [] as ((state: 'in' | 'out' | 'blocked') => void)[], stunt: [] as ((l: Landing) => void)[] };
const frameHooks: ((dt: number) => void)[] = [];
const citizens: Record<string, Citizen> = {};
const visited = new Set<string>();
let R: Renderer, phys: Physics, rig: CameraRig, city: City, player: Char; let lib: PeopleLib | null = null;
let nearCase: CaseLike | null = null;
const audio = new Audio();
const radio = new Radio(() => (audio.ctx && audio.enabled ? { ctx: audio.ctx, master: audio.master } : null));
/** Street-event people (v0.25), animated here; the app decides what they want. */
const streeters: { h: Char; m: THREE.Group }[] = [];
const prevFeet = new THREE.Vector3(), curFeet = new THREE.Vector3(), viewFeet = new THREE.Vector3();
let vel = new THREE.Vector2(), playerYaw = Math.PI, prevYaw = Math.PI, stepT = 0, acc = 0, last = 0, clockT = 0, frameMs = 0, fps = 60, fpsAcc = 0, fpsN = 0;
let crowdVAT: Crowd | null = null;
let crowd: { h: Char | null; i: number; yaw: number; rd: any; s: number; side: number; v: number; len: number; dir: number; dodge: number; x: number; z: number; arc?: number }[] = [];
let extras: Char[] = []; let queue: Char[] = [];
/** Traffic: each vehicle drives one road, keeping left; `off` is its lateral offset from the road centre. */
let traffic = new Traffic(); let carData = traffic.cars;
/** The model the player chose, if a case citizen also wears it (that citizen then uses a standard character). */
let takenModel = '', playerChoice = 'analyst';
/** Furniture: the Bureau office (walk-in) and the plaza's café terraces. */
let furnKit: FurnitureKit | null = null, office: Interior | null = null, indoors = false, nearDoor: 'enter' | 'exit' | null = null, outdoorDist = 10; const extraSeats: any[][] = [], extraStand: [number, number, number, State][] = [];
let texKits: { suburban?: TexKit | null; industrial?: TexKit | null; roads?: TexKit | null } = {};
let vlib: VehicleLib | null = null, fleet: Fleet, citykit: CityKit | null = null, natureKit: NatureKit | null = null, citizenLib: CitizenLib | null = null;
/** Drivable vehicles. */
let garage: Garage; let carNear = false, exiting = false, lastLook = -9, walkDist = 10, throttleIn = 0; const obstacles: Obstacle[] = [];
let confetti: THREE.InstancedMesh, confettiP: { p: THREE.Vector3; v: THREE.Vector3; r: THREE.Euler; life: number }[] = [];
let field: FieldWork | null = null; let race: Race | null = null; let missions: Missions | null = null, missionShot = false;
/** City emergencies (emergency.ts): storm weather, a blackout, a flood over the east end of Harbour Road. */
let weather: Weather | null = null, flood: Flood | null = null, blackout = false; let jobs: Jobs | null = null, graph: RoadGraph | null = null, frameHit = 0, pursuit: Pursuit | null = null, tune = 1; let surf: SurfPark | null = null; const upV = new THREE.Vector3(0, 1, 0), leanQ = new THREE.Quaternion(), yawQ = new THREE.Quaternion();
let beam: THREE.Mesh, objectiveId: string | null = null, beacons: THREE.InstancedMesh, rings: THREE.InstancedMesh;
let shadowTex: THREE.Texture;
/** Soft occlusion under everybody's feet (motion.ts); player lean into turns (radians, smoothed). */
let contact: ContactShadows | null = null, lean = 0; const gazes = new Map<string, Gaze>(), gazeV = new THREE.Vector3();
const tmpM = new THREE.Matrix4(), tmpQ = new THREE.Quaternion(), tmpV = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), ONE = new THREE.Vector3(1, 1, 1);

/* ---------------- setup ---------------- */
async function prepare() {
  const people = loadPeople(document.baseURI).then(async (l) => { lib = l; await loadWorkAnims(document.baseURI, l).catch((e) => console.warn('workanims.glb did not load; no work animations.', e)); return loadCitizens(document.baseURI, l).then((c) => { citizenLib = c; }).catch((e) => console.warn('citizens.glb did not load; case citizens use the standard characters.', e)); }).catch((e) => console.warn('people.glb did not load; using code-built characters.', e));
  const vehicles = loadVehicles(document.baseURI).then((l) => { vlib = l; }).catch((e) => console.warn('vehicles.glb did not load; using code-built cars.', e));
  const kit = loadCityKit(document.baseURI).then((k) => { citykit = k; }).catch((e) => console.warn('citykit.glb did not load; using code-built buildings only.', e));
  const furn = loadFurniture(document.baseURI).then((k) => { furnKit = k; }).catch((e) => console.warn('furniture.glb did not load; no office interior or terraces.', e));
  const nat = loadNature(document.baseURI).then((k) => { natureKit = k; }).catch((e) => console.warn('nature.glb did not load; using code-built trees.', e));
  // v0.12: textured Kenney kits for Westbrook's houses, Harbour Works and street props (each optional)
  const tk = Promise.all((['suburban', 'industrial', 'roadkit'] as const).map((n) => loadTexKit(document.baseURI, n).then((k) => { texKits[n === 'roadkit' ? 'roads' : n] = k; }).catch((e) => console.warn(n + '.glb did not load.', e))));
  await Promise.all([Physics.load(), people, vehicles, kit, furn, nat, tk]);
}
/** Random passer-by: the real model when available. */
function passerBy(r: any, over: any = {}): Char { return lib ? new Person(lib, randomPersonLook(r.u, over)) : new Humanoid(randomLook(r.u), shadowTex); }
/** The original Bureau analyst. */
const PLAYER_LOOK = { gender: 'm' as const, skin: 0xd29f7c, hair: ['SimpleParted'], hairColor: 0x2b1d14, top: 'long' as const, topColor: 0x24365a, shirt: 0xf2f2f2, badge: true, bottom: 'trousers' as const, bottomColor: 0x2b3446, shoeColor: 0x1d1d1d, height: 1 };
const CITIZEN_GENDER: Record<string, Gender> = { bank: 'f', claw: 'm', boot: 'f', rent: 'm', camera: 'f', docks: 'm', gauss: 'f', market: 'f' };

function init(canvas: HTMLCanvasElement, cases: CaseLike[]) {
  R = new Renderer(canvas, S.quality);
  const r = DS.rng(20261128);
  city = buildCity(R.scene, r, citykit, natureKit, texKits);
  phys = new Physics(); phys.addGround(); phys.addBoxes(city.colliders);
  phys.addPlayer(-4, 14);
  rig = new CameraRig(R.camera, phys);
  // blob shadows only where the shadow map is off (low quality); otherwise they would cost a draw call each
  shadowTex = S.quality === 'low' ? TX.radial('rgba(0,0,0,0.6)', 'rgba(0,0,0,0)') : (undefined as any);
  player = lib
    ? new Person(lib, PLAYER_LOOK, { eyes: true })
    : new Humanoid({ skin: 0xc99a78, hair: 0x2b2118, top: 0xe8e4da, jacket: 0x24365a, legs: 0x2b3446, shoes: 0x1d1d1d, hairStyle: 'short', build: 'a', badge: true, height: 1.0 }, shadowTex);
  R.scene.add(player.root);
  phys.feet(curFeet); prevFeet.copy(curFeet);
  if (furnKit) {
    office = buildOffice(furnKit); R.scene.add(office.group); phys.addBoxes(office.colliders);
    // three café terraces round the plaza (not on the Bureau tower's side), along the circle
    const t = buildTerraces(furnKit, [Math.PI / 4, (3 * Math.PI) / 4, (5 * Math.PI) / 4].map((a) => [17.5 * Math.cos(a), 17.5 * Math.sin(a), -(a + Math.PI / 2)] as [number, number, number]));
    R.scene.add(t.group); phys.addBoxes(t.colliders);
    // seats as [x, z, yaw, y] like the benches
    for (const [x, z, y, yaw, clip] of [...t.seats, ...office.seats]) extraSeats.push([x, z, yaw, y, clip]);
    extraStand.push(...office.standing);
  }
  buildCitizens(cases, r);
  buildCrowd(r);
  buildCars(r);
  surf = new SurfPark(R.scene); surf.sfx = { ping: () => audio.ping(), collect: () => audio.collect(), fanfare: () => audio.fanfare(), click: () => audio.click() };
  buildFx();
  bindInput(canvas);
  addEventListener('resize', () => R.resize());
  R.resize();
  requestAnimationFrame((t) => { last = t; loop(t); });
}

function buildCitizens(cases: CaseLike[], r: any) {
  const dc: Record<number, number> = { 1: 0x3fd69a, 2: 0xffc531, 3: 0xff6f61 };
  // beacons and ground rings: two instanced draws for all citizens
  beacons = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.42), new THREE.MeshBasicMaterial({ color: 0xffffff }), cases.length);
  rings = new THREE.InstancedMesh(new THREE.RingGeometry(1.25, 1.5, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6, depthWrite: false }), cases.length);
  beacons.frustumCulled = rings.frustumCulled = false; R.scene.add(beacons, rings);
  for (const c of cases) {
    const [px, pz] = CITIZEN_SPOTS[c.id] || city.citizenSpot(c.district, c.spot); const d = DISTRICTS.find((q) => q.id === c.district)!;
    const look: Look = { ...randomLook(r.u), top: c.coat ?? 0x3a6ea5, skin: c.skin ?? 0xd9b08c, height: 1.02 };
    const model = citizenLib?.[CITIZEN_MODELS[c.id]];
    // the standard look is always drawn from the seed (so the city stays the same) and kept, in case the player takes this citizen's model
    const pLook = lib ? randomPersonLook(r.u, { gender: CITIZEN_GENDER[c.id] ?? 'm', topColor: c.coat ?? 0x3a6ea5, skin: c.skin ?? 0xd9b08c, top: 'long', bottom: 'trousers', height: 1.0 }) : null;
    const standard = (): Char => (lib && pLook ? new Person(lib, pLook, { eyes: true }) : new Humanoid(look, shadowTex));
    const h: Char = model && CITIZEN_MODELS[c.id] !== takenModel ? new MixamoPerson(model) : standard(); h.root.position.set(px, 0, pz); h.root.rotation.y = Math.atan2(d.x - px, d.z - pz); R.scene.add(h.root);
    const idx = Object.keys(citizens).length; beacons.setColorAt(idx, new THREE.Color(dc[c.difficulty])); rings.setColorAt(idx, new THREE.Color(dc[c.difficulty]));
    phys.addBoxes([{ x0: px - 0.45, x1: px + 0.45, z0: pz - 0.45, z1: pz + 0.45, h: 2 }]);
    // while nobody is near, some citizens take a phone call, the rest wait
    citizens[c.id] = { group: h.root, pos: [px, pz], c, h, idx, waved: false, waveT: 0, solved: false, show: true, standard, waiting: idx % 2 === 0 ? 'phone' : 'idle', met: false, shakeT: 0, clapT: 0 };
  }
}
function buildCrowd(r: any) {
  crowd.forEach((c) => c.h && R.scene.remove(c.h.root)); crowd = [];
  const roads = [...ROADS_H.map((rd) => ({ h: 1, r: rd })), ...ROADS_V.map((rd) => ({ h: 0, r: rd }))];
  const n = PRESETS[S.quality].crowd, speeds = Array.from({ length: n }, () => r.uniform(1.15, 1.55));
  // with the real models, walkers are drawn by the baked-animation crowd (4 draw calls for everyone)
  // the bank queue (idle) and the chatting pairs (talk) join the same baked crowd
  // people sitting on some of the benches (the baked crowd only: the code-built people have no sitting pose)
  const sitters = lib ? [...city.benches.filter((_, k) => k % 3 === 1).slice(0, Math.round(n * 0.6)), ...extraSeats] : [];
  const seatClip = (s: any[]): State => (s[4] as State) ?? 'sit';
  // people standing about: on the phone round the plaza, and chatting by the office's coffee machine
  const standers: [number, number, number, State][] = lib ? [[8.5, 19.5, 2.6, 'phone'], [-19.5, -6, 1.2, 'phone'], [21, -24, -0.7, 'phone'], ...extraStand] : [];
  const QUEUE = 5, SPOTS: [number, number, number][] = [[-7, 16, 0.6], [-5.6, 17.2, -2.4], [16, 8, 2.2], [17.2, 9.4, -0.9], [-52, -38, 0.4], [-51, -36.8, -2.6], [44, 40, 1], [45.2, 41.2, -2.1]];
  if (lib) {
    crowdVAT?.meshes.forEach((m) => m && R.scene.remove(m));
    crowdVAT = new Crowd(lib, R.scene, [...speeds.map((v) => ({ clip: 'walk' as const, speed: v })), ...Array.from({ length: QUEUE }, () => ({ clip: 'idle' as const })), ...SPOTS.map(() => ({ clip: 'talk' as const })), ...sitters.map((s) => ({ clip: seatClip(s) })), ...standers.map((s) => ({ clip: s[3] }))], r.u);
  }
  for (let i = 0; i < n; i++) {
    const rd = r.pick(roads), len = rd.h ? rd.r.x1 - rd.r.x0 : rd.r.z1 - rd.r.z0, h = lib ? null : passerBy(r);
    const v = speeds[i]; if (h) { h.set('walk', 0, v / 1.4); R.scene.add(h.root); }
    crowd.push({ h, i, yaw: 0, rd, s: r.uniform(4, len - 4), side: r.pick([-1, 1]) * (ROAD_W / 2 + SIDEWALK * r.uniform(0.35, 0.65)), v, len, dir: r.pick([-1, 1]), dodge: 0, x: 0, z: 0 });
  }
  if (!queue.length) {
    for (let i = 0; i < QUEUE; i++) { const h = lib ? new CrowdHandle(n + i, 'idle') : passerBy(r); h.root.position.set(-73.4 - i * 1.0, 0.14, -54.85 + (i % 2) * 0.15); h.root.rotation.y = Math.PI / 2; R.scene.add(h.root); queue.push(h); }
    standers.forEach(([x, z, ry, clip], k) => { const h = new CrowdHandle(n + QUEUE + SPOTS.length + sitters.length + k, clip); h.root.position.set(x, x > 300 ? 0 : 0.14, z); h.root.rotation.y = ry; R.scene.add(h.root); extras.push(h); });
    sitters.forEach((s, k) => { const [x, z, ry, y] = s as number[]; const h = new CrowdHandle(n + QUEUE + SPOTS.length + k, seatClip(s)); h.root.position.set(x - Math.sin(ry) * 0.06, y, z - Math.cos(ry) * 0.06); h.root.rotation.y = ry; R.scene.add(h.root); extras.push(h); });
    SPOTS.forEach(([x, z, ry], k) => { const h = lib ? new CrowdHandle(n + QUEUE + k, 'talk') : passerBy(r); h.root.position.set(x, 0, z); h.root.rotation.y = ry; h.set('talk', 0, 0.8 + r.u() * 0.4); h.mixer.update(r.u() * 3); R.scene.add(h.root); extras.push(h); });
  }
}
function buildCars(r: any) {
  const roads = [...ROADS_H.map((rd) => ({ h: 1, r: rd })), ...ROADS_V.map((rd) => ({ h: 0, r: rd }))];
  // traffic mix: mostly cars, a few buses and the odd emergency vehicle
  const mix: Kind[] = ['sedan', 'taxi', 'suv', 'wagon', 'bus', 'pickup', 'taxi', 'minivan', 'suv', 'schoolbus', 'sports', 'taxi', 'coupe', 'police', 'suv', 'decker', 'pickup', 'ambulance', 'sedan', 'taxi', 'semi', 'wagon', 'pickup', 'sports', 'minivan', 'bus', 'sedan', 'coupe', 'taxi', 'sedan', 'suv', 'semi', 'wagon', 'decker', 'sedan', 'minivan'];
  // v0.18: more traffic for the bigger city
  const kinds = mix.slice(0, S.quality === 'low' ? 16 : 36);
  kinds.forEach((kind, slot) => {
    const rd = r.pick(roads), len = rd.h ? rd.r.x1 - rd.r.x0 : rd.r.z1 - rd.r.z0, sp = SPECS[kind], vmax = r.uniform(7, 10.5) * (sp.heavy ? 0.8 : 1), dir = r.pick([-1, 1]);
    traffic.add({ kind, slot, rd, s: r.uniform(0, len), dir, vmax, len, w: sp.w, l: sp.l, h: sp.h, heavy: !!sp.heavy });
  });
  fleet = new Fleet(R.scene, vlib ?? proceduralVehicles(), [...kinds, ...CAR_SPOTS.map((c) => c.kind)]);
  garage = new Garage(R.scene, phys, fleet, kinds.length);
  fleet.lit = (slot) => slot < kinds.length || garage.driving?.slot === slot;
  garage.beamPool = S.quality === 'low'; skids = new Skids(R.scene); nightLights = new NightLights(R.scene, city.lampHeads, S.quality === 'high' ? 5 : 3); nightLights.enable(S.quality !== 'low');
  sparks = new Particles(R.scene, 600, true); smoke = new Particles(R.scene, 360, false);
  weather = new Weather(R.scene); weather.onFlash = () => { if (!S.reduceMotion) R.flash = 0.7; }; weather.onThunder = (d) => audio.thunder(d);
  flood = new Flood(R.scene, 150, 236, -134, -98);
  buildRamps();
  race = new Race({
    scene: R.scene, place: (x, z, yaw) => { garage.teleport(x, z, yaw); repairCar(); }, // the pit crew puts dents right before every race
    traffic: () => carData.map((c) => ({ x: c.x, z: c.z, fx: c.fx, fz: c.fz, w: c.w, l: c.l, v: c.v })),
    ghostSource: (kind) => { const m = fleet.meshes.find((q) => q.name === 'vehicle|' + kind); return m ? { geo: m.geometry, mat: m.material as THREE.Material } : null; },
    sfx: { click: () => audio.click(), ping: () => audio.ping(), collect: () => audio.collect(), fanfare: () => audio.fanfare() },
  });
  // the street graph for the GPS and the jobs: an edge counts only if a car-sized ball can roll along it (the plaza blocks)
  const jr = DS.rng(Math.floor(Math.random() * 1e9));
  jobs = new Jobs({
    scene: R.scene, get graph() { return roadGraph(); },
    person: (x, z, yaw) => { const h = passerBy(jr); h.root.position.set(x, 0.14, z); h.root.rotation.y = yaw; R.scene.add(h.root); return h as any; },
    drop: (p) => { p.root.removeFromParent(); },
    sfx: { click: () => audio.click(), ping: () => audio.ping(), collect: () => audio.collect(), fanfare: () => audio.fanfare(), cash: () => audio.cash(), door: () => audio.carDoor() },
    // the game clock: sunrise (t = 0) at 06:00, sunset (t = 0.72) at 20:00
    day: () => (R.t < 0.72 ? 6 + (R.t / 0.72) * 14 : 20 + ((R.t - 0.72) / 0.28) * 10) / 24,
  }, Math.floor(Math.random() * 1e9));
  missions = new Missions({
    scene: R.scene, get graph() { return roadGraph(); },
    traffic: () => carData.map((c) => ({ x: c.x, z: c.z, fx: c.fx, fz: c.fz, w: c.w, l: c.l, v: c.v })),
    src: (kind) => { const m = fleet.meshes.find((q) => q.name === 'vehicle|' + kind); return m ? { geo: m.geometry, mat: m.material as THREE.Material } : null; },
    marker: (x, z, color) => { const m = marker(color, ''); m.position.set(x, 0.02, z); m.visible = true; R.scene.add(m); return m; },
    shot: (sh) => { if (sh) { const f = new THREE.Vector3(...sh.from), t = new THREE.Vector3(...sh.to); rig.play(() => f, () => t, 1.1, true); missionShot = true; } else if (missionShot) { missionShot = false; rig.release(0.9); } },
    sfx: { click: () => audio.click(), ping: () => audio.ping(), collect: () => audio.collect(), fanfare: () => audio.fanfare() },
  });
  pursuit = new Pursuit({
    scene: R.scene, get graph() { return roadGraph(); },
    traffic: () => carData.map((c) => ({ x: c.x, z: c.z, fx: c.fx, fz: c.fz, w: c.w, l: c.l, v: c.v })),
    src: (kind) => { const m = fleet.meshes.find((q) => q.name === 'vehicle|' + kind); return m ? { geo: m.geometry, mat: m.material as THREE.Material } : null; },
    sfx: { click: () => audio.click(), ping: () => audio.ping(), collect: () => audio.collect(), fanfare: () => audio.fanfare(), flash: () => audio.flash() },
  }, Math.floor(Math.random() * 1e9));
}
/** The street graph for the GPS and the jobs, built on first use (the city's colliders must be in place): an edge
 *  counts only if a car-sized ball can roll along it, so the plaza's sculpture blocks the way through the middle. */
function roadGraph(): RoadGraph {
  return (graph ??= new RoadGraph(ROADS_H, ROADS_V, ([ax, az], [bx, bz]) => { const len = Math.hypot(bx - ax, bz - az), dir = new THREE.Vector3((bx - ax) / len, 0, (bz - az) / len); return phys.sphereCast(new THREE.Vector3(ax, 0.9, az), dir, len, undefined as any) < len - 0.5; }));
}
let skids: Skids | null = null, nightLights: NightLights | null = null;
const C_SPARK = new THREE.Color(1, 0.62, 0.18), C_SMOKE = new THREE.Color(0.82, 0.83, 0.86), C_FLAME = new THREE.Color(0.35, 0.55, 1), C_FLAME2 = new THREE.Color(1, 0.55, 0.2);
const C_GLASS = new THREE.Color(0.75, 0.9, 1), C_DARK = new THREE.Color(0.1, 0.1, 0.11), C_GREY = new THREE.Color(0.5, 0.5, 0.52);
/** Sparks, broken glass and dust where two things hit each other. */
function crashFx(x: number, z: number, v: number) {
  if (!sparks || !smoke || S.reduceMotion || v < 4) return;
  for (let i = 0, n = Math.min(60, Math.round(v * 3.5)); i < n; i++) { const a = Math.random() * Math.PI * 2, sp = 2 + Math.random() * (3 + v * 0.35); sparks.emit(x, 0.4 + Math.random() * 0.5, z, Math.cos(a) * sp, 1.5 + Math.random() * 4.5, Math.sin(a) * sp, 0.35 + Math.random() * 0.5, 0.08 + Math.random() * 0.06, C_SPARK, 1, -0.5, 9.8); }
  if (v > 7) for (let i = 0; i < 22; i++) { const a = Math.random() * Math.PI * 2, sp = 1 + Math.random() * 5; sparks.emit(x, 0.7 + Math.random() * 0.4, z, Math.cos(a) * sp, 1 + Math.random() * 3, Math.sin(a) * sp, 0.9 + Math.random() * 0.8, 0.05, C_GLASS, 0.7, 0, 9.8); }
  for (let i = 0; i < 8; i++) smoke.emit(x + (Math.random() - 0.5), 0.5, z + (Math.random() - 0.5), (Math.random() - 0.5) * 2, 0.8, (Math.random() - 0.5) * 2, 1.4, 1.0, C_SMOKE, 0.4, 2.5);
}
let steamT = 0;
/** Turn this frame's hits on the driven car into dents, sparks and alarms, and let badly hurt engines smoke. */
function damageFx(dt: number) {
  const c = garage.driving;
  for (const h of garage.impacts) {
    if (c) fleet.damage.hit(c.slot, h.u, h.w, severity(h.v) / Math.sqrt(c.spec.heavy ? 2.2 : 1));
    crashFx(h.x, h.z, h.v); if (h.v > 5) audio.crash(h.v);
    if (h.parked) { fleet.damage.hit(h.parked.slot, h.pu!, h.pw!, severity(h.v)); alarms.set(h.parked.slot, 7); }
  }
  garage.impacts.length = 0;
  steamT -= dt; if (steamT > 0 || !smoke || S.reduceMotion) return; steamT = 0.09;
  const puff = (slot: number, x: number, z: number, yaw: number, l: number, h: number, vx: number, vz: number) => {
    const f = fleet.damage.front(slot); if (f < 0.5 || Math.hypot(x - viewFeet.x, z - viewFeet.z) > 60) return; const bad = f > 0.85, q = (Math.random() - 0.5) * 0.7;
    smoke!.emit(x + Math.sin(yaw) * l * 0.36 + Math.cos(yaw) * q, h * 0.68, z + Math.cos(yaw) * l * 0.36 - Math.sin(yaw) * q, vx * 0.35 + (Math.random() - 0.5) * 0.4, 1.3 + Math.random() * 0.7, vz * 0.35 + (Math.random() - 0.5) * 0.4, 1.5 + f, 0.35 + 0.3 * f, bad ? C_DARK : C_GREY, bad ? 0.5 : 0.2 + 0.3 * (f - 0.5), 3);
  };
  for (const g of garage.cars) puff(g.slot, g.view.x, g.view.z, g.viewYaw, g.spec.l, g.spec.h, Math.sin(g.yaw) * g.v, Math.cos(g.yaw) * g.v);
  for (const t of carData) puff(t.slot, t.x, t.z, t.yaw, t.l, SPECS[t.kind as Kind].h, t.fx * t.v, t.fz * t.v);
}
/** Particles and camera for the driving thrills: sparks on a crash, smoke from a drift, flame from nitro; screen
 *  shake on impacts and landings; the field of view widens with speed and more with nitro. */
function thrillFx(dt: number, hit: number) {
  const c = garage.driving;
  if (sparks && smoke && c && !S.reduceMotion) {
    const fx = Math.sin(c.yaw + c.slip), fz = Math.cos(c.yaw + c.slip), rx = fz, rz = -fx, p = c.pos;
    if (c.drifting && Math.abs(c.v) > 6) for (const side of [-1, 1]) { const x = p.x - fx * (c.hz - 0.7) + rx * side * (c.hx - 0.25), z = p.z - fz * (c.hz - 0.7) + rz * side * (c.hx - 0.25); smoke.emit(x, 0.25, z, (Math.random() - 0.5) * 1.2, 0.5 + Math.random() * 0.6, (Math.random() - 0.5) * 1.2, 1.3 + Math.random() * 0.5, 0.7, C_SMOKE, 0.38, 3.2); }
    if (c.boosting) for (let i = 0; i < 4; i++) { const x = p.x - fx * (c.hz + 0.1), z = p.z - fz * (c.hz + 0.1); sparks.emit(x + rx * (Math.random() - 0.5) * 0.5, 0.45, z + rz * (Math.random() - 0.5) * 0.5, -fx * (6 + Math.random() * 4), (Math.random() - 0.3), -fz * (6 + Math.random() * 4), 0.12 + Math.random() * 0.1, 0.42, i % 2 ? C_FLAME : C_FLAME2, 0.9, -0.6); }
  }
  if (skids) {
    if (!c) skids.lay([[0, 0], [0, 0]], 1, 0, 0);
    else { const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw), back = c.hz * 0.58, half = c.hx - 0.2, locked = !!S.keys.Space && Math.abs(c.v) > 4, on = c.air > 0.02 ? 0 : c.drifting || Math.abs(c.side) > 1.6 ? 1 : locked ? 0.7 : 0;
      skids.lay([-1, 1].map((sd) => [c.pos.x - fx * back - fz * sd * half, c.pos.z - fz * back + fx * sd * half] as [number, number]), -fz, fx, on); }
  }
  if (hit > 3) rig.addTrauma(Math.min(0.9, hit / 16));
  rig.fovExtra = c && !S.reduceMotion ? Math.min(1.3, Math.abs(c.v) / c.spec.vmax) * 6 + (c.boosting ? 10 : 0) : 0;
  const k = R.renderer.domElement.height / (2 * Math.tan(THREE.MathUtils.degToRad(R.camera.fov / 2)));
  for (const P of [sparks, smoke]) if (P) { (P.points.material as THREE.ShaderMaterial).uniforms.uScale.value = k; P.update(dt); }
  audio.tyres(c && c.drifting ? Math.min(1, Math.abs(c.v) / 15) : 0, c && c.boosting ? 1 : 0);
}
/** Stunt ramps (v0.25): yellow-and-black wedges in the lane on long straights. Hit one fast and fly. */
export const RAMPS: Ramp[] = [
  { x: -30, z: -177.6, yaw: Math.PI / 2, len: 7, w: 3.4, h: 1.4 }, { x: -238.4, z: -20, yaw: 0, len: 7, w: 3.4, h: 1.4 },
  { x: 160, z: 51.6, yaw: -Math.PI / 2, len: 7, w: 3.4, h: 1.5 }, { x: 198.4, z: -40, yaw: Math.PI, len: 7, w: 3.4, h: 1.4 },
  { x: -210, z: -117.6, yaw: Math.PI / 2, len: 8, w: 3.4, h: 1.8 }, { x: 1.6, z: 150, yaw: 0, len: 7, w: 3.4, h: 1.4 },
];
function buildRamps() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64; const g = c.getContext('2d')!;
  g.fillStyle = '#ffc531'; g.fillRect(0, 0, 256, 64); g.fillStyle = '#16181d'; for (let i = -1; i < 9; i++) { g.beginPath(); g.moveTo(i * 32, 64); g.lineTo(i * 32 + 16, 64); g.lineTo(i * 32 + 48, 0); g.lineTo(i * 32 + 32, 0); g.closePath(); g.fill(); }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6, metalness: 0.1 });
  for (const r of RAMPS) {
    const sh = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(r.len, 0), new THREE.Vector2(r.len, r.h)]);
    const geo = new THREE.ExtrudeGeometry(sh, { depth: r.w, bevelEnabled: false }).translate(0, 0, -r.w / 2).rotateY(-Math.PI / 2);
    const m = new THREE.Mesh(geo, mat); m.position.set(r.x, 0.01, r.z); m.rotation.y = r.yaw; m.castShadow = true; m.receiveShadow = true; R.scene.add(m);
  }
  garage.ramps = RAMPS; garage.onLand = (l) => { audio.bump(6); rig.addTrauma(0.45); if (l.dist > 6) thrills.add({ kind: 'air', pts: Math.round(l.dist * 25), label: `Air: ${l.dist.toFixed(0)} m` }); listeners.stunt.forEach((f) => f(l)); }; garage.onLaunch = () => audio.click();
}
function buildFx() {
  confetti = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.16, 0.26), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), 160); confetti.frustumCulled = false; confetti.count = 0;
  const col = new THREE.Color(), pal = [0xffc531, 0x56b4e9, 0x3fd69a, 0xff6f61, 0xcc79a7, 0xffffff]; for (let i = 0; i < 160; i++) confetti.setColorAt(i, col.set(pal[i % pal.length])); R.scene.add(confetti);
  for (let i = 0; i < 160; i++) confettiP.push({ p: new THREE.Vector3(), v: new THREE.Vector3(), r: new THREE.Euler(), life: 0 });
  beam = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.9, 60, 18, 1, true), new THREE.MeshBasicMaterial({ color: 0xffc531, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
  beam.visible = false; R.scene.add(beam);
}
function burst(x: number, y: number, z: number) {
  confetti.count = 160; for (const c of confettiP) { c.p.set(x, y, z); c.v.set((Math.random() - 0.5) * 7, 6 + Math.random() * 6, (Math.random() - 0.5) * 7); c.r.set(Math.random() * 6, Math.random() * 6, 0); c.life = 2.5 + Math.random(); }
}

/* ---------------- input ---------------- */
function bindInput(canvas: HTMLCanvasElement) {
  const typing = (e: Event) => (e.target as HTMLElement)?.matches?.('input, textarea, select');
  addEventListener('keydown', (e) => { if (typing(e)) return; S.keys[e.code] = true; audio.unlock(); if (e.code === 'F3') { S.perf = !S.perf; e.preventDefault(); } if (e.code === 'Space' && !S.paused) e.preventDefault(); if (e.code === 'KeyH' && garage?.driving && !S.paused && !e.repeat) honk(); });
  addEventListener('keyup', (e) => { S.keys[e.code] = false; });
  addEventListener('blur', () => { S.keys = {}; });
  addEventListener('pointerdown', () => audio.unlock(), { once: false });
  let drag: { x: number; y: number; id: number } | null = null;
  canvas.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, id: e.pointerId }; canvas.setPointerCapture(e.pointerId); canvas.focus(); });
  canvas.addEventListener('pointermove', (e) => { if (!drag || drag.id !== e.pointerId || rig.busy) return; lastLook = clockT; S.yaw -= (e.clientX - drag.x) * 0.0055; S.pitch = THREE.MathUtils.clamp(S.pitch + (e.clientY - drag.y) * 0.004, 0.05, 1.1); drag.x = e.clientX; drag.y = e.clientY; });
  canvas.addEventListener('pointerup', () => (drag = null)); canvas.addEventListener('pointercancel', () => (drag = null));
  canvas.addEventListener('wheel', (e) => { lastLook = clockT; rig.dist = THREE.MathUtils.clamp(rig.dist + e.deltaY * 0.01, 4, 20); e.preventDefault(); }, { passive: false });
  const joy = document.getElementById('joy'); const knob = joy?.querySelector('i') as HTMLElement | null; let jid: number | null = null;
  if (joy && knob) {
    const mv = (e: PointerEvent) => { const b = joy.getBoundingClientRect(); let dx = e.clientX - (b.left + b.width / 2), dy = e.clientY - (b.top + b.height / 2); const m = Math.hypot(dx, dy), lim = 44; if (m > lim) { dx *= lim / m; dy *= lim / m; } knob.style.transform = `translate(${dx}px, ${dy}px)`; S.joy = [dx / lim, dy / lim]; };
    joy.addEventListener('pointerdown', (e) => { jid = e.pointerId; joy.setPointerCapture(jid); mv(e); audio.unlock(); });
    joy.addEventListener('pointermove', (e) => { if (e.pointerId === jid) mv(e); });
    const end = () => { jid = null; S.joy = [0, 0]; knob.style.transform = ''; }; joy.addEventListener('pointerup', end); joy.addEventListener('pointercancel', end);
  }
}

/* ---------------- simulation ---------------- */
const FIXED = 1 / 60;
function stepPlayer(dt: number) {
  const k = S.keys; let fx = 0, fz = 0;
  const locked = S.paused || rig.busy;
  if (!locked) {
    if (k.KeyW || k.ArrowUp) fz -= 1; if (k.KeyS || k.ArrowDown) fz += 1; if (k.KeyA) fx -= 1; if (k.KeyD) fx += 1;
    if (k.ArrowLeft) S.yaw += dt * 1.9; if (k.ArrowRight) S.yaw -= dt * 1.9;
    fx += S.joy[0]; fz += S.joy[1];
  }
  const m = Math.min(1, Math.hypot(fx, fz)); const sprint = !!(k.ShiftLeft || k.ShiftRight);
  const speed = m < 0.05 ? 0 : (m < 0.6 && (S.joy[0] || S.joy[1]) ? 2.2 : sprint ? 8.2 : 5.2) ;
  let wx = 0, wz = 0; if (m >= 0.05) { const sy = Math.sin(S.yaw), cy = Math.cos(S.yaw), nx = fx / Math.hypot(fx, fz), nz = fz / Math.hypot(fx, fz); wx = nx * cy + nz * sy; wz = -nx * sy + nz * cy; }
  const target = new THREE.Vector2(wx * speed, wz * speed); vel.lerp(target, 1 - Math.exp(-dt * (speed ? 10 : 14)));
  phys.step(vel.x * dt, vel.y * dt, !locked && !!k.Space, dt);
}
/** Horn; emergency vehicles switch their siren on and off instead. */
function honk() { const c = garage.driving!; if (c.spec.siren) { c.siren = !c.siren; audio.siren(c.siren); } else audio.horn(); }
/** One fixed step at the wheel: W/S or arrows for throttle and brake/reverse, A/D to steer, Space handbrake. */
function stepDrive(dt: number) {
  const k = S.keys, c = garage.driving!, locked = S.paused || rig.busy; let th = 0, st = 0;
  if (!locked) {
    if (k.KeyW || k.ArrowUp) th += 1; if (k.KeyS || k.ArrowDown) th -= 1; if (k.KeyA || k.ArrowLeft) st -= 1; if (k.KeyD || k.ArrowRight) st += 1;
    th -= S.joy[1]; st += S.joy[0];
  }
  let hb = !locked && !!k.Space;
  if (exiting) { th = Math.abs(c.v) > 0.8 ? -Math.sign(c.v) : 0; hb = true; st = 0; }
  if (race?.frozen) { th = 0; st = 0; hb = true; }
  th = THREE.MathUtils.clamp(th, -1, 1); st = THREE.MathUtils.clamp(st, -1, 1); throttleIn = th;
  garage.step(dt, { throttle: th, steer: st, handbrake: hb, boost: boostOn && !locked && !exiting && !race?.frozen }, obstacles);
  if (garage.hit > 0) { audio.bump(garage.hit); frameHit = Math.max(frameHit, garage.hit); }
}
/** Traffic and pedestrians near the driven car, for its collision checks. */
function gatherObstacles() {
  obstacles.length = 0; const p = garage.driving!.pos, near = (x: number, z: number) => Math.abs(x - p.x) < 20 && Math.abs(z - p.z) < 20;
  for (const c of carData) if (near(c.x, c.z)) { const e = c.l / 2 - c.w / 2, n = Math.max(1, Math.ceil(e / (c.w / 2))); const body: Movable = { vx: c.loose ? c.loose.vx : c.fx * c.v, vz: c.loose ? c.loose.vz : c.fz * c.v, mass: c.mass, struck: (x, z, dvx, dvz, closing) => { traffic.strike(c, x, z, dvx, dvz, trafficEnv); dentTraffic(c, x, z, closing); } };
    for (let k = -n; k <= n; k++) obstacles.push({ x: c.x + c.fx * (e * k) / n, z: c.z + c.fz * (e * k) / n, r: c.w / 2, body }); }
  for (const c of crowd) if (near(c.x, c.z)) obstacles.push({ x: c.x, z: c.z, r: 0.35, soft: true });
  if (race?.active) for (const o of race.obstacles()) if (near(o.x, o.z)) obstacles.push(o);
  if (pursuit) for (const o of pursuit.obstacles()) if (near(o.x, o.z)) obstacles.push(o);
  if (missions) for (const o of missions.obstacles()) if (near(o.x, o.z)) obstacles.push(o);
  for (const h of [...extras, ...queue]) { const q = h.root.position; if (h.root.visible && near(q.x, q.z)) obstacles.push({ x: q.x, z: q.z, r: 0.35, soft: true }); }
}
/** A new body for one of PLAYER_CHOICES (its model loaded on first use), or null if it cannot load. */
async function makeBody(id: string): Promise<Person | MixamoPerson | null> {
  const choice = PLAYER_CHOICES.find((c) => c.id === id); if (!choice || !lib) return null;
  if (!choice.model) return new Person(lib, PLAYER_LOOK, { eyes: true });
  let model: CitizenModel | undefined = citizenLib?.[choice.model];
  if (model) model = { ...model, root: cloneSkinned(model.root) };
  else { try { model = await loadCharacter(document.baseURI, choice.model, lib); } catch (e) { console.warn('character did not load', e); return null; } }
  return new MixamoPerson(model);
}
/** Dev: a portrait of a player choice in its idle pose, as a WebP data URL (scripts/dev/portraits.py saves them). */
async function portrait(id: string, w = 240, h = 300): Promise<string> {
  const b = await makeBody(id); if (!b) return '';
  b.set('idle', 0); b.update(1.3);
  const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }); r.setSize(w, h); r.setPixelRatio(1); r.toneMapping = THREE.ACESFilmicToneMapping; r.outputColorSpace = THREE.SRGBColorSpace;
  const sc = new THREE.Scene(); sc.environment = R.scene.environment; sc.add(new THREE.HemisphereLight(0xeef4ff, 0x5a6270, 2.4)); const key = new THREE.DirectionalLight(0xffffff, 3.2); key.position.set(1.5, 3, 3); sc.add(key, b.root);
  const cam = new THREE.PerspectiveCamera(24, w / h, 0.1, 50); cam.position.set(0.55, 1.15, 4.6); cam.lookAt(0, 0.92, 0);
  r.render(sc, cam); const url = r.domElement.toDataURL('image/webp', 0.86); r.dispose(); return url;
}
const deployed = new Map<string, Promise<boolean>>();
/** Whether a PLAYER_CHOICES character can load in this build, so the picker can hide the rest. */
function characterAvailable(id: string): Promise<boolean> {
  const choice = PLAYER_CHOICES.find((c) => c.id === id); if (!choice) return Promise.resolve(false);
  if (!choice.model || citizenLib?.[choice.model]) return Promise.resolve(true);
  let ok = deployed.get(choice.model); if (!ok) deployed.set(choice.model, ok = hasCharacter(document.baseURI, choice.model)); return ok;
}
/** Swap the player's body for a chosen character (PLAYER_CHOICES). */
async function setPlayerCharacter(id: string): Promise<boolean> {
  const choice = PLAYER_CHOICES.find((c) => c.id === id); if (!choice) return false;
  const body = await makeBody(id); if (!body) return false;
  const old = player; body.root.position.copy(old.root.position); body.root.rotation.copy(old.root.rotation); body.root.visible = old.root.visible;
  R.scene.remove(old.root); R.scene.add(body.root); player = body; playerChoice = id;
  // a case citizen wearing the same model switches to a standard character, and back when the player changes again
  const prevTaken = takenModel; takenModel = choice.model && Object.values(CITIZEN_MODELS).includes(choice.model) ? choice.model : '';
  for (const c of Object.values(citizens)) {
    const m = CITIZEN_MODELS[c.c.id]; if (!m || (m !== takenModel && m !== prevTaken)) continue;
    const next: Char = m === takenModel ? c.standard() : citizenLib?.[m] ? new MixamoPerson(citizenLib[m]) : c.standard();
    next.root.position.copy(c.h.root.position); next.root.rotation.copy(c.h.root.rotation); next.root.visible = c.h.root.visible;
    R.scene.remove(c.h.root); R.scene.add(next.root); c.h = next; c.group = next.root;
  }
  return true;
}
/** Through the Bureau's front door into its office, or back out to the plaza. */
function useDoor(): boolean {
  if (!office || !nearDoor || garage.driving || S.talking || rig.busy) return false;
  if (nearDoor === 'enter') {
    const [x, z] = office.entry; phys.teleport(x, z); outdoorDist = rig.dist; rig.dist = Math.min(rig.dist, 6); S.pitch = Math.max(S.pitch, 0.78); indoors = true;
  } else { phys.teleport(13, -3.6); rig.dist = outdoorDist; indoors = false; }
  playerYaw = 0; player.root.rotation.y = 0; S.yaw = Math.PI; vel.set(0, 0);
  phys.feet(curFeet); prevFeet.copy(curFeet); viewFeet.copy(curFeet); player.root.position.copy(curFeet); audio.door(); nearDoor = null; return true;
}
function enterCar(): boolean {
  if (garage.driving || S.paused || rig.busy || S.talking) return false;
  const c = garage.near(player.root.position); if (!c) return false;
  // engine tuning (bought at the tuning shop) applies to whatever you drive
  c.spec = { ...SPECS[c.kind], vmax: SPECS[c.kind].vmax * tune, acc: SPECS[c.kind].acc * tune };
  garage.enter(c); phys.collider.setEnabled(false); phys.camExclude = c.collider;
  player.root.visible = false; vel.set(0, 0); walkDist = rig.dist; rig.dist = THREE.MathUtils.clamp(c.spec.l + 4, Math.max(rig.dist, 8.5), 16);
  curFeet.copy(c.pos); prevFeet.copy(c.pos); lastLook = -9; exiting = false; carNear = false;
  audio.carDoor(); if (radio.index) radio.set(radio.index); listeners.car.forEach((f) => f('in')); return true;
}
/** Get out. At speed the car brakes first and the driver gets out once it stops. Returns 'blocked' if there is no room. */
function exitCar(force = false): boolean | 'blocked' {
  const c = garage.driving; if (!c) return false;
  if (!force && Math.abs(c.v) > 0.8) { exiting = true; return true; }
  const spot = garage.exitSpot(c); if (!spot && !force) { exiting = false; listeners.car.forEach((f) => f('blocked')); return 'blocked'; }
  exiting = false; garage.leave(); phys.collider.setEnabled(true); phys.camExclude = null;
  if (spot) { phys.teleport(spot.x, spot.z); phys.feet(curFeet); prevFeet.copy(curFeet); viewFeet.copy(curFeet); player.root.position.copy(curFeet); }
  playerYaw = c.yaw; player.root.rotation.y = playerYaw; player.root.visible = true; rig.dist = walkDist; vel.set(0, 0);
  audio.engine(false, 0, 0); audio.siren(false); audio.carDoor(); radio.stop(); listeners.car.forEach((f) => f('out')); return true;
}
/** The Surf Park (surf.ts): keys to the wish, the run at 100 ticks per second, the camera swinging round to the aim. */
function stepSurf(dt: number) {
  const k = S.keys, locked = S.paused || rig.busy, sp = surf!;
  let f = 0, s = 0;
  if (!locked) { if (k.KeyW || k.ArrowUp) f += 1; if (k.KeyS || k.ArrowDown) f -= 1; if (k.KeyA) s -= 1; if (k.KeyD) s += 1; s += S.joy[0]; f -= S.joy[1]; if (k.ArrowLeft) S.yaw += dt * 2.4; if (k.ArrowRight) S.yaw -= dt * 2.4; }
  sp.tick(dt, { f: THREE.MathUtils.clamp(f, -1, 1), s: Math.abs(s) < 0.3 ? 0 : Math.sign(s), jump: !locked && !!k.Space }, S.yaw);
  sp.feet(curFeet); prevFeet.copy(curFeet);
  // the camera follows the aim unless you have just looked around yourself
  if (sp.assist && !sp.s.grounded && clockT - lastLook > 0.5 && !rig.busy) { let d = sp.aimYaw - S.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); S.yaw += d * Math.min(1, dt * 5); S.pitch += (0.2 - S.pitch) * Math.min(1, dt * 2); }
  audio.wind(S.paused ? 0 : sp.s.speed());
}
function surfVisual(dt: number) {
  const sp = surf!; viewFeet.copy(curFeet); player.root.position.copy(viewFeet);
  const v = sp.s.v, h = Math.hypot(v.x, v.z); vel.set(v.x, v.z);
  if (h > 0.5) { const target = Math.atan2(v.x, v.z); let d = target - playerYaw; d = Math.atan2(Math.sin(d), Math.cos(d)); playerYaw += d * Math.min(1, dt * 10); }
  // lean into the ramp: tilt "up" part of the way towards the face's normal
  const n = sp.s.onRamp ? sp.contactNormal : null; leanQ.setFromUnitVectors(upV, n ? tmpV.set(n.x, n.y, n.z).lerp(upV, 0.55).normalize() : upV);
  yawQ.setFromAxisAngle(upV, playerYaw); player.root.quaternion.slerp(leanQ.multiply(yawQ), Math.min(1, dt * 8));
  const st = sp.s.grounded && h > 0.3 ? (h < 3 ? 'walk' : 'run') : 'idle';
  player.set(st as any, 0.22, st === 'run' ? THREE.MathUtils.clamp(h / 4.4, 0.9, 1.5) : 1); player.update(dt);
}
function updatePlayerVisual(dt: number, alpha: number) {
  if (surf?.active) { surfVisual(dt); return; }
  if (garage.driving) { viewFeet.copy(garage.driving.view); player.root.position.copy(viewFeet); return; }
  if (lean !== 0 && Math.abs(lean) < 1e-4) lean = 0;
  viewFeet.lerpVectors(prevFeet, curFeet, alpha);
  player.root.position.copy(viewFeet);
  const sp = vel.length();
  if (sp > 0.3) { const target = Math.atan2(vel.x, vel.y); let d = target - playerYaw; d = Math.atan2(Math.sin(d), Math.cos(d)); playerYaw += d * Math.min(1, dt * 12); }
  if (!S.talking) player.root.rotation.y = playerYaw;
  // lean into turns like a body balancing on a curve: tan(lean) = v·ω / g (centripetal over gravity), kept small
  const omega = dt > 0 ? THREE.MathUtils.clamp((playerYaw - prevYaw) / dt, -8, 8) : 0; prevYaw = playerYaw;
  const want = phys.grounded && !S.talking && !S.reduceMotion ? THREE.MathUtils.clamp(Math.atan((sp * omega) / 9.81), -0.16, 0.16) : 0;
  lean += (want - lean) * Math.min(1, dt * 8); player.root.rotation.z = -lean;
  const st = !phys.grounded ? 'run' : sp < 0.3 ? 'idle' : sp < 3 ? 'walk' : 'run';
  // playback speed keeps the feet planted: each cycle covers gait.walk / gait.run metres per second at speed 1
  const gait = (player as Person).gait ?? { walk: 1.45, run: 4.4 }, ts = st === 'walk' ? sp / gait.walk : st === 'run' ? THREE.MathUtils.clamp(sp / gait.run, 0.9, 1.5) : 1;
  player.set(st as any, 0.22, ts);
  player.update(dt);
  // a footstep every half cycle
  if (st !== 'idle' && phys.grounded) { const half = ((player as any).actions?.[st]?.getClip().duration ?? (st === 'run' ? 0.66 : 1.05)) / 2; stepT -= (dt * ts) / half; if (stepT <= 0) { stepT += 1; audio.step(st === 'run'); } }
}
function updateCitizens(dt: number) {
  const p = player.root.position; let near: CaseLike | null = null, nd = 5.6;
  for (const c of Object.values(citizens)) {
    const d = Math.hypot(c.pos[0] - p.x, c.pos[1] - p.z), talking = S.talking === c.c.id;
    if (talking) { if (!c.met) { c.met = true; c.shakeT = 2.4; c.h.set('handshake', 0.3, 1); } else if (c.shakeT > 0) { c.shakeT -= dt; if (c.shakeT <= 0) c.h.set('talk', 0.4, 1); } else c.h.set('talk', 0.3, 1); }
    else if (c.clapT > 0) { c.clapT -= dt; if (c.clapT <= 0) c.h.set('idle', 0.4); }
    else if (!c.waved && d < 9 && !S.paused) { c.waved = true; c.waveT = 2.2; c.h.set('wave', 0.25, 1); }
    else if (c.waveT > 0) { c.waveT -= dt; if (c.waveT <= 0) c.h.set('idle', 0.4); }
    else if (d > 14) c.h.set(c.waiting, 0.5);
    else if (c.h.state === c.waiting && c.waiting !== 'idle') c.h.set('idle', 0.4);
    if (!talking) c.met = false;
    if (d > 26) c.waved = false;
    if (talking || d < 12) { const want = Math.atan2(p.x - c.pos[0], p.z - c.pos[1]); let dd = want - c.group.rotation.y; dd = Math.atan2(Math.sin(dd), Math.cos(dd)); if (talking || Math.abs(dd) > 1.3) c.group.rotation.y += dd * Math.min(1, dt * 3); }
    c.h.setLOD(d > 22); c.h.update(dt, d > 60 ? 3 : 1);
    // close by, they watch you; otherwise their eyes wander now and then (Eyes Alive-style glances, motion.ts)
    let g = gazes.get(c.c.id); if (!g) gazes.set(c.c.id, (g = new Gaze()));
    const glance = d < 14 || d > 60 ? null : g.update(dt, () => { const a = c.group.rotation.y + (Math.random() - 0.5) * 2.4, r = 4 + Math.random() * 10; return gazeV.set(c.pos[0] + Math.sin(a) * r, 1.2 + Math.random() * 1.4, c.pos[1] + Math.cos(a) * r); });
    c.h.lookAt(d < 14 ? tmpV.set(p.x, 1.6, p.z) : glance, dt);
    const vis = !talking, bs = vis ? (c.solved ? 0.6 : 1) : 0;
    tmpQ.setFromAxisAngle(UP, clockT * 1.4 + c.idx); tmpM.compose(tmpV.set(c.pos[0], 2.75 + (S.reduceMotion ? 0 : Math.sin(clockT * 2 + c.pos[0]) * 0.12), c.pos[1]), tmpQ, new THREE.Vector3(bs, bs, bs)); beacons.setMatrixAt(c.idx, tmpM);
    const rs = vis ? 1 + (S.reduceMotion ? 0 : Math.sin(clockT * 3 + c.idx) * 0.04) : 0; tmpM.compose(tmpV.set(c.pos[0], 0.07, c.pos[1]), tmpQ.identity(), new THREE.Vector3(rs, 1, rs)); rings.setMatrixAt(c.idx, tmpM);
    if (d < nd && !garage.driving) { nd = d; near = c.c; }
  }
  beacons.instanceMatrix.needsUpdate = rings.instanceMatrix.needsUpdate = true;
  if (field && field.near >= 0) near = null; // field work in reach takes the E key
  if (near !== nearCase) { nearCase = near; if (near) audio.talk(); listeners.near.forEach((f) => f(near)); }
}
function updateCrowd(dt: number) {
  const cam = R.camera.position, p = player.root.position;
  for (const c of crowd) {
    const ahead = c.rd.h ? [c.rd.r.x0 + c.s + c.dir * 1.5, c.rd.r.z + c.side] : [c.rd.r.x + c.side, c.rd.r.z0 + c.s + c.dir * 1.5];
    // step aside for the player on foot (towards the kerb), or away from the kerb when a driven vehicle comes close
    const drv = garage.driving, close = drv ? drv.distTo(ahead[0], ahead[1]) < 1.4 : Math.hypot(ahead[0] - p.x, ahead[1] - p.z) < 1.6;
    c.dodge += ((close ? 0.9 : 0) - c.dodge) * Math.min(1, dt * 4);
    // walk where the body faces: at the end of the block they slow and step round in a small arc instead of reversing on the spot
    const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw), along = c.rd.h ? fx : fz, across = c.rd.h ? fz : fx;
    c.s += c.v * along * dt; if ((c.dir < 0 && c.s < 2) || (c.dir > 0 && c.s > c.len - 2)) c.dir *= -1; c.s = THREE.MathUtils.clamp(c.s, 0.5, c.len - 0.5);
    c.arc = ((c.arc ?? 0) + c.v * across * dt * 0.5) * Math.exp(-dt * 0.8);
    const off = c.side + Math.sign(c.side) * (drv ? c.dodge : -c.dodge) + c.arc;
    const x = c.rd.h ? c.rd.r.x0 + c.s : c.rd.r.x + off, z = c.rd.h ? c.rd.r.z + off : c.rd.r.z0 + c.s; c.x = x; c.z = z;
    const yaw = c.rd.h ? (c.dir > 0 ? Math.PI / 2 : -Math.PI / 2) : (c.dir > 0 ? 0 : Math.PI);
    // turn at a walking pace (~2.5 rad/s), always round towards the kerb so the arc stays on the pavement
    let dd = yaw - c.yaw; dd = Math.atan2(Math.sin(dd), Math.cos(dd)); if (Math.abs(dd) > 3.1) dd = Math.abs(dd) * (Math.sign(c.side) * (c.rd.h ? c.dir : -c.dir) || 1);
    c.yaw += THREE.MathUtils.clamp(dd * dt * 6, -2.5 * dt, 2.5 * dt);
    const dist = Math.hypot(x - cam.x, z - cam.z);
    if (c.h) { c.h.root.position.set(x, 0.14, z); c.h.root.rotation.y = c.yaw; c.h.root.visible = dist < 120; c.h.setShadow(Math.hypot(x - p.x, z - p.z) < 26); c.h.setLOD(dist > 28); if (dist < 120) c.h.update(dt, dist > 50 ? 3 : 1); }
    else crowdVAT!.place(c.i, x, 0.14, z, c.yaw, dist < PRESETS[S.quality].crowdDist);
  }
  crowdVAT?.update(dt);
  for (const h of [...extras, ...queue]) {
    const dist = h.root.position.distanceTo(cam);
    if (h instanceof CrowdHandle) { const q = h.root.position; crowdVAT!.place(h.i, q.x, q.y, q.z, h.root.rotation.y, h.root.visible && dist < PRESETS[S.quality].crowdDist); continue; }
    if (!h.root.visible) continue; h.setShadow(h.root.position.distanceTo(p) < 26); h.setLOD(dist > 18); if (dist < 110) h.update(dt, dist > 50 ? 3 : 1);
  }
}
/** Contact shadows (motion.ts) for everyone near the camera: walkers, the baked crowd's standers and queue, citizens and you. */
function updateContact(night: number) {
  if (!contact || contact.mesh.parent !== R.scene) { contact?.mesh.removeFromParent(); contact = new ContactShadows(R.scene); }
  const cam = R.camera.position, R2 = 70 * 70, C = contact; C.begin(); C.intensity = 0.62 + night * 0.15;
  const near = (x: number, z: number) => (x - cam.x) ** 2 + (z - cam.z) ** 2 < R2;
  for (const c of crowd) if (!(c.h instanceof Humanoid) && near(c.x, c.z)) C.add(c.x, 0.14, c.z, c.yaw, 0.62, 0.9);
  for (const h of [...extras, ...queue]) {
    if (h instanceof Humanoid || !h.root.visible || h.state === 'sit' || h.state === 'sitTalk') continue;
    const q = h.root.position; if (near(q.x, q.z)) C.add(q.x, q.y, q.z, h.root.rotation.y, 0.66, 0.8);
  }
  for (const c of Object.values(citizens)) { const q = c.group.position; if (!(c.h instanceof Humanoid) && c.group.visible && near(q.x, q.z)) C.add(q.x, q.y, q.z, c.group.rotation.y, 0.7, 0.85); }
  if (!garage.driving && !surf?.active && !(player instanceof Humanoid)) C.add(viewFeet.x, viewFeet.y, viewFeet.z, playerYaw, 0.7, 0.85, phys.grounded ? 1 : 0.35);
  C.end();
}
/** A traffic car's dent from a blow at (x, z). A bad one leaves it limping, and its engine smoking. */
function dentTraffic(c: TrafficCar, x: number, z: number, closing: number) {
  const dx = x - c.x, dz = z - c.z, sn = Math.sin(c.yaw), cs = Math.cos(c.yaw);
  fleet.damage.hit(c.slot, (dx * cs - dz * sn) / (c.w / 2), (dx * sn + dz * cs) / (c.l / 2), severity(closing) * (1.25 / Math.sqrt(c.mass)));
  if (closing > 3) c.limp = Math.min(c.limp, 1 - 0.35 * fleet.damage.total(c.slot) - 1e-3);
}
let hornAt = -9;
const parkedCars: { x: number; z: number; yaw: number; hx: number; hz: number }[] = [], alarms = new Map<number, number>();
const trafficEnv = {
  car: null as any, foot: null as any, parked: parkedCars,
  pose: (c: TrafficCar, pitch: number, roll: number) => { const s = c.slot; fleet.brake[s] = c.braking ? 1 : 0; fleet.hazard[s] = c.dazed > 0 || c.loose ? 1 : 0; fleet.set(s, c.x, 0, c.z, c.yaw, 0, { pitch, roll, heave: 0 }); },
  honk: (c: TrafficCar, kind: Honk) => {
    const d = Math.hypot(c.x - viewFeet.x, c.z - viewFeet.z); if (d > 70 || S.paused || clockT - hornAt < 0.18) return; hornAt = clockT;
    // left or right of the camera
    const a = S.yaw, side = ((c.x - viewFeet.x) * Math.cos(a) - (c.z - viewFeet.z) * Math.sin(a)) / Math.max(6, d); audio.carHorn(kind, 1 / (1 + (d / 14) ** 2), THREE.MathUtils.clamp(side, -1, 1), !!SPECS[c.kind as Kind].heavy, c.slot);
  },
  crash: (c: TrafficCar, x: number, z: number, closing: number) => { dentTraffic(c, x, z, closing); const d = Math.hypot(x - viewFeet.x, z - viewFeet.z); if (d < 60) { audio.crash(closing / (1 + d / 12)); crashFx(x, z, closing); } },
  bump: (g: { x: number; z: number; yaw: number; hx: number; hz: number }, x: number, z: number, closing: number) => {
    const p = garage.cars.find((q) => q.view.x === g.x && q.view.z === g.z); if (!p) return;
    const dx = x - g.x, dz = z - g.z, sn = Math.sin(g.yaw), cs = Math.cos(g.yaw); fleet.damage.hit(p.slot, (dx * cs - dz * sn) / g.hx, (dx * sn + dz * cs) / g.hz, severity(closing)); alarms.set(p.slot, 7);
  },
  mend: (c: TrafficCar) => fleet.damage.repair(c.slot),
};
function updateCars(dt: number) {
  const d = garage.driving, p = player.root.position;
  trafficEnv.car = d ? { x: d.pos.x, z: d.pos.z, yaw: d.yaw, vx: Math.sin(d.yaw) * d.v - Math.cos(d.yaw) * d.side, vz: Math.cos(d.yaw) * d.v + Math.sin(d.yaw) * d.side, hx: d.hx, hz: d.hz, siren: d.siren } : null;
  trafficEnv.foot = d || surf?.active || indoors ? null : p;
  parkedCars.length = 0; for (const g of garage.cars) if (g !== d) parkedCars.push({ x: g.view.x, z: g.view.z, yaw: g.viewYaw, hx: g.hx, hz: g.hz });
  // short steps keep crashes stable when a frame takes long
  const n = Math.max(1, Math.ceil(dt / 0.034)); for (let i = 0; i < n; i++) traffic.update(dt / n, trafficEnv);
  fleet.blink = Math.floor(clockT * 2.6) % 2 === 0;
  for (const g of garage.cars) {
    fleet.brake[g.slot] = g === d && !S.paused && ((throttleIn < -0.05 && g.v > 0.4) || (!!S.keys.Space && Math.abs(g.v) > 0.4)) ? 1 : 0;
    // alarms of parked cars that were hit
    const left = (alarms.get(g.slot) ?? 0) - dt; if (left > 0 && g !== d) { alarms.set(g.slot, left); fleet.hazard[g.slot] = 1; const b = Math.floor(left / 0.5), dist = Math.hypot(g.view.x - p.x, g.view.z - p.z); if (b !== Math.floor((left + dt) / 0.5) && dist < 60 && !S.paused) audio.alarm(1 / (1 + (dist / 14) ** 2), b % 2); } else if (alarms.has(g.slot)) { alarms.delete(g.slot); fleet.hazard[g.slot] = 0; }
    // a wreck left far behind is towed and repaired
    if (g !== d && Math.hypot(g.view.x - p.x, g.view.z - p.z) > 150 && fleet.damage.total(g.slot) > 0) fleet.damage.repair(g.slot);
  }
}
function repairCar() { const c = garage?.driving; if (c) fleet.damage.repair(c.slot); }
function updateFx(dt: number, night: number) {
  if (confetti.count) {
    let alive = 0;
    confettiP.forEach((c, i) => { if (c.life <= 0) { tmpM.makeScale(0, 0, 0); confetti.setMatrixAt(i, tmpM); return; } alive++; c.life -= dt; c.v.y -= 9 * dt; c.v.multiplyScalar(1 - dt * 0.9); c.p.addScaledVector(c.v, dt); if (c.p.y < 0.1) { c.p.y = 0.1; c.v.set(0, 0, 0); } c.r.x += dt * 5; c.r.y += dt * 3; tmpM.compose(c.p, tmpQ.setFromEuler(c.r), ONE); confetti.setMatrixAt(i, tmpM); });
    confetti.instanceMatrix.needsUpdate = true; if (!alive) confetti.count = 0;
  }
  const ft = field && !field.finished ? field.target(player.root.position.x, player.root.position.z) : null;
  const t = ft ? { pos: ft } : objectiveId ? citizens[objectiveId] : null;
  beam.visible = !!t && !S.talking; if (t) { beam.position.set(t.pos[0], 30, t.pos[1]); (beam.material as THREE.MeshBasicMaterial).opacity = 0.1 + 0.06 * night + (S.reduceMotion ? 0 : Math.sin(clockT * 2.4) * 0.03); }
  for (const c of city.cards) if (!c.taken && Math.hypot(c.x - player.root.position.x, c.z - player.root.position.z) < 1.6 && !S.paused) { c.taken = true; c.group.visible = false; audio.collect(); listeners.collect.forEach((f) => f(c.id)); }
}

/** Per-frame culling against the final camera: crowd, vehicles and street props outside the view or draw distance are not drawn. */
const viewFrustum = new THREE.Frustum(), viewPM = new THREE.Matrix4(), shadowStep = new THREE.Vector3();
function cullForView() {
  const cam = R.camera, P = PRESETS[S.quality]; cam.updateMatrixWorld();
  viewFrustum.setFromProjectionMatrix(viewPM.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
  // shadows fall away from the light, so a caster just outside the view can still shade visible ground; capped for a very low sun
  const d = tmpV.subVectors(R.sun.position, R.sun.target.position).normalize();
  if (P.shadow && d.y > 0.02) shadowStep.set(-d.x / d.y, 0, -d.z / d.y).clampLength(0, 6); else shadowStep.set(0, 0, 0);
  crowdVAT?.cull(viewFrustum, shadowStep); fleet.cull(viewFrustum, cam.position, P.carDist, shadowStep); city.cullProps(cam.position, P.propDist);
}

/* ---------------- main loop ---------------- */
let timeScale = 1;
function loop(now: number) {
  const raw = Math.min(0.1, (now - last) / 1000 || 0.016); last = now;
  // slow motion while a car is in the air off a stunt ramp (not with reduced motion)
  timeScale += ((garage?.driving?.flying && !S.reduceMotion ? 0.4 : 1) - timeScale) * Math.min(1, raw * 8);
  const dt = raw * timeScale; clockT += dt;
  const t0 = performance.now();
  frameHooks.forEach((f) => f(dt));
  if (S.paused && !rig.busy && !S.talking) {
    // a case file covers most of the screen: keep the world alive but cheap
    if ((fpsN++ % 6) !== 0) { requestAnimationFrame(loop); return; }
  }
  acc += dt; let steps = 0;
  if (garage.driving) gatherObstacles();
  if (surf?.active) { stepSurf(dt); acc = 0; }
  else while (acc >= FIXED && steps < 5) {
    prevFeet.copy(curFeet);
    if (garage.driving) { stepDrive(FIXED); curFeet.copy(garage.driving.pos); } else { stepPlayer(FIXED); phys.feet(curFeet); }
    acc -= FIXED; steps++;
  }
  if (steps === 5) acc = 0;
  if (exiting && garage.driving && Math.abs(garage.driving.v) <= 0.8) exitCar();
  garage.render(acc / FIXED, R.night, clockT);
  updatePlayerVisual(dt, acc / FIXED);
  race?.update(dt, garage.driving);
  if (!S.paused) { boostOn = thrills.update(dt, garage.driving, carData, frameHit, boostHeld()); damageFx(dt); thrillFx(dt, frameHit); }
  if (!S.paused) missions?.update(dt, garage.driving, player.root.position, frameHit);
  if (!S.paused) jobs?.update(dt, garage.driving, frameHit); frameHit = 0;
  for (const p of streeters) { p.h.update(dt); const k = 1 + Math.sin(clockT * 3) * 0.08; (p.m.userData.ring as THREE.Mesh).scale.set(0.45 * k, 1, 0.45 * k); }
  if (!S.paused && pursuit) {
    const c = garage.driving; pursuit.update(dt, c, player.root.position);
    // on a chase, the siren goes on by itself
    if (c && pursuit.phase === 'chase' && c.spec.siren && !c.siren) { c.siren = true; audio.siren(true); }
  }
  carNear = !garage.driving && !S.talking && !!garage.near(player.root.position);
  { const p = player.root.position; nearDoor = !office || garage.driving || S.talking ? null : !indoors && Math.hypot(p.x - 13, p.z + 4.9) < 1.9 ? 'enter' : indoors && Math.hypot(p.x - office.exitAt[0], p.z - office.exitAt[1]) < 1.7 ? 'exit' : null; }
  audio.engine(!!garage.driving && !S.paused, garage.driving?.v ?? 0, throttleIn, garage.driving?.spec.heavy ? 1 : 0);
  if (garage.driving && !rig.busy) {
    // chase camera: swing in behind the car unless the player has looked around recently
    const c = garage.driving;
    if (clockT - lastLook > 1.6 && Math.abs(c.v) > 0.6) { let d = c.viewYaw + Math.PI - S.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); S.yaw += d * Math.min(1, dt * (1.2 + Math.abs(c.v) * 0.12)); S.pitch += (0.26 - S.pitch) * Math.min(1, dt * 1.5); }
  }
  const night = R.updateSky(dt, S.reduceMotion);
  city.lampsNight(blackout ? 0 : night); fleet.night(night);
  nightLights?.update(dt, viewFeet, blackout ? 0 : night, night, garage.driving, garage.driving ? ((fleet.damage.lamp(garage.driving.slot, 0) ? 1 : 0) + (fleet.damage.lamp(garage.driving.slot, 1) ? 1 : 0)) / 2 : 0);
  treeUniforms.uTime.value = S.reduceMotion ? 0 : clockT; treeUniforms.uWind.value = 1 + 2.2 * (weather?.level ?? 0);
  if (weather) {
    weather.update(dt, R.camera.position); R.storm = weather.level; R.flash = Math.max(0, R.flash - dt * 5); audio.rain(weather.level);
    if (!surf?.active) (R.scene.fog as THREE.FogExp2).density = 0.0062 + 0.009 * weather.level;
  }
  if (flood) { flood.update(dt, clockT); const c = garage?.driving; garage.grip = 1 - 0.4 * (weather?.level ?? 0); if (c && flood.inside(c.pos.x, c.pos.z)) { garage.grip = 0.45; c.v *= 1 - dt * 0.9 * Math.min(1, flood.level / 0.3); } } city.update(dt, clockT, night, player.root.position, R.camera.position); surf?.update(dt, clockT);
  field?.update(dt, player.root.position, !!garage.driving);
  updateCitizens(dt); updateCrowd(dt); updateContact(night); updateCars(dt); updateFx(dt, night);
  rig.yaw = S.yaw; rig.pitch = S.pitch; rig.update(dt, garage.driving ? tmpV.copy(viewFeet).setY(viewFeet.y + Math.max(0, garage.driving.spec.h - 1.5) * 0.6) : viewFeet);
  treeUniforms.uFocus.value = S.talking ? 0 : R.camera.position.distanceTo(viewFeet);
  R.followShadow(viewFeet);
  for (const d of DISTRICTS) if (!visited.has(d.id) && Math.abs(viewFeet.x - d.x) < d.rx && Math.abs(viewFeet.z - d.z) < d.rz) { visited.add(d.id); listeners.visit.forEach((f) => f(d)); }
  { const hd = indoors ? null : hoodAt(viewFeet.x, viewFeet.z) ?? null; if (hd !== curHood) { curHood = hd; listeners.area.forEach((f) => f(hd)); } }
  const wd = Math.min(Math.abs(RIVER_Z - viewFeet.z), Math.hypot(Math.max(0, BAY.x0 - viewFeet.x), Math.max(0, BAY.z0 - viewFeet.z, viewFeet.z - BAY.z1)));
  audio.update(R.day, wd, S.paused);
  for (const dr of city.doors) { const near = Math.hypot(viewFeet.x - dr.x, viewFeet.z - dr.z) < 4.2; if (near && dr.open < 0.05) audio.door(); }
  cullForView();
  frameMs = frameMs * 0.9 + (performance.now() - t0) * 0.1;
  R.render();
  fpsAcc += dt; fpsN++; if (fpsAcc > 0.5) { fps = fpsN / fpsAcc; fpsAcc = 0; fpsN = 0; }
  requestAnimationFrame(loop);
}

/* ---------------- consequences ---------------- */
/** Start field work for the open case (see field.ts). `on.progress` fires per recorded value, `on.done` when all are in. */
function startField(kind: FieldKind, st: any, on: { progress(e: FieldEvent): void; done(): void }) {
  stopField();
  field = new FieldWork(kind, st, {
    scene: R.scene, clawMachine: city.dyn.claw ?? null, reduceMotion: () => S.reduceMotion,
    observatory: city.dyn.domeAt ? { x: city.dyn.domeAt.x, z: city.dyn.domeAt.z, aim: (p) => (city.dyn.domeAim = p ? p.clone() : null) } : undefined,
    makeShopper: (i) => { const c = passerBy(DS.rng(91000 + i * 7)); if (c instanceof Person) c.setLOD(false); return c as any; },
    sfx: { click: () => audio.click(), collect: () => audio.collect(), talk: () => audio.talk() },
  }, on);
  return true;
}
function stopField() { field?.dispose(); field = null; }
function applyConsequence(caseId: string, st: any) {
  const c = citizens[caseId];
  if (c) { c.solved = true; beacons.setColorAt(c.idx, new THREE.Color(0xffc531)); rings.setColorAt(c.idx, new THREE.Color(0xffc531)); beacons.instanceColor!.needsUpdate = rings.instanceColor!.needsUpdate = true; }
  const D = city.dyn;
  if (caseId === 'bank') { D.bankAlertMat.color.set(0x3fd69a); queue.forEach((h, i) => (h.root.visible = i < 2)); }
  if (caseId === 'claw') {
    // the arcade follows the Bureau's verdict: 0 = the 25% claim stands, 1 = referred to Trading Standards, 2 = more test plays
    const v = st?.mine?.decision ?? st?.decision ?? 0, m = D.arcadeSign.material as THREE.MeshStandardMaterial;
    const look = v === 1 ? { t: ['Quay arcade', 'Trading Standards review'], bg: '#2a1410', accent: '#ff9f43' } : v === 2 ? { t: ['Quay arcade', 'Testing continues'], bg: '#0f1d2e', accent: '#56b4e9' } : { t: ['Quay arcade', 'Fair Play Certified'], bg: '#0f2a1c', accent: '#3fd69a' };
    m.map?.dispose(); m.map = TX.panel(look.t, { w: 512, h: 112, small: true, bg: look.bg, accent: look.accent }); m.emissiveMap = m.map; m.emissiveIntensity = 0.6; m.needsUpdate = true;
    D.balloons.forEach((b: THREE.Mesh) => { b.userData.wantVisible = v === 0; b.visible = v === 0 && !b.userData.lodHidden; });
    if (D.claw) {
      D.clawNotice?.removeFromParent(); D.clawNotice = null;
      if (v === 1) { const n = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.55), new THREE.MeshStandardMaterial({ map: TX.panel(['OUT OF ORDER', 'Pending a Trading Standards review'], { w: 512, h: 216, small: true, bg: '#f4f1ea', fg: '#1a1a1a', accent: '#c9302c' }), roughness: 0.8 })); n.position.set(0, 0.85, 0.71); D.claw.add(n); D.clawNotice = n; }
    }
  }
  if (caseId === 'gauss' && D.domeAt && st?.nights) {
    // the telescope points where the player predicted; the asteroid shows up where it really is
    const o = D.domeAt, pred = st.mine?.numeric ?? st.pred ?? st.truthT, miss = Math.abs(pred - st.truthT), found = miss <= st.fov;
    D.gaussSky?.forEach((x: THREE.Sprite) => { x.material.map?.dispose(); x.removeFromParent(); });
    const at = skyDot('#3fd69a', found ? 'Found: Datapolis-1' : `Datapolis-1 · missed by ${miss.toFixed(1)}°`, 6.5); at.position.copy(skyPoint(st.truthT, st.betaT, st.lamRef, o.x, o.z));
    const aim = skyDot('#ffc531', 'Your prediction', 5.5); aim.position.copy(skyPoint(pred, st.betaT, st.lamRef, o.x, o.z)).add(new THREE.Vector3(0, -5, 0));
    const track = st.nights.map((n: any) => { const d = skyDot('#cfe3ff', '', 3); d.position.copy(skyPoint(n.lam, n.beta, st.lamRef, o.x, o.z)); return d; });
    D.gaussSky = [at, aim, ...track]; D.gaussSky.forEach((x: THREE.Sprite) => R.scene.add(x)); D.domeAim = aim.position.clone();
  }
  if (caseId === 'market') D.tickerSuspend?.(st?.suspend ?? st?.mine?.suspend ?? null);
  if (caseId === 'boot') { D.stalls.forEach((s: THREE.Group) => { s.userData.wantVisible = true; s.visible = !s.userData.lodHidden; }); D.lanterns.visible = true; }
  if (caseId === 'camera') (D.camLight.material as THREE.MeshBasicMaterial).color.set(0x3fd69a);
  if (caseId === 'rent' && !D.rentTags.length) {
    const fit = st && st.fit ? st.fit : { a: 2000, b: -200 };
    ([[-72, 64, 0.4], [-48, 40, 1.6], [-50, 64, 2.6]] as [number, number, number][]).forEach(([x, z, km]) => {
      const g = new THREE.Group(); const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.2, 8), new THREE.MeshStandardMaterial({ color: 0x2a3140 })); pole.position.y = 1.1; g.add(pole);
      const p = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.9), new THREE.MeshStandardMaterial({ map: TX.panel(['Fair rent · ' + km.toFixed(1) + ' km from river', '£' + Math.round(fit.a + fit.b * km).toLocaleString('en-GB') + ' pcm'], { w: 512, h: 176, small: true, bg: '#1c1a2e', fg: '#f0ecff', accent: '#bdb4dd' }), side: THREE.DoubleSide }));
      p.position.y = 2.5; g.add(p); g.position.set(x, 0, z); g.lookAt(-60, 0, 52); R.scene.add(g); D.rentTags.push(g);
    });
  }
  if (caseId === 'docks' && st && st.centres) {
    const grp: THREE.Group = D.docks; while (grp.children.length) grp.remove(grp.children[0]);
    const toW = (p: number[]) => [-21 + 42 * p[0], 44 + 26 * p[1]];
    const dockGeo = mergeParts([{ g: new THREE.BoxGeometry(3.6, 0.12, 1.4), c: 0x2b3446, m: M.t(0, 0.06, 0) }, ...[-1, 0, 1].flatMap((k) => [{ g: new THREE.TorusGeometry(0.33, 0.05, 6, 16), c: 0x2f9e6a, m: M.trs(k * 1.1, 0.45, -0.42, 0, Math.PI / 2, 0) }, { g: new THREE.TorusGeometry(0.33, 0.05, 6, 16), c: 0x2f9e6a, m: M.trs(k * 1.1, 0.45, 0.42, 0, Math.PI / 2, 0) }, { g: new THREE.BoxGeometry(0.06, 0.06, 0.9), c: 0x3fd69a, m: M.t(k * 1.1, 0.72, 0) }]), { g: new THREE.BoxGeometry(0.4, 1.5, 0.3), c: 0x3fd69a, m: M.t(-2.1, 0.75, 0) }]);
    for (const cc of st.centres) { const [x, z] = toW(cc); const m = new THREE.Mesh(dockGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.4 })); m.position.set(x, 0, z); m.castShadow = true; grp.add(m); }
    if (st.points) {
      if (D.trips) R.scene.remove(D.trips);
      const pts = st.points.filter((p: number[]) => p[0] >= 0 && p[0] <= 1 && p[1] >= 0 && p[1] <= 1);
      const im = new THREE.InstancedMesh(new THREE.CircleGeometry(0.2, 8).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x3fd69a, transparent: true, opacity: 0.75, depthWrite: false }), pts.length);
      pts.forEach((p: number[], i: number) => { const [x, z] = toW(p); tmpM.makeTranslation(x, 0.07, z); im.setMatrixAt(i, tmpM); }); im.frustumCulled = false; D.trips = im; R.scene.add(im);
    }
  }
}

/* ---------------- scripted camera moves ---------------- */
function focusTalk(caseId: string): Promise<void> {
  const c = citizens[caseId]; if (!c) return Promise.resolve();
  S.talking = caseId; audio.talk();
  const p = player.root.position, n = new THREE.Vector3(c.pos[0], 0, c.pos[1]);
  player.root.rotation.y = Math.atan2(n.x - p.x, n.z - p.z);
  // over-the-shoulder shot; the citizen sits in the left part of the screen because the case file covers the right
  const dir = n.clone().sub(p).setY(0).normalize(), right = new THREE.Vector3().crossVectors(dir, UP).normalize();
  const head = p.clone().add(new THREE.Vector3(0, 1.7, 0)), off = dir.clone().multiplyScalar(-2.9).addScaledVector(right, 1.15).add(new THREE.Vector3(0, 0.35, 0));
  const len = off.length(), free = phys.sphereCast(head, off.clone().normalize(), len);
  const camPos = head.clone().addScaledVector(off.normalize(), Math.max(1.2, Math.min(len, free - 0.2)));
  const look0 = n.clone().add(new THREE.Vector3(0, 1.45, 0)), camRight = new THREE.Vector3().crossVectors(look0.clone().sub(camPos), UP).normalize();
  const look = look0.clone().addScaledVector(camRight, innerWidth > 900 ? 1.6 : 0);
  return new Promise((res) => rig.play(() => camPos, () => look, 0.9, true, res));
}
function endTalk() { S.talking = null; rig.release(0.9); }
function celebrate(caseId: string): Promise<void> {
  const c = citizens[caseId]; if (!c) return Promise.resolve();
  const d = DISTRICTS.find((q) => q.id === c.c.district)!, center = new THREE.Vector3(d.x, 1.5, d.z); const start = clockT;
  burst(c.pos[0], 2.6, c.pos[1]); audio.fanfare(); c.h.set('clap', 0.3, 1); c.clapT = 4;
  return new Promise((res) => {
    rig.play(() => { const a = 0.6 + (clockT - start) * 0.35; return center.clone().add(new THREE.Vector3(Math.cos(a) * 24, 13, Math.sin(a) * 24)); }, () => center, 1.2, true);
    setTimeout(() => { rig.release(1.0); res(); }, 3400);
  });
}

/* ---------------- interface ---------------- */
function setQuality(q: Quality) { nightLights?.enable(q !== 'low'); if (garage) garage.beamPool = q === 'low'; S.quality = q; R.setQuality(q); }
function teleport(d: any) {
  if (garage.driving) exitCar(true);
  if (indoors) { indoors = false; rig.dist = outdoorDist; }
  const [cx, cz] = CITIZEN_SPOTS[d.caseId] || [d.x, d.z]; const dx = d.x - cx, dz = d.z - cz, l = Math.hypot(dx, dz) || 1;
  const x = cx + (dx / l) * 3.5, z = cz + (dz / l) * 3.5; phys.teleport(x, z); phys.feet(curFeet); prevFeet.copy(curFeet);
  S.yaw = Math.atan2(x - cx, z - cz); // camera behind the player, facing the citizen
}
function worldToScreen(x: number, y: number, z: number) { const v = tmpV.set(x, y, z).project(R.camera); return { x: (v.x * 0.5 + 0.5) * innerWidth, y: (-v.y * 0.5 + 0.5) * innerHeight, on: v.z < 1 && Math.abs(v.x) < 1 && Math.abs(v.y) < 1, behind: v.z > 1 }; }
function setCollected(ids: number[]) { for (const c of city.cards) if (ids.includes(c.id)) { c.taken = true; c.group.visible = false; } }
function info() { const i = R.renderer.info; return { calls: i.render.calls, tris: i.render.triangles, geometries: i.memory.geometries, textures: i.memory.textures, programs: i.programs?.length ?? 0, fps: Math.round(fps), cpuMs: +frameMs.toFixed(2), quality: S.quality, crowd: crowd.length }; }

export const World = {
  S, prepare, init, setQuality, applyConsequence, teleport, citizens, visited, listeners, frameHooks,
  get player() { return player.root; }, get nearCase() { return nearCase; },
  /** debug: the renderer (post-processing settings, `R.post.debug = 1` shows the ambient occlusion buffer) */
  get R() { return R; },
  markVisited: (id: string) => visited.add(id), info,
  focusTalk, endTalk, celebrate, worldToScreen, setCollected,
  setObjective: (id: string | null) => (objectiveId = id),
  startField, stopField, get field() { return field; },
  /** The Surf Park (surf.ts): the course and run, whether the portal is in reach, and going in and out. */
  get surf() { return surf; }, surfPortal: PORTAL,
  get nearPortal() { return !!surf && !surf.active && !garage?.driving && !indoors && !S.talking && surf.portalDist(player.root.position.x, player.root.position.z) < 3.4; },
  surfEnter: () => { if (!surf || garage?.driving || indoors) return false; surf.enter(); (R.scene.fog as THREE.FogExp2).density = 0.0032; S.yaw = surf.aimYaw; S.pitch = 0.24; rig.dist = Math.min(rig.dist, 8); return true; },
  surfLeave: () => {
    if (!surf?.active) return; surf.leave(); audio.wind(0); (R.scene.fog as THREE.FogExp2).density = 0.0062;
    phys.teleport(PORTAL.x, PORTAL.z + 2.6); phys.feet(curFeet); prevFeet.copy(curFeet); viewFeet.copy(curFeet); vel.set(0, 0); S.yaw = 0; S.pitch = 0.3; player.root.quaternion.identity(); player.root.rotation.y = playerYaw = 0; // out of the portal, facing the camera
  },
  surfRespawn: () => surf?.active && surf.respawn(), surfRestart: () => surf?.active && surf.restart(),
  /** The Datapolis Grand Prix (race.ts): state, whether the driven vehicle is on the grid, start or restart a run. */
  /** Side jobs (jobs.ts): taxi shifts and courier runs; the street graph behind the GPS. */
  get jobs() { return jobs; }, get graph() { return roadGraph(); }, depot: DEPOT,
  jobToggle: () => { if (!jobs || race?.active || pursuit?.patrol) return 'none'; return jobs.toggle(garage?.driving ?? null); },
  jobChoose: (i: number) => jobs?.choose(i, garage?.driving ?? null) ?? false,
  /** Things to buy (v0.24): engine tuning, shop markers, the game clock, sleeping, outfits. */
  setTune: (k: number) => { tune = k; const c = garage?.driving; if (c) c.spec = { ...SPECS[c.kind], vmax: SPECS[c.kind].vmax * k, acc: SPECS[c.kind].acc * k }; },
  get tune() { return tune; },
  /** Bodywork of the driven car: damage 0 to 1, and putting it right (the tuning shop). */
  get damage() { return garage?.driving ? fleet.damage.total(garage.driving.slot) : 0; }, repairCar, get trafficCars() { return carData; }, specOf: (kind: Kind) => SPECS[kind],
  addMarker: (x: number, z: number, color: number, label: string, beam = false, y = 0.14) => { const m = marker(color, label); m.position.set(x, y, z); m.visible = true; (m.userData.beam as THREE.Mesh).visible = beam; (m.userData.ring as THREE.Mesh).scale.setScalar(0.45); m.children.forEach((o) => { if ((o as THREE.Sprite).isSprite) { o.position.y = 2.6; o.scale.setScalar(1.1); } }); R.scene.add(m); return m; },
  get gameHour() { return R.t < 0.72 ? 6 + (R.t / 0.72) * 14 : (20 + ((R.t - 0.72) / 0.28) * 10) % 24; },
  /** Sleep until a time of day (hours, between 06:00 and 20:00). */
  sleepTo: (h: number) => { R.t = ((THREE.MathUtils.clamp(h, 6, 20) - 6) / 14) * 0.72; },
  /** Recolour the analyst's clothes; false if the player is wearing another body (the Mixamo characters). */
  setOutfit: (o: { top: number; bottom: number; shirt?: number }) => { const m = (player as any)?.body?.material as THREE.Material | undefined, u = m?.userData?.u; if (!u?.uTop) return false; u.uTop.value.setHex(o.top); u.uBottom.value.setHex(o.bottom); if (o.shirt != null) u.uShirt.value.setHex(o.shirt); return true; },
  /** In-car radio (radio.ts): Q cycles the stations while driving. */
  radio, radioCycle: () => { if (!garage?.driving) return null; audio.unlock(); return radio.cycle(); },
  /** A person standing at (x, z) with a "!" over them, for a street event. Returns a function that removes them. */
  streetPerson: (x: number, z: number, yaw: number, mark = true) => {
    const h = passerBy(DS.rng(Math.floor(Math.random() * 1e9))); h.root.position.set(x, 0.14, z); h.root.rotation.y = yaw; h.set('talk', 0); R.scene.add(h.root);
    const m = marker(0xff9f43, '!'); m.position.set(x, 0.14, z); m.visible = mark; (m.userData.beam as THREE.Mesh).visible = false; m.children.forEach((o) => { if ((o as THREE.Sprite).isSprite) { o.position.y = 2.7; o.scale.setScalar(0.9); } }); R.scene.add(m);
    const e = { h, m }; streeters.push(e);
    return () => { h.root.removeFromParent(); m.removeFromParent(); const i = streeters.indexOf(e); if (i >= 0) streeters.splice(i, 1); };
  },
  /** A kerbside spot near (x, z) for a street event: where a person can stand. */
  streetSpot: (x: number, z: number, rmin = 25, rmax = 60) => { const k = jobs!.kerb([x, z], rmin, rmax); return { x: k.stand[0], z: k.stand[1], yaw: k.yaw }; },
  /** City emergencies (emergency.ts). */
  get weather() { return weather; }, get flood() { return flood; }, get blackout() { return blackout; }, set blackout(v: boolean) { blackout = v; },
  /** Story missions (missions.ts). */
  get missions() { return missions; }, act1: ACT1,
  /** Driving thrills: combo chain and nitro; touch boost. */
  thrills, set boostTouch(v: boolean) { S.boostTouch = v; },
  /** Stunt ramps (for the map). */
  ramps: RAMPS, get flying() { return !!garage?.driving?.flying; },
  /** Police patrol, chases and heat (pursuit.ts). */
  get pursuit() { return pursuit; },
  patrolToggle: () => { if (!pursuit || race?.active || (jobs && jobs.mode !== 'off')) return false; return pursuit.togglePatrol(garage?.driving ?? null); },
  get race() { return race; }, get raceCanStart() { return !!race && race.canStart(garage?.driving ?? null); },
  raceStart: () => { const c = garage?.driving; if (!race || !c) return false; if (!race.active && !race.canStart(c)) return false; if (jobs && jobs.mode !== 'off') jobs.stop('You joined the Grand Prix, so the job ended.'); pursuit?.stopAll('You joined the Grand Prix, so the patrol ended.'); race.start(c.kind); return true; },
  /** Debug: put the driven car somewhere, stopped. */
  carTo: (x: number, z: number, yaw = 0) => garage?.driving && garage.teleport(x, z, yaw),
  raceAbort: (msg?: string) => race?.abort(msg), raceGrid: GRID, raceGates: GATES,
  /** Debug: free distance along each leg of the lap at bumper height (static world only), against the leg's length. */
  raceRouteCheck: () => Race.legs().map(([x0, z0, x1, z1]) => { const len = Math.hypot(x1 - x0, z1 - z0), dir = new THREE.Vector3((x1 - x0) / len, 0, (z1 - z0) / len); return [len, phys.sphereCast(new THREE.Vector3(x0, 0.9, z0), dir, len, garage.driving?.collider)]; }),
  /** Debug: drive the current run along the lap at a steady speed (moves the car each frame), to test checkpoints and results. */
  raceAutoLap: (speed = 14) => {
    const pts = [[GRID.x, GRID.z], ...GATES]; let seg = 0, along = 0;
    const hook = (dt: number) => {
      const c = garage.driving; if (!c || !race || race.state === 'done' || race.state === 'idle') { frameHooks.splice(frameHooks.indexOf(hook), 1); return; }
      if (race.state !== 'running') return;
      along += speed * dt; let [ax, az] = pts[seg], [bx, bz] = pts[seg + 1], L = Math.hypot(bx - ax, bz - az);
      while (along > L && seg < pts.length - 2) { along -= L; seg++; [ax, az] = pts[seg]; [bx, bz] = pts[seg + 1]; L = Math.hypot(bx - ax, bz - az); }
      const k = Math.min(1, along / L), yaw = Math.atan2(bx - ax, bz - az); garage.teleport(ax + (bx - ax) * k, az + (bz - az) * k, yaw); c.v = speed * (0.8 + 0.2 * Math.sin(seg + k * 3));
    };
    frameHooks.push(hook);
  },
  fieldInteract: () => field?.interact() ?? false, fieldPlayBatch: () => field?.playBatch() ?? false,
  fieldTarget: () => (field && !field.finished ? field.target(player.root.position.x, player.root.position.z) : null), setHealth: (h: Record<string, number>) => city.setHealth(h),
  get cards() { return city.cards; }, get footprints() { return city.footprints; }, audio,
  get dayFactor() { return R.day; },
  /** Driving: is the player at the wheel, is a car close enough to get into, speed in m/s. */
  get driving() { return !!garage?.driving; }, get drivingCar() { return garage?.driving ?? null; }, get carKind() { return garage?.driving?.kind ?? ''; }, get nearCar() { return carNear; }, get speed() { return garage?.driving?.v ?? 0; },
  get exiting() { return exiting; },
  enterCar, exitCar, toggleCar: () => (garage.driving ? exitCar() : enterCar()),
  /** Drivable car positions (minimap). */
  get carSpots() { return garage?.spots() ?? []; },
  /** The Bureau office: is the player inside, is a door in reach ('enter' | 'exit'), and go through it. */
  get indoors() { return indoors; }, get nearDoor() { return nearDoor; }, useDoor,
  /** Characters the player can choose, the current choice, and the swap. */
  playerChoices: PLAYER_CHOICES, get playerCharacter() { return playerChoice; }, setPlayerCharacter, characterAvailable, portrait,
  /** Debug: the vehicle meshes. */
  get fleet() { return fleet; },
  /** Debug: where the bench sitters are. */
  get sitters() { return extras.filter((h) => h instanceof CrowdHandle && h.state === 'sit').map((h) => [h.root.position.x, h.root.position.y, h.root.position.z, h.root.rotation.y]); },
  /** Debug: the driven vehicle's state and the obstacles it is checking. */
  get driveDebug() { const c = garage?.driving; return c ? { v: c.v, pos: c.pos.toArray(), yaw: c.yaw, obstacles: obstacles.map((o) => [+o.x.toFixed(1), +o.z.toFixed(1), o.r, !!o.soft]) } : null; },
  /** Name of the vehicle being driven or close enough to get into. */
  get carName() { const c = garage?.driving ?? (carNear ? garage.near(player.root.position) : null); return c ? c.spec.name : ''; },
  /** Debug/photo: hold the camera at a point looking at another (release with endShot). */
  shot: (from: number[], to: number[]) => { const f = new THREE.Vector3(...from), t = new THREE.Vector3(...to); rig.play(() => f, () => t, 0.01, true); },
  endShot: () => rig.release(0.01),
  /** Debug: put the player (on foot) at x, z facing yaw. */
  warp: (x: number, z: number, yaw = S.yaw) => { if (garage.driving) exitCar(true); phys.teleport(x, z); phys.feet(curFeet); prevFeet.copy(curFeet); S.yaw = yaw; },
  get crowd() { return crowdVAT; },
  get walkers() { return crowd; },
  /** Debug: position of crowd walker i. */
  walker: (i: number) => { const c = crowd[i]; return c.rd.h ? [c.rd.r.x0 + c.s, c.rd.r.z + c.side] : [c.rd.r.x + c.side, c.rd.r.z0 + c.s]; },
  /** Debug: force a character state on every person (idle, walk, run, talk, wave). */
  poseAll: (st: string) => { for (const h of [player, ...Object.values(citizens).map((c) => c.h), ...extras, ...queue]) h.set(st as any, 0.01); },
  /** Set the time of day (0..1, 0.2 = morning, 0.85 = night). */
  setTime: (t: number) => { R.t = t; },
  /** Debug: triangles per frame (one colour pass) by mesh kind, for meshes the renderer would draw, largest first. */
  debugTris: () => {
    const f = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(R.camera.projectionMatrix, R.camera.matrixWorldInverse)); const out: Record<string, number> = {};
    R.scene.traverseVisible((o: any) => {
      if (!o.isMesh || (o.frustumCulled && !f.intersectsObject(o))) return;
      const g = o.geometry, n = (g.index ? g.index.count : g.attributes.position.count) / 3, k = (o.isSkinnedMesh ? 'skinned:' : o.isInstancedMesh ? 'instanced:' : '') + (o.name || o.parent?.name || g.type);
      out[k] = (out[k] || 0) + Math.round(n * (o.isInstancedMesh ? o.count : 1));
    });
    return Object.entries(out).sort((a, b) => b[1] - a[1]);
  },
  /** Debug: meshes inside the camera frustum, grouped by kind. */
  debugCalls: () => { const f = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(R.camera.projectionMatrix, R.camera.matrixWorldInverse)); const out: Record<string, number> = {}; R.scene.traverseVisible((o: any) => { if (!o.isMesh && !o.isPoints) return; if (o.frustumCulled && o.geometry && !f.intersectsObject(o)) return; const k = o.isSkinnedMesh ? 'character' : o.isInstancedMesh ? 'instanced' : o.name ? o.name.split('|')[0] : 'mesh:' + o.geometry.type + ':' + (o.material.map ? 'tex' : o.material.type); out[k] = (out[k] || 0) + 1; }); return out; },
};
