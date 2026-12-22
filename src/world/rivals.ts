// Rival drivers for the Grand Prix: computer-controlled cars that race the same lap on a racing line with rounded
// corners. Each brakes for corners (a speed profile from the line's curvature), slows or changes lane behind traffic
// and the player, and is drawn as a vehicle with a name tag. They are not physics bodies; the player bumps them as
// obstacles, like traffic.
import * as THREE from 'three';
import { fitWheels } from './wheels';
import { SPECS, type Kind } from './vehicle';

export type Mover = { x: number; z: number; fx: number; fz: number; w: number; l: number; v?: number };

/** The racing line: the lap's corners rounded off, resampled every metre, with a cornering speed limit per metre. */
export class RacePath {
  xs: number[] = []; zs: number[] = []; lim: number[] = []; L = 0;
  constructor(corners: [number, number][], round = 11, aLat = 6.5) {
    const raw: [number, number][] = [corners[0]];
    for (let i = 1; i < corners.length - 1; i++) {
      const [ax, az] = corners[i - 1], [px, pz] = corners[i], [bx, bz] = corners[i + 1];
      const la = Math.hypot(ax - px, az - pz), lb = Math.hypot(bx - px, bz - pz), r = Math.min(round, la / 2, lb / 2);
      const p1: [number, number] = [px + ((ax - px) / la) * r, pz + ((az - pz) / la) * r], p2: [number, number] = [px + ((bx - px) / lb) * r, pz + ((bz - pz) / lb) * r];
      raw.push(p1); for (let k = 1; k < 12; k++) { const t = k / 12, u = 1 - t; raw.push([u * u * p1[0] + 2 * u * t * px + t * t * p2[0], u * u * p1[1] + 2 * u * t * pz + t * t * p2[1]]); } raw.push(p2);
    }
    raw.push(corners[corners.length - 1]);
    // resample every metre along the polyline
    let carry = 0; this.xs.push(raw[0][0]); this.zs.push(raw[0][1]);
    for (let i = 1; i < raw.length; i++) {
      const [ax, az] = raw[i - 1], [bx, bz] = raw[i], seg = Math.hypot(bx - ax, bz - az); let d = 1 - carry;
      while (d <= seg) { this.xs.push(ax + ((bx - ax) * d) / seg); this.zs.push(az + ((bz - az) * d) / seg); d += 1; }
      carry = seg - (d - 1);
    }
    this.L = this.xs.length - 1;
    // cornering limit from the heading change over ±2 m: v = sqrt(aLat · R)
    for (let i = 0; i <= this.L; i++) {
      const a = Math.max(0, i - 2), b = Math.min(this.L, i + 2), c = Math.min(this.L, Math.max(1, i));
      const h1 = Math.atan2(this.xs[c] - this.xs[a], this.zs[c] - this.zs[a]), h2 = Math.atan2(this.xs[b] - this.xs[c - 1 < 0 ? 0 : c - 1], this.zs[b] - this.zs[c - 1 < 0 ? 0 : c - 1]);
      let dh = Math.abs(Math.atan2(Math.sin(h2 - h1), Math.cos(h2 - h1))); dh = Math.max(dh, 1e-4);
      const R = Math.max(1, (b - a) / 2 / dh); this.lim.push(Math.min(60, Math.sqrt(aLat * R)));
    }
  }
  /** Position and heading (unit tangent) at distance s along the line. */
  at(s: number) {
    const c = THREE.MathUtils.clamp(s, 0, this.L - 1e-3), i = Math.floor(c), k = c - i, j = Math.min(this.L, i + 1);
    const x = this.xs[i] + (this.xs[j] - this.xs[i]) * k, z = this.zs[i] + (this.zs[j] - this.zs[i]) * k;
    const a = Math.max(0, i - 1), b = Math.min(this.L, i + 2), tl = Math.hypot(this.xs[b] - this.xs[a], this.zs[b] - this.zs[a]) || 1;
    return { x, z, tx: (this.xs[b] - this.xs[a]) / tl, tz: (this.zs[b] - this.zs[a]) / tl };
  }
  /** Distance along the line nearest to (x, z), searching near `hint` when given. */
  nearest(x: number, z: number, hint = -1, span = 40) {
    const a = hint < 0 ? 0 : Math.max(0, Math.floor(hint - span)), b = hint < 0 ? this.L : Math.min(this.L, Math.ceil(hint + span));
    let best = a, bd = 1e9; for (let i = a; i <= b; i++) { const d = (this.xs[i] - x) ** 2 + (this.zs[i] - z) ** 2; if (d < bd) { bd = d; best = i; } }
    return best;
  }
}

function nameTag(name: string, color: string): THREE.Sprite {
  const c = document.createElement('canvas'); c.width = 512; c.height = 96; const g = c.getContext('2d')!;
  g.fillStyle = 'rgba(14,23,38,.86)'; g.beginPath(); g.roundRect(4, 8, 504, 80, 18); g.fill(); g.fillStyle = color; g.fillRect(4, 8, 14, 80);
  g.fillStyle = '#ffffff'; g.font = '700 46px system-ui, sans-serif'; g.textBaseline = 'middle'; g.fillText(name, 34, 50);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false, fog: false })); s.scale.set(2.1, 0.39, 1); s.renderOrder = 6; return s;
}

