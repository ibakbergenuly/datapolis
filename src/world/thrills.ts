// Driving thrills: combo scoring, near-misses, nitro, and the particles that sell them (sparks, tyre smoke, flame).
// The scoring follows the classic arcade pattern (e.g. Burnout, Project Gotham's "kudos"): stunts add points to a
// running chain with a multiplier; keep stunting before the chain timer runs out to grow it; crash and you lose the
// chain; let the timer run out and it is banked (as cash and nitro).
import * as THREE from 'three';

type Mover = { x: number; z: number; fx: number; fz: number; w: number; l: number; v: number };
type CarLike = { pos: THREE.Vector3; yaw: number; v: number; hx: number; hz: number; drifting: boolean; yawRate: number; boosting: boolean; flying: boolean; spec: { vmax: number } };
export type ChainEvent = { kind: 'drift' | 'near' | 'air' | 'speed'; pts: number; label: string };
export type Bank = { pts: number; mult: number; total: number; events: number; cash: number; nitro: number };

export class Thrills {
  /** Nitro tank, 0..1. */
  nitro = 0.5;
  chain = 0; mult = 1; timer = 0; events = 0; driftRun = 0; lastLabel = ''; labelT = 0; wrecked = 0;
  onBank: ((b: Bank) => void) | null = null; onEvent: ((e: ChainEvent) => void) | null = null; onWreck: ((lost: number) => void) | null = null;
  private passes = new Map<number, { min: number; v: number }>();
  static WINDOW = 3.2;
  /** A stunt: add points (times the multiplier) and restart the chain timer. Near-misses and air grow the multiplier. */
  add(e: ChainEvent, grow = true) {
    this.chain += e.pts; this.timer = Thrills.WINDOW; this.events++; if (grow) this.mult = Math.min(8, this.mult + 1);
    this.lastLabel = e.label; this.labelT = 1.2; this.onEvent?.(e);
  }
  update(dt: number, car: CarLike | null, traffic: Mover[], hit: number, boostHeld: boolean) {
    this.labelT -= dt; this.wrecked = Math.max(0, this.wrecked - dt);
    if (!car) { if (this.chain) this.bank(); this.passes.clear(); return false; }
    // nitro: drains while boosting, trickles back otherwise
    const boosting = boostHeld && this.nitro > 0.01 && !car.flying;
    this.nitro = THREE.MathUtils.clamp(this.nitro + (boosting ? -0.32 : 0.012) * dt, 0, 1);
    // a crash ends the chain with nothing banked
    if (hit > 4) { if (this.chain > 0) { const lost = Math.round(this.chain * this.mult); this.chain = 0; this.mult = 1; this.timer = 0; this.events = 0; this.wrecked = 1.4; this.onWreck?.(lost); } this.passes.clear(); this.driftRun = 0; return boosting; }
    // drifting: points for speed × turn rate, continuously, while the tail is out
    if (car.drifting && Math.abs(car.v) > 7) {
      const p = Math.abs(car.v) * Math.abs(car.yawRate) * dt * 14; this.driftRun += p; this.chain += p; this.timer = Thrills.WINDOW;
      if (this.driftRun > 300 && this.driftRun - p <= 300) this.add({ kind: 'drift', pts: 0, label: 'Big drift!' });
      this.lastLabel = 'Drift'; this.labelT = 0.4;
    } else if (this.driftRun > 0) { if (this.driftRun > 60) { this.events++; this.mult = Math.min(8, this.mult + 1); } this.driftRun = 0; }
    // near-misses: pass close to traffic at speed without touching (clearance between the bodies under 1.3 m)
    const fx = Math.sin(car.yaw), fz = Math.cos(car.yaw);
    traffic.forEach((o, i) => {
      const dx = o.x - car.pos.x, dz = o.z - car.pos.z, d = Math.hypot(dx, dz);
      const st = this.passes.get(i);
      if (d < 9) {
        // clearance: centre distance across our direction, minus both half-widths (side by side is what counts)
        const lat = Math.abs(dx * fz - dz * fx), along = Math.abs(dx * fx + dz * fz), clear = along < car.hz + o.l / 2 ? lat - car.hx - o.w / 2 : 99;
        const rel = Math.hypot(car.v * fx - o.v * o.fx, car.v * fz - o.v * o.fz);
        if (!st) this.passes.set(i, { min: clear, v: rel }); else { st.min = Math.min(st.min, clear); st.v = Math.max(st.v, rel); }
      } else if (st) {
        this.passes.delete(i);
        if (st.min > 0.05 && st.min < 1.3 && st.v > 11) { const pts = Math.round(150 + (1.3 - st.min) * 300 + (st.v - 11) * 15); this.add({ kind: 'near', pts, label: st.min < 0.5 ? 'Razor near-miss!' : 'Near miss' }); }
      }
    });
    if (this.passes.size > 40) this.passes.clear();
    // the chain banks once the timer runs out
    if (this.chain > 0 && !car.drifting) { this.timer -= dt; if (this.timer <= 0) this.bank(); }
    return boosting;
  }
  private bank() {
    const total = Math.round(this.chain * this.mult);
    if (total >= 50) { const cash = Math.round(total / 40), nitro = Math.min(1 - this.nitro, total / 3000); this.nitro += nitro; this.onBank?.({ pts: Math.round(this.chain), mult: this.mult, total, events: this.events, cash, nitro }); }
    this.chain = 0; this.mult = 1; this.timer = 0; this.events = 0; this.driftRun = 0;
  }
}

