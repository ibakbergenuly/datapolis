// Skinned humanoids built in code: a 13-bone skeleton, vertex-coloured clothing, and keyframed clips
// (idle, walk, run, talk, wave) blended through THREE.AnimationMixer with crossfades.
// A Quaternius CC0 GLB could replace `buildBody` later; the clip names and state machine stay the same.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type Look = { skin: number; hair: number; top: number; sleeves?: number; legs: number; shoes: number; hairStyle: 'short' | 'bun' | 'long' | 'cap' | 'bald'; build: 'a' | 'b'; skirt?: boolean; height?: number; badge?: boolean; jacket?: number };

const BONES = ['hips', 'spine', 'chest', 'neck', 'head', 'upperArmL', 'foreArmL', 'upperArmR', 'foreArmR', 'thighL', 'shinL', 'thighR', 'shinR'] as const;
type BoneName = (typeof BONES)[number];
const BI = Object.fromEntries(BONES.map((b, i) => [b, i])) as Record<BoneName, number>;

function part(g: THREE.BufferGeometry, bone: BoneName, color: number, m: THREE.Matrix4) {
  const geo = (g.index ? g.toNonIndexed() : g.clone()).applyMatrix4(m); geo.deleteAttribute('uv');
  const n = geo.attributes.position.count, col = new THREE.Color(color), c = new Float32Array(n * 3), si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { c[i * 3] = col.r; c[i * 3 + 1] = col.g; c[i * 3 + 2] = col.b; si[i * 4] = BI[bone]; sw[i * 4] = 1; }
  geo.setAttribute('color', new THREE.BufferAttribute(c, 3)); geo.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); geo.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  return geo;
}
const T = (x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, rx = 0) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, 0, 0)), new THREE.Vector3(sx, sy, sz));
const cap = (r: number, len: number) => new THREE.CapsuleGeometry(r, len, 3, 8);
const cyl = (rt: number, rb: number, h: number, seg = 10) => new THREE.CylinderGeometry(rt, rb, h, seg, 1);
const sph = (r: number, w = 10, h = 8) => new THREE.SphereGeometry(r, w, h);

