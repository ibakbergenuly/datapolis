// Ground speed an in-place walk/run clip implies: how fast the planted foot slides backwards (m/s at timescale 1).
import fs from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
globalThis.self = globalThis; globalThis.window = globalThis;
const buf = fs.readFileSync(process.argv[2]);
const loader = new GLTFLoader();
loader.register((parser) => ({ name: 'notex', loadTexture: () => Promise.resolve(null) }));
const gltf = await new Promise((res, rej) => loader.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '', res, rej));
const scene = gltf.scene, mixer = new THREE.AnimationMixer(scene);
const foot = (n) => scene.getObjectByName(n);
for (const name of process.argv.slice(3)) {
  const clip = gltf.animations.find((a) => a.name === name); if (!clip) { console.log('no', name); continue; }
  mixer.stopAllAction(); mixer.clipAction(clip).play();
  const N = 120, samples = [];
  for (let i = 0; i <= N; i++) { mixer.setTime((i / N) * clip.duration); scene.updateMatrixWorld(true); const l = foot('ball_l').getWorldPosition(new THREE.Vector3()), r = foot('ball_r').getWorldPosition(new THREE.Vector3()); samples.push([l, r]); }
  // stance = the lower foot; its forward-axis velocity
  let sum = 0, cnt = 0; const dt = clip.duration / N;
  for (let i = 0; i < N; i++) { const [l0, r0] = samples[i], [l1, r1] = samples[i + 1]; const low = l0.y < r0.y ? [l0, l1] : [r0, r1]; const v = Math.hypot(low[1].x - low[0].x, low[1].z - low[0].z) / dt; sum += v; cnt++; }
  const ys = samples.map(([l, r]) => Math.min(l.y, r.y));
  console.log(name.padEnd(22), 'duration', clip.duration.toFixed(2), 's; implied speed', (sum / cnt).toFixed(2), 'm/s; foot min y', Math.min(...ys).toFixed(3));
}
