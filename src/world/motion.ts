// How people move and sit in the world, beyond their animation clips.
//  - Life: Perlin & Goldberg, "Improv: A System for Scripting Interactive Actors in Virtual Worlds" (SIGGRAPH 1996).
//    Layered coherent noise on a few bones keeps a standing character from freezing: breathing in the chest, small
//    drifts of the head, a slow sway of the upper body. Applied on top of whatever clip is playing.
//  - Gaze: after Lee, Badler & Badler, "Eyes Alive" (SIGGRAPH 2002). Gaze moves in jumps to a target, holds it for a
//    while (a skewed, roughly exponential dwell time), and returns; the head follows the eyes with a lag.
//  - Contact shadows: after Iwanicki, "Lighting Technology of The Last of Us" (SIGGRAPH 2013), where characters are
//    approximated by simple shapes that darken the ground under them. Here each person is a soft ellipse of
//    occlusion on the ground, longer along the way they face, all drawn in one instanced call.
import * as THREE from 'three';

/** 1D gradient noise (Perlin, 1985), smooth and repeatable, in about [-1, 1]. */
export function noise1(x: number, seed = 0) {
  const i = Math.floor(x), f = x - i, g = (n: number) => { const s = Math.sin((n + seed * 57.13) * 127.1) * 43758.5453; return (s - Math.floor(s)) * 2 - 1; };
  const a = g(i) * f, b = g(i + 1) * (f - 1), u = f * f * f * (f * (f * 6 - 15) + 10);
  return (a + (b - a) * u) * 2;
}

/** How much procedural life each clip gets: full when standing, little while walking (the clip already moves the
 *  body), none when running or driving. */
export const LIFE: Record<string, number> = { idle: 1, phone: 0.7, talk: 0.6, chat: 0.6, argue: 0.4, sit: 0.7, sitTalk: 0.5, type: 0.5, cooler: 0.8, point: 0.4, clap: 0.3, wave: 0.3, handshake: 0.3, walk: 0.25, jog: 0, run: 0, drive: 0.4 };

/** Improv-style life for a skeleton: call after the clip has posed it (and before any look-at). */
export class Life {
  private t = Math.random() * 100; private seed = Math.random() * 1000;
  constructor(private root: THREE.Object3D, private chest: THREE.Object3D | null, private neck: THREE.Object3D | null, private head: THREE.Object3D | null) {}
  private q = new THREE.Quaternion(); private e = new THREE.Euler(); private rq = new THREE.Quaternion(); private pq = new THREE.Quaternion();
  /** amount: 1 standing still, lower while walking (the clip already moves the body), 0 off. */
  apply(dt: number, amount: number) {
    this.t += dt; if (amount <= 0) return;
    const t = this.t, s = this.seed;
    // breathing: ~14 breaths a minute, chest rises and falls
    const breathe = Math.sin(t * 2 * Math.PI * 0.23 + s) * 0.018 * amount;
    // slow sway of the upper body, and head drifts at two speeds (a slow wander plus small quick corrections)
    const swayZ = noise1(t * 0.17, s) * 0.025 * amount, swayX = noise1(t * 0.13, s + 3) * 0.015 * amount;
    const hy = (noise1(t * 0.21, s + 7) * 0.09 + noise1(t * 0.9, s + 9) * 0.015) * amount, hx = (noise1(t * 0.19, s + 11) * 0.05 + noise1(t * 1.1, s + 13) * 0.01) * amount;
    this.root.getWorldQuaternion(this.rq);
    this.rot(this.chest, breathe + swayX, 0, swayZ);
    this.rot(this.neck, hx * 0.4, hy * 0.4, 0);
    this.rot(this.head, hx * 0.6, hy * 0.6, 0);
  }
  /** Rotate a bone by small angles about the character's own axes (x right, y up, z forward), whatever its rig's bone axes. */
  private rot(b: THREE.Object3D | null, x: number, y: number, z: number) {
    if (!b || !b.parent) return; b.parent.getWorldQuaternion(this.pq);
    // the rotation in the parent's frame: parent⁻¹ · root · R · root⁻¹ · parent
    this.q.setFromEuler(this.e.set(x, y, z)).premultiply(this.rq).multiply(this.rq.clone().invert()).premultiply(this.pq.clone().invert()).multiply(this.pq);
    b.quaternion.premultiply(this.q);
  }
}

/**
 * Eyes Alive-style gaze timing: holds a target for a dwell time drawn from a skewed distribution (most glances are
 * short, a few are long), then glances back to rest. `pick` supplies the next thing worth looking at, or null.
 */
export class Gaze {
  private hold = 0; private target: THREE.Vector3 | null = null;
  update(dt: number, pick: () => THREE.Vector3 | null): THREE.Vector3 | null {
    this.hold -= dt;
    if (this.hold <= 0) {
      // alternate between looking at something and resting forward; dwell ~ 0.6 + exponential(mean 1.6 s)
      this.target = this.target ? null : pick();
      this.hold = (this.target ? 0.6 : 1.2) - Math.log(1 - Math.random() * 0.98) * (this.target ? 1.6 : 1.8);
    }
    return this.target;
  }
}

/** Soft ellipses of occlusion where people meet the ground: one instanced draw call for everybody. */
export class ContactShadows {
  mesh: THREE.InstancedMesh; private n = 0; private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private s = new THREE.Vector3(); private p = new THREE.Vector3(); private Y = new THREE.Vector3(0, 1, 0);
  private strength: THREE.InstancedBufferAttribute;
  constructor(scene: THREE.Scene, private max = 320) {
    const g = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.strength = new THREE.InstancedBufferAttribute(new Float32Array(max), 1); g.setAttribute('aK', this.strength);
    const mat = new THREE.ShaderMaterial({
      uniforms: { uK: { value: 0.5 } },
      vertexShader: 'attribute float aK; varying vec2 vUv; varying float vK; void main() { vUv = uv; vK = aK; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }',
      // occlusion falls off smoothly from the centre: dense under the feet, a faint halo further out
      fragmentShader: 'uniform float uK; varying vec2 vUv; varying float vK; void main() { float r = length((vUv - 0.5) * 2.0); float o = (1.0 - smoothstep(0.0, 1.0, r)); o = o * o * (0.55 + 0.45 * (1.0 - smoothstep(0.0, 0.45, r))); gl_FragColor = vec4(0.0, 0.0, 0.0, o * uK * vK); }',
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    this.mesh = new THREE.InstancedMesh(g, mat, max); this.mesh.frustumCulled = false; this.mesh.renderOrder = 1; this.mesh.count = 0; this.mesh.name = 'contact-shadows';
    scene.add(this.mesh);
  }
  set intensity(k: number) { (this.mesh.material as THREE.ShaderMaterial).uniforms.uK.value = k; }
  begin() { this.n = 0; }
  /** One person at feet (x, y, z) facing yaw; w across, l along; k in [0, 1]. */
  add(x: number, y: number, z: number, yaw: number, w = 0.75, l = 0.95, k = 1) {
    if (this.n >= this.max) return;
    this.m.compose(this.p.set(x, y + 0.025, z), this.q.setFromAxisAngle(this.Y, yaw), this.s.set(w, 1, l)); this.mesh.setMatrixAt(this.n, this.m);
    this.strength.setX(this.n, k); this.n++;
  }
  end() { this.mesh.count = this.n; this.mesh.instanceMatrix.needsUpdate = true; this.strength.needsUpdate = true; }
}
