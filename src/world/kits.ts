// Textured Kenney kits (City Kit Suburban, Industrial, Roads; CC0), built into suburban.glb, industrial.glb and
// roadkit.glb by scripts/build-kenney-kits.mjs. Every model in a kit samples one shared colour texture, so all
// placed copies merge into one mesh per kit and 120 m chunk: one draw call per chunk, and chunks off screen are culled.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { loadKitGLB } from './citykit';

export type TexModel = { geo: THREE.BufferGeometry; size: THREE.Vector3; min: THREE.Vector3 };
export type TexKit = { name: string; material: THREE.MeshStandardMaterial; models: Record<string, TexModel> };

/** Position, normal and uv in floats, with the node transform and dequantization baked in. */
function bake(m: THREE.Mesh) {
  const g = new THREE.BufferGeometry();
  for (const [a, k] of [['position', 3], ['normal', 3], ['uv', 2]] as const) {
    const src = m.geometry.getAttribute(a) as THREE.BufferAttribute; if (!src) continue;
    const arr = new Float32Array(src.count * k); for (let i = 0; i < src.count; i++) for (let j = 0; j < k; j++) arr[i * k + j] = src.getComponent(i, j);
    g.setAttribute(a, new THREE.BufferAttribute(arr, k));
  }
  if (m.geometry.index) g.setIndex(m.geometry.index.clone());
  g.applyMatrix4(m.matrixWorld);
  return g.index ? g.toNonIndexed() : g;
}

export async function loadTexKit(base: string, name: string): Promise<TexKit> {
  const gltf = await loadKitGLB(base, name), models: Record<string, TexModel> = {}; let map: THREE.Texture | null = null;
  for (const node of gltf.scene.children) {
    const gs: THREE.BufferGeometry[] = [];
    node.traverse((o) => { const m = o as THREE.Mesh; if (!m.isMesh) return; gs.push(bake(m)); map ||= (m.material as THREE.MeshStandardMaterial).map; });
    if (!gs.length) continue;
    const geo = gs.length > 1 ? mergeGeometries(gs)! : gs[0]; geo.computeBoundingBox();
    // GLTFLoader renames a node whose name repeats (each model's inner node shares the file name); the original is in userData.name
    const b = geo.boundingBox!; models[node.userData.name || node.name] = { geo, size: b.getSize(new THREE.Vector3()), min: b.min.clone() };
  }
  if (map) { (map as THREE.Texture).colorSpace = THREE.SRGBColorSpace; (map as THREE.Texture).magFilter = THREE.NearestFilter; (map as THREE.Texture).anisotropy = 4; }
  const material = new THREE.MeshStandardMaterial({ map, roughness: 0.82, metalness: 0.05, envMapIntensity: 0.7 }); material.name = 'kit-' + name;
  return { name, material, models };
}

/** Collects placed copies of kit models and merges them by 120 m chunk. */
export class KitScatter {
  private chunks = new Map<string, THREE.BufferGeometry[]>(); count = 0;
  constructor(public kit: TexKit, private chunk = 120) {}
  has(name: string) { return !!this.kit.models[name]; }
  /** Footprint in metres (x, z) and height of a model at scale s. */
  size(name: string, s: number) { const m = this.kit.models[name]; return { w: m.size.x * s, h: m.size.y * s, d: m.size.z * s }; }
  /** Place model `name` centred on (x, z), turned by ry, scaled by s, standing on y. Returns its axis-aligned box. */
  add(name: string, x: number, z: number, ry = 0, s = 1, y = 0) {
    const m = this.kit.models[name]; if (!m) return null;
    const cx = m.min.x + m.size.x / 2, cz = m.min.z + m.size.z / 2;
    const mat = new THREE.Matrix4().makeTranslation(x, y, z).multiply(new THREE.Matrix4().makeRotationY(ry)).multiply(new THREE.Matrix4().makeScale(s, s, s)).multiply(new THREE.Matrix4().makeTranslation(-cx, -m.min.y, -cz));
    const g = m.geo.clone().applyMatrix4(mat), key = Math.floor(x / this.chunk) + ',' + Math.floor(z / this.chunk);
    let list = this.chunks.get(key); if (!list) this.chunks.set(key, (list = [])); list.push(g); this.count++;
    g.computeBoundingBox(); const b = g.boundingBox!; return { x0: b.min.x, x1: b.max.x, z0: b.min.z, z1: b.max.z, h: b.max.y };
  }
  /** Merge and add to the parent: one mesh per chunk, casting and receiving shadows. */
  build(parent: THREE.Object3D) {
    const out: THREE.Mesh[] = [];
    for (const [key, gs] of this.chunks) {
      const g = mergeGeometries(gs)!; gs.forEach((x) => x.dispose()); g.computeBoundingSphere();
      const mesh = new THREE.Mesh(g, this.kit.material); mesh.name = this.kit.name + '|' + key; mesh.castShadow = mesh.receiveShadow = true; mesh.userData.keep = true; parent.add(mesh); out.push(mesh);
    }
    this.chunks.clear(); return out;
  }
}
