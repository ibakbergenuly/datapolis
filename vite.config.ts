import { defineConfig, type Plugin } from 'vite';
import { readFileSync } from 'node:fs';

/** `npm run dev`: there is no index.html (the page lives in src/page/ as fragments), so serve one assembled from them at `/`. */
const devPage = (): Plugin => ({
  name: 'datapolis-dev-page',
  apply: 'serve',
  configureServer(server) {
    server.middlewares.use(async (req, res, next) => {
      const path = (req.url ?? '').split('?')[0];
      if (path !== '/' && path !== '/index.html') return next();
      const head = readFileSync('src/page/head.html', 'utf8'), body = readFileSync('src/page/body.html', 'utf8');
      const html = `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n${head}\n</head>\n<body>\n${body}\n<script type="module" src="/src/main.ts"></script>\n</body>\n</html>\n`;
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.end(await server.transformIndexHtml(req.url ?? '/', html));
    });
  },
});

export default defineConfig({
  plugins: [devPage()],
  build: {
    target: 'es2022',
    outDir: 'dist',
    emptyOutDir: true,
    minify: true,
    lib: { entry: 'src/main.ts', formats: ['es'], fileName: () => 'game.js' },
    rollupOptions: { output: { inlineDynamicImports: true } },
    reportCompressedSize: false,
    copyPublicDir: false,
  },
});
