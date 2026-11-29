// Kenney Furniture Kit (CC0, built into furniture.glb by scripts/build-furniture.mjs): the Bureau's office,
// which the player can walk into, and café terraces on the plaza.
// Every placed piece is merged into one mesh per kit material, so the whole kit costs about fifteen draw calls.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Box } from './physics';
import * as TX from './textures';

/** A model, centred on x and z with its base at y = 0; parts by kit material name. */
export type FurnitureModel = { size: THREE.Vector3; parts: Record<string, THREE.BufferGeometry> };
export type FurnitureKit = { models: Record<string, FurnitureModel>; materials: Record<string, THREE.MeshStandardMaterial> };

export async function loadFurniture(base: string): Promise<FurnitureKit> {
  let buf: ArrayBuffer;
  try {
    const mod = await import(/* @vite-ignore */ new URL('furniture.glb.js', base).href);
    const bin = atob(mod.default), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i); buf = u8.buffer;
  } catch {
    const res = await fetch(new URL('furniture.glb', base).href); if (!res.ok) throw new Error(`furniture.glb: HTTP ${res.status}`); buf = await res.arrayBuffer();
  }
  const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(buf, '');
  gltf.scene.updateMatrixWorld(true);
  const models: FurnitureKit['models'] = {}, materials: FurnitureKit['materials'] = {};
  for (const node of gltf.scene.children) {
    const raw: Record<string, THREE.BufferGeometry[]> = {}, box = new THREE.Box3();
    node.traverse((o) => {
      const m = o as THREE.Mesh; if (!m.isMesh) return;
      for (const mat of [m.material].flat() as THREE.MeshStandardMaterial[]) materials[mat.name] ??= mat;
      const name = ([m.material].flat()[0] as THREE.Material).name, g = new THREE.BufferGeometry();
      for (const a of ['position', 'normal']) {
        const src = m.geometry.getAttribute(a) as THREE.BufferAttribute; if (!src) continue;
        const arr = new Float32Array(src.count * 3); for (let i = 0; i < src.count; i++) for (let k = 0; k < 3; k++) arr[i * 3 + k] = src.getComponent(i, k);
        g.setAttribute(a, new THREE.BufferAttribute(arr, 3));
      }
      g.setIndex(m.geometry.index); g.applyMatrix4(m.matrixWorld);
      const ng = g.index ? g.toNonIndexed() : g; ng.computeBoundingBox(); box.union(ng.boundingBox!); (raw[name] ||= []).push(ng);
    });
    const c = box.getCenter(new THREE.Vector3()), shift = new THREE.Matrix4().makeTranslation(-c.x, -box.min.y, -c.z), parts: Record<string, THREE.BufferGeometry> = {};
    for (const [k, gs] of Object.entries(raw)) parts[k] = (gs.length > 1 ? mergeGeometries(gs)! : gs[0]).applyMatrix4(shift);
    models[node.userData.name || node.name] = { size: box.getSize(new THREE.Vector3()), parts };
  }
  return { models, materials };
}

/** Kit colours, retuned to sit with the city: navy Bureau carpets, softer plants and wood. */
const RETUNE: Record<string, { color?: number; roughness?: number; metalness?: number; transparent?: number; emissive?: number }> = {
  wood: { color: 0xc9a07a, roughness: 0.7 }, woodDark: { color: 0x7d5c43, roughness: 0.7 }, _defaultMat: { color: 0xdfe4ea, roughness: 0.9 },
  floor: { color: 0x7e6450, roughness: 0.6 }, wallWood: { color: 0x24365a, roughness: 0.8 },
  carpet: { color: 0x2b4a7a, roughness: 0.95 }, carpetDarker: { color: 0x1f3557, roughness: 0.95 }, carpetBlue: { color: 0x3b72b8, roughness: 0.95 }, carpetWhite: { color: 0xf1f1ee, roughness: 0.9 },
  fur: { color: 0x9c7a5c, roughness: 1 }, plant: { color: 0x4f9a5a, roughness: 0.8 },
  metal: { roughness: 0.35, metalness: 0.6 }, metalLight: { roughness: 0.35, metalness: 0.5 }, metalMedium: { roughness: 0.4, metalness: 0.5 }, metalDark: { roughness: 0.4, metalness: 0.4 },
  clubFloor: { color: 0x5a2a2e, roughness: 0.95 }, clubWall: { color: 0x1d3b32, roughness: 0.8 },
  glass: { color: 0xbcd8e8, roughness: 0.05, metalness: 0.2, transparent: 0.35 }, lamp: { color: 0xfff2cc, emissive: 0xffe2a8 },
};

