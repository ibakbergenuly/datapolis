// Real character models: the Quaternius "Universal Base Characters" (CC0), dressed and animated in code.
//
//  - people.glb holds a man and a woman (T-pose, 65-bone humanoid rig), six hairstyles and simplified
//    LOD copies (built by scripts/build-people.mjs).
//  - Clothes: the bases wear underwear only. Every body vertex gets bind-pose coordinates along the arm and
//    leg (shoulder 0, elbow 1, wrist 2; hip 0, knee 1, ankle 2). Per-person hem lengths turn those into a top,
//    bottoms and shoes, decided per pixel so hems are clean. Covered vertices move to a smoothed, draped copy of
//    the body and are shaded as fabric. One mesh, one draw call, no extra geometry.
//  - Animation: the game's existing clips (idle, walk, run, talk, wave) are retargeted onto this rig,
//    with a pose correction that lowers the T-pose arms.
//  - Hair, eyebrows and eyes are weighted 100% to the head, so they become rigid meshes parented to the
//    head bone.
import * as THREE from 'three';
import { Life, LIFE } from './motion';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clips as sourceClips, type State } from './characters';

export type Gender = 'm' | 'f';
export type PersonLook = {
  gender: Gender; skin: number; hair: string[]; hairColor: number;
  top: 'tee' | 'long'; topColor: number; bottom: 'trousers' | 'shorts'; bottomColor: number; shoeColor: number;
  shirt?: number; badge?: boolean; height?: number;
};
export const HAIR_STYLES: Record<Gender, string[][]> = {
  m: [['SimpleParted'], ['Buzzed'], ['Buzzed', 'Beard'], ['SimpleParted', 'Beard']],
  f: [['Long'], ['Buns'], ['BuzzedFemale'], ['Long']],
};

/* ---------------- garments ---------------- */
// Each body vertex carries two coordinates measured in the bind pose: aArm (0 at the shoulder, 1 elbow, 2 wrist,
// >2 hand) and aLeg (0 hip, 1 knee, 2 ankle, >2 foot). Hem lines are thresholds on those coordinates and on the
// bind-space height, evaluated per pixel, so edges cut cleanly across triangles instead of following them.
function garment(G: GenderLib, l: PersonLook) {
  return {
    uSleeve: { value: l.top === 'long' ? 1.96 : 0.42 }, uLegLen: { value: l.bottom === 'trousers' ? 1.9 : 0.5 },
    uHem: { value: G.cut.hem }, uWaist: { value: G.cut.waist }, uCollar: { value: G.cut.collar }, uChest: { value: G.cut.chest },
  };
}

type GenderLib = {
  armature: THREE.Object3D; full: THREE.BufferGeometry; lod: THREE.BufferGeometry; brows: THREE.BufferGeometry; eyes: THREE.BufferGeometry;
  eyeMat: THREE.Material; map: THREE.Texture; normalMap: THREE.Texture | null; roughMap: THREE.Texture | null; hairMap: THREE.Texture; hairNormal: THREE.Texture | null;
  clips: Record<State, THREE.AnimationClip>; gait: { walk: number; run: number }; skinMean: THREE.Color; pelvisY: number; cut: { hem: number; waist: number; collar: number; chest: number };
};
export type PeopleLib = { ual: { root: THREE.Object3D; clips: THREE.AnimationClip[] } | null; work?: { root: THREE.Object3D; clips: THREE.AnimationClip[] } | null; m: GenderLib; f: GenderLib; hair: Record<string, { full: THREE.BufferGeometry; lod: THREE.BufferGeometry; gender: Gender }>; cache: Map<string, THREE.BufferGeometry> };

/* ---------------- loading ---------------- */
/** Load people.glb: from people.glb.js (base64 module, what the artifact ships) or, failing that, the raw .glb. */
/** Mixamo clips (workanims.glb: typing, talking, phone calls, clapping…) by game state. */
export const WORK_FOR: Partial<Record<State, string>> = { type: 'Typing', sitTalk: 'SitTalk', talk: 'Talking', chat: 'Talking2', cooler: 'Watercooler', argue: 'Arguing', phone: 'Phone', clap: 'Clapping', point: 'Pointing', handshake: 'Handshake' };
/** The Quaternius (UE-style) bone for a Mixamo bone name without its prefix, and back. */
const UE_TO_MIXAMO: Record<string, string> = { pelvis: 'Hips', spine_01: 'Spine', spine_02: 'Spine1', spine_03: 'Spine2', neck_01: 'Neck', Head: 'Head' };
for (const [s, S] of [['l', 'Left'], ['r', 'Right']]) {
  Object.assign(UE_TO_MIXAMO, { [`clavicle_${s}`]: `${S}Shoulder`, [`upperarm_${s}`]: `${S}Arm`, [`lowerarm_${s}`]: `${S}ForeArm`, [`hand_${s}`]: `${S}Hand`, [`thigh_${s}`]: `${S}UpLeg`, [`calf_${s}`]: `${S}Leg`, [`foot_${s}`]: `${S}Foot`, [`ball_${s}`]: `${S}ToeBase` });
  for (const f of ['thumb', 'index', 'middle', 'ring', 'pinky']) for (const k of [1, 2, 3]) UE_TO_MIXAMO[`${f}_0${k}_${s}`] = `${S}Hand${f[0].toUpperCase()}${f.slice(1)}${k}`;
}
/**
 * Add the Mixamo work-and-meeting clips to the library: kept for the Mixamo characters (lib.work) and retargeted
 * onto both standard bodies, so the code-dressed people and the crowd can type, phone, clap and argue too.
 */
