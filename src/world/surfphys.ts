// Surf Park physics: a faithful port of the Quake / Source engine player movement rules that make surfing possible
// (see healeycodes.com/the-math-behind-counter-strike-surfing). Pure maths, no rendering, so it runs in node tests.
//
// Units: the engine works in Hammer units (u, about an inch). The game is in metres, so each constant is
// converted with U = 0.0254 m/u. The HUD still shows speed in u/s, as surfers know it.
//   - Accelerate (ground): adds speed towards the wish direction, but only until the speed *along that direction*
//     reaches the wish speed (250 u/s). Friction runs every tick on the ground.
//   - AirAccelerate: the same, but the wish speed is capped at 30 u/s and there is no friction, so pressing
//     sideways to your motion (while turning) keeps adding speed.
//   - A surface counts as ground only if its normal's height n.y > 0.7 (flatter than 45.57°). Steeper ramps are
//     "air": no friction, no jumping, and gravity slides you along them.
//   - ClipVelocity: touching a surface removes the part of the velocity that points into it, v -= n (v · n).
//   - sv_maxvelocity is clamped per axis, so diagonal motion can exceed it (up to √2 × in the horizontal plane).

export const U = 0.0254;
export const PHYS = {
  tick: 1 / 100, // a 100-tick server
  gravity: 800 * U,
  wish: 250 * U, // run speed
  airCap: 30 * U, // air wish speed cap
  accel: 10, // sv_accelerate (surf servers)
  airAccel: 150, // sv_airaccelerate (surf servers)
  friction: 4,
  stop: 100 * U, // sv_stopspeed
  jump: 301.993 * U, // sqrt(2 · 800 · 57) u/s
  maxVel: 3500 * U, // per axis
  groundNy: 0.7,
  radius: 0.45, // the player as a sphere sitting on the feet
};

export type V3 = { x: number; y: number; z: number };
const v3 = (x = 0, y = 0, z = 0): V3 => ({ x, y, z });
const dot = (a: V3, b: V3) => a.x * b.x + a.y * b.y + a.z * b.z;
const sub = (a: V3, b: V3) => v3(a.x - b.x, a.y - b.y, a.z - b.z);
const cross = (a: V3, b: V3) => v3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
const norm = (a: V3) => { const l = Math.hypot(a.x, a.y, a.z) || 1; return v3(a.x / l, a.y / l, a.z / l); };

export type Plane = { n: V3; d: number };
/** A convex solid: its corners, its faces (corner indices, any winding) and the outward planes of the faces. */
export type Solid = { kind: 'ramp' | 'box'; verts: V3[]; faces: number[][]; planes: Plane[]; stage: number; name: string };

function solid(kind: Solid['kind'], verts: V3[], faces: number[][], stage: number, name: string): Solid {
  const c = verts.reduce((a, p) => v3(a.x + p.x / verts.length, a.y + p.y / verts.length, a.z + p.z / verts.length), v3());
  const planes = faces.map((f) => {
    let n = norm(cross(sub(verts[f[1]], verts[f[0]]), sub(verts[f[2]], verts[f[0]])));
    if (dot(n, sub(verts[f[0]], c)) < 0) n = v3(-n.x, -n.y, -n.z);
    return { n, d: dot(n, verts[f[0]]) };
  });
  return { kind, verts, faces, planes, stage, name };
}

/**
 * A surf ramp: a triangular prism whose ridge runs from `a` to `b` (world x, y, z), `h` metres tall, faces at
 * `deg` degrees from horizontal on both sides. The ridge may slope down, which turns gravity into forward speed.
 */
