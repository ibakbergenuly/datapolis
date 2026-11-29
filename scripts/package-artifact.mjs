// Packages the build as a Claude artifact: a page fragment (no <html>/<head>/<body>) plus game.js and the models (people.glb, vehicles.glb) beside it.
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, statSync } from 'node:fs';
const out = 'artifact'; mkdirSync(out, { recursive: true });
const head = readFileSync('src/page/head.html', 'utf8'), body = readFileSync('src/page/body.html', 'utf8');
writeFileSync(`${out}/index.html`, `${head}\n${body}\n<script type="module" src="game.js"></script>\n`);
copyFileSync('dist/game.js', `${out}/game.js`);
// The artifact viewer serves only standard web file types (not .glb), so ship the model as a JS module.
for (const f of ['people', 'vehicles', 'citykit', 'citizens']) writeFileSync(`${out}/${f}.glb.js`, `export default "${readFileSync(`public/${f}.glb`).toString('base64')}";\n`);
console.log('artifact/index.html', statSync(`${out}/index.html`).size, 'bytes; artifact/game.js', statSync(`${out}/game.js`).size, 'bytes; people.glb.js', statSync(`${out}/people.glb.js`).size, 'bytes; vehicles.glb.js', statSync(`${out}/vehicles.glb.js`).size, 'bytes; citykit.glb.js', statSync(`${out}/citykit.glb.js`).size, 'bytes; citizens.glb.js', statSync(`${out}/citizens.glb.js`).size, 'bytes');
