// Rapier physics: static city colliders, a kinematic character controller for the player, camera sphere casts.
// Pattern follows iwolski99/ThreeJS-Game-Template's character motor; code written fresh.
import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';

export type Box = { x0: number; x1: number; z0: number; z1: number; y0?: number; h: number };

export class Physics {
  world!: RAPIER.World; body!: RAPIER.RigidBody; collider!: RAPIER.Collider; ctrl!: RAPIER.KinematicCharacterController;
  private ball!: RAPIER.Ball;
  vy = 0; grounded = true; readonly radius = 0.35; readonly half = 0.5;
  /** Load the WebAssembly module once, before the world is built. */
  static async load() { await RAPIER.init(); }
  constructor() { this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 }); this.ball = new RAPIER.Ball(0.3); }

  ground!: RAPIER.Collider;
  addGround() { this.ground = this.world.createCollider(RAPIER.ColliderDesc.cuboid(300, 0.5, 300).setTranslation(0, -0.5, 0)); }
  addBoxes(boxes: Box[]) {
    for (const b of boxes) {
      const y0 = b.y0 ?? 0, hx = (b.x1 - b.x0) / 2, hz = (b.z1 - b.z0) / 2, hy = b.h / 2;
      if (hx <= 0 || hz <= 0 || hy <= 0) continue;
      this.world.createCollider(RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(b.x0 + hx, y0 + hy, b.z0 + hz));
    }
  }
  addPlayer(x: number, z: number) {
    this.body = this.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(x, this.half + this.radius + 0.05, z));
    this.collider = this.world.createCollider(RAPIER.ColliderDesc.capsule(this.half, this.radius), this.body);
    const c = this.world.createCharacterController(0.02);
    c.setUp({ x: 0, y: 1, z: 0 }); c.setMaxSlopeClimbAngle((45 * Math.PI) / 180); c.setMinSlopeSlideAngle((50 * Math.PI) / 180);
    c.enableAutostep(0.42, 0.2, true); c.enableSnapToGround(0.35); c.setSlideEnabled(true);
    this.ctrl = c;
  }
  /** Move the player capsule by a desired horizontal displacement for one fixed step. */
  step(dx: number, dz: number, jump: boolean, dt: number) {
    if (this.grounded && jump) this.vy = 5.2;
    this.vy = this.grounded && this.vy <= 0 ? -1 : this.vy - 9.81 * dt * 1.6;
    this.ctrl.computeColliderMovement(this.collider, { x: dx, y: this.vy * dt, z: dz });
    const m = this.ctrl.computedMovement(), p = this.body.translation();
    this.body.setNextKinematicTranslation({ x: p.x + m.x, y: p.y + m.y, z: p.z + m.z });
    this.grounded = this.ctrl.computedGrounded(); if (this.grounded && this.vy < 0) this.vy = 0;
    this.world.step();
  }
  teleport(x: number, z: number) { this.body.setTranslation({ x, y: this.half + this.radius + 0.05, z }, true); this.body.setNextKinematicTranslation({ x, y: this.half + this.radius + 0.05, z }); this.vy = 0; }
  /** Feet position of the player. */
  feet(out: THREE.Vector3) { const p = this.body.translation(); return out.set(p.x, p.y - this.half - this.radius, p.z); }
  /** Collider the camera ignores (the car being driven); the player's own collider otherwise. */
  camExclude: RAPIER.Collider | null = null;
  /** Distance a 0.3 m sphere can travel from `from` along unit `dir` before touching the city. */
  sphereCast(from: THREE.Vector3, dir: THREE.Vector3, max: number, exclude?: RAPIER.Collider): number {
    const hit = this.world.castShape(from, { x: 0, y: 0, z: 0, w: 1 }, dir, this.ball, 0, max, true, undefined, undefined, exclude ?? this.camExclude ?? this.collider);
    return hit ? (hit as any).time_of_impact ?? (hit as any).timeOfImpact ?? max : max;
  }
}
