// Side jobs for cash, in the spirit of open-world driving games, each built round a decision with a data idea in it.
//  - Taxi: in a taxi, go on duty (T). Three ride offers come in at a time, each with a pickup distance, a trip, a
//    surge multiplier and a fare. Which one pays best per minute? Surge is demand over supply in each neighbourhood
//    and moves with the time of day. Pick up the passenger at the kerb, drive them to their stop; bumps cost you the
//    tip, so does being late.
//  - Courier: at the parcel depot (any vehicle, T), five parcels for five addresses against the clock. You choose
//    the order. The result compares your order with the shortest possible (every order tried) and with the
//    nearest-neighbour rule: the travelling salesman problem on real streets.
import * as THREE from 'three';
import * as TX from './textures';
import { ROAD_W, HOODS, BRIDGES, RIVER_Z, RIVER_S, nearestDistrict } from './layout';
import { RoadGraph, bestOrder, nearestOrder, tourLen, type Pt } from './roadgraph';

export type JobMode = 'off' | 'taxi' | 'courier';
type Walker = { root: THREE.Object3D; set(s: any, fade?: number, speed?: number): void; update(dt: number, every?: number): void };
export interface JobHost {
  scene: THREE.Scene; graph: RoadGraph;
  person(x: number, z: number, yaw: number): Walker; drop(p: Walker): void;
  sfx: { click(): void; ping(): void; collect(): void; fanfare(): void; cash(): void; door(): void };
  /** time of day, 0..1 (0.5 noon) */
  day(): number;
}
export type Car = { view: THREE.Vector3; viewYaw: number; v: number; kind: string };
export type Offer = { id: number; pick: Pt; stand: Pt; standYaw: number; drop: Pt; dropStand: Pt; from: string; to: string; pickLen: number; tripLen: number; surge: number; fare: number; mins: number; perMin: number; name: string };
export type RideResult = { offer: Offer; best: Offer; time: number; expected: number; bumps: number; tip: number; paid: number; perMin: number; others: Offer[] };
export type CourierStop = { id: string; at: Pt; stand: Pt; name: string; done: number };
export type CourierResult = { stops: CourierStop[]; yours: number[]; yourLen: number; best: { order: number[]; len: number }; nn: { order: number[]; len: number }; time: number; limit: number; driven: number; delivered: number; paid: number; bonus: number };

const SPEED = 9; // m/s: how fast a taxi gets across town, on average, for the estimates
const NAMES = ['Ada', 'Bayes', 'Cleo', 'Dmitri', 'Elif', 'Farid', 'Grace', 'Hiro', 'Ines', 'Jonas', 'Kemi', 'Lars', 'Mei', 'Nour', 'Omar', 'Priya', 'Quinn', 'Rosa', 'Sven', 'Tomás', 'Uma', 'Vik', 'Wren', 'Yusuf', 'Zara'];
/** The parcel depot: a bay on the kerb of Harbour Road (z = -116), east of Data Docks. */
export const DEPOT = { x: 132, z: -116 + ROAD_W / 2 - 1.6, yaw: Math.PI / 2 };

/** A light column and ring on the road where you need to stop: GTA-style, readable from a distance. */
export function marker(color: number, label: string): THREE.Group {
  const g = new THREE.Group();
  const ring = new THREE.Mesh(new THREE.RingGeometry(2.3, 3.0, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide }));
  ring.position.y = 0.06; ring.renderOrder = 2; g.add(ring);
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 40, 20, 1, true), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
  beam.position.y = 20; g.add(beam);
  if (label) {
    const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d')!;
    x.fillStyle = '#' + new THREE.Color(color).getHexString(); x.beginPath(); x.arc(64, 64, 58, 0, 7); x.fill();
    x.fillStyle = '#10151f'; x.font = '800 78px system-ui, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(label, 64, 70);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true })); s.scale.setScalar(2.6); s.position.y = 6; s.renderOrder = 5; g.add(s);
  }
  g.userData = { ring, beam }; g.visible = false; return g;
}

