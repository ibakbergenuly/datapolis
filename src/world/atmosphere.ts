// A physically based sky and aerial perspective, after Hillaire, "A Scalable and Production Ready Sky and Atmosphere
// Rendering Technique" (EGSR 2020), simplified for WebGL2:
//  1. Transmittance LUT (256 × 64): how much sunlight survives from a point at height h, looking at zenith angle μ,
//     out to space. Ray-marched once; the atmosphere does not change.
//  2. Sky-view LUT (192 × 108): the light scattered towards the camera for every view direction (azimuth relative to
//     the sun, elevation with more resolution near the horizon), single scattering by air (Rayleigh) and haze (Mie),
//     with ozone absorption and a cheap isotropic term standing in for multiple scattering. Re-marched when the sun moves.
//  3. The sky dome samples the sky-view LUT and adds the sun's disc, dimmed by the transmittance.
//  4. Aerial perspective: the post pass blends distant pixels towards the sky-view colour in their direction, so far
//     buildings fade into the actual sky (warm towards a low sun, blue away from it) instead of a flat fog colour.
// Units: kilometres; scattering coefficients per km (Earth-like values from the paper).
import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

const COMMON = /* glsl */ `
  const float PI = 3.14159265; const float Rg = 6360.0; const float Rt = 6460.0; const float H0 = 0.25;
  const vec3 RAY_S = vec3(5.802, 13.558, 33.1) * 1e-3; const float MIE_S = 3.996e-3; const float MIE_A = 4.4e-3; const vec3 OZO_A = vec3(0.65, 1.881, 0.085) * 1e-3;
  vec3 medium(float h, out vec3 rs, out float ms) {
    float rd = exp(-h / 8.0), md = exp(-h / 1.2), od = max(0.0, 1.0 - abs(h - 25.0) / 15.0);
    rs = RAY_S * rd; ms = MIE_S * md; return rs + (MIE_S + MIE_A) * md + OZO_A * od;
  }
  float raySphere(vec3 ro, vec3 rd, float r) { float b = dot(ro, rd), c = dot(ro, ro) - r * r, d = b * b - c; if (d < 0.0) return -1.0; float s = sqrt(d), t0 = -b - s, t1 = -b + s; return t0 > 0.0 ? t0 : (t1 > 0.0 ? t1 : -1.0); }
  // transmittance LUT: x = cos(zenith) in [-1, 1], y = sqrt(height / 100 km)
  vec2 transUv(float h, float mu) { return vec2(mu * 0.5 + 0.5, sqrt(clamp(h / 100.0, 0.0, 1.0))); }
  // sky-view LUT: x = azimuth from the sun / 2π, y = elevation, squeezed towards the horizon
  // near the horizon, light that has scattered many times washes the sky towards white; single scattering misses it,
  // so lift the low sky towards its own brightness (strongest by day, fading out within ~15° of the horizon)
  vec3 horizonLift(vec3 L, vec3 dir, vec3 sun) {
    float k = (1.0 - smoothstep(0.0, 0.26, dir.y)) * smoothstep(-0.05, 0.25, sun.y) * 0.45;
    float y = dot(L, vec3(0.2126, 0.7152, 0.0722)); return mix(L, vec3(y) * vec3(1.0, 1.02, 1.08) * 1.35, k);
  }
  vec2 skyUv(vec3 dir, vec3 sun) {
    float el = asin(clamp(dir.y, -1.0, 1.0)), az = atan(dir.z, dir.x) - atan(sun.z, sun.x);
    float v = 0.5 + 0.5 * sign(el) * sqrt(abs(el) / (PI * 0.5));
    return vec2(fract(az / (2.0 * PI)), clamp(v, 0.5 / 108.0, 1.0 - 0.5 / 108.0));
  }
`;

const VERT_QUAD = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

