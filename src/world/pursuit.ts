// Chases and heat: the open world pushing back, with no weapons.
//  - Patrol (in a police car, T): dispatch sends you after a fraud suspect fleeing the Stock Exchange. The suspect
//    drives the street graph and chooses at each junction with hidden habits (a categorical distribution over
//    straight / left / right). The HUD learns those habits from the turns you see, with Laplace's rule of
//    succession (add one to every count), and points at the likeliest next turn so you can cut the corner. Stay
//    close to box them in. The result compares your learned model with the truth, and its predictions with always
//    guessing "straight".
//  - Heat: speed cameras compare your speed with the traffic they normally see. More than three standard deviations
//    above the mean is flagged (a z-score, the simplest anomaly detector): a fine and heat. At three heat, traffic
//    police come after you. They pull you over if they stay close; lose them and the heat cools.
import * as THREE from 'three';
import { fitWheels } from './wheels';
import { RacePath, type Mover } from './rivals';
import { SPECS, type Kind } from './vehicle';
import { ROAD_W } from './layout';
import type { RoadGraph, Pt } from './roadgraph';

const LANE = -1.6; // traffic keeps left
export type Turn = 0 | 1 | 2; // straight, left, right
export const TURNS = ['straight', 'left', 'right'] as const;

/** A computer-driven car that follows a route of points on the road graph, which can be replaced as it goes. */
export class RoadDriver {
  path!: RacePath; s = 0; v = 0; x = 0; z = 0; yaw = 0; vyaw = 0; private seen = false; fx = 0; fz = 1; w: number; l: number; vmax: number; acc: number;
  private prof: number[] = []; mesh: THREE.Mesh | null; braking = false; lights: THREE.Mesh | null = null;
  constructor(public kind: Kind, scene: THREE.Scene, src: { geo: THREE.BufferGeometry; mat: THREE.Material } | null, private pace = 1, private grip = 1, flasher = false) {
    const sp = SPECS[kind]; this.vmax = sp.vmax * pace; this.acc = sp.acc; this.w = sp.w; this.l = sp.l;
    this.mesh = src ? new THREE.Mesh(src.geo, src.mat) : null; if (this.mesh) { this.mesh.castShadow = true; scene.add(this.mesh); fitWheels(this.mesh, kind); }
    if (flasher) { this.lights = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.18, 0.3), new THREE.MeshBasicMaterial({ color: 0x2b6cff })); scene.add(this.lights); }
  }
  /** Drive this route from where the car is now (pts[0] should be at or near the car). */
  setRoute(pts: Pt[]) {
    const clean: Pt[] = [pts[0]]; for (const p of pts.slice(1)) { const q = clean[clean.length - 1]; if (Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.5) clean.push(p); }
    if (clean.length < 2) clean.push([clean[0][0] + this.fx * 2, clean[0][1] + this.fz * 2]);
    this.path = new RacePath(clean, 8, 6.5 * this.grip); this.s = 0;
    const p = this.path.lim.map((v) => Math.min(this.vmax, v)), DEC = 8.5;
    p[p.length - 1] = Math.min(p[p.length - 1], 4); // slow towards the end of a route that is about to be replaced
    for (let i = p.length - 2; i >= 0; i--) p[i] = Math.min(p[i], Math.sqrt(p[i + 1] ** 2 + 2 * DEC));
    this.prof = p; this.pose();
  }
  get left() { return this.path ? this.path.L - this.s : 0; }
  /** The point on the road's centre line beside the car (routes are planned on centre lines). */
  centre(): Pt { return [this.x + this.fz * LANE, this.z - this.fx * LANE]; }
  /** Would this route start by doubling back? Then brake first and turn round slowly. */
  reverses(pts: Pt[]) { const o = this.centre(); for (const p of pts) { const dx = p[0] - o[0], dz = p[1] - o[1], l = Math.hypot(dx, dz); if (l > 2) return (dx * this.fx + dz * this.fz) / l < -0.3; } return false; }
  step(dt: number, others: Mover[], cap = Infinity) {
    if (!this.path) return;
    // the body swings round to the path's heading (instant on a straight, a visible turn when reversing)
    let dy = this.yaw - this.vyaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); this.vyaw = this.seen ? this.vyaw + THREE.MathUtils.clamp(dy, -3 * dt, 3 * dt) : this.yaw; this.seen = true;
    let target = Math.min(cap, this.prof[Math.min(this.prof.length - 1, Math.max(0, Math.floor(this.s)))]);
    // hold back behind anything in the lane ahead (traffic, the player)
    for (const o of others) { const dx = o.x - this.x, dz = o.z - this.z, a = dx * this.fx + dz * this.fz, side = dx * -this.fz + dz * this.fx; if (a > 0 && a < 12 + o.l / 2 && Math.abs(side) < (o.w + this.w) / 2 + 0.3) target = Math.min(target, Math.max(0, (o.v ?? 0) - 0.5) + Math.max(0, a - 6) * 0.7); }
    if (this.v < target) this.v += this.acc * Math.max(0.15, 1 - this.v / this.vmax) * dt; else this.v = Math.max(target, this.v - 10 * dt);
    this.s = Math.min(this.path.L, this.s + this.v * dt); this.pose();
  }
  private pose() {
    const p = this.path.at(this.s); this.fx = p.tx; this.fz = p.tz; this.yaw = Math.atan2(p.tx, p.tz);
    this.x = p.x - p.tz * LANE; this.z = p.z + p.tx * LANE;
    const vy = this.seen ? this.vyaw : this.yaw;
    if (this.mesh) { this.mesh.position.set(this.x, 0, this.z); this.mesh.rotation.set(0, vy, 0); }
    if (this.lights) { this.lights.position.set(this.x, SPECS[this.kind].h + 0.12, this.z); this.lights.rotation.y = vy; const on = Math.floor(performance.now() / 160) % 2; (this.lights.material as THREE.MeshBasicMaterial).color.setHex(on ? 0x2b6cff : 0xff3344); }
  }
  /** Circles along the body, for the player's collision test. */
  circles() { const e = this.l / 2 - this.w / 2; return [-1, 0, 1].map((k) => ({ x: this.x + this.fx * e * k, z: this.z + this.fz * e * k, r: this.w / 2 })); }
  mover(): Mover { return { x: this.x, z: this.z, fx: this.fx, fz: this.fz, w: this.w, l: this.l, v: this.v }; }
  dispose() { this.mesh?.removeFromParent(); this.lights?.removeFromParent(); }
}

