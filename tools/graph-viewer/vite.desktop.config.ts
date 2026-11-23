import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const viewerRoot = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  root: viewerRoot,
  base: './',
  build: {
    outDir: join(viewerRoot, '..', '..', 'dist', 'viewer', 'desktop'),
    emptyOutDir: true,
    chunkSizeWarningLimit: 1000,
    rolldownOptions: { input: join(viewerRoot, 'desktop.html') },
  },
});
