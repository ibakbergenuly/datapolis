// Geometry builders. Static city geometry is accumulated into batches (one per material per chunk)
// and merged, so the whole city draws in a few dozen calls and off-screen chunks are culled.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const lin = (hex: number) => new THREE.Color(hex); // ColorManagement converts hex (sRGB) to linear

export class Batch {
  pos: number[] = []; nor: number[] = []; uv: number[] = []; col: number[] = []; idx: number[] = [];
  private v = 0;
  /** A quad from four corners (counter-clockwise seen from the front), with per-corner colours. */
  quad(p: number[][], n: number[], uv: number[][], c: THREE.Color[]) {
    for (let i = 0; i < 4; i++) { this.pos.push(...p[i]); this.nor.push(...n); this.uv.push(...uv[i]); this.col.push(c[i].r, c[i].g, c[i].b); }
    this.idx.push(this.v, this.v + 1, this.v + 2, this.v, this.v + 2, this.v + 3); this.v += 4;
  }
  /**
   * Axis-aligned box from (x0,y0,z0) to (x1,y1,z1). UVs are in world metres divided by `tile`,
   * so windows keep the same size on every building. `ao` darkens the lowest metres of walls.
   */
  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, o: { color?: number; tile?: [number, number]; vOff?: number; top?: boolean; bottom?: boolean; sides?: boolean; ao?: boolean; skip?: string[] } = {}) {
    const c = lin(o.color ?? 0xffffff), [tu, tv] = o.tile || [1, 1], vo = o.vOff || 0;
    const shade = (y: number) => { if (!o.ao) return c; const k = Math.min(1, 0.62 + 0.38 * Math.min(1, y / 5)); return c.clone().multiplyScalar(k); };
    const cb = shade(y0), ct = shade(y1);
    const skip = o.skip || [];
    const wall = (a: number[], b: number[], n: number[], len0: number, len1: number) => {
      this.quad([[a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]]], n,
        [[len0 / tu, (y0 - vo) / tv], [len1 / tu, (y0 - vo) / tv], [len1 / tu, (y1 - vo) / tv], [len0 / tu, (y1 - vo) / tv]], [cb, cb, ct, ct]);
    };
    if (o.sides !== false) {
      if (!skip.includes('pz')) wall([x0, z1], [x1, z1], [0, 0, 1], x0, x1);
      if (!skip.includes('nz')) wall([x1, z0], [x0, z0], [0, 0, -1], -x1, -x0);
      if (!skip.includes('px')) wall([x1, z1], [x1, z0], [1, 0, 0], -z1, -z0);
      if (!skip.includes('nx')) wall([x0, z0], [x0, z1], [-1, 0, 0], z0, z1);
    }
    if (o.top !== false) this.quad([[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], [0, 1, 0], [[x0 / tu, -z1 / tu], [x1 / tu, -z1 / tu], [x1 / tu, -z0 / tu], [x0 / tu, -z0 / tu]], [ct, ct, ct, ct]);
    if (o.bottom) this.quad([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], [0, -1, 0], [[0, 0], [1, 0], [1, 1], [0, 1]], [cb, cb, cb, cb]);
  }
  /** Flat horizontal rectangle at height y. */
  flat(x0: number, z0: number, x1: number, z1: number, y: number, color = 0xffffff, tile = 1, rot = false) {
    const c = lin(color); const u = (x: number, z: number) => (rot ? [z / tile, x / tile] : [x / tile, -z / tile]);
    this.quad([[x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0]], [0, 1, 0], [u(x0, z1), u(x1, z1), u(x1, z0), u(x0, z0)], [c, c, c, c]);
  }
  /** Gable roof over a box footprint; ridge runs along X if alongX. */
  gable(x0: number, z0: number, x1: number, z1: number, y: number, h: number, alongX: boolean, color = 0xffffff, tile = 3) {
    const c = lin(color), cs = [c, c, c, c], cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    if (alongX) {
      const s = Math.hypot(h, (z1 - z0) / 2);
      this.quad([[x0, y, z1], [x1, y, z1], [x1, y + h, cz], [x0, y + h, cz]], new THREE.Vector3(0, (z1 - z0) / 2, h).normalize().toArray(), [[0, 0], [(x1 - x0) / tile, 0], [(x1 - x0) / tile, s / tile], [0, s / tile]], cs);
      this.quad([[x1, y, z0], [x0, y, z0], [x0, y + h, cz], [x1, y + h, cz]], new THREE.Vector3(0, (z1 - z0) / 2, -h).normalize().toArray(), [[0, 0], [(x1 - x0) / tile, 0], [(x1 - x0) / tile, s / tile], [0, s / tile]], cs);
    } else {
      const s = Math.hypot(h, (x1 - x0) / 2);
      this.quad([[x1, y, z1], [x1, y, z0], [cx, y + h, z0], [cx, y + h, z1]], new THREE.Vector3(h, (x1 - x0) / 2, 0).normalize().toArray(), [[0, 0], [(z1 - z0) / tile, 0], [(z1 - z0) / tile, s / tile], [0, s / tile]], cs);
      this.quad([[x0, y, z0], [x0, y, z1], [cx, y + h, z1], [cx, y + h, z0]], new THREE.Vector3(-h, (x1 - x0) / 2, 0).normalize().toArray(), [[0, 0], [(z1 - z0) / tile, 0], [(z1 - z0) / tile, s / tile], [0, s / tile]], cs);
    }
  }
  /** Gable end triangles (in wall material) — drawn as degenerate quads. */
  gableEnds(x0: number, z0: number, x1: number, z1: number, y: number, h: number, alongX: boolean, color: number, tile: [number, number]) {
    const c = lin(color), cs = [c, c, c, c], cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, [tu, tv] = tile;
    if (alongX) {
      this.quad([[x1, y, z1], [x1, y, z0], [x1, y + h, cz], [x1, y + h, cz]], [1, 0, 0], [[0, y / tv], [(z1 - z0) / tu, y / tv], [(z1 - z0) / 2 / tu, (y + h) / tv], [(z1 - z0) / 2 / tu, (y + h) / tv]], cs);
      this.quad([[x0, y, z0], [x0, y, z1], [x0, y + h, cz], [x0, y + h, cz]], [-1, 0, 0], [[0, y / tv], [(z1 - z0) / tu, y / tv], [(z1 - z0) / 2 / tu, (y + h) / tv], [(z1 - z0) / 2 / tu, (y + h) / tv]], cs);
    } else {
      this.quad([[x0, y, z1], [x1, y, z1], [cx, y + h, z1], [cx, y + h, z1]], [0, 0, 1], [[0, y / tv], [(x1 - x0) / tu, y / tv], [(x1 - x0) / 2 / tu, (y + h) / tv], [(x1 - x0) / 2 / tu, (y + h) / tv]], cs);
      this.quad([[x1, y, z0], [x0, y, z0], [cx, y + h, z0], [cx, y + h, z0]], [0, 0, -1], [[0, y / tv], [(x1 - x0) / tu, y / tv], [(x1 - x0) / 2 / tu, (y + h) / tv], [(x1 - x0) / 2 / tu, (y + h) / tv]], cs);
    }
  }
  /** A vertical quad facing +n (n is a horizontal unit vector), with explicit UV rectangle. */
  panel(cx: number, cz: number, y0: number, w: number, h: number, nx: number, nz: number, uv: [number, number, number, number], color = 0xffffff) {
    const c = lin(color), tx = nz, tz = -nx, hw = w / 2; // tangent (left to right seen from the front)
    const [u0, v0, u1, v1] = uv;
    this.quad([[cx - tx * hw, y0, cz - tz * hw], [cx + tx * hw, y0, cz + tz * hw], [cx + tx * hw, y0 + h, cz + tz * hw], [cx - tx * hw, y0 + h, cz - tz * hw]], [nx, 0, nz], [[u0, v0], [u1, v0], [u1, v1], [u0, v1]], [c, c, c, c]);
  }
  get empty() { return this.v === 0; }
  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx); g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}

