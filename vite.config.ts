import { defineConfig } from 'vite';
export default defineConfig({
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
