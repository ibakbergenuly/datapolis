// The city's traffic. Every vehicle follows a road, keeping left, and its driver watches what is ahead and what the
// player is about to do:
//  - it holds a gap behind whatever is in its lane, and honks if a stopped car or a person blocks it for long; after a
//    while it pulls out and goes round a stopped car once nothing is coming the other way
//  - it looks 1.6 s ahead along the player's path. If the two bodies would touch it brakes, swerves away and honks,
//    after its driver's own reaction time (0.12 to 0.4 s)
//  - it pulls over for a siren
//  - when it is hit hard it leaves its road as a loose body with the momentum of the crash, slides and spins to a stop,
//    can hit the cars around it, waits a moment with its hazard lights on, and then drives back to its lane
// No imports, so it runs in tests.

export type Rail = { h: number; r: { x: number; z: number; x0: number; x1: number; z0: number; z1: number } };
export type TrafficCar = {
  kind: string; slot: number; rd: any; s: number; dir: number; v: number; vmax: number; len: number; w: number; l: number; off: number; heavy: boolean;
  x: number; z: number; fx: number; fz: number; yaw: number; mass: number;
  /** Loose after a crash: velocity and spin. */
  loose: { vx: number; vz: number; w: number; t: number } | null;
  /** Seconds left standing after a crash, and the angle still to turn back to the lane. */
  dazed: number; turn: number;
  alert: number; reflex: number; dodge: number; dodgeT: number; brakeT: number; stuck: number; pass: number; ghost: number; hornT: number; braking: boolean; nod: number; nodV: number; sway: number; limp: number;
};
/** The player's car as the drivers see it. */
export type Seen = { x: number; z: number; yaw: number; vx: number; vz: number; hx: number; hz: number; siren: boolean };
export type Parked = { x: number; z: number; yaw: number; hx: number; hz: number };
type Body = { x: number; z: number; fx: number; fz: number; w: number; l: number };
export type Honk = 'tap' | 'angry' | 'scared';
export type Env = {
  car: Seen | null; foot: { x: number; z: number } | null; parked: Parked[];
  pose(c: TrafficCar, pitch: number, roll: number): void;
  honk?(c: TrafficCar, kind: Honk): void;
  /** A traffic car was struck at (x, z) with this closing speed (by another traffic car; the player's hits come from the garage). */
  crash?(c: TrafficCar, x: number, z: number, closing: number): void;
  /** A parked car was struck by a loose one. */
  bump?(g: Parked, x: number, z: number, closing: number): void;
  /** The car is far from the player and may be put right. */
  mend?(c: TrafficCar): void;
};

const LANE = 1.6, KERB = 4.4, LOOK = 1.6, clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v)), wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
/** Mass relative to a saloon, from the size of the body. */
export const massOf = (w: number, h: number, l: number) => clamp((w * h * l) / 12.7, 0.75, 4.5);

/** Smallest gap between two bodies over the next `LOOK` seconds if neither changes course (each body is three circles), and when. */
export function closest(a: { x: number; z: number; yaw: number; vx: number; vz: number; hx: number; hz: number }, b: { x: number; z: number; yaw: number; vx: number; vz: number; hx: number; hz: number }) {
  let gap = 1e9, at = 0; const as = Math.sin(a.yaw), ac = Math.cos(a.yaw), bs = Math.sin(b.yaw), bc = Math.cos(b.yaw), ae = Math.max(0, a.hz - a.hx), be = Math.max(0, b.hz - b.hx);
  for (let t = 0; t <= LOOK + 1e-6; t += 0.16) {
    const dx = b.x - a.x + (b.vx - a.vx) * t, dz = b.z - a.z + (b.vz - a.vz) * t;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const d = Math.hypot(dx + bs * be * j - as * ae * i, dz + bc * be * j - ac * ae * i) - a.hx - b.hx; if (d < gap - 1e-3) { gap = d; at = t; } }
  }
  return { gap, at };
}