export function ramp(a: V3, b: V3, h: number, deg: number, stage: number, name: string): Solid {
  const w = h / Math.tan((deg * Math.PI) / 180), dir = norm(v3(b.x - a.x, 0, b.z - a.z)), side = v3(-dir.z, 0, dir.x);
  // the feet start a little behind the ridge, so the front is a sloped nose: arriving low glances up
  // on to the face instead of stopping dead against a wall
  const cs = (p: V3, f: number) => [p, v3(p.x - side.x * w + dir.x * f, p.y - h, p.z - side.z * w + dir.z * f), v3(p.x + side.x * w + dir.x * f, p.y - h, p.z + side.z * w + dir.z * f)];
  const verts = [...cs(a, -h * 0.8), ...cs(b, 0)]; // 0 ridge, 1 left foot, 2 right foot; 3–5 the same at the far end
  return solid('ramp', verts, [[0, 3, 4, 1], [0, 2, 5, 3], [1, 4, 5, 2], [0, 1, 2], [3, 5, 4]], stage, name);
}
/** A flat-topped box (platforms), centre x, z, top at y, half sizes hx, hz, thickness t. */
export function box(x: number, y: number, z: number, hx: number, hz: number, t: number, stage: number, name: string): Solid {
  const verts = [v3(x - hx, y - t, z - hz), v3(x + hx, y - t, z - hz), v3(x + hx, y - t, z + hz), v3(x - hx, y - t, z + hz), v3(x - hx, y, z - hz), v3(x + hx, y, z - hz), v3(x + hx, y, z + hz), v3(x - hx, y, z + hz)];
  return solid('box', verts, [[0, 1, 2, 3], [4, 7, 6, 5], [0, 4, 5, 1], [1, 5, 6, 2], [2, 6, 7, 3], [3, 7, 4, 0]], stage, name);
}

export type Box3 = { x0: number; x1: number; y0: number; y1: number; z0: number; z1: number };
export type Gate = { x: number; y: number; z: number; r: number; label: string; finish?: boolean; idx?: number };
export type Booster = Box3 & { push: V3 }; // trigger_push: while inside, speeds you up towards push.x along x (at 140 m/s²) and lifts you to push.y
export type Spawn = { x: number; y: number; z: number; yaw: number };
export type Course = { solids: Solid[]; gates: Gate[]; boosters: Booster[]; spawns: Spawn[]; killY: (x: number) => number; finishPad: Spawn; stages: string[] };

/**
 * The Surf Park course, floating north of Tech Park. It runs east along z ≈ −318: three stages, each starting from a
 * spawn platform, ending at a checkpoint ring. Respawns return you to the start of the stage.
 */
export function buildCourse(): Course {
  // local course coordinates: x along the course (east), z across it, y up; the whole course floats YO metres higher
  const Z = -318, X = -200, YO = 80, s: Solid[] = [];
  const R = (x0: number, y0: number, x1: number, y1: number, z: number, h: number, deg: number, stage: number, name: string) => s.push(ramp(v3(X + x0, YO + y0, Z + z), v3(X + x1, YO + y1, Z + z), h, deg, stage, name));
  const P = (x: number, y: number, z: number, hx: number, hz: number, stage: number, name: string) => s.push(box(X + x, YO + y, Z + z, hx, hz, 1.2, stage, name));
  // stage 1, "First ramp": drop on to the face of a long ramp, then glide on to a second one in line
  P(-10, 104, -5, 6, 4, 0, 'Start');
  R(0, 96, 95, 78, 0, 18, 56, 0, 'R1');
  R(104, 75, 180, 60, 0, 17, 56, 0, 'R2');
  // stage 2, "Switch sides": the next ramps sit under your line, so you may land on either face: follow the hint
  P(182, 66, -1, 5, 3, 1, 'Stage 2');
  R(190, 52, 280, 38, 1, 22, 55, 1, 'R3');
  R(290, 34, 380, 20, 0.5, 22, 55, 1, 'R4');
  // stage 3, "Booster": a trigger_push box flings you up and on to the big final ramp
  P(330, 36, -4, 4, 3, 2, 'Stage 3');
  R(500, -2, 760, -50, 0, 30, 52, 2, 'R5');
  P(800, -66, 0, 12, 12, 3, 'Finish');
  const boosters: Booster[] = [{ x0: X + 392, x1: X + 432, y0: YO - 12, y1: YO + 34, z0: Z - 24, z1: Z + 18, push: v3(72, 22, 0) }];
  const gates: Gate[] = [
    { x: X + 182, y: YO + 61, z: Z, r: 11, label: 'CHECKPOINT 1' },
    { x: X + 384, y: YO + 17, z: Z + 4, r: 13, label: 'CHECKPOINT 2' },
    { x: X + 772, y: YO - 62, z: Z - 6, r: 60, label: 'FINISH', finish: true },
  ];
  gates.forEach((g, i) => (g.idx = i));
  const sp = (x: number, y: number, z: number): Spawn => ({ x: X + x, y: YO + y, z: Z + z, yaw: -Math.PI / 2 });
  const spawns = [sp(-13, 104, -5), sp(179, 66, -1), sp(328, 36, -4)];
  // fall this far below the ramps under you and you respawn
  const killY = (x: number) => { let lo = Infinity; for (const q of s) { if (q.kind !== 'ramp') continue; let a = Infinity, b = -Infinity, y = Infinity; for (const p of q.verts) { a = Math.min(a, p.x); b = Math.max(b, p.x); y = Math.min(y, p.y); } if (x > a - 30 && x < b + 30) lo = Math.min(lo, y); } return (lo === Infinity ? YO - 90 : lo) - 14; };
  return { solids: s, gates, boosters, spawns, killY, finishPad: sp(800, -66, 0), stages: ['First ramp', 'Switch sides', 'Booster'] };
}

