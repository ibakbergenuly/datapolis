// Vehicles: ten models (vehicles.glb) drawn as one instanced mesh per kind, shared by the traffic and the parked
// vehicles the player can drive. Driving is arcade handling on a Rapier kinematic body with its own character
// controller, so the vehicle slides along walls, climbs kerbs and stops at buildings.
// If vehicles.glb does not load, the same kinds are drawn with a code-built car body.
import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { Physics } from './physics';
import { mergeParts, M } from './geom';
import * as TX from './textures';

export type Kind = 'sedan' | 'sports' | 'suv' | 'taxi' | 'police' | 'pickup' | 'ambulance' | 'schoolbus' | 'bus' | 'firetruck' | 'minivan' | 'wagon' | 'coupe' | 'decker' | 'semi';
type Spec = { w: number; h: number; l: number; vmax: number; acc: number; color: number; name: string; siren?: boolean; heavy?: boolean };
/** Real-world sizes in metres (the build script scales the models to these) and handling. */
export const SPECS: Record<Kind, Spec> = {
  sedan: { w: 1.86, h: 1.45, l: 4.7, vmax: 21, acc: 9.5, color: 0xb8bec6, name: 'saloon' },
  sports: { w: 1.96, h: 1.18, l: 4.5, vmax: 27, acc: 13, color: 0xc8302b, name: 'sports car' },
  suv: { w: 1.98, h: 1.85, l: 4.95, vmax: 20, acc: 9, color: 0x22252b, name: 'SUV' },
  taxi: { w: 1.86, h: 1.5, l: 4.7, vmax: 21, acc: 9.5, color: 0xe8c23a, name: 'taxi' },
  police: { w: 1.9, h: 1.55, l: 5.1, vmax: 24, acc: 11, color: 0x1d2127, name: 'police car', siren: true },
  pickup: { w: 2.02, h: 1.9, l: 5.6, vmax: 20, acc: 8.5, color: 0x2b4f86, name: 'pickup' },
  ambulance: { w: 2.2, h: 2.6, l: 6.2, vmax: 18, acc: 7.5, color: 0xf0f0f0, name: 'ambulance', siren: true },
  schoolbus: { w: 2.45, h: 3.0, l: 10.2, vmax: 14, acc: 5, color: 0xf2b21c, name: 'school bus', heavy: true },
  bus: { w: 2.55, h: 3.2, l: 11.4, vmax: 14, acc: 5, color: 0x3a9ad9, name: 'bus', heavy: true },
  firetruck: { w: 2.5, h: 3.25, l: 9.6, vmax: 15, acc: 5.5, color: 0xc9302c, name: 'fire engine', siren: true, heavy: true },
  // v0.18: five more from the same CC0 set (mint.gg)
  minivan: { w: 2.0, h: 1.75, l: 5.1, vmax: 19, acc: 8, color: 0x2f5fa8, name: 'minivan' },
  wagon: { w: 1.9, h: 1.48, l: 4.85, vmax: 21, acc: 9, color: 0x8a9099, name: 'estate car' },
  coupe: { w: 1.8, h: 1.38, l: 4.35, vmax: 23, acc: 10.5, color: 0xf0f0ee, name: 'coupé' },
  decker: { w: 2.55, h: 4.4, l: 10.8, vmax: 13, acc: 4.5, color: 0xc8302b, name: 'double-decker bus', heavy: true },
  semi: { w: 2.5, h: 3.9, l: 6.8, vmax: 16, acc: 5, color: 0x9aa3ad, name: 'lorry', heavy: true },
};
export const KINDS = Object.keys(SPECS) as Kind[];

/**
 * Parked spots: kerbside in the left lane (traffic keeps left), clear of junctions and districts.
 * yaw is the heading; forward = (sin yaw, cos yaw).
 */
