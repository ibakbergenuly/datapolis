// Builds public/people.glb from the Quaternius "Universal Base Characters" pack (CC0).
// Usage: node scripts/build-people.mjs "<path to 'Universal Base Characters[Standard]'>" ["<path to UAL1_Standard.glb>"]
// The second argument is the Quaternius Universal Animation Library (CC0). Its skeleton (no mesh) and the clips
// the game uses are added as the node "UAL"; the game retargets them onto the characters at load.
//
// What it does:
//  - takes the male and female full-body models and six "rigged to head bone" hairstyles
//  - renames nodes so the game can find them (Male, Female, Body, Brows, Eyes, Hair_*)
//  - swaps in the light skin texture (the game tints skin darker in the shader)
//  - drops vertex attributes the game does not use (extra UV sets, vertex colours)
//  - adds simplified copies of each body and hairstyle for crowds and distance (BodyLOD, HairLOD)
//  - resizes textures and re-encodes them as WebP, then prunes and de-duplicates
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { mergeDocuments, unpartition, prune, dedup, textureCompress, simplifyPrimitive, reorder, resample } from '@gltf-transform/functions';
import { MeshoptSimplifier, MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';

const root = process.argv[2];
if (!root || !fs.existsSync(root)) { console.error('Pass the path to "Universal Base Characters[Standard]"'); process.exit(1); }
const BODY = path.join(root, 'Base Characters', 'Godot - UE');
const TEX = path.join(root, 'Base Characters', 'Textures');
const HAIR = path.join(root, 'Hairstyles', 'Rigged to Head Bone', 'glTF (Godot -Unreal)');
const OUT = path.resolve('public/people.glb');

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
// Some .gltf files in the pack point at texture names that are not in the zip (e.g. T_Eye_Normal_png.png).
// Read each file through a staging copy whose image paths are repaired to the nearest existing texture.
const STAGE = fs.mkdtempSync(path.join(os.tmpdir(), 'people-'));
const SEARCH = [path.join(root, 'Base Characters', 'Godot - UE'), TEX, path.join(TEX, 'Normals Unity - Godot'), path.join(root, 'Hairstyles', 'Textures'), path.join(root, 'Hairstyles', 'Textures', 'Normals Unity - Godot')];
function findTexture(uri) {
  const cands = [uri, uri.replace(/_png\.png$/, '.png'), uri.replace(/_png\.png$/, '_png.png')];
  for (const dir of SEARCH) for (const c of cands) { const f = path.join(dir, c); if (fs.existsSync(f)) return f; }
  throw new Error('texture not found: ' + uri);
}
async function read(file) {
  const json = JSON.parse(fs.readFileSync(file, 'utf8')), dir = path.dirname(file), stage = fs.mkdtempSync(path.join(STAGE, 'f-'));
  for (const b of json.buffers || []) fs.copyFileSync(path.join(dir, b.uri), path.join(stage, b.uri));
  for (const im of json.images || []) { const local = path.join(dir, im.uri); const src = fs.existsSync(local) ? local : findTexture(im.uri); fs.copyFileSync(src, path.join(stage, im.uri)); }
  fs.writeFileSync(path.join(stage, path.basename(file)), JSON.stringify(json));
  return io.read(path.join(stage, path.basename(file)));
}
await MeshoptSimplifier.ready; await MeshoptEncoder.ready;
io.registerDependencies({ 'meshopt.encoder': MeshoptEncoder });

function tidy(doc, rootName) {
  const scene = doc.getRoot().listScenes()[0];
  const arm = scene.listChildren()[0]; arm.setName(rootName);
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh(); if (!mesh) continue;
    const mat = mesh.listPrimitives()[0].getMaterial()?.getName() || '';
    if (rootName.startsWith('Hair')) node.setName(rootName.replace('Hair_', 'HairMesh_'));
    else node.setName(/Eyes/.test(mat) ? 'Eyes' : /Hair/.test(mat) ? 'Brows' : 'Body');
    for (const prim of mesh.listPrimitives()) {
      for (const sem of prim.listSemantics()) if (/^COLOR_|^TEXCOORD_[1-9]/.test(sem)) prim.setAttribute(sem, null);
    }
  }
  return doc;
}
function addLOD(doc, nodeName, lodName, ratio) {
  for (const node of doc.getRoot().listNodes().filter((n) => n.getName() === nodeName)) {
    const src = node.getMesh().listPrimitives()[0];
    const prim = doc.createPrimitive().setMaterial(src.getMaterial()).setIndices(src.getIndices().clone());
    for (const sem of src.listSemantics()) prim.setAttribute(sem, src.getAttribute(sem).clone());
    simplifyPrimitive(prim, { simplifier: MeshoptSimplifier, ratio, error: 0.004, lockBorder: true });
    const lod = doc.createNode(lodName).setMesh(doc.createMesh(lodName).addPrimitive(prim)).setSkin(node.getSkin());
    node.getParentNode().addChild(lod);
    const n = (a) => a.getIndices().getCount() / 3;
    console.log(`${lodName}: ${n(src)} -> ${n(prim)} triangles`);
  }
}
function setSkinTexture(doc, file) {
  for (const mat of doc.getRoot().listMaterials()) {
    if (!/Superhero/.test(mat.getName())) continue;
    mat.getBaseColorTexture().setImage(fs.readFileSync(path.join(TEX, file))).setMimeType('image/png');
  }
}