/** Batches keyed by material and 3x3 chunk. */
export class ChunkedBatches {
  private map = new Map<string, Batch>();
  constructor(private size = 74, private origin = -111) {}
  key(x: number, z: number) { return `${Math.floor((x - this.origin) / this.size)},${Math.floor((z - this.origin) / this.size)}`; }
  /** Flat ground layers are cheap to draw whole and never cast shadows, so they are not split into chunks. */
  static UNCHUNKED = new Set(['lot', 'pave', 'asphalt', 'paint', 'metal', 'wood']);
  get(mat: string, x: number, z: number) { const k = mat + '|' + (ChunkedBatches.UNCHUNKED.has(mat) ? 'all' : this.key(x, z)); let b = this.map.get(k); if (!b) { b = new Batch(); this.map.set(k, b); } return b; }
  build(materials: Record<string, THREE.Material>, parent: THREE.Object3D, shadows = true) {
    let n = 0;
    for (const [k, b] of this.map) {
      if (b.empty) continue; const mat = materials[k.split('|')[0]];
      const m = new THREE.Mesh(b.geometry(), mat); const flatGround = /^(lot|asphalt|paint|pave|sign|shop|roof)\|/.test(k); m.castShadow = shadows && !flatGround; m.receiveShadow = true; m.matrixAutoUpdate = false; m.updateMatrix(); m.name = k; parent.add(m); n++;
    }
    return n;
  }
}

