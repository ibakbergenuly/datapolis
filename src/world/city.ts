// The city: buildings with real facades and shopfronts, streets with pavements, markings and crossings,
// street furniture, trees, landmarks, doors and the objects that change when a case is solved.
import * as THREE from 'three';
import { KitScatter, type TexKit } from './kits';
import { DISTRICTS, ROADS_H, ROADS_V, ROAD_W, SIDEWALK, BOUNDS, CORE, BAY, BAY_WATER, RIVER_Z, RIVER_S, SOUTH, BRIDGES, CARD_SPOTS, CITIZEN_SPOTS, HOODS, HOSPITAL, UNI_HALL, hoodAt, onRoad, inDistrict, nearestDistrict, intersections } from './layout';
import { ChunkedBatches, Batch, mergeParts, M, ChunkedInstances, DistanceCull } from './geom';
import * as TX from './textures';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Box } from './physics';
import { KitCity, type CityKit } from './citykit';
import { natureGeometry, natureFootprint, type NatureKit } from './nature';

type R = { u: () => number; uniform: (a: number, b: number) => number; int: (a: number, b: number) => number; pick: <T>(a: T[]) => T };
const HALF = ROAD_W / 2, SW_OUT = HALF + SIDEWALK, CURB = 0.14;
const C = (hex: number) => new THREE.Color(hex);

export type Door = { pivots: THREE.Object3D[]; kind: 'swing' | 'slide'; x: number; z: number; open: number; axis: number[]; amount: number; was: boolean };
export type City = {
  colliders: Box[]; doors: Door[]; dyn: Record<string, any>; lampsNight: (n: number) => void; update: (dt: number, t: number, night: number, player: THREE.Vector3, cam?: THREE.Vector3) => void; cullProps: (cam: THREE.Vector3, dist: number) => void;
  cards: { id: number; group: THREE.Group; x: number; z: number; taken: boolean }[]; setHealth: (h: Record<string, number>) => void; citizenSpot: (d: string, spot?: number[]) => [number, number]; footprints: number[][];
  /** Benches: [x, z, yaw, seat height]; the seat faces local +z. */
  benches: number[][];
};

