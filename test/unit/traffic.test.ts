// Traffic (src/world/traffic.ts) and crash damage (src/world/damage.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Traffic, closest, massOf, type Env, type Seen, type TrafficCar } from '../../src/world/traffic.ts';
import { Damage, severity } from '../../src/world/damage.ts';

const road = { h: 1, r: { x: 0, z: 0, x0: -200, x1: 200, z0: 0, z1: 0 } }, cross = { h: 0, r: { x: 0, z: 0, x0: 0, x1: 0, z0: -200, z1: 200 } };
const rnd = () => 0.5, DT = 1 / 60;
const car = (T: Traffic, x: number, o: any = {}) => T.add({ kind: 'sedan', slot: T.cars.length, rd: road, s: x + 200, dir: 1, vmax: 9, len: 400, w: 1.86, l: 4.7, h: 1.45, heavy: false, ...o });
const me = (o: Partial<Seen>): Seen => ({ x: 0, z: 0, yaw: Math.PI / 2, vx: 0, vz: 0, hx: 0.9, hz: 2.2, siren: false, ...o });
function env(o: Partial<Env> = {}) { const honks: string[] = []; return { honks, car: null, foot: null, parked: [], pose() {}, honk: (_: TrafficCar, k: string) => { honks.push(k); }, ...o } as Env & { honks: string[] }; }
/** Clearance between two bodies now. */
const gap = (a: TrafficCar, b: { x: number; z: number; yaw: number; hx: number; hz: number }) => { const P = (x: number, z: number, yaw: number, e: number) => [-1, 0, 1].map((k) => [x + Math.sin(yaw) * e * k, z + Math.cos(yaw) * e * k]); let m = 1e9; for (const p of P(a.x, a.z, a.yaw, a.l / 2 - a.w / 2)) for (const q of P(b.x, b.z, b.yaw, b.hz - b.hx)) m = Math.min(m, Math.hypot(p[0] - q[0], p[1] - q[1]) - a.w / 2 - b.hx); return m; };

