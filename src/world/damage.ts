// Crash damage. Each vehicle carries eight zones of dent depth (0 to 1) around its body: the four corners, the middle
// of the nose and tail, and the two flanks. A hit fills the zones nearest to where it landed, and the paint shader
// pushes the bodywork in there, crumples it and scrapes it to bare metal. No imports but three, so it runs in tests.
import * as THREE from 'three';

/** Zone order. x > 0 is the vehicle's left-hand side (its model's +x), z > 0 its nose. */
export const ZONES = ['frontR', 'frontL', 'backR', 'backL', 'front', 'back', 'right', 'left'] as const;
const N = 8;

/** How much a hit at this closing speed (m/s) dents: nothing under a parking knock, most of the way at 70 km/h. */
export const severity = (v: number) => Math.pow(THREE.MathUtils.clamp((v - 2.5) / 17, 0, 1), 0.9);

export class Damage {
  zones: Float32Array;
  constructor(slots: number) { this.zones = new Float32Array(slots * N); }
  /** A hit at (u, w) on the outline: u from -1 to 1 across the body, w from -1 (tail) to 1 (nose). */
  hit(slot: number, u: number, w: number, amount: number) {
    if (!(amount > 0)) return;
    u = THREE.MathUtils.clamp(u, -1, 1); w = THREE.MathUtils.clamp(w, -1, 1);
    const add = (z: number, k: number) => { const i = slot * N + z; this.zones[i] = Math.min(1, this.zones[i] + amount * k); }, side = Math.abs(u);
    const end = Math.abs(w) >= side - 0.05 || Math.abs(w) > 0.85;
    if (end) {
      const nose = w > 0, near = nose ? (u < 0 ? 0 : 1) : u < 0 ? 2 : 3, far = near ^ 1;
      add(near, 0.45 + 0.55 * side); add(far, 0.45 * (1 - side)); add(nose ? 4 : 5, 1 - 0.55 * side);
    } else { add(u < 0 ? 6 : 7, 1 - 0.5 * Math.abs(w)); add(w > 0 ? (u < 0 ? 0 : 1) : u < 0 ? 2 : 3, 0.45 * Math.abs(w)); }
  }
  get(slot: number, zone: number) { return this.zones[slot * N + zone]; }
  /** Damage to the nose, where the engine is. */
  front(slot: number) { return Math.max(this.get(slot, 4), (this.get(slot, 0) + this.get(slot, 1)) / 2); }
  /** Overall, 0 to 1: a car is a wreck well before every panel is hit, so the worst panels count most. */
  total(slot: number) { let s = 0, m = 0; for (let z = 0; z < N; z++) { const v = this.get(slot, z); s += v; m = Math.max(m, v); } return Math.min(1, 0.5 * m + 0.5 * Math.min(1, s / 4)); }
  repair(slot: number) { this.zones.fill(0, slot * N, slot * N + N); }
  /** Whether a lamp still works: 0 and 1 the headlamps, 2 and 3 the tail lamps (right then left). */
  lamp(slot: number, i: number) { return this.get(slot, i) < 0.5; }
  /** Engine power left: a wrecked nose costs speed, but never so much that the player is stranded. */
  power(slot: number) { return 1 - 0.3 * THREE.MathUtils.smoothstep(this.front(slot), 0.6, 1); }
}

