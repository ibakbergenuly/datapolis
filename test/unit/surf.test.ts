// The Surf Park is completable by the simple control scheme the game teaches (camera follows your velocity,
// hold the key that presses you into the ramp), and the engine rules behave as the article describes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCourse, Surfer, PHYS, U, type Input } from '../../src/world/surfphys.ts';

/** A player using the game's assisted camera: holds the key the HUD shows (nextKey), reacting after `delay` seconds. */
export function botRun(maxT = 120, log = false, from = 0, delay = 0.4) {
  const c = buildCourse(), s = new Surfer(c); let stage = from, t = 0, yaw = c.spawns[from].yaw, deaths = 0, top = 0, finished = -1, held = 0, want = 0, wantT = 0; const gates: string[] = [];
  s.place(c.spawns[from]);
  while (t < maxT && finished < 0) {
    const ay = s.assistYaw(held); if (ay != null) yaw = ay;
    const k = s.nextKey(yaw), w = k === 'D' ? 1 : k === 'A' ? -1 : held;
    if (w !== want) { want = w; wantT = t + delay; } if (t >= wantT) held = want;
    const inp: Input = { f: s.grounded ? 1 : 0, s: held, jump: false, yaw };
    const ev = s.step(inp); t += PHYS.tick; top = Math.max(top, s.speed() / U);
    if (ev.gate) { gates.push(`${ev.gate.label}@${t.toFixed(1)} ${Math.round(s.speed() / U)}u/s`); if (ev.gate.finish) finished = t; else stage = Math.max(stage, ev.gate.idx! + 1); }
    if (ev.killed) { deaths++; if (log) console.log('died', stage, s.p.x.toFixed(0), s.p.y.toFixed(0), s.p.z.toFixed(0), t.toFixed(1)); s.place(c.spawns[stage]); yaw = c.spawns[stage].yaw; held = want = 0; if (deaths > 6) break; }
  }
  return { finished, deaths, top, gates, airGain: s.airGain };
}

test('the course can be finished with the taught controls, from the start and from each checkpoint', () => {
  const r = botRun(120, false); console.log(r);
  assert.ok(r.finished > 0, 'reached the finish'); assert.equal(r.deaths, 0); assert.equal(r.gates.length, 3);
  for (const st of [1, 2]) { const q = botRun(120, false, st); assert.ok(q.finished > 0, 'finish from checkpoint ' + st); assert.equal(q.deaths, 0); }
  for (const d of [0, 0.2, 0.7]) assert.equal(botRun(120, false, 0, d).deaths, 0, 'reaction time ' + d + ' s');
});

test('air acceleration caps the speed along the wish direction at 30 u/s, but not the total', () => {
  const c = buildCourse(); c.solids = []; c.boosters = []; c.killY = () => -1e9;
  const s = new Surfer(c); s.p = { x: 0, y: 1000, z: 0 }; s.v = { x: 0, y: 0, z: -1000 * U }; s.grounded = false;
  // holding D with the view fixed: speed creeps up only slightly, then stops growing
  for (let i = 0; i < 200; i++) s.step({ f: 0, s: 1, jump: false, yaw: 0 });
  const fixed = s.hspeed() / U; assert.ok(fixed > 1000 && fixed < 1001, 'fixed view barely gains: ' + fixed);
  // turning the view with the velocity (strafing) keeps gaining
  s.v = { x: 0, y: 0, z: -1000 * U };
  for (let i = 0; i < 200; i++) s.step({ f: 0, s: 1, jump: false, yaw: Math.atan2(-s.v.x, -s.v.z) });
  assert.ok(s.hspeed() / U > 1015, 'strafing gains: ' + s.hspeed() / U);
});

test('sv_maxvelocity is per axis: diagonal speed can exceed it by √2', () => {
  const c = buildCourse(); c.solids = []; c.boosters = []; c.killY = () => -1e9;
  const s = new Surfer(c); s.p = { x: 0, y: 0, z: 0 }; s.grounded = false;
  s.v = { x: 5000 * U, y: 0, z: 0 }; s.step({ f: 0, s: 0, jump: false, yaw: 0 });
  assert.ok(Math.abs(s.hspeed() / U - 3500) < 1, 'along an axis: capped at 3500');
  s.v = { x: 5000 * U, y: 0, z: 5000 * U }; s.step({ f: 0, s: 0, jump: false, yaw: 0 });
  assert.ok(Math.abs(s.hspeed() / U - 3500 * Math.SQRT2) < 1, 'diagonal: up to 4950');
});

test('a surface is ground only if n.y > 0.7, and landing removes only the part of the velocity into it', () => {
  const c = buildCourse();
  for (const q of c.solids) for (const pl of q.planes) if (q.kind === 'ramp' && Math.abs(pl.n.y) > 0.3 && pl.n.y > 0) assert.ok(pl.n.y < 0.7, q.name + ' faces are surfable');
  const r = c.solids.find((q) => q.name === 'R1')!, face = r.planes[0], n = face.n;
  // drop on to R1's face: the kept speed is |v - n (v · n)|
  const s = new Surfer({ ...c, killY: () => -1e9 }); const a = r.verts[0], b = r.verts[3];
  const mid = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 }; s.p = { x: mid.x - n.x * 0.5, y: (face.d - n.x * (mid.x - n.x * 0.5) - n.z * (mid.z - n.z * 0.5)) / n.y + 0.2, z: mid.z - n.z * 0.5 };
  s.v = { x: 20, y: -10, z: 0 }; s.grounded = false; const v0 = { ...s.v }, vn = v0.x * n.x + v0.y * n.y + v0.z * n.z;
  const expect = Math.hypot(v0.x - n.x * vn, v0.y - n.y * vn, v0.z - n.z * vn);
  let landed: any = null; for (let i = 0; i < 20 && !landed; i++) landed = s.step({ f: 0, s: 0, jump: false, yaw: 0 }, 0.001).landed;
  assert.ok(landed && Math.abs(landed.after * U - expect) / expect < 0.05, 'clip keeps ' + expect.toFixed(2) + ' m/s, got ' + (landed?.after * U).toFixed(2));
  assert.equal(s.grounded, false, 'a 56° face is not ground');
});
