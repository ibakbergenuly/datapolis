// Builds public/nature.glb from a chosen set of Kenney Nature Kit GLB files (CC0).
// Usage: node scripts/build-nature-kit.mjs "<Nature Kit folder>/Models/GLTF format"
//
// Each model becomes one node named after its file (tree_oak, plant_bush…) with one primitive per source
// material. Materials are renamed to a slot: leaf (leaves, grass), bark (wood) or accent (petals, autumn leaves…)
// and keep the kit colour, so the game can repaint leaf and bark in its own palette, as it does for the City Kit.
// Sizes stay in Kenney units; the game scales on placement.
import fs from 'node:fs';
import path from 'node:path';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { reorder, quantize, weld, dedup, prune } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';

const dir = process.argv[2];
if (!dir || !fs.existsSync(dir)) { console.error('Pass the Nature Kit "Models/GLTF format" folder'); process.exit(1); }
const OUT = path.resolve('public/nature.glb');
const MODELS = [
  'tree_default', 'tree_oak', 'tree_detailed', 'tree_fat', 'tree_tall', 'tree_simple', 'tree_cone', 'tree_plateau',
  'tree_default_fall', 'tree_oak_fall', 'tree_pineRoundA', 'tree_pineRoundC', 'tree_pineTallA', 'tree_palmTall',
  'plant_bush', 'plant_bushLarge', 'plant_bushDetailed', 'plant_bushSmall', 'grass_large', 'grass_leafsLarge',
  'flower_redA', 'flower_yellowA', 'flower_purpleA',
];
const slotOf = (mat) => /^leafs|^grass/.test(mat) ? 'leaf' : /^woodBark/.test(mat) ? 'bark' : 'accent';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = new Document(), buf = doc.createBuffer(), scene = doc.createScene('nature'), mats = {};
const material = (src) => (mats[src.getName()] ||= doc.createMaterial(slotOf(src.getName())).setBaseColorFactor(src.getBaseColorFactor()).setRoughnessFactor(0.9));
for (const name of MODELS) {
  const src = await io.read(path.join(dir, name + '.glb')), groups = {};
  // bake node transforms; gather triangles per slot, keeping each accent colour for reference
  for (const node of src.getRoot().listNodes()) {
    const mesh = node.getMesh(); if (!mesh) continue; const w = node.getWorldMatrix();
    for (const p of mesh.listPrimitives()) {
      const src = p.getMaterial(), pos = p.getAttribute('POSITION'), nor = p.getAttribute('NORMAL'), idx = p.getIndices();
      const g = (groups[src.getName()] ||= { src, p: [], n: [] }), n = idx ? idx.getCount() : pos.getCount();
      for (let i = 0; i < n; i++) {
        const k = idx ? idx.getScalar(i) : i, a = pos.getElement(k, []), b = nor.getElement(k, []);
        g.p.push(w[0] * a[0] + w[4] * a[1] + w[8] * a[2] + w[12], w[1] * a[0] + w[5] * a[1] + w[9] * a[2] + w[13], w[2] * a[0] + w[6] * a[1] + w[10] * a[2] + w[14]);
        const nx = w[0] * b[0] + w[4] * b[1] + w[8] * b[2], ny = w[1] * b[0] + w[5] * b[1] + w[9] * b[2], nz = w[2] * b[0] + w[6] * b[1] + w[10] * b[2], l = Math.hypot(nx, ny, nz) || 1;
        g.n.push(nx / l, ny / l, nz / l);
      }
    }
  }
  // sit on the ground, centred on the trunk (x, z of the lowest vertices)
  let y0 = 1e9; for (const g of Object.values(groups)) for (let i = 1; i < g.p.length; i += 3) y0 = Math.min(y0, g.p[i]);
  let cx = 0, cz = 0, c = 0; for (const g of Object.values(groups)) for (let i = 0; i < g.p.length; i += 3) if (g.p[i + 1] < y0 + 0.02) { cx += g.p[i]; cz += g.p[i + 2]; c++; }
  cx /= c || 1; cz /= c || 1;
  const mesh = doc.createMesh(name); let h = 0;
  for (const g of Object.values(groups)) {
    const p = new Float32Array(g.p); for (let i = 0; i < p.length; i += 3) { p[i] -= cx; p[i + 1] -= y0; p[i + 2] -= cz; h = Math.max(h, p[i + 1]); }
    mesh.addPrimitive(doc.createPrimitive().setMaterial(material(g.src))
      .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(p).setBuffer(buf))
      .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(g.n)).setBuffer(buf)));
  }
  scene.addChild(doc.createNode(name).setMesh(mesh));
  console.log(name.padEnd(20), 'height', h.toFixed(2), 'tris', Object.values(groups).reduce((s, g) => s + g.p.length / 9, 0), Object.keys(groups).map(slotOf).join(','));
}
await MeshoptEncoder.ready;
await doc.transform(weld(), dedup(), prune(), reorder({ encoder: MeshoptEncoder, target: 'size' }), quantize({ quantizePosition: 14, quantizeNormal: 8 }));
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
const out = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
await out.write(OUT, doc);
console.log('wrote', OUT, (fs.statSync(OUT).size / 1024).toFixed(0), 'KB');