const TRANS_FRAG = /* glsl */ `
  varying vec2 vUv; ${COMMON}
  void main() {
    float mu = vUv.x * 2.0 - 1.0, h = vUv.y * vUv.y * 100.0;
    vec3 ro = vec3(0.0, Rg + h, 0.0), rd = vec3(sqrt(max(0.0, 1.0 - mu * mu)), mu, 0.0);
    if (raySphere(ro, rd, Rg) > 0.0) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
    float tMax = raySphere(ro, rd, Rt), dt = tMax / 40.0; vec3 od = vec3(0.0), rs; float ms;
    for (int i = 0; i < 40; i++) { vec3 p = ro + rd * (float(i) + 0.5) * dt; od += medium(length(p) - Rg, rs, ms) * dt; }
    gl_FragColor = vec4(exp(-od), 1.0);
  }`;

const SKYVIEW_FRAG = /* glsl */ `
  varying vec2 vUv; uniform sampler2D tTrans; uniform vec3 uSun; ${COMMON}
  vec3 sunTrans(vec3 p) { float r = length(p); return texture2D(tTrans, transUv(r - Rg, dot(p / r, uSun))).rgb; }
  void main() {
    float az = vUv.x * 2.0 * PI, l = vUv.y * 2.0 - 1.0, el = sign(l) * l * l * PI * 0.5;
    // the sun lies in the x-y plane of this frame (azimuth 0)
    vec3 sun = uSun, sunH = normalize(vec3(length(sun.xz), sun.y, 0.0));
    vec3 rd = vec3(cos(el) * cos(az), sin(el), cos(el) * sin(az)), ro = vec3(0.0, Rg + H0, 0.0);
    float tG = raySphere(ro, rd, Rg), tA = raySphere(ro, rd, Rt), tMax = tG > 0.0 ? tG : tA;
    float c = dot(rd, sunH), pr = 3.0 / (16.0 * PI) * (1.0 + c * c), g = 0.8, pm = 3.0 / (8.0 * PI) * ((1.0 - g * g) * (1.0 + c * c)) / ((2.0 + g * g) * pow(1.0 + g * g - 2.0 * g * c, 1.5));
    vec3 L = vec3(0.0), T = vec3(1.0), rs; float ms; const int N = 32;
    for (int i = 0; i < N; i++) {
      // more samples near the camera, where the air is densest
      float t0 = tMax * pow(float(i) / float(N), 2.0), t1 = tMax * pow(float(i + 1) / float(N), 2.0), dt = t1 - t0;
      vec3 p = ro + rd * (t0 + 0.5 * dt), ext = medium(length(p) - Rg, rs, ms);
      vec3 Ts = texture2D(tTrans, transUv(length(p) - Rg, dot(normalize(p), sunH))).rgb;
      vec3 S = Ts * (rs * pr + ms * pm) + (rs + ms) * (0.35 + 0.9 * max(sunH.y, 0.0)) / (4.0 * PI) * dot(Ts, vec3(0.3, 0.4, 0.3)); // single + a stand-in for multiple scattering
      vec3 Tstep = exp(-ext * dt);
      L += T * S * (1.0 - Tstep) / max(ext, vec3(1e-6)); T *= Tstep;
    }
    if (tG > 0.0) { vec3 p = ro + rd * tG; L += T * texture2D(tTrans, transUv(0.0, dot(normalize(p), sunH))).rgb * max(dot(normalize(p), sunH), 0.0) * 0.3 / PI; }
    gl_FragColor = vec4(L, 1.0);
  }`;