export class Traffic {
  cars: TrafficCar[] = [];
  private rnd: () => number;
  constructor(rnd: () => number = Math.random) { this.rnd = rnd; }
  add(o: { kind: string; slot: number; rd: any; s: number; dir: number; vmax: number; len: number; w: number; l: number; h: number; heavy: boolean }) {
    const { h, ...rest } = o, c: TrafficCar = { ...rest, v: o.vmax, off: this.lane(o), x: 0, z: 0, fx: 0, fz: 0, yaw: 0, mass: massOf(o.w, h, o.l), loose: null, dazed: 0, turn: 0, alert: 0, reflex: 0.12 + this.rnd() * 0.28, dodge: 0, dodgeT: 0, brakeT: 0, stuck: 0, pass: 0, ghost: 0, hornT: 0, braking: false, nod: 0, nodV: 0, sway: 0, limp: 1 };
    this.rail(c); c.yaw = this.heading(c); this.cars.push(c); return c;
  }
  private lane(c: { rd: any; dir: number }) { return c.rd.h ? -c.dir * LANE : c.dir * LANE; }
  private heading(c: { rd: any; dir: number }) { return c.rd.h ? (c.dir > 0 ? Math.PI / 2 : -Math.PI / 2) : c.dir > 0 ? 0 : Math.PI; }
  /** Put a car's position on its road from s and off. */
  private rail(c: TrafficCar) {
    c.fx = c.rd.h ? c.dir : 0; c.fz = c.rd.h ? 0 : c.dir; c.x = c.rd.h ? c.rd.r.x0 + c.s : c.rd.r.x + c.off; c.z = c.rd.h ? c.rd.r.z + c.off : c.rd.r.z0 + c.s;
  }
  /** Lateral position of a point across the car's road. */
  private lat(c: TrafficCar, x: number, z: number) { return c.rd.h ? z - c.rd.r.z : x - c.rd.r.x; }

  /** The car takes a blow at (px, pz): its velocity changes by (dvx, dvz). */
  strike(c: TrafficCar, px: number, pz: number, dvx: number, dvz: number, env?: Env) {
    const dv = Math.hypot(dvx, dvz); if (dv < 0.05) return;
    if (!c.loose) {
      if (dv < 1.3) { c.brakeT = Math.max(c.brakeT, 0.9); if (env) this.honk(c, 'angry', env); return; } // a nudge: they stop and complain
      c.loose = { vx: Math.sin(c.yaw) * c.v, vz: Math.cos(c.yaw) * c.v, w: 0, t: 0 }; c.dodgeT = c.pass = c.brakeT = 0;
    }
    const L = c.loose; L.vx += dvx; L.vz += dvz; L.t = 0;
    // off-centre blows spin it: torque over the moment of inertia of a box
    const rx = px - c.x, rz = pz - c.z, I = (c.w * c.w + c.l * c.l) / 12;
    L.w = clamp(L.w + ((rz * dvx - rx * dvz) / I) * 0.8, -5, 5);
  }
  private honk(c: TrafficCar, kind: Honk, env: Env) { if (c.hornT > 0) return; c.hornT = kind === 'tap' ? 2.4 + this.rnd() * 2 : 1.6 + this.rnd(); env.honk?.(c, kind); }

  update(dt: number, env: Env) {
    for (const c of this.cars) {
      c.hornT -= dt;
      const eye = env.car ?? env.foot;
      if (eye && c.limp < 1 && !c.loose && c.dazed <= 0 && Math.hypot(eye.x - c.x, eye.z - c.z) > 140) { c.limp = 1; env.mend?.(c); }
      if (c.loose) this.slide(c, dt, env); else this.drive(c, dt, env);
      // the body on its springs: a stiff nod when braking or struck
      env.pose(c, c.nod, c.sway);
    }
  }

