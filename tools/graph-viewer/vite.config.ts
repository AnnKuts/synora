import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { fontLicenses } from './font-licenses.js';
import { synoraGraph } from './synora-graph.js';

function notesDirectory(argv: readonly string[]): string {
  const index = argv.indexOf('--dir');
  const value = index === -1 ? undefined : argv[index + 1];
  if (value === undefined || value.startsWith('--')) {
    throw new Error('Pass a notes directory: npm run graph:visualize -- --dir <directory>');
  }
  return value;
}

export default defineConfig({
  root: dirname(fileURLToPath(import.meta.url)),
  plugins: [synoraGraph(notesDirectory(process.argv)), fontLicenses()],
  build: { outDir: 'dist', emptyOutDir: true, chunkSizeWarningLimit: 1000 },
});
