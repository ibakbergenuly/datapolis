// Builds public/<kit>.glb from the Kenney City Kit (Suburban), City Kit (Industrial) and City Kit (Roads) (all CC0).
// Usage: node scripts/build-kenney-kits.mjs <kit> "<the kit's 'Models/GLB format' folder>"
//   kit = suburban | industrial | roads
//
// These kits colour every model from one shared 512 px texture of flat swatches (colormap.png). Each model becomes
// one node named after its file (building-type-a, shipping-container-b…) in Kenney units; the game scales on
// placement and keeps the one texture, so a whole district draws with one material. The texture stays lossless:
// lossy compression would bleed neighbouring swatches into each other.
import fs from 'node:fs';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { mergeDocuments, unpartition, dedup, prune, reorder, quantize, textureCompress, weld } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';

const KITS = {
  suburban: /^(building-type-[a-u]|fence(-\dx\d|-low)?|driveway-(long|short)|path-(long|short|stones-long|stones-short)|planter|tree-(large|small))$/,
  industrial: /./,
  roads: /^(construction-(barrier|cone|fence|light)|dumpster|electricity-(pole|pole-wide|wires)|sign-highway(-wide)?|light-curved(-double)?|bridge-pillar(-wide)?|road-sign-(street|warning))$/,
};
const [kit, dir] = process.argv.slice(2);
if (!KITS[kit] || !dir || !fs.existsSync(dir)) { console.error('Usage: node scripts/build-kenney-kits.mjs suburban|industrial|roads "<Models/GLB format folder>"'); process.exit(1); }
const OUT = path.resolve(`public/${kit === 'roads' ? 'roadkit' : kit}.glb`);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
await MeshoptEncoder.ready; io.registerDependencies({ 'meshopt.encoder': MeshoptEncoder });

let doc = null, n = 0;
for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.glb')).sort()) {
  const name = path.basename(f, '.glb'); if (!KITS[kit].test(name)) continue;
  const d = await io.read(path.join(dir, f)), scene = d.getRoot().listScenes()[0], top = d.createNode(name);
  for (const c of scene.listChildren()) { scene.removeChild(c); top.addChild(c); }
  scene.addChild(top); n++;
  if (!doc) doc = d; else mergeDocuments(doc, d);
}
const [main, ...rest] = doc.getRoot().listScenes();
for (const sc of rest) { for (const c of sc.listChildren()) main.addChild(c); sc.dispose(); }
await doc.transform(
  dedup(), // one colormap texture and one material, shared by every model
  unpartition(), weld(), prune(),
  textureCompress({ encoder: sharp, targetFormat: 'webp', lossless: true }),
  reorder({ encoder: MeshoptEncoder, target: 'size' }), quantize({ quantizePosition: 14, quantizeNormal: 8, quantizeTexcoord: 12 }),
);
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
await io.write(OUT, doc);
const root = doc.getRoot();
console.log('wrote', OUT, (fs.statSync(OUT).size / 1024).toFixed(0), 'KB;', n, 'models;', root.listMaterials().length, 'materials;', root.listTextures().length, 'textures');
