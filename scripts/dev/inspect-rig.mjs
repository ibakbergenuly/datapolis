import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(process.argv[2]);
const r = (v) => v.map((x) => +x.toFixed(3));
for (const arm of doc.getRoot().listScenes()[0].listChildren()) {
  const name = arm.getName(); if (!/Male|Female|Hair_SimpleParted|Hair_Long/.test(name)) continue;
  const find = (n) => { let f = null; arm.traverse((x) => { if (x.getName() === n) f = x; }); return f; };
  const out = {};
  for (const j of ['pelvis', 'spine_01', 'spine_03', 'neck_01', 'Head', 'clavicle_l', 'upperarm_l', 'lowerarm_l', 'hand_l', 'upperarm_r', 'thigh_l', 'calf_l', 'foot_l', 'ball_l']) { const n = find(j); if (n) out[j] = r(n.getWorldTranslation()); }
  console.log(name, JSON.stringify(out));
  arm.traverse((n) => {
    const m = n.getMesh(); if (!m) return; const p = m.listPrimitives()[0];
    const J = p.getAttribute('JOINTS_0'), W = p.getAttribute('WEIGHTS_0'), P = p.getAttribute('POSITION');
    const joints = n.getSkin().listJoints(); const used = new Set(); const a = [], w = [];
    for (let i = 0; i < J.getCount(); i++) { J.getElement(i, a); W.getElement(i, w); for (let k = 0; k < 4; k++) if (w[k] > 0.01) used.add(joints[a[k]].getName()); }
    const mn = P.getMin([]), mx = P.getMax([]);
    console.log('  ', n.getName(), 'verts', P.getCount(), 'bbox', r(mn), r(mx), 'joints used', used.size <= 6 ? [...used].join(',') : used.size);
  });
}