export class Atmosphere {
  trans: THREE.WebGLRenderTarget; skyView: THREE.WebGLRenderTarget; skyMat: THREE.ShaderMaterial; dome: THREE.Mesh; private mats: THREE.ShaderMaterial[] = [];
  private transQuad: FullScreenQuad; private viewQuad: FullScreenQuad; private viewMat: THREE.ShaderMaterial; private lastSun = new THREE.Vector3(9, 9, 9);
  /** Scales the sky's radiance into the scene's light units (so the sky sits right against the sun and lamps). */
  intensity = 8;
  /** Night sky colour (linear), added when the sun is down: the city's light glow and starlight. */
  nightCol = new THREE.Color().setRGB(0.016, 0.028, 0.06);
  constructor(private r: THREE.WebGLRenderer) {
    const opt = { type: THREE.HalfFloatType, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter, depthBuffer: false, wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping } as const;
    this.trans = new THREE.WebGLRenderTarget(256, 64, opt);
    this.skyView = new THREE.WebGLRenderTarget(192, 108, opt); this.skyView.texture.wrapS = THREE.RepeatWrapping;
    this.transQuad = new FullScreenQuad(new THREE.ShaderMaterial({ vertexShader: VERT_QUAD, fragmentShader: TRANS_FRAG, depthTest: false, depthWrite: false }));
    this.viewMat = new THREE.ShaderMaterial({ uniforms: { tTrans: { value: this.trans.texture }, uSun: { value: new THREE.Vector3(0, 1, 0) } }, vertexShader: VERT_QUAD, fragmentShader: SKYVIEW_FRAG, depthTest: false, depthWrite: false });
    this.viewQuad = new FullScreenQuad(this.viewMat);
    const prev = r.getRenderTarget(); r.setRenderTarget(this.trans); this.transQuad.render(r); r.setRenderTarget(prev);
    this.dome = this.makeDome(); this.skyMat = this.dome.material as THREE.ShaderMaterial;
  }
  /** A sky dome reading this atmosphere's LUTs (one for the scene, one for the environment map's scene). */
  makeDome(boost = 1) {
    const m = Atmosphere.domeMaterial(this); m.userData.boost = boost; this.mats.push(m);
    const d = new THREE.Mesh(new THREE.SphereGeometry(1000, 48, 24), m); d.frustumCulled = false; d.renderOrder = -10; d.name = 'sky'; return d;
  }
  static domeMaterial(a: Atmosphere) {
    return new THREE.ShaderMaterial({
      uniforms: { tSky: { value: a.skyView.texture }, tTrans: { value: a.trans.texture }, uSun: { value: new THREE.Vector3(0, 1, 0) }, uI: { value: a.intensity }, uNightCol: { value: a.nightCol }, uNight: { value: 0 } },
      vertexShader: 'varying vec3 vW; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; gl_Position.z = gl_Position.w; }',
      fragmentShader: /* glsl */ `
        varying vec3 vW; uniform sampler2D tSky; uniform sampler2D tTrans; uniform vec3 uSun; uniform float uI; uniform vec3 uNightCol; uniform float uNight; ${COMMON}
        void main() {
          // below the horizon there is no ground out there (the city ends), so continue the horizon haze downwards
          vec3 d = normalize(vW - cameraPosition), dh = d; if (dh.y < 0.01) { dh.y = 0.01; dh = normalize(dh); }
          vec3 L = horizonLift(texture2D(tSky, skyUv(dh, uSun)).rgb, dh, uSun) * uI;
          // the sun's disc (a little larger than the real 0.53° so it reads on screen), dimmed by the air in front of it
          float cs = dot(d, uSun), disc = smoothstep(0.99990, 0.99996, cs);
          L += disc * texture2D(tTrans, transUv(H0, uSun.y)).rgb * 60.0 * step(-0.02, uSun.y);
          L += uNightCol * uNight * (0.4 + 0.6 * max(d.y, 0.0));
          gl_FragColor = vec4(L, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      side: THREE.BackSide, depthWrite: false, fog: false,
    });
  }
  /** Re-march the sky-view LUT if the sun has moved. */
  update(sun: THREE.Vector3, night: number) {
    for (const m of this.mats) { m.uniforms.uSun.value.copy(sun); m.uniforms.uI.value = this.intensity * (m.userData.boost ?? 1); m.uniforms.uNight.value = night; }
    if (sun.distanceToSquared(this.lastSun) < 1e-7) return; this.lastSun.copy(sun);
    this.viewMat.uniforms.uSun.value.copy(sun);
    const prev = this.r.getRenderTarget(); this.r.setRenderTarget(this.skyView); this.viewQuad.render(this.r); this.r.setRenderTarget(prev);
  }
  dispose() { this.trans.dispose(); this.skyView.dispose(); this.viewMat.dispose(); this.skyMat.dispose(); this.transQuad.dispose(); this.viewQuad.dispose(); }
  static readonly COMMON = COMMON;
}