/** Collects placed pieces, then builds one merged mesh per material. */
export class FurnitureSet {
  private pieces: Record<string, THREE.BufferGeometry[]> = {};
  colliders: Box[] = [];
  constructor(private kit: FurnitureKit) {}
  has(name: string) { return !!this.kit.models[name]; }
  size(name: string) { return this.kit.models[name]?.size ?? new THREE.Vector3(); }
  /** Place a model centred at (x, z), base at y, turned by yaw; `solid` adds a box collider of its footprint (height h). */
  add(name: string, x: number, y: number, z: number, yaw = 0, solid = false, h?: number, remap: Record<string, string> = {}) {
    const k = this.kit.models[name]; if (!k) return;
    const m = new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y, z);
    for (const [mat, g] of Object.entries(k.parts)) (this.pieces[remap[mat] ?? mat] ||= []).push(g.clone().applyMatrix4(m));
    if (solid) {
      const c = Math.abs(Math.cos(yaw)), s = Math.abs(Math.sin(yaw)), hx = (k.size.x * c + k.size.z * s) / 2, hz = (k.size.x * s + k.size.z * c) / 2;
      this.colliders.push({ x0: x - hx, x1: x + hx, z0: z - hz, z1: z + hz, y0: y, h: h ?? k.size.y });
    }
  }
  build(name: string): THREE.Group {
    const out = new THREE.Group(); out.name = name;
    for (const [mat, gs] of Object.entries(this.pieces)) {
      const g = mergeGeometries(gs); if (!g) continue;
      const src = this.kit.materials[mat] ?? this.kit.materials.wood, t = RETUNE[mat] ?? {};
      const material = new THREE.MeshStandardMaterial({ name: mat, color: t.color ?? src?.color?.getHex() ?? 0xcccccc, roughness: t.roughness ?? 0.8, metalness: t.metalness ?? 0 });
      if (t.transparent) { material.transparent = true; material.opacity = t.transparent; material.depthWrite = false; }
      if (t.emissive) { material.emissive.set(t.emissive); material.emissiveIntensity = 0.6; }
      const mesh = new THREE.Mesh(g, material); mesh.castShadow = !t.transparent; mesh.receiveShadow = true; out.add(mesh);
    }
    return out;
  }
}

/* ---------------- the Bureau's office ---------------- */

/** Where the office is built: far east of the city, out of sight. Its doorway faces -z. */
export const OFFICE = { x: 420, z: 0, tile: 2.15, w: 8, d: 6 };

export type Interior = { group: THREE.Group; colliders: Box[]; seats: any[][]; standing: [number, number, number, any][]; entry: [number, number, number]; exitAt: [number, number] };

