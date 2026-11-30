import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { getBounds } from '@gltf-transform/functions';
import fs from 'node:fs'; import path from 'node:path';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const dir = process.argv[2], pick = process.argv[3] ? new RegExp(process.argv[3]) : /./;
for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.glb') && pick.test(f)).sort()) {
  const d = await io.read(path.join(dir, f)); const b = getBounds(d.getRoot().listScenes()[0]);
  const s = b.max.map((v, i) => (v - b.min[i]).toFixed(2)); let tris = 0; for (const m of d.getRoot().listMeshes()) for (const p of m.listPrimitives()) tris += (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3;
  console.log(f.padEnd(34), 'w', s[0], 'h', s[1], 'd', s[2], 'tris', tris, 'min', b.min.map((v) => v.toFixed(2)).join(','));
}
