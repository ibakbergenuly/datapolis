// Kenney Nature Kit trees and plants (CC0, built into nature.glb by scripts/build-nature-kit.mjs).
// Each model keeps one part per source material, tagged leaf, bark or accent; the city paints leaf and bark in
// its own palette and keeps accent colours (petals, autumn leaves) from the kit.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { loadKitGLB, bakedGeometry } from './citykit';

export type NaturePart = { slot: 'leaf' | 'bark' | 'accent'; color: THREE.Color; geo: THREE.BufferGeometry };
export type NatureKit = Record<string, { height: number; parts: NaturePart[] }>;

export async function loadNature(base: string): Promise<NatureKit> {
  const gltf = await loadKitGLB(base, 'nature'), kit: NatureKit = {};
  for (const node of gltf.scene.children) {
    const name = node.userData.name || node.name, parts: NaturePart[] = [], box = new THREE.Box3();
    node.traverse((o) => {
      const m = o as THREE.Mesh; if (!m.isMesh) return;
      const mat = m.material as THREE.MeshStandardMaterial, geo = bakedGeometry(m);
      geo.computeBoundingBox(); box.union(geo.boundingBox!);
      parts.push({ slot: (mat.name || 'accent') as NaturePart['slot'], color: mat.color.clone(), geo });
    });
    kit[name] = { height: box.max.y, parts };
  }
  return kit;
}

/** Ground footprint radius (m) of a model scaled to `height`: the widest trunk or root within 0.6 m of the ground. */
export function natureFootprint(kit: NatureKit, name: string, height: number) {
  const k = kit[name], s = height / k.height; let r = 0;
  for (const p of k.parts) {
    if (p.slot !== 'bark') continue; const a = p.geo.attributes.position;
    for (let i = 0; i < a.count; i++) if (a.getY(i) * s < 0.6) r = Math.max(r, Math.hypot(a.getX(i), a.getZ(i)) * s);
  }
  return r;
}

/** One vertex-coloured geometry, scaled to `height` metres. Leaf and bark take the given colours; accents keep the kit's. */
export function natureGeometry(kit: NatureKit, name: string, height: number, paint: { leaf?: number; bark?: number } = {}) {
  const k = kit[name], s = height / k.height;
  const gs = k.parts.map((p) => {
    const g = p.geo.clone().scale(s, s, s), n = g.attributes.position.count, arr = new Float32Array(n * 3);
    const hex = p.slot === 'leaf' ? paint.leaf : p.slot === 'bark' ? paint.bark : undefined, c = hex !== undefined ? new THREE.Color(hex) : p.color;
    for (let i = 0; i < n; i++) arr.set([c.r, c.g, c.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3)); return g;
  });
  return mergeGeometries(gs)!;
}
