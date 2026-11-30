// City layout shared by the engine and the minimap. Values unchanged from v1.
export type District = { id: string; name: string; borough: string; topic: string; x: number; z: number; rx: number; rz: number; pal: number[]; caseId: string; tier: string };
export const DISTRICTS: District[] = [
  { id: 'chance', name: 'Chance Market', borough: 'Uncertainty', topic: 'Probabilistic reasoning', x: -60, z: -50, rx: 14, rz: 14, pal: [0xe59a7f, 0xf0b493, 0xd27e6c, 0xe8a98a], caseId: 'bank', tier: 'free' },
  { id: 'boot', name: 'Bootstrap Bazaar', borough: 'Uncertainty', topic: 'Computational statistics', x: 0, z: -64, rx: 14, rz: 14, pal: [0xe2b45c, 0xd6a043, 0xeec778, 0xc99a4a], caseId: 'boot', tier: 'free' },
  { id: 'bayes', name: 'Bayes Bay', borough: 'Uncertainty', topic: 'Bayesian inference', x: 60, z: -50, rx: 14, rz: 14, pal: [0x5fb3b3, 0x7ec7c1, 0x4b9ba7, 0x91d1c6], caseId: 'claw', tier: 'free' },
  { id: 'linear', name: 'Linear Lane', borough: 'Learning', topic: 'Linear algorithms', x: -60, z: 52, rx: 14, rz: 14, pal: [0xa99fcb, 0x9189b9, 0xbdb4dd, 0x8c82ad], caseId: 'rent', tier: 'free' },
  { id: 'cove', name: 'Cluster Cove', borough: 'Learning', topic: 'Unsupervised learning', x: 0, z: 57, rx: 24, rz: 15, pal: [0x80d0a8, 0x67bd94, 0x9bdfbd, 0x5aa883], caseId: 'docks', tier: 'pass' },
  { id: 'exchange', name: 'Stock Exchange', borough: 'Learning', topic: 'Time series', x: -90, z: -129, rx: 15, rz: 5.5, pal: [0xd8b45a, 0xc9a24a, 0xe6c879, 0xb38f3e], caseId: 'market', tier: 'free' },
  { id: 'obs', name: 'Observatory Hill', borough: 'Learning', topic: 'Least squares', x: -270, z: 27, rx: 22, rz: 17, pal: [0x7b8fb8, 0x6a7fa8, 0x93a5cc, 0x5d6f96], caseId: 'gauss', tier: 'free' },
  { id: 'court', name: 'Courthouse', borough: 'Learning', topic: 'Model validation', x: 60, z: 52, rx: 14, rz: 14, pal: [0xd9cbab, 0xc8b693, 0xe7dbc0, 0xbfae8c], caseId: 'camera', tier: 'pass' },
];
// v0.8: the city grows west (Westbrook, the park, the hospital) and north (the university and Northgate).
// The original city (CORE) is unchanged; the new streets continue its grid.
// v0.12: east to Harbour Works (past the bay, through the old construction gate) and south over two bridges to Riverside.
// v0.13: north to Tech Park (a new street at z = -176) and east along Riverside to the Arena.
// v0.15: every east–west street runs on west into Old Town and Observatory Hill (x down to −344)
export const ROADS_H = [{ z: -50, x0: -344, x1: 82 }, { z: 0, x0: -344, x1: 236 }, { z: 50, x0: -344, x1: 236 }, { z: -116, x0: -344, x1: 236 }, { z: 172, x0: -150, x1: 48 }, { z: -176, x0: -344, x1: 236 }];
export const ROADS_V = [{ x: -60, z0: -236, z1: 72 }, { x: 0, z0: -236, z1: 214 }, { x: 60, z0: -236, z1: 72 }, { x: -120, z0: -236, z1: 214 }, { x: -180, z0: -236, z1: 72 },
  { x: 150, z0: -236, z1: -88 }, { x: 200, z0: -236, z1: 72 }, { x: -240, z0: -236, z1: 72 }, { x: -300, z0: -236, z1: 72 }];
export const ROAD_W = 9;
export const SIDEWALK = 3.2;
export const CORE = { x0: -104, x1: 104, z0: -104, z1: 71 };
export const BOUNDS = { x0: -344, x1: 236, z0: -236, z1: 71 };
export const BAY = { x0: 82, x1: 130, z0: -80, z1: -22 };
/** The water of the bay reaches further east than BAY (which places the pier and the arcade). */
export const BAY_WATER = { x0: 82, x1: 170, z0: -80, z1: -22 };
export const RIVER_Z = 74;
/** The river runs from RIVER_Z to RIVER_S; Riverside is the new south bank beyond it, reached by two bridges. */
export const RIVER_S = 134;
export const SOUTH = { x0: -150, x1: 150, z0: 136, z1: 214 };
export const BRIDGES = [0, -120];