export type CityKits = { suburban?: TexKit | null; industrial?: TexKit | null; roads?: TexKit | null };
export function buildCity(scene: THREE.Scene, r: R, kit: CityKit | null = null, nature: NatureKit | null = null, kits: CityKits = {}): City {
  const colliders: Box[] = [], doors: Door[] = [], dyn: Record<string, any> = {}, footprints: number[][] = [];
  const B = new ChunkedBatches();
  /* ---------- materials ---------- */
  const facadeMats: Record<string, THREE.MeshStandardMaterial> = {};
  for (const s of ['brick', 'stucco', 'office', 'glass', 'stone'] as TX.FacadeStyle[]) {
    const t = TX.facade(s);
    facadeMats[s] = new THREE.MeshStandardMaterial({ map: t.map, emissiveMap: t.emissiveMap, roughnessMap: t.roughnessMap, emissive: 0xffffff, emissiveIntensity: 0, vertexColors: true, roughness: 1, metalness: s === 'glass' ? 0.35 : 0.0, envMapIntensity: s === 'glass' ? 1.4 : 0.8 });
  }
  const shop = TX.shopfront();
  const tile = (t: THREE.Texture) => t;
  const mats: Record<string, THREE.Material> = {
    ...Object.fromEntries(Object.entries(facadeMats).map(([k, v]) => ['f_' + k, v])),
    shop: new THREE.MeshStandardMaterial({ map: shop.map, emissiveMap: shop.emissiveMap, roughnessMap: shop.roughnessMap, emissive: 0xffffff, emissiveIntensity: 0, vertexColors: true, roughness: 1, metalness: 0.1 }),
    roof: new THREE.MeshStandardMaterial({ map: tile(TX.roofGravel()), vertexColors: true, roughness: 0.95 }),
    tiles: new THREE.MeshStandardMaterial({ map: tile(TX.roofTiles()), vertexColors: true, roughness: 0.85 }),
    trim: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.05 }),
    metal: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.8 }),
    sign: new THREE.MeshStandardMaterial({ map: TX.signAtlas(), emissiveMap: null, emissive: 0x000000, vertexColors: true, roughness: 0.6 }),
    pave: new THREE.MeshStandardMaterial({ map: tile(TX.paving()), vertexColors: true, roughness: 0.9 }),
    lot: new THREE.MeshStandardMaterial({ map: tile(TX.paving('#8f8b82', 'rgba(50,45,40,0.35)', 128)), vertexColors: true, roughness: 0.95 }),
    asphalt: new THREE.MeshStandardMaterial({ map: tile(TX.asphalt()), vertexColors: true, roughness: 0.92 }),
    paint: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    grass: new THREE.MeshStandardMaterial({ map: tile(TX.grass()), vertexColors: true, roughness: 1 }),
    wood: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }),
  };
  (mats.sign as THREE.MeshStandardMaterial).emissiveMap = (mats.sign as THREE.MeshStandardMaterial).map; (mats.sign as THREE.MeshStandardMaterial).emissive.set(0xffffff); (mats.sign as THREE.MeshStandardMaterial).emissiveIntensity = 0;
  const propMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.35 });
  const city = new THREE.Group(); city.name = 'city'; scene.add(city);

  /* ---------- ground: grass, lots, roads, pavements, markings ---------- */
  // grass everywhere except the river and the bay (v0.12: before this, grass and paving covered both)
  const minus = (a: number[], h: number[]): number[][] => { const [x0, z0, x1, z1] = a, [hx0, hz0, hx1, hz1] = h; if (x1 <= hx0 || x0 >= hx1 || z1 <= hz0 || z0 >= hz1) return [a]; const out: number[][] = []; if (z0 < hz0) out.push([x0, z0, x1, hz0]); if (z1 > hz1) out.push([x0, hz1, x1, z1]); const a0 = Math.max(z0, hz0), a1 = Math.min(z1, hz1); if (x0 < hx0) out.push([x0, a0, hx0, a1]); if (x1 > hx1) out.push([hx1, a0, x1, a1]); return out; };
  const holes = [[-600, RIVER_Z, 600, RIVER_S], [BAY_WATER.x0, BAY_WATER.z0, BAY_WATER.x1, BAY_WATER.z1]];
  const cutOut = (rect: number[]) => holes.reduce((rs, h) => rs.flatMap((q) => minus(q, h)), [rect]);
  const big = new Batch(); for (const [x0, z0, x1, z1] of cutOut([-440, -380, 360, 300])) big.flat(x0, z0, x1, z1, -0.02, 0x8aa070, 8);
  const gm = new THREE.Mesh(big.geometry(), mats.grass); gm.receiveShadow = true; city.add(gm);
  for (let x = BOUNDS.x0; x < BOUNDS.x1; x += 52) for (let z = BOUNDS.z0; z < BOUNDS.z1; z += 44) {
    const x1 = Math.min(BOUNDS.x1, x + 52), z1 = Math.min(BOUNDS.z1, z + 44);
    for (const [a0, b0, a1, b1] of cutOut([x, z, x1, z1])) B.get('lot', (a0 + a1) / 2, (b0 + b1) / 2).flat(a0, b0, a1, b1, 0.0, 0xffffff, 8);
  }
  // Riverside's ground is paved too
  B.get('lot', (SOUTH.x0 + SOUTH.x1) / 2, (SOUTH.z0 + SOUTH.z1) / 2).flat(SOUTH.x0, RIVER_S, SOUTH.x1, SOUTH.z1, 0.0, 0xffffff, 8);
  const roadSeg = (x0: number, z0: number, x1: number, z1: number) => B.get('asphalt', (x0 + x1) / 2, (z0 + z1) / 2).flat(x0, z0, x1, z1, 0.02, 0xffffff, 10);
  const pave = (x0: number, z0: number, x1: number, z1: number) => {
    const b = B.get('pave', (x0 + x1) / 2, (z0 + z1) / 2); b.flat(x0, z0, x1, z1, CURB, 0xffffff, 4);
    B.get('trim', (x0 + x1) / 2, (z0 + z1) / 2).box(x0, 0, z0, x1, CURB, z1, { color: 0xb9b5ac, top: false });
  };
  const xs = ROADS_V.map((v) => v.x), zs = ROADS_H.map((h) => h.z);
  const cut = (a0: number, a1: number, cuts: number[], gap: number) => { const out: [number, number][] = []; let s = a0; for (const c of [...cuts].sort((p, q) => p - q)) { if (c - gap > s && c - gap < a1) out.push([s, c - gap]); s = Math.max(s, c + gap); } if (s < a1) out.push([s, a1]); return out; };
  const paint = (x0: number, z0: number, x1: number, z1: number, col = 0xf2f0e6) => B.get('paint', (x0 + x1) / 2, (z0 + z1) / 2).flat(x0, z0, x1, z1, 0.035, col, 1);
  for (const h of ROADS_H) {
    for (let x = h.x0; x < h.x1; x += 16) roadSeg(x, h.z - HALF, Math.min(h.x1, x + 16), h.z + HALF);
    for (const [a, b] of cut(h.x0, h.x1, xs, HALF)) for (const s of [-1, 1]) for (let x = a; x < b; x += 20) pave(x, s > 0 ? h.z + HALF : h.z - SW_OUT, Math.min(b, x + 20), s > 0 ? h.z + SW_OUT : h.z - HALF);
    for (const [a, b] of cut(h.x0, h.x1, xs, SW_OUT + 1)) { for (let x = a + 1; x < b - 2; x += 6) paint(x, h.z - 0.09, x + 3, h.z + 0.09); for (const s of [-1, 1]) for (let x = a; x < b; x += 20) paint(x, h.z + s * (HALF - 0.45) - 0.06, Math.min(b, x + 20), h.z + s * (HALF - 0.45) + 0.06); }
  }
  for (const v of ROADS_V) {
    for (let z = v.z0; z < v.z1; z += 16) roadSeg(v.x - HALF, z, v.x + HALF, Math.min(v.z1, z + 16));
    for (const [a, b] of cut(v.z0, v.z1, zs, SW_OUT)) for (const s of [-1, 1]) for (let z = a; z < b; z += 20) pave(s > 0 ? v.x + HALF : v.x - SW_OUT, z, s > 0 ? v.x + SW_OUT : v.x - HALF, Math.min(b, z + 20));
    for (const [a, b] of cut(v.z0, v.z1, zs, SW_OUT + 1)) { for (let z = a + 1; z < b - 2; z += 6) paint(v.x - 0.09, z, v.x + 0.09, z + 3); for (const s of [-1, 1]) for (let z = a; z < b; z += 20) paint(v.x + s * (HALF - 0.45) - 0.06, z, v.x + s * (HALF - 0.45) + 0.06, Math.min(b, z + 20)); }
  }
  // zebra crossings and stop lines on every approach to an intersection
  for (const [ix, iz] of intersections()) {
    const d = SW_OUT + 1.6;
    for (const s of [-1, 1]) {
      const hasH = ROADS_H.some((h) => h.z === iz && ix + s * d > h.x0 && ix + s * d < h.x1), hasV = ROADS_V.some((v) => v.x === ix && iz + s * d > v.z0 && iz + s * d < v.z1);
      if (hasH) { for (let k = -HALF + 0.5; k < HALF - 0.4; k += 1.0) paint(ix + s * d - 1.2, iz + k, ix + s * d + 1.2, iz + k + 0.55); paint(ix + s * (d + 1.6) - 0.15, iz - HALF + 0.3, ix + s * (d + 1.6) + 0.15, iz + HALF - 0.3); }
      if (hasV) { for (let k = -HALF + 0.5; k < HALF - 0.4; k += 1.0) paint(ix + k, iz + s * d - 1.2, ix + k + 0.55, iz + s * d + 1.2); paint(ix - HALF + 0.3, iz + s * (d + 1.6) - 0.15, ix + HALF - 0.3, iz + s * (d + 1.6) + 0.15); }
    }
  }
  // plaza and district squares
  const plazaTex = TX.paving('#d6cdb9', 'rgba(110,95,70,0.4)', 42); plazaTex.repeat.set(10, 10);
  const plaza = new THREE.Mesh(new THREE.CircleGeometry(22, 64), new THREE.MeshStandardMaterial({ map: plazaTex, roughness: 0.85 })); plaza.rotation.x = -Math.PI / 2; plaza.position.y = 0.05; plaza.receiveShadow = true; city.add(plaza);
  const ring = new THREE.Mesh(new THREE.RingGeometry(9, 9.6, 64), new THREE.MeshStandardMaterial({ color: 0xffc531, roughness: 0.5, emissive: 0x2a1d00 })); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.065; city.add(ring);
  const bedTex = TX.grass(); bedTex.repeat.set(6, 6); const beds = new THREE.Mesh(mergeGeometries([0, 1, 2, 3].map((k) => new THREE.RingGeometry(16.5, 19.5, 64, 1, 0.25 + (k * Math.PI) / 2, Math.PI / 2 - 0.5)))!, new THREE.MeshStandardMaterial({ map: bedTex, roughness: 1 })); beds.receiveShadow = true; beds.rotation.x = -Math.PI / 2; beds.position.y = 0.07; city.add(beds);
  for (const d of DISTRICTS) B.get('pave', d.x, d.z).flat(d.x - d.rx + 1, d.z - d.rz + 1, d.x + d.rx - 1, d.z + d.rz - 1, 0.012, new THREE.Color(d.pal[2]).lerp(C(0xffffff), 0.5).getHex(), 3);
  // water: river and bay, with quay walls
  const wn = TX.waterNormals(); wn.repeat.set(14, 14);
  const water = new THREE.MeshStandardMaterial({ color: 0x1f4a63, roughness: 0.08, metalness: 0.25, normalMap: wn, normalScale: new THREE.Vector2(0.35, 0.35), envMapIntensity: 1.2 });
  const river = new THREE.Mesh(new THREE.PlaneGeometry(860, 60), water); river.rotation.x = -Math.PI / 2; river.position.set(-70, -0.6, RIVER_Z + 30); city.add(river);
  const bay = new THREE.Mesh(new THREE.PlaneGeometry(BAY.x1 - BAY.x0 + 40, BAY.z1 - BAY.z0), water); bay.rotation.x = -Math.PI / 2; bay.position.set((BAY.x0 + BAY.x1) / 2 + 20, -0.6, (BAY.z0 + BAY.z1) / 2); city.add(bay);
  dyn.water = wn;
  // quay walls on both banks, open where the two bridges cross
  const BW = HALF + SIDEWALK + 0.4, spans = (x0: number, x1: number) => { const out: [number, number][] = []; let a = x0; for (const bx of [...BRIDGES].sort((p, q) => p - q)) { if (bx - BW > a) out.push([a, bx - BW]); a = bx + BW; } out.push([a, x1]); return out; };
  for (const [a, b] of spans(-440, 360)) {
    B.get('trim', (a + b) / 2, RIVER_Z).box(a, -1.2, RIVER_Z - 0.5, b, 0.25, RIVER_Z + 0.6, { color: 0x9c9890 }); colliders.push({ x0: a, x1: b, z0: RIVER_Z - 0.5, z1: RIVER_Z + 3, h: 1.4 });
    B.get('trim', (a + b) / 2, RIVER_S).box(a, -1.2, RIVER_S - 0.6, b, 0.25, RIVER_S + 0.5, { color: 0x9c9890 }); colliders.push({ x0: a, x1: b, z0: RIVER_S - 3, z1: RIVER_S + 0.5, h: 1.4 });
  }
  const BWX = BAY_WATER;
  B.get('trim', BAY.x0, -50).box(BAY.x0 - 0.6, -1.2, BAY.z0, BAY.x0 + 0.6, 0.25, BAY.z1, { color: 0x9c9890 });
  B.get('trim', (BWX.x0 + BWX.x1) / 2, BWX.z0).box(BWX.x0 - 0.6, -1.2, BWX.z0 - 0.6, BWX.x1 + 0.6, 0.25, BWX.z0, { color: 0x9c9890 });
  B.get('trim', (BWX.x0 + BWX.x1) / 2, BWX.z1).box(BWX.x0 - 0.6, -1.2, BWX.z1, BWX.x1 + 0.6, 0.25, BWX.z1 + 0.6, { color: 0x9c9890 });
  B.get('trim', BWX.x1, (BWX.z0 + BWX.z1) / 2).box(BWX.x1, -1.2, BWX.z0, BWX.x1 + 0.6, 0.25, BWX.z1, { color: 0x9c9890 });
  colliders.push({ x0: BAY.x0 - 0.6, x1: BAY.x0 + 0.6, z0: BAY.z0, z1: -53.2, h: 1.4 }, { x0: BAY.x0 - 0.6, x1: BAY.x0 + 0.6, z0: -46.8, z1: BAY.z1, h: 1.4 });
  colliders.push({ x0: BWX.x0, x1: BWX.x1 + 0.6, z0: BWX.z0 - 2, z1: BWX.z0, h: 1.4 }, { x0: BWX.x0, x1: BWX.x1 + 0.6, z0: BWX.z1, z1: BWX.z1 + 2, h: 1.4 }, { x0: BWX.x1, x1: BWX.x1 + 2, z0: BWX.z0, z1: BWX.z1, h: 1.4 });
  // pier with lighthouse
  B.get('wood', 92, -50).box(BAY.x0 - 0.6, 0.05, -53, 101, 0.3, -47, { color: 0x8a6a4a, tile: [1, 1] });
  for (let x = 84; x < 101; x += 2.4) for (const z of [-52.8, -47.2]) B.get('wood', x, z).box(x - 0.08, 0.3, z - 0.08, x + 0.08, 1.3, z + 0.08, { color: 0x6e5238 });
  B.get('wood', 92, -53).box(BAY.x0, 1.15, -53, 101, 1.25, -52.7, { color: 0x6e5238 }); B.get('wood', 92, -47).box(BAY.x0, 1.15, -47.3, 101, 1.25, -47, { color: 0x6e5238 });
  colliders.push({ x0: BAY.x0, x1: 102, z0: -53.6, z1: -53, h: 1.4 }, { x0: BAY.x0, x1: 102, z0: -47, z1: -46.4, h: 1.4 }, { x0: 101, x1: 102, z0: -53, z1: -47, h: 1.4 });
  {
    const lh = new THREE.Group(); lh.position.set(106, 0, -50);
    const tower = new THREE.Mesh(mergeParts([...[0, 1, 2, 3, 4].map((i) => ({ g: new THREE.CylinderGeometry(1.6 - i * 0.12, 1.7 - i * 0.12, 2.6, 18), c: i % 2 ? 0xc8453b : 0xf1ede4, m: M.t(0, 0.7 + i * 2.6, 0) })), { g: new THREE.ConeGeometry(1.3, 1.4, 12), c: 0x2b3446, m: M.t(0, 14.8, 0) }, { g: new THREE.CylinderGeometry(3.4, 4, 1.2, 16), c: 0x7d7b74, m: M.t(0, -0.4, 0) }]), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 })); tower.castShadow = true; lh.add(tower);
    const room = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.0, 1.4, 12), new THREE.MeshStandardMaterial({ color: 0xfff1c2, emissive: 0xffd27a, emissiveIntensity: 0.3, roughness: 0.2 })); room.position.y = 13.4; lh.add(room);
    const beam = new THREE.Mesh(new THREE.ConeGeometry(4, 40, 16, 1, true), new THREE.MeshBasicMaterial({ color: 0xfff0c0, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
    beam.rotation.z = Math.PI / 2; beam.position.x = 20; const pivot = new THREE.Group(); pivot.position.y = 13.4; pivot.add(beam); lh.add(pivot); city.add(lh);
    dyn.lighthouse = { pivot, beam, room }; lh.userData.keep = true;
  }

  /* ---------- buildings ---------- */
  const reserved: [number, number, number][] = [[13, -13, 12], [0, 0, 24], [-71, -61, 9], [71, 61, 10], [74, -40, 5], ...CARD_SPOTS.map(([x, z]) => [x, z, 4] as [number, number, number]), ...Object.values(CITIZEN_SPOTS).map(([x, z]) => [x, z, 5] as [number, number, number])];
  const blocked = (x0: number, x1: number, z0: number, z1: number) => reserved.some(([x, z, rr]) => x1 > x - rr && x0 < x + rr && z1 > z - rr && z0 < z + rr);
  let signIdx = 0;
  const frontOf = (x0: number, x1: number, z0: number, z1: number): [number, number] => {
    let best: [number, number] = [0, 1], bd = 1e9;
    for (const h of ROADS_H) { if (x1 < h.x0 || x0 > h.x1) continue; const dN = z0 - (h.z + SW_OUT), dS = h.z - SW_OUT - z1; if (dN >= 0 && dN < bd) { bd = dN; best = [0, -1]; } if (dS >= 0 && dS < bd) { bd = dS; best = [0, 1]; } }
    for (const v of ROADS_V) { if (z1 < v.z0 || z0 > v.z1) continue; const dE = x0 - (v.x + SW_OUT), dW = v.x - SW_OUT - x1; if (dE >= 0 && dE < bd) { bd = dE; best = [-1, 0]; } if (dW >= 0 && dW < bd) { bd = dW; best = [1, 0]; } }
    return bd < 7 ? best : [0, 0];
  };
  const stucco = [0xf1e4cf, 0xe9d3c0, 0xdfe6dc, 0xf3d9b8, 0xe6dfea, 0xd9e2ea, 0xf0c9b4];
  // Kenney City Kit buildings take some of the plain lots (no shopfront): towers near the centre, houses and blocks elsewhere
  const kc = kit ? new KitCity(kit) : null;
  const KIT = {
    tall: ['skyscraperA', 'skyscraperB', 'skyscraperC', 'skyscraperD', 'skyscraperE', 'skyscraperF'],
    block: ['small_buildingA', 'small_buildingB', 'small_buildingC', 'small_buildingD', 'small_buildingF', 'large_buildingB', 'large_buildingC', 'large_buildingD', 'large_buildingE'],
    wide: ['large_buildingA', 'large_buildingF', 'large_buildingG', 'small_buildingE'],
  };
  const kitWalls = [0xe8ddd0, 0xd7dde4, 0xe9d3c0, 0xcfd8d2, 0xf0e2c8, 0xd9d2e6, 0xc9cfd6, 0xb9c4cf];
  const kitBorders = [0x5d6673, 0x4a5260, 0x7a6a5a, 0x3e4a56, 0x6b5f57];
  const awning = [0x2f6a5a, 0x8a2f3a, 0x2b4a7a, 0xc9822a, 0x3b3b3b, 0x6b4c8a];
  // one building on a lot, facing the nearest street: shopfront, Kenney model or code-built facade
  function place(x: number, z: number, w: number, d: number, kind: 'tower' | 'terrace' | 'stone' | 'mid', shopP = 0.85, kitP = 0.6) {
    const x0 = x - w / 2, x1 = x + w / 2, z0 = z - d / 2, z1 = z + d / 2, front = frontOf(x0, x1, z0, z1);
      const shopFront = (kind === 'mid' || kind === 'tower' || kind === 'stone') && (front[0] || front[1]) && r.u() < shopP;
      if (kc && !shopFront && (kind === 'mid' || kind === 'tower') && r.u() < kitP) {
        const list = kind === 'tower' ? KIT.tall : Math.max(w, d) / Math.min(w, d) > 1.3 ? KIT.wide : KIT.block, name = r.pick(list.filter((n) => kc.has(n)));
        if (name) {
          // its +z side (the door) faces the street; fit the footprint with a uniform scale
          const yaw = front[0] || front[1] ? Math.atan2(front[0], front[1]) : r.pick([0, Math.PI / 2, Math.PI, -Math.PI / 2]), turned = Math.abs(Math.sin(yaw)) > 0.5, sz = kc.size(name);
          const mw = turned ? sz.z : sz.x, md = turned ? sz.x : sz.z, s = Math.min(w / mw, d / md), hw = (mw * s) / 2, hd = (md * s) / 2;
          kc.add(name, x, z, yaw, s, { wall: r.pick(kitWalls), border: r.pick(kitBorders) }, r.u() < 0.3 ? 0.08 : r.uniform(0.3, 0.9));
          colliders.push({ x0: x - hw, x1: x + hw, z0: z - hd, z1: z + hd, h: sz.y * s }); footprints.push([x - hw, z - hd, x + hw, z + hd]);
          return;
        }
      }
      const base = shopFront ? 4.2 : 0, vOff = shopFront ? 4.2 - TX.FLOOR : 0;
      let style: TX.FacadeStyle = kind === 'tower' ? r.pick(['office', 'glass', 'office'] as TX.FacadeStyle[]) : kind === 'stone' ? 'stone' : kind === 'terrace' ? 'stucco' : r.pick(['brick', 'stucco', 'brick'] as TX.FacadeStyle[]);
      const floors = kind === 'tower' ? r.int(5, 11) : kind === 'terrace' ? r.int(2, 3) : kind === 'stone' ? r.int(2, 4) : r.int(3, 6);
      const H = base + floors * TX.FLOOR - (shopFront ? 0 : 0);
      const tint = style === 'stucco' ? r.pick(stucco) : style === 'brick' ? r.pick([0xffffff, 0xf0dcd0, 0xe6d6cc]) : style === 'stone' ? r.pick([0xffffff, 0xf4efe4]) : r.pick([0xffffff, 0xe8eef4, 0xf4efe8]);
      const fb = B.get('f_' + style, x, z);
      fb.box(x0, 0, z0, x1, H, z1, { color: tint, tile: [TX.TILE_W, TX.TILE_H], vOff, top: false, ao: true });
      colliders.push({ x0, x1, z0, z1, h: H }); footprints.push([x0, z0, x1, z1]);
      const trim = B.get('trim', x, z);
      if (kind === 'terrace') {
        const along = w >= d, rh = along ? d * 0.38 : w * 0.38;
        B.get('tiles', x, z).gable(x0 - 0.35, z0 - 0.35, x1 + 0.35, z1 + 0.35, H, rh, along, 0xffffff, 3);
        fb.gableEnds(x0, z0, x1, z1, H, rh * 0.92, along, tint, [TX.TILE_W, TX.TILE_H]);
        const cx = along ? x0 + w * 0.25 : x, cz = along ? z : z0 + d * 0.25; trim.box(cx - 0.4, H, cz - 0.4, cx + 0.4, H + rh + 1.2, cz + 0.4, { color: 0x8c5a48 });
        if (front[0] || front[1]) { const fx = front[0] ? (front[0] > 0 ? x1 : x0) : x, fz = front[1] ? (front[1] > 0 ? z1 : z0) : z; const ox = front[0] * 0.08, oz = front[1] * 0.08;
          trim.box(fx - (front[1] ? 0.6 : 0) + ox - 0.04, 0, fz - (front[0] ? 0.6 : 0) + oz - 0.04, fx + (front[1] ? 0.6 : 0) + ox + 0.04, 2.3, fz + (front[0] ? 0.6 : 0) + oz + 0.04, { color: r.pick([0x2f4f6f, 0x7a2f2f, 0x2f5f4f, 0x1f1f1f]) });
          trim.box(fx - (front[1] ? 0.9 : 0.5) + front[0] * 0.5, 0, fz - (front[0] ? 0.9 : 0.5) + front[1] * 0.5, fx + (front[1] ? 0.9 : 0.5) + front[0] * 0.5, 0.18, fz + (front[0] ? 0.9 : 0.5) + front[1] * 0.5, { color: 0xbdb8ae }); }
      } else {
        B.get('roof', x, z).flat(x0, z0, x1, z1, H + 0.01, 0xffffff, 6);
        trim.box(x0 - 0.18, H - 0.45, z0 - 0.18, x1 + 0.18, H, z1 + 0.18, { color: style === 'glass' ? 0x5d6a78 : 0xe9e4da, top: false, bottom: true });
        for (const [a0, b0, a1, b1] of [[x0, z0, x1, z0 + 0.25], [x0, z1 - 0.25, x1, z1], [x0, z0, x0 + 0.25, z1], [x1 - 0.25, z0, x1, z1]]) trim.box(a0, H, b0, a1, H + 0.75, b1, { color: style === 'glass' ? 0x5d6a78 : 0xd5cfc4 });
        const units = r.int(1, 3); for (let k = 0; k < units; k++) { const ux = r.uniform(x0 + 1.5, x1 - 2.5), uz = r.uniform(z0 + 1.5, z1 - 2.5); trim.box(ux, H, uz, ux + r.uniform(1, 2), H + r.uniform(0.8, 1.6), uz + r.uniform(1, 1.6), { color: 0xb4b8bc }); }
        if (kind === 'tower' && floors > 7) { const inset = 1.8, h2 = r.int(2, 4) * TX.FLOOR; fb.box(x0 + inset, H, z0 + inset, x1 - inset, H + h2, z1 - inset, { color: tint, tile: [TX.TILE_W, TX.TILE_H], vOff, top: false }); B.get('roof', x, z).flat(x0 + inset, z0 + inset, x1 - inset, z1 - inset, H + h2 + 0.01, 0xffffff, 6); colliders[colliders.length - 1].h = H + h2; }
      }
      if (shopFront) {
        const [fx, fz] = front, sb = B.get('shop', x, z), len = fx ? d : w, n = Math.max(1, Math.round(len / 6.4)), seg = len / n;
        for (let k = 0; k < n; k++) {
          const c = -len / 2 + seg * (k + 0.5), px = fx ? (fx > 0 ? x1 + 0.03 : x0 - 0.03) : x + c, pz = fz ? (fz > 0 ? z1 + 0.03 : z0 - 0.03) : z + c;
          sb.panel(px, pz, 0, seg, 4.2, fx, fz, [0, 0, 1, 1], 0xffffff);
          const cell = signIdx++ % TX.SHOP_NAMES.length, u0 = (cell % 4) / 4, v1 = 1 - Math.floor(cell / 4) / 8;
          B.get('sign', x, z).panel(px + fx * 0.32, pz + fz * 0.32, 3.55, Math.min(seg - 0.6, 3.6), 0.6, fx, fz, [u0 + 0.004, v1 - 1 / 8 + 0.004, u0 + 0.25 - 0.004, v1 - 0.004]);
          const ac = r.pick(awning), ax0 = fx ? (fx > 0 ? x1 : x0 - 1.3) : px - seg / 2 + 0.3, ax1 = fx ? (fx > 0 ? x1 + 1.3 : x0) : px + seg / 2 - 0.3, az0 = fz ? (fz > 0 ? z1 : z0 - 1.3) : pz - seg / 2 + 0.3, az1 = fz ? (fz > 0 ? z1 + 1.3 : z0) : pz + seg / 2 - 0.3;
          if (r.u() < 0.7) trim.box(ax0, 2.95, az0, ax1, 3.12, az1, { color: ac, bottom: true });
        }
        const ox0 = fx > 0 ? x1 : fx < 0 ? x0 - 0.3 : x0 - 0.1, ox1 = fx > 0 ? x1 + 0.3 : fx < 0 ? x0 : x1 + 0.1, oz0 = fz > 0 ? z1 : fz < 0 ? z0 - 0.3 : z0 - 0.1, oz1 = fz > 0 ? z1 + 0.3 : fz < 0 ? z0 : z1 + 0.1;
        trim.box(ox0, 4.05, oz0, ox1, 4.4, oz1, { color: 0x2a2f38, bottom: true });
        trim.box(fx ? ox0 : x0 - 0.1, 3.3, fz ? oz0 : z0 - 0.1, fx ? ox1 : x1 + 0.1, 3.4, fz ? oz1 : z1 + 0.1, { color: 0x2a2f38 });
      } else if (kind !== 'terrace' && (front[0] || front[1])) {
        const [fx, fz] = front, px = fx ? (fx > 0 ? x1 : x0) : x, pz = fz ? (fz > 0 ? z1 : z0) : z;
        trim.box(px - (fz ? 0.8 : 0.12), 0, pz - (fx ? 0.8 : 0.12), px + (fz ? 0.8 : 0.12), 2.5, pz + (fx ? 0.8 : 0.12), { color: 0x30343c });
        trim.box(px - (fz ? 1.2 : 0) + fx * 0.6 - 0.6 * Math.abs(fx), 2.6, pz - (fx ? 1.2 : 0) + fz * 0.6 - 0.6 * Math.abs(fz), px + (fz ? 1.2 : 0) + fx * 0.6 + 0.6 * Math.abs(fx), 2.75, pz + (fx ? 1.2 : 0) + fz * 0.6 + 0.6 * Math.abs(fz), { color: 0x30343c, bottom: true });
      }
  }
  for (let gx = -98; gx <= 98; gx += 12) for (let gz = -98; gz <= 66; gz += 12) {
    const w = r.uniform(7, 10.5), d = r.uniform(7, 10.5), x = gx + r.uniform(-1.5, 1.5), z = gz + r.uniform(-1.5, 1.5);
    const x0 = x - w / 2, x1 = x + w / 2, z0 = z - d / 2, z1 = z + d / 2;
    if (x0 < CORE.x0 + 1 || x1 > CORE.x1 - 1 || z0 < CORE.z0 + 1 || z1 > RIVER_Z - 3) continue;
    if (onRoad(x0, x1, z0, z1, 0.6) || inDistrict(x0, x1, z0, z1, 2) || blocked(x0, x1, z0, z1)) continue;
    if (x1 > BAY.x0 - 3 && z1 > BAY.z0 - 2 && z0 < BAY.z1 + 2) continue;
    if (Math.abs(x) > 90 && Math.abs(z) < 16) continue;
    const [nd, dist] = nearestDistrict(x, z), rc = Math.hypot(x, z);
    let kind: 'tower' | 'terrace' | 'stone' | 'mid' = 'mid';
    if (rc < 48) kind = 'tower'; else if (z > 56 || (nd.id === 'linear' && dist < 34)) kind = 'terrace'; else if ((nd.id === 'court' || nd.id === 'chance') && dist < 30) kind = 'stone';
    place(x, z, w, d, kind);
  }
  // the new neighbourhoods: houses in Westbrook, stone halls round the university, towers in Northgate
  const extraLamps: number[][] = [];
  // v0.12: the textured Kenney kits, merged per chunk (kits.ts)
  const sub = kits.suburban ? new KitScatter(kits.suburban) : null, ind = kits.industrial ? new KitScatter(kits.industrial) : null, rk = kits.roads ? new KitScatter(kits.roads) : null;
  const solid = (b: { x0: number; x1: number; z0: number; z1: number; h: number } | null, shrink = 0.3) => { if (!b) return; colliders.push({ x0: b.x0 + shrink, x1: b.x1 - shrink, z0: b.z0 + shrink, z1: b.z1 - shrink, h: b.h }); footprints.push([b.x0, b.z0, b.x1, b.z1]); };
  const HOUSES = 'abcdefghijklmnopqrstu'.split('').map((c) => 'building-type-' + c), HOUSE_S = 7.2;
  const extraTrees: number[][] = [], extraBenches: number[][] = [], hoodSigns: [number, number, number, number, string[]][] = [
    [-129.5, -60, -150, -80, ['Westbrook', 'Westfield Park']], [-34, -125, -30, -140, ['University Quarter', 'Datapolis University']],
    [-112, -125.5, -150, -140, ['North borough', 'Northgate']], [-128.5, 8.5, -150, 30, ['West borough', 'Westbrook']], [-139, -9.5, -150, -20, ['Westbrook', 'City Hospital']],
  ];
  // v0.13 landmarks: the Stock Exchange and its plaza, the AI Lab, the Data Centre, the Startup Hub
  const keepOut = [[HOSPITAL.x0 - 3, HOSPITAL.z0 - 3, HOSPITAL.x1 + 3, -7.7], [-53, -160, -7, -123], [-112, -166, -68, -122], [-50, -230, -10, -190], [74, -234, 136, -194], [-111, -219, -71, -187], [163, -206, 187, -186], [-297, -173, -243, -119], [-297, -113, -243, -53], [-297, 3, -243, 47], ...hoodSigns.map(([x, z]) => [x - 3, z - 3, x + 3, z + 3])];
  const kept = (x0: number, x1: number, z0: number, z1: number) => keepOut.some(([a0, b0, a1, b1]) => x1 > a0 && x0 < a1 && z1 > b0 && z0 < b1);
  for (let gx = BOUNDS.x0 + 6; gx <= BOUNDS.x1 - 6; gx += 12) for (let gz = BOUNDS.z0 + 6; gz <= RIVER_Z - 6; gz += 12) {
    const hd = hoodAt(gx, gz); if (!hd || hd.kind === 'park' || hd.kind === 'hospital' || hd.kind === 'industrial' || hd.kind === 'riverside') continue;
    const w = r.uniform(7, 10.5), d = r.uniform(7, 10.5), x = gx + r.uniform(-1.5, 1.5), z = gz + r.uniform(-1.5, 1.5);
    const x0 = x - w / 2, x1 = x + w / 2, z0 = z - d / 2, z1 = z + d / 2;
    if (x0 < BOUNDS.x0 + 1 || x1 > BOUNDS.x1 - 1 || z0 < BOUNDS.z0 + 1 || z1 > RIVER_Z - 3) continue;
    if (x1 > CORE.x0 - 0.5 && z1 > CORE.z0 - 0.5) continue;
    if (onRoad(x0, x1, z0, z1, 0.6) || kept(x0, x1, z0, z1) || hoodAt(x0, z0)?.kind === 'park' || hoodAt(x1, z1)?.kind === 'park') continue;
    if (hd.kind === 'homes' && sub) {
      // a Kenney house facing its street, with a tree or planter in the garden
      const fr = frontOf(x0, x1, z0, z1), ry = fr[0] || fr[1] ? Math.atan2(fr[0], fr[1]) : r.pick([0, Math.PI / 2, Math.PI, -Math.PI / 2]), turned = Math.abs(Math.sin(ry)) > 0.5;
      const fits = HOUSES.filter((n) => { const q = sub.size(n, HOUSE_S), fw = turned ? q.d : q.w, fd = turned ? q.w : q.d; return fw < 11.2 && fd < 11.2; });
      const name = r.pick(fits), q = sub.size(name, HOUSE_S), fw = turned ? q.d : q.w, fd = turned ? q.w : q.d;
      if (onRoad(x - fw / 2, x + fw / 2, z - fd / 2, z + fd / 2, 0.4)) continue;
      solid(sub.add(name, x, z, ry, HOUSE_S));
      if (r.u() < 0.55) { const side = r.u() < 0.5 ? -1 : 1, off = q.w / 2 + 1.3, tx = x - Math.cos(ry) * side * off, tz = z + Math.sin(ry) * side * off; /* beside the house, along its width */ if (!onRoad(tx - 0.6, tx + 0.6, tz - 0.6, tz + 0.6, 0.2)) { const tb = sub.add(r.u() < 0.6 ? 'tree-large' : 'tree-small', tx, tz, r.uniform(0, 6), HOUSE_S * 0.95); if (tb) colliders.push({ x0: tx - 0.35, x1: tx + 0.35, z0: tz - 0.35, z1: tz + 0.35, h: 4 }); } }
    }
    else if (hd.kind === 'homes') place(x, z, w, d, r.u() < 0.78 ? 'terrace' : 'mid', 0.45, 0.7);
    else if (hd.kind === 'campus') place(x, z, w, d, r.u() < 0.65 ? 'stone' : 'mid', 0.5, 0.4);
    else if (hd.kind === 'oldtown') place(x, z, w, d, r.u() < 0.55 ? 'stone' : 'terrace', 0.35, 0.55);
    else if (hd.kind === 'tech') place(x, z, w, d, r.u() < 0.45 ? 'tower' : 'mid', 0.4, 0.35);
    else place(x, z, w, d, r.u() < 0.8 ? 'tower' : 'mid', 0.8, 0.7);
  }

  // skyline: Kenney towers and blocks beyond the edges of the playable city (across the river, past the bay)
  if (kc) {
    const ring: [number, number][] = [];
    for (let x = BOUNDS.x0 - 30; x <= BOUNDS.x1 + 40; x += 21) {
      const southOf = x > SOUTH.x0 - 40 && x < SOUTH.x1 + 40 ? SOUTH.z1 + 34 : RIVER_S + 30;
      ring.push([x + r.uniform(-4, 4), southOf + r.uniform(0, 50)]); ring.push([x + r.uniform(-4, 4), BOUNDS.z0 - 30 - r.uniform(0, 60)]);
    }
    for (let z = BOUNDS.z0 - 20; z <= RIVER_Z - 14; z += 21) { ring.push([BOUNDS.x0 - 30 - r.uniform(0, 60), z + r.uniform(-4, 4)]); ring.push([BOUNDS.x1 + 34 + r.uniform(0, 60), z + r.uniform(-4, 4)]); }
    for (const [x, z] of ring) {
      const tall = r.u() < 0.65, name = r.pick((tall ? KIT.tall : [...KIT.block, ...KIT.wide]).filter((n) => kc.has(n)));
      if (name) kc.add(name, x, z, r.pick([0, Math.PI / 2, Math.PI, -Math.PI / 2]), tall ? r.uniform(2.2, 4.2) : r.uniform(2.4, 3.4), { wall: r.pick(kitWalls), border: r.pick(kitBorders) }, r.u() < 0.3 ? 0.08 : r.uniform(0.25, 0.8));
    }
    city.add(kc.build());
  }

  /* ---------- landmarks ---------- */
  // Bureau HQ: stone podium, glass tower, yellow band, sliding doors facing the plaza
  {
    const x = 13, z = -13, s = B.get('f_stone', x, z), g = B.get('f_glass', x, z), t = B.get('trim', x, z);
    s.box(6, 0, -20, 20, 5.2, -6, { tile: [TX.TILE_W, TX.TILE_H], top: false, ao: true, skip: [] });
    B.get('roof', x, z).flat(6, -20, 20, -6, 5.21, 0xffffff, 6);
    g.box(8, 5.2, -18, 18, 40, -8, { tile: [TX.TILE_W, TX.TILE_H], vOff: 5.2, top: false });
    t.box(7.8, 30, -18.2, 18.2, 31.2, -7.8, { color: 0xffc531 }); t.box(9.5, 40, -16.5, 16.5, 44, -9.5, { color: 0x24365a }); t.box(12.4, 44, -13.6, 13.6, 50, -12.4, { color: 0xb4b8bc });
    t.box(8, 5.2, -20.6, 18, 5.6, -5.4, { color: 0x24365a, bottom: true });
    colliders.push({ x0: 6, x1: 20, z0: -20, z1: -6, h: 50 }); footprints.push([6, -20, 20, -6]);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(8.4, 2.4), new THREE.MeshStandardMaterial({ map: TX.panel(['City Data Bureau', 'Bureau HQ'], { w: 1024, h: 296 }), emissive: 0xffffff, emissiveIntensity: 0.15, roughness: 0.5 }));
    sign.material.emissiveMap = (sign.material as THREE.MeshStandardMaterial).map; sign.position.set(13, 7, -5.95); city.add(sign); dyn.hqSign = sign;
    doors.push(makeDoor(city, 'slide', 13, -5.86, 0, 3.2, 3, 0x9fc4e8, true));
  }
  // Data sculpture: one bar per district, height = district health
  {
    const base = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.8, 0.6, 32), new THREE.MeshStandardMaterial({ color: 0x24365a, roughness: 0.4, metalness: 0.3 })); base.position.y = 0.3; base.castShadow = true; base.receiveShadow = true; city.add(base);
    const glow = new THREE.Mesh(new THREE.TorusGeometry(3.5, 0.06, 6, 48), new THREE.MeshBasicMaterial({ color: 0xffc531 })); glow.rotation.x = Math.PI / 2; glow.position.y = 0.62; city.add(glow);
    const barMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.9, 1, 0.9).translate(0, 0.5, 0), new THREE.MeshStandardMaterial({ roughness: 0.3, metalness: 0.2, emissive: 0x332200, emissiveIntensity: 0.4 }), DISTRICTS.length); barMesh.castShadow = true; barMesh.frustumCulled = false; city.add(barMesh);
    dyn.barMesh = barMesh; dyn.bars = DISTRICTS.map((d, i) => { const a = (i / DISTRICTS.length) * Math.PI * 2; barMesh.setColorAt(i, new THREE.Color(d.pal[0])); return { x: Math.cos(a) * 2, z: Math.sin(a) * 2, h: 2, target: 2 }; });
    colliders.push({ x0: -3.6, x1: 3.6, z0: -3.6, z1: 3.6, h: 3 });
  }
  // Harbour Savings bank (Chance Market)
  {
    const x = -71, z = -61, s = B.get('f_stone', x, z), t = B.get('trim', x, z);
    s.box(-77, 0, -66, -65, 9, -57, { tile: [TX.TILE_W, TX.TILE_H], top: false, ao: true }); B.get('roof', x, z).flat(-77, -66, -65, -57, 9.01, 0xffffff, 6);
    t.box(-77.4, 9, -66.4, -64.6, 9.9, -56.6, { color: 0xd27e6c }); for (let k = 0; k < 3; k++) { t.box(-76.5, 0, -57, -65.5, 0.2 + k * 0.2, -55.2 - k * 0.6, { color: 0xd9d2c4 }); colliders.push({ x0: -76.5, x1: -65.5, z0: -57, z1: -55.2 - k * 0.6, h: 0.2 + k * 0.2 }); }
    colliders.push({ x0: -77, x1: -65, z0: -66, z1: -57, h: 9.9 }); footprints.push([-77, -66, -65, -57]);
    const cols = mergeParts([-2, -1, 1, 2].flatMap((k) => [{ g: new THREE.CylinderGeometry(0.32, 0.36, 6.6, 14), c: 0xf4efe4, m: M.t(-71 + k * 2.3, 3.3 + 0.6, -56.7) }, { g: new THREE.BoxGeometry(0.9, 0.3, 0.9), c: 0xe6dfd0, m: M.t(-71 + k * 2.3, 7.3, -56.7) }]));
    for (const k of [-2, -1, 1, 2]) colliders.push({ x0: -71 + k * 2.3 - 0.4, x1: -71 + k * 2.3 + 0.4, z0: -57.1, z1: -56.3, h: 7.4 });
    const cm = new THREE.Mesh(cols, propMat); cm.castShadow = true; city.add(cm); t.box(-77, 7.3, -57.2, -65, 8.4, -56.2, { color: 0xe9e4da, bottom: true });
    const am = new THREE.MeshBasicMaterial({ color: 0xff4b3e }); dyn.bankAlert = new THREE.Mesh(new THREE.PlaneGeometry(6, 0.8), am); dyn.bankAlert.position.set(-71, 7.85, -56.14); city.add(dyn.bankAlert); dyn.bankAlertMat = am;
    doors.push(makeDoor(city, 'swing', -71, -56.86, 0, 2.6, 3.4, 0x6b3f2a, false));
  }
  // Bootstrap Bazaar stalls and lanterns
  {
    const cols: [string, string][] = [['#d6a043', '#f6ead0'], ['#c9563f', '#f6ead0'], ['#4b9ba7', '#eef6f2'], ['#8c82ad', '#f2eef8'], ['#67bd94', '#eef6f2'], ['#e2b45c', '#3b2f1f']];
    dyn.stalls = [[-9, -71], [-9, -65], [-9, -59], [9, -71], [9, -65], [9, -59]].map(([x, z], i) => {
      const gr = new THREE.Group(); gr.position.set(x, 0, z);
      const body = new THREE.Mesh(mergeParts([{ g: new THREE.BoxGeometry(3, 1, 2), c: 0x8a6a4a, m: M.t(0, 0.5, 0) }, ...[-1.4, 1.4].flatMap((sx) => [-0.9, 0.9].map((sz) => ({ g: new THREE.BoxGeometry(0.1, 2.7, 0.1), c: 0x5a4632, m: M.t(sx, 1.35, sz) }))), { g: new THREE.BoxGeometry(2.6, 0.25, 1.4), c: r.pick([0xd9a441, 0xc9563f, 0x67bd94, 0xf1e4cf]), m: M.t(0, 1.12, 0) }]), propMat); body.castShadow = true; gr.add(body);
      const aw = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.12, 2.5), new THREE.MeshStandardMaterial({ map: TX.stripes(cols[i][0], cols[i][1]), roughness: 0.8 })); aw.position.y = 2.75; aw.rotation.x = x < 0 ? 0.12 : -0.12; aw.rotation.z = 0; aw.castShadow = true; gr.add(aw);
      gr.rotation.y = x < 0 ? Math.PI / 2 : -Math.PI / 2; gr.visible = i < 3 || i === 3; city.add(gr); colliders.push({ x0: x - 1.1, x1: x + 1.1, z0: z - 1.6, z1: z + 1.6, h: 2 }); return gr;
    });
    dyn.stalls.forEach((s: THREE.Group, i: number) => { s.visible = i < 4; s.userData.wantVisible = i < 4; });
    const lan = new THREE.InstancedMesh(new THREE.SphereGeometry(0.16, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffd27a }), 44); const mm = new THREE.Matrix4();
    for (let i = 0; i < 44; i++) { const side = i < 22 ? -1 : 1, t = (i % 22) / 21; mm.makeTranslation(side * 9.8 + 0, 4.2 - Math.sin(t * Math.PI) * 0.7, -74 + t * 18); lan.setMatrixAt(i, mm); }
    lan.visible = false; lan.frustumCulled = false; city.add(lan); dyn.lanterns = lan;
  }
  // Bayes Bay arcade with the claw machine
  {
    const x = 74, z = -40, t = B.get('trim', x, z);
    B.get('f_stucco', x, z).box(71, 0, -43, 77, 4.6, -37, { color: 0x7ec7c1, tile: [TX.TILE_W, TX.TILE_H], top: false, ao: true }); B.get('roof', x, z).flat(71, -43, 77, -37, 4.61, 0xffffff, 6);
    t.box(70.6, 4.6, -43.4, 77.4, 5.0, -36.6, { color: 0x2b3446 }); colliders.push({ x0: 71, x1: 77, z0: -43, z1: -37, h: 5 }); footprints.push([71, -43, 77, -37]);
    const claw = new THREE.Group(); claw.position.set(72.8, 0, -35.8);
    const cm1 = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.3, 1.4), new THREE.MeshStandardMaterial({ color: 0xff6f9a, roughness: 0.4 })); cm1.position.y = 0.65; cm1.castShadow = true; claw.add(cm1);
    const cm2 = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.8, 1.4), new THREE.MeshStandardMaterial({ color: 0xcfeaff, transparent: true, opacity: 0.16, roughness: 0.05, depthWrite: false })); cm2.position.y = 2.2; cm2.renderOrder = 2; claw.add(cm2);
    // a pile of prizes in the pit
    { const balls = mergeParts(Array.from({ length: 22 }, (_, k) => ({ g: new THREE.SphereGeometry(0.12, 10, 8), c: [0xff6f9a, 0xffc531, 0x56b4e9, 0x3fd69a, 0xcc79a7, 0xff9f43][k % 6], m: M.t(Math.sin(k * 2.4) * 0.55, 1.42 + (k % 3) * 0.07, Math.cos(k * 1.7) * 0.45) }))); const pile = new THREE.Mesh(balls, propMat); claw.add(pile); }
    const cm3 = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.3, 1.5), new THREE.MeshStandardMaterial({ color: 0xffc531, emissive: 0xffc531, emissiveIntensity: 0.4 })); cm3.position.y = 3.25; claw.add(cm3);
    city.add(claw); dyn.claw = claw; colliders.push({ x0: 71.9, x1: 73.7, z0: -36.6, z1: -35, h: 3.4 });
    const neon = new THREE.Mesh(new THREE.PlaneGeometry(5, 1.1), new THREE.MeshStandardMaterial({ map: TX.panel(['Quay arcade', 'Fair Play?'], { w: 512, h: 112, small: true, bg: '#1a0f24', accent: '#ff6f9a' }), emissive: 0xffffff, emissiveIntensity: 0.1 }));
    (neon.material as THREE.MeshStandardMaterial).emissiveMap = (neon.material as THREE.MeshStandardMaterial).map; neon.position.set(74, 5.6, -36.55); city.add(neon); dyn.arcadeSign = neon;
    dyn.balloons = [0xff6f61, 0xffc531, 0x56b4e9, 0x3fd69a, 0xcc79a7, 0xe69f00].map((c, i) => { const b = new THREE.Mesh(new THREE.SphereGeometry(0.4, 12, 10), new THREE.MeshStandardMaterial({ color: c, roughness: 0.3 })); b.position.set(71.6 + i * 0.95, 6.6 + (i % 2) * 0.5, -36.4); b.visible = false; b.userData.wantVisible = false; city.add(b); return b; });
    doors.push(makeDoor(city, 'swing', 75.6, -36.86, 0, 1.4, 2.6, 0x2b3446, false));
  }
  // Courthouse
  {
    const x = 71, z = 61, s = B.get('f_stone', x, z), t = B.get('trim', x, z);
    s.box(64, 0, 57, 78, 8, 66, { tile: [TX.TILE_W, TX.TILE_H], top: false, ao: true }); B.get('roof', x, z).flat(64, 57, 78, 66, 8.01, 0xffffff, 6);
    for (let k = 0; k < 4; k++) t.box(63.4 + k * 0.1, 0, 55.2 - k * 0 + k * 0.45, 78.6 - k * 0.1, 0.18 + k * 0.18, 57, { color: 0xe6dfd0 });
    t.box(63.6, 7.6, 54.4, 78.4, 8.4, 57, { color: 0xe9e4da, bottom: true });
    const cols = mergeParts([-3, -2, -1, 1, 2, 3].map((k) => ({ g: new THREE.CylinderGeometry(0.33, 0.38, 6.9, 14), c: 0xf8f4ea, m: M.t(71 + k * 2.1, 4.15, 55.1) })));
    const cm = new THREE.Mesh(cols, propMat); cm.castShadow = true; city.add(cm);
    const ped = new THREE.Mesh(new THREE.CylinderGeometry(0, 1, 1, 4, 1), new THREE.MeshStandardMaterial({ color: 0xd8ccb2, roughness: 0.7 })); ped.rotation.y = Math.PI / 4; ped.scale.set(10.6, 2.4, 3.4); ped.position.set(71, 9.6, 56); ped.castShadow = true; city.add(ped);
    colliders.push({ x0: 64, x1: 78, z0: 57, z1: 66, h: 11 }); footprints.push([64, 57, 78, 66]);
    for (const k of [-3, -2, -1, 1, 2, 3]) colliders.push({ x0: 71 + k * 2.1 - 0.4, x1: 71 + k * 2.1 + 0.4, z0: 54.7, z1: 55.5, h: 8 });
    doors.push(makeDoor(city, 'swing', 71, 56.86, Math.PI, 2.8, 4, 0x4a3426, false));
    for (let k = 0; k < 4; k++) colliders.push({ x0: 63.4, x1: 78.6, z0: 55.2 + k * 0.45, z1: 57, h: 0.18 + k * 0.18 });
    // traffic camera on the junction
    const pole = new THREE.Mesh(mergeParts([{ g: new THREE.CylinderGeometry(0.1, 0.12, 5.4, 8), c: 0x30394a, m: M.t(52, 2.7, 44) }, { g: new THREE.BoxGeometry(0.4, 0.4, 0.9), c: 0x30394a, m: M.t(52, 5.3, 44.4) }]), propMat); city.add(pole);
    dyn.camLight = new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 8), new THREE.MeshBasicMaterial({ color: 0xff4b3e })); dyn.camLight.position.set(52, 5.35, 44.9); city.add(dyn.camLight);
    colliders.push({ x0: 51.7, x1: 52.3, z0: 43.7, z1: 44.3, h: 5 });
  }
  // Construction gate for the next borough (east), with a tower crane; the west one opened onto Westbrook in v0.8
  for (const s of [1]) {
    const x = s * 100; // v0.12: the gate opened onto Harbour Works; its crane stays
    const crane = new THREE.Group(); crane.position.set(x + s * 6, 0, -12);
    const parts: { g: THREE.BufferGeometry; c: number; m: THREE.Matrix4 }[] = [];
    for (let y = 0; y < 34; y += 2) { for (const [a, b] of [[-0.8, -0.8], [0.8, -0.8], [-0.8, 0.8], [0.8, 0.8]]) parts.push({ g: new THREE.BoxGeometry(0.14, 2, 0.14), c: 0xf0b82e, m: M.t(a, y + 1, b) }); parts.push({ g: new THREE.BoxGeometry(1.7, 0.1, 0.1), c: 0xf0b82e, m: M.trs(0, y + 1, -0.8, 0, 0, 0.9) }); parts.push({ g: new THREE.BoxGeometry(0.1, 0.1, 1.7), c: 0xf0b82e, m: M.trs(0.8, y + 1, 0, 0.9, 0, 0) }); }
    parts.push({ g: new THREE.BoxGeometry(30, 0.9, 1.2), c: 0xf0b82e, m: M.t(-s * 9, 34.5, 0) }, { g: new THREE.BoxGeometry(3, 2.2, 2.2), c: 0xe9e4da, m: M.t(0, 33, 1.4) }, { g: new THREE.BoxGeometry(4, 2, 2), c: 0x6b6f75, m: M.t(s * 6, 33.6, 0) }, { g: new THREE.BoxGeometry(0.05, 14, 0.05), c: 0x30343c, m: M.t(-s * 18, 27, 0) }, { g: new THREE.BoxGeometry(1.2, 0.8, 1.2), c: 0x30343c, m: M.t(-s * 18, 19.6, 0) });
    const cm = new THREE.Mesh(mergeParts(parts), propMat); cm.castShadow = true; crane.add(cm); crane.userData.keep = true; city.add(crane); colliders.push({ x0: x + s * 6 - 1, x1: x + s * 6 + 1, z0: -13, z1: -11, h: 34 });
    dyn['crane' + s] = cm;
  }
  // City Hospital: white blocks, a taller ward wing, red crosses, a canopy over the sliding doors
  {
    const { x0, z0, x1, z1 } = HOSPITAL, x = (x0 + x1) / 2, z = (z0 + z1) / 2, s = B.get('f_office', x, z), t = B.get('trim', x, z), H1 = 4 * TX.FLOOR, H2 = 8 * TX.FLOOR;
    s.box(x0, 0, z0, x1, H1, z1, { color: 0xf6f7f9, tile: [TX.TILE_W, TX.TILE_H], top: false, ao: true }); B.get('roof', x, z).flat(x0, z0, x1, z1, H1 + 0.01, 0xffffff, 6);
    s.box(x0 + 3, H1, z0 + 2, x0 + 15, H2, z1 - 4, { color: 0xf6f7f9, tile: [TX.TILE_W, TX.TILE_H], vOff: H1, top: false }); B.get('roof', x0 + 9, z).flat(x0 + 3, z0 + 2, x0 + 15, z1 - 4, H2 + 0.01, 0xffffff, 6);
    t.box(x0 - 0.2, H1 - 0.5, z0 - 0.2, x1 + 0.2, H1 + 0.6, z1 + 0.2, { color: 0x2f7fb8, top: true, bottom: true }); t.box(x0 + 2.8, H2 - 0.4, z0 + 1.8, x0 + 15.2, H2 + 0.6, z1 - 3.8, { color: 0x2f7fb8, bottom: true });
    t.box(x - 6, 3.3, z1, x + 6, 3.6, z1 + 4.5, { color: 0x24365a, bottom: true });
    for (const cx of [x - 5.6, x + 5.6]) { t.box(cx - 0.15, 0, z1 + 4.1, cx + 0.15, 3.3, z1 + 4.4, { color: 0xd9dde3 }); colliders.push({ x0: cx - 0.2, x1: cx + 0.2, z0: z1 + 4, z1: z1 + 4.5, h: 3.3 }); }
    // red crosses on the wing and above the doors
    for (const [cx, cy, cz, k] of [[x0 + 9, H2 - 4.2, z1 - 3.94, 1.6], [x + 8, H1 - 2.2, z1 + 0.06, 1]]) { t.box(cx - 1.5 * k, cy - 0.45 * k, cz, cx + 1.5 * k, cy + 0.45 * k, cz + 0.12, { color: 0xd8312a }); t.box(cx - 0.45 * k, cy - 1.5 * k, cz, cx + 0.45 * k, cy + 1.5 * k, cz + 0.12, { color: 0xd8312a }); }
    colliders.push({ x0, x1, z0, z1, h: H2 }); footprints.push([x0, z0, x1, z1]);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(9, 1.6), new THREE.MeshStandardMaterial({ map: TX.panel(['City Hospital', 'A&E · open 24 hours'], { w: 1024, h: 182, accent: '#d8312a' }), emissive: 0xffffff, emissiveIntensity: 0.15, roughness: 0.5 }));
    (sign.material as THREE.MeshStandardMaterial).emissiveMap = (sign.material as THREE.MeshStandardMaterial).map; sign.position.set(x - 3, 5.0, z1 + 0.06); city.add(sign); dyn.hospitalSign = sign;
    doors.push(makeDoor(city, 'slide', x, z1 + 0.14, 0, 3.2, 3, 0x9fc4e8, true));
    B.get('pave', x, z1 + 5).flat(x0, z1, x1, -8.2, 0.05, 0xe4e1da, 3);
    for (const [px] of [[x0 + 2], [x1 - 2]]) for (let k = 0; k < 3; k++) extraTrees.push([px + (px < x ? k * 3.4 : -k * 3.4), z1 + 7]);
  }
  // Datapolis University: stone hall with a portico and clock tower, facing a lawn quad
  {
    const { x0, z0, x1, z1 } = UNI_HALL, x = (x0 + x1) / 2, z = (z0 + z1) / 2, s = B.get('f_stone', x, z), t = B.get('trim', x, z), H = 3 * TX.FLOOR;
    s.box(x0, 0, z0, x1, H, z1, { tile: [TX.TILE_W, TX.TILE_H], top: false, ao: true }); B.get('roof', x, z).flat(x0, z0, x1, z1, H + 0.01, 0xffffff, 6);
    t.box(x0 - 0.3, H, z0 - 0.3, x1 + 0.3, H + 0.9, z1 + 0.3, { color: 0xb9a57e });
    s.box(x - 3, H, z - 3, x + 3, H + 10, z + 3, { tile: [TX.TILE_W, TX.TILE_H], vOff: H, top: false }); t.box(x - 3.3, H + 10, z - 3.3, x + 3.3, H + 10.6, z + 3.3, { color: 0xb9a57e });
    const clock = new THREE.Mesh(new THREE.CircleGeometry(1.6, 32), new THREE.MeshStandardMaterial({ color: 0xf4efe4, emissive: 0xffe9b0, emissiveIntensity: 0.15, roughness: 0.5 })); clock.position.set(x, H + 7, z + 3.02); city.add(clock);
    const roofCap = new THREE.Mesh(new THREE.ConeGeometry(4.6, 5, 4), new THREE.MeshStandardMaterial({ color: 0x3f5a4e, roughness: 0.6 })); roofCap.rotation.y = Math.PI / 4; roofCap.position.set(x, H + 13.1, z); roofCap.castShadow = true; city.add(roofCap);
    for (let k = 0; k < 3; k++) { t.box(x - 9 - k * 0.3, 0, z1, x + 9 + k * 0.3, 0.18 + k * 0.18, z1 + 3.6 - k * 0.9, { color: 0xe6dfd0 }); colliders.push({ x0: x - 9 - k * 0.3, x1: x + 9 + k * 0.3, z0: z1, z1: z1 + 3.6 - k * 0.9, h: 0.18 + k * 0.18 }); }
    t.box(x - 9.4, 7, z1, x + 9.4, 7.8, z1 + 3.4, { color: 0xe9e4da, bottom: true });
    const cols = mergeParts([-3, -2, -1, 1, 2, 3].map((k) => ({ g: new THREE.CylinderGeometry(0.33, 0.38, 6.5, 14), c: 0xf8f4ea, m: M.t(x + k * 2.6, 3.8, z1 + 2.6) })));
    const cm = new THREE.Mesh(cols, propMat); cm.castShadow = true; city.add(cm);
    for (const k of [-3, -2, -1, 1, 2, 3]) colliders.push({ x0: x + k * 2.6 - 0.4, x1: x + k * 2.6 + 0.4, z0: z1 + 2.2, z1: z1 + 3, h: 7 });
    const ped = new THREE.Mesh(new THREE.CylinderGeometry(0, 1, 1, 4, 1), new THREE.MeshStandardMaterial({ color: 0xd8ccb2, roughness: 0.7 })); ped.rotation.y = Math.PI / 4; ped.scale.set(13.4, 2.2, 3.4); ped.position.set(x, 8.9, z1 + 1.7); ped.castShadow = true; city.add(ped);
    colliders.push({ x0, x1, z0, z1, h: H + 13 }); footprints.push([x0, z0, x1, z1]);
    doors.push(makeDoor(city, 'swing', x, z1 + 0.14, 0, 2.8, 4, 0x4a3426, false));
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(9, 1.4), new THREE.MeshStandardMaterial({ map: TX.panel(['Datapolis University', 'Statistics · Computing · Economics'], { w: 1024, h: 160, bg: '#2a3a2f', accent: '#b9a57e' }), emissive: 0xffffff, emissiveIntensity: 0.1, roughness: 0.6 }));
    (sign.material as THREE.MeshStandardMaterial).emissiveMap = (sign.material as THREE.MeshStandardMaterial).map; sign.position.set(x, H - 1.2, z1 + 0.06); city.add(sign);
    // the quad: lawn, a cross of paths, trees round the edge, benches
    const q0 = z1 + 4, q1 = -125;
    B.get('grass', x, (q0 + q1) / 2).flat(-52, q0, -8, q1, 0.03, 0xffffff, 6);
    B.get('pave', x, (q0 + q1) / 2).flat(x - 1.6, z1, x + 1.6, q1 + 1.5, 0.05, 0xd6cdb9, 3); B.get('pave', x, (q0 + q1) / 2).flat(-52, (q0 + q1) / 2 - 1.4, -8, (q0 + q1) / 2 + 1.4, 0.05, 0xd6cdb9, 3);
    for (let k = 0; k < 6; k++) { extraTrees.push([-49 + k * 3.4, q1 - 3], [-11 - k * 3.4, q1 - 3]); }
    for (const bx of [x - 8, x + 8]) extraBenches.push([bx, (q0 + q1) / 2 - 2.6, Math.PI], [bx, (q0 + q1) / 2 + 2.6, 0]);
  }
  // Westfield Park: lawns, paths, a pond, plenty of trees and benches
  {
    const p = HOODS.find((h) => h.id === 'park')!, cx = (p.x0 + p.x1) / 2, cz = (p.z0 + p.z1) / 2;
    B.get('grass', cx, cz).flat(p.x0 + 0.4, p.z0 + 0.4, p.x1 - 0.4, p.z1 - 0.4, 0.03, 0xffffff, 6);
    B.get('pave', cx, cz).flat(cx - 1.6, p.z0 + 0.4, cx + 1.6, p.z1 - 0.4, 0.05, 0xd6cdb9, 3); B.get('pave', cx, cz).flat(p.x0 + 0.4, cz - 1.6, p.x1 - 0.4, cz + 1.6, 0.05, 0xd6cdb9, 3);
    const px = cx + 9, pz = cz - 12, pr = 6.5;
    const pond = new THREE.Mesh(new THREE.CircleGeometry(pr, 40), water); pond.rotation.x = -Math.PI / 2; pond.position.set(px, 0.06, pz); pond.userData.keep = true; city.add(pond);
    const rim = new THREE.Mesh(new THREE.RingGeometry(pr, pr + 0.7, 40).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xb9b5ac, roughness: 0.8 })); rim.position.set(px, 0.12, pz); rim.userData.keep = true; city.add(rim);
    colliders.push({ x0: px - pr * 0.8, x1: px + pr * 0.8, z0: pz - pr * 0.8, z1: pz + pr * 0.8, h: 0.6 });
    for (let k = 0; k < 46; k++) {
      const tx = r.uniform(p.x0 + 3, p.x1 - 3), tz = r.uniform(p.z0 + 3, p.z1 - 3);
      if (Math.abs(tx - cx) < 4 || Math.abs(tz - cz) < 4 || Math.hypot(tx - px, tz - pz) < pr + 3 || extraTrees.some(([a, b]) => Math.hypot(a - tx, b - tz) < 4.5)) continue;
      extraTrees.push([tx, tz]);
    }
    for (const t of [-14, -6, 6, 14]) extraBenches.push([cx + t, cz - 2.6, 0], [cx + 2.6, cz + t, -Math.PI / 2]);
  }
  /* ---------- v0.12: Harbour Works (east of the bay) ---------- */
  if (ind) {
    const S_IND = 10.5, BIG = 'abcdefghijklmnopqrst'.split('').map((c) => 'building-' + c), FILL = ['detail-tank', 'detail-tank-large', 'chimney-large', 'chimney-medium', 'chimney-basic', 'water-tower'];
    // the blocks between the streets, inside the pavements (x0, z0, x1, z1)
    const blocks = [[105, -163, 142, -124], [158, -163, 192, -124], [208, -163, 235, -124], [208, -108, 235, -8], [173, -78, 191, -9], [105, 8, 192, 42], [208, 8, 235, 42], [105, 58, 192, 70], [208, 58, 235, 70], [105, -19, 140, -9]];
    const placed: number[][] = [];
    const clear = (a: number[]) => !placed.some((b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1]);
    for (const [bx0, bz0, bx1, bz1] of blocks) {
      for (let tries = 0; tries < 46; tries++) {
        const big = tries < 30, name = r.pick(big ? BIG : FILL), s = big ? S_IND : name === 'water-tower' ? 9 : name.startsWith('chimney') ? 10 : 8.5;
        const ry = r.pick([0, Math.PI / 2, Math.PI, -Math.PI / 2]), q = ind.size(name, s), turned = Math.abs(Math.sin(ry)) > 0.5, fw = turned ? q.d : q.w, fd = turned ? q.w : q.d;
        if (fw > bx1 - bx0 - 1 || fd > bz1 - bz0 - 1) continue;
        const x = r.uniform(bx0 + 0.5 + fw / 2, bx1 - 0.5 - fw / 2), z = r.uniform(bz0 + 0.5 + fd / 2, bz1 - 0.5 - fd / 2), box = [x - fw / 2 - 1.2, z - fd / 2 - 1.2, x + fw / 2 + 1.2, z + fd / 2 + 1.2];
        if (!clear(box) || onRoad(box[0] + 1, box[2] - 1, box[1] + 1, box[3] - 1, 0.2)) continue;
        placed.push(box); solid(ind.add(name, x, z, ry, s));
      }
    }
    // container yard on the north quay: stacks one to three high, in rows with aisles
    for (const [ax0, ax1] of [[106, 141], [159, 190]]) for (const rz of [-88.2, -91.4, -96.2, -99.4, -104.2]) for (let x = ax0 + 3.4; x < ax1 - 3; x += 6.6) {
      if (r.u() < 0.18) continue; const levels = 1 + Math.floor(r.u() * 3);
      for (let k = 0; k < levels; k++) ind.add(r.pick(['shipping-container-a', 'shipping-container-b', 'shipping-container-c']), x, rz, Math.PI / 2, 7.4, k * 2.6);
      colliders.push({ x0: x - 3.05, x1: x + 3.05, z0: rz - 1.4, z1: rz + 1.4, h: levels * 2.6 }); footprints.push([x - 3, rz - 1.3, x + 3, rz + 1.3]);
    }
    // two ship-to-shore cranes on the quay, booms over the water
    const cparts: { g: THREE.BufferGeometry; c: number; m: THREE.Matrix4 }[] = [];
    for (const cx of [120, 142]) {
      for (const lx of [-6, 6]) for (const lz of [-88.5, -82.8]) { cparts.push({ g: new THREE.BoxGeometry(1, 27, 1), c: 0x2f6fb5, m: M.t(cx + lx, 13.5, lz) }); colliders.push({ x0: cx + lx - 0.6, x1: cx + lx + 0.6, z0: lz - 0.6, z1: lz + 0.6, h: 27 }); }
      for (const lz of [-88.5, -82.8]) cparts.push({ g: new THREE.BoxGeometry(13, 0.9, 0.9), c: 0x2f6fb5, m: M.t(cx, 9, lz) }, { g: new THREE.BoxGeometry(13, 1.1, 1.1), c: 0x2f6fb5, m: M.t(cx, 26.5, lz) });
      cparts.push({ g: new THREE.BoxGeometry(1.6, 1.6, 52), c: 0xe9e4da, m: M.t(cx, 28, -78) }, { g: new THREE.BoxGeometry(3, 2.4, 3.2), c: 0xffc531, m: M.t(cx, 25.6, -66) }, { g: new THREE.BoxGeometry(0.12, 17, 0.12), c: 0x2a3140, m: M.t(cx, 19, -70) }, { g: new THREE.BoxGeometry(2.6, 0.5, 6.2), c: 0x2a3140, m: M.t(cx, 10.4, -70) });
      for (let k = 0; k < 6; k++) cparts.push({ g: new THREE.BoxGeometry(0.25, 6.5, 0.25), c: 0xe9e4da, m: M.trs(cx, 31, -98 + k * 8, k % 2 ? 0.55 : -0.55) });
    }
    const cranes = new THREE.Mesh(mergeParts(cparts), propMat); cranes.castShadow = true; cranes.userData.keep = true; city.add(cranes);
    // a container ship moored in the bay
    const sx = 131, sz = -71, hull = mergeParts([
      { g: new THREE.BoxGeometry(44, 4.2, 10.4), c: 0x24365a, m: M.t(sx, 1.5, sz) }, { g: new THREE.BoxGeometry(44, 1.6, 10.5), c: 0xb23b2e, m: M.t(sx, -1.4, sz) },
      { g: new THREE.BoxGeometry(7.35, 4.2, 7.35), c: 0x24365a, m: M.trs(sx + 22, 1.5, sz, Math.PI / 4) }, { g: new THREE.BoxGeometry(7.4, 1.6, 7.4), c: 0xb23b2e, m: M.trs(sx + 22, -1.4, sz, Math.PI / 4) },
      { g: new THREE.BoxGeometry(8, 9, 9.6), c: 0xf2f0e6, m: M.t(sx - 17, 8, sz) }, { g: new THREE.BoxGeometry(8.1, 1.2, 9.7), c: 0x1f2328, m: M.t(sx - 17, 10.6, sz) },
      { g: new THREE.CylinderGeometry(1.2, 1.4, 5, 12), c: 0xb23b2e, m: M.t(sx - 19.5, 14.5, sz) }, { g: new THREE.BoxGeometry(44, 0.3, 10.2), c: 0x6b6f75, m: M.t(sx, 3.65, sz) },
    ]);
    const ship = new THREE.Mesh(hull, propMat); ship.castShadow = true; ship.userData.keep = true; city.add(ship); dyn.ship = ship;
    for (let x = sx - 10; x < sx + 18; x += 6.4) for (const dz of [-3, 0, 3]) { const levels = 1 + Math.floor(r.u() * 3); for (let k = 0; k < levels; k++) ind.add(r.pick(['shipping-container-a', 'shipping-container-b', 'shipping-container-c']), x, sz + dz, Math.PI / 2, 7.4, 3.8 + k * 2.6); }
    // wind turbines on the far shore
    for (const [wx, wz] of [[262, -120], [270, -60], [264, 0], [272, 52]]) ind.add('windmill', wx, wz, -Math.PI / 2, 14);
    hoodSigns.push([108.5, -9.6, 120, -30, ['East borough', 'Harbour Works']], [151, -121, 151, -140, ['Harbour Works', 'Container quay']]);
  }
  if (rk) {
    // street props in the docks: dumpsters by the warehouses, power lines along the quay road
    for (let k = 0; k < 22; k++) { const x = r.uniform(108, 232), z = r.uniform(-160, 68), box = [x - 1.3, z - 1.3, x + 1.3, z + 1.3]; if (hoodAt(x, z)?.id !== 'harbour' || onRoad(box[0], box[2], box[1], box[3], 0.3) || (x < 171 && z > -82 && z < -20) || colliders.some((c) => x > c.x0 - 1.5 && x < c.x1 + 1.5 && z > c.z0 - 1.5 && z < c.z1 + 1.5)) continue; solid(rk.add('dumpster', x, z, r.pick([0, Math.PI / 2]), 6.5), 0.1); }
    for (let z = -158; z < 66; z += 26) { if (Math.abs(z + 116) < 12 || Math.abs(z) < 12 || Math.abs(z - 50) < 12) continue; rk.add('electricity-pole', 209.4, z, Math.PI / 2, 15); colliders.push({ x0: 209, x1: 209.8, z0: z - 0.4, z1: z + 0.4, h: 8 }); }
  }

  /* ---------- v0.12: bridges over the river ---------- */
  for (const bx of BRIDGES) {
    const t = B.get('trim', bx, (RIVER_Z + RIVER_S) / 2), z0 = RIVER_Z - 0.5, z1 = RIVER_S + 0.5;
    t.box(bx - BW, -1.6, z0, bx + BW, 0, z1, { color: 0xb9b5ac, top: false }); // deck edge
    for (const s of [-1, 1]) { // parapets, with a cap
      t.box(bx + s * BW - 0.25, 0, z0, bx + s * BW + 0.25, 1.05, z1, { color: 0xc9c4b8 }); t.box(bx + s * BW - 0.35, 1.05, z0, bx + s * BW + 0.35, 1.2, z1, { color: 0x8f8b82 });
      colliders.push({ x0: bx + s * BW - 0.35, x1: bx + s * BW + 0.35, z0, z1, h: 1.4 });
      for (let z = RIVER_Z + 8; z < RIVER_S - 4; z += 15) extraLamps.push([bx + s * (BW - 0.6), z, s > 0 ? -Math.PI / 2 : Math.PI / 2]);
    }
    for (const pz of [RIVER_Z + 20, RIVER_S - 20]) t.box(bx - BW + 1, -4, pz - 2, bx + BW - 1, -1.6, pz + 2, { color: 0x9c9890 }); // piers
    for (let k = 0; k < 3; k++) { const a0 = RIVER_Z + k * 20, a1 = a0 + 20; t.box(bx - BW, -2.2, a0 + 2, bx + BW, -1.6, a1 - 2, { color: 0xa8a399, top: false }); } // arch soffits
  }

  /* ---------- v0.12: Riverside, the south bank ---------- */
  {
    // promenade along the water: railing, benches, lamps, trees, café tables under umbrellas
    for (const [a, b] of spans(SOUTH.x0, SOUTH.x1)) for (let x = a; x < b - 0.5; x += 10) B.get('metal', x, RIVER_S).box(x, 0.25, RIVER_S + 0.45, Math.min(b, x + 10), 1.25, RIVER_S + 0.55, { color: 0x3a4250, top: true });
    B.get('pave', (SOUTH.x0 + SOUTH.x1) / 2, RIVER_S + 3).flat(SOUTH.x0, RIVER_S + 0.5, SOUTH.x1, RIVER_S + 6.5, 0.03, 0xd6cdb9, 3);
    for (let x = SOUTH.x0 + 6; x < SOUTH.x1 - 4; x += 14) { if (BRIDGES.some((bx) => Math.abs(x - bx) < BW + 3)) continue; extraBenches.push([x, RIVER_S + 2.2, 0]); extraLamps.push([x + 7, RIVER_S + 1.4, 0]); if (r.u() < 0.6) extraTrees.push([x + 3.5, RIVER_S + 5.4]); }
    const tparts: { g: THREE.BufferGeometry; c: number; m: THREE.Matrix4 }[] = [];
    for (const [tx, tz] of [[-100, 141], [-93, 141], [-86, 141], [-40, 141], [-33, 141], [-26, 141], [-16, 141], [14, 141], [21, 141], [28, 141]]) {
      const col = r.pick([0xd8312a, 0x2f7fb8, 0x3fa66b, 0xf0b82e]);
      tparts.push({ g: new THREE.CylinderGeometry(0.5, 0.5, 0.06, 14), c: 0xf2f0e6, m: M.t(tx, 0.76, tz) }, { g: new THREE.CylinderGeometry(0.06, 0.06, 0.76, 6), c: 0x2a3140, m: M.t(tx, 0.38, tz) },
        { g: new THREE.CylinderGeometry(0.03, 0.03, 2.3, 6), c: 0x2a3140, m: M.t(tx, 1.4, tz) }, { g: new THREE.ConeGeometry(1.6, 0.6, 10), c: col, m: M.t(tx, 2.6, tz) });
      for (const [dx, dz] of [[0.85, 0], [-0.85, 0]]) tparts.push({ g: new THREE.BoxGeometry(0.42, 0.45, 0.42), c: 0x8a6a4a, m: M.t(tx + dx, 0.22, tz + dz) });
      colliders.push({ x0: tx - 0.6, x1: tx + 0.6, z0: tz - 0.6, z1: tz + 0.6, h: 0.8 });
    }
    const tables = new THREE.Mesh(mergeParts(tparts), propMat); tables.castShadow = true; city.add(tables);
    // restaurants and bars facing the river, then the cinema and a food hall behind
    for (const [x, z, w, d] of [[-104, 156, 9, 10], [-93, 156, 10, 10], [-27, 156, 9, 10], [-17, 156, 9, 10], [17, 156, 10, 10], [28, 156, 10, 10], [-137, 152, 10, 10], [-137, 192, 10, 12], [17, 192, 10, 12], [30, 192, 9, 12], [-104, 196, 11, 12], [-91, 196, 11, 12]]) place(x, z, w, d, 'mid', 1, 0);
    {
      const x0 = -78, x1 = -20, z0 = 182, z1 = 206, x = (x0 + x1) / 2, z = (z0 + z1) / 2, H = 15, sw = B.get('f_office', x, z), t = B.get('trim', x, z);
      sw.box(x0, 0, z0, x1, H, z1, { color: 0x3b3556, tile: [TX.TILE_W, TX.TILE_H], top: false, ao: true }); B.get('roof', x, z).flat(x0, z0, x1, z1, H + 0.01, 0xffffff, 6);
      t.box(x0 - 0.3, H, z0 - 0.3, x1 + 0.3, H + 0.8, z1 + 0.3, { color: 0xffc531 }); t.box(x - 12, 4.2, z0 - 3.2, x + 12, 4.6, z0, { color: 0x24365a, bottom: true });
      colliders.push({ x0, x1, z0, z1, h: H }, { x0: x - 8, x1: x + 8, z0: z0 - 6, z1: z0, y0: -5, h: 0.1 }); footprints.push([x0, z0, x1, z1]); // (the second keeps street trees off the entrance)
      const marquee = new THREE.Mesh(new THREE.PlaneGeometry(22, 3.2), new THREE.MeshStandardMaterial({ map: TX.panel(['Riverside Cinema', 'Now showing: The Outlier'], { w: 1400, h: 204, accent: '#ffc531' }), emissive: 0xffffff, emissiveIntensity: 0.35, roughness: 0.5 }));
      (marquee.material as THREE.MeshStandardMaterial).emissiveMap = (marquee.material as THREE.MeshStandardMaterial).map; marquee.position.set(x, 7.4, z0 - 0.06); marquee.rotation.y = Math.PI; city.add(marquee); dyn.cinemaSign = marquee;
      doors.push(makeDoor(city, 'slide', x, z0 - 0.14, Math.PI, 4.2, 3, 0x9fc4e8, true));
    }
    // the Riverside Wheel: 42 m across, turning slowly, lit cabins at night
    {
      const wx = -60, wz = 152, R = 21, axle = R + 4.5, wheel = new THREE.Group(); wheel.position.set(wx, axle, wz);
      const steel = new THREE.MeshStandardMaterial({ color: 0xe9e4da, roughness: 0.4, metalness: 0.6 });
      for (const dz of [-1.3, 1.3]) { const rim = new THREE.Mesh(new THREE.TorusGeometry(R, 0.28, 8, 96), steel); rim.position.z = dz; wheel.add(rim); }
      const spokes: THREE.BufferGeometry[] = []; for (let k = 0; k < 24; k++) { const a = (k / 24) * Math.PI * 2; for (const dz of [-1.3, 1.3]) spokes.push(new THREE.CylinderGeometry(0.07, 0.07, R, 5).translate(0, R / 2, 0).rotateZ(a).translate(0, 0, dz)); }
      wheel.add(new THREE.Mesh(mergeGeometries(spokes)!, steel), new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 3.4, 16).rotateX(Math.PI / 2), steel));
      const cabinMat = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.4, emissive: 0xffd27a, emissiveIntensity: 0 });
      const cabins: THREE.Mesh[] = [], palette = [0xd8312a, 0x2f7fb8, 0x3fa66b, 0xf0b82e, 0xcc79a7, 0xff9f43];
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2, g = new THREE.BoxGeometry(2.2, 2.4, 2.4), c = new THREE.Color(palette[k % palette.length]), cols = new Float32Array(g.attributes.position.count * 3);
        for (let i = 0; i < cols.length; i += 3) { cols[i] = c.r; cols[i + 1] = c.g; cols[i + 2] = c.b; } g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
        const cab = new THREE.Mesh(g, cabinMat); cab.position.set(Math.cos(a) * R, Math.sin(a) * R - 1.6, 0); cab.castShadow = true; wheel.add(cab); cabins.push(cab);
      }
      const legs = mergeParts([[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sxl, szl]) => ({ g: new THREE.CylinderGeometry(0.45, 0.6, Math.hypot(9, axle), 8), c: 0xe9e4da, m: new THREE.Matrix4().makeTranslation(wx + sxl * 4.5, axle / 2, wz + szl * 2.6).multiply(new THREE.Matrix4().makeRotationZ(-sxl * Math.atan2(9, axle))) })));
      const legMesh = new THREE.Mesh(legs, propMat); legMesh.castShadow = true; legMesh.userData.keep = true; city.add(legMesh); wheel.userData.keep = true; city.add(wheel);
      for (const sxl of [-1, 1]) colliders.push({ x0: wx + sxl * 9 - 0.8, x1: wx + sxl * 9 + 0.8, z0: wz - 3.4, z1: wz + 3.4, h: 3 });
      B.get('pave', wx, wz).flat(wx - 14, wz - 7, wx + 14, wz + 7, 0.04, 0xd9c7a5, 3);
      dyn.wheel = { wheel, cabins, cabinMat };
    }
    hoodSigns.push([9.5, 140.2, 0, 120, ['South bank', 'Riverside']], [-110.5, 140.2, -120, 120, ['South bank', 'Riverside']]);
  }
  /* ---------- v0.15: Old Town (west): the Datapolis Library and the Clock Tower on Old Town Square ---------- */
  {
    // the Library: a stone hall with a portico and a green copper dome
    const x0 = -290, x1 = -250, z0 = -160, z1 = -130, x = (x0 + x1) / 2, z = (z0 + z1) / 2, H = 13, st = B.get('f_stone', x, z), t = B.get('trim', x, z);
    st.box(x0, 0, z0, x1, H, z1, { tile: [TX.TILE_W, TX.TILE_H], top: false, ao: true }); B.get('roof', x, z).flat(x0, z0, x1, z1, H + 0.01, 0xffffff, 6);
    t.box(x0 - 0.4, H, z0 - 0.4, x1 + 0.4, H + 1, z1 + 0.4, { color: 0xd8ccb2 });
    for (let k = 0; k < 3; k++) { t.box(x - 12 - k * 0.4, 0, z1, x + 12 + k * 0.4, 0.2 + k * 0.2, z1 + 4.6 - k * 1.2, { color: 0xe6dfd0 }); colliders.push({ x0: x - 12 - k * 0.4, x1: x + 12 + k * 0.4, z0: z1, z1: z1 + 4.6 - k * 1.2, h: 0.2 + k * 0.2 }); }
    const ks = [-3.5, -2.5, -1.5, -0.5, 0.5, 1.5, 2.5, 3.5];
    const cm = new THREE.Mesh(mergeParts(ks.map((k) => ({ g: new THREE.CylinderGeometry(0.5, 0.56, 9.6, 16), c: 0xf8f4ea, m: M.t(x + k * 3, 5.4, z1 + 3) }))), propMat); cm.castShadow = true; cm.userData.keep = true; city.add(cm);
    for (const k of ks) colliders.push({ x0: x + k * 3 - 0.55, x1: x + k * 3 + 0.55, z0: z1 + 2.45, z1: z1 + 3.55, h: 10 });
    t.box(x - 12.4, 10.2, z1, x + 12.4, 11.4, z1 + 4.2, { color: 0xe9e4da, bottom: true });
    const tri = new THREE.Shape([new THREE.Vector2(-13, 0), new THREE.Vector2(13, 0), new THREE.Vector2(0, 3)]);
    const ped = new THREE.Mesh(new THREE.ExtrudeGeometry(tri, { depth: 4.6, bevelEnabled: false }), new THREE.MeshStandardMaterial({ color: 0xe9e4da, roughness: 0.7 })); ped.position.set(x, 11.4, z1 - 0.2); ped.castShadow = true; city.add(ped);
    const copper = new THREE.MeshStandardMaterial({ color: 0x6fa89a, roughness: 0.45, metalness: 0.35 }), stone = new THREE.MeshStandardMaterial({ color: 0xe6dfd0, roughness: 0.8 });
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(9, 9, 4.5, 40), stone); drum.position.set(x, H + 1 + 2.25, z - 1); drum.castShadow = true; city.add(drum);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(9.3, 40, 16, 0, Math.PI * 2, 0, Math.PI / 2), copper); dome.position.set(x, H + 5.5, z - 1); dome.castShadow = true; dome.userData.keep = true; city.add(dome);
    for (let k = 0; k < 16; k++) { const a = (k / 16) * Math.PI * 2; t.box(x + Math.cos(a) * 9.05 - 0.25, H + 1.6, z - 1 + Math.sin(a) * 9.05 - 0.25, x + Math.cos(a) * 9.05 + 0.25, H + 5, z - 1 + Math.sin(a) * 9.05 + 0.25, { color: 0xf8f4ea }); }
    const lan = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.6, 3, 12), stone); lan.position.set(x, H + 5.5 + 9.3 + 1.2, z - 1); city.add(lan);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(1.6, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), copper); cap.position.set(x, H + 5.5 + 9.3 + 2.7, z - 1); city.add(cap);
    colliders.push({ x0, x1, z0, z1, h: H + 16 }); footprints.push([x0, z0, x1, z1]);
    doors.push(makeDoor(city, 'swing', x, z1 + 0.14, 0, 3, 4.2, 0x3a2a1e, false));
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(10, 1.1), new THREE.MeshStandardMaterial({ map: TX.panel(['Datapolis Library', 'Open data for all · 1831'], { w: 1024, h: 110, bg: '#2a2418', accent: '#6fa89a' }), roughness: 0.6 }));
    sign.position.set(x, 9.4, z1 + 4.25); city.add(sign);
    B.get('pave', x, z1 + 7).flat(x0 - 2, z1 + 4.6, x1 + 2, -123.8, 0.04, 0xd6cdb9, 3);
    for (const tx of [x0 + 1, x1 - 1]) extraTrees.push([tx, -126]);

    // Old Town Square: cobbles, the Clock Tower in the middle (its clocks keep real time), benches and trees around
    const sx0 = -294, sx1 = -246, sz0 = -110, sz1 = -56, cx = -270, cz = -83;
    B.get('pave', cx, cz).flat(sx0, sz0, sx1, sz1, 0.04, 0xc9b8a0, 2.5);
    const T = 7, TH = 30;
    t.box(cx - T / 2, 0, cz - T / 2, cx + T / 2, TH, cz + T / 2, { color: 0xd3c4a6, top: false });
    // narrow arched windows up the shaft, and buttress lines at the corners
    for (let k = 0; k < 4; k++) { const a = (k * Math.PI) / 2, nx = Math.sin(a), nz = Math.cos(a); for (const y of [5, 10, 15]) { const wx = cx + nx * (T / 2 + 0.03), wz = cz + nz * (T / 2 + 0.03); t.box(wx - (nz ? 0.45 : 0.05), y, wz - (nx ? 0.45 : 0.05), wx + (nz ? 0.45 : 0.05), y + 2.4, wz + (nx ? 0.45 : 0.05), { color: 0x2a3140 }); } }
    for (const [ax, az] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) t.box(cx + ax * T / 2 - 0.45, 0, cz + az * T / 2 - 0.45, cx + ax * T / 2 + 0.45, TH, cz + az * T / 2 + 0.45, { color: 0xc4b392 });
    t.box(cx - T / 2 - 0.5, 0, cz - T / 2 - 0.5, cx + T / 2 + 0.5, 1.2, cz + T / 2 + 0.5, { color: 0xd8ccb2 });
    t.box(cx - T / 2 - 0.4, 20.5, cz - T / 2 - 0.4, cx + T / 2 + 0.4, 21, cz + T / 2 + 0.4, { color: 0xd8ccb2 });
    t.box(cx - T / 2 - 0.4, TH, cz - T / 2 - 0.4, cx + T / 2 + 0.4, TH + 0.6, cz + T / 2 + 0.4, { color: 0xd8ccb2 });
    const roofT = new THREE.Mesh(new THREE.ConeGeometry(5.6, 9, 4), new THREE.MeshStandardMaterial({ color: 0x5e6f86, roughness: 0.6 })); roofT.rotation.y = Math.PI / 4; roofT.position.set(cx, TH + 0.6 + 4.5, cz); roofT.castShadow = true; city.add(roofT);
    const fc = document.createElement('canvas'); fc.width = fc.height = 256; const fg = fc.getContext('2d')!;
    fg.fillStyle = '#f3ecd8'; fg.beginPath(); fg.arc(128, 128, 124, 0, 7); fg.fill(); fg.lineWidth = 8; fg.strokeStyle = '#2a2418'; fg.stroke();
    fg.fillStyle = '#2a2418'; fg.font = '700 30px Georgia, serif'; fg.textAlign = 'center'; fg.textBaseline = 'middle';
    const RN = ['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI']; RN.forEach((n, i) => { const a = (i / 12) * Math.PI * 2; fg.fillText(n, 128 + Math.sin(a) * 96, 128 - Math.cos(a) * 96); });
    const ftex = new THREE.CanvasTexture(fc); ftex.colorSpace = THREE.SRGBColorSpace;
    const faceMat = new THREE.MeshStandardMaterial({ map: ftex, roughness: 0.6, emissive: 0xfff2c8, emissiveMap: ftex, emissiveIntensity: 0 }), handMat = new THREE.MeshStandardMaterial({ color: 0x1b1b1b, roughness: 0.5 });
    const hands: { h: THREE.Object3D; m: THREE.Object3D }[] = [];
    for (let k = 0; k < 4; k++) {
      const g = new THREE.Group(), face = new THREE.Mesh(new THREE.CircleGeometry(2.6, 40), faceMat); g.add(face);
      const mk = (len: number, w: number, zo: number) => { const p = new THREE.Group(), b = new THREE.Mesh(new THREE.BoxGeometry(w, len, 0.08), handMat); b.position.y = len / 2 - 0.25; p.add(b); p.position.z = zo; g.add(p); return p; };
      hands.push({ h: mk(1.5, 0.22, 0.06), m: mk(2.2, 0.14, 0.12) });
      g.rotation.y = (k * Math.PI) / 2; const a = (k * Math.PI) / 2; g.position.set(cx + Math.sin(a) * (T / 2 + 0.02), 25, cz + Math.cos(a) * (T / 2 + 0.02)); city.add(g);
    }
    colliders.push({ x0: cx - T / 2 - 0.5, x1: cx + T / 2 + 0.5, z0: cz - T / 2 - 0.5, z1: cz + T / 2 + 0.5, h: TH }); footprints.push([cx - T / 2, cz - T / 2, cx + T / 2, cz + T / 2]);
    dyn.clock = { hands, faceMat };
    for (const [bx, bz, ry] of [[cx - 10, cz, Math.PI / 2], [cx + 10, cz, -Math.PI / 2], [cx, cz - 10, 0], [cx, cz + 10, Math.PI]] as [number, number, number][]) extraBenches.push([bx, bz, ry]);
    for (const [tx, tz] of [[sx0 + 3, sz0 + 3], [sx1 - 3, sz0 + 3], [sx0 + 3, sz1 - 3], [sx1 - 3, sz1 - 3], [sx0 + 3, cz], [sx1 - 3, cz]]) extraTrees.push([tx, tz]);
    const ss = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 1), new THREE.MeshStandardMaterial({ map: TX.panel(['Old Town Square', 'Clock Tower · 1888'], { w: 1024, h: 180, bg: '#2a2418', accent: '#d8ccb2' }), roughness: 0.6 }));
    ss.position.set(cx, 3.2, cz + T / 2 + 0.06); city.add(ss);
    hoodSigns.push([-233.5, -109.6, -224, -100, ['Old Town', 'Library · Clock Tower']], [-233.5, -169.6, -224, -160, ['Old Town', 'Datapolis Library']]);
  }

  /* ---------- v0.15: Observatory Hill: the Gauss Observatory on its lawn ---------- */
  {
    const px0 = -295, px1 = -245, pz0 = 5, pz1 = 45, ox = -270, oz = 27;
    B.get('grass', ox, oz).flat(px0, pz0, px1, pz1, 0.05, 0xffffff, 6);
    B.get('pave', ox, (oz + 8 + pz1) / 2).flat(ox - 1.6, oz + 7.5, ox + 1.6, pz1 + 2, 0.06, 0xd6cdb9, 3);
    const white = new THREE.MeshStandardMaterial({ color: 0xf2f2ee, roughness: 0.55 }), Rb = 8;
    const base = new THREE.Mesh(new THREE.CylinderGeometry(Rb, Rb + 0.4, 7, 40), white); base.position.set(ox, 3.5, oz); base.castShadow = base.receiveShadow = true; base.userData.keep = true; city.add(base);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(Rb + 0.1, 0.25, 8, 48), new THREE.MeshStandardMaterial({ color: 0xb8a67a, roughness: 0.5, metalness: 0.4 })); ring.rotation.x = Math.PI / 2; ring.position.set(ox, 7, oz); city.add(ring);
    // the dome turns slowly; the slit and the telescope turn with it
    const dg = new THREE.Group(); dg.position.set(ox, 7, oz);
    const domeM = new THREE.MeshStandardMaterial({ color: 0xdfe5ec, roughness: 0.3, metalness: 0.55, side: THREE.DoubleSide });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(Rb, 40, 16, 0.32, Math.PI * 2 - 0.64, 0, Math.PI / 2), domeM); dome.rotation.y = Math.PI / 2; dome.castShadow = true; dg.add(dome); // slit faces +z, like the telescope
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.95, 9, 16), new THREE.MeshStandardMaterial({ color: 0x2b3240, roughness: 0.4, metalness: 0.6 }));
    tube.position.set(0, 3.2, 3.2); tube.rotation.x = 0.75; tube.castShadow = true; dg.add(tube);
    city.add(dg); dyn.dome = dg; dyn.domeTube = tube; dyn.domeAt = new THREE.Vector3(ox, 7, oz); dyn.domeAim = null;
    colliders.push({ x0: ox - Rb * 0.72, x1: ox + Rb * 0.72, z0: oz - Rb, z1: oz + Rb, h: 15 }, { x0: ox - Rb, x1: ox + Rb, z0: oz - Rb * 0.72, z1: oz + Rb * 0.72, h: 15 }); footprints.push([ox - Rb, oz - Rb, ox + Rb, oz + Rb]);
    doors.push(makeDoor(city, 'swing', ox, oz + Rb + 0.12, 0, 2.6, 3.4, 0x2b3240, false));
    const os = new THREE.Mesh(new THREE.PlaneGeometry(8, 1.2), new THREE.MeshStandardMaterial({ map: TX.panel(['Gauss Observatory', 'Least squares since 1801'], { w: 1024, h: 150, bg: '#141c2e', accent: '#7b8fb8' }), roughness: 0.6 }));
    os.position.set(ox, 4.9, oz + Rb + 0.16); city.add(os);
    for (const [tx, tz] of [[px0 + 4, pz0 + 4], [px1 - 4, pz0 + 4], [px0 + 4, pz1 - 4], [px1 - 4, pz1 - 4], [px0 + 4, oz], [px1 - 4, oz]]) extraTrees.push([tx, tz]);
    for (const bx of [ox - 6, ox + 6]) extraBenches.push([bx, pz1 - 2.5, Math.PI]);
    hoodSigns.push([-233.5, 6.4, -224, 16, ['Observatory Hill', 'Gauss Observatory']], [-233.5, -43.6, -224, -34, ['Observatory Hill', 'Westbrook ›']]);
  }

  /* ---------- v0.13: the Datapolis Stock Exchange (Northgate, the Financial District) ---------- */
  {
    const x0 = -106, x1 = -74, z0 = -158, z1 = -134, x = (x0 + x1) / 2, z = (z0 + z1) / 2, H = 16, s = B.get('f_stone', x, z), t = B.get('trim', x, z);
    s.box(x0, 0, z0, x1, H, z1, { tile: [TX.TILE_W, TX.TILE_H], top: false, ao: true }); B.get('roof', x, z).flat(x0, z0, x1, z1, H + 0.01, 0xffffff, 6);
    t.box(x0 - 0.4, H, z0 - 0.4, x1 + 0.4, H + 1.1, z1 + 0.4, { color: 0xd8ccb2 });
    for (let k = 0; k < 3; k++) { t.box(x - 13 - k * 0.4, 0, z1, x + 13 + k * 0.4, 0.2 + k * 0.2, z1 + 4.2 - k * 1.1, { color: 0xe6dfd0 }); colliders.push({ x0: x - 13 - k * 0.4, x1: x + 13 + k * 0.4, z0: z1, z1: z1 + 4.2 - k * 1.1, h: 0.2 + k * 0.2 }); }
    const cols = mergeParts([-4, -3, -2, -1, 1, 2, 3, 4].map((k) => ({ g: new THREE.CylinderGeometry(0.45, 0.5, 10.6, 16), c: 0xf8f4ea, m: M.t(x + k * 2.9, 5.9, z1 + 3) })));
    const cm = new THREE.Mesh(cols, propMat); cm.castShadow = true; cm.userData.keep = true; city.add(cm);
    for (const k of [-4, -3, -2, -1, 1, 2, 3, 4]) colliders.push({ x0: x + k * 2.9 - 0.5, x1: x + k * 2.9 + 0.5, z0: z1 + 2.5, z1: z1 + 3.5, h: 11 });
    t.box(x - 13, 11.2, z1, x + 13, 12.4, z1 + 4, { color: 0xe9e4da, bottom: true });
    const tri = new THREE.Shape([new THREE.Vector2(-13.6, 0), new THREE.Vector2(13.6, 0), new THREE.Vector2(0, 3.2)]);
    const ped = new THREE.Mesh(new THREE.ExtrudeGeometry(tri, { depth: 4.4, bevelEnabled: false }), new THREE.MeshStandardMaterial({ color: 0xe9e4da, roughness: 0.7 })); ped.position.set(x, 12.4, z1 - 0.2); ped.castShadow = true; city.add(ped);
    colliders.push({ x0, x1, z0, z1, h: H + 2 }); footprints.push([x0, z0, x1, z1]);
    doors.push(makeDoor(city, 'swing', x, z1 + 0.14, 0, 3, 4.4, 0x3a2a1e, false));
    // the price ticker: an LED band across the facade, scrolling, prices on a random walk
    const tc = document.createElement('canvas'); tc.width = 4096; tc.height = 96; const tg = tc.getContext('2d')!;
    const tickers = [['DPX', 1284.6], ['BAYES', 42.1], ['CLAW', 7.85], ['BAZR', 18.4], ['LANE', 63.2], ['COVE', 25.9], ['HRBR', 91.3], ['WHEEL', 12.7], ['NGATE', 210.5], ['AILAB', 377.2]].map(([n, p]) => ({ n: n as string, p: p as number, ch: 0, sus: false }));
    const draw = () => {
      tg.fillStyle = '#05080d'; tg.fillRect(0, 0, 4096, 96); tg.font = '700 56px ui-monospace, Menlo, monospace'; tg.textBaseline = 'middle'; let px = 20;
      for (const q of tickers) { if (q.sus) { tg.fillStyle = '#ffc531'; tg.fillText(q.n, px, 50); const w = tg.measureText(q.n + ' ').width; tg.fillStyle = '#ff6f61'; tg.fillText('SUSPENDED', px + w, 50); px += w + tg.measureText('SUSPENDED').width + 60; continue; } const up = q.ch >= 0, txt = `${q.n} ${q.p.toFixed(q.p < 100 ? 2 : 1)} ${up ? '▲' : '▼'}${Math.abs(q.ch).toFixed(2)}%`; tg.fillStyle = '#ffc531'; tg.fillText(q.n, px, 50); const w0 = tg.measureText(q.n + ' ').width; tg.fillStyle = up ? '#3fd69a' : '#ff6f61'; tg.fillText(txt.slice(q.n.length + 1), px + w0, 50); px += tg.measureText(txt).width + 60; }
    };
    draw(); const tt = new THREE.CanvasTexture(tc); tt.colorSpace = THREE.SRGBColorSpace; tt.wrapS = THREE.RepeatWrapping; tt.repeat.x = 0.55; tt.anisotropy = 4;
    const band = new THREE.Mesh(new THREE.PlaneGeometry(25.6, 1.05), new THREE.MeshStandardMaterial({ map: tt, emissive: 0xffffff, emissiveMap: tt, emissiveIntensity: 1.1, roughness: 0.4 }));
    band.position.set(x, 11.8, z1 + 4.03); city.add(band);
    let nextTick = 0;
    /** Case DB-0205: trading in a stock is suspended (shown in red on the ticker). */
    dyn.tickerSuspend = (name: string | null) => { for (const q of tickers) q.sus = q.n === name; draw(); tt.needsUpdate = true; };
    dyn.ticker = (t: number) => { tt.offset.x = (t * 0.035) % 1; if (t > nextTick) { nextTick = t + 2.5; for (const q of tickers) { const step = (r.u() - 0.5) * 0.012; q.p *= 1 + step; q.ch = Math.max(-9.9, Math.min(9.9, q.ch * 0.9 + step * 100)); } draw(); tt.needsUpdate = true; } };
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(10, 1.1), new THREE.MeshStandardMaterial({ map: TX.panel(['Datapolis Stock Exchange', 'Founded 1902'], { w: 1024, h: 110, bg: '#2a2418', accent: '#d8ccb2' }), roughness: 0.6 }));
    sign.position.set(x, 10.35, z1 + 4.05); city.add(sign);
    // the plaza: paving and a bell-curve sculpture in polished steel
    B.get('pave', x, z1 + 7).flat(x0 - 4, z1 + 4.2, x1 + 4, -123.8, 0.04, 0xd6cdb9, 3);
    // profile from the top of the curve outwards, then down the plinth's side and back to the axis (a closed solid)
    const prof: THREE.Vector2[] = []; for (let k = 0; k <= 32; k++) { const rr = (k / 32) * 3; prof.push(new THREE.Vector2(Math.max(0.001, rr), 3.6 * Math.exp(-(rr * rr) / (2 * 0.85 * 0.85)) + 1.1)); }
    prof.push(new THREE.Vector2(3, 1.1), new THREE.Vector2(0.001, 1.1));
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.6, 1.1, 40), new THREE.MeshStandardMaterial({ color: 0x5a5f66, roughness: 0.55 })); plinth.position.set(x, 0.55, -128.6); plinth.castShadow = true; city.add(plinth);
    const bell = new THREE.Mesh(new THREE.LatheGeometry(prof, 48), new THREE.MeshStandardMaterial({ color: 0xd9b44a, metalness: 0.85, roughness: 0.25, side: THREE.DoubleSide }));
    bell.position.set(x, 0, -128.6); bell.castShadow = true; bell.userData.keep = true; city.add(bell); colliders.push({ x0: x - 3.2, x1: x + 3.2, z0: -131.8, z1: -125.4, h: 4.5 });
    hoodSigns.push([-66, -126, -80, -140, ['Northgate', 'Financial District']]);
  }

  /* ---------- v0.13: Tech Park (north of Northgate) ---------- */
  {
    // the AI Lab: a glass drum with a glowing halo
    const ax = -30, az = -210, R = 14, H = 18;
    const glass = new THREE.MeshStandardMaterial({ color: 0x8fc3e6, metalness: 0.55, roughness: 0.12, envMapIntensity: 1.2 });
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(R, R, H, 48, 1, true), glass); drum.position.set(ax, H / 2, az); drum.castShadow = true; drum.userData.keep = true; city.add(drum);
    const bands = mergeParts([0, 4.5, 9, 13.5, 18].map((y) => ({ g: new THREE.CylinderGeometry(R + 0.15, R + 0.15, 0.5, 48, 1), c: 0xf2f4f7, m: M.t(ax, y + 0.25, az) })));
    const bm = new THREE.Mesh(bands, propMat); bm.userData.keep = true; city.add(bm);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(R, R, 0.4, 48), new THREE.MeshStandardMaterial({ color: 0xdfe4ea, roughness: 0.6 })); cap.position.set(ax, H + 0.2, az); city.add(cap);
    const halo = new THREE.Mesh(new THREE.TorusGeometry(9, 0.35, 10, 72), new THREE.MeshStandardMaterial({ color: 0x5fe3ff, emissive: 0x5fe3ff, emissiveIntensity: 1.6, roughness: 0.3 }));
    halo.rotation.x = Math.PI / 2; halo.position.set(ax, H + 5, az); halo.userData.keep = true; city.add(halo); dyn.halo = halo;
    for (const k of [-1, 1]) colliders.push({ x0: ax - R * 0.72, x1: ax + R * 0.72, z0: az - R, z1: az + R, h: H }, { x0: ax - R, x1: ax + R, z0: az - R * 0.72, z1: az + R * 0.72, h: H });
    footprints.push([ax - R, az - R, ax + R, az + R]);
    const ls = new THREE.Mesh(new THREE.PlaneGeometry(10, 1.4), new THREE.MeshStandardMaterial({ map: TX.panel(['Datapolis AI Lab', 'Models · Data · People'], { w: 1024, h: 140, bg: '#0d1b26', accent: '#5fe3ff' }), emissive: 0xffffff, emissiveIntensity: 0.35, roughness: 0.5 }));
    (ls.material as THREE.MeshStandardMaterial).emissiveMap = (ls.material as THREE.MeshStandardMaterial).map; ls.position.set(ax, 6, az + R + 0.12); city.add(ls);
    doors.push(makeDoor(city, 'slide', ax, az + R + 0.1, 0, 3.4, 3, 0x9fc4e8, true));
    B.get('pave', ax, az + R + 5).flat(ax - 12, az + R, ax + 12, -184, 0.04, 0xd6dde3, 3);
    // the Data Centre: a long, low hall, cooling fans on the roof, status lights along the front
    const dx0 = 78, dx1 = 132, dz0 = -230, dz1 = -200, dx = (dx0 + dx1) / 2, dz = (dz0 + dz1) / 2, DH = 9, dt = B.get('trim', dx, dz);
    dt.box(dx0, 0, dz0, dx1, DH, dz1, { color: 0x8f98a6, top: true });
    for (let x = dx0 + 2; x < dx1 - 1; x += 4) dt.box(x, 0.5, dz1, x + 0.35, DH - 0.5, dz1 + 0.25, { color: 0x6f7886 });
    const fans: { g: THREE.BufferGeometry; c: number; m: THREE.Matrix4 }[] = [];
    for (let x = dx0 + 5; x < dx1 - 3; x += 7) for (const z of [dz0 + 7, dz0 + 15, dz0 + 23]) fans.push({ g: new THREE.CylinderGeometry(2.2, 2.2, 1.4, 20), c: 0x5b6470, m: M.t(x, DH + 0.7, z) }, { g: new THREE.CylinderGeometry(1.9, 1.9, 0.1, 20), c: 0x1f2328, m: M.t(x, DH + 1.42, z) });
    const fm = new THREE.Mesh(mergeParts(fans), propMat); fm.castShadow = true; fm.userData.keep = true; city.add(fm);
    const leds = new THREE.Mesh(new THREE.BoxGeometry(dx1 - dx0 - 4, 0.25, 0.1), new THREE.MeshStandardMaterial({ color: 0x3fd69a, emissive: 0x3fd69a, emissiveIntensity: 1.4 })); leds.position.set(dx, 3.2, dz1 + 0.3); city.add(leds);
    colliders.push({ x0: dx0, x1: dx1, z0: dz0, z1: dz1, h: DH + 1.5 }); footprints.push([dx0, dz0, dx1, dz1]);
    const ds = new THREE.Mesh(new THREE.PlaneGeometry(12, 1.3), new THREE.MeshStandardMaterial({ map: TX.panel(['Datapolis Data Centre', 'Uptime 99.98%'], { w: 1024, h: 110, bg: '#10161e', accent: '#3fd69a' }), roughness: 0.6 }));
    ds.position.set(dx, 6.2, dz1 + 0.31); city.add(ds);
    // the Startup Hub: a converted warehouse in bright colours, with a sawtooth roof
    const sx0 = -106, sx1 = -76, sz0 = -214, sz1 = -192, sxc = (sx0 + sx1) / 2, szc = (sz0 + sz1) / 2, st = B.get('trim', sxc, szc);
    st.box(sx0, 0, sz0, sx1, 9, sz1, { color: 0xb5553a, top: false });
    for (let k = 0; k < 5; k++) { const a = sx0 + k * 6; st.box(a, 9, sz0, a + 6, 9.4, sz1, { color: 0x3a4250 }); const tooth = new THREE.Mesh(new THREE.BoxGeometry(6, 0.3, sz1 - sz0), new THREE.MeshStandardMaterial({ color: 0x9fd0e8, roughness: 0.2, metalness: 0.4 })); tooth.position.set(a + 3, 10.9, szc); tooth.rotation.z = 0.55; tooth.castShadow = true; city.add(tooth); }
    for (const [cx, col] of [[sx0 + 5, 0xffc531], [sx0 + 13, 0x3fd69a], [sx0 + 21, 0x56b4e9]] as [number, number][]) st.box(cx - 2.5, 0.3, sz1, cx + 2.5, 4.2, sz1 + 0.15, { color: col });
    colliders.push({ x0: sx0, x1: sx1, z0: sz0, z1: sz1, h: 11 }); footprints.push([sx0, sz0, sx1, sz1]);
    const hs = new THREE.Mesh(new THREE.PlaneGeometry(11, 1.5), new THREE.MeshStandardMaterial({ map: TX.panel(['Startup Hub', 'Ship it · Measure it · Learn'], { w: 1024, h: 140, bg: '#2a1410', accent: '#ffc531' }), roughness: 0.6 }));
    hs.position.set(sxc, 6.6, sz1 + 0.18); city.add(hs);
    hoodSigns.push([-52.5, -186, -40, -200, ['North borough', 'Tech Park']], [67.5, -186, 80, -200, ['Tech Park', 'Data Centre']]);
  }

  /* ---------- v0.13: Datapolis Arena (Riverside, east) ---------- */
  {
    const cx = 101, cz = 175, A = 44, Bz = 32, Ai = 31, Bi = 20, N = 64, HS = 13;
    // stands, outer wall and roof as one vertex-coloured mesh around an ellipse
    const pos: number[] = [], col: number[] = [], tri = (pts: number[][], c: THREE.Color) => { for (const p of pts) { pos.push(p[0], p[1], p[2]); col.push(c.r, c.g, c.b); } };
    const seat = [new THREE.Color(0x2f6fae), new THREE.Color(0x2f6fae), new THREE.Color(0xd8312a), new THREE.Color(0x2f6fae)], wall = new THREE.Color(0xc9c4b8), roof = new THREE.Color(0xe9ecef), under = new THREE.Color(0x6b6f75);
    for (let i = 0; i < N; i++) {
      const a0 = (i / N) * Math.PI * 2, a1 = ((i + 1) / N) * Math.PI * 2;
      const P = (a: number, k: number, y: number) => [cx + Math.cos(a) * (Ai + (A - Ai) * k), y, cz + Math.sin(a) * (Bi + (Bz - Bi) * k)];
      for (let t = 0; t < 4; t++) { const k0 = t / 4, k1 = (t + 1) / 4, y0 = 1.2 + k0 * (HS - 2), y1 = 1.2 + k1 * (HS - 2), c = seat[t].clone().multiplyScalar(0.9 + 0.1 * ((i * 7 + t * 3) % 3));
        tri([P(a0, k0, y0), P(a1, k0, y0), P(a1, k1, y1), P(a0, k0, y0), P(a1, k1, y1), P(a0, k1, y1)], c); }
      tri([P(a0, 0, 0), P(a1, 0, 0), P(a1, 0, 1.2), P(a0, 0, 0), P(a1, 0, 1.2), P(a0, 0, 1.2)], under); // pitch-side wall
      tri([P(a0, 1, 0), P(a0, 1, HS + 2), P(a1, 1, HS + 2), P(a0, 1, 0), P(a1, 1, HS + 2), P(a1, 1, 0)], wall); // outer wall
      const R0 = (a: number, k: number) => [cx + Math.cos(a) * (Ai + (A - Ai) * k), HS + 2.6, cz + Math.sin(a) * (Bi + (Bz - Bi) * k)];
      tri([R0(a0, 0.45), R0(a1, 0.45), R0(a1, 1.04), R0(a0, 0.45), R0(a1, 1.04), R0(a0, 1.04)], roof); tri([R0(a0, 0.45), R0(a1, 1.04), R0(a1, 0.45), R0(a0, 0.45), R0(a0, 1.04), R0(a1, 1.04)], under);
    }
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); sg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); sg.computeVertexNormals();
    const stands = new THREE.Mesh(sg, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, side: THREE.DoubleSide })); stands.castShadow = stands.receiveShadow = true; stands.userData.keep = true; city.add(stands);
    // the pitch: mown stripes and white lines
    const pc = document.createElement('canvas'); pc.width = 512; pc.height = 320; const pg = pc.getContext('2d')!;
    for (let k = 0; k < 12; k++) { pg.fillStyle = k % 2 ? '#3f8f3a' : '#4aa043'; pg.fillRect((k * 512) / 12, 0, 512 / 12 + 1, 320); }
    pg.strokeStyle = 'rgba(255,255,255,.9)'; pg.lineWidth = 4; pg.strokeRect(16, 16, 480, 288); pg.beginPath(); pg.moveTo(256, 16); pg.lineTo(256, 304); pg.stroke(); pg.beginPath(); pg.arc(256, 160, 44, 0, 7); pg.stroke(); pg.strokeRect(16, 96, 64, 128); pg.strokeRect(432, 96, 64, 128);
    const ptex = new THREE.CanvasTexture(pc); ptex.colorSpace = THREE.SRGBColorSpace; ptex.anisotropy = 4;
    const pitch = new THREE.Mesh(new THREE.PlaneGeometry(52, 32).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: ptex, roughness: 0.9 })); pitch.position.set(cx, 0.06, cz); pitch.receiveShadow = true; pitch.userData.keep = true; city.add(pitch);
    B.get('grass', cx, cz).flat(cx - Ai, cz - Bi, cx + Ai, cz + Bi, 0.04, 0xffffff, 6);
    // floodlights at the four corners
    const fl: { g: THREE.BufferGeometry; c: number; m: THREE.Matrix4 }[] = [], lamps: THREE.Mesh[] = [];
    const lightMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff3d6, emissiveIntensity: 0.2 });
    for (const [sxl, szl] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const fx = cx + sxl * (A - 2), fz = cz + szl * (Bz - 6);
      fl.push({ g: new THREE.CylinderGeometry(0.45, 0.7, 30, 10), c: 0x8f98a6, m: M.t(fx, 15, fz) });
      const panel = new THREE.Mesh(new THREE.BoxGeometry(6, 3, 0.6), lightMat); panel.position.set(fx, 30.5, fz); panel.lookAt(cx, 0, cz); city.add(panel); lamps.push(panel);
      colliders.push({ x0: fx - 0.8, x1: fx + 0.8, z0: fz - 0.8, z1: fz + 0.8, h: 30 });
    }
    const flm = new THREE.Mesh(mergeParts(fl), propMat); flm.castShadow = true; flm.userData.keep = true; city.add(flm);
    dyn.arena = { lightMat };
    // collision: the outer wall as stacked slabs following the ellipse
    for (let k = -4; k < 4; k++) { const za = cz + (k / 4) * Bz, zb = cz + ((k + 1) / 4) * Bz, zm = Math.abs((za + zb) / 2 - cz) / Bz, hw = A * Math.sqrt(Math.max(0, 1 - zm * zm)); colliders.push({ x0: cx - hw, x1: cx + hw, z0: za, z1: zb, h: HS + 2 }); }
    footprints.push([cx - A, cz - Bz, cx + A, cz + Bz]);
    const as = new THREE.Mesh(new THREE.PlaneGeometry(18, 2.2), new THREE.MeshStandardMaterial({ map: TX.panel(['Datapolis Arena', 'Home of Datapolis FC'], { w: 1024, h: 126, bg: '#14213a', accent: '#d8312a' }), emissive: 0xffffff, emissiveIntensity: 0.25, roughness: 0.5 }));
    (as.material as THREE.MeshStandardMaterial).emissiveMap = (as.material as THREE.MeshStandardMaterial).map; as.position.set(cx, HS - 1.5, cz - Bz - 0.15); as.rotation.y = Math.PI; city.add(as);
    B.get('pave', cx, cz - Bz - 3).flat(cx - 30, RIVER_S + 6.5, cx + 30, cz - Bz, 0.035, 0xd6cdb9, 3);
    hoodSigns.push([52, 141, 40, 150, ['Riverside', 'Datapolis Arena']]);
  }
  sub?.build(city); ind?.build(city); rk?.build(city);
  // name signs at the entrances of the new neighbourhoods
  for (const [sx, sz, lx, lz, lines] of hoodSigns) {
    const sg = new THREE.Group(); B.get('trim', sx, sz).box(sx - 0.09, 0, sz - 0.09, sx + 0.09, 4, sz + 0.09, { color: 0x2a3140 });
    const pm = new THREE.Mesh(mergeGeometries([new THREE.PlaneGeometry(4.6, 1.44), new THREE.PlaneGeometry(4.6, 1.44).rotateY(Math.PI)])!, new THREE.MeshStandardMaterial({ map: TX.panel(lines), emissive: 0xffffff, emissiveIntensity: 0.12, roughness: 0.6 }));
    (pm.material as THREE.MeshStandardMaterial).emissiveMap = (pm.material as THREE.MeshStandardMaterial).map; pm.position.y = 4.7; sg.add(pm); sg.position.set(sx, 0, sz); sg.lookAt(lx, 0, lz); city.add(sg);
    colliders.push({ x0: sx - 0.2, x1: sx + 0.2, z0: sz - 0.2, z1: sz + 0.2, h: 4 });
  }
  // notice boards (environmental storytelling)
  const notices: Record<string, string[]> = { exchange: ['Market surveillance', 'Report unusual trading'], obs: ['Observatory notice', 'Clear skies forecast tonight'], chance: ['Harbour Savings notice', 'A flag is not a verdict'], boot: ['Traders’ council', 'Ask more than ten people'], bayes: ['Quay arcade', '1 in 4 wins!* (*citation needed)'], linear: ['Tenants’ Union', 'Tuesdays 7pm. Bring data.'], cove: ['Cycle scheme', 'New docks soon. Where? Data.'], court: ['Road Safety Panel', 'Accuracy is not a defence'] };
  for (const d of DISTRICTS) {
    const bx = d.x + d.rx - 3.5, bz = d.z + (d.z < 0 ? d.rz - 2.5 : -d.rz + 2.5), face = d.z < 0 ? -1 : 1;
    B.get('wood', bx, bz).box(bx - 1.6, 0, bz - 0.1, bx + 1.6, 2.4, bz + 0.1, { color: 0x5a4632 }); colliders.push({ x0: bx - 1.6, x1: bx + 1.6, z0: bz - 0.2, z1: bz + 0.2, h: 2.4 });
    const p = new THREE.Mesh(new THREE.PlaneGeometry(2.9, 1.15), new THREE.MeshStandardMaterial({ map: TX.panel(notices[d.id], { w: 512, h: 200, small: true, bg: '#f4efe2', fg: '#1c2230', accent: '#c9563f' }), roughness: 0.9 }));
    p.position.set(bx, 1.55, bz - face * 0.12); p.rotation.y = face < 0 ? Math.PI : 0; city.add(p);
    // district name sign
    const sx = d.x - d.rx + 3.5, sz = d.z + (d.z < 0 ? d.rz - 3 : -d.rz + 3);
    const sg = new THREE.Group(); B.get('trim', sx, sz).box(sx - 0.09, 0, sz - 0.09, sx + 0.09, 4, sz + 0.09, { color: 0x2a3140 });
    const pm = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 1.44), new THREE.MeshStandardMaterial({ map: TX.panel([d.borough + ' borough', d.name]), emissive: 0xffffff, emissiveIntensity: 0.12, side: THREE.DoubleSide, roughness: 0.6 }));
    (pm.material as THREE.MeshStandardMaterial).emissiveMap = (pm.material as THREE.MeshStandardMaterial).map; (pm.material as THREE.MeshStandardMaterial).side = THREE.FrontSide; (pm as THREE.Mesh).geometry = mergeGeometries([new THREE.PlaneGeometry(4.6, 1.44), new THREE.PlaneGeometry(4.6, 1.44).rotateY(Math.PI)])!; pm.position.y = 4.7; sg.add(pm); sg.position.set(sx, 0, sz); sg.lookAt(d.x, 0, d.z + (d.z < 0 ? 30 : -30)); city.add(sg);
    colliders.push({ x0: sx - 0.2, x1: sx + 0.2, z0: sz - 0.2, z1: sz + 0.2, h: 4 });
  }
  // river promenade railing
  for (const [a, b] of spans(-340, 236)) for (let x = a; x < b - 0.5; x += 10) B.get('metal', x, RIVER_Z).box(x, 0.25, RIVER_Z - 0.55, Math.min(b, x + 10), 1.25, RIVER_Z - 0.45, { color: 0x3a4250, top: true });
  dyn.rentTags = []; dyn.docks = new THREE.Group(); city.add(dyn.docks);

  for (const [x, z] of [...Object.values(CITIZEN_SPOTS), ...CARD_SPOTS]) colliders.push({ x0: x - 1.2, x1: x + 1.2, z0: z - 1.2, z1: z + 1.2, y0: -5, h: 0.1 }); // keep furniture clear (collider sits below ground)
  /* ---------- street furniture (instanced) ---------- */
  const lampGeo = mergeParts([{ g: new THREE.CylinderGeometry(0.16, 0.2, 0.5, 8), c: 0x2a3140, m: M.t(0, 0.25, 0) }, { g: new THREE.CylinderGeometry(0.06, 0.08, 4.6, 8), c: 0x2a3140, m: M.t(0, 2.5, 0) }, { g: new THREE.BoxGeometry(0.08, 0.08, 1.1), c: 0x2a3140, m: M.t(0, 4.75, 0.5) }, { g: new THREE.CylinderGeometry(0.28, 0.18, 0.22, 10), c: 0x2a3140, m: M.t(0, 4.62, 1.0) }]);
  const benchGeo = mergeParts([{ g: new THREE.BoxGeometry(1.8, 0.07, 0.45), c: 0x8a6a4a, m: M.t(0, 0.46, 0) }, { g: new THREE.BoxGeometry(1.8, 0.4, 0.06), c: 0x8a6a4a, m: M.trs(0, 0.75, -0.22, -0.2) }, ...[-0.75, 0.75].map((x) => ({ g: new THREE.BoxGeometry(0.07, 0.46, 0.45), c: 0x2a3140, m: M.t(x, 0.23, 0) }))]);
  const binGeo = mergeParts([{ g: new THREE.CylinderGeometry(0.26, 0.22, 0.9, 10), c: 0x2f5f4f, m: M.t(0, 0.45, 0) }, { g: new THREE.CylinderGeometry(0.28, 0.28, 0.06, 10), c: 0x1f2328, m: M.t(0, 0.92, 0) }]);
  const bollardGeo = mergeParts([{ g: new THREE.CylinderGeometry(0.11, 0.13, 0.9, 8), c: 0x2a3140, m: M.t(0, 0.45, 0) }, { g: new THREE.CylinderGeometry(0.12, 0.12, 0.08, 8), c: 0xffc531, m: M.t(0, 0.78, 0) }]);
  const hydrantGeo = mergeParts([{ g: new THREE.CylinderGeometry(0.14, 0.16, 0.7, 10), c: 0xc9302c, m: M.t(0, 0.35, 0) }, { g: new THREE.SphereGeometry(0.15, 10, 6), c: 0xc9302c, m: M.t(0, 0.72, 0) }, { g: new THREE.CylinderGeometry(0.06, 0.06, 0.4, 6), c: 0xc9302c, m: M.trs(0, 0.5, 0, 0, 0, Math.PI / 2) }]);
  const tlGeo = mergeParts([{ g: new THREE.CylinderGeometry(0.07, 0.09, 3.2, 8), c: 0x2a3140, m: M.t(0, 1.6, 0) }, { g: new THREE.BoxGeometry(0.34, 0.95, 0.3), c: 0x1f2328, m: M.t(0, 3.4, 0) }]);
  const lamps: number[][] = [], benches: number[][] = [], bins: number[][] = [], bollards: number[][] = [], hydrants: number[][] = [], tls: number[][] = [], trees: number[][] = [];
  const free = (x: number, z: number, rr = 1) => !colliders.some((c) => x > c.x0 - rr && x < c.x1 + rr && z > c.z0 - rr && z < c.z1 + rr) && !inDistrict(x, x, z, z, 0.5) && !(x > BWX.x0 - 2 && z > BWX.z0 - 2 && z < BWX.z1 + 2) && (z < RIVER_Z - 1.5 || (z > RIVER_S + 2 && x > SOUTH.x0 && x < SOUTH.x1 && z < SOUTH.z1)) && Math.hypot(x, z) > 24;
  const nearX = (x: number, g: number) => xs.some((vx) => Math.abs(vx - x) < g), nearZ = (z: number, g: number) => zs.some((hz) => Math.abs(hz - z) < g);
  for (const h of ROADS_H) for (const s of [-1, 1]) {
    const lz = h.z + s * (HALF + 0.45), tz = h.z + s * (HALF + SIDEWALK - 0.9);
    for (let x = h.x0 + 8; x < h.x1 - 4; x += 18) if (!nearX(x, SW_OUT + 2) && free(x, lz, 0.3)) lamps.push([x, lz, s > 0 ? Math.PI : 0]);
    for (let x = h.x0 + 17; x < h.x1 - 4; x += 18) if (!nearX(x, SW_OUT + 3) && free(x, tz, 0.4)) trees.push([x, tz]);
    for (let x = h.x0 + 30; x < h.x1 - 4; x += 46) if (!nearX(x, SW_OUT + 3) && free(x, tz, 0.4)) { benches.push([x + 3.5, tz, s > 0 ? Math.PI : 0]); bins.push([x + 5.6, tz]); }
    for (let x = h.x0 + 40; x < h.x1 - 4; x += 70) if (!nearX(x, SW_OUT + 2) && free(x, lz, 0.3)) hydrants.push([x + 2, lz]);
  }
  for (const v of ROADS_V) for (const s of [-1, 1]) {
    const lx = v.x + s * (HALF + 0.45), tx = v.x + s * (HALF + SIDEWALK - 0.9);
    for (let z = v.z0 + 8; z < v.z1 - 3; z += 18) if (!nearZ(z, SW_OUT + 2) && free(lx, z, 0.3)) lamps.push([lx, z, s > 0 ? -Math.PI / 2 : Math.PI / 2]);
    for (let z = v.z0 + 17; z < v.z1 - 3; z += 18) if (!nearZ(z, SW_OUT + 3) && free(tx, z, 0.4)) trees.push([tx, z]);
    for (let z = v.z0 + 30; z < v.z1 - 3; z += 46) if (!nearZ(z, SW_OUT + 3) && free(tx, z, 0.4)) { benches.push([tx, z + 3.5, s > 0 ? -Math.PI / 2 : Math.PI / 2]); bins.push([tx, z + 5.6]); }
  }
  for (let a = 0; a < 12; a++) { const ang = (a / 12) * Math.PI * 2 + 0.26; lamps.push([Math.cos(ang) * 20.6, Math.sin(ang) * 20.6, -ang + Math.PI / 2 + Math.PI]); if (a % 3 === 1) benches.push([Math.cos(ang) * 13, Math.sin(ang) * 13, -ang - Math.PI / 2]); }
  for (let a = 0; a < 16; a++) { const ang = (a / 16) * Math.PI * 2; if (Math.abs(Math.sin(ang * 2)) > 0.35) trees.push([Math.cos(ang) * 18, Math.sin(ang) * 18]); }
  trees.push(...extraTrees); benches.push(...extraBenches);
  for (let x = -328; x < 230; x += 16) { if (BRIDGES.some((bx) => Math.abs(x - bx) < BW + 2) || BRIDGES.some((bx) => Math.abs(x + 8 - bx) < BW + 1)) continue; benches.push([x, RIVER_Z - 2, Math.PI]); lamps.push([x + 8, RIVER_Z - 1.2, Math.PI]); }
  lamps.push(...extraLamps);
  for (const [ix, iz] of intersections()) for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const px = ix + sx * (HALF + 0.6), pz = iz + sz * (HALF + 0.6); if (onRoadAt(px, pz)) continue; tls.push([px, pz, Math.atan2(-sx, -sz)]); bollards.push([ix + sx * (HALF + 0.5), iz + sz * (SW_OUT + 0.4)], [ix + sx * (SW_OUT + 0.4), iz + sz * (HALF + 0.5)]); }
  function onRoadAt(x: number, z: number) { return x < BOUNDS.x0 || x > BOUNDS.x1 || z < BOUNDS.z0 || (z > 72 && !(z > RIVER_S && x > SOUTH.x0 && x < SOUTH.x1 && z < SOUTH.z1)) || (x > BWX.x0 - 1 && z > BWX.z0 && z < BWX.z1); }
  const props: ChunkedInstances[] = [];
  const inst = (geo: THREE.BufferGeometry, mat: THREE.Material, list: number[][], y = 0, collide = 0, shadow = true) => {
    const im = new ChunkedInstances(geo, mat, list, city, { cast: shadow }), m = new THREE.Matrix4(), q = new THREE.Quaternion();
    list.forEach(([x, z, ry = 0], i) => { m.compose(new THREE.Vector3(x, y, z), q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry), new THREE.Vector3(1, 1, 1)); im.setMatrixAt(i, m); if (collide) colliders.push({ x0: x - collide, x1: x + collide, z0: z - collide, z1: z + collide, h: 2 }); });
    props.push(im); return im.finish();
  };
  inst(lampGeo, propMat, lamps, CURB * 0, 0.2); inst(benchGeo, propMat, benches, CURB, 0); inst(binGeo, propMat, bins, CURB, 0.28); inst(bollardGeo, propMat, bollards, CURB, 0.14); inst(hydrantGeo, propMat, hydrants, CURB, 0.2); inst(tlGeo, propMat, tls, CURB, 0.12);
  // lamp heads, light pools
  const bulbMat = new THREE.MeshStandardMaterial({ color: 0xfff3d1, emissive: 0xffd28a, emissiveIntensity: 0.1 });
  const bulbs = new ChunkedInstances(new THREE.SphereGeometry(0.2, 10, 6), bulbMat, lamps, city, { cast: false });
  const poolMat = new THREE.MeshBasicMaterial({ map: TX.radial('rgba(255,214,150,1)', 'rgba(255,214,150,0)'), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
  const pools = new ChunkedInstances(new THREE.PlaneGeometry(7, 7).rotateX(-Math.PI / 2), poolMat, lamps, city, { cast: false });
  { const m = new THREE.Matrix4(); lamps.forEach(([x, z, ry], i) => { const hx = x + Math.sin(ry) * 1.0, hz = z + Math.cos(ry) * 1.0; m.makeTranslation(hx, 4.48, hz); bulbs.setMatrixAt(i, m); m.makeTranslation(hx, 0.2, hz); pools.setMatrixAt(i, m); }); }
  bulbs.finish(); pools.finish(); pools.renderOrder = 2; props.push(bulbs, pools);
  // traffic light heads (red, amber, green) cycle
  const tlBulbs = new ChunkedInstances(new THREE.SphereGeometry(0.09, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }), tls.flatMap((t) => [t, t, t]), city, { cast: false });
  { const m = new THREE.Matrix4(), q = new THREE.Quaternion(); tls.forEach(([x, z, ry], i) => { for (let k = 0; k < 3; k++) { const off = new THREE.Vector3(0, 3.7 - k * 0.3, 0.16).applyAxisAngle(new THREE.Vector3(0, 1, 0), ry); m.compose(new THREE.Vector3(x + off.x, CURB + off.y, z + off.z), q, new THREE.Vector3(1, 1, 1)); tlBulbs.setMatrixAt(i * 3 + k, m); } }); }
  { const c = new THREE.Color(0x222222); for (let i = 0; i < tls.length * 3; i++) tlBulbs.setColorAt(i, c); } tlBulbs.finish(); props.push(tlBulbs);
  // trees: Kenney Nature Kit species when nature.glb is loaded, otherwise trunk + three-lobed crown; tinted per tree
  if (nature) {
    // same random draws per tree as the fallback, so everything placed after the trees stays put
    const look = trees.map(() => ({ s: r.uniform(0.85, 1.25), yaw: r.u() * 6.28, h: r.uniform(-0.04, 0.06), l: r.uniform(-0.04, 0.05) }));
    const SPECIES = ['tree_default', 'tree_oak', 'tree_detailed', 'tree_fat', 'tree_plateau'].filter((sp) => nature[sp]);
    const bySp = SPECIES.map(() => [] as number[]); trees.forEach(([x, z], i) => bySp[Math.abs(Math.floor(x * 7.3 + z * 13.1)) % SPECIES.length].push(i));
    const treeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, flatShading: true }), m = new THREE.Matrix4(), q = new THREE.Quaternion(), col = new THREE.Color(), up = new THREE.Vector3(0, 1, 0);
    SPECIES.forEach((sp, k) => {
      const ids = bySp[k]; if (!ids.length) return;
      const t = inst(natureGeometry(nature, sp, 6.5, { leaf: 0x4f8a3c, bark: 0x6b4f37 }), treeMat, ids.map((i) => trees[i]), CURB * 0.5);
      // the collider covers the trunk and any exposed roots (the oak's reach about 1.1 m)
      const foot = natureFootprint(nature, sp, 6.5);
      ids.forEach((i) => { const [x, z] = trees[i], c = Math.max(0.3, foot * look[i].s * 0.85); colliders.push({ x0: x - c, x1: x + c, z0: z - c, z1: z + c, h: 2 }); });
      ids.forEach((i, j) => {
        const L = look[i], v = 0.86 + (L.l + 0.04) * 1.5; m.compose(new THREE.Vector3(trees[i][0], CURB * 0.5, trees[i][1]), q.setFromAxisAngle(up, L.yaw), new THREE.Vector3(L.s, L.s, L.s));
        t.setMatrixAt(j, m); t.setColorAt(j, col.setRGB(v * (1 + L.h * 1.5), v, v * (1 - L.h)));
      });
      t.finish();
    });
  } else {
    const crownGeo = mergeParts([{ g: new THREE.IcosahedronGeometry(1.5, 1), c: 0xffffff, m: M.t(0, 3.9, 0) }, { g: new THREE.IcosahedronGeometry(1.1, 1), c: 0xf0f0f0, m: M.t(0.8, 3.3, 0.3) }, { g: new THREE.IcosahedronGeometry(1.05, 1), c: 0xe6e6e6, m: M.t(-0.6, 3.4, -0.5) }]);
    const trunkGeo = mergeParts([{ g: new THREE.CylinderGeometry(0.14, 0.22, 3.0, 7), c: 0x6b4f37, m: M.t(0, 1.5, 0) }, { g: new THREE.BoxGeometry(1.2, 0.05, 1.2), c: 0x3b3128, m: M.t(0, 0.02, 0) }]);
    const crownMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, flatShading: true });
    const tr = inst(trunkGeo, propMat, trees, CURB * 0.5, 0.3); const cr = inst(crownGeo, crownMat, trees, CURB * 0.5);
    { const m = new THREE.Matrix4(), col = new THREE.Color(); trees.forEach(([x, z], i) => { const s = r.uniform(0.85, 1.25), q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), r.u() * 6.28); m.compose(new THREE.Vector3(x, CURB * 0.5, z), q, new THREE.Vector3(s, s, s)); cr.setMatrixAt(i, m); tr.setMatrixAt(i, m); cr.setColorAt(i, col.setHSL(0.25 + r.uniform(-0.04, 0.06), 0.45, 0.22 + r.uniform(-0.04, 0.05))); }); cr.finish(); tr.finish(); }
  }

  /* ---------- data cards (collectibles) ---------- */
  const cardTex = (() => { const c = document.createElement('canvas'); c.width = 128; c.height = 160; const g = c.getContext('2d')!; g.fillStyle = '#ffc531'; g.fillRect(0, 0, 128, 160); g.fillStyle = '#1a1300'; g.fillRect(8, 8, 112, 144); g.fillStyle = '#ffc531'; [26, 52, 40, 76, 62].forEach((hh, i) => g.fillRect(20 + i * 18, 128 - hh, 12, hh)); g.font = '700 22px sans-serif'; g.fillText('DATA', 34, 36); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();
  const glowTex = TX.radial('rgba(255,210,90,0.9)', 'rgba(255,210,90,0)');
  const cardMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.62, 0.78), new THREE.MeshStandardMaterial({ map: cardTex, emissive: 0xffffff, emissiveMap: cardTex, emissiveIntensity: 0.5, side: THREE.DoubleSide }), CARD_SPOTS.length);
  const haloMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(2.4, 2.4).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }), CARD_SPOTS.length);
  cardMesh.frustumCulled = haloMesh.frustumCulled = false; city.add(cardMesh, haloMesh);
  const cards = CARD_SPOTS.map(([x, z], id) => { const group = new THREE.Group(); group.position.set(x, 0, z); haloMesh.setMatrixAt(id, new THREE.Matrix4().makeTranslation(x, 0.08, z)); return { id, group, x, z, taken: false }; });
  dyn.cardMesh = cardMesh; dyn.haloMesh = haloMesh;
  // small details (doors, stalls, signs, columns) fade out of the draw list beyond 95 m; fog hides them there anyway
  const details: THREE.Object3D[] = city.children.filter((o: any) => !o.isInstancedMesh && o !== plaza && o !== ring && o !== beds && o !== river && o !== bay && o !== gm && !o.userData.keep);
  const nB = B.build(mats, city);
  dyn.chunkMeshes = nB;
  dyn.mats = { ...facadeMats, shop: mats.shop, sign: mats.sign };

  /* ---------- per-frame ---------- */
  let tlPhase = -1;
  const setHealth = (hmap: Record<string, number>) => { dyn.bars.forEach((b: any, i: number) => (b.target = 0.6 + (hmap[DISTRICTS[i].id] ?? 30) / 14)); };
  const update = (dt: number, t: number, night: number, player: THREE.Vector3, cam?: THREE.Vector3) => {
    if (cam) for (const o of details) { const p = o.position; const far = Math.hypot(p.x - cam.x, p.z - cam.z) > 95; if (o.userData.lodHidden !== far) { o.userData.lodHidden = far; o.visible = !far && o.userData.wantVisible !== false; } }
    wn.offset.set(t * 0.012, t * 0.008);
    dyn.bars.forEach((b: any, i: number) => { b.h += (b.target - b.h) * Math.min(1, dt * 2); dyn.barMesh.setMatrixAt(i, new THREE.Matrix4().compose(new THREE.Vector3(b.x, 0.6, b.z), new THREE.Quaternion(), new THREE.Vector3(1, b.h, 1))); }); dyn.barMesh.instanceMatrix.needsUpdate = true;
    if (dyn.dome) {
      // the dome drifts round on its own; when the case points it at something it swings there and the telescope tilts up to it
      const aim: THREE.Vector3 | null = dyn.domeAim, k = Math.min(1, dt * 1.8);
      if (aim) { const d = aim.clone().sub(dyn.domeAt), want = Math.atan2(d.x, d.z), alt = Math.atan2(d.y, Math.hypot(d.x, d.z)); let dy = want - dyn.dome.rotation.y; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); dyn.dome.rotation.y += dy * k; dyn.domeTube.rotation.x += (Math.PI / 2 - alt - dyn.domeTube.rotation.x) * k; }
      else { dyn.dome.rotation.y += dt * 0.04; dyn.domeTube.rotation.x += (0.75 - dyn.domeTube.rotation.x) * k; }
    }
    if (dyn.clock) { const d = new Date(), m = d.getMinutes() + d.getSeconds() / 60, h = (d.getHours() % 12) + m / 60; for (const q of dyn.clock.hands) { q.m.rotation.z = -(m / 60) * Math.PI * 2; q.h.rotation.z = -(h / 12) * Math.PI * 2; } dyn.clock.faceMat.emissiveIntensity = night * 0.9; }
    dyn.ticker?.(t); if (dyn.halo) dyn.halo.rotation.z = t * 0.25; if (dyn.arena) dyn.arena.lightMat.emissiveIntensity = 0.2 + night * 2.2;
    if (dyn.wheel) { const w = dyn.wheel, ang = t * 0.035; w.wheel.rotation.z = ang; for (const c of w.cabins) c.rotation.z = -ang; w.cabinMat.emissiveIntensity = night * 0.9; }
    if (dyn.cinemaSign) (dyn.cinemaSign.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.35 + night * 1.2;
    const lh = dyn.lighthouse; lh.pivot.rotation.y = t * 0.6; (lh.beam.material as THREE.MeshBasicMaterial).opacity = night * 0.18; (lh.room.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.3 + night * 2;
    const ph = Math.floor(t / 6) % 2; if (ph !== tlPhase) { tlPhase = ph; const col = new THREE.Color(); for (let i = 0; i < tls.length; i++) { const ew = Math.abs(Math.sin(tls[i][2])) > 0.5, go = (ph === 0) === ew; tlBulbs.setColorAt(i * 3, col.set(go ? 0x3a1010 : 0xff3b30)); tlBulbs.setColorAt(i * 3 + 1, col.set(0x3a2a08)); tlBulbs.setColorAt(i * 3 + 2, col.set(go ? 0x30ff7a : 0x0c3a1c)); } tlBulbs.colorsChanged(); }
    for (const d of doors) {
      const near = Math.hypot(player.x - d.x, player.z - d.z) < 4.2; d.open += ((near ? 1 : 0) - d.open) * Math.min(1, dt * 4);
      d.pivots.forEach((p) => { const s = p.userData.s; if (d.kind === 'swing') p.rotation.y = -s * d.open * 1.35; else p.position.x = p.userData.x0 + s * d.open * d.amount * 0.9; });
      d.was = near;
    }
    const cm = new THREE.Matrix4(), cq = new THREE.Quaternion(), zero = new THREE.Vector3(0, 0, 0), one = new THREE.Vector3(1, 1, 1);
    for (const c of cards) { const vis = !c.taken; cq.setFromAxisAngle(new THREE.Vector3(0, 1, 0), t * 1.6); cm.compose(new THREE.Vector3(c.x, 1.3 + Math.sin(t * 2 + c.id) * 0.12, c.z), cq, vis ? one : zero); dyn.cardMesh.setMatrixAt(c.id, cm); if (!vis) dyn.haloMesh.setMatrixAt(c.id, cm.makeScale(0, 0, 0)); }
    dyn.cardMesh.instanceMatrix.needsUpdate = true; dyn.haloMesh.instanceMatrix.needsUpdate = true;
  };
  const lampsNight = (n: number) => { if (kc) kc.windowMat.emissiveIntensity = n * 0.75; bulbMat.emissiveIntensity = 0.1 + n * 3.2; poolMat.opacity = n * 0.55; for (const m of Object.values(dyn.mats) as THREE.MeshStandardMaterial[]) m.emissiveIntensity = n * (m === mats.sign ? 0.8 : m === mats.shop ? 0.9 : 0.5); };
  const citizenSpot = (did: string, spot?: number[]): [number, number] => { const d = DISTRICTS.find((q) => q.id === did)!; return [d.x + (spot ? spot[0] : 4), d.z + (spot ? spot[1] : 3)]; };
  const far = new DistanceCull(); for (const p of props) for (const im of p.meshes) far.add(im);
  /** Hide street props and trees beyond the draw distance of the quality preset. */
  const cullProps = (cam: THREE.Vector3, dist: number) => far.update(cam, dist);
  return { colliders, doors, dyn, lampsNight, update, cullProps, cards, setHealth, citizenSpot, footprints, benches: benches.map(([x, z, ry]) => [x, z, ry, CURB]) };
}