export async function loadWorkAnims(base: string, lib: PeopleLib): Promise<void> {
  let buf: ArrayBuffer;
  try {
    const mod = await import(/* @vite-ignore */ new URL('workanims.glb.js', base).href);
    const bin = atob(mod.default), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i); buf = u8.buffer;
  } catch {
    const res = await fetch(new URL('workanims.glb', base).href); if (!res.ok) throw new Error(`workanims.glb: HTTP ${res.status}`); buf = await res.arrayBuffer();
  }
  const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(buf, '');
  const root = gltf.scene.children[0]; root.updateMatrixWorld(true);
  lib.work = { root, clips: gltf.animations };
  for (const G of [lib.m, lib.f]) for (const [st, nm] of Object.entries(WORK_FOR) as [State, string][]) {
    const c = gltf.animations.find((a) => a.name === nm); if (c) G.clips[st] = retargetUAL(root, G.armature, c, st, (n) => UE_TO_MIXAMO[n], 'pelvis', 'Hips');
  }
}
/** Wet, glossy eyes pick up a catchlight from the sky and sun, which does much of the work of making a face look alive. */
function glossyEyes(m: THREE.Material) { const e = m as THREE.MeshStandardMaterial; if (e.isMeshStandardMaterial) { e.roughness = 0.08; e.metalness = 0; e.envMapIntensity = 1.8; e.roughnessMap = null; e.needsUpdate = true; } return m; }
export async function loadPeople(base: string): Promise<PeopleLib> {
  let buf: ArrayBuffer;
  try {
    const mod = await import(/* @vite-ignore */ new URL('people.glb.js', base).href);
    const bin = atob(mod.default), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i); buf = u8.buffer;
  } catch {
    const res = await fetch(new URL('people.glb', base).href); if (!res.ok) throw new Error(`people.glb: HTTP ${res.status}`); buf = await res.arrayBuffer();
  }
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.parseAsync(buf, '');
  const scene = gltf.scene;
  // GLTFLoader makes duplicate node names unique (pelvis_1, Head_1…); the female rig and each hairstyle repeat
  // the male bone names, so restore the original names that animation tracks bind to.
  const original = new Map<string, string>();
  scene.traverse((o) => { if (o.userData.name) { const n = THREE.PropertyBinding.sanitizeNodeName(o.userData.name); original.set(o.name, n); o.name = n; } });
  // Universal Animation Library clips (if built in): their tracks named the uniquified UAL bones
  for (const a of gltf.animations) for (const t of a.tracks) { const i = t.name.lastIndexOf('.'); t.name = (original.get(t.name.slice(0, i)) ?? t.name.slice(0, i)) + t.name.slice(i); }
  scene.updateMatrixWorld(true);
  const byName = (root: THREE.Object3D, n: string) => { let f: any = null; root.traverse((o) => { if (!f && o.name === n) f = o; }); return f; };
  const rigid = (m: THREE.SkinnedMesh) => {
    // weighted 100% to the head: bake into head-bone space
    const hi = m.skeleton.bones.findIndex((b) => b.name === 'Head');
    const g = m.geometry.clone(); g.deleteAttribute('skinIndex'); g.deleteAttribute('skinWeight');
    g.applyMatrix4(m.skeleton.boneInverses[hi].clone().multiply(m.bindMatrix)); g.computeBoundingSphere(); return g;
  };
  const ual = byName(scene, 'UAL') as THREE.Object3D | null;
  const UAL_FOR: Partial<Record<State, string>> = { idle: 'Idle_Loop', walk: 'Walk_Loop', jog: 'Jog_Fwd_Loop', run: 'Sprint_Loop', talk: 'Idle_Talking_Loop', sit: 'Sitting_Idle_Loop', sitTalk: 'Sitting_Talking_Loop', drive: 'Driving_Loop' };
  /** The library's clips retargeted onto this rig, with the code-built clips for anything the library lacks (wave). */
  const clipsFor = (arm: THREE.Object3D, spread: number, pelvisY: number) => {
    const clips = retarget(arm, spread, pelvisY) as Record<State, THREE.AnimationClip>;
    if (!ual) return { clips, gait: { walk: 1.45, run: 4.4 } };
    for (const [st, nm] of Object.entries(UAL_FOR) as [State, string][]) { const c = gltf.animations.find((a) => a.name === nm); if (c) clips[st] = retargetUAL(ual, arm, c, st); }
    // ground speed each in-place cycle implies at normal playback (measured with scripts/dev/measure-gait.mjs), scaled to this rig
    const k = pelvisY / 0.92;
    return { clips, gait: { walk: 1.05 * k, run: 4.4 * k } };
  };
  const gender = (name: string, skinMean: THREE.Color): GenderLib => {
    const arm = byName(scene, name) as THREE.Object3D;
    const body = byName(arm, 'Body') as THREE.SkinnedMesh, lod = byName(arm, 'BodyLOD') as THREE.SkinnedMesh;
    const brows = byName(arm, 'Brows') as THREE.SkinnedMesh, eyes = byName(arm, 'Eyes') as THREE.SkinnedMesh;
    const bm = body.material as THREE.MeshStandardMaterial, hm = brows.material as THREE.MeshStandardMaterial;
    curlFingers(arm);
    const full = prepBody(body, body.geometry), lodG = prepBody(body, lod.geometry);
    const wpos = (n: string) => (byName(arm, n) as THREE.Object3D).getWorldPosition(new THREE.Vector3());
    const pw = wpos('pelvis'), neck = wpos('neck_01'), chest = wpos('spine_03');
    return {
      armature: arm, full, lod: lodG, brows: rigid(brows), eyes: rigid(eyes), eyeMat: glossyEyes(eyes.material as THREE.Material),
      map: bm.map!, normalMap: bm.normalMap, roughMap: bm.roughnessMap, hairMap: hm.map!, hairNormal: hm.normalMap,
      ...clipsFor(arm, name === 'Male' ? 0.2 : 0.15, pw.y), skinMean, pelvisY: pw.y,
      cut: { hem: pw.y - 0.03, waist: pw.y + 0.1, collar: neck.y - 0.03, chest: chest.y + 0.06 },
    };
  };
  // mean linear colour of the light skin textures (measured offline); used to turn a skin hex into a tint
  const lib: PeopleLib = { ual: ual ? { root: ual, clips: gltf.animations } : null, m: gender('Male', new THREE.Color(0.383, 0.191, 0.106)), f: gender('Female', new THREE.Color(0.398, 0.194, 0.1)), hair: {}, cache: new Map() };
  for (const style of ['SimpleParted', 'Buzzed', 'Beard', 'Long', 'Buns', 'BuzzedFemale']) {
    const full = byName(scene, `HairMesh_${style}`) as THREE.SkinnedMesh, lod = byName(scene, `HairLOD_${style}`) as THREE.SkinnedMesh;
    if (full) lib.hair[style] = { full: rigid(full), lod: lod ? rigid(lod) : rigid(full), gender: /Long|Buns|Female/.test(style) ? 'f' : 'm' };
  }
  return lib;
}

/** Relax the T-pose hands: curl each finger joint toward the palm (palms face down in the bind pose). */
function curlFingers(arm: THREE.Object3D) {
  arm.updateMatrixWorld(true);
  const q = new THREE.Quaternion(), w = new THREE.Quaternion(), Z = new THREE.Vector3(0, 0, 1);
  arm.traverse((b) => {
    const m = /^(index|middle|ring|pinky)_0([123])_([lr])$/.exec(b.name); if (!m) return;
    const amt = [0, 0.32, 0.45, 0.3][+m[2]] * (m[1] === 'pinky' ? 1.25 : m[1] === 'index' ? 0.8 : 1);
    b.getWorldQuaternion(w); const axis = Z.clone().applyQuaternion(w.invert());
    b.quaternion.multiply(q.setFromAxisAngle(axis, m[3] === 'l' ? -amt : amt));
  });
  arm.updateMatrixWorld(true);
}

/* ---------------- body preparation: garment coordinates + smoothed shell for clothes ---------------- */
function prepBody(mesh: THREE.SkinnedMesh, src: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = src.clone(), P = g.attributes.position, N = g.attributes.normal, SI = g.attributes.skinIndex, SW = g.attributes.skinWeight, n = P.count;
  const bones = mesh.skeleton.bones.map((b) => b.name), inv = mesh.skeleton.boneInverses;
  const jp = (name: string) => { const i = bones.indexOf(name); return new THREE.Vector3().setFromMatrixPosition(inv[i].clone().invert()); };
  const along = (p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3) => { const ab = b.clone().sub(a); return p.clone().sub(a).dot(ab) / ab.lengthSq(); };
  const side = (s: string) => ({ ua: jp('upperarm_' + s), la: jp('lowerarm_' + s), ha: jp('hand_' + s), th: jp('thigh_' + s), ca: jp('calf_' + s), ft: jp('foot_' + s) });
  const J = { l: side('l'), r: side('r') };
  const arm = new Float32Array(n), leg = new Float32Array(n), v = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    let best = 0, bw = -1; for (let k = 0; k < 4; k++) { const w = SW.getComponent(i, k); if (w > bw) { bw = w; best = SI.getComponent(i, k); } }
    const name = bones[best], j = name.endsWith('_r') ? J.r : J.l; v.fromBufferAttribute(P, i).applyMatrix4(mesh.bindMatrix);
    if (/^upperarm/.test(name)) arm[i] = Math.max(0, along(v, j.ua, j.la));
    else if (/^lowerarm/.test(name)) arm[i] = 1 + THREE.MathUtils.clamp(along(v, j.la, j.ha), 0, 1);
    else if (/^hand|^index|^middle|^ring|^pinky|^thumb/.test(name)) arm[i] = 2 + Math.max(0.05, along(v, j.ha, j.la.clone().lerp(j.ha, 2)));
    else if (/^thigh/.test(name)) leg[i] = Math.max(0, along(v, j.th, j.ca));
    else if (/^calf/.test(name)) leg[i] = 1 + THREE.MathUtils.clamp(along(v, j.ca, j.ft), 0, 1);
    else if (/^foot|^ball/.test(name)) leg[i] = Math.max(2.02, 1 + along(v, j.ca, j.ft));
  }
  // weld by position so UV seams smooth together, then Taubin smoothing (no shrinking) removes muscle detail
  const key = new Map<string, number>(), wid = new Int32Array(n); let m = 0;
  for (let i = 0; i < n; i++) { const k = `${P.getX(i).toFixed(4)},${P.getY(i).toFixed(4)},${P.getZ(i).toFixed(4)}`; let id = key.get(k); if (id === undefined) { id = m++; key.set(k, id); } wid[i] = id; }
  const pos = new Float32Array(m * 3); for (let i = 0; i < n; i++) { pos[wid[i] * 3] = P.getX(i); pos[wid[i] * 3 + 1] = P.getY(i); pos[wid[i] * 3 + 2] = P.getZ(i); }
  const idx = g.index!.array, nb: Set<number>[] = Array.from({ length: m }, () => new Set());
  for (let t = 0; t < idx.length; t += 3) { const a = wid[idx[t]], b = wid[idx[t + 1]], c = wid[idx[t + 2]]; nb[a].add(b).add(c); nb[b].add(a).add(c); nb[c].add(a).add(b); }
  const step = (lam: number) => { const out = new Float32Array(pos); for (let i = 0; i < m; i++) { if (!nb[i].size) continue; let x = 0, y = 0, z = 0; for (const j of nb[i]) { x += pos[j * 3]; y += pos[j * 3 + 1]; z += pos[j * 3 + 2]; } const k = nb[i].size; out[i * 3] += lam * (x / k - pos[i * 3]); out[i * 3 + 1] += lam * (y / k - pos[i * 3 + 1]); out[i * 3 + 2] += lam * (z / k - pos[i * 3 + 2]); } pos.set(out); };
  for (let it = 0; it < 30; it++) { step(0.5); step(-0.53); }
  const nrm = new Float32Array(m * 3), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let t = 0; t < idx.length; t += 3) {
    const i0 = wid[idx[t]], i1 = wid[idx[t + 1]], i2 = wid[idx[t + 2]];
    a.fromArray(pos, i0 * 3); b.fromArray(pos, i1 * 3).sub(a); c.fromArray(pos, i2 * 3).sub(a); b.cross(c);
    for (const i of [i0, i1, i2]) { nrm[i * 3] += b.x; nrm[i * 3 + 1] += b.y; nrm[i * 3 + 2] += b.z; }
  }
  const sp = new Float32Array(n * 3), sn = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const w = wid[i]; sp.set(pos.subarray(w * 3, w * 3 + 3), i * 3);
    a.fromArray(nrm, w * 3); if (a.lengthSq() < 1e-12) a.fromBufferAttribute(N, i); a.normalize(); sn.set([a.x, a.y, a.z], i * 3);
  }
  g.setAttribute('aArm', new THREE.BufferAttribute(arm, 1));
  g.setAttribute('aLeg', new THREE.BufferAttribute(leg, 1));
  g.setAttribute('aSmoothPos', new THREE.BufferAttribute(sp, 3));
  g.setAttribute('aSmoothNrm', new THREE.BufferAttribute(sn, 3));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.95, 0), 1.3);
  return g;
}

