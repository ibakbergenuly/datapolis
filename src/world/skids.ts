// Tyre marks: a ring buffer of dark strips on the road, laid while a tyre slides. One draw call; old marks are overwritten.
import * as THREE from 'three';

export class Skids {
  mesh: THREE.Mesh; private pos: Float32Array; private a: Float32Array; private next = 0; private last: (number[] | null)[] = [null, null];
  constructor(scene: THREE.Scene, private n = 700) {
    this.pos = new Float32Array(n * 12); this.a = new Float32Array(n * 16); const idx: number[] = []; for (let i = 0; i < n; i++) { const v = i * 4; idx.push(v, v + 1, v + 2, v, v + 2, v + 3); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(this.a, 4)); g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 1; scene.add(this.mesh);
  }
  /** The rear tyres' contact points this frame; strength 0 lifts them off. */
  lay(points: [number, number][], rx: number, rz: number, strength: number) {
    let dirty = false;
    points.forEach(([x, z], k) => {
      if (strength <= 0) { this.last[k] = null; return; }
      const w = 0.11, cur = [x - rx * w, z - rz * w, x + rx * w, z + rz * w], l = this.last[k]; if (!l) { this.last[k] = cur; return; }
      const d = Math.hypot(cur[0] - l[0], cur[1] - l[1]); if (d < 0.22) return; this.last[k] = cur; if (d > 4) return;
      const i = this.next; this.next = (this.next + 1) % this.n; this.pos.set([l[0], 0.035, l[1], l[2], 0.035, l[3], cur[2], 0.035, cur[3], cur[0], 0.035, cur[1]], i * 12);
      for (let q = 0; q < 4; q++) this.a.set([0.02, 0.02, 0.022, 0.5 * strength], i * 16 + q * 4); dirty = true;
    });
    if (dirty) { this.mesh.geometry.attributes.position.needsUpdate = true; this.mesh.geometry.attributes.color.needsUpdate = true; }
  }
}
