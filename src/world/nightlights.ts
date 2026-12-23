// Real light at night: a handful of point lights that move to the street lamps nearest the player, and a headlight for
// the car being driven. The number of lights never changes while playing, so shaders are not rebuilt at dusk.
import * as THREE from 'three';

export class NightLights {
  private pts: THREE.PointLight[] = []; private head: THREE.SpotLight; private t = 0; private at: number[] = [];
  constructor(scene: THREE.Scene, private lamps: number[][], n: number) {
    for (let i = 0; i < n; i++) { const l = new THREE.PointLight(0xffcf8f, 0, 19, 1.6); scene.add(l); this.pts.push(l); this.at.push(-1); }
    this.head = new THREE.SpotLight(0xfff0d0, 0, 46, 0.5, 0.65, 1.2); scene.add(this.head, this.head.target);
  }
  /** Low quality has no real lights at all (switching rebuilds the shaders once). */
  enable(on: boolean) { for (const l of this.pts) l.visible = on; this.head.visible = on; }
  update(dt: number, focus: THREE.Vector3, level: number, night: number, car: { view: THREE.Vector3; viewYaw: number; hz: number } | null, lamps = 1) {
    this.t -= dt;
    if (this.t <= 0 && level > 0.02) {
      this.t = 0.2; const near: [number, number][] = [];
      this.lamps.forEach(([x, z], i) => { const d = (x - focus.x) ** 2 + (z - focus.z) ** 2; if (d < 1600) near.push([d, i]); });
      const want = near.sort((a, b) => a[0] - b[0]).slice(0, this.pts.length).map((q) => q[1]);
      // a light keeps its lamp while that lamp is still wanted; only the others move, once they have faded out
      this.at = this.at.map((a) => (want.includes(a) ? a : -1)); const free = want.filter((i) => !this.at.includes(i));
      this.at.forEach((a, k) => { if (a < 0 && this.pts[k].intensity < 1.5 && free.length) { const i = free.shift()!; this.at[k] = i; this.pts[k].position.set(this.lamps[i][0], 4.3, this.lamps[i][1]); } });
    }
    this.pts.forEach((l, k) => { const goal = this.at[k] >= 0 ? level * 34 : 0; l.intensity += (goal - l.intensity) * Math.min(1, dt * 6); });
    this.head.intensity = car ? night * 70 * lamps : 0;
    if (car) { const s = Math.sin(car.viewYaw), c = Math.cos(car.viewYaw); this.head.position.set(car.view.x + s * (car.hz + 0.1), car.view.y + 0.9, car.view.z + c * (car.hz + 0.1)); this.head.target.position.set(car.view.x + s * (car.hz + 14), car.view.y + 0.1, car.view.z + c * (car.hz + 14)); this.head.target.updateMatrixWorld(); }
  }
}
