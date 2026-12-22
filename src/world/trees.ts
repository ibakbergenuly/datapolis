// Street and park trees: a branching trunk and a canopy of leaf-cluster cards.
// Each card is a quad with a cut-out texture of many small leaves. Its normals point away from the middle of the
// crown rather than along the quad, so the whole crown shades like one soft volume instead of a pile of flat cards.
// Everything is generated here (no model files). Leaves sway in the wind, and those between the camera and the
// player dissolve so a tree never hides the action.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

function rng(seed: number) { return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/** A cluster of leaves on a transparent ground. Empty texels keep a leaf colour, so mipmaps do not get dark fringes. */
function leafTexture(): THREE.Texture {
  const N = 256, c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d', { willReadFrequently: true })!, u = rng(11);
  for (let i = 0; i < 150; i++) {
    const a = u() * 6.283, d = Math.sqrt(u()) * N * 0.41, x = N / 2 + Math.cos(a) * d, y = N / 2 + Math.sin(a) * d, L = 13 + u() * 12, k = i / 150;
    g.save(); g.translate(x, y); g.rotate(a + (u() - 0.5) * 2.2);
    g.fillStyle = `hsl(${86 + u() * 26}, ${32 + u() * 14}%, ${19 + k * 16 + u() * 7}%)`;
    g.beginPath(); g.moveTo(-L * 0.5, 0); g.quadraticCurveTo(0, -L * 0.42, L * 0.6, 0); g.quadraticCurveTo(0, L * 0.42, -L * 0.5, 0); g.fill();
    g.strokeStyle = 'rgba(210,230,150,0.28)'; g.lineWidth = 1; g.beginPath(); g.moveTo(-L * 0.4, 0); g.lineTo(L * 0.5, 0); g.stroke(); g.restore();
  }
  const src = g.getImageData(0, 0, N, N).data, out = new Uint8Array(src.length);
  for (let i = 0; i < src.length; i += 4) { const e = src[i + 3] < 8; out[i] = e ? 62 : src[i]; out[i + 1] = e ? 84 : src[i + 1]; out[i + 2] = e ? 38 : src[i + 2]; out[i + 3] = src[i + 3]; }
  const t = new THREE.DataTexture(out, N, N); t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 4; t.needsUpdate = true; return t;
}

/** Shared by every canopy: time and wind strength for the sway, and the camera-to-player distance for the dissolve. */
export const treeUniforms = { uTime: { value: 0 }, uWind: { value: 1 }, uFocus: { value: 0 } };

export function leafMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ map: leafTexture(), vertexColors: true, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.8, metalness: 0, envMapIntensity: 0.7 });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, treeUniforms);
    sh.vertexShader = 'uniform float uTime, uWind;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
        vec2 tp = instanceMatrix[3].xz;
      #else
        vec2 tp = vec2(0.0);
      #endif
      float sw = max(0.0, position.y - 1.6) * 0.012 * uWind;
      transformed.x += sw * (sin(uTime * 1.1 + tp.x * 0.13 + tp.y * 0.07) * 1.6 + sin(uTime * 3.7 + position.x * 2.1 + position.y * 1.7 + tp.x));
      transformed.z += sw * (cos(uTime * 0.9 + tp.y * 0.11) * 1.2 + sin(uTime * 3.1 + position.z * 2.3 + tp.y));`);
    sh.fragmentShader = 'uniform float uFocus;\n' + sh.fragmentShader
      // keep the crown's own normals on both sides of a card
      .replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('gl_FrontFacing ? 1.0 : - 1.0', '1.0'))
      .replace('#include <alphatest_fragment>', `
        // sharpen the cut-out with distance so far crowns stay full instead of thinning out
        diffuseColor.a = clamp((diffuseColor.a - 0.42) / max(fwidth(diffuseColor.a), 0.0001) + 0.5, 0.0, 1.0);
        #include <alphatest_fragment>
        float dz = vViewPosition.z;
        if (dz < uFocus - 0.4) {
          float r = length(vViewPosition.xy) / max(dz, 0.1), hide = max(1.0 - smoothstep(0.26, 0.5, r), 1.0 - smoothstep(1.6, 3.2, dz));
          float n = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715))));
          if (n < hide * 0.93) discard;
        }`);
  };
  m.customProgramCacheKey = () => 'leafcards';
  return m;
}

export type TreeShape = { trunk: THREE.BufferGeometry; leaves: THREE.BufferGeometry };
/** Blobs of foliage [x, y, z, radius, flattening] on a trunk; about 6.5 m tall. */
const SHAPES: { fork: number; blobs: [number, number, number, number, number][] }[] = [
  { fork: 2.3, blobs: [[0, 4.6, 0, 1.55, 0.95], [1.05, 4.0, 0.35, 1.1, 0.85], [-0.95, 4.1, -0.45, 1.15, 0.85], [0.1, 3.8, 1.05, 1.0, 0.85], [-0.1, 5.5, -0.2, 1.05, 0.9], [0.2, 4.0, -1.1, 1.0, 0.85]] },
  { fork: 2.1, blobs: [[0, 3.6, 0, 1.25, 1], [0.35, 4.6, 0.2, 1.25, 1.05], [-0.4, 4.7, -0.25, 1.15, 1.05], [0.05, 5.7, 0, 1.0, 1.1], [0.6, 3.7, -0.5, 0.9, 0.9], [-0.6, 3.7, 0.5, 0.9, 0.9]] },
  { fork: 2.5, blobs: [[1.45, 4.3, 0.2, 1.15, 0.7], [-1.35, 4.4, 0.5, 1.2, 0.7], [0.1, 4.9, -1.2, 1.15, 0.7], [0, 5.3, 0.3, 1.45, 0.7], [0.3, 4.3, 1.45, 1.05, 0.7]] },
];

function limb(a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number) {
  const d = b.clone().sub(a), g = new THREE.CylinderGeometry(r1, r0, d.length(), 7, 1, true);
  g.translate(0, d.length() / 2, 0).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())).translate(a.x, a.y, a.z); return g;
}
export function treeShapes(cards = 1): TreeShape[] {
  return SHAPES.map(({ fork, blobs }, si) => {
    const u = rng(101 + si * 17), wood: THREE.BufferGeometry[] = [], base = new THREE.Vector3(0, 0, 0), top = new THREE.Vector3((u() - 0.5) * 0.25, fork, (u() - 0.5) * 0.25);
    wood.push(limb(base, new THREE.Vector3(0, 0.35, 0), 0.3, 0.2), limb(new THREE.Vector3(0, 0.3, 0), top, 0.205, 0.15));
    const pos: number[] = [], nor: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [];
    const mid = new THREE.Vector3(); blobs.forEach((b) => mid.add(new THREE.Vector3(b[0], b[1], b[2]))); mid.divideScalar(blobs.length).setY(mid.y - 0.5);
    const lo = Math.min(...blobs.map((b) => b[1] - b[3] * b[4])), hi = Math.max(...blobs.map((b) => b[1] + b[3] * b[4]));
    for (const [bx, by, bz, br, fl] of blobs) {
      const c = new THREE.Vector3(bx, by, bz); wood.push(limb(top, c, 0.1, 0.035));
      const n = Math.round(26 * br * br * cards);
      for (let i = 0; i < n; i++) {
        // even directions (golden angle), pushed towards the outside of the blob
        const y = 1 - (2 * (i + 0.5)) / n, a = i * 2.39996 + u(), s = Math.sqrt(1 - y * y), dir = new THREE.Vector3(Math.cos(a) * s, y, Math.sin(a) * s), k = 0.62 + 0.36 * u();
        const p = c.clone().add(new THREE.Vector3(dir.x * br * k, dir.y * br * fl * k, dir.z * br * k)), h = (0.52 + u() * 0.26) / Math.sqrt(cards);
        const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir.clone().add(new THREE.Vector3(u() - 0.5, u() - 0.5, u() - 0.5).multiplyScalar(1.1)).normalize()).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), u() * 6.283));
        const v = pos.length / 3;
        for (const [ex, ey] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          const e = new THREE.Vector3(ex * h, ey * h, 0).applyQuaternion(q).add(p), nn = e.clone().sub(mid).normalize().multiplyScalar(0.6).add(e.clone().sub(c).normalize().multiplyScalar(0.55)).normalize();
          pos.push(e.x, e.y, e.z); nor.push(nn.x, nn.y, nn.z); uv.push((ex + 1) / 2, (ey + 1) / 2);
          // light is lost towards the bottom and the inside of the crown
          const ao = 0.5 + 0.5 * THREE.MathUtils.smoothstep((e.y - lo) / (hi - lo) + (k - 0.8) * 0.8, -0.1, 0.75); col.push(ao, ao, ao);
        }
        idx.push(v, v + 1, v + 2, v, v + 2, v + 3);
      }
    }
    const leaves = new THREE.BufferGeometry();
    leaves.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); leaves.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); leaves.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); leaves.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); leaves.setIndex(idx);
    const trunk = mergeGeometries(wood)!; trunk.deleteAttribute('uv');
    const bark = new THREE.Color(0x6a5845), p = trunk.attributes.position, bc = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) { const k = 0.8 + 0.35 * u(); bc.set([bark.r * k, bark.g * k, bark.b * k], i * 3); }
    trunk.setAttribute('color', new THREE.BufferAttribute(bc, 3));
    return { trunk, leaves };
  });
}
