// Third-person camera rig: damped follow, sphere-cast collision, and scripted shots (conversation, celebration).
import * as THREE from 'three';
import type { Physics } from './physics';

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
type Shot = { from: THREE.Vector3; fromLook: THREE.Vector3; pos: () => THREE.Vector3; look: () => THREE.Vector3; t: number; dur: number; hold: boolean; done?: () => void };

export class CameraRig {
  yaw = 0.77; pitch = 0.38; dist = 10; private curDist = 10;
  private focus = new THREE.Vector3(); private look = new THREE.Vector3(); private inited = false;
  shot: Shot | null = null; private returning: Shot | null = null;
  constructor(public cam: THREE.PerspectiveCamera, private phys: Physics) {}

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
      return;
    }
    if (this.returning) {
      const s = this.returning; s.t = Math.min(1, s.t + dt / s.dur); const e = ease(s.t);
      this.cam.position.lerpVectors(s.from, followPos, e); this.look.lerpVectors(s.fromLook, this.focus, e); this.cam.lookAt(this.look);
      if (s.t >= 1) this.returning = null; return;
    }
    this.cam.position.copy(followPos); this.look.copy(this.focus); this.cam.lookAt(this.focus);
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