/** Is a rectangle on a road or its pavement (with margin m)? */
export function onRoad(x0: number, x1: number, z0: number, z1: number, m = 1.5): boolean {
  const half = ROAD_W / 2 + SIDEWALK + m;
  for (const r of ROADS_H) if (z1 > r.z - half && z0 < r.z + half && x1 > r.x0 && x0 < r.x1) return true;
  for (const r of ROADS_V) if (x1 > r.x - half && x0 < r.x + half && z1 > r.z0 && z0 < r.z1) return true;
  return false;
}
export function inDistrict(x0: number, x1: number, z0: number, z1: number, m = 3): District | undefined {
  return DISTRICTS.find((d) => x1 > d.x - d.rx - m && x0 < d.x + d.rx + m && z1 > d.z - d.rz - m && z0 < d.z + d.rz + m);
}
export function nearestDistrict(x: number, z: number): [District, number] {
  let b = DISTRICTS[0], bd = 1e9;
  for (const d of DISTRICTS) { const dd = Math.hypot(d.x - x, d.z - z); if (dd < bd) { bd = dd; b = d; } }
  return [b, bd];
}
/** Neighbourhoods of the new parts of the city (no cases yet). First match wins. */
export type Hood = { id: string; name: string; kind: 'homes' | 'campus' | 'towers' | 'park' | 'hospital' | 'industrial' | 'riverside' | 'tech' | 'oldtown'; x0: number; x1: number; z0: number; z1: number; color: string };
export const HOODS: Hood[] = [
  { id: 'harbour', name: 'Harbour Works', kind: 'industrial', x0: 104, x1: 236, z0: -164, z1: 72, color: '#8a7a66' },
  { id: 'riverside', name: 'Riverside', kind: 'riverside', x0: -150, x1: 150, z0: 134, z1: 214, color: '#d98c6a' },
  { id: 'tech', name: 'Tech Park', kind: 'tech', x0: -224, x1: 236, z0: -236, z1: -168.3, color: '#5fb3c9' },
  { id: 'park', name: 'Westfield Park', kind: 'park', x0: -172.3, x1: -127.7, z0: -108.3, z1: -57.7, color: '#4f8a4a' },
  { id: 'hospital', name: 'City Hospital', kind: 'hospital', x0: -172.3, x1: -127.7, z0: -42.3, z1: -7.7, color: '#d9dde3' },
  { id: 'uni', name: 'University Quarter', kind: 'campus', x0: -64, x1: 60, z0: -164, z1: -104, color: '#b9a57e' },
  { id: 'north', name: 'Northgate · Financial District', kind: 'towers', x0: -224, x1: 104, z0: -164, z1: -104, color: '#6f7f95' },
  { id: 'west', name: 'Westbrook', kind: 'homes', x0: -224, x1: -104, z0: -104, z1: 72, color: '#c99a7a' },
  { id: 'oldtown', name: 'Old Town', kind: 'oldtown', x0: -344, x1: -224, z0: -236, z1: -50, color: '#a8836a' },
  { id: 'observatory', name: 'Observatory Hill', kind: 'homes', x0: -344, x1: -224, z0: -50, z1: 72, color: '#7b8fb8' },
];
export const hoodAt = (x: number, z: number): Hood | undefined => HOODS.find((h) => x >= h.x0 && x <= h.x1 && z >= h.z0 && z <= h.z1);
/** Landmark buildings of the new neighbourhoods: [x0, z0, x1, z1]. */
export const HOSPITAL = { x0: -166, z0: -38, x1: -134, z1: -18 };
export const UNI_HALL = { x0: -50, z0: -158, x1: -10, z1: -146 };

/** Intersections of the road grid. */
export function intersections(): [number, number][] {
  const out: [number, number][] = [];
  for (const h of ROADS_H) for (const v of ROADS_V) if (v.x >= h.x0 && v.x <= h.x1 && h.z >= v.z0 && h.z <= v.z1) out.push([v.x, h.z]);
  return out;
}

/** Collectible Data Cards: positions in the city. Facts live in the app layer. */
export const CARD_SPOTS: [number, number][] = [
  [-88, -86], [-24, -92], [38, -90], [96, -12], [78, -60], [-94, 30], [-32, 64], [30, 66], [92, 64], [24, 24], [-26, -24], [-80, -14],
];

/** Where each case's citizen stands: off the carriageway and pavements, next to their landmark. */
export const CITIZEN_SPOTS: Record<string, [number, number]> = {
  bank: [-50, -60], claw: [69, -34], boot: [-12.5, -68], rent: [-70, 61], camera: [50, 61], docks: [-12, 64], gauss: [-264.5, 40.5], market: [-83.5, -125.6],
};
