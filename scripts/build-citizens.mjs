// Builds public/citizens.glb from Mixamo characters already converted to .glb (scripts/dev/fbx2glb.py).
// Usage: node scripts/build-citizens.mjs <Ch07.glb> <Ch17.glb> <Ch22.glb> ...          -> public/citizens.glb (all in one)
//        node scripts/build-citizens.mjs --each public/characters <kate.glb> ...     -> one file per character
//
// For each character: joins the clothing/body meshes that share a material into one skinned mesh, simplifies
// them for a game that sees them from a few metres away, drops the specular maps, and resizes the colour and
// normal maps to WebP. The root node keeps the file's name (Ch07…); the game retargets the Universal Animation
// Library clips onto each Mixamo skeleton at load.
import fs from 'node:fs';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { mergeDocuments, unpartition, join, weld, simplify, prune, dedup, textureCompress, reorder, quantize } from '@gltf-transform/functions';
import { MeshoptSimplifier, MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';

const args = process.argv.slice(2), EACH = args[0] === '--each' ? path.resolve(args[1]) : null, files = EACH ? args.slice(2) : args;
if (!files.length) { console.error('Pass the converted character .glb files'); process.exit(1); }
const OUT = path.resolve('public/citizens.glb');
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
await MeshoptSimplifier.ready; await MeshoptEncoder.ready;
io.registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const tris = (d) => d.getRoot().listMeshes().reduce((s, m) => s + m.listPrimitives().reduce((t, p) => t + (p.getIndices()?.getCount() ?? 0) / 3, 0), 0);

async function prepare(f) {
  const d = await io.read(f), name = path.basename(f, '.glb');
  d.getRoot().listScenes()[0].listChildren()[0].setName(name);
  for (const t of d.getRoot().listTextures()) t.setName(`${name}_${t.getName() || 'tex'}`);
  const before = tris(d);
  await d.transform(weld(), join({ keepNamed: false }), simplify({ simplifier: MeshoptSimplifier, ratio: 0.22, error: 0.0015 }), prune());
  for (const m of d.getRoot().listMaterials()) { m.setMetallicFactor(0).setRoughnessFactor(0.72); if (/hair/i.test(m.getName())) m.setAlphaMode('MASK').setAlphaCutoff(0.4).setDoubleSided(true); }
  console.log(name, 'meshes', d.getRoot().listMeshes().length, 'triangles', before, '->', tris(d));
  return d;
}
async function finish(doc, out) {
const [main, ...rest] = doc.getRoot().listScenes();
for (const sc of rest) { for (const n of sc.listChildren()) main.addChild(n); sc.dispose(); }
await doc.transform(unpartition(), dedup(), prune());
await doc.transform(
  textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [1024, 1024], quality: 80, slots: /^baseColorTexture$/ }),
  textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [512, 512], quality: 85, slots: /^normalTexture$/ }),
);
await doc.transform(reorder({ encoder: MeshoptEncoder, target: 'size' }), quantize({ quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 12 }));
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
await io.write(out, doc);
console.log('wrote', out, (fs.statSync(out).size / 1024).toFixed(0), 'KB');
}
if (EACH) {
  fs.mkdirSync(EACH, { recursive: true });
  for (const f of files) await finish(await prepare(f), path.join(EACH, path.basename(f)));
} else {
  let doc = null;
  for (const f of files) { const d = await prepare(f); if (!doc) doc = d; else mergeDocuments(doc, d); }
  await finish(doc, OUT);
}
