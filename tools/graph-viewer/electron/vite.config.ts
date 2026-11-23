import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const electronRoot = dirname(fileURLToPath(import.meta.url));
const ENTRIES = { main: 'main.ts', preload: 'preload.ts' } as const;

export default defineConfig(({ mode }) => {
  if (mode !== 'main' && mode !== 'preload') {
    throw new Error('Build with --mode main or --mode preload');
  }
  return {
    root: electronRoot,
    ssr: { noExternal: true, external: ['electron'] },
    build: {
      ssr: true,
      target: 'node20',
      outDir: join(electronRoot, '..', '..', '..', 'dist', 'viewer', 'electron'),
      emptyOutDir: mode === 'main',
      rolldownOptions: {
        input: join(electronRoot, ENTRIES[mode]),
        external: ['electron'],
        output: { format: 'cjs', entryFileNames: `${mode}.cjs` },
      },
    },
  };
});
