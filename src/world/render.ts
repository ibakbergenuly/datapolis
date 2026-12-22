// Renderer, sky, sun/moon, environment lighting, fog, quality presets.
import * as THREE from 'three';
import { Atmosphere } from './atmosphere';
import { CSM } from 'three/examples/jsm/csm/CSM.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

export type Quality = 'high' | 'medium' | 'low';
/** Draw distances (m): crowd members, vehicles, and street props and trees. Buildings are never hidden (skyline). */
/** `post`: the post-processing pass (see Post): 'full' = ambient occlusion + bloom + colour grade, 'grade' = bloom + grade, 'off' = direct render. */
/** `cascades`/`shadowFar`: cascaded shadow maps (Engel 2006), so shadows reach `shadowFar` metres instead of the single map's ~36 m. */
export const PRESETS: Record<Quality, { pr: number; shadow: number; crowd: number; aa: boolean; env: boolean; crowdDist: number; carDist: number; propDist: number; post: 'full' | 'grade' | 'off'; cascades: number; shadowFar: number }> = {
  high: { pr: 1.5, shadow: 2048, crowd: 30, aa: true, env: true, crowdDist: 120, carDist: 240, propDist: 220, post: 'full', cascades: 2, shadowFar: 260 },
  medium: { pr: 1.25, shadow: 1024, crowd: 20, aa: true, env: true, crowdDist: 90, carDist: 180, propDist: 160, post: 'grade', cascades: 0, shadowFar: 0 },
  low: { pr: 1, shadow: 0, crowd: 12, aa: false, env: false, crowdDist: 70, carDist: 140, propDist: 120, post: 'off', cascades: 0, shadowFar: 0 },
};

/**
 * Post-processing (prototype). The scene renders once into an HDR target with a depth texture.
 * Ambient occlusion (three's GTAO) reads that depth at half resolution and rebuilds normals from it, so the scene
 * is not drawn a second time. Bloom picks out bright lights (lamps, windows, the sun at dusk). One final pass
 * applies the occlusion and bloom, tone maps, converts to sRGB and grades the colour by time of day.
 */
