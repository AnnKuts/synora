import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import { APP_ICON } from './ipc.js';

const electronRoot = dirname(fileURLToPath(import.meta.url));
const ENTRIES = { main: 'main.ts', preload: 'preload.ts' } as const;
const ICON_SOURCE = join(electronRoot, '..', '..', '..', 'assets', 'brand', 'app-icon.png');

/** Puts the application icon next to main.cjs, where the main process looks for it. */
function appIcon(): Plugin {
  return {
    name: 'synora-app-icon',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: APP_ICON, source: readFileSync(ICON_SOURCE) });
    },
  };
}

export default defineConfig(({ mode }) => {
  if (mode !== 'main' && mode !== 'preload') {
    throw new Error('Build with --mode main or --mode preload');
  }
  return {
    root: electronRoot,
    plugins: mode === 'main' ? [appIcon()] : [],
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