/** The suspects: hidden turning habits (straight, left, right), each a categorical distribution. */
export const SUSPECTS = [
  { name: 'The Lefty', p: [0.25, 0.6, 0.15] }, { name: 'Straight Shooter', p: [0.7, 0.15, 0.15] },
  { name: 'Right Hook', p: [0.2, 0.15, 0.65] }, { name: 'Coin Flipper', p: [0.34, 0.33, 0.33] },
];
type Car = { view: THREE.Vector3; viewYaw: number; v: number; kind: string; siren?: boolean };
export type ChaseResult = { caught: boolean; time: number; suspect: string; truth: number[]; counts: number[]; predicted: number; correct: number; straightRight: number; paid: number };
export interface PursuitHost {
  scene: THREE.Scene; graph: RoadGraph; traffic(): Mover[];
  src(kind: Kind): { geo: THREE.BufferGeometry; mat: THREE.Material } | null;
  sfx: { ping(): void; collect(): void; fanfare(): void; click(): void; flash(): void };
}

export class Pursuit {
  /* ---------- patrol and the chase ---------- */
  patrol = false; phase: 'idle' | 'dispatch' | 'chase' = 'idle'; dispatchT = 0; t = 0; meter = 0; engaged = false; lost = 0; message = '';
  suspect: RoadDriver | null = null; who = SUSPECTS[0]; counts = [0, 0, 0]; predicted = 0; correct = 0; straightRight = 0;
  /** The junction ahead and the turn the model expects there (for the minimap arrow). */
  next: { at: Pt; turn: Turn; dir: Pt } | null = null;
  private plan: number[] = []; private prevNode = -1; private passed = 0;
  /** GPS to the suspect while they are far off. */
  gps: Pt[] = []; dist = 0; private gpsT = 0;
  onChase: ((r: ChaseResult) => void) | null = null;
  /* ---------- heat ---------- */
  heat = 0; heatT = 0; cops: RoadDriver[] = []; copNear = 0; copLost = 0; private copRouteT = 0;
  cameras: { x: number; z: number; yaw: number; mean: number; sd: number; cool: number; mesh: THREE.Group }[] = [];
  onCamera: ((c: { kmh: number; mean: number; sd: number; z: number; fine: number; heat: number }) => void) | null = null;
  onPulled: ((fine: number) => void) | null = null;
  private rnd: () => number;
  constructor(private host: PursuitHost, seed = 5) {
    let s = seed >>> 0; this.rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
    this.buildCameras();
  }