function makeDoor(parent: THREE.Object3D, kind: 'swing' | 'slide', x: number, z: number, ry: number, w: number, h: number, color: number, glass: boolean): Door {
  const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = ry; parent.add(g);
  const inside = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ color: 0x2a2116, emissive: 0xffc27a, emissiveIntensity: 0.35, roughness: 1 })); inside.position.set(0, h / 2, -0.1); g.add(inside);
  const frame = new THREE.Mesh(new THREE.BoxGeometry(w + 0.3, 0.2, 0.2), new THREE.MeshStandardMaterial({ color: 0x2a3140, roughness: 0.5 })); frame.position.set(0, h + 0.1, 0); g.add(frame);
  const mat = glass ? new THREE.MeshStandardMaterial({ color, roughness: 0.05, metalness: 0.6, transparent: true, opacity: 0.6 }) : new THREE.MeshStandardMaterial({ color, roughness: 0.55 });
  const pivots: THREE.Object3D[] = [];
  for (const s of [-1, 1]) {
    const p = new THREE.Group(); p.position.set(kind === 'swing' ? s * (w / 2) : s * (w / 4), 0, 0); p.userData.x0 = p.position.x; p.userData.s = s;
    const leaf = new THREE.Mesh(new THREE.BoxGeometry(w / 2 - 0.02, h, 0.08), mat); leaf.position.set(kind === 'swing' ? -s * (w / 4) : 0, h / 2, 0); leaf.castShadow = true; p.add(leaf);
    g.add(p); pivots.push(p);
  }
  return { pivots, kind, x, z, open: 0, axis: [0, 1, 0], amount: w / 2, was: false };
}
