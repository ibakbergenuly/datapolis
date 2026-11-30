// Builds public/vehicles.glb from the fifteen vehicle models (one .glb per vehicle; mint.gg free cars, CC0).
// Usage: node scripts/build-vehicles.mjs <folder with the .glb files>
//
// The source models are single textured meshes about 1.9 units long, front towards +Z, centred on the origin.
// For each one the script:
//  - scales it to real-world size (width, height, length in metres), sits it on the ground, centres it
//  - simplifies it to about a quarter of its triangles (it is seen from a chase camera or across a street)
//  - resizes the colour map to 512 px and the normal and metal/rough maps to 256-512 px, as WebP
// then merges them all into one file with nodes named by kind (sedan, taxi, bus…) and compresses the geometry.
import fs from 'node:fs';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { mergeDocuments, unpartition, prune, dedup, textureCompress, simplifyPrimitive, reorder, transformPrimitive, weld, getBounds, quantize } from '@gltf-transform/functions';
import { MeshoptSimplifier, MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';

const dir = process.argv[2];
if (!dir || !fs.existsSync(dir)) { console.error('Pass the folder that holds the vehicle .glb files'); process.exit(1); }
const OUT = path.resolve('public/vehicles.glb');
// kind: [match in file name, width, height, length]
const KINDS = {
  sedan: [/silver-sedan/, 1.86, 1.45, 4.7],
  sports: [/sports-car/, 1.96, 1.18, 4.5],
  suv: [/suv/, 1.98, 1.85, 4.95],
  taxi: [/taxi/, 1.86, 1.5, 4.7],
  police: [/police/, 1.9, 1.55, 5.1],
  pickup: [/pickup/, 2.02, 1.9, 5.6],
  ambulance: [/ambulance/, 2.2, 2.6, 6.2],
  schoolbus: [/school-bus/, 2.45, 3.0, 10.2],
  bus: [/transit-bus/, 2.55, 3.2, 11.4],
  firetruck: [/fire-truck/, 2.5, 3.25, 9.6],
  minivan: [/minivan/, 2.0, 1.75, 5.1],
  wagon: [/station-wagon/, 1.9, 1.48, 4.85],
  coupe: [/compact-coupe/, 1.8, 1.38, 4.35],
  decker: [/double-decker/, 2.55, 4.4, 10.8],
  semi: [/semi-truck/, 2.5, 3.9, 6.8],
};
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
await MeshoptSimplifier.ready; await MeshoptEncoder.ready;
io.registerDependencies({ 'meshopt.encoder': MeshoptEncoder });

const files = fs.readdirSync(dir).filter((f) => f.endsWith('.glb'));
let doc = null;
for (const [kind, [re, W, H, L]] of Object.entries(KINDS)) {
  const file = files.find((f) => re.test(f)); if (!file) { console.warn('missing', kind); continue; }
  const d = await io.read(path.join(dir, file));
  const node = d.getRoot().listNodes().find((n) => n.getMesh()); node.setName(kind);
  const mesh = node.getMesh().setName(kind), prim = mesh.listPrimitives()[0];
  prim.getMaterial()?.setName(kind);
  for (const t of d.getRoot().listTextures()) t.setName(`${kind}_${t.getName() || 'tex'}`);
  const b = getBounds(node), sx = W / (b.max[0] - b.min[0]), sy = H / (b.max[1] - b.min[1]), sz = L / (b.max[2] - b.min[2]);
  const tx = -(b.min[0] + b.max[0]) / 2, ty = -b.min[1], tz = -(b.min[2] + b.max[2]) / 2;
  const m = [sx, 0, 0, 0, 0, sy, 0, 0, 0, 0, sz, 0, sx * tx, sy * ty, sz * tz, 1]; // scale(translate(p)), column-major
  transformPrimitive(prim, m);
  const before = prim.getIndices().getCount() / 3;
  await d.transform(weld());
  simplifyPrimitive(prim, { simplifier: MeshoptSimplifier, ratio: 0.18, error: 0.008 });
  console.log(`${kind.padEnd(10)} ${file}: ${before} -> ${prim.getIndices().getCount() / 3} triangles`);
  if (!doc) doc = d; else mergeDocuments(doc, d);
}
const [main, ...rest] = doc.getRoot().listScenes();
for (const sc of rest) { for (const n of sc.listChildren()) main.addChild(n); sc.dispose(); }
await doc.transform(unpartition(), dedup(), prune());
await doc.transform(
  textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [512, 512], quality: 82, slots: /^baseColorTexture$/ }),
  textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [512, 512], quality: 85, slots: /^normalTexture$/ }),
  textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [256, 256], quality: 85, slots: /^metallicRoughnessTexture$/ }),
);
// quantized positions (14 bit), normals and UVs: a few millimetres of error on a car, a third of the size
await doc.transform(reorder({ encoder: MeshoptEncoder, target: 'size' }), quantize({ quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 12 }));
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
fs.mkdirSync(path.dirname(OUT), { recursive: true });
await io.write(OUT, doc);
console.log('wrote', OUT, (fs.statSync(OUT).size / 1024).toFixed(0), 'KB');
let tex = 0; for (const t of doc.getRoot().listTextures()) tex += t.getImage().byteLength; console.log('  textures', (tex / 1024).toFixed(0), 'KB');
