// The Chance Club: a walk-in card room on Chance Market (Poker Intelligence). Virtual chips only.
// The room is built far from the city like the Bureau office; the street door teleports the player in.
import * as THREE from 'three';
import { FurnitureSet, type FurnitureKit, type Interior } from './furniture';
import type { Box } from './physics';
import * as TX from './textures';
import { rankOf, suitOf, RANKS, type Card } from '../poker/cards';

export const CLUB = { x: 420, z: 60, tile: 2.15, w: 8, d: 7 };
/** The street door on Chance Market: where it is, where you come out, and which way you then face. */
export const CLUB_DOOR = { x: -74, z: -40.14, out: [-74, -41.6] as [number, number], yaw: Math.PI };
export const CLUB_FACADE = { x0: -79, x1: -69, z0: -40, z1: -32 };

export type Club = Interior & { table: PokerTable; seatAt: [number, number]; seatYaw: number };

const FELT = new THREE.MeshStandardMaterial({ color: 0x0d4a30, roughness: 0.95 });
const RAIL = new THREE.MeshStandardMaterial({ color: 0x3b2418, roughness: 0.45 });
const BASE = new THREE.MeshStandardMaterial({ color: 0x241712, roughness: 0.6 });

/** A felt oval table, about 4 m by 2.5 m, top at y = 0.78. */
function tableMesh(): THREE.Group {
  const g = new THREE.Group();
  const felt = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.06, 48), FELT); felt.scale.set(1.85, 1, 1.1); felt.position.y = 0.75; felt.receiveShadow = true;
  const rail = new THREE.Mesh(new THREE.TorusGeometry(1, 0.07, 10, 64).rotateX(Math.PI / 2), RAIL); rail.scale.set(1.88, 1.4, 1.13); rail.position.y = 0.79; rail.castShadow = true;
  const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.6, 0.72, 20), BASE); foot.position.y = 0.36; foot.castShadow = true;
  g.add(felt, rail, foot); return g;
}

/** Seat k of six round an oval table centred at (cx, cz): seat 0 faces +z (the near side, by the door). */
function seatRing(cx: number, cz: number, rx: number, rz: number): { x: number; z: number; yaw: number }[] {
  return Array.from({ length: 6 }, (_, k) => {
    const a = -Math.PI / 2 - (k * Math.PI * 2) / 6, x = cx + Math.cos(a) * rx, z = cz + Math.sin(a) * rz;
    return { x, z, yaw: Math.atan2(cx - x, cz - z) };
  });
}

