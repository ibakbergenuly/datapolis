// Average roughness (G) and metalness (B) of each material's metal/rough map.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import sharp from 'sharp';
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const d = await io.read(process.argv[2]);
for (const m of d.getRoot().listMaterials()) {
  const t = m.getMetallicRoughnessTexture(); if (!t) continue;
  const st = await sharp(Buffer.from(t.getImage())).stats();
  const b = await sharp(Buffer.from(m.getBaseColorTexture().getImage())).stats();
  console.log(m.getName().padEnd(10), 'rough', st.channels[1].mean.toFixed(0), 'metal', st.channels[2].mean.toFixed(0), '| base rgb', b.channels.slice(0,3).map(c=>c.mean.toFixed(0)).join(','), 'emissive', m.getEmissiveFactor(), m.getEmissiveTexture() ? 'emTex' : '');
}
