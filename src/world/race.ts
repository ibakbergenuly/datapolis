// The Datapolis Grand Prix: a time trial on a lap of city streets, in whatever vehicle the player is driving.
// Drive onto the grid, press R; a countdown, glowing checkpoint gates, a ghost of your best lap, and lap telemetry
// (speed through the lap, split times) for the results card. Traffic stays on: it is a street race.
import * as THREE from 'three';
import * as TX from './textures';
import { RacePath, Rival, RIVALS, type Mover } from './rivals';

export type RaceState = 'idle' | 'countdown' | 'running' | 'done';
type Sample = [number, number, number, number, number]; // t, x, z, yaw, speed
export type Standing = { name: string; kind: string; time: number; you?: boolean };
export type LapResult = { time: number; kind: string; splits: number[]; samples: Sample[]; dist: number; place?: number; standings?: Standing[] };
export interface RaceHost {
  scene: THREE.Scene;
  ghostSource(kind: string): { geo: THREE.BufferGeometry; mat: THREE.Material } | null;
  place(x: number, z: number, yaw: number): void; // put the driven vehicle on the grid, stopped
  traffic(): Mover[]; // ambient traffic near the lap, for the rivals to avoid
  sfx: { click(): void; ping(): void; collect(): void; fanfare(): void };
}

/** The lap: a counter-clockwise loop of left turns. Grid on x = 60 facing north; the last gate is the finish line. */
export const GRID = { x: 57.8, z: 17, yaw: Math.PI };
export const GATES: [number, number][] = [[60, -20], [60, -50], [20, -50], [-20, -50], [-60, -50], [-60, 0], [-60, 50], [0, 50], [60, 50], [60, 10]];
const FINISH: [number, number] = [60, 10];
const REACH = 6.5, COUNT = 3;

function gateMesh(label: string, chequer: boolean): THREE.Group {
  const g = new THREE.Group(), post = new THREE.MeshStandardMaterial({ color: 0x20242c, roughness: 0.5, metalness: 0.4 });
  for (const sx of [-5.4, 5.4]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 5.6, 10), post); p.position.set(sx, 2.8, 0); p.castShadow = true; g.add(p); }
  const c = document.createElement('canvas'); c.width = 1024; c.height = 128; const x = c.getContext('2d')!;
  if (chequer) { for (let i = 0; i < 32; i++) for (let j = 0; j < 4; j++) { x.fillStyle = (i + j) % 2 ? '#111' : '#f4f4f4'; x.fillRect(i * 32, j * 32, 32, 32); } x.fillStyle = 'rgba(17,17,17,.82)'; x.fillRect(312, 20, 400, 88); }
  else { x.fillStyle = '#141b28'; x.fillRect(0, 0, 1024, 128); x.fillStyle = '#ffc531'; x.fillRect(0, 0, 1024, 10); x.fillRect(0, 118, 1024, 10); }
  x.fillStyle = chequer ? '#ffffff' : '#ffc531'; x.font = '800 64px system-ui, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(label, 512, 66);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const banner = new THREE.Mesh(new THREE.PlaneGeometry(10.8, 1.35), new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.35, side: THREE.DoubleSide, roughness: 0.6 }));
  banner.position.y = 5.1; g.add(banner);
  // a glowing line across the road
  const line = new THREE.Mesh(new THREE.PlaneGeometry(10.4, 0.7).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffc531, transparent: true, opacity: 0.85, depthWrite: false }));
  line.position.y = 0.04; line.renderOrder = 2; g.add(line); g.userData.line = line; g.userData.banner = banner;
  return g;
}

