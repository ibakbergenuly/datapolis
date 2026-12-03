// Story missions (v0.27): Act 1, "The Leak". Someone is selling the city's data; the Bureau's new analyst follows the
// trail. Each mission is a script of stages; the engine here runs the world side (markers, timers, computer drivers,
// damage) and the app shows talk, puzzles and the HUD, calling advance() when the player is done with them.
import * as THREE from 'three';
import { RoadDriver } from './pursuit';
import type { RoadGraph, Pt } from './roadgraph';
import type { Kind } from './vehicle';

export type Line = { who: string; text: string };
export type Shot = { from: [number, number, number]; to: [number, number, number] };
export type Stage =
  | { type: 'goto'; to: Pt; r: number; text: string; limit?: number; drive?: boolean }
  | { type: 'talk'; lines: Line[]; shot?: Shot }
  | { type: 'puzzle'; id: string }
  | { type: 'tail'; kind: Kind; from: Pt; dur: number; near: number; far: number; text: string }
  | { type: 'escape'; to: Pt; r: number; limit: number; chasers: number; text: string }
  | { type: 'chase'; kind: Kind; from: Pt; text: string };
export type Mission = { id: string; no: number; title: string; blurb: string; pay: number; giver: Pt; stages: Stage[] };

/** Where things are: the Bureau's door, the Data Centre, the harbour warehouse, and the transmitter in Old Town. */
export const PLACES = { bureau: [13, -2.5] as Pt, dataCentre: [105, -181.8] as Pt, warehouse: [218, -112.6] as Pt, oldtown: [-237.6, -88] as Pt };

export const ACT1: Mission[] = [
  { id: 'm1', no: 1, title: 'Something’s Leaking', blurb: 'Someone is copying the city’s records. Find out how.', pay: 400, giver: PLACES.bureau, stages: [
    { type: 'talk', shot: { from: [22, 4.5, 8], to: [13, 2.2, -4] }, lines: [
      { who: 'Deputy Director Hale', text: 'Analyst. Good, you’re here. Hale, deputy director. Badge B-0417, in case anyone asks who sent you.' },
      { who: 'Deputy Director Hale', text: 'Last night a copy of the city’s tax records turned up for sale. Someone calling themselves Null.' },
      { who: 'Deputy Director Hale', text: 'Get to the Data Centre in Tech Park. Ines runs the servers there. Find out how it got out. Quickly, before it hits the news.' },
    ] },
    { type: 'goto', to: PLACES.dataCentre, r: 8, limit: 170, text: 'Drive to the Data Centre in Tech Park', drive: true },
    { type: 'talk', shot: { from: [96, 5, -170], to: [105, 3, -196] }, lines: [
      { who: 'Ines Park, sysadmin', text: 'They didn’t hack in. Someone logged in with a real badge and walked the files out.' },
      { who: 'Ines Park, sysadmin', text: 'Here are the server logins for the last day. One hour doesn’t look like the others. Which?' },
    ] },
    { type: 'puzzle', id: 'logins' },
    { type: 'talk', lines: [
      { who: 'Ines Park, sysadmin', text: 'That hour, one badge pulled forty times its usual data. And look: a grey people-carrier has sat outside since then. It’s leaving now.' },
      { who: 'Ines Park, sysadmin', text: 'Follow it. Not too close: if they spot you, they’ll run.' },
    ] },
    { type: 'tail', kind: 'minivan', from: [118, -176], dur: 70, near: 14, far: 110, text: 'Tail the people-carrier: stay between 14 and 110 m' },
    { type: 'talk', lines: [{ who: 'You', text: 'It went to ground near the harbour. Time to report to Hale.' }] },
  ] },
  { id: 'm2', no: 2, title: 'Hot Drive', blurb: 'The data is in a warehouse by the harbour. Get it out.', pay: 500, giver: PLACES.bureau, stages: [
    { type: 'talk', shot: { from: [22, 4.5, 8], to: [13, 2.2, -4] }, lines: [
      { who: 'Deputy Director Hale', text: 'A warehouse at the end of Harbour Road. If the drive is there, bring it straight back here. Bring it to me.' },
      { who: 'Deputy Director Hale', text: 'Take a car. I doubt Null is working alone.' },
    ] },
    { type: 'goto', to: PLACES.warehouse, r: 7, text: 'Drive to the harbour warehouse', drive: true },
    { type: 'talk', shot: { from: [205, 6, -100], to: [218, 1.5, -114] }, lines: [
      { who: 'You', text: 'Drive found. And company: two black SUVs pulling in.' },
    ] },
    { type: 'escape', to: PLACES.bureau, r: 9, limit: 150, chasers: 2, text: 'Get the drive back to the Bureau' },
    { type: 'talk', lines: [
      { who: 'Deputy Director Hale', text: 'You made it. Give it here. I’ll have it looked at… personally.' },
      { who: 'You', text: 'Ines asked for a copy too. She’s already reading it.' },
    ] },
  ] },
  { id: 'm3', no: 3, title: 'Null', blurb: 'Find where Null transmits from, and who Null is.', pay: 800, giver: PLACES.bureau, stages: [
    { type: 'talk', shot: { from: [22, 4.5, 8], to: [13, 2.2, -4] }, lines: [
      { who: 'Ines Park, on the phone', text: 'The drive logs every upload Null made. Three radio receivers heard the last one. Signal strength tells us how far away it was from each.' },
      { who: 'Ines Park, on the phone', text: 'Three distances, three circles. Where they cross is where Null sits. Can you find it?' },
    ] },
    { type: 'puzzle', id: 'trilat' },
    { type: 'goto', to: PLACES.oldtown, r: 9, limit: 140, text: 'Get to the transmitter in Old Town', drive: true },
    { type: 'talk', shot: { from: [-226, 5, -74], to: [-238, 1.5, -92] }, lines: [{ who: 'You', text: 'A laptop, still warm. And a car pulling away fast.' }] },
    { type: 'chase', kind: 'coupe', from: [-240, -100], text: 'Catch Null' },
    { type: 'talk', lines: [
      { who: 'You', text: 'Out of the car. Hands where I can see them.' },
      { who: 'Null', text: '…' },
      { who: 'You', text: 'Hale. Badge B-0417. The login at the odd hour was yours.' },
      { who: 'Deputy Director Hale', text: 'Do you know what the city’s data is worth? More than this job ever paid.' },
      { who: 'Ines Park, on the phone', text: 'Police are on their way. Nice work, analyst. Act 1 is closed.' },
    ] },
  ] },
];