function buildBody(l: Look): THREE.BufferGeometry {
  const sw = l.build === 'a' ? 0.2 : 0.175, hip = l.build === 'a' ? 0.15 : 0.165, sleeve = l.sleeves ?? l.top, top = l.jacket ?? l.top;
  const p: THREE.BufferGeometry[] = [];
  // torso
  p.push(part(cyl(hip + 0.01, hip, 0.2), 'hips', l.legs, T(0, 0.98, 0, 1, 1, 0.72)));
  p.push(part(cyl(sw - 0.02, hip, 0.24), 'spine', l.top, T(0, 1.17, 0, 1, 1, 0.66)));
  p.push(part(cyl(sw, sw - 0.02, 0.3), 'chest', top, T(0, 1.42, 0, 1, 1, 0.62)));
  p.push(part(sph(sw * 0.98, 12, 6), 'chest', top, T(0, 1.56, 0, 1, 0.38, 0.62)));
  if (l.jacket != null) p.push(part(new THREE.BoxGeometry(0.05, 0.3, 0.01), 'chest', l.top, T(0, 1.42, sw * 0.62 + 0.004)));
  if (l.badge) p.push(part(new THREE.BoxGeometry(0.07, 0.09, 0.02), 'chest', 0xffc531, T(0.08, 1.44, sw * 0.62 + 0.01)));
  if (l.skirt) p.push(part(cyl(hip + 0.02, hip + 0.1, 0.38, 12), 'hips', l.legs, T(0, 0.8, 0, 1, 1, 0.85)));
  // neck and head
  p.push(part(cyl(0.055, 0.06, 0.12, 8), 'neck', l.skin, T(0, 1.63, 0)));
  p.push(part(sph(0.118, 14, 12), 'head', l.skin, T(0, 1.79, 0.005, 1, 1.13, 1.06)));
  p.push(part(sph(0.022, 6, 5), 'head', l.skin, T(0, 1.775, 0.128, 1, 1, 1.2)));
  for (const s of [-1, 1]) { p.push(part(sph(0.017, 6, 5), 'head', 0x1d1f24, T(0.043 * s, 1.8, 0.107))); p.push(part(sph(0.026, 6, 5), 'head', l.skin, T(0.118 * s, 1.785, 0, 0.5, 1, 1))); }
  if (l.hairStyle !== 'bald') {
    const capG = new THREE.SphereGeometry(0.128, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.55);
    p.push(part(capG, 'head', l.hairStyle === 'cap' ? l.top : l.hair, T(0, 1.81, -0.008, 1.02, 1.08, 1.08, -0.25)));
    if (l.hairStyle === 'long') p.push(part(new THREE.BoxGeometry(0.24, 0.3, 0.07), 'head', l.hair, T(0, 1.68, -0.09)));
    if (l.hairStyle === 'bun') p.push(part(sph(0.06), 'head', l.hair, T(0, 1.9, -0.09)));
    if (l.hairStyle === 'cap') p.push(part(cyl(0.12, 0.12, 0.015, 12), 'head', l.top, T(0, 1.86, 0.09, 1, 1, 1.1)));
  }
  // arms (bind pose: hanging down)
  for (const s of [-1, 1]) {
    const ua = s > 0 ? 'upperArmL' : 'upperArmR', fa = s > 0 ? 'foreArmL' : 'foreArmR', x = sw * s * 1.02;
    p.push(part(sph(0.072, 8, 6), ua, top, T(x, 1.54, 0)));
    p.push(part(cap(0.058, 0.2), ua, l.jacket ?? sleeve, T(x, 1.4, 0)));
    p.push(part(cap(0.048, 0.19), fa, sleeve, T(x, 1.13, 0)));
    p.push(part(sph(0.05, 8, 6), fa, l.skin, T(x, 0.95, 0.01, 0.75, 1.2, 0.6)));
  }
  // legs
  for (const s of [-1, 1]) {
    const th = s > 0 ? 'thighL' : 'thighR', sh = s > 0 ? 'shinL' : 'shinR', x = 0.095 * s, legCol = l.skirt ? l.skin : l.legs;
    p.push(part(cap(0.078, 0.3), th, l.skirt ? l.skin : l.legs, T(x, 0.73, 0)));
    p.push(part(cap(0.06, 0.32), sh, legCol, T(x, 0.31, 0)));
    p.push(part(new THREE.BoxGeometry(0.1, 0.075, 0.25), sh, l.shoes, T(x, 0.04, 0.045)));
  }
  const g = mergeGeometries(p, false)!; g.computeBoundingSphere(); g.boundingSphere!.radius = 1.3; g.boundingSphere!.center.set(0, 1, 0);
  return g;
}
function skeleton(l: Look) {
  const sw = l.build === 'a' ? 0.2 : 0.175, b: Record<string, THREE.Bone> = {};
  const mk = (n: BoneName, parent: THREE.Object3D | null, x: number, y: number, z = 0) => { const bone = new THREE.Bone(); bone.name = n; bone.position.set(x, y, z); parent?.add(bone); b[n] = bone; return bone; };
  const hips = mk('hips', null, 0, 0.98); const spine = mk('spine', hips, 0, 0.1); const chest = mk('chest', spine, 0, 0.22);
  const neck = mk('neck', chest, 0, 0.27); mk('head', neck, 0, 0.1);
  const uaL = mk('upperArmL', chest, sw * 1.02, 0.24); mk('foreArmL', uaL, 0, -0.28);
  const uaR = mk('upperArmR', chest, -sw * 1.02, 0.24); mk('foreArmR', uaR, 0, -0.28);
  const thL = mk('thighL', hips, 0.095, -0.04); mk('shinL', thL, 0, -0.43);
  const thR = mk('thighR', hips, -0.095, -0.04); mk('shinR', thR, 0, -0.43);
  return { root: hips, bones: BONES.map((n) => b[n]) };
}

