// Driving thrills (src/world/thrills.ts): near-misses count only close, fast, clean passes; a crash loses the chain;
// an idle chain banks once its timer runs out.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Thrills } from '../../src/world/thrills.ts';

const car = (x: number, v = 20) => ({ pos: new THREE.Vector3(x, 0, 0), yaw: Math.PI / 2, v, hx: 1, hz: 2.3, drifting: false, yawRate: 0, boosting: false, flying: false, spec: { vmax: 30 } });
// drive along +x past a parked car standing beside the lane at lateral offset `lat`
function pass(T: Thrills, lat: number, v = 20) { const o = [{ x: 0, z: lat, fx: 1, fz: 0, w: 2, l: 4.6, v: 0 }]; for (let x = -20; x <= 20; x += 0.5) T.update(0.5 / v, car(x, v), o, 0, false); }

test('a close fast pass is a near miss; a wide or slow one is not', () => {
  const near = new Thrills(); let n = 0; near.onEvent = (e) => { if (e.kind === 'near') n++; }; pass(near, 2.6); assert.equal(n, 1);
  const wide = new Thrills(); n = 0; wide.onEvent = (e) => { if (e.kind === 'near') n++; }; pass(wide, 4.5); assert.equal(n, 0);
  const slow = new Thrills(); n = 0; slow.onEvent = (e) => { if (e.kind === 'near') n++; }; pass(slow, 2.6, 6); assert.equal(n, 0);
});
test('a crash loses the chain; an idle chain banks after the window', () => {
  const T = new Thrills(); let lost = -1, banked = -1; T.onWreck = (l) => (lost = l); T.onBank = (b) => (banked = b.total);
  T.add({ kind: 'near', pts: 300, label: 'x' }); T.update(0.1, car(0), [], 9, false); assert.ok(lost > 0); assert.equal(T.chain, 0);
  T.add({ kind: 'near', pts: 300, label: 'x' }); for (let i = 0; i < 40; i++) T.update(0.1, car(0), [], 0, false); assert.equal(banked, 600); assert.equal(T.chain, 0);
});
test('nitro drains while boosting and refills slowly', () => {
  const T = new Thrills(); T.nitro = 1; for (let i = 0; i < 10; i++) T.update(0.1, car(0), [], 0, true); assert.ok(T.nitro < 0.7);
  const a = T.nitro; for (let i = 0; i < 10; i++) T.update(0.1, car(0), [], 0, false); assert.ok(T.nitro > a);
});
