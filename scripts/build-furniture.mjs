// Builds public/furniture.glb from the Kenney Furniture Kit (CC0): all 140 models, scaled to metres.
// Usage: node scripts/build-furniture.mjs "<path to the kit's 'Models/GLTF format' folder>"
//
// Each model becomes one node named after its file (desk, chairDesk, wallWindow…), scaled by SCALE
// (Kenney's walls are 1 unit wide and 1.29 tall; at 2.15 a wall is 2.8 m high and a table 0.72 m). The kit
// colours everything with a few shared flat materials (wood, metal, carpet, plant, glass…); they are merged so
// the game can dress them by name.
import fs from 'node:fs';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { mergeDocuments, unpartition, dedup, prune, reorder, quantize } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';

const dir = process.argv[2];
if (!dir || !fs.existsSync(dir)) { console.error("Pass the kit's 'Models/GLTF format' folder"); process.exit(1); }
const OUT = path.resolve('public/furniture.glb'), SCALE = 2.15;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
await MeshoptEncoder.ready; io.registerDependencies({ 'meshopt.encoder': MeshoptEncoder });

let doc = null;
for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.glb')).sort()) {
  const d = await io.read(path.join(dir, f)), name = path.basename(f, '.glb');
  // keep each model's own node tree under one node named after the file, scaled to metres (the game bakes it at load)
  const scene = d.getRoot().listScenes()[0], top = d.createNode(name).setScale([SCALE, SCALE, SCALE]);
  for (const c of scene.listChildren()) { scene.removeChild(c); top.addChild(c); }
  scene.addChild(top);
  if (!doc) doc = d; else mergeDocuments(doc, d);
}
const [main, ...rest] = doc.getRoot().listScenes();
for (const sc of rest) { for (const n of sc.listChildren()) main.addChild(n); sc.dispose(); }
// one material per Kenney colour name
const byName = new Map();
for (const m of doc.getRoot().listMaterials()) { const k = m.getName(); if (!byName.has(k)) { byName.set(k, m); continue; } for (const p of m.listParents()) if (p.propertyType === 'Primitive') p.setMaterial(byName.get(k)); m.dispose(); }
await doc.transform(unpartition(), dedup(), prune(), reorder({ encoder: MeshoptEncoder, target: 'size' }), quantize({ quantizePosition: 14, quantizeNormal: 8 }));
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
await io.write(OUT, doc);
console.log('wrote', OUT, (fs.statSync(OUT).size / 1024).toFixed(0), 'KB;', main.listChildren().length, 'models; materials:', [...byName.keys()].join(', '));