/* ---------------- clips ---------------- */
type Keys = Partial<Record<BoneName, [number, number, number][]>>;
function clip(name: string, dur: number, keys: Keys, hipsY?: number[]): THREE.AnimationClip {
  const tracks: THREE.KeyframeTrack[] = [];
  for (const [bone, frames] of Object.entries(keys) as [BoneName, [number, number, number][]][]) {
    const n = frames.length, times: number[] = [], vals: number[] = [];
    frames.forEach((e, i) => { times.push((dur * i) / (n - 1)); const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(e[0], e[1], e[2])); vals.push(q.x, q.y, q.z, q.w); });
    tracks.push(new THREE.QuaternionKeyframeTrack(`${bone}.quaternion`, times, vals));
  }
  if (hipsY) { const n = hipsY.length; tracks.push(new THREE.VectorKeyframeTrack('hips.position', hipsY.map((_, i) => (dur * i) / (n - 1)), hipsY.flatMap((y) => [0, y, 0]))); }
  return new THREE.AnimationClip(name, dur, tracks);
}
const gait = (amp: number, knee: number, arm: number, fore: number, lean: number, bob: number, twist: number) => {
  const th = (s: number): [number, number, number][] => [-amp, 0, amp, 0, -amp].map((v) => [v * s, 0, 0]);
  const shin = (o: number): [number, number, number][] => { const k = [0.05, 0.18, 0.4 * knee, knee, 0.05]; return (o ? [k[2], k[3], k[4], k[1], k[2]] : k).map((v) => [v, 0, 0]); };
  return {
    thighL: th(1), thighR: th(-1), shinL: shin(0), shinR: shin(1),
    upperArmL: [arm, 0, -arm, 0, arm].map((v) => [v, 0, 0.07]) as [number, number, number][], upperArmR: [-arm, 0, arm, 0, -arm].map((v) => [v, 0, -0.07]) as [number, number, number][],
    foreArmL: [[fore, 0, 0], [fore, 0, 0]] as [number, number, number][], foreArmR: [[fore, 0, 0], [fore, 0, 0]] as [number, number, number][],
    spine: [twist, 0, -twist, 0, twist].map((v) => [lean * 0.5, v, 0]) as [number, number, number][], chest: [-twist, 0, twist, 0, -twist].map((v) => [lean * 0.5, v * 0.6, 0]) as [number, number, number][],
    _bob: [0.98 - bob, 0.98 + bob * 0.4, 0.98 - bob, 0.98 + bob * 0.4, 0.98 - bob],
  };
};
let CLIPS: Record<string, THREE.AnimationClip> | null = null;
/** The keyframed clips, authored for the 13-bone code skeleton (rest pose: every bone unrotated, arms and legs straight down). */
export function clips() {
  if (CLIPS) return CLIPS;
  const w = gait(0.42, 0.95, 0.32, -0.22, 0.04, 0.018, 0.08), r = gait(0.78, 1.55, 0.7, -1.3, 0.22, 0.05, 0.14);
  const { _bob: wb, ...wk } = w; const { _bob: rb, ...rk } = r;
  const idleArms: Keys = { upperArmL: [[0, 0, 0.07], [0.03, 0, 0.09], [0, 0, 0.07]], upperArmR: [[0, 0, -0.07], [0.03, 0, -0.09], [0, 0, -0.07]], foreArmL: [[-0.12, 0, 0], [-0.16, 0, 0], [-0.12, 0, 0]], foreArmR: [[-0.12, 0, 0], [-0.16, 0, 0], [-0.12, 0, 0]] };
  CLIPS = {
    idle: clip('idle', 4, { ...idleArms, chest: [[0, 0, 0], [0.025, 0, 0], [0, 0, 0]], hips: [[0, 0, 0.012], [0, 0, -0.012], [0, 0, 0.012]], head: [[0, -0.08, 0], [0.03, 0.1, 0], [0, -0.08, 0]], thighL: [[0, 0, 0.02], [0, 0, 0.03], [0, 0, 0.02]], thighR: [[0, 0, -0.02], [0, 0, -0.01], [0, 0, -0.02]] }),
    walk: clip('walk', 1.05, wk, wb),
    run: clip('run', 0.66, rk, rb),
    talk: clip('talk', 3, { ...idleArms, upperArmR: [[-0.25, 0, -0.12], [-0.55, 0, -0.2], [-0.3, 0, -0.1], [-0.6, 0, -0.22], [-0.25, 0, -0.12]], foreArmR: [[-0.9, 0, 0], [-1.35, 0, 0.2], [-0.8, 0, 0], [-1.25, 0, -0.2], [-0.9, 0, 0]], upperArmL: [[-0.15, 0, 0.1], [-0.35, 0, 0.18], [-0.15, 0, 0.1], [-0.3, 0, 0.12], [-0.15, 0, 0.1]], foreArmL: [[-0.7, 0, 0], [-1.0, 0, 0], [-0.65, 0, 0], [-1.1, 0, 0], [-0.7, 0, 0]], head: [[0, 0, 0], [0.08, 0.05, 0], [0, -0.04, 0], [0.06, 0, 0], [0, 0, 0]], chest: [[0, 0, 0], [0.03, 0.05, 0], [0, -0.05, 0], [0.03, 0, 0], [0, 0, 0]] }),
    wave: clip('wave', 1.6, { upperArmR: [[0, 0, -2.45], [0, 0, -2.6], [0, 0, -2.45], [0, 0, -2.6], [0, 0, -2.45]], foreArmR: [[0, 0, -0.35], [0, 0, 0.35], [0, 0, -0.35], [0, 0, 0.35], [0, 0, -0.35]], upperArmL: idleArms.upperArmL, foreArmL: idleArms.foreArmL, head: [[0, 0, 0.08], [0, 0, 0.12], [0, 0, 0.08]], chest: [[0, 0, 0.03], [0, 0, 0.04], [0, 0, 0.03]] }),
  };
  return CLIPS;
}