type Car = { view: THREE.Vector3; viewYaw: number; v: number; kind: string } | null;
export interface MissionHost {
  scene: THREE.Scene; graph: RoadGraph; traffic(): { x: number; z: number; fx: number; fz: number; w: number; l: number; v: number }[];
  src(kind: Kind): { geo: THREE.BufferGeometry; mat: THREE.Material } | null; marker(x: number, z: number, color: number): THREE.Object3D;
  shot(s: Shot | null): void; sfx: { ping(): void; collect(): void; fanfare(): void; click(): void };
}

export class Missions {
  m: Mission | null = null; i = 0; t = 0; limit = 0; text = ''; damage = 0; meter = 0; gap = 0; spotted = 0; lost = 0; waiting = false;
  drivers: RoadDriver[] = []; target: Pt | null = null; gps: Pt[] = [];
  onStage: ((s: Stage, m: Mission, i: number) => void) | null = null; onDone: ((m: Mission) => void) | null = null; onFail: ((m: Mission, why: string) => void) | null = null;
  private mark: THREE.Object3D | null = null; private gpsT = 0; private plan: number[] = []; private prev = -1; private rnd = Math.random;
  constructor(private host: MissionHost) {}
  get stage() { return this.m ? this.m.stages[this.i] : null; }
  start(m: Mission) { this.clear(); this.m = m; this.i = -1; this.next(); }
  /** The app finished a talk or puzzle stage. */
  advance() { if (this.m && this.waiting) this.next(); }
  abort(why: string) { const m = this.m; this.clear(); if (m) this.onFail?.(m, why); }
  private clear() { this.drivers.forEach((d) => d.dispose()); this.drivers = []; this.mark?.removeFromParent(); this.mark = null; this.m = null; this.target = null; this.gps = []; this.waiting = false; this.host.shot(null); }
  private next() {
    const m = this.m!; this.i++; this.t = 0; this.waiting = false; this.mark?.removeFromParent(); this.mark = null; this.target = null; this.gps = []; this.host.shot(null);
    this.drivers.forEach((d) => d.dispose()); this.drivers = [];
    if (this.i >= m.stages.length) { this.m = null; this.host.sfx.fanfare(); this.onDone?.(m); return; }
    const s = m.stages[this.i]; this.text = 'text' in s ? s.text : ''; this.limit = 'limit' in s && s.limit ? s.limit : 0;
    if (s.type === 'goto') { this.target = s.to; this.mark = this.host.marker(s.to[0], s.to[1], 0xffc531); }
    if (s.type === 'talk' || s.type === 'puzzle') { this.waiting = true; if (s.type === 'talk' && s.shot) this.host.shot(s.shot); }
    if (s.type === 'escape') { this.target = s.to; this.mark = this.host.marker(s.to[0], s.to[1], 0x3fd69a); this.damage = 0; this.lost = 0; }
    if (s.type === 'tail' || s.type === 'chase') this.spawnRunner(s.kind, s.from, s.type === 'tail' ? 0.62 : 0.95);
    this.meter = 0; this.spotted = 0; this.lost = 0; this.gap = 0;
    this.host.sfx.ping(); this.onStage?.(s, m, this.i);
  }
  /** A car that wanders the street graph (a habit-free random walk that avoids U-turns). */
  private spawnRunner(kind: Kind, from: Pt, pace: number) {
    const G = this.host.graph, near = (p: Pt) => { let b = 0, bd = 1e9; G.nodes.forEach(([x, z], i) => { const d = (x - p[0]) ** 2 + (z - p[1]) ** 2; if (d < bd) { bd = d; b = i; } }); return b; };
    const d = new RoadDriver(kind, this.host.scene, this.host.src(kind), pace, 1);
    const a = near(from); this.prev = a; const nb = G.adj[a]; this.plan = [nb[Math.floor(this.rnd() * nb.length)][0]];
    for (let k = 0; k < 3; k++) this.extend();
    d.setRoute([from, G.nodes[a], ...this.plan.map((n) => G.nodes[n])]); d.v = 6; this.drivers.push(d);
  }
  private extend() {
    const G = this.host.graph, n = this.plan.length, a = n >= 2 ? this.plan[n - 2] : this.prev, b = this.plan[n - 1];
    const opts = G.adj[b].map(([j]) => j).filter((j) => j !== a); this.plan.push(opts.length ? opts[Math.floor(this.rnd() * opts.length)] : a);
  }
  private stepRunner(dt: number, d: RoadDriver, cap = Infinity) {
    const G = this.host.graph, tr = this.host.traffic().filter((o) => Math.abs(o.x - d.x) < 30 && Math.abs(o.z - d.z) < 30);
    d.step(dt, tr, cap);
    const tg = G.nodes[this.plan[0]];
    if (Math.hypot(d.x - tg[0], d.z - tg[1]) < 6 && this.plan.length >= 2) { this.prev = this.plan.shift()!; this.extend(); d.setRoute([d.centre(), ...this.plan.map((n) => G.nodes[n])]); }
  }
  /** Circles of the mission cars, for the player's collisions. */
  obstacles() { const o: { x: number; z: number; r: number }[] = []; for (const d of this.drivers) o.push(...d.circles()); return o; }

