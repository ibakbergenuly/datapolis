// City layout shared by the engine and the minimap. Values unchanged from v1.
export type District = { id: string; name: string; borough: string; topic: string; x: number; z: number; rx: number; rz: number; pal: number[]; caseId: string; tier: string };
export const DISTRICTS: District[] = [
  { id: 'chance', name: 'Chance Market', borough: 'Uncertainty', topic: 'Probabilistic reasoning', x: -60, z: -50, rx: 14, rz: 14, pal: [0xe59a7f, 0xf0b493, 0xd27e6c, 0xe8a98a], caseId: 'bank', tier: 'free' },
  { id: 'boot', name: 'Bootstrap Bazaar', borough: 'Uncertainty', topic: 'Computational statistics', x: 0, z: -64, rx: 14, rz: 14, pal: [0xe2b45c, 0xd6a043, 0xeec778, 0xc99a4a], caseId: 'boot', tier: 'free' },
  { id: 'bayes', name: 'Bayes Bay', borough: 'Uncertainty', topic: 'Bayesian inference', x: 60, z: -50, rx: 14, rz: 14, pal: [0x5fb3b3, 0x7ec7c1, 0x4b9ba7, 0x91d1c6], caseId: 'claw', tier: 'free' },
  { id: 'linear', name: 'Linear Lane', borough: 'Learning', topic: 'Linear algorithms', x: -60, z: 52, rx: 14, rz: 14, pal: [0xa99fcb, 0x9189b9, 0xbdb4dd, 0x8c82ad], caseId: 'rent', tier: 'free' },
  { id: 'cove', name: 'Cluster Cove', borough: 'Learning', topic: 'Unsupervised learning', x: 0, z: 57, rx: 24, rz: 15, pal: [0x80d0a8, 0x67bd94, 0x9bdfbd, 0x5aa883], caseId: 'docks', tier: 'pass' },
  { id: 'court', name: 'Courthouse', borough: 'Learning', topic: 'Model validation', x: 60, z: 52, rx: 14, rz: 14, pal: [0xd9cbab, 0xc8b693, 0xe7dbc0, 0xbfae8c], caseId: 'camera', tier: 'pass' },
];
export const ROADS_H = [{ z: -50, x0: -104, x1: 82 }, { z: 0, x0: -104, x1: 104 }, { z: 50, x0: -104, x1: 104 }];
export const ROADS_V = [{ x: -60, z0: -104, z1: 72 }, { x: 0, z0: -104, z1: 72 }, { x: 60, z0: -104, z1: 72 }];
export const ROAD_W = 9;
export const SIDEWALK = 3.2;
export const BOUNDS = { x0: -104, x1: 104, z0: -104, z1: 71 };
export const BAY = { x0: 82, x1: 130, z0: -80, z1: -22 };
export const RIVER_Z = 74;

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
  bank: [-50, -60], claw: [69, -34], boot: [-12.5, -68], rent: [-70, 61], camera: [50, 61], docks: [-12, 64],
};
