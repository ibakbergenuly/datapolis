// Kenney City Kit buildings (CC0, built into citykit.glb by scripts/build-city-kit.mjs).
// Each model has up to six material slots (wall, border, door, roof, trim, window). Placed buildings are merged
// into one mesh per slot and 180 m chunk, with a per-building tint: few draw calls, and off-screen chunks are culled.
// Windows glow at night; each building gets its own share of lit windows.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const SLOTS = ['wall', 'border', 'door', 'roof', 'trim', 'window'] as const;
type Slot = (typeof SLOTS)[number];
export type KitModel = { name: string; size: THREE.Vector3; parts: Partial<Record<Slot, THREE.BufferGeometry>> };
export type CityKit = Record<string, KitModel>;

/** Load a meshopt-compressed GLB from the artifact (`<name>.glb.js`, base64) or, in development, from `<name>.glb`. */
export async function loadKitGLB(base: string, name: string) {
  let buf: ArrayBuffer;
  try {
    const mod = await import(/* @vite-ignore */ new URL(name + '.glb.js', base).href);
    const bin = atob(mod.default), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i); buf = u8.buffer;
  } catch {
    const res = await fetch(new URL(name + '.glb', base).href); if (!res.ok) throw new Error(`${name}.glb: HTTP ${res.status}`); buf = await res.arrayBuffer();
  }
  const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(buf, '');
  gltf.scene.updateMatrixWorld(true);
  return gltf;
}
/** Float position and normal, with the node transform and the dequantization baked in. */
export function bakedGeometry(m: THREE.Mesh) {
  const g = new THREE.BufferGeometry();
  for (const a of ['position', 'normal']) {
    const src = m.geometry.getAttribute(a) as THREE.BufferAttribute, arr = new Float32Array(src.count * 3);
    for (let i = 0; i < src.count; i++) for (let k = 0; k < 3; k++) arr[i * 3 + k] = src.getComponent(i, k);
    g.setAttribute(a, new THREE.BufferAttribute(arr, 3));
  }
  g.setIndex(m.geometry.index); g.applyMatrix4(m.matrixWorld);
  return g.index ? g.toNonIndexed() : g;
}

export async function loadCityKit(base: string): Promise<CityKit> {
  const gltf = await loadKitGLB(base, 'citykit');
  const kit: CityKit = {};
  for (const node of gltf.scene.children) {
    const name = node.userData.name || node.name, parts: KitModel['parts'] = {}, box = new THREE.Box3();
    node.traverse((o) => {
      const m = o as THREE.Mesh; if (!m.isMesh) return;
      const slot = ((m.material as THREE.Material).name || 'wall') as Slot, ng = bakedGeometry(m); parts[slot] = parts[slot] ? mergeGeometries([parts[slot]!, ng])! : ng;
      ng.computeBoundingBox(); box.union(ng.boundingBox!);
    });
    kit[name] = { name, size: box.getSize(new THREE.Vector3()), parts };
  }
  return kit;
}

/** Collects placed buildings, then builds the six merged meshes. */
export class KitCity {
  /** Placed geometry by slot and 180 m chunk, merged per chunk so off-screen buildings are culled. */
  private pieces = new Map<string, { slot: Slot; gs: THREE.BufferGeometry[] }>();
  windowMat: THREE.MeshStandardMaterial;
  constructor(private kit: CityKit) {
    this.windowMat = new THREE.MeshStandardMaterial({ color: 0x8fb4cf, roughness: 0.12, metalness: 0.4, envMapIntensity: 1.5, emissive: 0xffd9a0, emissiveIntensity: 0, vertexColors: true });
    // per-building lit share: the vertex colour's alpha-free red channel is reused as a "lit" weight for the glow
    this.windowMat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aLit; varying float vLit;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLit = aLit;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vLit;').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= vLit;');
    };
    this.windowMat.customProgramCacheKey = () => 'dp-kit-window';
  }
  has(name: string) { return !!this.kit[name]; }
  size(name: string) { return this.kit[name].size; }
  /** Place a model: feet centre (x, z), facing yaw (its +z side towards (sin yaw, cos yaw)), scale (uniform or x,y,z). */
  add(name: string, x: number, z: number, yaw: number, s: number | [number, number, number], tint: { wall: number; border: number; roof?: number }, lit: number) {
    const k = this.kit[name]; if (!k) return;
    const [sx, sy, sz] = typeof s === 'number' ? [s, s, s] : s;
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, 0, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), new THREE.Vector3(sx, sy, sz));
    const colours: Record<Slot, number> = { wall: tint.wall, border: tint.border, door: 0x2a2f38, roof: tint.roof ?? 0x6f7378, trim: 0x8d949c, window: 0xffffff };
    for (const slot of SLOTS) {
      const g = k.parts[slot]; if (!g) continue;
      const c = g.clone().applyMatrix4(m), n = c.attributes.position.count, col = new THREE.Color(colours[slot]), arr = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) arr.set([col.r, col.g, col.b], i * 3);
      c.setAttribute('color', new THREE.BufferAttribute(arr, 3));
      if (slot === 'window') c.setAttribute('aLit', new THREE.BufferAttribute(new Float32Array(n).fill(lit), 1));
      const key = slot + '|' + Math.floor(x / 180) + ',' + Math.floor(z / 180); let p = this.pieces.get(key); if (!p) this.pieces.set(key, (p = { slot, gs: [] })); p.gs.push(c);
    }
  }
  build(): THREE.Group {
    const out = new THREE.Group(); out.name = 'citykit';
    const mat = (slot: Slot) => slot === 'window' ? this.windowMat : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: slot === 'trim' ? 0.45 : 0.88, metalness: slot === 'trim' ? 0.5 : 0, envMapIntensity: 0.7 });
    const mats = new Map<Slot, THREE.Material>();
    for (const { slot, gs } of this.pieces.values()) {
      const g = mergeGeometries(gs); if (!g) continue; g.computeBoundingSphere();
      if (!mats.has(slot)) mats.set(slot, mat(slot));
      const mesh = new THREE.Mesh(g, mats.get(slot)!); mesh.castShadow = slot !== 'window'; mesh.receiveShadow = true; mesh.name = 'kit|' + slot; out.add(mesh);
    }
    return out;
  }
}
