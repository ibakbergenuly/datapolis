// Real wheels for the vehicles. The models are single meshes with their wheels moulded in, so when a model loads its
// wheels are cut out of the body (every triangle inside a wheel's cylinder) and replaced by one shared wheel that can
// roll and steer. The arch behind is closed with a dark well.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Kind } from './vehicle';

/** Axles: z of the axle, wheel radius, half-length of the moulded wheel to cut (the models are stretched, so their wheels are not quite round), steered. */
type Axle = [z: number, r: number, cut: number, steer: boolean];
const two = (f: number, b: number, r: number, cut: number): Axle[] => [[f, r, cut, true], [b, r, cut, false]];
export const AXLES: Record<Kind, Axle[]> = {
  sedan: two(1.485, -1.325, 0.325, 0.355), sports: two(1.27, -1.39, 0.34, 0.36), suv: two(1.545, -1.39, 0.4, 0.47), taxi: two(1.41, -1.35, 0.33, 0.375),
  police: two(1.5, -1.335, 0.33, 0.35), pickup: two(1.87, -1.51, 0.42, 0.47), ambulance: two(2.075, -1.7, 0.4, 0.52), schoolbus: two(3.6, -2.52, 0.5, 0.65),
  bus: two(3.0, -2.59, 0.5, 0.67), firetruck: two(2.49, -2.38, 0.52, 0.64), minivan: two(1.52, -1.48, 0.36, 0.385), wagon: two(1.57, -1.42, 0.335, 0.38),
  coupe: two(1.33, -1.3, 0.325, 0.375), decker: two(4.1, -2.46, 0.5, 0.65), semi: [[2.67, 0.49, 0.53, true], [-1.87, 0.45, 0.47, false], [-2.78, 0.45, 0.47, false]],
};
const RIM: Partial<Record<Kind, number>> = { sports: 0x3b3e44, taxi: 0x555960, pickup: 0x6d727a, ambulance: 0x767b82, schoolbus: 0x33353a, bus: 0x8c9198, coupe: 0x4a4e55 };
/** One wheel, in the body's frame: centre, radius, width, side (+1 or -1) and whether it steers. */
export type Wheel = { x: number; y: number; z: number; r: number; w: number; side: number; steer: boolean };

/** Splits a vehicle's geometry into a body without wheels and the places where its wheels go. */
export function cutWheels(kind: Kind, geo: THREE.BufferGeometry, halfW: number, heavy: boolean): { body: THREE.BufferGeometry; wheels: Wheel[] } {
  const p = geo.attributes.position, ix = geo.index!, w = heavy ? 0.32 : 0.235, wheels: Wheel[] = [], outer: number[] = [], axles = AXLES[kind];
  // where the moulded wheel's outer face is: the 90th percentile of |x| near the hub (mirrors and trims never get there)
  for (const [z, r] of axles) {
    const xs: number[] = []; for (let i = 0; i < p.count; i++) if (Math.hypot(p.getZ(i) - z, p.getY(i) - r) < r * 0.98) xs.push(Math.abs(p.getX(i)));
    xs.sort((a, b) => a - b); outer.push(Math.min(halfW - 0.03, xs[Math.floor(xs.length * 0.9)] ?? halfW - 0.08));
  }
  const keep: number[] = [];
  for (let t = 0; t < ix.count; t += 3) {
    let cz = 0, cy = 0, cx = 0; for (let k = 0; k < 3; k++) { const i = ix.getX(t + k); cx += Math.abs(p.getX(i)) / 3; cy += p.getY(i) / 3; cz += p.getZ(i) / 3; }
    const inWheel = axles.some(([z, r, cut], a) => ((cz - z) / cut) ** 2 + ((cy - r) / (r * 1.03)) ** 2 < 1 && cx > outer[a] - w - 0.12);
    if (!inWheel) keep.push(ix.getX(t), ix.getX(t + 1), ix.getX(t + 2));
  }
  const body = geo.clone(); body.setIndex(keep); body.computeBoundingSphere();
  axles.forEach(([z, r, , steer], a) => { for (const side of [-1, 1]) wheels.push({ x: side * (outer[a] - w / 2), y: r, z, r, w, side, steer }); });
  return { body, wheels };
}
export const rimColor = (k: Kind) => RIM[k] ?? 0xb9bec6;