export function buildClub(kit: FurnitureKit): Club {
  const f = new FurnitureSet(kit), T = CLUB.tile, W = CLUB.w * T, D = CLUB.d * T, X = CLUB.x - W / 2, Z = CLUB.z;
  const at = (lx: number, lz: number): [number, number] => [X + lx, Z + lz];
  const put = (name: string, lx: number, lz: number, yaw = 0, solid = false, y = 0, h?: number, remap?: Record<string, string>) => { const [x, z] = at(lx, lz); f.add(name, x, y, z, yaw, solid, h, remap); };
  const FLOOR = { wood: 'clubFloor', woodDark: 'clubFloor', carpetWhite: 'clubFloor', _defaultMat: 'clubFloor', carpet: 'clubFloor' }, WALL = { wood: 'clubWall' };
  for (let i = 0; i < CLUB.w; i++) for (let j = 0; j < CLUB.d; j++) put('floorFull', (i + 0.5) * T, (j + 0.5) * T, 0, false, 0, undefined, FLOOR);
  const door = Math.floor(CLUB.w / 2) - 1;
  for (let i = 0; i < CLUB.w; i++) { put('wall', (i + 0.5) * T, D, 0, false, 0, undefined, WALL); put(i === door ? 'wallDoorway' : 'wall', (i + 0.5) * T, 0, Math.PI, false, 0, undefined, WALL); }
  for (let j = 0; j < CLUB.d; j++) { put('wall', 0, (j + 0.5) * T, -Math.PI / 2, false, 0, undefined, WALL); put('wall', W, (j + 0.5) * T, Math.PI / 2, false, 0, undefined, WALL); }
  const colliders: Box[] = [
    { x0: X - 0.3, x1: X + W + 0.3, z0: Z + D - 0.05, z1: Z + D + 0.3, h: 3 },
    { x0: X - 0.3, x1: X + 0.05, z0: Z - 0.3, z1: Z + D + 0.3, h: 3 }, { x0: X + W - 0.05, x1: X + W + 0.3, z0: Z - 0.3, z1: Z + D + 0.3, h: 3 },
    { x0: X - 0.3, x1: X + door * T + 0.25, z0: Z - 0.3, z1: Z + 0.05, h: 3 }, { x0: X + (door + 1) * T - 0.25, x1: X + W + 0.3, z0: Z - 0.3, z1: Z + 0.05, h: 3 },
    { x0: X - 2, x1: X + W + 2, z0: Z - 2, z1: Z + D + 2, y0: -1, h: 1 },
  ];
  const group = new THREE.Group(); group.name = 'club';
  const seats: any[][] = [], standing: Interior['standing'] = [];
  // the main table in the middle, two side tables at the back (later levels) with players at them
  const main = at(W / 2, 7.4), tables: [number, number, boolean][] = [[...main, true], [...at(4.2, 12.4), false], [...at(W - 4.2, 12.4), false]];
  let ring: { x: number; z: number; yaw: number }[] = [];
  for (const [cx, cz, isMain] of tables) {
    const t = tableMesh(); t.position.set(cx, 0, cz); if (!isMain) t.scale.setScalar(0.8); group.add(t);
    colliders.push({ x0: cx - (isMain ? 1.95 : 1.55), x1: cx + (isMain ? 1.95 : 1.55), z0: cz - (isMain ? 1.2 : 0.95), z1: cz + (isMain ? 1.2 : 0.95), h: 0.9 });
    const r = seatRing(cx, cz, isMain ? 2.45 : 1.95, isMain ? 1.65 : 1.35);
    r.forEach((s, k) => {
      f.add('chairCushion', s.x - Math.sin(s.yaw) * 0.05, 0, s.z - Math.cos(s.yaw) * 0.05, s.yaw + Math.PI);
      // bots on the main table's seats 1-5 (seat 0 is yours); two or three players at the side tables
      if (isMain ? k > 0 : k % 2 === 0) seats.push([s.x, s.z, 0.04, s.yaw, 'sit']);
    });
    if (isMain) ring = r;
  }
  // bar along the right wall, a lounge corner, lamps and plants
  for (const lz of [3.2, 4.1, 5.0]) { put('kitchenBar', W - 0.5, lz, -Math.PI / 2, true); put('stoolBar', W - 1.3, lz, Math.PI / 2); }
  put('kitchenFridgeLarge', W - 0.6, 1.8, -Math.PI / 2, true); put('kitchenCoffeeMachine', W - 0.45, 4.1, -Math.PI / 2, false, 0.9);
  put('loungeSofa', 1.0, 3.6, Math.PI / 2, true); put('tableCoffee', 2.1, 3.6, 0, true); put('rugRound', 2.1, 3.6);
  for (const [lx, lz] of [[0.6, 0.6], [W - 0.6, D - 0.6], [0.6, D - 0.6], [(door - 0.2) * T, 0.6], [(door + 1.2) * T, 0.6]]) put('pottedPlant', lx, lz, 0, true);
  for (const [lx, lz] of [[0.6, 6.2], [W - 0.6, 7.5]]) put('lampSquareFloor', lx, lz);
  group.add(f.build('clubFurniture'));
  // pendant lights over the tables
  for (const [cx, cz] of tables) {
    const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.6, 0.3, 20, 1, true), new THREE.MeshStandardMaterial({ color: 0x1d3b32, side: THREE.DoubleSide, roughness: 0.6 }));
    shade.position.set(cx, 2.95, cz); group.add(shade);
    const glow = new THREE.Mesh(new THREE.CircleGeometry(0.55, 20).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xfff0c8 })); glow.position.set(cx, 2.81, cz); group.add(glow);
  }
  // the club board on the back wall
  const board = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 1.5), new THREE.MeshStandardMaterial({ map: TX.panel(['Poker Intelligence · virtual chips only', 'Chance Club'], { w: 1024, h: 296 }), roughness: 0.6, emissive: 0xffffff, emissiveIntensity: 0.12 }));
  (board.material as THREE.MeshStandardMaterial).emissiveMap = (board.material as THREE.MeshStandardMaterial).map;
  { const [bx, bz] = at(W / 2, D - 0.08); board.position.set(bx, 2.0, bz); board.rotation.y = Math.PI; group.add(board); }
  // two spectators by the bar
  { const [ax, az] = at(W - 2.4, 6.6), [bx, bz] = at(W - 1.6, 7.3), ya = Math.atan2(bx - ax, bz - az); standing.push([ax, az, ya, 'talk'], [bx, bz, ya + Math.PI, 'talk']); }
  const table = new PokerTable(main[0], main[1], ring); group.add(table.group);
  const [ex, ez] = at((door + 0.5) * T, 2.0), you = ring[0];
  return {
    group, colliders: [...colliders, ...f.colliders], seats, standing, entry: [ex, ez, 0], exitAt: at((door + 0.5) * T, 0.5), table,
    seatAt: [you.x - Math.sin(you.yaw) * 0.55, you.z - Math.cos(you.yaw) * 0.55], seatYaw: you.yaw,
  };
}