const kerb = (k: Kind) => 4.4 - SPECS[k].w / 2;
export const CAR_SPOTS: { kind: Kind; x: number; z: number; yaw: number }[] = [
  { kind: 'police', x: kerb('police'), z: 30, yaw: 0 },
  { kind: 'taxi', x: -35, z: kerb('taxi'), yaw: -Math.PI / 2 },
  { kind: 'sports', x: 40, z: -kerb('sports'), yaw: Math.PI / 2 },
  // v0.11: the SUV, pickup, saloon, school bus and fire engine moved off the Grand Prix lap (race.ts) so the field races clear streets
  { kind: 'suv', x: 60 + kerb('suv'), z: -82, yaw: 0 },
  { kind: 'pickup', x: -60 - kerb('pickup'), z: 63, yaw: Math.PI },
  { kind: 'sedan', x: -92, z: -50 - kerb('sedan'), yaw: Math.PI / 2 },
  { kind: 'ambulance', x: -kerb('ambulance'), z: -30, yaw: Math.PI },
  { kind: 'schoolbus', x: 86, z: 50 - kerb('schoolbus'), yaw: Math.PI / 2 },
  { kind: 'bus', x: -85, z: kerb('bus'), yaw: -Math.PI / 2 },
  { kind: 'firetruck', x: kerb('firetruck'), z: 62, yaw: 0 },
  // v0.8: outside City Hospital, and a taxi by the university
  { kind: 'ambulance', x: -158, z: -kerb('ambulance'), yaw: Math.PI / 2 },
  { kind: 'taxi', x: -20, z: -116 - kerb('taxi'), yaw: Math.PI / 2 },
  // v0.18: one of each new vehicle, out in the newer districts
  { kind: 'coupe', x: -322, z: -116 - kerb('coupe'), yaw: Math.PI / 2 },
  { kind: 'wagon', x: -300 + kerb('wagon'), z: 22, yaw: 0 },
  { kind: 'minivan', x: -180 - kerb('minivan'), z: 22, yaw: Math.PI },
  { kind: 'decker', x: -40, z: 172 - kerb('decker'), yaw: Math.PI / 2 },
  { kind: 'semi', x: 200 - kerb('semi'), z: -60, yaw: Math.PI },
];

export type VehicleLib = Record<Kind, { geo: THREE.BufferGeometry; mat: THREE.Material }>;

/** Load vehicles.glb (shipped as a base64 JS module where the host does not serve .glb). */
export async function loadVehicles(base: string): Promise<VehicleLib> {
  let buf: ArrayBuffer;
  try {
    const mod = await import(/* @vite-ignore */ new URL('vehicles.glb.js', base).href);
    const bin = atob(mod.default), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i); buf = u8.buffer;
  } catch {
    const res = await fetch(new URL('vehicles.glb', base).href); if (!res.ok) throw new Error(`vehicles.glb: HTTP ${res.status}`); buf = await res.arrayBuffer();
  }
  const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(buf, '');
  gltf.scene.updateMatrixWorld(true);
  const out = {} as VehicleLib;
  for (const k of KINDS) {
    let found: THREE.Mesh | null = null; gltf.scene.getObjectByName(k)?.traverse((o) => { if (!found && (o as THREE.Mesh).isMesh) found = o as THREE.Mesh; });
    if (!found) throw new Error('vehicles.glb has no ' + k);
    const m = found as THREE.Mesh, g = new THREE.BufferGeometry();
    // quantized attributes -> float, then bake the node transform (the dequantization scale and offset)
    for (const name of ['position', 'normal', 'uv']) {
      const a = m.geometry.getAttribute(name) as THREE.BufferAttribute; if (!a) continue;
      const arr = new Float32Array(a.count * a.itemSize);
      for (let i = 0; i < a.count; i++) for (let j = 0; j < a.itemSize; j++) arr[i * a.itemSize + j] = a.getComponent(i, j);
      g.setAttribute(name, new THREE.BufferAttribute(arr, a.itemSize));
    }
    g.setIndex(m.geometry.index); g.applyMatrix4(m.matrixWorld); g.computeBoundingSphere();
    // the models' metal maps make most of the paintwork full metal, which mirrors the pale sky: tone it down to paint
    const mat = m.material as THREE.MeshStandardMaterial; mat.metalness = 0.45; mat.color.setScalar(0.85);
    out[k] = { geo: g, mat };
  }
  return out;
}

