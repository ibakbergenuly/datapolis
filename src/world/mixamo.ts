// The case citizens with their own models: Mixamo characters (citizens.glb, built by scripts/build-citizens.mjs).
// They are animated with the Universal Animation Library clips, retargeted from its UE-style skeleton onto
// the Mixamo skeleton by bone name.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { retargetUAL, type PeopleLib } from './people';
import type { State } from './characters';

/** Which case citizen wears which model. */
export const CITIZEN_MODELS: Record<string, string> = { bank: 'Ch07', docks: 'Ch17', boot: 'Ch22' };

const SIDE = (s: 'Left' | 'Right') => (s === 'Left' ? 'l' : 'r');
/** Mixamo bone (without its "mixamorigN" prefix) -> Universal Animation Library bone. */
function ualName(mixamo: string): string | undefined {
  const n = mixamo.replace(/^mixamorig\d*:?/, '');
  const core: Record<string, string> = { Hips: 'pelvis', Spine: 'spine_01', Spine1: 'spine_02', Spine2: 'spine_03', Neck: 'neck_01', Head: 'Head' };
  if (core[n]) return core[n];
  let m = /^(Left|Right)(Shoulder|Arm|ForeArm|Hand|UpLeg|Leg|Foot|ToeBase)$/.exec(n);
  if (m) return ({ Shoulder: 'clavicle', Arm: 'upperarm', ForeArm: 'lowerarm', Hand: 'hand', UpLeg: 'thigh', Leg: 'calf', Foot: 'foot', ToeBase: 'ball' } as Record<string, string>)[m[2]] + '_' + SIDE(m[1] as 'Left');
  m = /^(Left|Right)Hand(Thumb|Index|Middle|Ring|Pinky)([123])$/.exec(n);
  if (m) return `${m[2].toLowerCase()}_0${m[3]}_${SIDE(m[1] as 'Left')}`;
  return undefined;
}
const UAL_FOR: Partial<Record<State, string>> = { idle: 'Idle_Loop', walk: 'Walk_Loop', jog: 'Jog_Fwd_Loop', run: 'Sprint_Loop', talk: 'Idle_Talking_Loop', wave: 'Idle_Talking_Loop', sit: 'Sitting_Idle_Loop', sitTalk: 'Sitting_Talking_Loop', drive: 'Driving_Loop' };

export type CitizenModel = { root: THREE.Object3D; clips: Partial<Record<State, THREE.AnimationClip>> };
export type CitizenLib = Record<string, CitizenModel>;

export async function loadCitizens(base: string, people: PeopleLib): Promise<CitizenLib> {
  if (!people.ual) throw new Error('people.glb has no animation library');
  let buf: ArrayBuffer;
  try {
    const mod = await import(/* @vite-ignore */ new URL('citizens.glb.js', base).href);
    const bin = atob(mod.default), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i); buf = u8.buffer;
  } catch {
    const res = await fetch(new URL('citizens.glb', base).href); if (!res.ok) throw new Error(`citizens.glb: HTTP ${res.status}`); buf = await res.arrayBuffer();
  }
  const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(buf, '');
  const out: CitizenLib = {};
  for (const root of [...gltf.scene.children]) {
    root.removeFromParent(); root.updateMatrixWorld(true);
    let hips = ''; root.traverse((o) => { if (!hips && /Hips$/.test(o.name)) hips = o.name; });
    const clips: CitizenModel['clips'] = {};
    for (const [st, nm] of Object.entries(UAL_FOR) as [State, string][]) {
      const c = people.ual.clips.find((a) => a.name === nm); if (c) clips[st] = retargetUAL(people.ual.root, root, c, st, ualName, hips);
    }
    root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
    out[root.name] = { root, clips };
  }
  return out;
}

const UP = new THREE.Vector3(0, 1, 0);
/** Same interface as Person, for the citizens with their own models (each model is used once). */
export class MixamoPerson {
  root = new THREE.Group(); mixer: THREE.AnimationMixer; actions: Partial<Record<State, THREE.AnimationAction>> = {}; state: State = 'idle';
  head: THREE.Object3D; neck: THREE.Object3D; private meshes: THREE.Mesh[] = []; private lookYaw = 0; private acc = 0;
  constructor(model: CitizenModel) {
    const body = model.root; body.scale.setScalar(0.01); body.position.set(0, 0, 0); body.rotation.set(0, 0, 0); this.root.add(body);
    let head: THREE.Object3D | null = null, neck: THREE.Object3D | null = null;
    body.traverse((o) => { if (/Head$/.test(o.name) && !head) head = o; if (/Neck$/.test(o.name) && !neck) neck = o; if ((o as THREE.Mesh).isMesh) this.meshes.push(o as THREE.Mesh); });
    this.head = head!; this.neck = neck!;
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
  update(dt: number, every = 1) { this.acc += dt; if (every > 1 && Math.random() * every > 1) return; this.mixer.update(this.acc); this.acc = 0; }
  setShadow(on: boolean) { for (const m of this.meshes) m.castShadow = on; }
  setLOD(_far: boolean) {}
  /** Turn head and neck toward a world point, after the mixer has posed the skeleton. */
  lookAt(target: THREE.Vector3 | null, dt: number) {
    let want = 0;
    if (target) { const p = this.root.position, yaw = Math.atan2(target.x - p.x, target.z - p.z) - this.root.rotation.y; want = Math.atan2(Math.sin(yaw), Math.cos(yaw)); if (Math.abs(want) > 1.6) want = 0; want = THREE.MathUtils.clamp(want, -1, 1); }
    this.lookYaw += (want - this.lookYaw) * (1 - Math.exp(-dt * 5));
    if (Math.abs(this.lookYaw) < 1e-3) return;
    const pq = new THREE.Quaternion();
    for (const [b, f] of [[this.neck, 0.35], [this.head, 0.55]] as [THREE.Object3D, number][]) {
      b.parent!.getWorldQuaternion(pq); const axis = UP.clone().applyQuaternion(pq.invert());
      b.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(axis, this.lookYaw * f)); b.updateMatrixWorld(true);
    }
  }
}