export type Input = { f: number; s: number; jump: boolean; yaw: number }; // forward/back, right/left in [-1, 1]; view yaw
export type Events = { landed?: { before: number; after: number; ny: number }; gate?: Gate; boosted?: boolean; killed?: boolean };

/** One player on the course: position (feet), velocity, contact state, and what the lessons need to know. */
export class Surfer {
  p = v3(); v = v3(); grounded = false; contact: Plane | null = null; contactSolid: Solid | null = null; contactT = 0; onRamp = false; airborne = true;
  airGain = 0; // speed added by air acceleration while not touching anything (u/s)
  wish = v3(); clamped = [false, false, false]; boosting = false;
  course: Course;
  constructor(course: Course) { this.course = course; }
  place(sp: Spawn) { this.p = v3(sp.x, sp.y + 0.02, sp.z); this.v = v3(); this.grounded = true; this.contact = null; this.airborne = false; }
  speed() { return Math.hypot(this.v.x, this.v.y, this.v.z); }
  hspeed() { return Math.hypot(this.v.x, this.v.z); }

  private accelerate(wish: V3, wishSpeed: number, accel: number, cap: number, dt: number) {
    const cur = dot(this.v, wish), add = Math.min(wishSpeed, cap) - cur;
    if (add <= 0) return 0;
    const a = Math.min(accel * wishSpeed * dt, add); // note: uses the uncapped wish speed, as the engine does
    this.v.x += wish.x * a; this.v.y += wish.y * a; this.v.z += wish.z * a;
    return a;
  }
  /** One server tick. */
  step(inp: Input, dt = PHYS.tick): Events {
    const ev: Events = {}, P = PHYS;
    // the wish direction: the keys, relative to where the camera looks, flattened
    const fx = -Math.sin(inp.yaw), fz = -Math.cos(inp.yaw), rx = Math.cos(inp.yaw), rz = -Math.sin(inp.yaw);
    let wx = fx * inp.f + rx * inp.s, wz = fz * inp.f + rz * inp.s; const wl = Math.hypot(wx, wz);
    const wishSpeed = wl > 0.01 ? P.wish : 0; if (wl > 0.01) { wx /= wl; wz /= wl; } else { wx = wz = 0; }
    this.wish = v3(wx, 0, wz);
    if (this.grounded) {
      if (inp.jump) { this.v.y = P.jump; this.grounded = false; }
      else {
        const sp = this.speed();
        if (sp > 0.01) { const drop = Math.max(sp, P.stop) * P.friction * dt, ns = Math.max(0, sp - drop) / sp; this.v.x *= ns; this.v.y *= ns; this.v.z *= ns; }
        this.accelerate(this.wish, wishSpeed, P.accel, P.wish, dt);
      }
    }
    if (!this.grounded) {
      const before = this.hspeed(), a = this.accelerate(this.wish, wishSpeed, P.airAccel, P.airCap, dt);
      if (a > 0 && !this.contact) this.airGain += (this.hspeed() - before) / U;
    }
    this.v.y -= P.gravity * dt;
    // trigger_push
    this.boosting = false;
    for (const b of this.course.boosters) if (this.p.x > b.x0 && this.p.x < b.x1 && this.p.y > b.y0 && this.p.y < b.y1 && this.p.z > b.z0 && this.p.z < b.z1) { if (this.v.x < b.push.x) this.v.x = Math.min(b.push.x, this.v.x + 140 * dt); if (this.v.y < b.push.y) this.v.y = Math.min(b.push.y, this.v.y + 140 * dt); this.v.z *= 1 - 2 * dt; this.boosting = true; ev.boosted = true; }
    // sv_maxvelocity, per axis
    const c = P.maxVel; this.clamped = [Math.abs(this.v.x) > c, Math.abs(this.v.y) > c, Math.abs(this.v.z) > c];
    this.v.x = Math.max(-c, Math.min(c, this.v.x)); this.v.y = Math.max(-c, Math.min(c, this.v.y)); this.v.z = Math.max(-c, Math.min(c, this.v.z));
    // move, then push out of solids and clip the velocity against each surface touched
    const prev = { ...this.p };
    this.p.x += this.v.x * dt; this.p.y += this.v.y * dt; this.p.z += this.v.z * dt;
    const wasAir = !this.contact || this.contactT > 0.08; let ground = false, touched: Plane | null = null, touchedS: Solid | null = null, landBefore = 0;
    for (let it = 0; it < 4; it++) {
      let hit: Plane | null = null, hitS: Solid | null = null, pen = 0;
      const cx = this.p.x, cy = this.p.y + P.radius, cz = this.p.z;
      for (const q of this.course.solids) {
        let m = -Infinity, best: Plane | null = null;
        for (const pl of q.planes) { const sd = pl.n.x * cx + pl.n.y * cy + pl.n.z * cz - pl.d; if (sd > m) { m = sd; best = pl; } if (m >= P.radius) break; }
        if (m < P.radius && best && P.radius - m > pen) { pen = P.radius - m; hit = best; hitS = q; }
      }
      if (!hit) break;
      // keep the push-out sensible if we came from above the plane (no tunnelling through thin edges)
      this.p.x += hit.n.x * pen; this.p.y += hit.n.y * pen; this.p.z += hit.n.z * pen;
      if (!touched) landBefore = this.speed();
      const b = dot(this.v, hit.n); if (b < 0) { this.v.x -= hit.n.x * b; this.v.y -= hit.n.y * b; this.v.z -= hit.n.z * b; }
      touched = hit; touchedS = hitS; if (hit.n.y > P.groundNy) ground = true;
    }
    void prev;
    if (touched) {
      if (wasAir) ev.landed = { before: landBefore / U, after: this.speed() / U, ny: touched.n.y };
      this.contact = touched; this.contactSolid = touchedS; this.contactT = 0;
    } else { this.contactT += dt; if (this.contactT > 0.08) this.contact = null; }
    this.onRamp = !!this.contact && this.contact.n.y <= P.groundNy;
    this.grounded = ground && this.v.y < 140 * U;
    if (this.grounded && this.v.y < 0) this.v.y = 0;
    // checkpoint rings (a slab across the ring) and the kill floor
    for (const g of this.course.gates) {
      if ((prev.x - g.x) * (this.p.x - g.x) <= 0 && prev.x !== this.p.x && Math.hypot(this.p.y + 0.9 - g.y, this.p.z - g.z) < g.r) ev.gate = g;
    }
    if (this.p.y < this.course.killY(this.p.x)) ev.killed = true;
    return ev;
  }
  /**
   * Where the assisted camera looks. Off the ground it follows your horizontal velocity, so a held strafe key carves
   * (the air-strafe turn). On a ramp, while you hold the key into it, it also steers your line: looking straight along
   * your velocity gives the full 30 u/s push into the face (you climb); turning the view outwards by asin(30 / v)
   * cancels the push (v · wish ≥ 30 u/s, so AirAccelerate adds nothing). Between the two it keeps you a few metres
   * below the ridge, which is what a surfer does with the mouse.
   */
  assistYaw(held: number, target = 4): number | null {
    if (this.grounded || this.hspeed() < 4) return null;
    const vh = this.hspeed(), fx = this.v.x / vh, fz = this.v.z / vh, along = Math.atan2(-fx, -fz);
    if (!held) return along;
    // the held key's direction for a view along the velocity (right = (-fz, fx) in x, z)
    const sx = -fz * held, sz = fx * held;
    let u = 0; // share of the 30 u/s push to allow: none in the air or against the wrong side
    const n = this.contact, d = this.depth();
    if (this.onRamp && n && d != null) {
      const nl = Math.hypot(n.n.x, n.n.z) || 1, ox = n.n.x / nl, oz = n.n.z / nl;
      if (sx * ox + sz * oz < 0) { const out = this.v.x * ox + this.v.z * oz; u = Math.max(0, Math.min(1, 0.22 * (d - target) + 0.35 * out + 0.25)); }
    }
    const phi = Math.asin(Math.min(1, ((1 - u) * PHYS.airCap) / vh)) * 1.02;
    // turn the view away from the held side by phi: then v · wish = (1 - u) · 30 u/s and AirAccelerate adds only u of it
    const dx = fx * Math.cos(phi) - sx * Math.sin(phi), dz = fz * Math.cos(phi) - sz * Math.sin(phi);
    return Math.atan2(-dx, -dz);
  }
  /** How far below the ridge of the ramp you are riding (m), or null. */
  depth(): number | null {
    const q = this.contactSolid; if (!this.onRamp || !q || q.kind !== 'ramp') return null;
    const a = q.verts[0], b = q.verts[3], dx = b.x - a.x, dz = b.z - a.z, t = Math.max(0, Math.min(1, ((this.p.x - a.x) * dx + (this.p.z - a.z) * dz) / (dx * dx + dz * dz)));
    return a.y + (b.y - a.y) * t - this.p.y;
  }
  /** The key for the ramp face below you, before you land on it (so you can be holding it as you touch down). */
  nextKey(yaw: number): 'A' | 'D' | null {
    if (this.onRamp) return this.pressKey(yaw);
    let best: Plane | null = null, by = -Infinity;
    for (const q of this.course.solids) {
      if (q.kind !== 'ramp') continue;
      const a = q.verts[0], b = q.verts[3], dx = b.x - a.x, dz = b.z - a.z, L2 = dx * dx + dz * dz, t = ((this.p.x - a.x) * dx + (this.p.z - a.z) * dz) / L2;
      if (t < -0.15 || t > 1) continue;
      const lat = ((this.p.x - a.x) * -dz + (this.p.z - a.z) * dx) / Math.sqrt(L2), face = lat < 0 ? q.planes[0] : q.planes[1];
      // height of that face under the player
      const y = (face.d - face.n.x * this.p.x - face.n.z * this.p.z) / face.n.y;
      if (y < this.p.y + 1 && y > by && y > a.y + (b.y - a.y) * Math.max(0, t) - 60) { by = y; best = face; }
    }
    if (!best) return null;
    const rx = Math.cos(yaw), rz = -Math.sin(yaw), side = best.n.x * rx + best.n.z * rz;
    return side < -0.15 ? 'D' : side > 0.15 ? 'A' : null;
  }
  /** Which key presses you into the ramp you are on: 'A', 'D' or null (relative to the view yaw). */
  pressKey(yaw: number): 'A' | 'D' | null {
    if (!this.onRamp || !this.contact) return null;
    const rx = Math.cos(yaw), rz = -Math.sin(yaw), side = this.contact.n.x * rx + this.contact.n.z * rz;
    return side < -0.15 ? 'D' : side > 0.15 ? 'A' : null; // the normal points away from the ramp
  }
}