/* ---------------- retargeting: Universal Animation Library -> character ---------------- */
// Same bone names, slightly different rest poses (up to ~20 degrees at the neck). Transfer each bone's rotation
// away from rest in armature space: T_w = S_w · S_w,rest^-1 · T_w,rest, then T_local = T_w,parent^-1 · T_w.
// The pelvis keeps its height and sway, scaled to the character's leg length.
/** toSrc maps a target bone name to the library's (identity for the Quaternius characters); dstPelvis names the target's hip bone. */
export function retargetUAL(src: THREE.Object3D, dst: THREE.Object3D, clip: THREE.AnimationClip, name: string, toSrc: (n: string) => string | undefined = (n) => n, dstPelvis = 'pelvis', srcPelvis = 'pelvis'): THREE.AnimationClip {
  const bonesOf = (root: THREE.Object3D) => { const m = new Map<string, THREE.Object3D>(); root.traverse((o) => { if (o !== root && !(o as THREE.Mesh).isMesh && !m.has(o.name)) m.set(o.name, o); }); return m; };
  const S0bones = bonesOf(src), Tall = bonesOf(dst);
  const S = new Map<string, THREE.Object3D>(), T = new Map<string, THREE.Object3D>();
  for (const [n, o] of Tall) { const sn = toSrc(n); if (sn && S0bones.has(sn)) { T.set(n, o); S.set(n, S0bones.get(sn)!); } }
  const names = [...T.keys()];
  const rest = new Map<THREE.Object3D, THREE.Quaternion>(); S0bones.forEach((o) => rest.set(o, o.quaternion.clone()));
  const restP = new Map<THREE.Object3D, THREE.Vector3>(); S0bones.forEach((o) => restP.set(o, o.position.clone()));
  const armQ = (root: THREE.Object3D, o: THREE.Object3D) => root.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(o.getWorldQuaternion(new THREE.Quaternion()));
  src.updateMatrixWorld(true); dst.updateMatrixWorld(true);
  const S0 = new Map(names.map((n) => [n, armQ(src, S.get(n)!).invert()])), T0 = new Map(names.map((n) => [n, armQ(dst, T.get(n)!)]));
  const Tp0 = new Map(names.map((n) => [n, armQ(dst, T.get(n)!.parent!)]));
  const sPel = S0bones.get(srcPelvis)!, tPel = Tall.get(dstPelvis)!;
  const toArm = (root: THREE.Object3D, o: THREE.Object3D) => new THREE.Matrix4().copy(root.matrixWorld).invert().multiply(o.matrixWorld);
  const sPel0 = new THREE.Vector3().setFromMatrixPosition(toArm(src, sPel)), tPel0 = new THREE.Vector3().setFromMatrixPosition(toArm(dst, tPel));
  const tPelParentInv = toArm(dst, tPel.parent!).invert(), scale = tPel0.y / Math.max(0.01, sPel0.y);
  const mixer = new THREE.AnimationMixer(src); mixer.clipAction(clip).play();
  const fps = 30, n = Math.max(2, Math.round(clip.duration * fps) + 1), times: number[] = [];
  const vals = new Map(names.map((nm) => [nm, [] as number[]])), pel: number[] = [];
  const Tw = new Map<string, THREE.Quaternion>(), q = new THREE.Quaternion();
  for (let i = 0; i < n; i++) {
    const t = (i / (n - 1)) * clip.duration; times.push(t); mixer.setTime(t); src.updateMatrixWorld(true);
    for (const nm of names) {
      const w = armQ(src, S.get(nm)!).multiply(S0.get(nm)!).multiply(T0.get(nm)!); Tw.set(nm, w);
      const pn = T.get(nm)!.parent!.name, pw = Tw.get(pn) ?? Tp0.get(nm)!;
      q.copy(pw).invert().multiply(w); vals.get(nm)!.push(q.x, q.y, q.z, q.w);
    }
    const sp = new THREE.Vector3().setFromMatrixPosition(toArm(src, sPel)).sub(sPel0).multiplyScalar(scale).add(tPel0).applyMatrix4(tPelParentInv);
    pel.push(sp.x, sp.y, sp.z);
  }
  mixer.stopAllAction(); mixer.uncacheRoot(src); S0bones.forEach((o) => { o.quaternion.copy(rest.get(o)!); o.position.copy(restP.get(o)!); }); src.updateMatrixWorld(true);
  const tracks: THREE.KeyframeTrack[] = names.map((nm) => new THREE.QuaternionKeyframeTrack(`${nm}.quaternion`, times, vals.get(nm)!));
  tracks.push(new THREE.VectorKeyframeTrack(`${dstPelvis}.position`, times, pel));
  return new THREE.AnimationClip(name, clip.duration, tracks);
}

