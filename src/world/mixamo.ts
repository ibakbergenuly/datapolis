// The case citizens with their own models: Mixamo characters (citizens.glb, built by scripts/build-citizens.mjs).
// They are animated with the Universal Animation Library clips, retargeted from its UE-style skeleton onto
// the Mixamo skeleton by bone name.
import * as THREE from 'three';
import { Life, LIFE } from './motion';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { retargetUAL, WORK_FOR, patchRealism, SKIN_YCBCR, type PeopleLib } from './people';
import type { State } from './characters';

/** Which case citizen wears which model. */
export const CITIZEN_MODELS: Record<string, string> = { bank: 'Ch07', docks: 'Ch17', boot: 'Ch22' };

/**
 * Characters the player can choose at the start. `model` names a model in citizens.glb (shared with a case citizen,
 * who then switches to a standard character) or a file characters/<model>.glb; 'analyst' is the original
 * code-dressed Bureau analyst. The profession is a label for now; Life Paths will give it gameplay.
 */
export const PLAYER_CHOICES: { id: string; name: string; job: string; model: string | null }[] = [
  { id: 'analyst', name: 'Alex', job: 'Bureau analyst', model: null },
  { id: 'sophie', name: 'Sophie', job: 'Student', model: 'girl_student' },
  { id: 'sam', name: 'Sam', job: 'Student', model: 'black_student' },
  { id: 'kate', name: 'Kate', job: 'Accountant', model: 'kate' },
  { id: 'morgan', name: 'Dr Morgan', job: 'Doctor', model: 'doctor' },
  { id: 'louise', name: 'Louise', job: 'Lawyer', model: 'Ch07' },
  { id: 'pete', name: 'Pete', job: 'Construction worker', model: 'Ch17' },
  { id: 'mia', name: 'Mia', job: 'Office worker', model: 'Ch22' },
];

const SIDE = (s: 'Left' | 'Right') => (s === 'Left' ? 'l' : 'r');
/** Mixamo bone (without its "mixamorigN" prefix) -> Universal Animation Library bone. */
function ualName(mixamo: string): string | undefined {
  // some converted files carry the skeleton twice (the copy's bones end in _1, _2…): both copies get the clip
  const n = mixamo.replace(/^mixamorig\d*:?/, '').replace(/_\d+$/, '');
  const core: Record<string, string> = { Hips: 'pelvis', Spine: 'spine_01', Spine1: 'spine_02', Spine2: 'spine_03', Neck: 'neck_01', Head: 'Head' };
  if (core[n]) return core[n];
  let m = /^(Left|Right)(Shoulder|Arm|ForeArm|Hand|UpLeg|Leg|Foot|ToeBase)$/.exec(n);
  if (m) return ({ Shoulder: 'clavicle', Arm: 'upperarm', ForeArm: 'lowerarm', Hand: 'hand', UpLeg: 'thigh', Leg: 'calf', Foot: 'foot', ToeBase: 'ball' } as Record<string, string>)[m[2]] + '_' + SIDE(m[1] as 'Left');
  m = /^(Left|Right)Hand(Thumb|Index|Middle|Ring|Pinky)([123])$/.exec(n);
  if (m) return `${m[2].toLowerCase()}_0${m[3]}_${SIDE(m[1] as 'Left')}`;
  return undefined;
}
const UAL_FOR: Partial<Record<State, string>> = { idle: 'Idle_Loop', walk: 'Walk_Loop', jog: 'Jog_Fwd_Loop', run: 'Sprint_Loop', talk: 'Idle_Talking_Loop', wave: 'Idle_Talking_Loop', sit: 'Sitting_Idle_Loop', sitTalk: 'Sitting_Talking_Loop', drive: 'Driving_Loop' };

export type CitizenModel = { root: THREE.Object3D; clips: Partial<Record<State, THREE.AnimationClip>>; hipsY: number };
export type CitizenLib = Record<string, CitizenModel>;