class Post {
  rt: THREE.WebGLRenderTarget; ao: GTAOPass | null = null; bloom: UnrealBloomPass; quad: FullScreenQuad; mat: THREE.ShaderMaterial;
  constructor(private r: THREE.WebGLRenderer, private scene: THREE.Scene, private camera: THREE.PerspectiveCamera, withAO: boolean, samples: number, private atm: Atmosphere) {
    const size = r.getDrawingBufferSize(new THREE.Vector2());
    this.rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples, depthTexture: new THREE.DepthTexture(size.x, size.y) });
    if (withAO) {
      this.ao = new GTAOPass(scene, camera, Math.ceil(size.x / 2), Math.ceil(size.y / 2));
      this.ao.setGBuffer(this.rt.depthTexture!);
      this.ao.output = GTAOPass.OUTPUT.Off; // compute only; the final pass applies it
      this.ao.updateGtaoMaterial({ radius: 2, distanceExponent: 1, thickness: 3, scale: 2.5, samples: 12, distanceFallOff: 1, screenSpaceRadius: false });
      this.ao.updatePdMaterial({ lumaPhi: 2, depthPhi: 2, normalPhi: 3, radius: 4, rings: 2, samples: 12 });
    }
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.35, 0.55, 3.5);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { tScene: { value: this.rt.texture }, tAO: { value: this.ao ? this.ao.pdRenderTarget.texture : null }, uAO: { value: withAO ? 1 : 0 },
        uWarm: { value: 0 }, uNight: { value: 0 }, uVignette: { value: 0.22 }, uDebug: { value: 0 },
        tDepth: { value: this.rt.depthTexture }, tSky: { value: atm.skyView.texture }, uInvProj: { value: new THREE.Matrix4() }, uCamWorld: { value: new THREE.Matrix4() }, uSun: { value: new THREE.Vector3(0, 1, 0) }, uDensity: { value: 0.0062 }, uSkyI: { value: 8 }, uNightCol: { value: atm.nightCol } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `
        uniform sampler2D tScene; uniform sampler2D tAO; uniform float uAO, uWarm, uNight, uVignette, uDebug; varying vec2 vUv;
        uniform sampler2D tDepth; uniform sampler2D tSky; uniform mat4 uInvProj, uCamWorld; uniform vec3 uSun; uniform float uDensity, uSkyI; uniform vec3 uNightCol;
        ${Atmosphere.COMMON}
        void main() {
          vec3 c = texture2D(tScene, vUv).rgb;
          if (uAO > 0.5) { float ao = texture2D(tAO, vUv).r; c *= mix(1.0, ao, 0.85); }
          // aerial perspective: blend towards the sky's own colour in this direction, by the same density curve as the fog
          float z = texture2D(tDepth, vUv).x;
          if (z < 1.0) {
            vec4 vp = uInvProj * vec4(vUv * 2.0 - 1.0, z * 2.0 - 1.0, 1.0); vp /= vp.w;
            vec3 wd = normalize((uCamWorld * vec4(vp.xyz, 0.0)).xyz); wd.y = max(wd.y, 0.012); wd = normalize(wd);
            float f = 1.0 - exp(-pow(uDensity * 0.85 * length(vp.xyz), 2.0));
            c = mix(c, horizonLift(texture2D(tSky, skyUv(wd, uSun)).rgb, wd, uSun) * uSkyI + uNightCol * uNight * 0.7, f);
          }
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          // grade in display space: gentle S-curve, a touch more saturation by day, cool shadows, warm highlights at golden hour
          vec3 g = gl_FragColor.rgb;
          g = mix(g, g * g * (3.0 - 2.0 * g), 0.22);
          float l = dot(g, vec3(0.2126, 0.7152, 0.0722));
          g = mix(vec3(l), g, mix(1.1, 0.92, uNight));
          vec3 shadowTint = mix(vec3(0.97, 0.99, 1.04), vec3(0.9, 0.96, 1.12), uNight);
          vec3 lightTint = mix(vec3(1.0), vec3(1.07, 1.0, 0.9), uWarm);
          g *= mix(shadowTint, lightTint, smoothstep(0.15, 0.75, l));
          vec2 q = vUv - 0.5; g *= 1.0 - uVignette * dot(q, q) * 2.2;
          gl_FragColor = vec4(clamp(g, 0.0, 1.0), 1.0);
          if (uDebug > 0.5) gl_FragColor = vec4(vec3(texture2D(tAO, vUv).r), 1.0);
        }`,
      depthTest: false, depthWrite: false,
    });
    this.quad = new FullScreenQuad(this.mat);
  }
  set debug(v: number) { this.mat.uniforms.uDebug.value = v; }
  setSize(w: number, h: number) { this.rt.setSize(w, h); this.ao?.setSize(Math.ceil(w / 2), Math.ceil(h / 2)); this.bloom.setSize(w, h); }
  render(warm: number, night: number, exposure: number, density: number) {
    const r = this.r, u = this.mat.uniforms;
    u.uInvProj.value.copy(this.camera.projectionMatrixInverse); u.uCamWorld.value.copy(this.camera.matrixWorld); u.uSun.value.copy(this.atm.skyMat.uniforms.uSun.value); u.uDensity.value = density; u.uSkyI.value = this.atm.intensity;
    r.setRenderTarget(this.rt); r.render(this.scene, this.camera);
    if (this.ao) this.ao.render(r, null as any, this.rt, 0, false);
    // bloom threshold is in scene units before exposure: keep it on lights, not the bright daytime sky
    this.bloom.threshold = THREE.MathUtils.lerp(3.4, 1.1, night) / exposure; this.bloom.strength = 0.05 + 0.5 * night + 0.12 * warm;
    this.bloom.render(r, null as any, this.rt, 0, false);
    this.mat.uniforms.uWarm.value = warm; this.mat.uniforms.uNight.value = night;
    r.setRenderTarget(null); this.quad.render(r);
  }
  dispose() { this.rt.dispose(); this.ao?.dispose(); this.bloom.dispose(); this.mat.dispose(); this.quad.dispose(); }
}

