import { describe as suite, expect, it } from 'vitest';
import { describe, readCliVersion } from '../../src/cli/desktop/diagnostics.js';
import type { DesktopLocation } from '../../src/cli/desktop/discover.js';

const PATH = '/Applications/synora.app';

function location(kind: DesktopLocation['kind']): DesktopLocation {
  return {
    kind,
    path: PATH,
    executable: `${PATH}/Contents/MacOS/synora`,
    leadingArgs: [],
    version: null,
    protocol: 2,
  };
}

suite('diagnostics wording (AC-26.1)', () => {
  it('names an unknown version and the real protocol of an outdated override', () => {
    expect(
      describe(
        {
          status: 'incompatible',
          platform: 'darwin-arm64',
          requiredProtocol: 3,
          candidates: [{ location: location('override'), unreadable: null }],
        },
        '0.3.0',
      ).reason,
    ).toBe(
      `SYNORA_DESKTOP_PATH points to ${PATH}, which is too old for this CLI (version unknown, launch protocol 2, required 3)`,
    );
  });

  it('names an unknown version and the real protocol of an outdated installed app', () => {
    expect(
      describe(
        {
          status: 'incompatible',
          platform: 'darwin-arm64',
          requiredProtocol: 3,
          candidates: [{ location: location('installed'), unreadable: null }],
        },
        '0.3.0',
      ).reason,
    ).toBe(
      `the app at ${PATH} (version unknown) is too old for this CLI (launch protocol 2, required 3)`,
    );
  });

  it.each(['{"version":""}', '{"version":5}'])(
    'reports the CLI version as unknown for %s',
    (manifest) => {
      expect(readCliVersion(() => manifest)).toBe('unknown');
    },
  );
});
