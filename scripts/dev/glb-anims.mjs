import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
const d = await new NodeIO().registerExtensions(ALL_EXTENSIONS).read(process.argv[2]);
const r = d.getRoot();
console.log('animations', r.listAnimations().length, '| nodes', r.listNodes().length, '| meshes', r.listMeshes().length, '| skins', r.listSkins().length);
console.log(r.listAnimations().map(a => a.getName() + ':' + Math.max(...a.listSamplers().map(s => s.getInput().getMax([])[0])).toFixed(1)).join('  '));
console.log('bones', r.listSkins()[0]?.listJoints().map(j=>j.getName()).slice(0,70).join(' '));