/** Teaches a vehicle's paint material to show its damage. Instances carry the zones as two vec4 attributes. */
export function dentable(m: THREE.MeshStandardMaterial, w: number, h: number, l: number, heavy: boolean) {
  const size = { value: new THREE.Vector4(w / 2, h, l / 2, heavy ? 1.25 : 1) };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uBody = size;
    sh.vertexShader = `uniform vec4 uBody; varying float vDent; varying vec3 vAt;
      #ifdef USE_INSTANCING
        attribute vec4 aDentA, aDentB;
      #endif
      ` + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vDent = 0.0; vAt = position;
      #ifdef USE_INSTANCING
      {
        float u = position.x / uBody.x, w = position.z / uBody.z, au = abs(u), tall = position.y / uBody.y;
        float corner = smoothstep(0.1, 0.8, au), k = uBody.w;
        float nose = mix(aDentB.x, u < 0.0 ? aDentA.x : aDentA.y, corner), tail = mix(aDentB.y, u < 0.0 ? aDentA.z : aDentA.w, corner);
        nose = pow(nose, 0.65); tail = pow(tail, 0.65); // even a middling crash should show from the driving seat
        float flank = pow(u < 0.0 ? aDentB.z : aDentB.w, 0.65) * (1.0 - smoothstep(0.35, 0.9, abs(w)));
        // deepest at bumper height, little at the roof
        float low = mix(1.0, 0.22, smoothstep(0.5, 0.95, tall));
        // creases: a fixed pattern in the body's own space, so neighbouring panels fold together and never split
        float fold = 0.72 + 0.28 * sin(position.x * 7.3 + position.y * 5.1) * sin(position.y * 9.7 - position.z * 3.9 + 1.3) + 0.12 * sin(position.x * 19.0 + position.z * 15.0);
        float fn = nose * smoothstep(0.42, 1.0, w), bk = tail * smoothstep(-0.42, -1.0, w), sd = flank * smoothstep(0.55, 1.0, au);
        transformed.z += (bk - fn) * fold * low * 0.5 * k;
        transformed.x -= sign(u) * (sd * 0.24 + (fn + bk) * 0.13 * corner) * fold * low * k;
        // the bonnet and boot buckle upwards as the ends are pushed in
        float lid = smoothstep(0.45, 0.6, tall) * (1.0 - smoothstep(0.75, 0.9, tall));
        transformed.y += lid * (nose * smoothstep(0.4, 0.62, w) * (1.0 - smoothstep(0.72, 0.98, w)) + tail * smoothstep(-0.5, -0.7, w) * (1.0 - smoothstep(-0.8, -0.98, w))) * 0.17 * (1.0 - 0.6 * au * au);
        vDent = clamp(max(max(fn, bk), sd) * mix(1.0, 0.5, smoothstep(0.6, 0.95, tall)), 0.0, 1.0);
      }
      #endif`);
    sh.fragmentShader = `varying float vDent; varying vec3 vAt;
      float dHash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
      float dNoise(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(dHash(i), dHash(i + vec3(1,0,0)), f.x), mix(dHash(i + vec3(0,1,0)), dHash(i + vec3(1,1,0)), f.x), f.y),
                   mix(mix(dHash(i + vec3(0,0,1)), dHash(i + vec3(1,0,1)), f.x), mix(dHash(i + vec3(0,1,1)), dHash(i + vec3(1,1,1)), f.x), f.y), f.z); }
      ` + sh.fragmentShader
      .replace('#include <map_fragment>', `#include <map_fragment>
        float scrape = 0.0;
        if (vDent > 0.02) {
          // mostly folded, dirty paint; long scratches run along the body, and only the worst folds are down to dark metal
          float broad = dNoise(vAt * vec3(2.6, 4.2, 2.6) + 3.0), streak = dNoise(vec3(vAt.x * 3.0, vAt.y * 38.0, vAt.z * 3.0));
          float worn = smoothstep(0.80, 0.95, broad * 0.75 + vDent * 0.42), line = smoothstep(0.70, 0.86, streak * 0.8 + broad * 0.12 + vDent * 0.16) * smoothstep(0.1, 0.45, vDent);
          scrape = max(worn, line * 0.65);
          diffuseColor.rgb *= 1.0 - 0.42 * vDent * (0.45 + 0.55 * dNoise(vAt * vec3(3.4, 5.0, 3.4) + 9.0));
          diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.045), vec3(0.15, 0.148, 0.145), streak), scrape * 0.85);
        }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n        roughnessFactor = mix(roughnessFactor, 0.75, max(scrape, vDent * 0.5));')
      // folded metal catches the light in facets
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        if (vDent > 0.02) { vec3 facet = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition))); if (dot(facet, normal) < 0.0) facet = -facet; normal = normalize(mix(normal, facet, min(0.85, vDent * 1.4))); }`);
  };
  m.customProgramCacheKey = () => 'dentable';
  return m;
}
