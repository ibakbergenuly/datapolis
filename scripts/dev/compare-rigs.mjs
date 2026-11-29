// Compare bone rest rotations of the Male/Female rigs in public/people.glb with another glTF's skeleton (by name).
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const people = await io.read('public/people.glb'), other = await io.read(process.argv[2]);
const sub = (root) => { const m = {}; const walk = (n) => { m[n.getName()] = n; n.listChildren().forEach(walk); }; walk(root); return m; };
const B = Object.fromEntries(other.getRoot().listNodes().map((n) => [n.getName(), n]));
for (const rig of ['Male', 'Female']) {
  const A = sub(people.getRoot().listNodes().find((n) => n.getName() === rig)); let maxQ = 0, worst = '', maxT = 0, wT = '';
  for (const [k, n] of Object.entries(A)) { const m = B[k]; if (!m || k === rig) continue;
    const q1 = n.getRotation(), q2 = m.getRotation(), dot = Math.abs(q1.reduce((s, v, i) => s + v * q2[i], 0)), ang = 2 * Math.acos(Math.min(1, dot)) * 180 / Math.PI;
    const dt = Math.hypot(...n.getTranslation().map((v, i) => v - m.getTranslation()[i]));
    if (ang > maxQ) { maxQ = ang; worst = k; } if (dt > maxT) { maxT = dt; wT = k; }
  }
  console.log(rig, 'max rest-rotation diff', maxQ.toFixed(2), 'deg at', worst, '| max bone-offset diff', maxT.toFixed(3), 'at', wT, '| pelvis', A.pelvis.getTranslation().map((v) => v.toFixed(3)), 'vs', B.pelvis.getTranslation().map((v) => v.toFixed(3)));
}