/** Code-built stand-ins for every kind, used when vehicles.glb is missing. */
export function proceduralVehicles(): VehicleLib {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, metalness: 0.45 }), out = {} as VehicleLib;
  for (const k of KINDS) { const s = SPECS[k]; out[k] = { geo: carGeometry(s.color, k === 'police' || k === 'taxi' ? 0xf2f2f2 : 0).scale(s.w / 1.88, s.h / 1.47, s.l / 4.4), mat }; }
  return out;
}
function carGeometry(color: number, roofSign: number) {
  const prof = (pts: number[][], width: number, col: number) => {
    const s = new THREE.Shape(pts.map(([u, v]) => new THREE.Vector2(u, v)));
    return { g: new THREE.ExtrudeGeometry(s, { depth: width, bevelEnabled: false }).translate(0, 0, -width / 2).rotateY(-Math.PI / 2), c: col };
  };
  const trim = 0x1d2127, glass = 0x1c2a36, ax = (g: THREE.BufferGeometry) => g.rotateZ(Math.PI / 2);
  const parts: { g: THREE.BufferGeometry; c: number; m?: THREE.Matrix4 }[] = [
    prof([[-2.15, 0.3], [2.15, 0.3], [2.19, 0.55], [2.1, 0.78], [0.95, 0.9], [-1.6, 0.93], [-2.12, 0.86], [-2.2, 0.55]], 1.84, color),
    prof([[0.98, 0.88], [0.1, 1.4], [-1.15, 1.4], [-1.68, 0.91]], 1.62, glass),
    prof([[0.13, 1.38], [-1.16, 1.38], [-1.12, 1.47], [0.06, 1.47]], 1.68, color),
    { g: new THREE.BoxGeometry(1.88, 0.18, 0.14), c: trim, m: M.t(0, 0.4, 2.17) }, { g: new THREE.BoxGeometry(1.88, 0.18, 0.14), c: trim, m: M.t(0, 0.42, -2.18) },
    ...[-1, 1].map((sx) => ({ g: new THREE.BoxGeometry(0.42, 0.12, 0.04), c: 0xfff4d8, m: M.t(sx * 0.6, 0.68, 2.16) })),
    ...[-1, 1].map((sx) => ({ g: new THREE.BoxGeometry(0.42, 0.1, 0.04), c: 0xb3261e, m: M.t(sx * 0.62, 0.72, -2.18) })),
    ...[-1, 1].flatMap((sx) => [-1.33, 1.33].map((sz) => ({ g: ax(new THREE.CylinderGeometry(0.36, 0.36, 0.24, 14)), c: 0x18191c, m: M.t(sx * 0.82, 0.36, sz) }))),
  ];
  if (roofSign) parts.push({ g: new THREE.BoxGeometry(0.7, 0.18, 0.3), c: roofSign, m: M.t(0, 1.56, -0.5) });
  return mergeParts(parts);
}