/** The analysts' floor: six workstations, a meeting table, a lounge, a kitchen bar, shelves and plants. */
export function buildOffice(kit: FurnitureKit): Interior {
  const f = new FurnitureSet(kit), T = OFFICE.tile, W = OFFICE.w * T, D = OFFICE.d * T, X = OFFICE.x - W / 2, Z = OFFICE.z;
  const at = (lx: number, lz: number): [number, number] => [X + lx, Z + lz];
  const put = (name: string, lx: number, lz: number, yaw = 0, solid = false, y = 0, h?: number, remap?: Record<string, string>) => { const [x, z] = at(lx, lz); f.add(name, x, y, z, yaw, solid, h, remap); };
  // floor: darker oak; the walls' wooden skirting in Bureau navy
  for (let i = 0; i < OFFICE.w; i++) for (let j = 0; j < OFFICE.d; j++) put('floorFull', (i + 0.5) * T, (j + 0.5) * T, 0, false, 0, undefined, { wood: 'floor', woodDark: 'floor', carpetWhite: 'floor', _defaultMat: 'floor', carpet: 'floor' });
  // walls: windows along the back, the doorway in the middle of the front
  const door = Math.floor(OFFICE.w / 2) - 1, WALL = { wood: 'wallWood' };
  for (let i = 0; i < OFFICE.w; i++) {
    put(i % 2 ? 'wallWindow' : 'wall', (i + 0.5) * T, D, 0, false, 0, undefined, WALL);
    put(i === door ? 'wallDoorway' : i % 3 === 1 ? 'wallWindow' : 'wall', (i + 0.5) * T, 0, Math.PI, false, 0, undefined, WALL);
  }
  for (let j = 0; j < OFFICE.d; j++) { put(j % 2 ? 'wallWindow' : 'wall', 0, (j + 0.5) * T, -Math.PI / 2, false, 0, undefined, WALL); put(j % 2 ? 'wallWindow' : 'wall', W, (j + 0.5) * T, Math.PI / 2, false, 0, undefined, WALL); }
  const colliders: Box[] = [
    { x0: X - 0.3, x1: X + W + 0.3, z0: Z + D - 0.05, z1: Z + D + 0.3, h: 3 },
    { x0: X - 0.3, x1: X + 0.05, z0: Z - 0.3, z1: Z + D + 0.3, h: 3 }, { x0: X + W - 0.05, x1: X + W + 0.3, z0: Z - 0.3, z1: Z + D + 0.3, h: 3 },
    { x0: X - 0.3, x1: X + door * T + 0.25, z0: Z - 0.3, z1: Z + 0.05, h: 3 }, { x0: X + (door + 1) * T - 0.25, x1: X + W + 0.3, z0: Z - 0.3, z1: Z + 0.05, h: 3 },
    { x0: X - 2, x1: X + W + 2, z0: Z - 2, z1: Z + D + 2, y0: -1, h: 1 }, // floor slab
  ];
  // workstations: two rows of three, each a desk, a screen, a keyboard and a chair; people sit at four of them
  // seats: [x, z, floor y, yaw, what they do]; the sitting poses face their +z
  const seats: any[][] = [];
  const rowsZ = [4.4, 8.2], colsX = [4.2, 8.6, 13];
  rowsZ.forEach((rz, ri) => colsX.forEach((cx, ci) => {
    put('desk', cx, rz, Math.PI, true);
    put('computerScreen', cx, rz + 0.25, 0, false, 0.83); put('computerKeyboard', cx, rz - 0.1, 0, false, 0.83);
    put('chairDesk', cx, rz - 0.85, Math.PI);
    if ((ri + ci) % 2 === 0 || (ri === 1 && ci === 1)) seats.push([...at(cx, rz - 0.85), 0.04, 0, 'type']);
  }));
  // lounge (back left): sofa, coffee table, armchair, rug, lamp, plants
  put('rugRectangle', 3.4, 10.9); put('loungeSofaLong', 3.0, 12.0, Math.PI, true); put('tableCoffee', 3.4, 10.8, 0, true); put('loungeChair', 5.4, 10.8, -Math.PI / 2, true);
  put('lampRoundFloor', 0.6, 12.3); put('pottedPlant', 0.6, 9.4, 0, true); put('pottedPlant', W - 0.6, 12.3, 0, true);
  // meeting table (back right)
  put('table', 13.2, 11.2, 0, true); for (const dx of [-0.5, 0.5]) { put('chairModernCushion', 13.2 + dx, 10.4, 0); put('chairModernCushion', 13.2 + dx, 12.0, Math.PI); }
  seats.push([...at(12.7, 10.4), 0.04, 0, 'sitTalk'], [...at(13.7, 12.0), 0.04, Math.PI, 'sitTalk']);
  // kitchen bar along the right wall
  put('kitchenFridgeLarge', W - 0.6, 2.0, -Math.PI / 2, true); put('kitchenBar', W - 0.5, 3.4, -Math.PI / 2, true); put('kitchenBar', W - 0.5, 4.3, -Math.PI / 2, true);
  put('kitchenCoffeeMachine', W - 0.45, 3.4, -Math.PI / 2, false, 0.9); put('stoolBar', W - 1.3, 3.4, Math.PI / 2); put('stoolBar', W - 1.3, 4.3, Math.PI / 2);
  // shelves along the left wall, plants and a bin by the door
  put('bookcaseOpen', 0.4, 2.5, Math.PI / 2, true); put('bookcaseClosedWide', 0.4, 4.4, Math.PI / 2, true); put('bookcaseOpen', 0.4, 6.3, Math.PI / 2, true);
  put('pottedPlant', (door - 0.2) * T, 0.6, 0, true); put('pottedPlant', (door + 1.2) * T, 0.6, 0, true); put('trashcan', (door + 1.5) * T, 1.3);
  put('coatRackStanding', (door - 0.5) * T, 0.6);
  const group = f.build('office');
  // the case wall: a board on the back wall
  const board = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 1.5), new THREE.MeshStandardMaterial({ map: TX.panel(['Analysts’ floor', 'City Data Bureau'], { w: 1024, h: 296 }), roughness: 0.6, emissive: 0xffffff, emissiveIntensity: 0.12 }));
  (board.material as THREE.MeshStandardMaterial).emissiveMap = (board.material as THREE.MeshStandardMaterial).map;
  const [bx, bz] = at(8.6, D - 0.08); board.position.set(bx, 2.0, bz); board.rotation.y = Math.PI; group.add(board);
  const [ex, ez] = at((door + 0.5) * T, 2.6);
  // two colleagues chatting by the coffee machine
  const ya = Math.atan2(1.4, 0.7), standing: Interior['standing'] = [[...at(W - 2.5, 5.3), ya, 'talk'], [...at(W - 1.1, 6.0), ya + Math.PI, 'talk']];
  return { group, colliders: [...colliders, ...f.colliders], seats, standing, entry: [ex, ez, 0], exitAt: at((door + 0.5) * T, 0.5) };
}

