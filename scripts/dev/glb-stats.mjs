import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const d = await io.read(process.argv[2]);
for (const m of d.getRoot().listMeshes()) for (const p of m.listPrimitives()) console.log(m.getName(), 'verts', p.getAttribute('POSITION').getCount(), 'tris', p.getIndices().getCount()/3, p.listSemantics().map(s=>s+':'+p.getAttribute(s).getComponentType()).join(' '));
