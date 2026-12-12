import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { Plugin } from 'vite';

const require = createRequire(import.meta.url);

export const FONT_LICENSES: Record<string, string> = {
  'assets/IBM-Plex-Sans-LICENSE.txt': '@fontsource/ibm-plex-sans/LICENSE',
  'assets/IBM-Plex-Mono-LICENSE.txt': '@fontsource/ibm-plex-mono/LICENSE',
};

/** Ships the SIL OFL 1.1 texts of the bundled IBM Plex fonts next to the font files. */
export function fontLicenses(): Plugin {
  return {
    name: 'synora-font-licenses',
    generateBundle() {
      for (const [fileName, source] of Object.entries(FONT_LICENSES)) {
        this.emitFile({ type: 'asset', fileName, source: readFileSync(require.resolve(source)) });
      }
    },
  };
}