/* ---------------- retargeting: code-built clips ---------------- */
// Source: the game's code skeleton (every bone unrotated in rest; arms and legs straight down).
// Target bone world rotation T_w = S_w · C · W_rest, where S_w is the source bone's world rotation,
// C a pose correction (T-pose arms -> down) and W_rest the target rest rotation. That gives
// T_local = (C_parent · W_parent)^-1 · D · (C · W_rest) for each key D of the source track.
const MAP: Record<string, string> = { hips: 'pelvis', spine: 'spine_01', chest: 'spine_03', neck: 'neck_01', head: 'Head', upperArmL: 'upperarm_l', foreArmL: 'lowerarm_l', upperArmR: 'upperarm_r', foreArmR: 'lowerarm_r', thighL: 'thigh_l', shinL: 'calf_l', thighR: 'thigh_r', shinR: 'calf_r' };
function retarget(arm: THREE.Object3D, spread: number, pelvisY: number): Record<State, THREE.AnimationClip> {
  arm.updateMatrixWorld(true);
  const bone = (n: string) => { let f: THREE.Object3D | null = null; arm.traverse((o) => { if (!f && o.name === n) f = o; }); return f! as THREE.Object3D; };
  const armQ = new THREE.Quaternion(); arm.getWorldQuaternion(armQ); armQ.invert();
  const W = (o: THREE.Object3D) => armQ.clone().multiply(o.getWorldQuaternion(new THREE.Quaternion()));
  const wp = (n: string) => bone(n).getWorldPosition(new THREE.Vector3());
  const corr = new Map<string, THREE.Quaternion>();
  const fix = (b: string, child: string, want: THREE.Vector3) => corr.set(b, new THREE.Quaternion().setFromUnitVectors(wp(child).sub(wp(b)).normalize(), want.normalize()));
  fix('upperarm_l', 'lowerarm_l', new THREE.Vector3(spread, -1, 0.02)); fix('upperarm_r', 'lowerarm_r', new THREE.Vector3(-spread, -1, 0.02));
  fix('lowerarm_l', 'hand_l', new THREE.Vector3(spread * 0.5, -1, 0.12)); fix('lowerarm_r', 'hand_r', new THREE.Vector3(-spread * 0.5, -1, 0.12));
  const mapped = new Set(Object.values(MAP));
  const C = (o: THREE.Object3D): THREE.Quaternion => { for (let x: THREE.Object3D | null = o; x && x !== arm; x = x.parent) if (mapped.has(x.name)) return corr.get(x.name) || new THREE.Quaternion(); return new THREE.Quaternion(); };
  const AB: Record<string, [THREE.Quaternion, THREE.Quaternion]> = {};
  for (const [s, t] of Object.entries(MAP)) { const b = bone(t), p = b.parent!; AB[s] = [C(p).multiply(W(p)).invert(), (corr.get(t) || new THREE.Quaternion()).clone().multiply(W(b))]; }
  const pelvis = bone('pelvis'), root = pelvis.parent!, rootQ = W(root).invert(), p0 = pelvis.position.clone(), scale = pelvisY / 0.98;
  const out = {} as Record<State, THREE.AnimationClip>, q = new THREE.Quaternion();
  for (const [name, clip] of Object.entries(sourceClips()) as [State, THREE.AnimationClip][]) {
    const tracks: THREE.KeyframeTrack[] = [];
    for (const s of Object.keys(MAP)) {
      const src = clip.tracks.find((t) => t.name === `${s}.quaternion`);
      const times = src ? Array.from(src.times) : [0, clip.duration], vals: number[] = [];
      for (let k = 0; k < times.length; k++) {
        if (src) q.fromArray(src.values as any, k * 4); else q.identity();
        const r = AB[s][0].clone().multiply(q).multiply(AB[s][1]); vals.push(r.x, r.y, r.z, r.w);
      }
      tracks.push(new THREE.QuaternionKeyframeTrack(`${MAP[s]}.quaternion`, times, vals));
    }
    const hp = clip.tracks.find((t) => t.name === 'hips.position');
    if (hp) {
      const vals: number[] = [];
      for (let k = 0; k < hp.times.length; k++) { const d = new THREE.Vector3(0, (hp.values[k * 3 + 1] - 0.98) * scale, 0).applyQuaternion(rootQ); vals.push(p0.x + d.x, p0.y + d.y, p0.z + d.z); }
      tracks.push(new THREE.VectorKeyframeTrack('pelvis.position', Array.from(hp.times), vals));
    }
    out[name] = new THREE.AnimationClip(name, clip.duration, tracks);
  }
  return out;
}

/* ---------------- materials ---------------- */
const GARMENT = `
uniform float uSleeve; uniform float uLegLen; uniform float uHem; uniform float uWaist; uniform float uCollar; uniform float uChest;
// 0 skin, 1 top, 2 bottoms, 3 shoes — from bind-space height p and the arm/leg coordinates
float garmentKind(vec3 p, float arm, float leg, float sleeve, float legLen) {
  float collar = uCollar + max(0.0, abs(p.x) - 0.1) * 2.5 - max(0.0, p.z - 0.03) * 0.45 + max(0.0, -p.z) * 0.8;
  float topF = min(min(p.y - uHem, sleeve - arm), collar - p.y);
  float botF = min(uWaist - p.y, legLen - leg);
  return leg > 1.93 ? 3.0 : (topF > 0.0 ? 1.0 : (botF > 0.0 ? 2.0 : 0.0));
}
`;
const BODY_VERT_HEAD = `
attribute float aArm; attribute float aLeg; attribute vec3 aSmoothPos; attribute vec3 aSmoothNrm;
varying float vArm; varying float vLeg; varying vec3 vBind; varying float vKindV;
` + GARMENT;
const BODY_FRAG_HEAD = `
uniform vec3 uSkin; uniform vec3 uTop; uniform vec3 uBottom; uniform vec3 uShoe; uniform vec3 uShirt; uniform float uJacket; uniform float uBadge;
varying float vArm; varying float vLeg; varying vec3 vBind; varying float vKindV;
` + GARMENT;

/* ---------------- realism: per-surface lighting models from the literature ----------------
 * Injected into three's physically based lighting (RE_Direct_Physical), so they work with every light, the cascaded
 * shadows and the environment lighting. Each pixel says what it is (skin, cloth, hair) through three globals set in
 * the material's own shader patch; everything else keeps three's standard model.
 *  - Skin: an analytic fit to Penner & Borshukov's pre-integrated skin shading (GPU Pro 2, 2011). Light scattering
 *    under the skin wraps past the shadow terminator, red furthest, so shadow edges glow warm instead of cutting to grey.
 *  - Cloth: Charlie sheen (Estevez & Kulla, "Production Friendly Microfacet Sheen BRDF", 2017) with Neubelt &
 *    Pettineo's visibility term (2013): the soft bright rim that woven fabric shows at grazing angles.
 *  - Hair: Kajiya & Kay's strand model (1989) with Scheuermann's two shifted highlights (GDC 2004): a sharp white
 *    highlight and a broader one tinted by the hair colour, both stretched across the strands.
 */
export const REAL_GLOBALS = `float gSkin = 0.0; float gCloth = 0.0; float gHair = 0.0; vec3 gTint = vec3(1.0);
// Estevez & Kulla's "Charlie" sheen distribution, and Neubelt & Pettineo's visibility term
float dpCharlieD(float r, float nh) { float a = max(r * r, 0.0078125), ia = 1.0 / a, s2 = max(1.0 - nh * nh, 0.0078125); return (2.0 + ia) * pow(s2, ia * 0.5) / (2.0 * PI); }
float dpNeubeltV(float nv, float nl) { return clamp(1.0 / (4.0 * (nl + nv - nl * nv)), 0.0, 1.0); }
vec3 dpSheen(vec3 l, vec3 v, vec3 n, vec3 col, float r) { vec3 h = normalize(l + v); return col * dpCharlieD(r, clamp(dot(n, h), 0.0, 1.0)) * dpNeubeltV(clamp(dot(n, v), 0.0, 1.0), clamp(dot(n, l), 0.0, 1.0)); }
`;
let realChunk = '';
export function realLights() {
  if (realChunk) return realChunk;
  const src = THREE.ShaderChunk.lights_physical_pars_fragment, anchor = 'vec3 irradiance = dotNL * directLight.color;';
  if (!src.includes(anchor)) { console.warn('people: lighting chunk changed; realism shading off'); return (realChunk = src); }
  return (realChunk = src.replace(anchor, anchor + `
    if (gSkin > 0.0) {
      float nlw = dot(geometryNormal, directLight.direction);
      vec3 wrap = vec3(0.48, 0.2, 0.11), dif = clamp((vec3(nlw) + wrap) / (1.0 + wrap), 0.0, 1.0); dif *= dif;
      irradiance = mix(irradiance, dif * directLight.color, gSkin);
    }
    if (gCloth > 0.0) reflectedLight.directSpecular += gCloth * dotNL * directLight.color * dpSheen(directLight.direction, geometryViewDir, geometryNormal, gTint * 0.9 + 0.18, 0.38);
    if (gHair > 0.0) {
      vec3 upV = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz), T = normalize(upV - geometryNormal * dot(geometryNormal, upV));
      vec3 Hh = normalize(directLight.direction + geometryViewDir), T1 = normalize(T + geometryNormal * 0.1), T2 = normalize(T - geometryNormal * 0.14);
      float s1 = pow(sqrt(max(0.0, 1.0 - pow2(dot(T1, Hh)))), 110.0), s2 = pow(sqrt(max(0.0, 1.0 - pow2(dot(T2, Hh)))), 26.0);
      reflectedLight.directSpecular += gHair * smoothstep(0.0, 0.3, dotNL) * directLight.color * (0.3 * s1 + 0.22 * s2 * gTint);
    }`));
}
/** Add the realism globals and lighting to a fragment shader; `set` is GLSL run after the material's colour is known. */
export function patchRealism(sh: any, set: string) {
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + REAL_GLOBALS)
    .replace('#include <lights_physical_pars_fragment>', realLights())
    .replace('#include <emissivemap_fragment>', set + '\n#include <emissivemap_fragment>')
    // in shade, light scattered through skin comes back warmer: tint the skin's ambient towards red
    .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= mix(vec3(1.0), vec3(1.1, 0.97, 0.92), gSkin);\n#include <aomap_fragment>');
}
/**
 * Mixamo characters carry one ordinary texture, with no skin map. Their skin is found per pixel with Chai & Ngan's
 * YCbCr skin-colour map ("Face segmentation using skin-color map in videophone applications", 1999): skin falls in
 * Cb 77–127, Cr 133–173 whatever its tone. Soft edges keep beige clothes from switching on and off.
 */