export class Race {
  state: RaceState = 'idle'; t = 0; next = 0; countdown = 0; splits: number[] = []; last: LapResult | null = null;
  best: LapResult | null = null; delta: number | null = null; message = '';
  private gates: THREE.Group[] = []; private finish: THREE.Group; private grid: THREE.Mesh; private ghost: THREE.Mesh | null = null; private ghostKind = '';
  private samples: Sample[] = []; private sampleT = 0; private dist = 0; private lastPos: THREE.Vector3 | null = null; private kind = '';
  onFinish: ((r: LapResult, best: boolean, prev: LapResult | null) => void) | null = null;
  /** Rival drivers (rivals.ts) on a racing line through the same lap. */
  path = new RacePath([[60, 30], [60, -50], [-60, -50], [-60, 50], [60, 50], [60, -6]]); rivals: Rival[] = []; finishS: number; playerS = 0; place = 1;
  constructor(private host: RaceHost) {
    // gates face along the direction of travel into them
    const pts = [[GRID.x, GRID.z] as [number, number], ...GATES];
    this.gates = GATES.map(([x, z], i) => {
      const last = i === GATES.length - 1, g = gateMesh(last ? 'FINISH' : `CHECKPOINT ${i + 1}`, last);
      const [px, pz] = pts[i]; g.position.set(x, 0, z); g.rotation.y = Math.atan2(x - px, z - pz); g.visible = false; host.scene.add(g); return g;
    });
    // the lap runs up x = 60 twice (start and run-in), so match the finish only near the end of the line
    this.finishS = this.path.nearest(FINISH[0], FINISH[1], this.path.L - 10, 12);
    // the start/finish arch stands all the time, with a painted grid behind it
    this.finish = gateMesh('DATAPOLIS GRAND PRIX', true); this.finish.position.set(FINISH[0], 0, FINISH[1]); this.finish.rotation.y = Math.PI; host.scene.add(this.finish);
    const gc = document.createElement('canvas'); gc.width = 128; gc.height = 256; const gx = gc.getContext('2d')!;
    for (let i = 0; i < 4; i++) for (let j = 0; j < 8; j++) { gx.fillStyle = (i + j) % 2 ? 'rgba(20,20,20,.9)' : 'rgba(245,245,245,.9)'; gx.fillRect(i * 32, j * 32, 32, 32); }
    const gt = new THREE.CanvasTexture(gc); gt.colorSpace = THREE.SRGBColorSpace;
    this.grid = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 5.2).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: gt, transparent: true, opacity: 0.75, depthWrite: false }));
    this.grid.position.set(GRID.x, 0.035, GRID.z); this.grid.renderOrder = 1; host.scene.add(this.grid);
    // a sign on the pavement beside the grid
    const board = new THREE.Group(), stand = new THREE.MeshStandardMaterial({ color: 0x2a3140, roughness: 0.6 });
    for (const sx of [-1.2, 1.2]) { const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.2, 8), stand); leg.position.set(sx, 1.1, 0); board.add(leg); }
    const face = new THREE.Mesh(new THREE.PlaneGeometry(2.9, 1.35), new THREE.MeshStandardMaterial({ map: TX.panel(['Datapolis Grand Prix', 'Race three rivals', 'Drive any car onto the grid', 'and press R to start'], { w: 768, h: 360, accent: '#ffc531' }), side: THREE.DoubleSide, roughness: 0.7 }));
    face.position.y = 2.25; board.add(face); board.position.set(65.6, 0.14, 21); board.rotation.y = -Math.PI / 2; host.scene.add(board);
    this.paint();
  }
  /** Within reach of the grid, in a vehicle, slow enough to line up. */
  canStart(car: { view: THREE.Vector3; v: number } | null) { return !!car && this.state !== 'countdown' && this.state !== 'running' && Math.hypot(car.view.x - GRID.x, car.view.z - GRID.z) < 9 && Math.abs(car.v) < 4; }
  /** Hold the vehicle still during the countdown. */
  get frozen() { return this.state === 'countdown'; }
  get active() { return this.state === 'countdown' || this.state === 'running'; }
  get target(): [number, number] | null { return this.state === 'running' ? GATES[this.next] : this.state === 'countdown' ? GATES[0] : null; }
  start(kind: string) {
    this.host.place(GRID.x, GRID.z, GRID.yaw); this.kind = kind;
    this.state = 'countdown'; this.countdown = COUNT; this.t = 0; this.next = 0; this.splits = []; this.samples = []; this.sampleT = 0; this.dist = 0; this.lastPos = null; this.delta = null; this.message = '';
    this.host.sfx.click(); this.setGhost(); this.paint();
    // the rivals line up beside and behind you: two rows of two on the grid
    if (!this.rivals.length) this.rivals = RIVALS.map((sp) => new Rival(sp, this.path, this.host.scene, this.host.ghostSource(sp.kind)));
    const row1 = this.path.nearest(60, GRID.z, 0, 20), row2 = this.path.nearest(60, GRID.z + 6.5, 0, 20);
    const slots: [number, number][] = [[row1, 1.9], [row2, -1.9], [row2, 1.9]];
    this.rivals.forEach((r, i) => r.reset(slots[i][0], slots[i][1])); this.playerS = row1; this.place = 1;
  }
  /** Everything a rival must not drive through: traffic, the player, and the other rivals. */
  private movers(car: { view: THREE.Vector3; viewYaw: number; v: number } | null, except?: Rival): Mover[] {
    const m: Mover[] = this.host.traffic().slice();
    if (car) m.push({ x: car.view.x, z: car.view.z, fx: Math.sin(car.viewYaw), fz: Math.cos(car.viewYaw), w: 2, l: 4.6, v: Math.abs(car.v) });
    for (const r of this.rivals) if (r !== except && r.finished < 0) m.push({ x: r.x, z: r.z, fx: r.fx, fz: r.fz, w: r.w, l: r.l, v: r.v });
    return m;
  }
  /** Circles along each rival's body, for the player's collision test. */
  obstacles(): { x: number; z: number; r: number }[] {
    if (!this.active) return [];
    const out: { x: number; z: number; r: number }[] = [];
    for (const r of this.rivals) { const e = r.l / 2 - r.w / 2; for (const k of [-1, 0, 1]) out.push({ x: r.x + r.fx * e * k, z: r.z + r.fz * e * k, r: r.w / 2 }); }
    return out;
  }
  abort(message = '') { if (!this.active) return; this.state = 'idle'; this.message = message; if (this.ghost) this.ghost.visible = false; this.rivals.forEach((r) => r.show(false)); this.paint(); }
  update(dt: number, car: { view: THREE.Vector3; viewYaw: number; v: number } | null) {
    if (!this.active) return;
    if (!car) { this.abort('You left the car, so the run was cancelled.'); return; }
    if (this.state === 'countdown') {
      const before = Math.ceil(this.countdown); this.countdown -= dt; const after = Math.ceil(this.countdown);
      if (after !== before && after > 0) this.host.sfx.click();
      if (this.countdown <= 0) { this.state = 'running'; this.t = 0; this.host.sfx.ping(); }
      this.moveGhost(0); return;
    }
    this.t += dt;
    for (const r of this.rivals) r.step(dt, this.t, this.finishS, this.movers(car, r));
    this.playerS = this.path.nearest(car.view.x, car.view.z, this.playerS, 30);
    this.place = 1 + this.rivals.filter((r) => r.finished >= 0 || r.s > this.playerS).length;
    const p = car.view; if (this.lastPos) this.dist += Math.hypot(p.x - this.lastPos.x, p.z - this.lastPos.z); this.lastPos = (this.lastPos ?? new THREE.Vector3()).copy(p);
    this.sampleT -= dt; if (this.sampleT <= 0) { this.sampleT = 0.1; this.samples.push([+this.t.toFixed(2), +p.x.toFixed(2), +p.z.toFixed(2), +car.viewYaw.toFixed(3), +Math.abs(car.v).toFixed(2)]); }
    this.moveGhost(this.t);
    const [gx, gz] = GATES[this.next];
    if (Math.hypot(p.x - gx, p.z - gz) < REACH) {
      this.splits.push(+this.t.toFixed(2)); const b = this.best?.splits[this.next]; this.delta = b != null ? this.t - b : null;
      this.next++;
      if (this.next >= GATES.length) return this.done();
      this.host.sfx.collect(); this.paint();
    }
  }
  private done() {
    const r: LapResult = { time: +this.t.toFixed(2), kind: this.kind, splits: this.splits.slice(), samples: this.samples, dist: Math.round(this.dist) };
    // rank the field: rivals still racing run out the rest of their lap
    const st: Standing[] = [{ name: 'You', kind: this.kind, time: r.time, you: true }, ...this.rivals.map((q) => ({ name: q.spec.name, kind: q.spec.kind, time: +(q.finished >= 0 ? q.finished : q.fastForward(this.t, this.finishS)).toFixed(2) }))].sort((a, b) => a.time - b.time);
    r.standings = st; r.place = st.findIndex((x) => x.you) + 1;
    setTimeout(() => this.rivals.forEach((q) => { if (this.state === 'done') q.show(false); }), 6000);
    const prev = this.best, isBest = !prev || r.time < prev.time; if (isBest) this.best = r;
    this.last = r; this.state = 'done'; if (this.ghost) this.ghost.visible = false; this.paint();
    if (isBest) this.host.sfx.fanfare(); else this.host.sfx.ping();
    this.onFinish?.(r, isBest, prev);
  }
  /** Show the next gate bright, the one after it faint, and the rest hidden (all hidden when not racing). */
  private paint() {
    this.gates.forEach((g, i) => {
      const on = this.active && (i === this.next || i === this.next + 1); g.visible = on;
      if (!on) return; const now = i === this.next;
      (g.userData.line.material as THREE.MeshBasicMaterial).opacity = now ? 0.9 : 0.25; (g.userData.banner.material as THREE.MeshStandardMaterial).emissiveIntensity = now ? 0.6 : 0.08;
      g.scale.setScalar(now ? 1 : 0.92);
    });
    this.finish.visible = !(this.active && this.next >= GATES.length - 2); // the finish gate takes over near the end
    (this.grid.material as THREE.MeshBasicMaterial).opacity = this.active ? 0.35 : 0.75;
  }
  /** A translucent copy of the best lap's vehicle, replaying its run. */
  private setGhost() {
    const b = this.best; if (!b || b.samples.length < 2) { if (this.ghost) this.ghost.visible = false; return; }
    if (!this.ghost || this.ghostKind !== b.kind) {
      if (this.ghost) { this.ghost.removeFromParent(); (this.ghost.material as THREE.Material).dispose(); this.ghost = null; }
      const src = this.host.ghostSource(b.kind); if (!src) return;
      const m = (src.mat as THREE.MeshStandardMaterial).clone(); m.transparent = true; m.opacity = 0.38; m.depthWrite = false; m.emissive = new THREE.Color(0x6fc3ff); m.emissiveIntensity = 0.35;
      this.ghost = new THREE.Mesh(src.geo.userData.whole ?? src.geo, m); this.ghost.renderOrder = 3; this.host.scene.add(this.ghost); this.ghostKind = b.kind;
    }
    this.ghost.visible = true;
  }
  private moveGhost(t: number) {
    const g = this.ghost, b = this.best; if (!g || !g.visible || !b) return;
    const S = b.samples; let i = 0; while (i < S.length - 2 && S[i + 1][0] < t) i++;
    const a = S[i], c = S[i + 1], k = THREE.MathUtils.clamp((t - a[0]) / Math.max(1e-3, c[0] - a[0]), 0, 1);
    let dy = c[3] - a[3]; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    g.position.set(a[1] + (c[1] - a[1]) * k, 0, a[2] + (c[2] - a[2]) * k); g.rotation.y = a[3] + dy * k;
    if (t > S[S.length - 1][0]) g.visible = false;
  }
  /** Debug: is each leg of the lap clear of buildings? (uses the host's sphere cast) */
  static legs(): [number, number, number, number][] { const pts = [[GRID.x, GRID.z], ...GATES]; return GATES.map((g, i) => [pts[i][0], pts[i][1], g[0], g[1]]); }
}