test('a faster car settles behind a slower one instead of driving through it', () => {
  const T = new Traffic(rnd), slow = car(T, 0, { vmax: 5 }), fast = car(T, -30, { vmax: 10 }), E = env(); let min = 1e9;
  for (let i = 0; i < 60 * 20; i++) { T.update(DT, E); min = Math.min(min, slow.x - fast.x - 4.7); }
  assert.ok(min > 1, `gap ${min}`); assert.ok(Math.abs(fast.v - 5) < 0.3);
});
test('a driver brakes, swerves and honks for a car coming head-on in its lane, and clears it', () => {
  const run = (react: boolean) => { const T = new Traffic(rnd), c = car(T, -30), p = me({ x: 30, z: c.z, yaw: -Math.PI / 2, vx: -13 }), E = env(react ? { car: p } : {}); let min = 1e9; for (let i = 0; i < 60 * 4; i++) { p.x += p.vx * DT; T.update(DT, E); min = Math.min(min, gap(c, p)); } return { min, E, c }; };
  assert.ok(run(false).min < 0); const r = run(true); assert.ok(r.min > 0.1, `gap ${r.min}`); assert.ok(r.E.honks.includes('scared'));
  assert.ok(Math.abs(r.c.off) < 4.4);
});
test('a car passing in its own lane does not alarm anyone', () => {
  const T = new Traffic(rnd), c = car(T, -30), p = me({ x: 30, z: -c.z, yaw: -Math.PI / 2, vx: -13 }), E = env({ car: p }); const off = c.off;
  for (let i = 0; i < 60 * 4; i++) { p.x += p.vx * DT; T.update(DT, E); assert.ok(Math.abs(c.off - off) < 0.01); } assert.equal(E.honks.length, 0);
});
test('traffic stops for a car left across its lane, honks, then goes round it; it waits while something is coming', () => {
  const T = new Traffic(rnd), c = car(T, -40), p = me({ x: 0, z: c.z }), E = env({ car: p }); let stopped = false, min = 1e9;
  for (let i = 0; i < 60 * 30; i++) { T.update(DT, E); if (c.v < 0.1) stopped = true; min = Math.min(min, gap(c, p)); }
  assert.ok(stopped); assert.ok(E.honks.includes('tap')); assert.ok(c.x > 20 || c.s < 200, `at ${c.x}`); assert.ok(min > 0, `gap ${min}`); assert.ok(Math.abs(Math.abs(c.off) - 1.6) < 0.1);
});
test('traffic stops for a person and never goes round through them', () => {
  const T = new Traffic(rnd), c = car(T, -40), E = env({ foot: { x: 0, z: c.z } }); for (let i = 0; i < 60 * 20; i++) T.update(DT, E);
  assert.ok(c.v < 0.1); assert.ok(c.x + 2.35 < -0.5 && c.x > -10); assert.ok(E.honks.length > 2);
});
test('traffic pulls over for a siren', () => {
  const T = new Traffic(rnd), c = car(T, 0), p = me({ x: -30, z: 0, vx: 9, siren: true }), E = env({ car: p }); for (let i = 0; i < 60 * 3; i++) { p.x = c.x - 25; T.update(DT, E); }
  assert.ok(Math.abs(c.off) > 3); assert.ok(c.v < 3.5);
});
test('a hard hit knocks a car loose with the momentum given, then it drives back to its lane', () => {
  const T = new Traffic(rnd), c = car(T, 0, { v: 0 }), E = env(); c.v = 0; const x0 = c.x;
  T.strike(c, c.x - 2.3, c.z + 0.7, 8, 0.5, E); assert.ok(c.loose); assert.ok(Math.abs(c.loose!.vx - 8) < 1e-9); assert.ok(Math.abs(c.loose!.w) > 0.2);
  let far = 0; for (let i = 0; i < 60 * 4 && c.loose; i++) { T.update(DT, E); far = c.x - x0; assert.ok(Math.abs(c.z) < 6); }
  assert.equal(c.loose, null); assert.ok(far > 3 && far < 14, `slid ${far}`); assert.ok(c.dazed > 0);
  for (let i = 0; i < 60 * 15; i++) T.update(DT, E); assert.ok(Math.abs(c.off - 0) - 1.6 < 0.05); assert.ok(c.v > 5); assert.ok(Math.abs(c.turn) < 0.01);
});
test('a loose car passes momentum on to the next one, and the total never grows', () => {
  const T = new Traffic(rnd), a = car(T, 0), b = car(T, 6, { vmax: 0.001 }); let crashes = 0; const E = env({ crash: () => crashes++ }); a.v = b.v = 0; T.strike(a, a.x - 2, a.z, 10, 0, E);
  let peak = 0; for (let i = 0; i < 90; i++) { T.update(DT, E); peak = Math.max(peak, b.loose?.vx ?? 0); assert.ok((a.loose?.vx ?? 0) + (b.loose?.vx ?? 0) <= 10.01); }
  assert.ok(peak > 2); assert.ok(crashes >= 2);
});
test('a loose car bounces off a parked one and never ends up inside it', () => {
  const T = new Traffic(rnd), c = car(T, 0), park = { x: 9, z: -3.3, yaw: Math.PI / 2, hx: 0.9, hz: 2.3 }; let bumps = 0; const E = env({ parked: [park], bump: () => bumps++ }); c.v = 0; T.strike(c, c.x - 2.3, c.z + 0.4, 10, -1.5, E);
  for (let i = 0; i < 60 * 5 && c.loose; i++) T.update(DT, E); assert.equal(c.loose, null); assert.ok(bumps > 0); assert.ok(gap(c, park) > -0.12, `gap ${gap(c, park)}`);
  for (let i = 0; i < 60 * 15; i++) T.update(DT, E); assert.ok(c.x > 30 || c.s < 150);
});
test('nobody is stuck for good after a pile-up at a junction', () => {
  let seed = 7; const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647), T = new Traffic(r), E = env();
  for (let i = 0; i < 5; i++) { car(T, -60 + i * 12); car(T, 0, { rd: cross, s: 140 + i * 12 }); }
  for (let i = 0; i < 60 * 8; i++) T.update(DT, E);
  const near = T.cars.slice().sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z)).slice(0, 4); near.forEach((c, i) => T.strike(c, c.x + 1, c.z + 1, i % 2 ? 9 : -7, i % 3 ? 5 : -8, E));
  for (let i = 0; i < 60 * 40; i++) T.update(DT, E);
  const moved = T.cars.map(() => 0); for (let i = 0; i < 60 * 20; i++) { T.update(DT, E); T.cars.forEach((c, k) => { moved[k] += Math.abs(c.v) * DT; assert.ok(Number.isFinite(c.x + c.z + c.yaw)); }); } moved.forEach((m, k) => assert.ok(m > 30, `car ${k} moved ${m}`));
});
test('closest approach: a crossing car is seen coming, a parallel one is not', () => {
  const a = { x: 0, z: 0, yaw: 0, vx: 0, vz: 0, hx: 0.9, hz: 2.3 }; assert.ok(closest(a, { x: -12, z: 0, yaw: Math.PI / 2, vx: 10, vz: 0, hx: 0.9, hz: 2.3 }).gap < 0);
  assert.ok(closest(a, { x: 3.2, z: -12, yaw: 0, vx: 0, vz: 10, hx: 0.9, hz: 2.3 }).gap > 1); assert.ok(massOf(2.55, 3.2, 11.4) > 4 * massOf(1.86, 1.45, 4.7) - 0.5);
});
test('damage lands where the car was hit, adds up, and repairs', () => {
  const D = new Damage(2); D.hit(1, -0.9, 1, severity(14)); assert.ok(D.get(1, 0) > 0.5); assert.ok(D.get(1, 0) > 2 * D.get(1, 1)); assert.equal(D.get(1, 5), 0); assert.equal(D.total(0), 0);
  assert.equal(D.lamp(1, 0), false); assert.equal(D.lamp(1, 1), true); assert.equal(D.power(1), 1);
  const before = D.total(1); D.hit(1, 0, 1, 1); D.hit(1, 0, 1, 1); assert.ok(D.total(1) > before); assert.ok(D.power(1) < 0.8 && D.power(1) >= 0.7);
  D.hit(1, 1, 0, 0.6); assert.ok(D.get(1, 7) > 0.5); assert.equal(D.get(1, 6), 0); D.repair(1); assert.equal(D.total(1), 0); assert.equal(D.power(1), 1);
});
test('a parking knock leaves no mark; faster is worse', () => { assert.equal(severity(2), 0); assert.ok(severity(6) > 0.1 && severity(6) < 0.35); assert.ok(severity(20) > 0.95); });