const BODY_MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0 });
export type State = 'idle' | 'walk' | 'run' | 'talk' | 'wave' | 'jog' | 'sit' | 'sitTalk' | 'drive' | 'type' | 'phone' | 'chat' | 'argue' | 'clap' | 'point' | 'cooler' | 'handshake';
/** States the code-built skeleton has no clip for play the nearest one it has. */
const NEAREST: Partial<Record<State, State>> = { jog: 'run', sit: 'idle', sitTalk: 'talk', drive: 'idle', type: 'idle', phone: 'talk', chat: 'talk', argue: 'talk', clap: 'wave', point: 'talk', cooler: 'talk', handshake: 'wave' };

export class Humanoid {
  setShadow(on: boolean) { this.mesh.castShadow = on; }
  setLOD(_far: boolean) {}
  root = new THREE.Group(); mesh: THREE.SkinnedMesh; mixer: THREE.AnimationMixer; state: State = 'idle';
  actions: Record<State, THREE.AnimationAction>; bones: THREE.Bone[]; head: THREE.Bone; neck: THREE.Bone;
  private lookYaw = 0; private acc = 0;
  constructor(look: Look, shadowTex?: THREE.Texture) {
    const { root, bones } = skeleton(look);
    this.mesh = new THREE.SkinnedMesh(buildBody(look), BODY_MAT); this.mesh.add(root); this.mesh.updateMatrixWorld(true);
    this.mesh.bind(new THREE.Skeleton(bones)); this.mesh.castShadow = true; this.mesh.frustumCulled = true;
    this.bones = bones; this.head = bones[BI.head]; this.neck = bones[BI.neck];
    this.root.add(this.mesh); this.root.scale.setScalar(look.height ?? 1);
    if (shadowTex) { const s = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.1), new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity: 0.55 })); s.rotation.x = -Math.PI / 2; s.position.y = 0.03; s.renderOrder = 1; this.root.add(s); }
    this.mixer = new THREE.AnimationMixer(this.mesh);
    const C = clips();
    this.actions = Object.fromEntries((Object.keys(C) as State[]).map((k) => [k, this.mixer.clipAction(C[k])])) as Record<State, THREE.AnimationAction>;
    this.actions.idle.play(); this.mixer.update(Math.random() * 3);
  }
  /** Crossfade to a new state. */
  set(s: State, fade = 0.25, speed = 1) {
    if (!this.actions[s]) s = NEAREST[s] ?? 'idle';
    const a = this.actions[s]; a.timeScale = speed;
    if (s === this.state) return;
    const prev = this.actions[this.state]; a.reset().setEffectiveWeight(1).play();
    if (s === 'walk' && this.state === 'run' || s === 'run' && this.state === 'walk') a.time = (prev.time / prev.getClip().duration) * a.getClip().duration; // keep foot phase
    prev.crossFadeTo(a, fade, true); this.state = s;
  }
  /** Advance animation; `every` > 1 updates at a lower rate for distant characters. */
  update(dt: number, every = 1) { this.acc += dt; if (every > 1 && Math.random() * every > 1) return; this.mixer.update(this.acc); this.acc = 0; }
  /** Turn head and neck towards a world point after the mixer has posed the skeleton. */
  lookAt(target: THREE.Vector3 | null, dt: number) {
    let want = 0;
    if (target) {
      const p = this.root.position, yaw = Math.atan2(target.x - p.x, target.z - p.z) - this.root.rotation.y;
      want = Math.atan2(Math.sin(yaw), Math.cos(yaw)); if (Math.abs(want) > 1.6) want = 0; want = THREE.MathUtils.clamp(want, -1.0, 1.0);
    }
    this.lookYaw += (want - this.lookYaw) * (1 - Math.exp(-dt * 5));
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.lookYaw * 0.55);
    this.head.quaternion.premultiply(q); this.neck.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.lookYaw * 0.35));
  }
}