/* ---------------- cards and chips on the main table ---------------- */

const SUIT_GLYPH = ['♣', '♦', '♥', '♠'];
const cardTex = new Map<number, THREE.Texture>();
function faceTexture(c: Card | -1): THREE.Texture {
  const hit = cardTex.get(c); if (hit) return hit;
  const cv = document.createElement('canvas'); cv.width = 128; cv.height = 178; const g = cv.getContext('2d')!;
  g.fillStyle = c < 0 ? '#24365a' : '#fbfaf6'; g.beginPath(); g.roundRect(2, 2, 124, 174, 12); g.fill();
  if (c < 0) { g.strokeStyle = '#ffc531'; g.lineWidth = 4; g.beginPath(); g.roundRect(12, 12, 104, 154, 8); g.stroke(); g.fillStyle = '#ffc531'; g.font = '700 44px sans-serif'; g.textAlign = 'center'; g.fillText('D', 64, 106); }
  else {
    const red = suitOf(c) === 1 || suitOf(c) === 2, rk = RANKS[rankOf(c)] === 'T' ? '10' : RANKS[rankOf(c)];
    g.fillStyle = red ? '#c8323c' : '#1d1d24'; g.textAlign = 'center';
    g.font = '700 46px sans-serif'; g.fillText(rk, 40, 54); g.font = '40px sans-serif'; g.fillText(SUIT_GLYPH[suitOf(c)], 40, 96);
    g.font = '76px sans-serif'; g.fillText(SUIT_GLYPH[suitOf(c)], 78, 158);
  }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; cardTex.set(c, t); return t;
}

export interface TableSeatView { hole: Card[] | null; dealt: boolean; folded: boolean; bet: number }
export interface TableView { board: Card[]; seats: TableSeatView[]; pot: number; button: number; toAct: number }