export class Jobs {
  mode: JobMode = 'off'; phase: 'offers' | 'pickup' | 'ride' | 'run' = 'offers';
  offers: Offer[] = []; ride: Offer | null = null; rideT = 0; bumps = 0; offersT = 0; message = '';
  shift = { rides: 0, earned: 0, t: 0 };
  stops: CourierStop[] = []; runT = 0; limit = 0; yours: number[] = []; driven = 0; private last: THREE.Vector3 | null = null;
  /** GPS: the route from the car to where it should go next, refreshed each second. */
  gps: Pt[] = []; gpsLen = 0; private gpsT = 0;
  onRide: ((r: RideResult) => void) | null = null; onCourier: ((r: CourierResult) => void) | null = null; onShift: ((s: { rides: number; earned: number; t: number }) => void) | null = null;
  private seq = 0; private bumpT = 0; private r: () => number; private dist: number[][] = []; private hold = 0;
  private pickM: THREE.Group; private dropM: THREE.Group; private depotM: THREE.Group; private stopM: THREE.Group[] = [];
  private waiting: Walker | null = null; private leaving: { p: Walker; t: number; dx: number; dz: number }[] = [];
  private lastOffer: Offer[] = [];
  constructor(private host: JobHost, seed = 7) {
    let s = seed >>> 0; this.r = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
    this.pickM = marker(0xffc531, ''); this.dropM = marker(0x3fd69a, ''); host.scene.add(this.pickM, this.dropM);
    for (let i = 0; i < 5; i++) { const m = marker(0x62b2f5, 'ABCDE'[i]); host.scene.add(m); this.stopM.push(m); }
    // the depot: a painted bay and a sign, always there
    this.depotM = marker(0xff9f43, ''); this.depotM.position.set(DEPOT.x, 0, DEPOT.z); this.depotM.visible = true; (this.depotM.userData.beam as THREE.Mesh).visible = false; host.scene.add(this.depotM);
    const board = new THREE.Group(), stand = new THREE.MeshStandardMaterial({ color: 0x2a3140, roughness: 0.6 });
    for (const sx of [-1.2, 1.2]) { const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.2, 8), stand); leg.position.set(sx, 1.1, 0); board.add(leg); }
    const face = new THREE.Mesh(new THREE.PlaneGeometry(2.9, 1.35), new THREE.MeshStandardMaterial({ map: TX.panel(['Datapolis Parcels', 'Courier runs', 'Stop any vehicle in the bay', 'and press T to start'], { w: 768, h: 360, accent: '#ff9f43' }), side: THREE.DoubleSide, roughness: 0.7 }));
    face.position.y = 2.25; board.add(face); board.position.set(DEPOT.x, 0.14, -116 + ROAD_W / 2 + 2.4); board.rotation.y = Math.PI; host.scene.add(board);
  }

  /* ---------- where things can be: kerbside points on real streets ---------- */
  /** A random stopping point by the kerb, away from junctions, bridges and the plaza; and where a person stands. */
  kerb(near?: Pt, rmin = 0, rmax = 1e9): { at: Pt; stand: Pt; yaw: number } {
    const G = this.host.graph;
    for (let tries = 0; tries < 400; tries++) {
      const road = G.roads[Math.floor(this.r() * G.roads.length)], t = road.a + 14 + this.r() * (road.b - road.a - 28);
      const side = this.r() < 0.5 ? -1 : 1, off = ROAD_W / 2 - 1.6, so = ROAD_W / 2 + 1.5;
      const at: Pt = road.h ? [t, road.c + side * off] : [road.c + side * off, t], stand: Pt = road.h ? [t, road.c + side * so] : [road.c + side * so, t];
      if (Math.hypot(at[0], at[1]) < 34) continue; // the plaza's circle
      if (!road.h && BRIDGES.includes(road.c) && t > RIVER_Z - 6 && t < RIVER_S + 6) continue; // no pavement on a bridge
      if (G.nodes.some(([x, z]) => Math.hypot(x - at[0], z - at[1]) < 13)) continue; // not in a junction
      if (Math.hypot(at[0] - DEPOT.x, at[1] - DEPOT.z) < 20) continue;
      if (near) { const d = Math.hypot(at[0] - near[0], at[1] - near[1]); if (d < rmin || d > rmax) continue; }
      return { at, stand, yaw: road.h ? (side > 0 ? Math.PI : 0) : side > 0 ? -Math.PI / 2 : Math.PI / 2 };
    }
    return { at: [0, -50 + 2.9], stand: [12, -50 + 6], yaw: Math.PI };
  }
  hoodName(p: Pt) { const h = HOODS.find((q) => p[0] >= q.x0 && p[0] <= q.x1 && p[1] >= q.z0 && p[1] <= q.z1); return h ? h.name : 'by ' + nearestDistrict(p[0], p[1])[0].name; }
  hoodId(p: Pt) { const h = HOODS.find((q) => p[0] >= q.x0 && p[0] <= q.x1 && p[1] >= q.z0 && p[1] <= q.z1); return h ? h.id : 'core'; }

  /* ---------- surge: demand over supply, per neighbourhood, through the day ---------- */
  /** Demand peaks at rush hours (≈8:00 and 18:00) and is shaped per area: offices busy at rush hour, nightlife late. */
  surge(id: string, day = this.host.day()): number {
    const h = (day * 24 + 24) % 24, bump = (c: number, w: number) => Math.exp(-((((h - c + 36) % 24) - 12) ** 2) / (2 * w * w));
    const office = /tech|core|harbour|uni/.test(id) ? 1 : 0.4, night = /oldtown|riverside|core|bay/.test(id) ? 1 : 0.35;
    const demand = 0.75 + office * (0.9 * bump(8.3, 1.2) + 0.8 * bump(17.8, 1.4)) + night * 0.9 * bump(23, 1.8);
    // supply: cabs drift around; a slow wave per area stands in for where the other drivers happen to be
    let k = 0; for (const ch of id) k = (k * 31 + ch.charCodeAt(0)) % 997;
    const supply = 1 + 0.35 * Math.sin(performance.now() / 1000 / 47 + k);
    return Math.round(Math.min(2.5, Math.max(1, demand / supply)) * 10) / 10;
  }

  /* ---------- starting and stopping ---------- */
  canCourier(car: Car | null) { return !!car && this.mode === 'off' && Math.hypot(car.view.x - DEPOT.x, car.view.z - DEPOT.z) < 7 && Math.abs(car.v) < 3; }
  canTaxi(car: Car | null) { return !!car && car.kind === 'taxi' && (this.mode === 'off' || this.mode === 'taxi'); }
  /** T: taxi duty on/off, or a courier run from the depot. */
  toggle(car: Car | null): string {
    if (this.mode === 'taxi') { this.endShift(); return 'off'; }
    if (this.mode === 'courier') { this.endCourier(true); return 'off'; }
    if (this.canCourier(car)) { this.startCourier(car!); return 'courier'; }
    if (this.canTaxi(car)) { this.mode = 'taxi'; this.phase = 'offers'; this.shift = { rides: 0, earned: 0, t: 0 }; this.newOffers(car!); this.host.sfx.ping(); return 'taxi'; }
    return 'none';
  }
  stop(reason = '') { if (this.mode === 'taxi') this.endShift(reason); else if (this.mode === 'courier') this.endCourier(true, reason); }
  private endShift(reason = '') {
    if (this.ride && this.phase === 'ride' && this.waiting == null) this.message = reason || 'Your passenger got out and walked.';
    else this.message = reason;
    this.clearWaiting(); this.pickM.visible = this.dropM.visible = false; this.ride = null; this.offers = []; this.gps = [];
    const s = this.shift; this.mode = 'off'; if (s.rides) this.onShift?.({ ...s });
  }

  /* ---------- taxi ---------- */
  newOffers(car: Car) {
    const here: Pt = [car.view.x, car.view.z], G = this.host.graph;
    this.offers = [0, 1, 2].map(() => {
      const p = this.kerb(here, 40, 420), d = this.kerb(p.at, 160, 700);
      const pickLen = G.route(here, p.at).len, tripLen = G.route(p.at, d.at).len, from = this.hoodName(p.at), to = this.hoodName(d.at);
      const surge = this.surge(this.hoodId(p.at)), fare = Math.round((4 + tripLen * 0.06) * surge), mins = (pickLen + tripLen) / SPEED / 60 + 0.4;
      return { id: ++this.seq, pick: p.at, stand: p.stand, standYaw: p.yaw, drop: d.at, dropStand: d.stand, from, to, pickLen, tripLen, surge, fare, mins, perMin: fare / mins, name: NAMES[Math.floor(this.r() * NAMES.length)] };
    });
    this.offersT = 30;
  }
  choose(i: number, car: Car | null) {
    const o = this.offers[i]; if (this.mode !== 'taxi' || this.phase !== 'offers' || !o || !car) return false;
    this.ride = o; this.lastOffer = this.offers.slice(); this.phase = 'pickup'; this.bumps = 0; this.rideT = 0; this.hold = 0;
    this.waiting = this.host.person(o.stand[0], o.stand[1], o.standYaw); this.waiting.set('phone', 0);
    this.place(this.pickM, o.pick); this.dropM.visible = false; this.host.sfx.click(); this.gpsT = 0; return true;
  }
  private place(m: THREE.Group, p: Pt) { m.position.set(p[0], 0, p[1]); m.visible = true; }
  private clearWaiting() { if (this.waiting) { this.host.drop(this.waiting); this.waiting = null; } }

  /* ---------- courier ---------- */
  private startCourier(car: Car) {
    const G = this.host.graph, depot: Pt = [DEPOT.x, DEPOT.z];
    const pts: { at: Pt; stand: Pt }[] = [];
    while (pts.length < 5) { const k = this.kerb(depot, 70, 360); if (pts.every((q) => Math.hypot(q.at[0] - k.at[0], q.at[1] - k.at[1]) > 45)) pts.push(k); }
    this.stops = pts.map((p, i) => ({ id: 'ABCDE'[i], at: p.at, stand: p.stand, name: this.hoodName(p.at), done: 0 }));
    const all: Pt[] = [depot, ...this.stops.map((s) => s.at)];
    this.dist = all.map((a) => all.map((b) => (a === b ? 0 : G.route(a, b).len)));
    const best = bestOrder(5, (i, j) => this.dist[i][j]);
    this.limit = Math.round(best.len / 8 + 5 * 6 + 25); this.runT = 0; this.yours = []; this.driven = 0; this.last = null;
    this.stops.forEach((s, i) => this.place(this.stopM[i], s.at));
    this.mode = 'courier'; this.phase = 'run'; this.gpsT = 0; this.host.sfx.ping();
  }
  private endCourier(quit: boolean, reason = '') {
    this.stopM.forEach((m) => (m.visible = false)); this.gps = [];
    const delivered = this.yours.length, d = (i: number, j: number) => this.dist[i][j];
    if (delivered) {
      const best = bestOrder(5, d), nn = nearestOrder(5, d), yourLen = tourLen(0, this.yours, d);
      const all = delivered === 5 && !quit && this.runT <= this.limit, bonus = all ? Math.round((this.limit - this.runT) * 2) : 0, paid = delivered * 35 + bonus;
      this.onCourier?.({ stops: this.stops, yours: this.yours.slice(), yourLen, best, nn, time: this.runT, limit: this.limit, driven: Math.round(this.driven), delivered, paid, bonus });
    }
    this.message = reason; this.mode = 'off';
  }

  /* ---------- every frame ---------- */
  update(dt: number, car: Car | null, hit: number) {
    // passengers who got out walk off and are tidied away
    for (let i = this.leaving.length - 1; i >= 0; i--) { const L = this.leaving[i]; L.t -= dt; L.p.root.position.x += L.dx * dt; L.p.root.position.z += L.dz * dt; L.p.update(dt); if (L.t <= 0) { this.host.drop(L.p); this.leaving.splice(i, 1); } }
    if (this.waiting) { this.waiting.update(dt); if (car && this.ride) { const s = this.waiting.root.position; if (Math.hypot(car.view.x - s.x, car.view.z - s.z) < 40) this.waiting.root.rotation.y = Math.atan2(car.view.x - s.x, car.view.z - s.z); } }
    const t = performance.now() / 1000;
    for (const m of [this.pickM, this.dropM, this.depotM, ...this.stopM]) if (m.visible) { const k = 1 + Math.sin(t * 3) * 0.06; (m.userData.ring as THREE.Mesh).scale.set(k, 1, k); }
    this.depotM.visible = this.mode === 'off' || this.mode === 'courier';
    if (this.mode === 'off') return;
    if (!car) { this.stop(this.mode === 'taxi' ? 'You left the cab, so your shift ended.' : 'You left the vehicle, so the run was cancelled.'); return; }
    const here: Pt = [car.view.x, car.view.z], slow = Math.abs(car.v) < 2.5;
    if (this.mode === 'taxi') {
      this.shift.t += dt;
      if (this.phase === 'offers') { this.offersT -= dt; if (this.offersT <= 0) this.newOffers(car); this.gps = []; return; }
      const o = this.ride!;
      if (this.phase === 'pickup') {
        const d = Math.hypot(here[0] - o.pick[0], here[1] - o.pick[1]);
        this.hold = d < 7 && slow ? this.hold + dt : 0;
        if (this.hold > 0.7) { this.clearWaiting(); this.host.sfx.door(); this.phase = 'ride'; this.rideT = 0; this.bumps = 0; this.pickM.visible = false; this.place(this.dropM, o.drop); this.gpsT = 0; }
      } else if (this.phase === 'ride') {
        this.rideT += dt; this.bumpT -= dt; if (hit > 2.5 && this.bumpT <= 0) { this.bumps++; this.bumpT = 1.2; }
        const d = Math.hypot(here[0] - o.drop[0], here[1] - o.drop[1]);
        this.hold = d < 7 && slow ? this.hold + dt : 0;
        if (this.hold > 0.7) this.finishRide(car);
      }
    } else if (this.mode === 'courier') {
      this.runT += dt; const p = car.view; if (this.last) this.driven += Math.hypot(p.x - this.last.x, p.z - this.last.z); this.last = (this.last ?? new THREE.Vector3()).copy(p);
      this.stops.forEach((s, i) => {
        if (s.done) return; const d = Math.hypot(here[0] - s.at[0], here[1] - s.at[1]);
        if (d < 7 && slow) { s.done = this.runT; this.yours.push(i + 1); this.stopM[i].visible = false; this.host.sfx.collect(); this.gpsT = 0; }
      });
      if (this.yours.length === 5) { this.endCourier(false); this.host.sfx.fanfare(); return; }
      if (this.runT > this.limit + 0.01 && this.runT - dt <= this.limit) this.message = 'Out of time: keep going, the parcels still pay, but no time bonus.';
    }
    this.gpsT -= dt; if (this.gpsT <= 0) { this.gpsT = 1; const tg = this.target(); if (tg) { const r = this.host.graph.route(here, tg); this.gps = [here, ...r.pts]; this.gpsLen = r.len; } else this.gps = []; }
  }
  private finishRide(car: Car) {
    const o = this.ride!, expected = o.tripLen / SPEED + 20, late = Math.max(0, this.rideT - expected);
    const rating = Math.max(1, 5 - this.bumps * 0.7 - late / 20), tip = Math.max(0, Math.round(o.fare * 0.25 * (rating - 3) / 2));
    const paid = o.fare + tip, mins = this.rideT / 60 + o.pickLen / SPEED / 60, perMin = paid / Math.max(0.2, mins);
    // the passenger gets out and walks to the pavement and away
    const p = this.host.person(o.drop[0], o.drop[1], 0), dx = o.dropStand[0] - o.drop[0], dz = o.dropStand[1] - o.drop[1], L = Math.hypot(dx, dz) || 1;
    p.root.rotation.y = Math.atan2(dx, dz); p.set('walk', 0); this.leaving.push({ p, t: 3, dx: (dx / L) * 1.3, dz: (dz / L) * 1.3 }); this.host.sfx.door();
    const best = this.lastOffer.reduce((a, b) => (b.perMin > a.perMin ? b : a), this.lastOffer[0]);
    this.shift.rides++; this.shift.earned += paid; this.host.sfx.cash();
    this.onRide?.({ offer: o, best, time: this.rideT, expected, bumps: this.bumps, tip, paid, perMin, others: this.lastOffer.slice() });
    this.ride = null; this.dropM.visible = false; this.phase = 'offers'; this.newOffers(car);
  }
  /** Where to drive next (for the GPS, the on-screen marker and the minimap). */
  target(): Pt | null {
    if (this.mode === 'taxi' && this.ride) return this.phase === 'pickup' ? this.ride.pick : this.ride.drop;
    // courier: no GPS. Choosing the order is the job; the letters stand on the map and in the street
    return null;
  }
}