/** Static instances split into spatial chunks so three.js can frustum-cull them; indices stay global. */
export class ChunkedInstances {
  meshes: THREE.InstancedMesh[] = []; private at: [THREE.InstancedMesh, number][] = [];
  constructor(geo: THREE.BufferGeometry, mat: THREE.Material, xz: number[][], parent: THREE.Object3D, o: { size?: number; cast?: boolean; name?: string } = {}) {
    // light sets (few triangles in total) stay one mesh: splitting them would only add draw calls
    const tris = (geo.index ? geo.index.count : geo.attributes.position.count) / 3, size = tris * xz.length < 30000 ? Infinity : o.size ?? 100, groups = new Map<string, number[]>();
    xz.forEach(([x, z], i) => { const k = size === Infinity ? '' : Math.floor(x / size) + ',' + Math.floor(z / size); let g = groups.get(k); if (!g) groups.set(k, (g = [])); g.push(i); });
    for (const ids of groups.values()) {
      const im = new THREE.InstancedMesh(geo, mat, ids.length); im.castShadow = o.cast ?? true; im.receiveShadow = true; if (o.name) im.name = o.name;
      ids.forEach((i, j) => (this.at[i] = [im, j])); this.meshes.push(im); parent.add(im);
    }
  }
  setMatrixAt(i: number, m: THREE.Matrix4) { const [im, j] = this.at[i]; im.setMatrixAt(j, m); }
  setColorAt(i: number, c: THREE.Color) { const [im, j] = this.at[i]; im.setColorAt(j, c); }
  set renderOrder(n: number) { for (const im of this.meshes) im.renderOrder = n; }
  colorsChanged() { for (const im of this.meshes) if (im.instanceColor) im.instanceColor.needsUpdate = true; }
  /** After the last matrix change: upload and refresh the bounds used for culling. */
  finish() { for (const im of this.meshes) { im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere(); } this.colorsChanged(); return this; }
}

/** Hides objects whose bounding sphere lies wholly beyond a draw distance (fog has already faded them). */
export class DistanceCull {
  private items: { o: THREE.Object3D; s: THREE.Sphere }[] = [];
  add(o: THREE.Mesh | THREE.InstancedMesh) {
    const s = (o as THREE.InstancedMesh).isInstancedMesh ? (o as THREE.InstancedMesh).boundingSphere : (o.geometry.boundingSphere || (o.geometry.computeBoundingSphere(), o.geometry.boundingSphere));
    if (s) this.items.push({ o, s: s.clone().applyMatrix4(o.matrixWorld) });
  }
  update(cam: THREE.Vector3, dist: number) { for (const it of this.items) it.o.visible = it.s.center.distanceTo(cam) - it.s.radius < dist; }
}

/** Merge primitive parts (each with its own colour and transform) into one vertex-coloured geometry. */
export function mergeParts(parts: { g: THREE.BufferGeometry; c: number; m?: THREE.Matrix4 }[]): THREE.BufferGeometry {
  const gs = parts.map(({ g, c, m }) => {
    let geo = g.index ? g.toNonIndexed() : g.clone(); if (m) geo.applyMatrix4(m);
    geo.deleteAttribute('uv'); const col = lin(c), n = geo.attributes.position.count, arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { arr[i * 3] = col.r; arr[i * 3 + 1] = col.g; arr[i * 3 + 2] = col.b; }
    geo.setAttribute('color', new THREE.BufferAttribute(arr, 3)); return geo;
  });
  const out = mergeGeometries(gs, false)!; out.computeBoundingSphere(); return out;
}
export const M = {
  t: (x: number, y: number, z: number) => new THREE.Matrix4().makeTranslation(x, y, z),
  trs: (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz)),
};
