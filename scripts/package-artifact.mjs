// Packages the build as a Claude artifact: a page fragment (no <html>/<head>/<body>) plus game.js and the models (people.glb, vehicles.glb) beside it.
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, statSync, readdirSync, existsSync } from 'node:fs';
const out = 'artifact'; mkdirSync(out, { recursive: true });
const head = readFileSync('src/page/head.html', 'utf8'), body = readFileSync('src/page/body.html', 'utf8');
writeFileSync(`${out}/index.html`, `${head}\n${body}\n<script type="module" src="game.js"></script>\n`);
copyFileSync('dist/game.js', `${out}/game.js`);
// The artifact viewer serves only standard web file types (not .glb), so ship the model as a JS module.
for (const f of ['people', 'vehicles', 'citykit', 'citizens', 'furniture', 'workanims', 'nature', 'suburban', 'industrial', 'roadkit']) if (existsSync(`public/${f}.glb`)) writeFileSync(`${out}/${f}.glb.js`, `export default "${readFileSync(`public/${f}.glb`).toString('base64')}";\n`);
// player characters (loaded when chosen) and their portraits for the picker
for (const dir of ['characters', 'portraits']) if (existsSync(`public/${dir}`)) mkdirSync(`${out}/${dir}`, { recursive: true });
if (existsSync('public/characters')) for (const f of readdirSync('public/characters').filter((f) => f.endsWith('.glb'))) writeFileSync(`${out}/characters/${f}.js`, `export default "${readFileSync(`public/characters/${f}`).toString('base64')}";\n`);
if (existsSync('public/portraits')) for (const f of readdirSync('public/portraits')) copyFileSync(`public/portraits/${f}`, `${out}/portraits/${f}`);
console.log('artifact/index.html', statSync(`${out}/index.html`).size, 'bytes; artifact/game.js', statSync(`${out}/game.js`).size, 'bytes; people.glb.js', statSync(`${out}/people.glb.js`).size, 'bytes; vehicles.glb.js', statSync(`${out}/vehicles.glb.js`).size, 'bytes; citykit.glb.js', statSync(`${out}/citykit.glb.js`).size, 'bytes');