/** A .glb shipped as `<name>.glb.js` (base64, for hosts that refuse .glb) or served as `<name>.glb`. */
async function fetchGlb(base: string, name: string): Promise<ArrayBuffer> {
  try {
    const mod = await import(/* @vite-ignore */ new URL(`${name}.glb.js`, base).href);
    const bin = atob(mod.default), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i); return u8.buffer;
  } catch {
    const res = await fetch(new URL(`${name}.glb`, base).href); if (!res.ok) throw new Error(`${name}.glb: HTTP ${res.status}`); return res.arrayBuffer();
  }
}
export async function loadCitizens(base: string, people: PeopleLib): Promise<CitizenLib> {
  return modelsFrom(await fetchGlb(base, 'citizens'), people);
}
/** One player character from characters/<name>.glb, loaded when chosen. */
export async function loadCharacter(base: string, name: string, people: PeopleLib): Promise<CitizenModel> {
  const lib = await modelsFrom(await fetchGlb(base, `characters/${name}`), people), m = Object.values(lib)[0];
  if (!m) throw new Error(`characters/${name}.glb has no character`); return m;
}
/** Whether characters/<name> is deployed (as .glb.js or .glb): the Mixamo character files are not in every build. */
export async function hasCharacter(base: string, name: string): Promise<boolean> {
  for (const ext of ['glb.js', 'glb']) {
    try { const res = await fetch(new URL(`characters/${name}.${ext}`, base).href, { method: 'HEAD' }); if (res.status === 405 || res.status === 501) return true; /* host refuses HEAD: let loadCharacter try */ if (res.ok && !(res.headers.get('content-type') ?? '').includes('text/html')) return true; } catch { /* offline or blocked */ }
  }
  return false;
}
async function modelsFrom(buf: ArrayBuffer, people: PeopleLib): Promise<CitizenLib> {
  if (!people.ual) throw new Error('people.glb has no animation library');
  const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(buf, '');
  const out: CitizenLib = {};
  for (const root of [...gltf.scene.children]) {
    root.removeFromParent(); root.updateMatrixWorld(true);
    let hips = ''; root.traverse((o) => { if (!hips && /Hips$/.test(o.name)) hips = o.name; });
    const clips: CitizenModel['clips'] = {};
    for (const [st, nm] of Object.entries(UAL_FOR) as [State, string][]) {
      const c = people.ual.clips.find((a) => a.name === nm); if (!c) continue;
      const clip = (clips[st] = retargetUAL(people.ual.root, root, c, st, ualName, hips));
      // a second copy of the skeleton follows the hips' height too (computed in its own parent's space)
      root.traverse((o) => { if (o.name !== hips && /Hips_\d+$/.test(o.name)) { const t = retargetUAL(people.ual!.root, root, c, st, () => undefined, o.name).tracks.find((k) => k.name === `${o.name}.position`); if (t) clip.tracks.push(t); } });
    }
    // the Mixamo work-and-meeting clips: same skeleton family, so bones match by name once the prefixes are dropped
    if (people.work) for (const [st, nm] of Object.entries(WORK_FOR) as [State, string][]) {
      const c = people.work.clips.find((a) => a.name === nm); if (!c) continue;
      const bare = (n: string) => n.replace(/^mixamorig\d*:?/, '').replace(/_\d+$/, '');
      const clip = (clips[st] = retargetUAL(people.work.root, root, c, st, bare, hips, 'Hips'));
      root.traverse((o) => { if (o.name !== hips && /Hips_\d+$/.test(o.name)) { const t = retargetUAL(people.work!.root, root, c, st, () => undefined, o.name, 'Hips').tracks.find((k) => k.name === `${o.name}.position`); if (t) clip.tracks.push(t); } });
    }
    root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
    const hipsY = (root.getObjectByName(hips)?.getWorldPosition(new THREE.Vector3()).y ?? 95) * 0.01;
    out[root.name] = { root, clips, hipsY };
  }
  return out;
}

