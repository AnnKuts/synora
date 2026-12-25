import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import { APP_ICON } from './ipc.js';
import { LAUNCH_PROTOCOL_FILE, launchProtocolFile } from './protocol.js';

const electronRoot = dirname(fileURLToPath(import.meta.url));
const ENTRIES = { main: 'main.ts', preload: 'preload.ts' } as const;
const ICON_SOURCE = join(electronRoot, '..', '..', '..', 'assets', 'brand', 'app-icon.png');
const PACKAGE_JSON = join(electronRoot, '..', '..', '..', 'package.json');

function appIcon(): Plugin {
  return {
    name: 'synora-app-icon',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: APP_ICON, source: readFileSync(ICON_SOURCE) });
    },
  };
}

function launchProtocol(): Plugin {
  return {
    name: 'synora-launch-protocol',
    generateBundle() {
      const { version } = JSON.parse(readFileSync(PACKAGE_JSON, 'utf8')) as { version: string };
      this.emitFile({
        type: 'asset',
        fileName: LAUNCH_PROTOCOL_FILE,
        source: launchProtocolFile(version),
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  if (mode !== 'main' && mode !== 'preload') {
    throw new Error('Build with --mode main or --mode preload');
  }
  return {
    root: electronRoot,
    plugins: mode === 'main' ? [appIcon(), launchProtocol()] : [],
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