/** All vehicles in the city, one instanced mesh per kind. Each slot is one vehicle. */
export class Fleet {
  private slots: { mesh: THREE.InstancedMesh; i: number }[] = [];
  private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private e = new THREE.Euler(0, 0, 0, 'YXZ'); private p = new THREE.Vector3(); private one = new THREE.Vector3(1, 1, 1);
  meshes: THREE.InstancedMesh[] = [];
  private mats: Float32Array; private xz: Float32Array; private sph = new THREE.Sphere(new THREE.Vector3(), 9);
  constructor(scene: THREE.Scene, lib: VehicleLib, kinds: Kind[]) {
    this.mats = new Float32Array(kinds.length * 16); this.xz = new Float32Array(kinds.length * 2).fill(1e6);
    for (const k of KINDS) {
      const n = kinds.filter((x) => x === k).length; if (!n) continue;
      const mesh = new THREE.InstancedMesh(lib[k].geo, lib[k].mat, n); mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.name = 'vehicle|' + k;
      scene.add(mesh); this.meshes.push(mesh);
      let i = 0; kinds.forEach((x, s) => { if (x === k) this.slots[s] = { mesh, i: i++ }; });
    }
  }
  set(slot: number, x: number, y: number, z: number, yaw: number, pitch = 0, roll = 0) {
    this.e.set(pitch, yaw, roll);
    this.m.compose(this.p.set(x, y, z), this.q.setFromEuler(this.e), this.one).toArray(this.mats, slot * 16); this.xz[slot * 2] = x; this.xz[slot * 2 + 1] = z;
  }
  /** Draw only vehicles within `dist` of the camera whose body or shadow is in view, packed at the front of each mesh.
   *  `shadow` is the ground offset of a shadow per metre of height (zero without shadows). */
  cull(frustum: THREE.Frustum, cam: THREE.Vector3, dist: number, shadow: THREE.Vector3) {
    const H = 3.5, reach = shadow.length() * H;
    const n = new Map<THREE.InstancedMesh, number>(this.meshes.map((m) => [m, 0]));
    this.slots.forEach((s, slot) => {
      const x = this.xz[slot * 2], z = this.xz[slot * 2 + 1]; if (Math.hypot(x - cam.x, z - cam.z) > dist) return;
      this.sph.center.set(x, 1.5, z).addScaledVector(shadow, H / 2); this.sph.radius = 9 + reach / 2; if (!frustum.intersectsSphere(this.sph)) return;
      const j = n.get(s.mesh)!; n.set(s.mesh, j + 1); (s.mesh.instanceMatrix.array as Float32Array).set(this.mats.subarray(slot * 16, slot * 16 + 16), j * 16);
    });
    for (const [m, c] of n) { m.count = c; m.instanceMatrix.needsUpdate = true; }
  }
}

const SKIN = 0.02;
const ROLL = 1.2, DRAG = 0.04, BRAKE = 20, BOUNDS = { x0: -350, x1: 242, z0: -242, z1: 220 };
export type DriveInput = { throttle: number; steer: number; handbrake: boolean; boost?: boolean };
/** Things a vehicle must not pass through that are not in the physics world: traffic, and pedestrians (soft: just stop). */
export type Obstacle = { x: number; z: number; r: number; soft?: boolean };
/** A stunt ramp: its foot at (x, z), rising along yaw over len metres to height h, w wide. */
export type Ramp = { x: number; z: number; yaw: number; len: number; w: number; h: number };
export type Landing = { ramp: number; dist: number; air: number; v: number; angle: number; predicted: number };

export class Car {
  body: RAPIER.RigidBody; collider: RAPIER.Collider; ctrl: RAPIER.KinematicCharacterController; spec: Spec;
  hx: number; hy: number; hz: number; feet: number; wheelbase: number;
  yaw: number; prevYaw: number; v = 0; steer = 0; pitch = 0; roll = 0; siren = false;
  /** Stunt jumps: height above the road, vertical speed, and the launch point while in the air. */
  air = 0; vy = 0; flying = false; rampPitch = 0;
  /** Driving thrills (v0.26): drifting (the body swings out by slip radians), boosting, and the last yaw rate. */
  drifting = false; slip = 0; boosting = false; yawRate = 0; driftHold = 0; launch: { x: number; z: number; t: number; v: number; angle: number; ramp: number; h: number } | null = null;
  pos = new THREE.Vector3(); prevPos = new THREE.Vector3(); view = new THREE.Vector3(); viewYaw = 0;
  constructor(public kind: Kind, public slot: number, phys: Physics, x: number, z: number, yaw: number) {
    const s = (this.spec = SPECS[kind]);
    this.hx = s.w / 2 - 0.04; this.hy = Math.min(s.h, 2.4) / 2; this.hz = s.l / 2 - 0.05; this.feet = this.hy + 0.06; /* the box rides just clear of the (flat) ground */ this.wheelbase = s.l * 0.6;
    this.yaw = this.prevYaw = this.viewYaw = yaw;
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    this.body = phys.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(x, this.feet, z).setRotation(q));
    this.collider = phys.world.createCollider(RAPIER.ColliderDesc.cuboid(this.hx, this.hy, this.hz), this.body);
    const c = phys.world.createCharacterController(SKIN);
    c.setUp({ x: 0, y: 1, z: 0 }); c.setSlideEnabled(true);
    this.ctrl = c;
    this.pos.set(x, 0, z); this.prevPos.copy(this.pos); this.view.copy(this.pos);
  }
  get forward() { return new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw)); }
  /** Unit vector to the driver's right. */
  get right() { return new THREE.Vector3(-Math.cos(this.yaw), 0, Math.sin(this.yaw)); }
  /** Distance from a point to the vehicle's outline (0 inside). */
  distTo(x: number, z: number) {
    const dx = x - this.view.x, dz = z - this.view.z, s = Math.sin(this.viewYaw), c = Math.cos(this.viewYaw);
    const lz = dx * s + dz * c, lx = dx * c - dz * s;
    return Math.hypot(Math.max(0, Math.abs(lx) - this.hx), Math.max(0, Math.abs(lz) - this.hz));
  }
}