const CHIP_COLORS = [0xf2f2ee, 0xc8323c, 0x2b6cc4, 0x1f8a4c, 0x1d1d24];
export class PokerTable {
  group = new THREE.Group();
  private cardGeo = new THREE.PlaneGeometry(0.19, 0.266).rotateX(-Math.PI / 2).rotateY(Math.PI);
  private cards: THREE.Mesh[] = [];
  private chips: THREE.InstancedMesh;
  private dealer: THREE.Mesh;
  private marker: THREE.Mesh;
  readonly y = 0.785;
  constructor(readonly cx: number, readonly cz: number, readonly seats: { x: number; z: number; yaw: number }[]) {
    this.group.name = 'pokerTable';
    for (let i = 0; i < 17; i++) { const m = new THREE.Mesh(this.cardGeo, new THREE.MeshStandardMaterial({ roughness: 0.5 })); m.visible = false; m.castShadow = false; this.group.add(m); this.cards.push(m); }
    this.chips = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.035, 0.035, 0.009, 16), new THREE.MeshStandardMaterial({ roughness: 0.4 }), 600);
    this.chips.count = 0; this.chips.frustumCulled = false; this.group.add(this.chips);
    this.dealer = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.015, 20), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3 })); this.group.add(this.dealer);
    this.marker = new THREE.Mesh(new THREE.RingGeometry(0.16, 0.2, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffc531, transparent: true, opacity: 0.85 })); this.group.add(this.marker);
    this.render(null);
  }
  /** A point between seat k and the table centre, `t` of the way in. */
  private toward(k: number, t: number): [number, number] { const s = this.seats[k]; return [s.x + (this.cx - s.x) * t, s.z + (this.cz - s.z) * t]; }
  private card(i: number, c: Card | -1, x: number, z: number, yaw: number) {
    const m = this.cards[i]; m.visible = true; m.position.set(x, this.y + 0.002 + i * 0.0002, z); m.rotation.y = yaw;
    const mat = m.material as THREE.MeshStandardMaterial, tex = faceTexture(c); if (mat.map !== tex) { mat.map = tex; mat.needsUpdate = true; }
  }
  private stack(n: number, x: number, z: number, start: number, m: THREE.Matrix4, col: THREE.Color) {
    let i = start;
    for (let k = 0; k < n && i < 600; k++, i++) {
      m.makeTranslation(x + (k >= 10 ? 0.075 : 0), this.y + 0.005 + (k % 10) * 0.0095, z); this.chips.setMatrixAt(i, m);
      this.chips.setColorAt(i, col.setHex(CHIP_COLORS[Math.min(4, Math.floor(k / 4))]));
    }
    return i;
  }
  /** Show a hand (or clear the table with null). */
  render(v: TableView | null) {
    for (const c of this.cards) c.visible = false;
    let ci = 0, chip = 0; const m = new THREE.Matrix4(), col = new THREE.Color();
    this.dealer.visible = this.marker.visible = !!v;
    if (v) {
      v.board.forEach((c, i) => this.card(ci++, c, this.cx + (i - 2) * 0.23, this.cz, 0));
      v.seats.forEach((s, k) => {
        if (!s.dealt || s.folded) return;
        const [x, z] = this.toward(k, 0.42), yaw = this.seats[k].yaw, ox = Math.cos(yaw) * 0.11, oz = -Math.sin(yaw) * 0.11;
        for (let j = 0; j < 2; j++) this.card(ci++, s.hole ? s.hole[j] : -1, x + (j ? ox : -ox), z + (j ? oz : -oz), yaw);
      });
      v.seats.forEach((s, k) => { if (s.bet > 0) { const [x, z] = this.toward(k, 0.62); chip = this.stack(Math.min(20, Math.ceil(s.bet / 10)), x, z, chip, m, col); } });
      const potChips = Math.min(40, Math.ceil(v.pot / 25)); for (let p = 0; p < potChips; p += 10) chip = this.stack(Math.min(10, potChips - p), this.cx - 0.12 + (p / 10) * 0.08, this.cz + 0.24, chip, m, col);
      const [dx, dz] = this.toward(v.button, 0.5), s = this.seats[v.button]; this.dealer.position.set(dx + Math.cos(s.yaw) * 0.28, this.y + 0.008, dz - Math.sin(s.yaw) * 0.28);
      this.marker.visible = v.toAct >= 0; if (v.toAct >= 0) { const [mx, mz] = this.toward(v.toAct, 0.3); this.marker.position.set(mx, this.y + 0.004, mz); }
    }
    this.chips.count = chip; this.chips.instanceMatrix.needsUpdate = true; if (this.chips.instanceColor) this.chips.instanceColor.needsUpdate = true;
  }
}