const male = tidy(await read(path.join(BODY, 'Superhero_Male_FullBody.gltf')), 'Male');
setSkinTexture(male, 'T_Superhero_Male_Ligh.png');
addLOD(male, 'Body', 'BodyLOD', 0.3);
const female = tidy(await read(path.join(BODY, 'Superhero_Female_FullBody.gltf')), 'Female');
setSkinTexture(female, 'T_Superhero_Female_Light_BaseColor.png');
addLOD(female, 'Body', 'BodyLOD', 0.3);
mergeDocuments(male, female);
for (const h of ['SimpleParted', 'Buzzed', 'Beard', 'Long', 'Buns', 'BuzzedFemale']) {
  const doc = tidy(await read(path.join(HAIR, `Hair_${h}.gltf`)), `Hair_${h}`);
  addLOD(doc, `HairMesh_${h}`, `HairLOD_${h}`, 0.4);
  mergeDocuments(male, doc);
}
const UAL = process.argv[3];
const UAL_CLIPS = ['Idle_Loop', 'Walk_Loop', 'Jog_Fwd_Loop', 'Sprint_Loop', 'Idle_Talking_Loop', 'Sitting_Idle_Loop', 'Sitting_Talking_Loop', 'Driving_Loop'];
if (UAL) {
  const ual = await io.read(UAL);
  const r = ual.getRoot(), arm = r.listScenes()[0].listChildren()[0]; arm.setName('UAL');
  for (const n of r.listNodes()) if (n.getMesh()) { n.getMesh().dispose(); n.setSkin(null); n.dispose(); }
  for (const s of r.listSkins()) s.dispose();
  for (const a of r.listAnimations()) {
    if (!UAL_CLIPS.includes(a.getName())) { for (const c of a.listChannels()) c.dispose(); for (const sm of a.listSamplers()) sm.dispose(); a.dispose(); continue; }
    // rotations only (plus the pelvis's height and sway): bone offsets come from each character's own skeleton
    for (const c of a.listChannels()) { const path = c.getTargetPath(), node = c.getTargetNode()?.getName(); if (path === 'rotation' || (path === 'translation' && node === 'pelvis')) continue; const sm = c.getSampler(); c.dispose(); if (sm && !sm.listParents().some((p) => p.propertyType === 'AnimationChannel')) sm.dispose(); }
  }
  // drop keys that linear interpolation reproduces (most finger and spine keys)
  for (const acc of r.listAccessors()) if (!acc.listParents().some((p) => p.propertyType !== 'Root')) acc.dispose();
  await ual.transform(resample({ tolerance: 2e-4 }), prune());
  let keys = 0; for (const a of r.listAnimations()) for (const c of a.listChannels()) keys += c.getSampler().getInput().getCount();
  console.log('animations:', r.listAnimations().map((a) => a.getName()).join(', '), '|', keys, 'keys');
  mergeDocuments(male, ual);
}
const doc = male;
// mergeDocuments adds one scene per source file: gather everything into the first scene
const [main, ...rest] = doc.getRoot().listScenes();
for (const sc of rest) { for (const n of sc.listChildren()) main.addChild(n); sc.dispose(); }
await doc.transform(unpartition(), dedup(), prune({ keepLeaves: true }));
await doc.transform(
  textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [1024, 1024], quality: 82, slots: /^baseColorTexture$/ }),
  textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [1024, 1024], quality: 88, slots: /^normalTexture$/, pattern: /Superhero/ }),
  textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [512, 512], quality: 85, pattern: /Hair_\d_Normal|Eye|Roughness/ }),
);
await doc.transform(dedup(), prune({ keepLeaves: true }));
// Lossless geometry compression (EXT_meshopt_compression, filter mode, no filters or quantization): positions stay in
// metres, which the game's clothing shader relies on. three.js decodes it with MeshoptDecoder.
await doc.transform(reorder({ encoder: MeshoptEncoder, target: 'size' }));
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
fs.mkdirSync(path.dirname(OUT), { recursive: true });
await io.write(OUT, doc);
fs.rmSync(STAGE, { recursive: true, force: true });
console.log('wrote', OUT, (fs.statSync(OUT).size / 1024).toFixed(0), 'KB');
for (const t of doc.getRoot().listTextures()) console.log('  texture', t.getName() || t.getURI(), t.getMimeType(), t.getSize()?.join('x'), (t.getImage().byteLength / 1024).toFixed(0), 'KB');
