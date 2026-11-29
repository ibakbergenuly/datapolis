// Builds public/citykit.glb from the Kenney City Kit (Commercial) OBJ files (CC0).
// Usage: node scripts/build-city-kit.mjs <folder with the kit's sub-folders of .obj/.mtl files>
//
// Each model becomes one node named after its file (large_buildingA, skyscraperC…) with one primitive per
// material slot. Slots keep Kenney's names (_defaultMat -> wall, border, door, roof, trim, window) so the game
// can dress them in its own materials; the OBJ colours are kept as material base colours for reference.
// Models are scaled from Kenney units to metres (1 unit = SCALE m), sat on the ground and centred.
import fs from 'node:fs';
import path from 'node:path';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { reorder, quantize, weld, dedup, prune } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';

const dir = process.argv[2];
if (!dir || !fs.existsSync(dir)) { console.error('Pass the City Kit folder'); process.exit(1); }
const OUT = path.resolve('public/citykit.glb'), SCALE = 4.5;
const SLOT = { _defaultMat: 'wall', border: 'border', door: 'door', roof: 'roof', trim: 'trim', window: 'window' };

function readMtl(file) {
  const out = {}; let cur = null;
  for (const l of fs.readFileSync(file, 'utf8').split('\n')) { const t = l.trim().split(/\s+/); if (t[0] === 'newmtl') cur = out[t[1]] = [1, 1, 1]; else if (t[0] === 'Kd' && cur) cur.splice(0, 3, ...t.slice(1, 4).map(Number)); }
  return out;
}
function readObj(file) {
  const v = [], vn = [], groups = {}; let mat = '_defaultMat';
  for (const l of fs.readFileSync(file, 'utf8').split('\n')) {
    const t = l.trim().split(/\s+/);
    if (t[0] === 'v') v.push(t.slice(1, 4).map(Number));
    else if (t[0] === 'vn') vn.push(t.slice(1, 4).map(Number));
    else if (t[0] === 'usemtl') mat = t[1];
    else if (t[0] === 'f') {
      const idx = t.slice(1).map((s) => s.split('/').map((x) => (x ? parseInt(x, 10) : 0)));
      const g = (groups[mat] ||= { p: [], n: [] });
      for (let k = 1; k + 1 < idx.length; k++) for (const c of [idx[0], idx[k], idx[k + 1]]) {
        const pi = c[0] < 0 ? v.length + c[0] : c[0] - 1, ni = c[2] ? (c[2] < 0 ? vn.length + c[2] : c[2] - 1) : -1;
        g.p.push(...v[pi]); g.n.push(...(ni >= 0 ? vn[ni] : [0, 1, 0]));
      }
    }
  }
  return groups;
}

const doc = new Document(), buf = doc.createBuffer(), scene = doc.createScene('kit'), mats = {};
const material = (slot, rgb) => (mats[slot] ||= doc.createMaterial(slot).setBaseColorFactor([...rgb, 1]).setRoughnessFactor(slot === 'window' ? 0.2 : 0.85));
const files = fs.readdirSync(dir, { recursive: true }).filter((f) => f.endsWith('.obj')).sort();
for (const rel of files) {
  const file = path.join(dir, rel), name = path.basename(file, '.obj'), mtl = readMtl(file.replace(/\.obj$/, '.mtl')), groups = readObj(file);
  // bounds for centring and grounding
  let min = [1e9, 1e9, 1e9], max = [-1e9, -1e9, -1e9];
  for (const g of Object.values(groups)) for (let i = 0; i < g.p.length; i += 3) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], g.p[i + k]); max[k] = Math.max(max[k], g.p[i + k]); }
  const cx = (min[0] + max[0]) / 2, cz = (min[2] + max[2]) / 2, y0 = min[1];
  const mesh = doc.createMesh(name);
  for (const [m, g] of Object.entries(groups)) {
    const slot = SLOT[m] || 'wall', p = new Float32Array(g.p.length);
    for (let i = 0; i < g.p.length; i += 3) { p[i] = (g.p[i] - cx) * SCALE; p[i + 1] = (g.p[i + 1] - y0) * SCALE; p[i + 2] = (g.p[i + 2] - cz) * SCALE; }
    const prim = doc.createPrimitive().setMaterial(material(slot, mtl[m] || [0.6, 0.6, 0.6]))
      .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(p).setBuffer(buf))
      .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(g.n)).setBuffer(buf));
    mesh.addPrimitive(prim);
  }
  scene.addChild(doc.createNode(name).setMesh(mesh));
  console.log(name.padEnd(18), 'size', [max[0] - min[0], max[1] - min[1], max[2] - min[2]].map((s) => (s * SCALE).toFixed(1)).join(' x '), 'm', Object.keys(groups).map((m) => SLOT[m] || m).join(','));
}
await MeshoptEncoder.ready;
await doc.transform(weld(), dedup(), prune(), reorder({ encoder: MeshoptEncoder, target: 'size' }), quantize({ quantizePosition: 14, quantizeNormal: 8 }));
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
await io.write(OUT, doc);
console.log('wrote', OUT, (fs.statSync(OUT).size / 1024).toFixed(0), 'KB');
