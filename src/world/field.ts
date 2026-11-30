// Field work: case steps played in the city. The case's seeded generator stays the source of truth; the player
// gathers its values by doing the investigation (playing the claw machine, asking shoppers), then the case resumes.
import * as THREE from 'three';

export type FieldKind = 'claw' | 'survey' | 'sky';
type Char = { root: THREE.Object3D; set(s: any, fade?: number, speed?: number): void; update(dt: number, every?: number): void; setLOD?(far: boolean): void; lookAt?(t: THREE.Vector3 | null, dt: number): void };
export type FieldEvent = { count: number; total: number; text?: string; value?: number; win?: boolean };
export interface FieldHost {
  scene: THREE.Scene;
  clawMachine: THREE.Group | null; // the arcade's claw machine (city.dyn.claw)
  observatory?: { x: number; z: number; aim(p: THREE.Vector3 | null): void }; // the Gauss Observatory: where it stands, and pointing its telescope
  makeShopper(i: number): Char;
  sfx: { click(): void; collect(): void; talk(): void };
  reduceMotion(): boolean;
}
type Spot = { x: number; z: number; ry: number; done: boolean; ch?: Char; mark?: THREE.Sprite; talkT?: number };

const REACH = 2.3;
/** Shopper positions in Bootstrap Bazaar (x, z, facing): in front of the stalls and along the aisle. */
const SHOPPERS: [number, number, number][] = [
  [-6.6, -71.5, -Math.PI / 2], [-6.6, -64.6, -Math.PI / 2], [-6.4, -59, -Math.PI / 2], [6.6, -70.8, Math.PI / 2], [2.6, -67.2, 0.6],
  [-2.3, -61.8, 2.4], [1.9, -57.4, -2.8], [-3.6, -74.6, 0.3], [4.9, -62.4, -1.2], [-0.4, -77.6, 0],
];
/** What each shopper says; {v} is the amount from the case data, unchanged. */
const LINES = ['£{v}. Mostly fruit and veg.', 'About £{v}, I think. Let me check… yes, £{v}.', '£{v}! It’s my sister’s birthday.', 'Just £{v}. I only came for bread.',
  '£{v} so far, and I’m not done yet.', 'Er, £{v}. Don’t tell my partner.', '£{v}. The cheese stall got me again.', '£{v} on spices and a plant.', 'Only £{v}. Just browsing, really.', '£{v}. Weekly shop.'];

/** Where a sky position (ecliptic longitude and latitude, degrees) appears above the observatory at (ox, oz): a point on a
 *  110 m dome of sky to the north, so the asteroid's track draws an arc you can see from the lawn. `ref` is the first sighting. */
export function skyPoint(lam: number, beta: number, ref: number, ox: number, oz: number) {
  const az = Math.PI - 0.32 + (lam - ref) * 0.05, alt = 0.42 + (beta - 3) * 0.1, R = 110;
  return new THREE.Vector3(ox + Math.sin(az) * R * Math.cos(alt), 7 + R * Math.sin(alt), oz + Math.cos(az) * R * Math.cos(alt));
}
/** A glowing dot for the sky (drawn over fog), with an optional label under it. */
export function skyDot(color: string, label = '', size = 2.4) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 256; const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(128, 96, 2, 128, 96, 60); grd.addColorStop(0, '#ffffff'); grd.addColorStop(0.25, color); grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd; g.beginPath(); g.arc(128, 96, 60, 0, 7); g.fill();
  if (label) { g.font = '700 34px system-ui, sans-serif'; g.textAlign = 'center'; g.lineWidth = 6; g.strokeStyle = 'rgba(10,16,28,.85)'; g.strokeText(label, 128, 200); g.fillStyle = '#ffffff'; g.fillText(label, 128, 200); }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false, fog: false, transparent: true })); s.scale.set(size * 2.2, size * 2.2, 1); s.renderOrder = 7; return s;
}

function badge(text: string, bg: string, fg = '#141b28'): THREE.Sprite {
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d')!;
  g.fillStyle = bg; g.beginPath(); g.arc(64, 64, 54, 0, 7); g.fill(); g.lineWidth = 8; g.strokeStyle = 'rgba(20,27,40,.85)'; g.stroke();
  g.fillStyle = fg; g.font = '800 72px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 64, 70);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false, fog: false })); s.scale.setScalar(0.62); s.renderOrder = 5; return s;
}

