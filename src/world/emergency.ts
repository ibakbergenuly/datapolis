// City emergencies (v0.28): the world changes and you respond against the clock.
//  - Storm: rain around the camera, lightning and thunder, greyer fog and slippery roads (lower grip).
//  - Blackout: street lights and windows out across the city until the faulty substation is reset.
//  - Harbour flood: water rising over the east end of Harbour Road until the flood gates are shut.
// The data decisions and the driving are run as missions (missions.ts); this file is the world side.
import * as THREE from 'three';

export class Weather {
  level = 0; private target = 0; private drops: THREE.LineSegments; private pos: Float32Array; private n = 2400; private next = 4;
  onFlash: (() => void) | null = null; onThunder: ((dist: number) => void) | null = null;
  constructor(scene: THREE.Scene) {
    this.pos = new Float32Array(this.n * 6);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.drops = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xb9c7d6, transparent: true, opacity: 0, depthWrite: false }));
    this.drops.frustumCulled = false; this.drops.visible = false; scene.add(this.drops);
    for (let i = 0; i < this.n; i++) this.respawn(i, new THREE.Vector3(), true);
  }
  set storm(on: boolean) { this.target = on ? 1 : 0; }
  get stormy() { return this.target > 0; }
  private respawn(i: number, c: THREE.Vector3, anyHeight = false) {
    const x = c.x + (Math.random() - 0.5) * 70, z = c.z + (Math.random() - 0.5) * 70, y = c.y + (anyHeight ? Math.random() * 40 - 10 : 25 + Math.random() * 6);
    this.pos.set([x, y, z, x + 0.25, y + 0.9, z + 0.1], i * 6);
  }
  update(dt: number, cam: THREE.Vector3) {
    this.level += (this.target - this.level) * Math.min(1, dt * 0.35);
    this.drops.visible = this.level > 0.02; (this.drops.material as THREE.LineBasicMaterial).opacity = this.level * 0.45;
    if (this.drops.visible) {
      const fall = 26 * dt, wind = 3 * dt;
      for (let i = 0; i < this.n; i++) {
        const o = i * 6; for (const k of [0, 3]) { this.pos[o + k] -= wind; this.pos[o + k + 1] -= fall; }
        const dx = this.pos[o] - cam.x, dz = this.pos[o + 2] - cam.z;
        if (this.pos[o + 1] < 0 || Math.abs(dx) > 36 || Math.abs(dz) > 36) this.respawn(i, cam);
      }
      (this.drops.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    }
    // lightning every 6-16 s at full storm; thunder follows, later and softer when it is far
    if (this.level > 0.6) { this.next -= dt; if (this.next <= 0) { this.next = 6 + Math.random() * 10; this.onFlash?.(); this.onThunder?.(Math.random()); } }
  }
}

/** Rising water over a rectangle of the city: a translucent sheet with a slow ripple. */
export class Flood {
  level = 0; target = 0; mesh: THREE.Mesh;
  constructor(scene: THREE.Scene, public x0: number, public x1: number, public z0: number, public z1: number) {
    const mat = new THREE.MeshStandardMaterial({ color: 0x35586a, roughness: 0.06, metalness: 0.35, transparent: true, opacity: 0.5, depthWrite: false });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, z1 - z0, 1, 1).rotateX(-Math.PI / 2), mat);
    this.mesh.position.set((x0 + x1) / 2, -0.2, (z0 + z1) / 2); this.mesh.visible = false; this.mesh.renderOrder = 2; scene.add(this.mesh);
  }
  inside(x: number, z: number) { return this.level > 0.05 && x > this.x0 && x < this.x1 && z > this.z0 && z < this.z1; }
  update(dt: number, t: number) {
    this.level += Math.sign(this.target - this.level) * Math.min(Math.abs(this.target - this.level), dt * (this.target > this.level ? 0.012 : 0.08));
    this.mesh.visible = this.level > 0.01; this.mesh.position.y = this.level - 0.05 + Math.sin(t * 0.9) * 0.015;
  }
}