  update(dt: number, car: Car, player: THREE.Vector3, hit: number) {
    const s = this.stage; if (!this.m || !s) return;
    this.t += dt; const me: Pt = [player.x, player.z], G = this.host.graph;
    if (this.limit && this.t > this.limit) { this.abort('Out of time.'); return; }
    this.gpsT -= dt;
    if (s.type === 'goto' || s.type === 'escape') {
      if (this.gpsT <= 0 && this.target) { this.gpsT = 1; this.gps = [me, ...G.route(me, this.target).pts]; }
      const d = Math.hypot(me[0] - s.to[0], me[1] - s.to[1]);
      if (s.type === 'goto' && d < s.r && (!s.drive || car) && (!car || Math.abs(car.v) < 4)) { this.host.sfx.collect(); this.next(); return; }
      if (s.type === 'goto' && s.drive && !car && d < s.r) this.text = 'Get in a vehicle first';
    }
    if (s.type === 'escape') {
      if (!car) { this.text = 'Get back in a car!'; }
      // goons appear once you are driving; they head for you through the streets
      if (car && !this.drivers.length) for (let k = 0; k < s.chasers; k++) { const d = new RoadDriver('suv', this.host.scene, this.host.src('suv'), 0.9 + k * 0.05, 1.05); const n = G.nodes[[...G.nodes.keys()].sort((a, b) => Math.hypot(G.nodes[a][0] - me[0], G.nodes[a][1] - me[1]) - Math.hypot(G.nodes[b][0] - me[0], G.nodes[b][1] - me[1]))[3 + k * 2]]; d.setRoute([n, ...G.route(n, me).pts]); this.drivers.push(d); }
      if (this.gpsT === 1) for (const d of this.drivers) { const o = d.centre(), pts = G.route(o, me).pts; if (d.reverses(pts) && d.v > 2) d.braking = true; else { d.braking = false; d.setRoute([o, ...pts]); } }
      for (const d of this.drivers) d.step(dt, this.host.traffic().filter((o) => Math.abs(o.x - d.x) < 30 && Math.abs(o.z - d.z) < 30), d.braking ? 0 : Infinity);
      if (car && hit > 2.5) this.damage = Math.min(100, this.damage + hit * 2.2);
      if (this.damage >= 100) { this.abort('Your car is wrecked and they took the drive.'); return; }
      const far = this.drivers.every((d) => Math.hypot(d.x - me[0], d.z - me[1]) > 140); this.lost = far && car ? this.lost + dt : 0;
      if (Math.hypot(me[0] - s.to[0], me[1] - s.to[1]) < s.r || this.lost > 12) { this.host.sfx.collect(); this.next(); return; }
    }
    if ((s.type === 'tail' || s.type === 'chase') && !car) { this.text = 'Get in a car!'; this.t -= dt; return; } // they wait while you find wheels
    if (s.type === 'tail' && this.drivers[0]) {
      this.text = s.text; const d = this.drivers[0]; this.stepRunner(dt, d); this.gap = Math.hypot(d.x - me[0], d.z - me[1]);
      this.spotted = this.gap < s.near ? this.spotted + dt : Math.max(0, this.spotted - dt);
      this.lost = this.gap > s.far ? this.lost + dt : 0;
      if (this.gpsT <= 0) { this.gpsT = 1; this.gps = this.gap > 60 ? [me, ...G.route(me, d.centre()).pts] : []; }
      if (this.spotted > 2.5) { this.abort('They spotted you and floored it.'); return; }
      if (this.lost > 7) { this.abort('You lost them.'); return; }
      if (this.t >= s.dur) { this.host.sfx.collect(); this.next(); return; }
    }
    if (s.type === 'chase' && this.drivers[0]) {
      this.text = s.text; const d = this.drivers[0]; this.gap = Math.hypot(d.x - me[0], d.z - me[1]);
      this.meter = this.gap < 9 && car ? Math.min(1, this.meter + dt / 2.5) : Math.max(0, this.meter - dt / 6);
      this.stepRunner(dt, d, this.meter > 0.05 ? d.vmax * (1 - 0.55 * this.meter) : Infinity);
      if (this.gpsT <= 0) { this.gpsT = 1; this.gps = this.gap > 45 ? [me, ...G.route(me, d.centre()).pts] : []; }
      this.lost = this.gap > 240 ? this.lost + dt : 0;
      if (this.lost > 8) { this.abort('Null got away.'); return; }
      if (this.meter >= 1) { this.host.sfx.fanfare(); this.next(); return; }
    }
  }
  /** Where the HUD arrow and minimap should point. */
  pointer(): Pt | null { if (this.target) return this.target; const d = this.drivers[0]; return d && (this.stage?.type === 'tail' || this.stage?.type === 'chase') ? [d.x, d.z] : null; }
}