/** One pool of particles in a single draw call: sparks and nitro flame glow (additive); tyre smoke is drawn by a
 *  second pool with normal blending. Each particle: position, velocity, life, size, colour, alpha. */
export class Particles {
  points: THREE.Points; private n: number; private pos: Float32Array; private col: Float32Array; private size: Float32Array;
  private vel: Float32Array; private life: Float32Array; private age: Float32Array; private grow: Float32Array; private grav: Float32Array; private size0: Float32Array; private a0: Float32Array; private next = 0;
  constructor(scene: THREE.Scene, n: number, additive: boolean) {
    this.n = n; this.pos = new Float32Array(n * 3); this.col = new Float32Array(n * 4); this.size = new Float32Array(n);
    this.vel = new Float32Array(n * 3); this.life = new Float32Array(n); this.age = new Float32Array(n).fill(1e9); this.grow = new Float32Array(n); this.grav = new Float32Array(n); this.size0 = new Float32Array(n); this.a0 = new Float32Array(n);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); g.setAttribute('aCol', new THREE.BufferAttribute(this.col, 4)); g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 600 } }, transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      vertexShader: 'uniform float uScale; attribute vec4 aCol; attribute float aSize; varying vec4 vCol; void main() { vCol = aCol; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = aSize * uScale / max(0.1, -mv.z); gl_Position = projectionMatrix * mv; }',
      fragmentShader: 'varying vec4 vCol; void main() { vec2 d = gl_PointCoord - 0.5; float r = length(d) * 2.0; if (r > 1.0) discard; gl_FragColor = vec4(vCol.rgb, vCol.a * (1.0 - r * r)); }',
    });
    this.points = new THREE.Points(g, mat); this.points.frustumCulled = false; this.points.renderOrder = 3; scene.add(this.points);
  }
  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, c: THREE.Color, alpha: number, grow = 0, grav = 0) {
    const i = this.next; this.next = (this.next + 1) % this.n;
    this.pos.set([x, y, z], i * 3); this.vel.set([vx, vy, vz], i * 3); this.life[i] = life; this.age[i] = 0; this.size0[i] = size; this.grow[i] = grow; this.grav[i] = grav; this.a0[i] = alpha;
    this.col.set([c.r, c.g, c.b, alpha], i * 4);
  }
  update(dt: number) {
    for (let i = 0; i < this.n; i++) {
      if (this.age[i] >= this.life[i]) { this.size[i] = 0; continue; }
      this.age[i] += dt; const k = this.age[i] / this.life[i];
      this.vel[i * 3 + 1] -= this.grav[i] * dt; const drag = Math.exp(-dt * 1.5);
      for (let a = 0; a < 3; a++) { this.vel[i * 3 + a] *= a === 1 ? 1 : drag; this.pos[i * 3 + a] += this.vel[i * 3 + a] * dt; }
      if (this.pos[i * 3 + 1] < 0.05) { this.pos[i * 3 + 1] = 0.05; this.vel[i * 3 + 1] *= -0.35; }
      this.size[i] = this.size0[i] * (1 + this.grow[i] * k); this.col[i * 4 + 3] = this.a0[i] * (1 - k);
    }
    const g = this.points.geometry; (g.attributes.position as THREE.BufferAttribute).needsUpdate = true; (g.attributes.aCol as THREE.BufferAttribute).needsUpdate = true; (g.attributes.aSize as THREE.BufferAttribute).needsUpdate = true;
  }
}