const UP = new THREE.Vector3(0, 1, 0);
/** Same interface as Person, for the citizens with their own models (each model is used once). */
export class MixamoPerson {
  root = new THREE.Group(); mixer: THREE.AnimationMixer; actions: Partial<Record<State, THREE.AnimationAction>> = {}; state: State = 'idle';
  head: THREE.Object3D; neck: THREE.Object3D; private meshes: THREE.Mesh[] = []; private lookYaw = 0; private acc = 0; private posed = false; private life: Life;
  /** Ground speeds (m/s) the walk and run cycles cover at normal playback, for this body's leg length. */
  gait: { walk: number; run: number };
  constructor(model: CitizenModel) {
    const body = model.root; this.gait = { walk: (1.05 * model.hipsY) / 0.92, run: (4.4 * model.hipsY) / 0.92 }; body.scale.setScalar(0.01); body.position.set(0, 0, 0); body.rotation.set(0, 0, 0); this.root.add(body);
    let head: THREE.Object3D | null = null, neck: THREE.Object3D | null = null, chest: THREE.Object3D | null = null;
    body.traverse((o) => { if (/Head$/.test(o.name) && !head) head = o; if (/Neck$/.test(o.name) && !neck) neck = o; if (/Spine2$/.test(o.name) && !chest) chest = o; if ((o as THREE.Mesh).isMesh) this.meshes.push(o as THREE.Mesh); });
    // skin found by colour (people.ts, SKIN_YCBCR), then the same skin and cloth lighting as everyone else
    for (const m of this.meshes) for (const mat of (Array.isArray(m.material) ? m.material : [m.material]) as THREE.MeshStandardMaterial[]) {
      if (!mat.isMeshStandardMaterial || mat.userData.real) continue; mat.userData.real = true;
      const prev = mat.onBeforeCompile; mat.onBeforeCompile = (sh, r) => { prev.call(mat, sh, r); patchRealism(sh, SKIN_YCBCR); }; mat.customProgramCacheKey = () => 'dp-mixamo-real'; mat.needsUpdate = true;
    }
    this.head = head!; this.neck = neck!; this.life = new Life(this.root, chest, neck, head);
    this.mixer = new THREE.AnimationMixer(body);
    for (const [k, c] of Object.entries(model.clips) as [State, THREE.AnimationClip][]) this.actions[k] = this.mixer.clipAction(c);
    this.actions.idle?.play(); this.mixer.update(Math.random() * 3);
  }
  set(s: State, fade = 0.25, speed = 1) {
    if (!this.actions[s]) s = s === 'sitTalk' ? 'talk' : 'idle';
    const a = this.actions[s]!; a.timeScale = speed;
    if (s === this.state) return;
    const prev = this.actions[this.state]!; a.reset().setEffectiveWeight(1).play(); prev.crossFadeTo(a, fade, true); this.state = s;
  }
  /** Advance the clip; on frames the skeleton is posed, add procedural life (motion.ts) on top. */
  update(dt: number, every = 1) {
    this.acc += dt; this.posed = false; if (every > 1 && Math.random() * every > 1) return;
    this.mixer.update(this.acc); this.posed = true;
    const k = LIFE[this.state] ?? 0.5; if (k > 0 && every === 1) this.life.apply(this.acc, k); this.acc = 0;
  }
  setShadow(on: boolean) { for (const m of this.meshes) m.castShadow = on; }
  setLOD(_far: boolean) {}
  /** Turn head and neck toward a world point, after the mixer has posed the skeleton. */
  lookAt(target: THREE.Vector3 | null, dt: number) {
    let want = 0;
    if (target) { const p = this.root.position, yaw = Math.atan2(target.x - p.x, target.z - p.z) - this.root.rotation.y; want = Math.atan2(Math.sin(yaw), Math.cos(yaw)); if (Math.abs(want) > 1.6) want = 0; want = THREE.MathUtils.clamp(want, -1, 1); }
    this.lookYaw += (want - this.lookYaw) * (1 - Math.exp(-dt * 5));
    // only on top of a fresh pose: on frames the mixer skipped, the last turn is still in the bones
    if (Math.abs(this.lookYaw) < 1e-3 || !this.posed) return;
    const pq = new THREE.Quaternion();
    for (const [b, f] of [[this.neck, 0.35], [this.head, 0.55]] as [THREE.Object3D, number][]) {
      b.parent!.getWorldQuaternion(pq); const axis = UP.clone().applyQuaternion(pq.invert());
      b.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(axis, this.lookYaw * f)); b.updateMatrixWorld(true);
    }
  }
}
