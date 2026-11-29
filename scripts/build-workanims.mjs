// Builds public/workanims.glb from Mixamo animations already gathered into one .glb (scripts/dev/fbxanims2glb.py):
// typing, sitting and standing talk, arguing, phone calls, clapping, pointing, a handshake.
// Usage: node scripts/build-workanims.mjs <raw.glb>
//
// Long clips are cut to MAX seconds, finger tracks are kept only for typing and clapping, keys that linear
// interpolation reproduces are dropped, and the result is compressed. The skeleton (no mesh) is the source the game retargets from.
import fs from 'node:fs';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { resample, prune, dedup } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';

const src = process.argv[2]; if (!src) { console.error('Pass the raw animations .glb'); process.exit(1); }
const OUT = path.resolve('public/workanims.glb'), MAX = 8;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
await MeshoptEncoder.ready; io.registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(src);
for (const a of doc.getRoot().listAnimations()) {
  // finger tracks only where the hands are the point (typing, clapping)
  if (!/Typing|Clapping/.test(a.getName())) for (const c of a.listChannels()) if (/Hand(Thumb|Index|Middle|Ring|Pinky)/.test(c.getTargetNode()?.getName() || '')) { const sm = c.getSampler(); c.dispose(); sm?.dispose(); }
  for (const s of a.listSamplers()) {
    const t = s.getInput(), v = s.getOutput(), n = t.getCount(); let keep = n;
    for (let i = 0; i < n; i++) if (t.getScalar(i) > MAX) { keep = i; break; }
    if (keep >= n) continue;
    const size = v.getElementSize(), ti = t.getArray().slice(0, keep), vo = v.getArray().slice(0, keep * size);
    s.setInput(doc.createAccessor().setType('SCALAR').setArray(ti).setBuffer(t.getBuffer()));
    s.setOutput(doc.createAccessor().setType(v.getType()).setArray(vo).setBuffer(v.getBuffer()));
  }
}
await doc.transform(prune(), resample({ tolerance: 8e-4 }), dedup(), prune());
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
await io.write(OUT, doc);
let keys = 0; for (const a of doc.getRoot().listAnimations()) for (const c of a.listChannels()) keys += c.getSampler().getInput().getCount();
console.log('wrote', OUT, (fs.statSync(OUT).size / 1024).toFixed(0), 'KB;', doc.getRoot().listAnimations().map((a) => a.getName()).join(', '), '|', keys, 'keys');