export type RivalSpec = { name: string; kind: Kind; pace: number; grip: number; color: string };
/** The field: pace scales the car's top speed, grip its cornering. Tuned so a clean lap in the sports car wins. */
export const RIVALS: RivalSpec[] = [
  { name: 'Nadia Volkova', kind: 'sports', pace: 0.8, grip: 0.96, color: '#ff6f61' },
  { name: 'Marco Ruiz', kind: 'police', pace: 0.86, grip: 0.92, color: '#56b4e9' },
  { name: 'Sam Okafor', kind: 'taxi', pace: 0.9, grip: 0.88, color: '#ffc531' },
];

export class Rival {
  s = 0; v = 0; off = 0; offTarget = 0; finished = -1; private prof: number[] = []; private acc: number; private vmax: number; w: number; l: number;
  x = 0; z = 0; yaw = 0; fx = 0; fz = 1;
  mesh: THREE.Mesh | null; tag: THREE.Sprite;
  constructor(public spec: RivalSpec, private path: RacePath, scene: THREE.Scene, src: { geo: THREE.BufferGeometry; mat: THREE.Material } | null) {
    const sp = SPECS[spec.kind]; this.vmax = sp.vmax * spec.pace; this.acc = sp.acc; this.w = sp.w; this.l = sp.l;
    // speed profile: the cornering limit (scaled by grip), capped at top speed, with braking distance before each corner
    const p = path.lim.map((v) => Math.min(this.vmax, v * spec.grip)), DEC = 8.5;
    for (let i = p.length - 2; i >= 0; i--) p[i] = Math.min(p[i], Math.sqrt(p[i + 1] ** 2 + 2 * DEC));
    this.prof = p;
    this.mesh = src ? new THREE.Mesh(src.geo, src.mat) : null; if (this.mesh) { this.mesh.castShadow = true; this.mesh.visible = false; scene.add(this.mesh); fitWheels(this.mesh, spec.kind); }
    this.tag = nameTag(spec.name, spec.color); this.tag.visible = false; scene.add(this.tag);
  }
  reset(s: number, off: number) { this.s = s; this.v = 0; this.off = this.offTarget = off; this.finished = -1; this.pose(); this.show(true); }
  show(on: boolean) { if (this.mesh) this.mesh.visible = on; this.tag.visible = on; }
  /** One step: follow the speed profile, but hold back or change lane behind slower traffic. */
  step(dt: number, t: number, finishS: number, others: Mover[]) {
    if (this.finished >= 0) { this.v = Math.max(0, this.v - 6 * dt); this.s += this.v * dt; this.pose(); return; }
    let target = this.prof[Math.min(this.prof.length - 1, Math.max(0, Math.floor(this.s)))];
    const ahead = (lat: number) => { let near = 1e9, sp = 0; for (const o of others) { const dx = o.x - this.x, dz = o.z - this.z, a = dx * this.fx + dz * this.fz, side = dx * -this.fz + dz * this.fx; if (a > 0 && a < 11 + o.l / 2 && Math.abs(side - lat) < (o.w + this.w) / 2 + 0.35 && a < near) { near = a; sp = o.v ?? 0; } } return { near, sp }; };
    const block = ahead(0);
    if (block.near < 1e9) {
      const other = this.offTarget > 0 ? -1.7 : 1.7, clear = ahead(other - this.off).near > 16;
      if (clear && Math.abs(this.offTarget - other) > 0.1) this.offTarget = other;
      else target = Math.min(target, Math.max(0, block.sp - 0.5) + Math.max(0, block.near - 6) * 0.6);
    }
    if (this.v < target) this.v += this.acc * Math.max(0.15, 1 - this.v / this.vmax) * dt; else this.v = Math.max(target, this.v - 9 * dt);
    this.s += this.v * dt; this.off += THREE.MathUtils.clamp(this.offTarget - this.off, -1.6 * dt, 1.6 * dt);
    if (this.s >= finishS) this.finished = t;
    this.pose();
  }
  /** Run the rest of the lap without traffic (to rank a field the player has already beaten home). */
  fastForward(t0: number, finishS: number) {
    const keep = [this.s, this.v, this.off, this.offTarget]; let t = t0;
    while (this.finished < 0 && t < t0 + 300) { t += 0.05; this.step(0.05, t, finishS, []); }
    const done = this.finished; [this.s, this.v, this.off, this.offTarget] = keep; this.finished = -1; this.pose(); return done;
  }
  private pose() {
    const p = this.path.at(this.s); this.fx = p.tx; this.fz = p.tz; this.yaw = Math.atan2(p.tx, p.tz);
    this.x = p.x - p.tz * this.off; this.z = p.z + p.tx * this.off;
    if (this.mesh) { this.mesh.position.set(this.x, 0, this.z); this.mesh.rotation.set(0, this.yaw, 0); }
    this.tag.position.set(this.x, SPECS[this.spec.kind].h + 1.1, this.z);
  }
  dispose() { this.mesh?.removeFromParent(); this.tag.material.map?.dispose(); this.tag.material.dispose(); this.tag.removeFromParent(); }
}
