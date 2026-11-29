// Renderer, sky, sun/moon, environment lighting, fog, quality presets.
import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';

export type Quality = 'high' | 'medium' | 'low';
/** Draw distances (m): crowd members, vehicles, and street props and trees. Buildings are never hidden (skyline). */
export const PRESETS: Record<Quality, { pr: number; shadow: number; crowd: number; aa: boolean; env: boolean; crowdDist: number; carDist: number; propDist: number }> = {
  high: { pr: 1.5, shadow: 2048, crowd: 30, aa: true, env: true, crowdDist: 120, carDist: 240, propDist: 220 },
  medium: { pr: 1.25, shadow: 1024, crowd: 20, aa: true, env: true, crowdDist: 90, carDist: 180, propDist: 160 },
  low: { pr: 1, shadow: 0, crowd: 12, aa: false, env: false, crowdDist: 70, carDist: 140, propDist: 120 },
};

export class Renderer {
  renderer: THREE.WebGLRenderer; scene = new THREE.Scene(); camera: THREE.PerspectiveCamera;
  sun = new THREE.DirectionalLight(0xffffff, 3); hemi = new THREE.HemisphereLight(0xcfe3ff, 0x6b6250, 0.6);
  sky = new Sky(); stars: THREE.Points; pmrem: THREE.PMREMGenerator; envRT: THREE.WebGLRenderTarget | null = null;
  envScene = new THREE.Scene(); envSky = new Sky();
  sunDir = new THREE.Vector3(); night = 0; day = 1; t = 0.2; lastEnvAngle = -9; quality: Quality = 'high';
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
    this.lastEnvAngle = -9; this.resize();
  }
  resize() { const w = window.innerWidth, h = window.innerHeight; this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }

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
    const warm = this.day * THREE.MathUtils.smoothstep(0.55 - elev, 0, 0.45);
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
  render() { this.renderer.info.reset(); this.renderer.render(this.scene, this.camera); }
}