export class FieldWork {
  near = -1; count = 0; total: number; private spots: Spot[] = []; private t = 0;
  // claw machine animation
  private queue = 0; private goT = -1; private head?: THREE.Group; private prize?: THREE.Mesh; private win = false; private stars: THREE.Sprite[] = [];
  constructor(public kind: FieldKind, private st: any, private host: FieldHost, private on: { progress(e: FieldEvent): void; done(): void }) {
    if (kind === 'claw') {
      this.total = st.plays.length;
      const m = host.clawMachine; const p = m ? m.position : new THREE.Vector3(72.8, 0, -35.8);
      this.spots = [{ x: p.x, z: p.z + 1.8, ry: Math.PI, done: false }];
      if (m) {
        const head = new THREE.Group(), metal = new THREE.MeshStandardMaterial({ color: 0xd9b44a, metalness: 0.8, roughness: 0.28 });
        const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1, 6), metal); cable.position.y = 0.5; head.add(cable);
        const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 0.12, 10), metal); head.add(hub);
        for (let k = 0; k < 3; k++) { const a = (k / 3) * Math.PI * 2, prong = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.26, 0.03), metal); prong.position.set(Math.cos(a) * 0.09, -0.14, Math.sin(a) * 0.09); prong.rotation.set(Math.sin(a) * 0.35, 0, -Math.cos(a) * 0.35); head.add(prong); }
        head.position.set(0, 2.95, 0); m.add(head); this.head = head;
        const prize = new THREE.Mesh(new THREE.SphereGeometry(0.13, 14, 10), new THREE.MeshStandardMaterial({ color: 0x3fd69a, emissive: 0x3fd69a, emissiveIntensity: 0.35, roughness: 0.5 })); prize.visible = false; m.add(prize); this.prize = prize;
      }
    } else if (kind === 'sky') {
      // the telescope: stand at the observatory door; each go records one clear night's position of the asteroid
      this.total = st.nights.length; const o = host.observatory ?? { x: -270, z: 27, aim: () => {} };
      this.spots = [{ x: o.x, z: o.z + 9.7, ry: Math.PI, done: false }];
    } else {
      this.total = st.s10.length;
      this.spots = SHOPPERS.slice(0, this.total).map(([x, z, ry], i) => {
        const ch = host.makeShopper(i); ch.root.position.set(x, 0.14, z); ch.root.rotation.y = ry; ch.set(i % 3 === 1 ? 'phone' : 'idle', 0); host.scene.add(ch.root);
        const mark = badge('?', '#ffc531'); mark.position.set(x, 2.35, z); host.scene.add(mark);
        return { x, z, ry, done: false, ch, mark };
      });
    }
  }
  /** Where the beam and objective marker point: the machine, or the nearest shopper not yet asked. */
  target(px: number, pz: number): [number, number] | null {
    let best: Spot | null = null, bd = 1e9;
    for (const s of this.spots) { if (s.done && this.kind === 'survey') continue; const d = Math.hypot(s.x - px, s.z - pz); if (d < bd) { bd = d; best = s; } }
    return best ? [best.x, best.z] : null;
  }
  get finished() { return this.count >= this.total; }
  /** The E prompt, when the player is in reach of something to do. */
  prompt(): { who: string; what: string } | null {
    if (this.near < 0 || this.finished) return null;
    if (this.kind === 'sky') return { who: 'Use the telescope', what: `${this.count} of ${this.total} nights recorded${this.queue ? ' · observing…' : ' · E for the next night'}` };
    return this.kind === 'claw' ? { who: 'Play a test go', what: `${this.count} of ${this.total} recorded${this.queue ? ' · playing…' : ' · hold E or Play next 10'}` } : { who: 'Ask this shopper', what: `How much did you spend today? · ${this.count} of ${this.total} asked` };
  }
  update(dt: number, p: THREE.Vector3, driving: boolean) {
    this.t += dt; this.near = -1;
    if (!driving) { let bd = REACH; this.spots.forEach((s, i) => { if (this.kind === 'survey' && s.done) return; const d = Math.hypot(s.x - p.x, s.z - p.z); if (d < bd) { bd = d; this.near = i; } }); }
    if (this.kind === 'claw') this.updateClaw(dt); else if (this.kind === 'sky') this.updateSky(dt);
    for (const s of this.spots) {
      if (!s.ch) continue;
      const d = Math.hypot(s.x - p.x, s.z - p.z);
      if (s.talkT != null && s.talkT > 0) {
        s.talkT -= dt; const want = Math.atan2(p.x - s.x, p.z - s.z); let dd = want - s.ch.root.rotation.y; dd = Math.atan2(Math.sin(dd), Math.cos(dd)); s.ch.root.rotation.y += dd * Math.min(1, dt * 4);
        if (s.talkT <= 0) s.ch.set('idle', 0.4);
      }
      s.ch.lookAt?.(d < 6 ? new THREE.Vector3(p.x, 1.6, p.z) : null, dt);
      s.ch.setLOD?.(d > 22); s.ch.update(dt, d > 60 ? 3 : 1);
      if (s.mark) { s.mark.position.y = 2.35 + (this.host.reduceMotion() ? 0 : Math.sin(this.t * 2.2 + s.x) * 0.07); if (s.done && s.mark.material.opacity > 0) { s.mark.material.opacity = Math.max(0, s.mark.material.opacity - dt * 0.35); s.mark.visible = s.mark.material.opacity > 0; } }
    }
  }
  /** E pressed: one claw go, or ask the shopper in reach. */
  interact(): boolean {
    if (this.near < 0 || this.finished) return false;
    if (this.kind === 'claw' || this.kind === 'sky') { if (this.count + this.queue < this.total) this.queue++; return true; }
    const s = this.spots[this.near]; if (s.done) return false;
    s.done = true; const v: number = this.st.s10[this.near]; this.st.asked = (this.st.asked || []).concat(this.near);
    s.ch!.set('talk', 0.3, 1); s.talkT = 2.6; this.host.sfx.talk();
    if (s.mark) { s.mark.material.map?.dispose(); const tick = badge('✓', '#3fd69a'); s.mark.material.map = tick.material.map; s.mark.material.needsUpdate = true; }
    this.count++; const text = '“' + LINES[this.near % LINES.length].replaceAll('{v}', v.toFixed(2)) + '”';
    this.on.progress({ count: this.count, total: this.total, text, value: v });
    if (this.finished) setTimeout(() => this.on.done(), 1200);
    return true;
  }
  /** The claw: queue goes up to the next multiple of ten (the case records plays ten at a time). */
  playBatch(): boolean { if (this.kind === 'sky' && this.near >= 0 && !this.finished) { this.queue = this.total - this.count; return true; } if (this.kind !== 'claw' || this.near < 0 || this.finished) return false; const upTo = Math.min(this.total, (Math.floor((this.count + this.queue) / 10) + 1) * 10); this.queue = upTo - this.count; return true; }
  private updateClaw(dt: number) {
    // the first ten goes play slowly enough to watch the claw; after that, quicker
    const fast = this.host.reduceMotion(), D = fast ? 0.35 : this.count < 10 ? 0.95 : 0.55;
    if (this.goT < 0 && this.queue > 0 && !this.finished) { this.goT = 0; this.win = !!this.st.plays[this.count]; this.host.sfx.click(); }
    if (this.goT < 0) return;
    this.goT += dt; const k = Math.min(1, this.goT / D);
    // down (0–0.4), grab (0.4–0.55), up (0.55–1); a win lifts a prize with it
    const y = k < 0.4 ? 2.95 - (k / 0.4) * 1.3 : k < 0.55 ? 1.65 : 1.65 + ((k - 0.55) / 0.45) * 1.3;
    if (this.head) this.head.position.y = y;
    if (this.prize) { this.prize.visible = this.win && k >= 0.5 && k < 0.98; this.prize.position.set(0, y - 0.32, 0); }
    if (k >= 1) {
      this.goT = -1; this.queue = Math.max(0, this.queue - 1); this.count++;
      if (this.win) this.host.sfx.collect();
      this.st.seenField = this.count;
      this.on.progress({ count: this.count, total: this.total, win: this.win });
      if (this.finished) { this.queue = 0; setTimeout(() => this.on.done(), 900); }
    }
  }
  /** One night: swing the dome round to the asteroid, then mark where it was. */
  private updateSky(dt: number) {
    const o = this.host.observatory; if (!o) return;
    const D = this.host.reduceMotion() ? 0.3 : 1.3;
    if (this.goT < 0 && this.queue > 0 && !this.finished) { const n = this.st.nights[this.count]; o.aim(skyPoint(n.lam, n.beta, this.st.lamRef, o.x, o.z)); this.goT = 0; this.host.sfx.click(); }
    if (this.goT < 0) return;
    this.goT += dt; if (this.goT < D) return;
    const n = this.st.nights[this.count], dot = skyDot('#cfe3ff', `day ${n.t}`, 4); dot.position.copy(skyPoint(n.lam, n.beta, this.st.lamRef, o.x, o.z)); this.host.scene.add(dot); this.stars.push(dot);
    this.goT = -1; this.queue = Math.max(0, this.queue - 1); this.count++; this.host.sfx.collect();
    this.on.progress({ count: this.count, total: this.total, value: n.lam, text: `Day ${n.t}: longitude ${n.lam.toFixed(2)}°` });
    if (this.finished) { this.queue = 0; setTimeout(() => this.on.done(), 900); }
  }
  dispose() {
    for (const s of this.stars) { s.material.map?.dispose(); s.material.dispose(); s.removeFromParent(); } this.stars = []; this.host.observatory?.aim(null);
    this.head?.removeFromParent(); this.prize?.removeFromParent();
    for (const s of this.spots) { if (s.ch) s.ch.root.removeFromParent(); if (s.mark) { s.mark.material.map?.dispose(); s.mark.material.dispose(); s.mark.removeFromParent(); } }
    this.spots = [];
  }
}