  /** A loose car: tyres scrub sideways hard and roll with the brakes on, the spin dies away, kerbs stop it. */
  private slide(c: TrafficCar, dt: number, env: Env) {
    const L = c.loose!; L.t += dt; let f = L.vx * Math.sin(c.yaw) + L.vz * Math.cos(c.yaw), r = -L.vx * Math.cos(c.yaw) + L.vz * Math.sin(c.yaw);
    const cut = (v: number, a: number) => Math.sign(v) * Math.max(0, Math.abs(v) - a * dt); f = cut(f, 5); r = cut(r, 8.5);
    L.vx = Math.sin(c.yaw) * f - Math.cos(c.yaw) * r; L.vz = Math.cos(c.yaw) * f + Math.sin(c.yaw) * r;
    L.w = cut(L.w * Math.exp(-1.1 * dt), 1.2); c.yaw = wrap(c.yaw + L.w * dt); c.x += L.vx * dt; c.z += L.vz * dt;
    // kerbs: the car's own reach across the road depends on how far round it is
    const a = c.yaw - this.heading(c), reach = Math.abs(Math.cos(a)) * c.w / 2 + Math.abs(Math.sin(a)) * c.l / 2, max = Math.max(0.6, KERB + 1.6 - reach), lat = this.lat(c, c.x, c.z);
    if (Math.abs(lat) > max) { const d = Math.sign(lat) * max - lat; if (c.rd.h) { c.z += d; if (L.vz * lat > 0) L.vz *= -0.25; } else { c.x += d; if (L.vx * lat > 0) L.vx *= -0.25; } }
    c.fx = Math.sin(c.yaw); c.fz = Math.cos(c.yaw); c.v = f; c.braking = true; this.springs(c, dt, 0, clamp(r * 0.012, -0.08, 0.08));
    // into the other cars: equal and opposite, a little bounce
    for (const o of this.cars) {
      if (o === c || Math.abs(o.x - c.x) > 14 || Math.abs(o.z - c.z) > 14) continue;
      const h = this.touch(c, o); if (!h) continue;
      const ovx = o.loose ? o.loose.vx : o.fx * o.v, ovz = o.loose ? o.loose.vz : o.fz * o.v, closing = (L.vx - ovx) * h.nx + (L.vz - ovz) * h.nz; if (closing < 0.4) continue;
      const j = 1.15 * closing, m = c.mass + o.mass, a1 = (j * o.mass) / m, a2 = (j * c.mass) / m;
      L.vx -= h.nx * a1; L.vz -= h.nz * a1; this.strike(o, h.x, h.z, h.nx * a2, h.nz * a2, env);
      if (closing > 2.5) { env.crash?.(c, h.x, h.z, closing); env.crash?.(o, h.x, h.z, closing); }
    }
    // parked cars do not give way: bounce off, and never end up inside one
    for (const g of env.parked) {
      if (Math.abs(g.x - c.x) > 14 || Math.abs(g.z - c.z) > 14) continue;
      const h = this.touch(c, { x: g.x, z: g.z, fx: Math.sin(g.yaw), fz: Math.cos(g.yaw), w: g.hx * 2, l: g.hz * 2 }); if (!h) continue;
      const deep = c.w / 2 + g.hx - h.d; c.x -= h.nx * deep; c.z -= h.nz * deep;
      const closing = L.vx * h.nx + L.vz * h.nz; if (closing <= 0) continue;
      L.vx -= h.nx * closing * 1.15; L.vz -= h.nz * closing * 1.15; L.w *= 0.6; if (closing > 2.5) { env.crash?.(c, h.x, h.z, closing); env.bump?.(g, h.x, h.z, closing); }
    }
    if (Math.hypot(L.vx, L.vz) < 0.25 && Math.abs(L.w) < 0.15 || L.t > 6) {
      // stopped: back on its road from wherever it ended up
      c.loose = null; c.v = 0; c.dazed = 1.4 + this.rnd() * 1.6; c.s = clamp(c.rd.h ? c.x - c.rd.r.x0 : c.z - c.rd.r.z0, 0, c.len); c.off = this.lat(c, c.x, c.z); c.turn = wrap(c.yaw - this.heading(c)); c.hornT = 0; this.honk(c, 'angry', env);
    }
  }
  /** Where two bodies touch, with the direction from a to b, or null. */
  private touch(a: Body, b: Body) {
    const ea = a.l / 2 - a.w / 2, eb = b.l / 2 - b.w / 2, reach = (a.w + b.w) / 2; let best: { d: number; nx: number; nz: number; x: number; z: number } | null = null;
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) {
      const ax = a.x + a.fx * ea * i / 2, az = a.z + a.fz * ea * i / 2, dx = b.x + b.fx * eb * j / 2 - ax, dz = b.z + b.fz * eb * j / 2 - az, d = Math.hypot(dx, dz) || 1e-3;
      if (d < reach && (!best || d < best.d)) best = { d, nx: dx / d, nz: dz / d, x: ax + (dx / d) * a.w / 2, z: az + (dz / d) * a.w / 2 };
    }
    return best;
  }
  private springs(c: TrafficCar, dt: number, pitch: number, roll: number) { const h = Math.min(dt, 0.033); c.nodV += ((pitch - c.nod) * 95 - c.nodV * 9.5) * h; c.nod += c.nodV * h; c.sway += (roll - c.sway) * Math.min(1, dt * 7); }

  private drive(c: TrafficCar, dt: number, env: Env) {
    const base = this.lane(c), sb = Math.sign(base), fx = c.rd.h ? c.dir : 0, fz = c.rd.h ? 0 : c.dir, room = KERB - c.w / 2 + 0.3, v0 = c.v;
    if (c.dazed > 0) { c.dazed -= dt; c.v = 0; c.braking = true; this.springs(c, dt, 0, 0); return; }
    let want = base, target = c.vmax * c.limp, held = 0, stopLat = 0, stopHalf = 0;
    const along = (x: number, z: number) => (x - c.x) * fx + (z - c.z) * fz;
    // hold a gap behind something `hw` wide and `hl` long whose speed along this road is `ov`
    const follow = (ox: number, oz: number, hw: number, hl: number, ov: number, still: number, lane = base) => {
      const a = along(ox, oz), g = a - c.l / 2 - hl; if (a <= 0 || g > 16) return false;
      const lat = this.lat(c, ox, oz), need = hw + c.w / 2 + 0.3; if (Math.abs(lat - lane) >= need && Math.abs(lat - c.off) >= need - 0.25) return false;
      const t = Math.max(0, ov + (g - still) * 0.95); if (t < target) target = t; return g < still + 1.5 && ov < 0.5;
    };
    // --- the player's car
    const me = env.car, pvs = { x: c.x, z: c.z, yaw: c.yaw, vx: fx * c.v, vz: fz * c.v, hx: c.w / 2, hz: c.l / 2 };
    let danger = false;
    if (me && Math.abs(me.x - c.x) < 60 && Math.abs(me.z - c.z) < 60) {
      const speed = Math.hypot(me.vx, me.vz), rel = Math.hypot(me.vx - pvs.vx, me.vz - pvs.vz), ca = Math.abs(Math.sin(me.yaw) * fx + Math.cos(me.yaw) * fz), sa = Math.sqrt(Math.max(0, 1 - ca * ca)), hw = me.hx * ca + me.hz * sa, hl = me.hz * ca + me.hx * sa;
      // a siren: over to the kerb and slow down, whichever way it is coming
      if (me.siren && speed > 3 && Math.hypot(me.x - c.x, me.z - c.z) < 50 && Math.abs(this.lat(c, me.x, me.z)) < 9) { want = sb * (KERB - c.w / 2); target = Math.min(target, c.vmax * 0.3); }
      const { gap, at } = rel > 3 ? closest(pvs, me) : { gap: 9, at: 0 };
      danger = gap < 0.4 && speed > 2;
      if (danger) {
        c.alert += dt;
        if (c.alert > c.reflex) {
          const px = me.x + me.vx * at, pz = me.z + me.vz * at, hitLat = this.lat(c, px, pz), ahead = along(me.x, me.z) > -1;
          if (c.dodgeT <= 0) {
            // away from where the player will be, if the road is wide enough there; otherwise the other side; otherwise the kerb
            const need = hw + c.w / 2 + 0.5, first = Math.sign(c.off - hitLat) || sb, fits = (s: number) => Math.abs(hitLat + s * need) <= room + 0.5 && !this.beside(c, hitLat + s * need, env, fx, fz);
            c.dodge = ca < 0.7 ? c.off : fits(first) ? hitLat + first * need : fits(-first) ? hitLat - first * need : clamp(c.off + first * 1.2, -room, room);
          }
          c.dodgeT = 0.7; if (ahead) c.brakeT = Math.max(c.brakeT, 0.45); this.honk(c, 'scared', env);
        }
      } else { c.alert = Math.max(0, c.alert - dt * 2); if (gap < 0.9 && at < 0.2 && rel > 9) this.honk(c, 'angry', env); }
      // the player's car standing or crawling in the lane
      const ov = me.vx * fx + me.vz * fz, going = c.pass > 0 && speed < 1;
      if (!going && follow(me.x, me.z, hw, hl, Math.max(0, ov), 3.4) && speed < 1) { held = 1; stopLat = this.lat(c, me.x, me.z); stopHalf = hw; }
      if (going) {
        const need = hw + c.w / 2 + 0.45, L = this.lat(c, me.x, me.z), w2 = L - sb * need, a = along(me.x, me.z);
        if (a > -(c.l / 2 + hl) - 1) { want = w2; c.pass = Math.max(c.pass, 0.3); target = Math.min(target, Math.abs(c.off - w2) > 0.7 ? 1.8 : 5.5); if (a - c.l / 2 - hl < 0.8 && Math.abs(c.off - L) < need - 0.3 && a > 0) target = 0; }
      }
    } else c.alert = 0;
    // --- a person in the lane
    if (env.foot) { const p = env.foot, still = follow(p.x, p.z, 0.35, 0.35, 0, 2.6); if (still) held = Math.max(held, 0.5); }
    // --- parked cars: round them, inside the road; ones left across the lane stop the traffic
    for (const g of env.parked) {
      if (Math.abs(g.x - c.x) > 24 || Math.abs(g.z - c.z) > 24) continue;
      const ca = Math.abs(Math.sin(g.yaw) * fx + Math.cos(g.yaw) * fz), sa = Math.sqrt(Math.max(0, 1 - ca * ca)), hw = g.hx * ca + g.hz * sa, hl = g.hz * ca + g.hx * sa, lat = this.lat(c, g.x, g.z), a = along(g.x, g.z), need = hw + c.w / 2 + 0.3;
      if (a < -(c.l / 2 + hl) || a > c.l / 2 + hl + 11) continue;
      if (ca > 0.97 && Math.sign(lat) === sb && Math.abs(lat) > Math.abs(base)) { const w2 = lat - sb * need; if (Math.abs(lat - want) < need && sb * w2 > -0.9) { want = w2; continue; } if (sb * w2 > -0.9) continue; }
      if (c.pass > 0) { if (Math.abs(lat - base) < need) { const w2 = lat - sb * (need + 0.1); if (Math.abs(w2) <= room + 0.6) { want = w2; c.pass = Math.max(c.pass, 0.3); target = Math.min(target, Math.abs(c.off - w2) > 0.7 ? 1.8 : 5.5); continue; } } }
      if (follow(g.x, g.z, hw, hl, 0, 3.4)) { held = 1; stopLat = lat; stopHalf = hw; }
    }
    // --- other traffic: the car ahead in the same lane, and anything crashed or stopped across it
    for (const o of this.cars) {
      if (o === c || Math.abs(o.x - c.x) > 26 || Math.abs(o.z - c.z) > 26) continue;
      const same = o.rd === c.rd && o.dir === c.dir, crashed = !!o.loose || o.dazed > 0 || Math.abs(o.turn) > 0.35; if (!same && !crashed) continue;
      if (crashed && c.ghost > 0) continue;
      const ca = Math.abs(o.fx * fx + o.fz * fz), sa = Math.sqrt(Math.max(0, 1 - ca * ca));
      if (follow(o.x, o.z, (o.w * ca + o.l * sa) / 2, (o.l * ca + o.w * sa) / 2, Math.max(0, o.v * (o.fx * fx + o.fz * fz)), 2.2) && crashed) held = Math.max(held, 0.4);
    }
    // --- held up: wait, honk, then go round if nothing is coming
    c.pass -= dt; c.ghost -= dt;
    if (held && c.v < 0.8) {
      c.stuck += dt; if (c.stuck > 1.6) this.honk(c, 'tap', env);
      if (held === 0.4 && c.stuck > 7) { c.ghost = 3; c.stuck = 0; } // two crashed cars waiting for each other
      if (held === 1 && c.stuck > 3.2) {
        const w2 = stopLat - sb * (stopHalf + c.w / 2 + 0.45);
        const clear = Math.abs(w2) <= room + 0.6 && !this.cars.some((o) => o !== c && o.rd === c.rd && o.dir !== c.dir && along(o.x, o.z) > -4 && along(o.x, o.z) < 34);
        if (clear) { c.pass = 2.5; c.stuck = 0; }
      }
    } else c.stuck = Math.max(0, c.stuck - dt * 2);
    // --- pedals
    if (c.brakeT > 0) { c.brakeT -= dt; target = 0; }
    if (c.dodgeT > 0) { c.dodgeT -= dt; want = c.dodge; }
    const hard = c.brakeT > 0 || danger; c.v = target < c.v ? Math.max(target, c.v - (hard ? 11 : 8.5) * dt) : Math.min(target, c.v + (c.heavy ? 1.6 : 2.8) * dt);
    if (Math.abs(c.turn) > 0.3) c.v = Math.min(c.v, 3);
    c.braking = c.v < v0 - 1.5 * dt || c.v < 0.2;
    // --- steering: across the road only as fast as the car is moving, quicker in a swerve
    const prev = c.off, rate = c.dodgeT > 0 ? 4.5 : c.pass > 0 ? 2.6 : 1.4, most = Math.min(c.dodgeT > 0 ? 5 : 2.4, 0.15 + Math.abs(c.v) * (c.dodgeT > 0 ? 0.6 : c.pass > 0 ? 1.1 : 0.45)); c.off += clamp((want - c.off) * Math.min(1, dt * rate), -most * dt, most * dt);
    const lv = (c.off - prev) / Math.max(dt, 1e-4);
    c.turn = Math.sign(c.turn) * Math.max(0, Math.abs(c.turn) - Math.abs(c.v) * dt * 0.5);
    c.s += c.v * c.dir * dt; if (c.s > c.len) c.s -= c.len; if (c.s < 0) c.s += c.len;
    this.rail(c);
    const aim = Math.atan2(fx * Math.max(c.v, 1) + (c.rd.h ? 0 : lv), fz * Math.max(c.v, 1) + (c.rd.h ? lv : 0)) + c.turn; c.yaw = wrap(aim);
    if (c.turn) { c.fx = Math.sin(c.yaw); c.fz = Math.cos(c.yaw); }
    const acc = (c.v - v0) / Math.max(dt, 1e-4), lean = -lv * (c.rd.h ? c.dir : -c.dir);
    this.springs(c, dt, clamp(-acc * 0.0058, -0.03, 0.065), clamp(lean * 0.016, -0.06, 0.06));
  }
  /** Is a parked car in the way at this lateral position over the next few metres? */
  private beside(c: TrafficCar, lat: number, env: Env, fx: number, fz: number) {
    return env.parked.some((g) => { const a = (g.x - c.x) * fx + (g.z - c.z) * fz; return a > -c.l && a < 14 && Math.abs(this.lat(c, g.x, g.z) - lat) < g.hx + c.w / 2; });
  }
}
