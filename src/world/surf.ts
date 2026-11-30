// The Surf Park: a Counter-Strike-style surf course floating north of Tech Park, with Quake/Source movement
// (surfphys.ts). Walk into the portal in Tech Park to ride it. This file builds the course and the portal, runs the
// fixed-tick simulation, times the run and reports what happened, so the HUD can teach the maths as it fires.
import * as THREE from 'three';
import { buildCourse, Surfer, PHYS, U, type Gate, type Solid, type V3 } from './surfphys';

/** The portal in Tech Park (feet position in front of it, facing north towards the course). */
export const PORTAL = { x: 175, z: -197, exitYaw: 0 };
export type SurfState = 'off' | 'ready' | 'running' | 'done';
export type SurfLesson =
  | { id: 'start' }
  | { id: 'ramp'; ny: number; deg: number }
  | { id: 'clip'; before: number; after: number; ny: number }
  | { id: 'switch'; key: 'A' | 'D' }
  | { id: 'booster' }
  | { id: 'cap'; vx: number; vz: number; total: number };
export type SurfResult = {
  time: number; splits: number[]; top: number; respawns: number; landings: { before: number; after: number }[];
  samples: [number, number, number, number][]; // t, speed u/s, |vx| u/s, |vz| u/s
  axisTop: number; diagTop: number; airGain: number; assist: boolean;
};

const C = (h: number) => new THREE.Color(h);
function gridTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d')!;
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, 128, 128); g.strokeStyle = 'rgba(0,0,0,.22)'; g.lineWidth = 3; g.strokeRect(0, 0, 128, 128);
  g.strokeStyle = 'rgba(0,0,0,.08)'; g.lineWidth = 2; g.beginPath(); g.moveTo(64, 0); g.lineTo(64, 128); g.moveTo(0, 64); g.lineTo(128, 64); g.stroke();
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.colorSpace = THREE.SRGBColorSpace; return t;
}
function label(lines: string[], color = '#ffc531', w = 512, h = 128) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d')!;
  g.fillStyle = 'rgba(14,23,38,.88)'; g.beginPath(); g.roundRect(4, 4, w - 8, h - 8, 22); g.fill(); g.fillStyle = color; g.fillRect(4, 4, w - 8, 8);
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#ffffff'; g.font = `800 ${Math.round(h * (lines.length > 1 ? 0.3 : 0.42))}px system-ui, sans-serif`; g.fillText(lines[0], w / 2, lines.length > 1 ? h * 0.38 : h * 0.55);
  if (lines[1]) { g.fillStyle = color; g.font = `600 ${Math.round(h * 0.2)}px system-ui, sans-serif`; g.fillText(lines[1], w / 2, h * 0.74); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthWrite: false })); s.scale.set(w / h * 2.4, 2.4, 1); return s;
}

/** Steep faces in violet, gentle ones in teal: the colour is how close the face is to the 0.7 limit. */
export function slopeColor(ny: number) { return C(0x2ec4b6).lerp(C(0x8a5cff), THREE.MathUtils.clamp((0.7 - ny) / 0.22, 0, 1)); }