/** Café terraces on the plaza: tables with chairs and plants; returns colliders and seats for people. */
export function buildTerraces(kit: FurnitureKit, spots: [number, number, number][]): { group: THREE.Group; colliders: Box[]; seats: any[][] } {
  const f = new FurnitureSet(kit), seats: any[][] = [];
  for (const [cx, cz, yaw] of spots) {
    const fx = Math.cos(yaw), fz = -Math.sin(yaw); // along the terrace
    // two tables either side of the lawn's tree
    [-2.6, 2.6].forEach((o, k) => {
      const x = cx + fx * o, z = cz + fz * o;
      f.add(k ? 'tableCloth' : 'tableCross', x, 0.14, z, yaw, true, 0.75);
      // two chairs facing each other across the table
      const nx = -fz, nz = fx;
      f.add('chairModernCushion', x + nx * 0.85, 0.14, z + nz * 0.85, yaw + Math.PI);
      f.add('chairModernCushion', x - nx * 0.85, 0.14, z - nz * 0.85, yaw);
      seats.push([x + nx * 0.85, z + nz * 0.85, 0.14, yaw, k ? 'sitTalk' : 'sit']); // the sitting pose faces its +z, towards the table
    });
    for (const o of [-3.9, 3.9]) f.add('pottedPlant', cx + fx * o, 0.14, cz + fz * o, 0, true);
  }
  return { group: f.build('terraces'), colliders: f.colliders, seats };
}