  /* ---------- graph helpers ---------- */
  private G() { return this.host.graph; }
  private nodeNear(x: number, z: number) { let b = 0, bd = 1e9; this.G().nodes.forEach(([nx, nz], i) => { const d = (nx - x) ** 2 + (nz - z) ** 2; if (d < bd) { bd = d; b = i; } }); return b; }
  /** The exits from node b when arriving from node a, sorted as straight / left / right (a dead end allows a U-turn). */
  options(a: number, b: number): { node: number; turn: Turn }[] {
    const G = this.G(), [ax, az] = G.nodes[a], [bx, bz] = G.nodes[b], hl = Math.hypot(bx - ax, bz - az) || 1, fx = (bx - ax) / hl, fz = (bz - az) / hl;
    const out = G.adj[b].filter(([j]) => j !== a).map(([j]) => {
      const [cx, cz] = G.nodes[j], l = Math.hypot(cx - bx, cz - bz) || 1, nx = (cx - bx) / l, nz = (cz - bz) / l;
      const turn: Turn = nx * fx + nz * fz > 0.7 ? 0 : nx * fz - nz * fx > 0 ? 1 : 2; // left of (fx, fz) is (fz, -fx)
      return { node: j, turn };
    });
    return out.length ? out : [{ node: a, turn: 0 }];
  }
  private sample(a: number, b: number) {
    const opts = this.options(a, b), w = opts.map((o) => this.who.p[o.turn]), sum = w.reduce((x, y) => x + y, 0);
    let r = this.rnd() * sum; for (let i = 0; i < opts.length; i++) { r -= w[i]; if (r <= 0) return opts[i]; } return opts[opts.length - 1];
  }
  /** The model's guess: the most likely available turn under add-one counts. */
  guess(a: number, b: number): Turn { const opts = this.options(a, b); let best = opts[0].turn, bp = -1; for (const o of opts) { const p = this.counts[o.turn] + 1; if (p > bp) { bp = p; best = o.turn; } } return best; }

  /* ---------- patrol ---------- */
  togglePatrol(car: Car | null) {
    if (this.patrol) { this.endChase(false, 'Off patrol.'); this.patrol = false; return false; }
    if (!car || car.kind !== 'police') return false;
    this.patrol = true; this.phase = 'dispatch'; this.dispatchT = 4 + this.rnd() * 4; this.host.sfx.click(); return true;
  }
  private startChase() {
    const G = this.G(); this.who = SUSPECTS[Math.floor(this.rnd() * SUSPECTS.length)];
    // from the Stock Exchange's door: Exchange Street (z = -116), heading west or east
    const a = this.nodeNear(-60, -116), b = this.nodeNear(this.rnd() < 0.5 ? -120 : 0, -116);
    const d = new RoadDriver('coupe', this.host.scene, this.host.src('coupe'), 0.92, 1.05);
    this.suspect?.dispose(); this.suspect = d; this.prevNode = a; this.plan = [b];
    for (let i = 0; i < 3; i++) this.extend();
    const [ax, az] = G.nodes[a]; d.setRoute([[ax, az], ...this.plan.map((n) => G.nodes[n])]); d.v = 8;
    this.counts = [0, 0, 0]; this.predicted = 0; this.correct = 0; this.straightRight = 0; this.passed = 0;
    this.phase = 'chase'; this.t = 0; this.meter = 0; this.engaged = false; this.lost = 0; this.host.sfx.ping();
    this.message = `Dispatch: fraud suspect fleeing the Stock Exchange in a white coupé. Known as “${this.who.name}”.`;
  }
  /** Plan one more junction ahead (the suspect's decision is made now, but hidden). */
  private extend() { const n = this.plan.length, a = n >= 2 ? this.plan[n - 2] : this.prevNode, b = this.plan[n - 1]; this.plan.push(this.sample(a, b).node); }
  private endChase(caught: boolean, msg = '') {
    if (this.phase === 'chase' && this.suspect) {
      const paid = caught ? 200 + Math.max(0, Math.round(180 - this.t)) : 0;
      this.onChase?.({ caught, time: this.t, suspect: this.who.name, truth: this.who.p.slice(), counts: this.counts.slice(), predicted: this.predicted, correct: this.correct, straightRight: this.straightRight, paid });
    }
    this.suspect?.dispose(); this.suspect = null; this.next = null; this.gps = []; this.phase = this.patrol ? 'dispatch' : 'idle'; this.dispatchT = 25 + this.rnd() * 20;
    if (msg) this.message = msg;
  }
  stopAll(msg = '') { if (this.patrol || this.phase === 'chase') { this.endChase(false, msg); this.patrol = false; this.phase = 'idle'; } }

