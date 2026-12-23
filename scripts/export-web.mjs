// Exports the packaged game (artifact/) as a standalone web page for the Datapolis website, which serves it at /datapolis/.
// artifact/index.html is a page fragment for the Claude artifact viewer, which adds the document skeleton itself; a plain web
// server does not, so here it is wrapped in a full HTML document (otherwise the browser renders it in quirks mode).
// Usage: npm run build && npm run export:web [-- <target dir>]
import { readFileSync, writeFileSync, mkdirSync, cpSync, existsSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

const src = 'artifact';
const target = resolve(process.argv[2] ?? '../../front_end/cinematic-player-sanctuary/public/datapolis');
if (!existsSync(`${src}/index.html`)) throw new Error('artifact/index.html is missing: run `npm run build` first');

mkdirSync(target, { recursive: true });
for (const f of readdirSync(src)) if (f !== 'index.html') cpSync(`${src}/${f}`, `${target}/${f}`, { recursive: true });

const head = readFileSync('src/page/head.html', 'utf8'), body = readFileSync('src/page/body.html', 'utf8');
writeFileSync(`${target}/index.html`, `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${head}
</head>
<body>
${body}
<script type="module" src="game.js"></script>
</body>
</html>
`);
console.log(`exported the game to ${target}`);
