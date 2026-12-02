// Third-person camera rig: damped follow, sphere-cast collision, and scripted shots (conversation, celebration).
import * as THREE from 'three';
import type { Physics } from './physics';

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
type Shot = { from: THREE.Vector3; fromLook: THREE.Vector3; pos: () => THREE.Vector3; look: () => THREE.Vector3; t: number; dur: number; hold: boolean; done?: () => void };

export class CameraRig {
  yaw = 0.77; pitch = 0.38; dist = 10; private curDist = 10;
  private focus = new THREE.Vector3(); private look = new THREE.Vector3(); private inited = false;
  shot: Shot | null = null; private returning: Shot | null = null;
  /** Screen shake as "trauma" (Eiserloh, "Juicing Your Cameras With Math", GDC 2016): hits add trauma in [0, 1],
   *  it decays steadily, and the shake is trauma squared times smooth noise, so small knocks barely register and big
   *  crashes really rattle. FOV kick: extra degrees of field of view that ease in and out (speed and boost). */
  trauma = 0; fovExtra = 0; private fovNow = 0; private baseFov: number; private st = Math.random() * 100;
  constructor(public cam: THREE.PerspectiveCamera, private phys: Physics) { this.baseFov = cam.fov; }
  addTrauma(k: number) { this.trauma = Math.min(1, this.trauma + k); }
  private juice(dt: number) {
    this.trauma = Math.max(0, this.trauma - dt * 1.1); this.st += dt * 22;
    const sh = this.trauma * this.trauma;
    if (sh > 1e-4) {
      const n = (o: number) => Math.sin(this.st * 1.31 + o) * 0.6 + Math.sin(this.st * 2.17 + o * 2.3) * 0.4;
      this.cam.position.add(new THREE.Vector3(n(1), n(7), n(13)).multiplyScalar(sh * 0.45)); this.cam.rotateZ(n(19) * sh * 0.06);
    }
    this.fovNow += (this.fovExtra - this.fovNow) * (1 - Math.exp(-dt * 4));
    const f = this.baseFov + this.fovNow; if (Math.abs(this.cam.fov - f) > 0.01) { this.cam.fov = f; this.cam.updateProjectionMatrix(); }
  }

  /** Follow target (interpolated player feet). */
  update(dt: number, target: THREE.Vector3) {
    const head = target.clone().add(new THREE.Vector3(0, 1.75, 0));
    if (!this.inited) { this.focus.copy(head); this.inited = true; }
    const k = 1 - Math.exp(-dt * 14); this.focus.lerp(head, k);
    const dir = new THREE.Vector3(Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), Math.cos(this.yaw) * Math.cos(this.pitch));
    const free = this.phys.sphereCast(this.focus, dir, this.dist);
    const want = Math.max(1.6, Math.min(this.dist, free - 0.1));
    this.curDist = want < this.curDist ? want : this.curDist + (want - this.curDist) * (1 - Math.exp(-dt * 4)); // pull in fast, ease out
    const followPos = this.focus.clone().addScaledVector(dir, this.curDist);
    if (this.shot) {
      const s = this.shot; s.t = Math.min(1, s.t + dt / s.dur); const e = ease(s.t);
      this.cam.position.lerpVectors(s.from, s.pos(), e); this.look.lerpVectors(s.fromLook, s.look(), e); this.cam.lookAt(this.look);
      if (s.t >= 1 && s.done) { const d = s.done; s.done = undefined; d(); }
      if (s.t >= 1 && !s.hold) this.shot = null;
      this.juice(dt); return;
    }
    if (this.returning) {
      const s = this.returning; s.t = Math.min(1, s.t + dt / s.dur); const e = ease(s.t);
      this.cam.position.lerpVectors(s.from, followPos, e); this.look.lerpVectors(s.fromLook, this.focus, e); this.cam.lookAt(this.look);
      if (s.t >= 1) this.returning = null; this.juice(dt); return;
    }
    this.cam.position.copy(followPos); this.look.copy(this.focus); this.cam.lookAt(this.focus);
    this.juice(dt);
  }
  /** Ease the camera to a scripted shot; `hold` keeps it there until release(). */
  play(pos: () => THREE.Vector3, look: () => THREE.Vector3, dur: number, hold: boolean, done?: () => void) {
    this.returning = null;
    this.shot = { from: this.cam.position.clone(), fromLook: this.look.clone(), pos, look, t: 0, dur, hold, done };
  }
  release(dur = 0.8) {
    if (!this.shot) return;
    this.returning = { from: this.cam.position.clone(), fromLook: this.look.clone(), pos: () => this.cam.position, look: () => this.focus, t: 0, dur, hold: false };
    this.shot = null;
  }
  get busy() { return !!this.shot; }
}