/** The drivable vehicles: parked until the player gets in. */
export class Garage {
  cars: Car[] = []; driving: Car | null = null;
  private pool: THREE.Mesh; private flash: THREE.Mesh; private q = new THREE.Quaternion(); private up = new THREE.Vector3(0, 1, 0);
  /** Impact speed of the last hit this step (for sound), 0 if none. */
  hit = 0;
  /** Road grip in (0, 1]: rain and flood water make braking weaker and steering slower to bite (emergency.ts). */
  grip = 1;
  ramps: Ramp[] = []; onLand: ((l: Landing) => void) | null = null; onLaunch: (() => void) | null = null;
  constructor(scene: THREE.Scene, private phys: Physics, private fleet: Fleet, firstSlot: number) {
    CAR_SPOTS.forEach((s, i) => { const c = new Car(s.kind, firstSlot + i, phys, s.x, s.z, s.yaw); this.cars.push(c); this.place(c); });
    // headlight pool on the road at night, and a red/blue wash for sirens
    this.pool = new THREE.Mesh(new THREE.PlaneGeometry(5, 12).rotateX(-Math.PI / 2).translate(0, 0, 8), new THREE.MeshBasicMaterial({ map: TX.radial('rgba(255,236,190,1)', 'rgba(255,236,190,0)'), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.flash = new THREE.Mesh(new THREE.PlaneGeometry(9, 12).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: TX.radial('rgba(255,255,255,1)', 'rgba(255,255,255,0)'), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.pool.visible = this.flash.visible = false; this.pool.renderOrder = this.flash.renderOrder = 2; scene.add(this.pool, this.flash);
  }
  enter(c: Car) { this.driving = c; c.v = 0; c.prevPos.copy(c.pos); c.view.copy(c.pos); c.prevYaw = c.viewYaw = c.yaw; }
  leave() { const c = this.driving; if (!c) return; c.v = 0; c.pitch = c.roll = 0; c.siren = false; c.view.copy(c.pos); c.viewYaw = c.yaw; this.place(c); this.driving = null; this.flash.visible = this.pool.visible = false; }
  /** Move the driven vehicle to a spot, stopped (the race grid). */
  teleport(x: number, z: number, yaw: number) {
    const c = this.driving; if (!c) return;
    c.body.setTranslation({ x, y: c.feet, z }, true); c.body.setNextKinematicTranslation({ x, y: c.feet, z });
    const q = this.q.setFromAxisAngle(this.up, yaw); c.body.setRotation(q, true); c.body.setNextKinematicRotation(q);
    c.v = 0; c.steer = 0; c.pitch = c.roll = 0; c.yaw = c.prevYaw = c.viewYaw = yaw; c.pos.set(x, 0, z); c.prevPos.copy(c.pos); c.view.copy(c.pos); this.place(c);
  }
  /** Nearest vehicle the player can get into from feet position p, or null. */
  near(p: THREE.Vector3, max = 1.5): Car | null {
    let best: Car | null = null, bd = max;
    for (const c of this.cars) { const d = c.distTo(p.x, p.z); if (d < bd) { bd = d; best = c; } }
    return best;
  }
  /** Where the driver can stand after getting out: the driver's side first (right), then left, behind, in front. */
  exitSpot(c: Car): THREE.Vector3 | null {
    const f = c.forward, r = c.right, from = new THREE.Vector3(c.pos.x, 1.0, c.pos.z), side = c.hx + 0.85, end = c.hz + 1.0, cab = c.spec.heavy || c.kind === 'ambulance' ? c.hz - 1.6 : 0.3; // the driver's door
    const cands = [r.clone().multiplyScalar(side).addScaledVector(f, cab), r.clone().multiplyScalar(-side).addScaledVector(f, cab), f.clone().multiplyScalar(-end), f.clone().multiplyScalar(end)];
    for (const off of cands) {
      const len = off.length(), free = this.phys.sphereCast(from, off.clone().divideScalar(len), len + 0.45, c.collider);
      if (free >= len + 0.4) return new THREE.Vector3(c.pos.x + off.x, 0, c.pos.z + off.z);
    }
    return null;
  }
  /** One fixed step for the driven vehicle. */
  step(dt: number, inp: DriveInput, obstacles: Obstacle[]) {
    const c = this.driving; this.hit = 0; if (!c) return;
    c.prevPos.copy(c.pos); c.prevYaw = c.yaw;
    if (c.flying) { inp = { throttle: 0, steer: 0, handbrake: false }; }
    const s = c.spec, t = inp.throttle, vrev = s.heavy ? 4 : 6; let v = c.v; const v0 = v;
    // nitro: twice the push and a higher ceiling while it lasts
    c.boosting = !!inp.boost && !c.flying && v > -0.5; const acc0 = c.boosting ? s.acc * 2 : s.acc, vmax = c.boosting ? s.vmax * 1.3 : s.vmax;
    if (c.boosting) v += acc0 * Math.max(0, 1 - v / vmax) * dt;
    else if (t > 0.05) v += (v < -0.3 ? BRAKE : acc0 * Math.max(0, 1 - v / vmax)) * t * dt;
    else if (t < -0.05) v -= (v > 0.3 ? BRAKE * this.grip : s.acc * 0.6 * Math.max(0, 1 + v / vrev)) * -t * dt;
    else v -= Math.sign(v) * Math.min(Math.abs(v), (ROLL + DRAG * v * v) * dt);
    // drifting: handbrake while steering at speed kicks the tail out; it bleeds speed gently, not a full stop
    const driftIn = inp.handbrake && Math.abs(inp.steer) > 0.3 && v > 8 * this.grip && !s.heavy;
    c.driftHold = driftIn ? 0.45 : Math.max(0, c.driftHold - dt); c.drifting = c.driftHold > 0 && v > 6 && Math.abs(inp.steer) > 0.15;
    if (inp.handbrake) v -= Math.sign(v) * Math.min(Math.abs(v), (driftIn ? 3.5 : 12) * dt);
    if (c.flying) v = v0; // no grip in the air: the car keeps its speed until it lands
    // steering: quick at low speed, gentler at high speed
    const want = inp.steer * (s.heavy ? 0.55 : 0.6) / (1 + Math.abs(v) / 11);
    c.steer += (want - c.steer) * Math.min(1, dt * (s.heavy ? 4 : 7) * (0.45 + 0.55 * this.grip));
    let yawRate = -v * Math.tan(c.steer) / c.wheelbase;
    if (inp.handbrake && Math.abs(v) > 5 && !s.heavy) yawRate *= 1.45;
    if (c.drifting) yawRate *= 1.25;
    c.yawRate = yawRate;
    // the visible body angle in a drift: tail out, into the turn (motion still follows the travel direction)
    c.slip += ((c.drifting ? THREE.MathUtils.clamp(yawRate * 0.42, -0.6, 0.6) : 0) - c.slip) * Math.min(1, dt * (c.drifting ? 5 : 3));
    const yaw = c.yaw + yawRate * dt;
    // traffic and people (not in the physics world): segment-vs-circle along the body
    const fx = Math.sin(yaw), fz = Math.cos(yaw), dir = Math.sign(v) || 1;
    const nx = c.pos.x + fx * v * dt, nz = c.pos.z + fz * v * dt;
    for (const o of c.air > 1.2 ? [] : obstacles) {
      const dx = o.x - nx, dz = o.z - nz, a = dx * fx + dz * fz;
      if (o.soft) {
        // a person in the vehicle's path, just past the bumper: stop (people beside the vehicle do not hold it up)
        if (a * dir > c.hz - 0.6 && a * dir < c.hz + 0.9 && Math.abs(dx * fz - dz * fx) < c.hx + o.r) { v = 0; break; }
        continue;
      }
      const along = THREE.MathUtils.clamp(a, -c.hz + c.hx, c.hz - c.hx), d = Math.hypot(dx - fx * along, dz - fz * along);
      if (d < o.r + c.hx + 0.1 && a * dir > 0) { if (Math.abs(v) > 3) this.hit = Math.max(this.hit, Math.abs(v)); v = -v * 0.2; break; }
    }
    // physics move: the city is flat, so the vehicle moves in the plane against everything but the ground
    const mv3 = { x: fx * v * dt, y: 0, z: fz * v * dt }, ground = this.phys.ground;
    c.body.setNextKinematicRotation(this.q.setFromAxisAngle(this.up, yaw));
    c.ctrl.computeColliderMovement(c.collider, mv3, undefined, undefined, (col) => col !== ground && col.handle !== ground.handle);
    const mv = c.ctrl.computedMovement(), p = c.body.translation();
    let px = p.x + mv.x, pz = p.z + mv.z; const py = p.y;
    // a wall: lose speed in proportion to how square the hit was
    const wantH = Math.hypot(mv3.x, mv3.z), gotH = Math.hypot(mv.x, mv.z);
    if (wantH > 1e-4 && gotH < wantH * 0.85) { const keep = gotH / wantH; if (Math.abs(v) > 3 && keep < 0.6) this.hit = Math.max(this.hit, Math.abs(v) * (1 - keep)); v *= 0.3 + 0.7 * keep; }
    if (px < BOUNDS.x0 || px > BOUNDS.x1 || pz < BOUNDS.z0 || pz > BOUNDS.z1) { px = THREE.MathUtils.clamp(px, BOUNDS.x0, BOUNDS.x1); pz = THREE.MathUtils.clamp(pz, BOUNDS.z0, BOUNDS.z1); if (Math.abs(v) > 3) this.hit = Math.abs(v); v *= -0.2; }
    c.body.setNextKinematicTranslation({ x: px, y: py, z: pz });
    this.phys.world.step();
    c.v = v; c.yaw = yaw;
    this.stunt(c, px, pz, dt);
    c.pos.set(px, py - c.feet + c.air, pz);
    // body motion: nose dips under braking, lifts under power, leans out of corners (less for heavy vehicles)
    const acc = (v - v0) / dt, k = s.heavy ? 0.5 : 1;
    const wantPitch = c.flying ? THREE.MathUtils.clamp(-Math.atan2(c.vy, Math.max(4, Math.abs(v))) * 0.7, -0.35, 0.35) : c.air > 0 ? c.rampPitch : THREE.MathUtils.clamp(-acc * 0.004 * k, -0.05, 0.05);
    c.pitch += (wantPitch - c.pitch) * Math.min(1, dt * (c.air > 0 ? 12 : 6));
    c.roll += (THREE.MathUtils.clamp(yawRate * v * 0.006 * k, -0.07, 0.07) - c.roll) * Math.min(1, dt * 5);
  }
  /** Ramps and flight: drive up a ramp's slope; off its lip at speed you fly as a projectile (no air control) and
   *  land. The landing reports the distance flown against the textbook range from a height h:
   *  (v cos θ / g) · (v sin θ + √((v sin θ)² + 2 g h)), no air resistance. */
  private stunt(c: Car, px: number, pz: number, dt: number) {
    if (c.flying) {
      c.vy -= 9.81 * dt; c.air += c.vy * dt;
      if (c.air <= 0) {
        c.air = 0; c.flying = false; this.hit = Math.max(this.hit, Math.abs(c.vy) * 0.8);
        const L = c.launch!, dist = Math.hypot(px - L.x, pz - L.z), vx = L.v * Math.cos(L.angle), vz = L.v * Math.sin(L.angle), predicted = (vx / 9.81) * (vz + Math.sqrt(vz * vz + 2 * 9.81 * L.h));
        this.onLand?.({ ramp: L.ramp, dist, air: L.t, v: L.v, angle: L.angle, predicted }); c.launch = null; c.vy = 0;
      } else if (c.launch) c.launch.t += dt;
      return;
    }
    let on = -1, a = 0;
    this.ramps.forEach((r, i) => { const fx = Math.sin(r.yaw), fz = Math.cos(r.yaw), dx = px - r.x, dz = pz - r.z, al = dx * fx + dz * fz, lat = dx * fz - dz * fx; if (al >= 0 && al <= r.len + 0.6 && Math.abs(lat) < r.w / 2 + 0.3) { on = i; a = al; } });
    if (on < 0) { c.air = 0; return; }
    const r = this.ramps[on], heading = Math.cos(c.yaw - r.yaw) * Math.sign(c.v || 1), angle = Math.atan2(r.h, r.len);
    if (heading < 0.5 || c.v < 0) { c.air = 0; return; } // across it or backwards: the ramp is just scenery
    if (a <= r.len) { c.air = (r.h * a) / r.len; c.rampPitch = -angle; return; }
    // off the lip: fast enough to fly?
    if (c.v > 8) { c.flying = true; c.vy = c.v * Math.sin(angle); c.v *= Math.cos(angle); c.air = r.h; c.launch = { x: px, z: pz, t: 0, v: Math.hypot(c.v, c.vy), angle, ramp: on, h: r.h }; this.onLaunch?.(); }
    else c.air = 0;
  }
  /** Interpolate the driven vehicle for rendering; headlight pool at night, flashing wash with the siren on. */
  render(alpha: number, night: number, t: number) {
    const c = this.driving;
    this.pool.visible = !!c && night > 0.15; this.flash.visible = !!c && c.siren;
    if (!c) return;
    c.view.lerpVectors(c.prevPos, c.pos, alpha);
    let d = c.yaw - c.prevYaw; d = Math.atan2(Math.sin(d), Math.cos(d)); c.viewYaw = c.prevYaw + d * alpha;
    this.place(c);
    if (this.pool.visible) { this.pool.position.set(c.view.x, c.view.y + 0.06, c.view.z).addScaledVector(c.forward, c.hz - 2.1); this.pool.rotation.y = c.viewYaw; (this.pool.material as THREE.MeshBasicMaterial).opacity = 0.32 * night; }
    if (c.siren) {
      const blue = Math.floor(t * 4) % 2 === 0, m = this.flash.material as THREE.MeshBasicMaterial;
      m.color.set(blue ? 0x2f6bff : 0xff2a2a); m.opacity = (0.25 + 0.35 * night) * (0.6 + 0.4 * Math.abs(Math.sin(t * 12.6)));
      this.flash.position.set(c.view.x, c.view.y + 0.07, c.view.z); this.flash.rotation.y = c.viewYaw; this.flash.scale.set(c.hx / 1.1 + 0.4, 1, c.hz / 2.5);
    }
  }
  private place(c: Car) { this.fleet.set(c.slot, c.view.x, c.view.y, c.view.z, c.viewYaw + (c === this.driving ? c.slip : 0), c.pitch, c.roll); }
  /** Vehicle positions for the minimap. */
  spots() { return this.cars.map((c) => ({ x: c.view.x, z: c.view.z, yaw: c.viewYaw, w: c.spec.w, l: c.spec.l, kind: c.kind, driving: c === this.driving })); }
}