export const SKIN_YCBCR = `{
  vec3 sc = pow(clamp(diffuseColor.rgb, 0.0, 1.0), vec3(1.0 / 2.2));
  float cb = 128.0 - 37.797 * sc.r - 74.203 * sc.g + 112.0 * sc.b, cr = 128.0 + 112.0 * sc.r - 93.786 * sc.g - 18.214 * sc.b;
  float m = smoothstep(71.0, 79.0, cb) * (1.0 - smoothstep(125.0, 133.0, cb)) * smoothstep(129.0, 137.0, cr) * (1.0 - smoothstep(171.0, 179.0, cr));
  gSkin = m * 0.9; gCloth = (1.0 - m) * 0.6; gTint = diffuseColor.rgb;
}`;
function patchBody(sh: any) {
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', '#include <common>\n' + BODY_VERT_HEAD)
    .replace('#include <beginnormal_vertex>', `
      vArm = aArm; vLeg = aLeg; vBind = position;
      float kind = garmentKind(position, aArm, aLeg, uSleeve, uLegLen); vKindV = kind;
      float cov = step(0.5, kind);
      vec3 objectNormal = normalize(mix(normal, aSmoothNrm, cov));`)
    .replace('#include <begin_vertex>', `
      // fabric hangs: shirts loosen from chest to hem, trousers widen toward the ankle, shoes are chunky
      float drape = kind < 1.5 ? 0.011 + 0.03 * clamp((uChest - position.y) / (uChest - uHem), 0.0, 1.0) + (aArm > 0.05 ? 0.006 : 0.0)
                  : (kind < 2.5 ? 0.013 + 0.026 * clamp((aLeg - 0.25) / 1.6, 0.0, 1.0) : 0.024);
      vec3 transformed = mix(position, aSmoothPos + aSmoothNrm * drape, cov);`);
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', '#include <common>\n' + BODY_FRAG_HEAD)
    .replace('#include <map_fragment>', `#include <map_fragment>
      float k = garmentKind(vBind, vArm, vLeg, uSleeve, uLegLen);
      if (k < 0.5) { diffuseColor.rgb *= uSkin; }
      else {
        vec3 c = k < 1.5 ? uTop : (k < 2.5 ? uBottom : uShoe);
        if (k < 1.5 && uJacket > 0.5 && vBind.z > 0.0 && vBind.y > uHem && abs(vBind.x) < 0.03 + max(0.0, vBind.y - (uChest - 0.12)) * 0.4) c = uShirt;
        if (k < 1.5 && uBadge > 0.5 && vBind.z > 0.0 && vBind.x > 0.07 && vBind.x < 0.12 && vBind.y > uChest - 0.07 && vBind.y < uChest - 0.01) c = vec3(1.0, 0.55, 0.03);
        if (k > 1.5 && k < 2.5 && abs(vBind.y - uWaist + 0.03) < 0.016) c *= 0.4;   // belt
        if (k > 1.5 && k < 2.5 && uLegLen - vLeg < 0.035) c *= 0.8;              // turned-up hem
        if (k < 1.5 && min(vBind.y - uHem, uSleeve - vArm) < 0.025) c *= 0.85;   // shirt hem and cuffs
        if (k > 2.5 && vBind.y < 0.03) c = mix(c, vec3(0.92), 0.85);              // soles
        diffuseColor.rgb = c;
      }`)
    .replace('#include <normal_fragment_maps>', `vec3 nBase = normal;\n#include <normal_fragment_maps>\nnormal = normalize(mix(normal, nBase, step(0.5, vKindV)));`)
    .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\nif (vKindV > 0.5) roughnessFactor = vKindV > 2.5 ? 0.45 : 0.9; else roughnessFactor = max(roughnessFactor, 0.5);`);
  patchRealism(sh, 'gSkin = 1.0 - step(0.5, k); gCloth = step(0.5, k) * (1.0 - step(2.5, k)); gTint = diffuseColor.rgb;');
}
function skinTint(G: GenderLib, hex: number) {
  const c = new THREE.Color(hex);
  return new THREE.Color(Math.min(1.05, c.r / G.skinMean.r), Math.min(1.05, c.g / G.skinMean.g), Math.min(1.05, c.b / G.skinMean.b));
}
function bodyMaterial(G: GenderLib, l: PersonLook) {
  const m = new THREE.MeshStandardMaterial({ map: G.map, normalMap: G.normalMap, roughnessMap: G.roughMap, roughness: 1, metalness: 0 });
  const u = {
    ...garment(G, l), uSkin: { value: skinTint(G, l.skin) }, uTop: { value: new THREE.Color(l.topColor) }, uBottom: { value: new THREE.Color(l.bottomColor) },
    uShoe: { value: new THREE.Color(l.shoeColor) }, uShirt: { value: new THREE.Color(l.shirt ?? 0xffffff) }, uJacket: { value: l.shirt != null ? 1 : 0 }, uBadge: { value: l.badge ? 1 : 0 },
  };
  m.userData.u = u; m.onBeforeCompile = (sh) => { Object.assign(sh.uniforms, u); patchBody(sh); }; m.customProgramCacheKey = () => 'dp-body2';
  return m;
}
function hairMaterial(G: GenderLib, color: number) {
  const m = new THREE.MeshStandardMaterial({ map: G.hairMap, normalMap: G.hairNormal, roughness: 0.72, metalness: 0 });
  const u = { uHair: { value: new THREE.Color(color) } };
  m.onBeforeCompile = (sh) => { Object.assign(sh.uniforms, u); sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uHair;').replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb *= uHair * 3.4;'); patchRealism(sh, 'gHair = 1.0; gTint = diffuseColor.rgb;'); };
  m.customProgramCacheKey = () => 'dp-hair2';
  return m;
}
function hairGeometry(lib: PeopleLib, g: Gender, styles: string[], lod: boolean) {
  const key = `${g}|${styles.join('+')}|${lod}`; let geo = lib.cache.get(key);
  if (!geo) { geo = mergeGeometries([...styles.filter((s) => lib.hair[s]).map((s) => (lod ? lib.hair[s].lod : lib.hair[s].full)), lib[g].brows], false)!; geo.computeBoundingSphere(); lib.cache.set(key, geo); }
  return geo;
}

/* ---------------- a person ---------------- */
const UP = new THREE.Vector3(0, 1, 0);
export class Person {
  root = new THREE.Group(); body: THREE.SkinnedMesh; hair: THREE.Mesh; eyes: THREE.Mesh | null = null; mixer: THREE.AnimationMixer;
  actions: Record<State, THREE.AnimationAction>; state: State = 'idle'; head: THREE.Bone; neck: THREE.Bone; look: PersonLook;
  private G: GenderLib; private lib: PeopleLib; private lookYaw = 0; private acc = 0; private far = false; private posed = false; private life: Life;
  constructor(lib: PeopleLib, look: PersonLook, opts: { eyes?: boolean } = {}) {
    const G = (this.G = lib[look.gender]); this.lib = lib; this.look = look;
    const arm = SkeletonUtils.clone(G.armature);
    const meshes: THREE.Object3D[] = []; arm.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o); });
    this.body = meshes.find((o) => o.name === 'Body') as THREE.SkinnedMesh;
    for (const o of meshes) if (o !== this.body) o.parent!.remove(o);
    this.body.geometry = G.full; this.body.material = bodyMaterial(G, look); this.body.castShadow = true; this.body.receiveShadow = true;
    this.body.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.95, 0), 1.3);
    let head: any = null, neck: any = null, chest: any = null; arm.traverse((o) => { if (o.name === 'Head') head = o; if (o.name === 'neck_01') neck = o; if (o.name === 'spine_03') chest = o; });
    this.head = head; this.neck = neck; this.life = new Life(this.root, chest, neck, head);
    this.hair = new THREE.Mesh(hairGeometry(lib, look.gender, look.hair, false), hairMaterial(G, look.hairColor)); this.hair.castShadow = true; head.add(this.hair);
    if (opts.eyes) { this.eyes = new THREE.Mesh(G.eyes, G.eyeMat); head.add(this.eyes); }
    arm.position.set(0, 0, 0); this.root.add(arm); this.root.scale.setScalar(look.height ?? 1);
    this.mixer = new THREE.AnimationMixer(arm);
    this.actions = Object.fromEntries((Object.keys(G.clips) as State[]).map((k) => [k, this.mixer.clipAction(G.clips[k])])) as Record<State, THREE.AnimationAction>;
    this.actions.idle.play(); this.mixer.update(Math.random() * 3);
  }
  /** Ground speeds (m/s) the walk and run cycles cover at normal playback. */
  get gait() { return this.G.gait; }
  set(s: State, fade = 0.25, speed = 1) {
    if (!this.actions[s]) s = s === 'sitTalk' ? 'talk' : s === 'jog' ? 'run' : 'idle';
    const a = this.actions[s]; a.timeScale = speed;
    if (s === this.state) return;
    const prev = this.actions[this.state]; a.reset().setEffectiveWeight(1).play();
    if ((s === 'walk' && this.state === 'run') || (s === 'run' && this.state === 'walk')) a.time = (prev.time / prev.getClip().duration) * a.getClip().duration;
    prev.crossFadeTo(a, fade, true); this.state = s;
  }
  /** Advance the clip; on frames the skeleton is posed, add procedural life (motion.ts) on top. */
  update(dt: number, every = 1) {
    this.acc += dt; this.posed = false; if (every > 1 && Math.random() * every > 1) return;
    this.mixer.update(this.acc); this.posed = true;
    const k = LIFE[this.state] ?? 0.5; if (k > 0 && every === 1) this.life.apply(this.acc, k); this.acc = 0;
  }
  setShadow(on: boolean) { this.body.castShadow = on; this.hair.castShadow = on; }
  /** Swap to the simplified body and hair beyond ~30 m. */
  setLOD(far: boolean) {
    if (far === this.far) return; this.far = far;
    this.body.geometry = far ? this.G.lod : this.G.full; this.hair.geometry = hairGeometry(this.lib, this.look.gender, this.look.hair, far);
    if (this.eyes) this.eyes.visible = !far;
  }
  /** Turn head and neck toward a world point, after the mixer has posed the skeleton. */
  lookAt(target: THREE.Vector3 | null, dt: number) {
    let want = 0;
    if (target) { const p = this.root.position, yaw = Math.atan2(target.x - p.x, target.z - p.z) - this.root.rotation.y; want = Math.atan2(Math.sin(yaw), Math.cos(yaw)); if (Math.abs(want) > 1.6) want = 0; want = THREE.MathUtils.clamp(want, -1, 1); }
    this.lookYaw += (want - this.lookYaw) * (1 - Math.exp(-dt * 5));
    // only on top of a fresh pose: on frames the mixer skipped, the last turn is still in the bones
    if (Math.abs(this.lookYaw) < 1e-3 || !this.posed) return;
    const pq = new THREE.Quaternion();
    for (const [b, f] of [[this.neck, 0.35], [this.head, 0.55]] as [THREE.Bone, number][]) {
      b.parent!.getWorldQuaternion(pq); const axis = UP.clone().applyQuaternion(pq.invert());
      b.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(axis, this.lookYaw * f)); b.updateMatrixWorld(true);
    }
  }
}

/* ---------------- looks ---------------- */
export const SKIN_TONES = [0xf3d3bf, 0xe7bfa0, 0xd29f7c, 0xb07a55, 0x8d5b3c, 0x6e4430, 0x55331f];
const HAIR_COLOURS = [0x16110d, 0x2b1d14, 0x4a3020, 0x6e4a2c, 0xa8814f, 0xd9bf8a, 0x8a8a8a, 0x5a2a1a];
// no beige, tan or brown tops: from a distance they read as bare skin
const TOPS = [0x3a6ea5, 0xb8453b, 0x2f7d5f, 0xd9a441, 0x6b4c8a, 0xe8e4da, 0x2b3446, 0xc96f90, 0x4f8fa0, 0x556b2f, 0xf2f2f2, 0x1f2328, 0x7a2f45, 0x2f5f8a];
const BOTTOMS = [0x2b3446, 0x3d3a36, 0x4a5a7a, 0x6b5f4f, 0x1f2328, 0x7a6a58, 0x3b4a5e, 0xc9bfa8];
const SHOES = [0x1d1d1d, 0x3b2a1f, 0xeeeeee, 0x5a3a28, 0x2b3446];
export function randomPersonLook(r: () => number, over: Partial<PersonLook> = {}): PersonLook {
  const pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)];
  const gender: Gender = over.gender ?? (r() < 0.5 ? 'm' : 'f');
  return {
    gender, skin: pick(SKIN_TONES), hair: pick(HAIR_STYLES[gender]), hairColor: pick(HAIR_COLOURS), top: r() < 0.55 ? 'tee' : 'long', topColor: pick(TOPS),
    bottom: r() < 0.82 ? 'trousers' : 'shorts', bottomColor: pick(BOTTOMS), shoeColor: pick(SHOES), height: 0.95 + r() * 0.08, ...over,
  };
}

/* ---------------- crowd: baked walk cycle, one instanced draw per body type ---------------- */
// The walk clip is sampled into float textures (positions and normals for every vertex, 24 frames per step
// cycle). Each walker is an instance that reads its own frame in the vertex shader, so a crowd of any size
// costs four draw calls (plus four in the shadow pass) instead of two or three per person.
const VAT_W = 1024, VAT_F = 24;
/** Long motion-capture clips are baked over a window of this many seconds (24 frames over 8 s would stutter). */
const VAT_SPAN = 3.2;
const span = (c: THREE.AnimationClip) => Math.min(c.duration, VAT_SPAN);
/** Clips baked for the crowd, in texture order. An instance picks one with clip*10 + cycles-per-second in iD.w. */
export const CROWD_CLIPS: State[] = ['walk', 'idle', 'talk', 'sit', 'type', 'sitTalk', 'phone'];
/** A crowd clip, or the nearest built-in one when the optional Mixamo work clips (workanims.glb) are not shipped. */
const crowdClip = (G: GenderLib, st: State) => G.clips[st] ?? G.clips[st === 'sitTalk' ? 'talk' : st === 'type' ? 'sit' : 'idle'] ?? G.clips.idle;
// six body/hair types: McDonnell et al. ("Clone Attack!", SIGGRAPH 2008; "Eye-catching crowds", 2009) found people spot clones
// by the head and upper body first, so variety goes there (hair styles here, top colours per member)
const CROWD_TYPES: [Gender, string[]][] = [['m', ['SimpleParted']], ['m', ['Buzzed', 'Beard']], ['f', ['Long']], ['f', ['Buns']], ['m', ['SimpleParted', 'Beard']], ['f', ['BuzzedFemale']]];
function drapeJS(G: GenderLib, kind: number, y: number, arm: number, leg: number) {
  if (kind === 1) return 0.011 + 0.03 * THREE.MathUtils.clamp((G.cut.chest - y) / (G.cut.chest - G.cut.hem), 0, 1) + (arm > 0.05 ? 0.006 : 0);
  if (kind === 2) return 0.013 + 0.026 * THREE.MathUtils.clamp((leg - 0.25) / 1.6, 0, 1);
  return 0.024;
}
function kindJS(G: GenderLib, p: THREE.Vector3, arm: number, leg: number, sleeve: number, legLen: number) {
  const collar = G.cut.collar + Math.max(0, Math.abs(p.x) - 0.1) * 2.5 - Math.max(0, p.z - 0.03) * 0.45 + Math.max(0, -p.z) * 0.8;
  const topF = Math.min(p.y - G.cut.hem, sleeve - arm, collar - p.y), botF = Math.min(G.cut.waist - p.y, legLen - leg);
  return leg > 1.93 ? 3 : topF > 0 ? 1 : botF > 0 ? 2 : 0;
}
function bakeType(lib: PeopleLib, g: Gender, hair: string[]) {
  const G = lib[g], arm = SkeletonUtils.clone(G.armature);
  let body: THREE.SkinnedMesh | null = null, head: THREE.Object3D | null = null;
  arm.traverse((o) => { if (o.name === 'Body') body = o as THREE.SkinnedMesh; if (o.name === 'Head') head = o; });
  const bm = body! as THREE.SkinnedMesh, geo = G.lod, hg = hairGeometry(lib, g, hair, true);
  const n = geo.attributes.position.count, nh = hg.attributes.position.count, N = n + nh, rows = Math.ceil(N / VAT_W);
  const P = geo.attributes.position, Nm = geo.attributes.normal, SP = geo.attributes.aSmoothPos, SN = geo.attributes.aSmoothNrm, A = geo.attributes.aArm, L = geo.attributes.aLeg;
  const SI = geo.attributes.skinIndex, SW = geo.attributes.skinWeight;
  // rest shapes: clothed everywhere a long-sleeved top, trousers and shoes would cover
  const base = new Float32Array(n * 3), baseN = new Float32Array(n * 3), v = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    v.fromBufferAttribute(P, i); const k = kindJS(G, v, A.getX(i), L.getX(i), 1.96, 1.9);
    if (k) { const d = drapeJS(G, k, v.y, A.getX(i), L.getX(i)); base.set([SP.getX(i) + SN.getX(i) * d, SP.getY(i) + SN.getY(i) * d, SP.getZ(i) + SN.getZ(i) * d], i * 3); baseN.set([SN.getX(i), SN.getY(i), SN.getZ(i)], i * 3); }
    else { base.set([v.x, v.y, v.z], i * 3); baseN.set([Nm.getX(i), Nm.getY(i), Nm.getZ(i)], i * 3); }
  }
  const NF = VAT_F * CROWD_CLIPS.length, pos = new Float32Array(VAT_W * rows * NF * 4), nrm = new Float32Array(VAT_W * rows * NF * 4);
  const mixer = new THREE.AnimationMixer(arm);
  const bones = bm.skeleton.bones, invs = bm.skeleton.boneInverses, mats = bones.map(() => new THREE.Matrix4());
  const M = new THREE.Matrix4(), e = M.elements, tmp = new THREE.Vector3(), tn = new THREE.Vector3(), nmat = new THREE.Matrix3();
  for (let f = 0; f < NF; f++) {
    const clip = crowdClip(G, CROWD_CLIPS[Math.floor(f / VAT_F)]);
    if (f % VAT_F === 0) { mixer.stopAllAction(); mixer.clipAction(clip).play(); }
    mixer.setTime(((f % VAT_F) / VAT_F) * span(clip)); arm.updateMatrixWorld(true);
    bones.forEach((b, j) => mats[j].multiplyMatrices(b.matrixWorld, invs[j]));
    const off = f * rows * VAT_W;
    for (let i = 0; i < n; i++) {
      e.fill(0);
      for (let k = 0; k < 4; k++) { const w = SW.getComponent(i, k); if (w <= 0) continue; const me = mats[SI.getComponent(i, k)].elements; for (let q = 0; q < 16; q++) e[q] += me[q] * w; }
      tmp.fromArray(base, i * 3).applyMatrix4(M); tn.fromArray(baseN, i * 3).applyMatrix3(nmat.setFromMatrix4(M)).normalize();
      pos.set([tmp.x, tmp.y, tmp.z, 1], (off + i) * 4); nrm.set([tn.x, tn.y, tn.z, 0], (off + i) * 4);
    }
    const hw = (head! as THREE.Object3D).matrixWorld; nmat.setFromMatrix4(hw);
    for (let i = 0; i < nh; i++) {
      tmp.fromBufferAttribute(hg.attributes.position, i).applyMatrix4(hw); tn.fromBufferAttribute(hg.attributes.normal, i).applyMatrix3(nmat).normalize();
      pos.set([tmp.x, tmp.y, tmp.z, 1], (off + n + i) * 4); nrm.set([tn.x, tn.y, tn.z, 0], (off + n + i) * 4);
    }
  }
  // half floats: millimetre precision over a person, half the memory of full floats
  const tex = (d: Float32Array) => { const h = new Uint16Array(d.length); for (let i = 0; i < d.length; i++) h[i] = THREE.DataUtils.toHalfFloat(d[i]); const t = new THREE.DataTexture(h, VAT_W, rows * NF, THREE.RGBAFormat, THREE.HalfFloatType); t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true; return t; };
  // static attributes for shading: uv, arm/leg coordinates, bind position, hair flag
  const out = new THREE.BufferGeometry();
  const cat = (a: ArrayLike<number>, b: ArrayLike<number>) => { const r = new Float32Array(a.length + b.length); r.set(a); r.set(b, a.length); return r; };
  const zeros = (k: number) => new Float32Array(k);
  // glTF attributes may be interleaved views into a shared buffer: copy element by element, never .array
  const flat = (a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute) => { const r = new Float32Array(a.count * a.itemSize), g4 = ['getX', 'getY', 'getZ', 'getW'] as const; for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) r[i * a.itemSize + k] = (a as any)[g4[k]](i); return r; };
  const hairPos0 = pos.slice(n * 4, (n + nh) * 4).filter((_, i) => i % 4 !== 3);
  out.setAttribute('position', new THREE.BufferAttribute(cat(flat(P), hairPos0), 3));
  out.setAttribute('aBind', new THREE.BufferAttribute(cat(flat(P), hairPos0), 3));
  out.setAttribute('uv', new THREE.BufferAttribute(cat(flat(geo.attributes.uv), zeros(nh * 2)), 2));
  out.setAttribute('aArm', new THREE.BufferAttribute(cat(flat(A), zeros(nh)), 1));
  out.setAttribute('aLeg', new THREE.BufferAttribute(cat(flat(L), zeros(nh)), 1));
  out.setAttribute('aHair', new THREE.BufferAttribute(cat(zeros(n), new Float32Array(nh).fill(1)), 1));
  const bi = geo.index!.array, hi = hg.index!.array, idx = new Uint32Array(bi.length + hi.length); idx.set(bi); for (let i = 0; i < hi.length; i++) idx[bi.length + i] = hi[i] + n;
  out.setIndex(new THREE.BufferAttribute(idx, 1)); out.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
  return { geo: out, pos: tex(pos), nrm: tex(nrm), rows, G };
}
const VAT_VERT = `
attribute vec3 aBind; attribute float aArm; attribute float aLeg; attribute float aHair;
attribute vec4 iA; attribute vec4 iB; attribute vec4 iC; attribute vec4 iD;
uniform sampler2D uVatP; uniform sampler2D uVatN; uniform float uRows; uniform float uT;
varying vec3 vBind; varying float vArm; varying float vLeg; varying float vHair; varying vec4 vA; varying vec4 vB; varying vec3 vSkin; varying vec3 vHairC;
vec3 vat(sampler2D t, float frame) { int i = gl_VertexID; return texelFetch(t, ivec2(i % ${VAT_W}, i / ${VAT_W} + int(frame) * int(uRows)), 0).xyz; }
`;
const VAT_FRAG = `
uniform float uHem; uniform float uWaist; uniform float uCollar; uniform float uChest; uniform float uSleeve; uniform float uLegLen;
varying vec3 vBind; varying float vArm; varying float vLeg; varying float vHair; varying vec4 vA; varying vec4 vB; varying vec3 vSkin; varying vec3 vHairC;
` + GARMENT.split('\n').slice(2).join('\n');
const VAT_FRAME = `
  float vClip = floor(iD.w / 10.0), vRate = iD.w - vClip * 10.0;
  float fr = fract(uT * vRate + iC.w) * ${VAT_F}.0; float f0 = floor(fr); float fa = fr - f0;
  float fA = vClip * ${VAT_F}.0 + f0, fB = vClip * ${VAT_F}.0 + mod(f0 + 1.0, ${VAT_F}.0);`;
const VAT_BEGIN = VAT_FRAME + `
  vec3 transformed = mix(vat(uVatP, fA), vat(uVatP, fB), fa);`;
function crowdMaterial(T: ReturnType<typeof bakeType>, uT: { value: number }) {
  const G = T.G, u = { uVatP: { value: T.pos }, uVatN: { value: T.nrm }, uRows: { value: T.rows }, uT, uHem: { value: G.cut.hem }, uWaist: { value: G.cut.waist }, uCollar: { value: G.cut.collar }, uChest: { value: G.cut.chest }, uSleeve: { value: 0 }, uLegLen: { value: 0 } };
  const m = new THREE.MeshStandardMaterial({ map: G.map, roughness: 0.85, metalness: 0 });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + VAT_VERT)
      .replace('#include <beginnormal_vertex>', `
        ${VAT_FRAME}
        vec3 objectNormal = normalize(mix(vat(uVatN, fA), vat(uVatN, fB), fa));
        vBind = aBind; vArm = aArm; vLeg = aLeg; vHair = aHair; vA = iA; vB = iB; vSkin = iC.rgb; vHairC = iD.rgb;`)
      .replace('#include <begin_vertex>', 'vec3 transformed = mix(vat(uVatP, fA), vat(uVatP, fB), fa);');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + VAT_FRAG)
      .replace('#include <map_fragment>', `#include <map_fragment>
        if (vHair > 0.5) diffuseColor.rgb = vHairC * (0.8 + 0.2 * fract(sin(dot(vBind.xz, vec2(91.7, 37.3))) * 4375.5));
        else {
          float k = garmentKind(vBind, vArm, vLeg, vA.w, vB.w);
          if (k < 0.5) diffuseColor.rgb *= vSkin;
          else {
            vec3 c = k < 1.5 ? vA.rgb : (k < 2.5 ? vB.rgb : vec3(0.05));
            if (k > 1.5 && k < 2.5 && abs(vBind.y - uWaist + 0.03) < 0.016) c *= 0.4;
            if (k > 2.5 && vBind.y < 0.03) c = vec3(0.85);
            diffuseColor.rgb = c;
          }
        }`);
    patchRealism(sh, `if (vHair > 0.5) { gHair = 1.0; } else { float kk = garmentKind(vBind, vArm, vLeg, vA.w, vB.w); gSkin = 1.0 - step(0.5, kk); gCloth = step(0.5, kk) * (1.0 - step(2.5, kk)); }
      gTint = diffuseColor.rgb;`);
  };
  m.customProgramCacheKey = () => 'dp-crowd2';
  const d = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  d.onBeforeCompile = (sh) => { Object.assign(sh.uniforms, u); sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + VAT_VERT).replace('#include <begin_vertex>', VAT_BEGIN); };
  d.customProgramCacheKey = () => 'dp-crowd-depth';
  return { m, d };
}
export type CrowdSpec = { clip: State; speed?: number };
const LOOK_ATTRS = ['iA', 'iB', 'iC', 'iD'] as const;
/** Stand-in for a crowd member placed by game code: position, facing and visibility are read every frame. */
export class CrowdHandle {
  root = new THREE.Object3D(); state: State; constructor(public i: number, clip: State) { this.state = clip; }
  set(..._a: unknown[]) {} update(..._a: unknown[]) {} lookAt(..._a: unknown[]) {} setShadow(..._a: unknown[]) {} setLOD(..._a: unknown[]) {}
  get mixer() { return { update: (..._a: unknown[]) => {} }; }
}
export class Crowd {
  meshes: THREE.InstancedMesh[] = []; slots: { type: number; idx: number; height: number }[] = []; uT = { value: 0 };
  // per member: last placed matrix, feet position and visibility; per type: the members' looks (iA..iD) as built
  private mats!: Float32Array; private xz!: Float32Array; private vis!: Uint8Array; private looks: Float32Array[][] = []; private sph = new THREE.Sphere();
  private m4 = new THREE.Matrix4(); private q = new THREE.Quaternion(); private p = new THREE.Vector3(); private s = new THREE.Vector3(); private Y = new THREE.Vector3(0, 1, 0);
  constructor(lib: PeopleLib, scene: THREE.Scene, specs: CrowdSpec[], r: () => number) {
    const count = specs.length, per = CROWD_TYPES.map(() => 0); for (let i = 0; i < count; i++) per[i % CROWD_TYPES.length]++;
    const fill: number[] = CROWD_TYPES.map(() => 0);
    CROWD_TYPES.forEach(([g, hair], t) => {
      if (!per[t]) return;
      const T = bakeType(lib, g, hair), { m, d } = crowdMaterial(T, this.uT), geo = T.geo.clone();
      const mk = () => new THREE.InstancedBufferAttribute(new Float32Array(per[t] * 4), 4);
      geo.setAttribute('iA', mk()); geo.setAttribute('iB', mk()); geo.setAttribute('iC', mk()); geo.setAttribute('iD', mk());
      const im = new THREE.InstancedMesh(geo, m, per[t]); im.customDepthMaterial = d; im.castShadow = true; im.receiveShadow = true; im.frustumCulled = false;
      for (let k = 0; k < per[t]; k++) im.setMatrixAt(k, new THREE.Matrix4().makeScale(0, 0, 0));
      scene.add(im); this.meshes[t] = im;
    });
    for (let i = 0; i < count; i++) {
      const t = i % CROWD_TYPES.length, idx = fill[t]++, look = randomPersonLook(r, { gender: CROWD_TYPES[t][0] }), G = lib[look.gender], geo = this.meshes[t].geometry;
      const top = new THREE.Color(look.topColor), bot = new THREE.Color(look.bottomColor), skin = skinTint(G, look.skin), hc = new THREE.Color(look.hairColor);
      const sp = specs[i], ci = Math.max(0, CROWD_CLIPS.indexOf(sp.clip)), dur = span(crowdClip(G, CROWD_CLIPS[ci]));
      // walk: the clip covers 1.4 m/s at normal playback; others play near normal speed with a little variety
      const rate = sp.clip === 'walk' ? (sp.speed ?? 1.4) / G.gait.walk / dur : (0.85 + r() * 0.3) / dur;
      (geo.attributes.iA as THREE.InstancedBufferAttribute).setXYZW(idx, top.r, top.g, top.b, look.top === 'long' ? 1.96 : 0.42);
      (geo.attributes.iB as THREE.InstancedBufferAttribute).setXYZW(idx, bot.r, bot.g, bot.b, look.bottom === 'trousers' ? 1.9 : 0.5);
      (geo.attributes.iC as THREE.InstancedBufferAttribute).setXYZW(idx, skin.r, skin.g, skin.b, r());
      (geo.attributes.iD as THREE.InstancedBufferAttribute).setXYZW(idx, hc.r, hc.g, hc.b, ci * 10 + Math.min(9.9, rate));
      this.slots.push({ type: t, idx, height: look.height ?? 1 });
    }
    this.mats = new Float32Array(count * 16); this.xz = new Float32Array(count * 2); this.vis = new Uint8Array(count);
    this.meshes.forEach((im, t) => { if (im) { this.looks[t] = LOOK_ATTRS.map((a) => (im.geometry.attributes[a].array as Float32Array).slice()); im.count = 0; } });
  }
  /** Place member i (feet position and facing); hidden members are scaled to zero. */
  place(i: number, x: number, y: number, z: number, yaw: number, visible: boolean) {
    const s = this.slots[i], k = visible ? s.height : 0;
    this.m4.compose(this.p.set(x, y, z), this.q.setFromAxisAngle(this.Y, yaw), this.s.set(k, k, k)); this.m4.toArray(this.mats, i * 16);
    this.xz[i * 2] = x; this.xz[i * 2 + 1] = z; this.vis[i] = visible ? 1 : 0;
  }
  update(dt: number) { this.uT.value += dt; }
  /** Draw only visible members whose body or shadow is inside the view: they are packed at the front of each mesh, so hidden ones
   *  cost no vertex work. `shadow` is the ground offset of a shadow per metre of height (zero without shadows). */
  cull(frustum: THREE.Frustum, shadow: THREE.Vector3) {
    const H = 2, reach = shadow.length() * H;
    const n = this.meshes.map(() => 0);
    this.slots.forEach((s, i) => {
      if (!this.vis[i]) return; this.sph.center.set(this.xz[i * 2], 1, this.xz[i * 2 + 1]).addScaledVector(shadow, H / 2); this.sph.radius = 2.5 + reach / 2;
      if (!frustum.intersectsSphere(this.sph)) return;
      const im = this.meshes[s.type], j = n[s.type]++; (im.instanceMatrix.array as Float32Array).set(this.mats.subarray(i * 16, i * 16 + 16), j * 16);
      LOOK_ATTRS.forEach((a, k) => (im.geometry.attributes[a].array as Float32Array).set(this.looks[s.type][k].subarray(s.idx * 4, s.idx * 4 + 4), j * 4));
    });
    this.meshes.forEach((im, t) => { if (!im) return; im.count = n[t]; im.instanceMatrix.needsUpdate = true; for (const a of LOOK_ATTRS) (im.geometry.attributes[a] as THREE.InstancedBufferAttribute).needsUpdate = true; });
  }
}