  /* ---------- speed cameras ---------- */
  private buildCameras() {
    // on long straights, by the kerb; each has seen traffic at about 31 km/h (traffic drives 25-38 km/h)
    const spots: [number, number, boolean][] = [[-200, 0, true], [120, 50, true], [-260, -116, true], [100, -176, true], [0, -150, false], [-120, 110, false], [200, -20, false], [-240, 20, false]];
    for (const [x, z, h] of spots) {
      const g = new THREE.Group(), dark = new THREE.MeshStandardMaterial({ color: 0x2a3140, roughness: 0.5 });
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 3.6, 8), dark); pole.position.y = 1.8; g.add(pole);
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.6, 0.7), new THREE.MeshStandardMaterial({ color: 0xffc531, roughness: 0.4 })); box.position.set(0, 3.5, 0); g.add(box);
      const lens = new THREE.Mesh(new THREE.CircleGeometry(0.16, 16), new THREE.MeshBasicMaterial({ color: 0x111111 })); lens.position.set(0, 3.5, 0.36); g.add(lens); g.userData.lens = lens;
      const off = ROAD_W / 2 + 0.8; g.position.set(h ? x : x + off, 0.14, h ? z + off : z); g.rotation.y = h ? Math.PI : -Math.PI / 2;
      this.host.scene.add(g); this.cameras.push({ x, z, yaw: g.rotation.y, mean: 31.5, sd: 3.8, cool: 0, mesh: g });
    }
  }

  /* ---------- every frame ---------- */
  update(dt: number, car: Car | null, player: THREE.Vector3) {
    const traffic = this.host.traffic();
    // patrol and chase
    if (this.patrol && (!car || car.kind !== 'police')) { this.stopAll('You left the patrol car, so the patrol ended.'); }
    if (this.patrol && this.phase === 'dispatch') { this.dispatchT -= dt; if (this.dispatchT <= 0) this.startChase(); }
    if (this.phase === 'chase' && this.suspect && car) this.stepChase(dt, car, traffic);
    // cameras and heat
    if (car && !(car.siren && /police|ambulance|fire/.test(car.kind))) {
      const kmh = Math.abs(car.v) * 3.6;
      for (const c of this.cameras) {
        c.cool -= dt; const lens = c.mesh.userData.lens as THREE.Mesh; (lens.material as THREE.MeshBasicMaterial).color.setHex(c.cool > 0.85 ? 0xffffff : 0x111111);
        if (c.cool > 0 || Math.hypot(car.view.x - c.x, car.view.z - c.z) > 7) continue;
        const z = (kmh - c.mean) / c.sd;
        if (z > 3) {
          const add = z > 8 ? 2 : 1, fine = Math.round(10 + (kmh - (c.mean + 3 * c.sd)) * 1.5);
          this.heat = Math.min(5, this.heat + add); this.heatT = 0; c.cool = 1; this.host.sfx.flash();
          this.onCamera?.({ kmh, mean: c.mean, sd: c.sd, z, fine, heat: this.heat });
        } else c.cool = 0.3;
      }
    } else for (const c of this.cameras) { c.cool -= dt; ((c.mesh.userData.lens as THREE.Mesh).material as THREE.MeshBasicMaterial).color.setHex(0x111111); }
    this.stepHeat(dt, car, player, traffic);
  }
  private stepChase(dt: number, car: Car, traffic: Mover[]) {
    const s = this.suspect!, G = this.G(); this.t += dt;
    const d = Math.hypot(s.x - car.view.x, s.z - car.view.z);
    if (d < 70) this.engaged = true; this.dist = d;
    this.gpsT -= dt; if (this.gpsT <= 0) { this.gpsT = 1; this.gps = d > 45 ? [[car.view.x, car.view.z], ...G.route([car.view.x, car.view.z], s.centre()).pts] : []; }
    // boxed in: close behind or alongside, the suspect has to slow down; the meter fills
    if (d < 9) this.meter = Math.min(1, this.meter + dt / 2.5); else this.meter = Math.max(0, this.meter - dt / 6);
    s.step(dt, traffic.filter((o) => Math.abs(o.x - s.x) < 30 && Math.abs(o.z - s.z) < 30), this.meter > 0.05 ? s.vmax * (1 - 0.55 * this.meter) : Infinity);
    // passing a junction: record the turn the suspect took, score the model's guess, and plan another junction
    const target = G.nodes[this.plan[0]];
    if (Math.hypot(s.x - target[0], s.z - target[1]) < 6 && this.plan.length >= 2) {
      const a = this.prevNode, b = this.plan[0], c = this.plan[1], opts = this.options(a, b), took = opts.find((o) => o.node === c)?.turn ?? 0;
      if (opts.length > 1) {
        const g = this.guess(a, b); this.predicted++; if (g === took) this.correct++;
        if (opts.some((o) => o.turn === 0) && took === 0) this.straightRight++;
        else if (!opts.some((o) => o.turn === 0) && took === opts[0].turn) this.straightRight++;
        this.counts[took]++;
      }
      this.prevNode = b; this.plan.shift(); this.extend(); this.passed++;
      s.setRoute([s.centre(), ...this.plan.map((n) => G.nodes[n])]);
    }
    // the junction ahead and the model's bet there
    if (this.plan.length >= 2) {
      const a = this.prevNode, b = this.plan[0], opts = this.options(a, b), g = this.guess(a, b), pick = opts.find((o) => o.turn === g) ?? opts[0];
      const [bx, bz] = G.nodes[b], [cx, cz] = G.nodes[pick.node], l = Math.hypot(cx - bx, cz - bz) || 1;
      this.next = opts.length > 1 ? { at: [bx, bz], turn: g, dir: [(cx - bx) / l, (cz - bz) / l] } : null;
    }
    if (this.meter >= 1) { this.host.sfx.fanfare(); this.endChase(true, `Caught ${this.who.name}. The police take it from here.`); return; }
    if (this.engaged && d > 220) { this.lost += dt; if (this.lost > 8) { this.endChase(false, `${this.who.name} got away.`); return; } } else this.lost = 0;
    if (this.t > 180) this.endChase(false, `${this.who.name} got away: the trail went cold.`);
  }
  private stepHeat(dt: number, car: Car | null, player: THREE.Vector3, traffic: Mover[]) {
    const G = this.G();
    this.heatT += dt;
    // cool down a level every 40 s without trouble (only while nobody is chasing you)
    if (this.heat > 0 && !this.cops.length && this.heatT > 40) { this.heat--; this.heatT = 0; }
    const want = this.heat >= 5 ? 2 : this.heat >= 3 ? 1 : 0;
    while (this.cops.length < want && car) {
      // a patrol car joins from a junction 120-200 m away
      const cands = G.nodes.map((p, i) => [i, Math.hypot(p[0] - player.x, p[1] - player.z)] as [number, number]).filter(([, d]) => d > 120 && d < 220);
      if (!cands.length) break;
      const [i] = cands[Math.floor(this.rnd() * cands.length)], c = new RoadDriver('police', this.host.scene, this.host.src('police'), 0.95, 1.1, true);
      const [x, z] = G.nodes[i]; c.setRoute([[x, z], ...G.route([x, z], [player.x, player.z]).pts]); this.cops.push(c); this.copNear = 0; this.copLost = 0; this.host.sfx.click();
    }
    if (!this.cops.length) return;
    if (!car) { this.cops.forEach((c) => c.dispose()); this.cops = []; return; } // on foot: they lose interest
    this.copRouteT -= dt;
    if (this.copRouteT <= 0) { this.copRouteT = 1; for (const c of this.cops) { const o = c.centre(), pts = G.route(o, [player.x, player.z]).pts; if (c.reverses(pts) && c.v > 2) c.braking = true; else { c.braking = false; c.setRoute([o, ...pts]); } } }
    let near = false;
    for (const c of this.cops) { c.step(dt, traffic.filter((o) => Math.abs(o.x - c.x) < 30 && Math.abs(o.z - c.z) < 30), c.braking ? 0 : Infinity); if (Math.hypot(c.x - player.x, c.z - player.z) < 8) near = true; }
    const anyClose = this.cops.some((c) => Math.hypot(c.x - player.x, c.z - player.z) < 90);
    this.copNear = near ? this.copNear + dt : Math.max(0, this.copNear - dt * 0.5);
    this.copLost = anyClose ? 0 : this.copLost + dt;
    if (this.copNear > 2.2) { const fine = 50 * this.heat; this.heat = 0; this.heatT = 0; this.cops.forEach((c) => c.dispose()); this.cops = []; this.onPulled?.(fine); this.message = `Pulled over. Fine D$ ${fine}; your heat is cleared.`; }
    else if (this.copLost > 15) { this.heat = 2; this.heatT = 0; this.cops.forEach((c) => c.dispose()); this.cops = []; this.host.sfx.collect(); this.message = 'You lost the police. Heat down to 2.'; }
  }
  /** Everything the player's car can bump into. */
  obstacles() { const o: { x: number; z: number; r: number }[] = []; if (this.suspect) o.push(...this.suspect.circles()); for (const c of this.cops) o.push(...c.circles()); return o; }
}