function solidMesh(q: Solid, grid: THREE.Texture, mats: { ramp: THREE.Material; box: THREE.Material }) {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], col: number[] = [];
  q.faces.forEach((f, fi) => {
    const n = q.planes[fi].n, surf = q.kind === 'ramp' && n.y > 0.2 && n.y < 0.7, top = q.kind === 'box' && n.y > 0.9;
    const c = surf ? slopeColor(n.y) : top ? C(0xe8edf4) : q.kind === 'box' ? C(0x8f98a6) : C(0x2b3240);
    // texture axes in the face's plane: along the course (x) where possible, so the grid streams past as you ride
    const nv = new THREE.Vector3(n.x, n.y, n.z); let t1 = new THREE.Vector3(1, 0, 0).addScaledVector(nv, -n.x); if (t1.lengthSq() < 0.01) t1.set(0, 0, 1).addScaledVector(nv, -n.z); t1.normalize(); const t2 = nv.clone().cross(t1);
    const P = f.map((i) => q.verts[i]);
    for (let k = 1; k < P.length - 1; k++) for (const p of [P[0], P[k], P[k + 1]]) {
      pos.push(p.x, p.y, p.z); nor.push(n.x, n.y, n.z); col.push(c.r, c.g, c.b);
      uv.push((p.x * t1.x + p.y * t1.y + p.z * t1.z) / 4, (p.x * t2.x + p.y * t2.y + p.z * t2.z) / 4);
    }
  });
  // faces wind either way in the data; flip triangles whose winding disagrees with their normal
  for (let i = 0; i < pos.length; i += 9) {
    const a = new THREE.Vector3(pos[i], pos[i + 1], pos[i + 2]), b = new THREE.Vector3(pos[i + 3], pos[i + 4], pos[i + 5]), c = new THREE.Vector3(pos[i + 6], pos[i + 7], pos[i + 8]);
    if (b.clone().sub(a).cross(c.clone().sub(a)).dot(new THREE.Vector3(nor[i], nor[i + 1], nor[i + 2])) < 0) {
      for (const arr of [pos, nor, col]) for (let j = 0; j < 3; j++) { const t = arr[i + 3 + j]; arr[i + 3 + j] = arr[i + 6 + j]; arr[i + 6 + j] = t; }
      const u = (i / 3) * 2; for (let j = 0; j < 2; j++) { const t = uv[u + 2 + j]; uv[u + 2 + j] = uv[u + 4 + j]; uv[u + 4 + j] = t; }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const m = new THREE.Mesh(g, q.kind === 'ramp' ? mats.ramp : mats.box); m.castShadow = m.receiveShadow = true; m.name = 'surf|' + q.name; void grid; return m;
}

export class SurfPark {
  course = buildCourse(); s = new Surfer(this.course); root = new THREE.Group(); portal = new THREE.Group();
  active = false; state: SurfState = 'off'; t = 0; stage = 0; splits: number[] = []; respawns = 0; held = 0; aimYaw = 0; assist = true;
  prev = new THREE.Vector3(); cur = new THREE.Vector3(); private acc = 0;
  best: SurfResult | null = null; message = '';
  private top = 0; private landings: { before: number; after: number }[] = []; private samples: SurfResult['samples'] = []; private sampleT = 0;
  private axisTop = 0; private diagTop = 0; private seen = new Set<string>(); private lastKey: 'A' | 'D' | null = null;
  private gates: { g: Gate; ring: THREE.Mesh; tag: THREE.Sprite }[] = []; private boosterTex: THREE.Texture | null = null; private disc: THREE.Mesh | null = null;
  onLesson: ((l: SurfLesson) => void) | null = null;
  onFinish: ((r: SurfResult, isBest: boolean, prev: SurfResult | null) => void) | null = null;
  sfx: { ping(): void; collect(): void; fanfare(): void; click(): void } | null = null;

  constructor(scene: THREE.Scene) {
    const grid = gridTexture();
    const mats = {
      ramp: new THREE.MeshStandardMaterial({ vertexColors: true, map: grid, roughness: 0.55, metalness: 0.05 }),
      box: new THREE.MeshStandardMaterial({ vertexColors: true, map: grid, roughness: 0.7 }),
    };
    this.root.name = 'surfpark';
    for (const q of this.course.solids) {
      this.root.add(solidMesh(q, grid, mats));
      if (q.kind === 'ramp') {
        // a glowing strip along the ridge, so the top edge reads from a distance
        const a = q.verts[0], b = q.verts[3], len = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
        const ridge = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, len, 6), new THREE.MeshBasicMaterial({ color: 0xbff6ff }));
        ridge.position.set((a.x + b.x) / 2, (a.y + b.y) / 2 + 0.05, (a.z + b.z) / 2); ridge.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(b.x - a.x, b.y - a.y, b.z - a.z).normalize()); this.root.add(ridge);
      }
    }
    // checkpoint rings (the trigger is a disc of radius r; the finish disc is huge, its ring is drawn smaller)
    for (const g of this.course.gates) {
      const rv = Math.min(g.r, 16), ring = new THREE.Mesh(new THREE.TorusGeometry(rv, 0.45, 10, 64), new THREE.MeshStandardMaterial({ color: g.finish ? 0xffffff : 0xffc531, emissive: g.finish ? 0xffffff : 0xffc531, emissiveIntensity: 0.9, roughness: 0.4 }));
      ring.position.set(g.x, g.y, g.z); ring.rotation.y = Math.PI / 2; this.root.add(ring);
      const tag = label([g.label], g.finish ? '#ffffff' : '#ffc531', 512, 112); tag.position.set(g.x, g.y + rv + 2.6, g.z); this.root.add(tag);
      this.gates.push({ g, ring, tag });
    }
    // the booster: a glowing box with chevrons streaming forwards
    for (const b of this.course.boosters) {
      const c = document.createElement('canvas'); c.width = 256; c.height = 128; const x = c.getContext('2d')!;
      x.clearRect(0, 0, 256, 128); x.strokeStyle = 'rgba(255,160,60,.95)'; x.lineWidth = 16; for (const o of [40, 168]) { x.beginPath(); x.moveTo(o, 20); x.lineTo(o + 50, 64); x.lineTo(o, 108); x.stroke(); }
      const tex = new THREE.CanvasTexture(c); tex.wrapS = THREE.RepeatWrapping; tex.repeat.set((b.x1 - b.x0) / 12, 1); this.boosterTex = tex;
      const mat = new THREE.MeshBasicMaterial({ map: tex, color: 0xffa23c, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
      const box = new THREE.Mesh(new THREE.BoxGeometry(b.x1 - b.x0, b.y1 - b.y0, b.z1 - b.z0), mat); box.position.set((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.z0 + b.z1) / 2); this.root.add(box);
      const tag = label(['BOOSTER', 'trigger_push'], '#ffa23c', 512, 140); tag.position.set((b.x0 + b.x1) / 2, b.y1 + 3.5, (b.z0 + b.z1) / 2); this.root.add(tag);
    }
    const sp = this.course.spawns[0], start = label(['SURF PARK', 'Walk off the edge · hold the key shown'], '#2ec4b6', 640, 150); start.position.set(sp.x + 2, sp.y + 4.2, sp.z); this.root.add(start);
    const fp = this.course.finishPad, fin = label(['FINISH'], '#ffffff', 400, 120); fin.position.set(fp.x, fp.y + 5, fp.z); this.root.add(fin);
    scene.add(this.root);
    this.buildPortal(scene);
  }

  /** The portal in Tech Park: an arch with a swirling disc, and a sign pointing at the course in the sky. */
  private buildPortal(scene: THREE.Scene) {
    const g = this.portal, { x, z } = PORTAL, metal = new THREE.MeshStandardMaterial({ color: 0x2b3240, roughness: 0.4, metalness: 0.6 });
    for (const sx of [-2.6, 2.6]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.8, 5.6, 0.8), metal); p.position.set(sx, 2.8, 0); p.castShadow = true; g.add(p); }
    const top = new THREE.Mesh(new THREE.BoxGeometry(6.4, 0.8, 0.8), metal); top.position.y = 5.8; g.add(top);
    const c = document.createElement('canvas'); c.width = c.height = 256; const q = c.getContext('2d')!;
    const grd = q.createRadialGradient(128, 128, 10, 128, 128, 128); grd.addColorStop(0, '#e6fffb'); grd.addColorStop(0.5, '#2ec4b6'); grd.addColorStop(1, 'rgba(138,92,255,0.2)'); q.fillStyle = grd; q.fillRect(0, 0, 256, 256);
    q.strokeStyle = 'rgba(255,255,255,.6)'; q.lineWidth = 6; for (let k = 0; k < 4; k++) { q.beginPath(); q.arc(128, 128, 30 + k * 24, k, k + 2.2); q.stroke(); }
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    const disc = new THREE.Mesh(new THREE.CircleGeometry(2.2, 48), new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.92, side: THREE.DoubleSide })); disc.position.y = 2.75; g.add(disc); this.disc = disc;
    const sign = label(['SURF PARK', 'Ride the ramps above Tech Park · press E'], '#2ec4b6', 640, 150); sign.position.set(0, 7.6, 0); g.add(sign);
    g.position.set(x, 0, z - 1.6); scene.add(g);
  }

  /** Distance from (x, z) to the portal. */
  portalDist(x: number, z: number) { return Math.hypot(x - PORTAL.x, z - PORTAL.z); }

  enter() { this.active = true; this.restart(); this.lesson({ id: 'start' }); }
  leave() { this.active = false; this.state = 'off'; this.message = ''; }
  /** Back to the start platform, timer reset. */
  restart() {
    this.stage = 0; this.t = 0; this.splits = []; this.respawns = 0; this.top = 0; this.landings = []; this.samples = []; this.sampleT = 0; this.axisTop = this.diagTop = 0;
    this.state = 'ready'; this.s.airGain = 0; this.place(this.course.spawns[0]);
  }
  /** Back to the start of the current stage (the run's clock keeps going). */
  respawn() { if (this.state === 'done') return this.restart(); this.respawns++; this.place(this.course.spawns[this.stage]); this.sfx?.click(); }
  private place(sp: { x: number; y: number; z: number; yaw: number }) {
    this.s.place(sp); this.aimYaw = sp.yaw; this.held = 0; this.acc = 0;
    this.prev.set(sp.x, sp.y, sp.z); this.cur.copy(this.prev);
  }
  private lesson(l: SurfLesson) { if (this.seen.has(l.id)) return; this.seen.add(l.id); this.onLesson?.(l); }

  /**
   * Advance by dt seconds of real time at 100 ticks per second. `keys`: forward/back and right/left in [-1, 1] and jump;
   * `viewYaw` is the camera. With assist on, the aim (and so the wish direction) is the assisted yaw.
   */
  tick(dt: number, keys: { f: number; s: number; jump: boolean }, viewYaw: number) {
    if (!this.active) return;
    this.acc += Math.min(dt, 0.1); let n = 0;
    while (this.acc >= PHYS.tick && n++ < 12) {
      this.acc -= PHYS.tick; this.held = keys.s;
      const ay = this.assist ? this.s.assistYaw(this.held) : null; this.aimYaw = ay ?? (this.assist && !this.s.grounded ? this.aimYaw : viewYaw);
      this.prev.set(this.s.p.x, this.s.p.y, this.s.p.z);
      const wasGround = this.s.grounded, ev = this.s.step({ f: keys.f, s: keys.s, jump: keys.jump, yaw: this.aimYaw });
      this.cur.set(this.s.p.x, this.s.p.y, this.s.p.z);
      if (this.state === 'ready' && wasGround && !this.s.grounded && !keys.jump) this.state = 'running';
      if (this.state === 'ready' && keys.jump) this.state = 'running';
      if (this.state === 'running') this.t += PHYS.tick;
      const sp = this.s.speed() / U, vx = Math.abs(this.s.v.x) / U, vz = Math.abs(this.s.v.z) / U;
      if (this.state === 'running') {
        this.top = Math.max(this.top, sp); this.axisTop = Math.max(this.axisTop, vx, vz); this.diagTop = Math.max(this.diagTop, Math.hypot(vx, vz));
        this.sampleT += PHYS.tick; if (this.sampleT >= 0.1) { this.sampleT = 0; this.samples.push([+this.t.toFixed(2), Math.round(sp), Math.round(vx), Math.round(vz)]); }
      }
      if (ev.landed && this.s.onRamp) {
        this.landings.push({ before: Math.round(ev.landed.before), after: Math.round(ev.landed.after) });
        if (!this.seen.has('ramp')) this.lesson({ id: 'ramp', ny: ev.landed.ny, deg: (Math.acos(ev.landed.ny) * 180) / Math.PI });
        else if (ev.landed.before > 600) this.lesson({ id: 'clip', before: ev.landed.before, after: ev.landed.after, ny: ev.landed.ny });
      }
      const k = this.s.nextKey(this.aimYaw); if (k && this.lastKey && k !== this.lastKey && this.stage >= 1) this.lesson({ id: 'switch', key: k }); if (k) this.lastKey = k;
      if (ev.boosted) { if (!this.seen.has('booster')) this.sfx?.collect(); this.lesson({ id: 'booster' }); }
      if (this.s.clamped[0] || this.s.clamped[2]) this.lesson({ id: 'cap', vx, vz, total: Math.hypot(vx, vz) });
      if (ev.gate && this.state === 'running') {
        const g = ev.gate;
        if (g.finish) { this.splits.push(this.t); this.finish(); return; }
        if (g.idx! + 1 > this.stage) { this.stage = g.idx! + 1; this.splits.push(this.t); this.sfx?.ping(); this.message = `${g.label} · ${this.t.toFixed(2)} s`; }
      }
      if (ev.killed) this.respawn();
    }
  }
  private finish() {
    this.state = 'done'; this.sfx?.fanfare();
    const r: SurfResult = { time: +this.t.toFixed(2), splits: this.splits.map((x) => +x.toFixed(2)), top: Math.round(this.top), respawns: this.respawns, landings: this.landings, samples: this.samples, axisTop: Math.round(this.axisTop), diagTop: Math.round(this.diagTop), airGain: Math.round(this.s.airGain), assist: this.assist };
    const prev = this.best, isBest = !prev || r.time < prev.time; if (isBest) this.best = r;
    this.place(this.course.finishPad); this.onFinish?.(r, isBest, prev);
  }
  /** Feet position for rendering, between the last two ticks. */
  feet(out: THREE.Vector3) { return out.lerpVectors(this.prev, this.cur, Math.min(1, this.acc / PHYS.tick)); }
  /** The key to hold now (into the ramp you are on or about to land on). */
  get key() { return this.state === 'done' || this.s.grounded ? null : this.s.nextKey(this.aimYaw); }
  get speedU() { return this.s.speed() / U; }
  get contactNormal(): V3 | null { return this.s.contact ? this.s.contact.n : null; }
  update(dt: number, t: number) {
    if (this.boosterTex) this.boosterTex.offset.x = (this.boosterTex.offset.x - dt * 1.6) % 1;
    if (this.disc) this.disc.rotation.z = -t * 1.2;
    for (const { g, ring } of this.gates) { const passed = this.active && !g.finish && (g.idx ?? 0) < this.stage; (ring.material as THREE.MeshStandardMaterial).emissiveIntensity = passed ? 0.15 : 0.7 + Math.sin(t * 3 + (g.idx ?? 0)) * 0.3; }
  }
}