export class Renderer {
  /** Weather (emergency.ts): storm darkness in [0, 1] and a lightning flash that decays. */
  storm = 0; flash = 0;
  renderer: THREE.WebGLRenderer; scene = new THREE.Scene(); camera: THREE.PerspectiveCamera;
  sun = new THREE.DirectionalLight(0xffffff, 3); hemi = new THREE.HemisphereLight(0xcfe3ff, 0x6b6250, 0.6);
  atm: Atmosphere; sky: THREE.Mesh; stars: THREE.Points; pmrem: THREE.PMREMGenerator; envRT: THREE.WebGLRenderTarget | null = null;
  envScene = new THREE.Scene();
  sunDir = new THREE.Vector3(); night = 0; day = 1; warm = 0; t = 0.2; post: Post | null = null; lastEnvAngle = -9; quality: Quality = 'high';
  private shadowSize = 36; csm: CSM | null = null; private csmMats = new Map<THREE.Material, { fn: any; key: () => string }>();
  constructor(canvas: HTMLCanvasElement, quality: Quality) {
    this.quality = quality;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: PRESETS[quality].aa, powerPreference: 'high-performance' });
    const r = this.renderer;
    r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 0.5;
    r.shadowMap.type = THREE.PCFShadowMap; r.info.autoReset = false;
    this.camera = new THREE.PerspectiveCamera(52, 1, 0.3, 1200);
    this.scene.fog = new THREE.FogExp2(0xbfd0dd, 0.0062);
    // the sky: a physically based atmosphere (atmosphere.ts), also used for the environment lighting
    this.atm = new Atmosphere(r); this.sky = this.atm.dome; this.scene.add(this.sky); this.envScene.add(this.atm.makeDome(12)); // the environment (ambient and reflections) gets a brighter copy: the sky dome alone under-fills the shade
    this.scene.add(this.hemi, this.sun, this.sun.target);
    const sh = this.sun.shadow; sh.bias = -0.0004; sh.normalBias = 0.6;
    Object.assign(sh.camera, { left: -this.shadowSize, right: this.shadowSize, top: this.shadowSize, bottom: -this.shadowSize, near: 1, far: 220 });
    // stars
    const sp: number[] = []; for (let i = 0; i < 900; i++) { const u = Math.random() * 2 - 1, a = Math.random() * 6.283, r2 = Math.sqrt(1 - u * u); if (u < 0.05) continue; sp.push(r2 * Math.cos(a) * 800, u * 800, r2 * Math.sin(a) * 800); }
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
    this.stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xffffff, size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false }));
    this.scene.add(this.stars);
    this.pmrem = new THREE.PMREMGenerator(r);
    this.setQuality(quality);
  }
  setQuality(q: Quality) {
    this.quality = q; const p = PRESETS[q];
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, p.pr));
    this.renderer.shadowMap.enabled = p.shadow > 0; this.sun.castShadow = p.shadow > 0;
    if (p.shadow) { this.sun.shadow.mapSize.set(p.shadow, p.shadow); this.sun.shadow.map?.dispose(); (this.sun.shadow as any).map = null; }
    this.scene.traverse((o: any) => { if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m: THREE.Material) => (m.needsUpdate = true)); });
    this.setupCascades(p.cascades && p.shadow ? p : null);
    this.post?.dispose(); this.post = p.post === 'off' ? null : new Post(this.renderer, this.scene, this.camera, p.post === 'full', p.aa ? 4 : 0, this.atm);
    this.lastEnvAngle = -9; this.resize();
  }
  /**
   * Cascaded shadows: three's CSM add-on, with one directional light per cascade replacing the sun. CSM swaps the lighting
   * shader chunks globally and sets each material's onBeforeCompile, so materials are taken over here as they appear:
   * their own shader patches (people, windows) run first, and each gets its own program cache key.
   */
  private setupCascades(p: (typeof PRESETS)['high'] | null) {
    if (this.csm) {
      // CSM.dispose() deletes each material's onBeforeCompile, so restore the materials' own hooks after it, not before
      this.csm.remove(); this.csm.dispose(); this.csm = null;
      for (const [m, o] of this.csmMats) { m.onBeforeCompile = o.fn; m.customProgramCacheKey = o.key; if (m.defines) { delete m.defines.USE_CSM; delete m.defines.CSM_CASCADES; delete m.defines.CSM_FADE; } m.needsUpdate = true; }
      this.csmMats.clear();
    }
    if (!p) { if (!this.sun.parent) this.scene.add(this.sun, this.sun.target); return; }
    this.csm = new CSM({ camera: this.camera, parent: this.scene, cascades: p.cascades, maxFar: p.shadowFar, mode: 'practical', shadowMapSize: p.shadow, shadowBias: -0.0003, lightNear: 1, lightFar: 900, lightMargin: 140, lightIntensity: 1 });
    this.csm.fade = true; for (const l of this.csm.lights) { l.shadow.normalBias = 0.5; }
    // beyond the first cascade only big casters (buildings, merged blocks) draw into the shadow map: layer 2, see adoptForCascades
    for (let i = 1; i < this.csm.lights.length; i++) this.csm.lights[i].shadow.camera.layers.set(2);
    this.scene.remove(this.sun); // the cascade lights are the sun now (its position and colour are still worked out on this.sun)
  }
  private adoptForCascades() {
    const csm = this.csm!;
    this.scene.traverseVisible((o: any) => {
      if (!o.material) return;
      if (o.castShadow && !o.userData.csmSized) { o.userData.csmSized = true; if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere(); const r = (o.geometry.boundingSphere?.radius ?? 0) * Math.max(o.scale.x, o.scale.y, o.scale.z); if (r > 7 && !o.isSkinnedMesh) o.layers.enable(2); }
      for (const m of (Array.isArray(o.material) ? o.material : [o.material]) as any[]) {
        if (this.csmMats.has(m) || !(m.isMeshStandardMaterial || m.isMeshLambertMaterial || m.isMeshPhongMaterial || m.isMeshToonMaterial)) continue;
        const fn = m.onBeforeCompile, key = m.customProgramCacheKey, k0 = m.customProgramCacheKey();
        csm.setupMaterial(m); const csmFn = m.onBeforeCompile;
        m.onBeforeCompile = function (this: any, sh: any, r: any) { fn.call(this, sh, r); csmFn.call(this, sh, r); };
        m.customProgramCacheKey = () => k0 + '|csm'; m.needsUpdate = true; this.csmMats.set(m, { fn, key });
      }
    });
  }
  resize() { const w = window.innerWidth, h = window.innerHeight; this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.csm?.updateFrustums(); if (this.post) { const s = this.renderer.getDrawingBufferSize(new THREE.Vector2()); this.post.setSize(s.x, s.y); } }

  /** Advance the day cycle. 72% of the cycle is daylight. */
  updateSky(dt: number, reduceMotion: boolean) {
    if (!reduceMotion) this.t = (this.t + dt / 480) % 1;
    const t = reduceMotion ? 0.2 : this.t;
    const ang = t < 0.72 ? (t / 0.72) * Math.PI : Math.PI + ((t - 0.72) / 0.28) * Math.PI;
    const elev = Math.sin(ang);
    this.day = THREE.MathUtils.smoothstep(elev, -0.1, 0.22); this.night = 1 - this.day;
    const az = ang * 0.9 + 0.6;
    this.sunDir.set(Math.cos(az) * Math.cos(Math.asin(Math.max(-1, elev))), elev, Math.sin(az) * 0.6).normalize();
    const skyDir = this.sunDir.clone(); if (skyDir.y < -0.25) skyDir.y = -0.25;
    this.atm.update(skyDir, this.night);
    const dusk = Math.exp(-(((elev - 0.06) / 0.14) ** 2));
    // warm light from a low sun, from late afternoon (golden hour) to sunset
    const warm = this.day * THREE.MathUtils.smoothstep(0.55 - elev, 0, 0.45); this.warm = warm;
    // sun by day, cool moon by night (light comes from above either way)
    const moon = this.night > 0.5;
    const lightDir = moon ? new THREE.Vector3(-0.4, 0.8, 0.45).normalize() : new THREE.Vector3(this.sunDir.x, Math.max(0.12, this.sunDir.y), this.sunDir.z).normalize();
    this.sun.position.copy(lightDir).multiplyScalar(90); // offset relative to target; see followShadow
    this.sun.userData.dir = lightDir;
    // a slightly warm key light against a cooler, weaker sky fill gives shadows depth without crushing them
    this.sun.color.set(0xfff3e2).lerp(new THREE.Color(0xffb27a), Math.max(dusk * 0.7, warm * 0.6)); if (moon) this.sun.color.set(0x9db4ff);
    this.sun.intensity = moon ? 1.5 * this.night : 0.3 + 2.2 * this.day;
    // at night a blue city glow fills the shadows: streets stay readable away from the lamps
    this.hemi.intensity = 0.38 * this.day + 1.55 * this.night; this.hemi.color.set(0x7f9bd6).lerp(new THREE.Color(0xc4dcff), this.day); this.hemi.groundColor.set(0x3a3f52).lerp(new THREE.Color(0x6b6250), this.day);
    const fog = new THREE.Color(0x0c1526).lerp(new THREE.Color(0xc4d3de), this.day).lerp(new THREE.Color(0xe3b48c), Math.max(dusk * 0.55, warm * 0.35));
    // a storm (emergency.ts) greys the fog and dims the light; lightning briefly lifts it
    (this.scene.fog as THREE.FogExp2).color.copy(fog).lerp(new THREE.Color(0x5d6670).multiplyScalar(0.3 + 0.7 * this.day), this.storm * 0.7);
    (this.stars.material as THREE.PointsMaterial).opacity = Math.max(0, this.night - 0.3);
    this.renderer.toneMappingExposure = (0.6 + 0.3 * this.night) * (1 - this.storm * 0.32) + this.flash * 1.4;
    // environment lighting from the sky, refreshed when the sun has moved a little
    if (PRESETS[this.quality].env && Math.abs(ang - this.lastEnvAngle) > 0.06) this.refreshEnv(skyDir, ang);
    else if (!PRESETS[this.quality].env && this.lastEnvAngle === -9) this.refreshEnv(new THREE.Vector3(0.3, 0.6, 0.3).normalize(), 0.9);
    return this.night;
  }
  private refreshEnv(dir: THREE.Vector3, ang: number) {
    this.lastEnvAngle = ang; void dir;
    const old = this.envRT; this.envRT = this.pmrem.fromScene(this.envScene as any, 0, 0.1, 2000);
    this.scene.environment = this.envRT.texture; this.scene.environmentIntensity = 0.2 + 0.28 * this.day; old?.dispose();
  }
  /** Keep the shadow camera centred on the player, snapped to whole shadow texels so edges do not shimmer. */
  followShadow(target: THREE.Vector3) {
    const dir: THREE.Vector3 = this.sun.userData.dir || new THREE.Vector3(0.4, 0.8, 0.3);
    const size = this.sun.shadow.mapSize.x || 1024, texel = (this.shadowSize * 2) / size;
    const m = new THREE.Matrix4().lookAt(new THREE.Vector3(), dir.clone().negate(), new THREE.Vector3(0, 1, 0));
    const inv = m.clone().invert(); const p = target.clone().applyMatrix4(inv);
    p.x = Math.round(p.x / texel) * texel; p.y = Math.round(p.y / texel) * texel; p.applyMatrix4(m);
    this.sun.target.position.copy(p); this.sun.position.copy(p).addScaledVector(dir, 100); this.sun.target.updateMatrixWorld();
  }
  render() {
    this.renderer.info.reset(); this.sky.position.copy(this.camera.position);
    if (this.csm) {
      this.adoptForCascades();
      const dir: THREE.Vector3 = this.sun.userData.dir || new THREE.Vector3(0.4, 0.8, 0.3); this.csm.lightDirection.copy(dir).negate();
      for (const l of this.csm.lights) { l.color.copy(this.sun.color); l.intensity = this.sun.intensity; }
      this.camera.updateMatrixWorld(); this.csm.update();
    }
    if (this.post) {
      // with post-processing the haze is the aerial perspective in the final pass, so the scene's own fog is switched off
      const fog = this.scene.fog as THREE.FogExp2, d = fog.density; fog.density = 0;
      this.post.render(this.warm, this.night, this.renderer.toneMappingExposure, d); fog.density = d;
    } else this.renderer.render(this.scene, this.camera);
  }
}
