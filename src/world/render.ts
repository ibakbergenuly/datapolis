// Renderer, sky, sun/moon, environment lighting, fog, quality presets.
import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

export type Quality = 'high' | 'medium' | 'low';
/** Draw distances (m): crowd members, vehicles, and street props and trees. Buildings are never hidden (skyline). */
/** `post`: the post-processing pass (see Post): 'full' = ambient occlusion + bloom + colour grade, 'grade' = bloom + grade, 'off' = direct render. */
export const PRESETS: Record<Quality, { pr: number; shadow: number; crowd: number; aa: boolean; env: boolean; crowdDist: number; carDist: number; propDist: number; post: 'full' | 'grade' | 'off' }> = {
  high: { pr: 1.5, shadow: 2048, crowd: 30, aa: true, env: true, crowdDist: 120, carDist: 240, propDist: 220, post: 'full' },
  medium: { pr: 1.25, shadow: 1024, crowd: 20, aa: true, env: true, crowdDist: 90, carDist: 180, propDist: 160, post: 'grade' },
  low: { pr: 1, shadow: 0, crowd: 12, aa: false, env: false, crowdDist: 70, carDist: 140, propDist: 120, post: 'off' },
};

/**
 * Post-processing (prototype). The scene renders once into an HDR target with a depth texture.
 * Ambient occlusion (three's GTAO) reads that depth at half resolution and rebuilds normals from it, so the scene
 * is not drawn a second time. Bloom picks out bright lights (lamps, windows, the sun at dusk). One final pass
 * applies the occlusion and bloom, tone maps, converts to sRGB and grades the colour by time of day.
 */
class Post {
  rt: THREE.WebGLRenderTarget; ao: GTAOPass | null = null; bloom: UnrealBloomPass; quad: FullScreenQuad; mat: THREE.ShaderMaterial;
  constructor(private r: THREE.WebGLRenderer, private scene: THREE.Scene, private camera: THREE.PerspectiveCamera, withAO: boolean, samples: number) {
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
        uWarm: { value: 0 }, uNight: { value: 0 }, uVignette: { value: 0.22 }, uDebug: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `
        uniform sampler2D tScene; uniform sampler2D tAO; uniform float uAO, uWarm, uNight, uVignette, uDebug; varying vec2 vUv;
        void main() {
          vec3 c = texture2D(tScene, vUv).rgb;
          if (uAO > 0.5) { float ao = texture2D(tAO, vUv).r; c *= mix(1.0, ao, 0.85); }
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
  render(warm: number, night: number, exposure: number) {
    const r = this.r;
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
  renderer: THREE.WebGLRenderer; scene = new THREE.Scene(); camera: THREE.PerspectiveCamera;
  sun = new THREE.DirectionalLight(0xffffff, 3); hemi = new THREE.HemisphereLight(0xcfe3ff, 0x6b6250, 0.6);
  sky = new Sky(); stars: THREE.Points; pmrem: THREE.PMREMGenerator; envRT: THREE.WebGLRenderTarget | null = null;
  envScene = new THREE.Scene(); envSky = new Sky();
  sunDir = new THREE.Vector3(); night = 0; day = 1; warm = 0; t = 0.2; post: Post | null = null; lastEnvAngle = -9; quality: Quality = 'high';
  private shadowSize = 36;
  constructor(canvas: HTMLCanvasElement, quality: Quality) {
    this.quality = quality;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: PRESETS[quality].aa, powerPreference: 'high-performance' });
    const r = this.renderer;
    r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 0.5;
    r.shadowMap.type = THREE.PCFShadowMap; r.info.autoReset = false;
    this.camera = new THREE.PerspectiveCamera(52, 1, 0.3, 1200);
    this.scene.fog = new THREE.FogExp2(0xbfd0dd, 0.0062);
    this.sky.scale.setScalar(1000); this.scene.add(this.sky);
    this.envSky.scale.setScalar(1000); this.envScene.add(this.envSky);
    for (const s of [this.sky, this.envSky]) { const u = s.material.uniforms; u.turbidity.value = 5.5; u.rayleigh.value = 1.4; u.mieCoefficient.value = 0.004; u.mieDirectionalG.value = 0.82; }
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
    this.post?.dispose(); this.post = p.post === 'off' ? null : new Post(this.renderer, this.scene, this.camera, p.post === 'full', p.aa ? 4 : 0);
    this.lastEnvAngle = -9; this.resize();
  }
  resize() { const w = window.innerWidth, h = window.innerHeight; this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); if (this.post) { const s = this.renderer.getDrawingBufferSize(new THREE.Vector2()); this.post.setSize(s.x, s.y); } }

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
    this.sky.material.uniforms.sunPosition.value.copy(skyDir);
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
    this.sun.intensity = moon ? 0.75 * this.night : 0.3 + 2.2 * this.day;
    this.hemi.intensity = 0.28 + 0.1 * this.day; this.hemi.color.set(moon ? 0x4a5f8a : 0xc4dcff);
    const fog = new THREE.Color(0x0c1526).lerp(new THREE.Color(0xc4d3de), this.day).lerp(new THREE.Color(0xe3b48c), Math.max(dusk * 0.55, warm * 0.35));
    (this.scene.fog as THREE.FogExp2).color.copy(fog);
    (this.stars.material as THREE.PointsMaterial).opacity = Math.max(0, this.night - 0.3);
    this.renderer.toneMappingExposure = 0.48 + 0.3 * this.night;
    // environment lighting from the sky, refreshed when the sun has moved a little
    if (PRESETS[this.quality].env && Math.abs(ang - this.lastEnvAngle) > 0.06) this.refreshEnv(skyDir, ang);
    else if (!PRESETS[this.quality].env && this.lastEnvAngle === -9) this.refreshEnv(new THREE.Vector3(0.3, 0.6, 0.3).normalize(), 0.9);
    return this.night;
  }
  private refreshEnv(dir: THREE.Vector3, ang: number) {
    this.lastEnvAngle = ang; this.envSky.material.uniforms.sunPosition.value.copy(dir);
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
  render() { this.renderer.info.reset(); if (this.post) this.post.render(this.warm, this.night, this.renderer.toneMappingExposure); else this.renderer.render(this.scene, this.camera); }
}