/** The shared wheel: axle along x, outer face towards +x, radius 1, width 1. Vertex alpha-free: tyre dark, rim white (tinted per vehicle). */
export function wheelGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [], paint = (g: THREE.BufferGeometry, hex: number) => { const c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); g.deleteAttribute('uv'); parts.push(g.index ? g.toNonIndexed() : g); };
  const lathe = (pts: number[][], seg: number) => new THREE.LatheGeometry(pts.map(([r, x]) => new THREE.Vector2(r, x)), seg).rotateZ(-Math.PI / 2);
  paint(lathe([[0.66, -0.46], [0.93, -0.5], [1, -0.36], [1, 0.36], [0.93, 0.5], [0.66, 0.44]], 24), 0x2a2b2e); // tyre
  paint(lathe([[0.67, 0.44], [0.62, 0.42], [0.6, 0.1]], 24), 0xffffff); // rim lip
  paint(new THREE.CircleGeometry(0.62, 20).rotateY(Math.PI / 2).translate(0.06, 0, 0), 0x3a3c40); // brake behind the spokes
  for (let i = 0; i < 5; i++) paint(new THREE.BoxGeometry(0.12, 0.52, 0.15).translate(0.33, 0.36, 0).rotateX((i / 5) * Math.PI * 2), 0xffffff);
  paint(new THREE.CylinderGeometry(0.15, 0.17, 0.2, 10).rotateZ(-Math.PI / 2).translate(0.34, 0, 0), 0xd8d8d8);
  // the arch's inner wall, so there is no view through the car
  const g = mergeGeometries(parts)!; g.computeBoundingSphere(); return g;
}
export const wheelMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.35 });
/** Dark liners behind the wheels, merged into one mesh per kind. */
export function wellGeometry(wheels: Wheel[]): THREE.BufferGeometry {
  return mergeGeometries(wheels.map((w) => new THREE.CylinderGeometry(w.r * 1.16, w.r * 1.16, 0.04, 16, 1).rotateZ(Math.PI / 2).translate(w.x - w.side * (w.w / 2 + 0.05), w.y + 0.06, w.z)))!;
}
export const wellMaterial = new THREE.MeshBasicMaterial({ color: 0x08090a });

const shared: { geo?: THREE.BufferGeometry } = {};
export const sharedWheel = () => (shared.geo ??= wheelGeometry());
/** Rolls and steers wheels from how the body moves: distance along its heading, and how fast the heading turns. */
export class Roll {
  spin = 0; steer = 0; private x = NaN; private z = 0; private yaw = 0;
  update(x: number, z: number, yaw: number, r: number, steer?: number) {
    if (Number.isNaN(this.x)) { this.x = x; this.z = z; this.yaw = yaw; return; }
    const d = (x - this.x) * Math.sin(yaw) + (z - this.z) * Math.cos(yaw); let dy = yaw - this.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); this.x = x; this.z = z; this.yaw = yaw;
    if (Math.abs(d) < 3) this.spin = (this.spin + d / r) % (Math.PI * 2);
    const want = steer ?? (Math.abs(d) > 0.004 ? THREE.MathUtils.clamp((dy / d) * 2.8, -0.55, 0.55) : this.steer); this.steer += (want - this.steer) * 0.25;
  }
}
const Q = new THREE.Quaternion(), E = new THREE.Euler(0, 0, 0, 'YXZ'), P = new THREE.Vector3(), S = new THREE.Vector3();
/** A wheel's matrix in the vehicle's frame. */
export function wheelMatrix(w: Wheel, spin: number, steer: number, out: THREE.Matrix4) {
  // the left-hand wheels are the same wheel turned round, so they roll the other way about their own axle
  return out.compose(P.set(w.x, w.y, w.z), Q.setFromEuler(E.set(spin * w.side, (w.steer ? steer : 0) + (w.side < 0 ? Math.PI : 0), 0)), S.set(w.w, w.r, w.r));
}
/** Wheels for a car drawn as its own mesh (rivals, chases, missions): they follow the mesh and roll as it moves. */
export function fitWheels(mesh: THREE.Mesh, kind: Kind) {
  const ws = mesh.geometry.userData.wheels as Wheel[] | undefined; if (!ws) return;
  const im = new THREE.InstancedMesh(sharedWheel(), wheelMaterial, ws.length), roll = new Roll(), m = new THREE.Matrix4(), c = new THREE.Color(rimColor(kind)), e = new THREE.Euler(0, 0, 0, 'YXZ');
  const pose = () => ws.forEach((w, i) => im.setMatrixAt(i, wheelMatrix(w, roll.spin, roll.steer, m))); pose(); ws.forEach((_, i) => im.setColorAt(i, c));
  im.frustumCulled = false; mesh.add(im, new THREE.Mesh(mesh.geometry.userData.well, wellMaterial));
  im.onBeforeRender = () => { e.setFromQuaternion(mesh.quaternion); roll.update(mesh.position.x, mesh.position.z, e.y, ws[0].r); pose(); im.instanceMatrix.needsUpdate = true; };
}