/* ---------------- looks ---------------- */
const SKINS = [0xf1c9a5, 0xe0ac86, 0xc68a62, 0x9c6644, 0x7a4a30, 0x5a3622];
const HAIRS = [0x1e1a17, 0x3b2a1f, 0x6b4a2b, 0xa87b4a, 0xd8c08a, 0x8a8a8a, 0x2d2b33];
const TOPS = [0x3a6ea5, 0xb8453b, 0x2f7d5f, 0xd9a441, 0x6b4c8a, 0xe8e4da, 0x2b3446, 0xc96f90, 0x4f8fa0, 0x8a5a3c, 0x556b2f, 0xdedede];
const LEGS = [0x2b3446, 0x3d3a36, 0x4a5a7a, 0x6b5f4f, 0x1f2328, 0x7a6a58];
export function randomLook(r: () => number): Look {
  const pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)];
  const fem = r() < 0.5, style = fem ? pick(['bun', 'long', 'short', 'long'] as const) : pick(['short', 'short', 'cap', 'bald'] as const);
  const jacket = r() < 0.35 ? pick([0x2b3446, 0x5a4636, 0x39424f, 0x7a2f2f]) : undefined;
  return { skin: pick(SKINS), hair: pick(HAIRS), top: pick(TOPS), legs: pick(LEGS), shoes: pick([0x1d1d1d, 0x3b2a1f, 0xeeeeee, 0x5a3a28]), hairStyle: style, build: fem ? 'b' : 'a', skirt: fem && r() < 0.35, height: 0.94 + r() * 0.12, jacket, sleeves: r() < 0.3 ? undefined : undefined };
}
