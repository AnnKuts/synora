import { readFileSync } from 'node:fs';
import type { DesktopLocation, DesktopUnavailable } from './discover.js';

export const RELEASES_PAGE = 'https://github.com/AnnKuts/synora/releases';

export function releaseUrl(version: string): string {
  return `${RELEASES_PAGE}/tag/v${version}`;
}

const PACKAGE_JSON = new URL('../../../package.json', import.meta.url);

export function readCliVersion(
  read: () => string = () => readFileSync(PACKAGE_JSON, 'utf8'),
): string {
  try {
    const { version } = JSON.parse(read()) as { version?: unknown };
    return typeof version === 'string' && version !== '' ? version : 'unknown';
  } catch {
    return 'unknown';
  }
}

function describe(detection: DesktopUnavailable, version: string): [string, string] {
  const install = `Install Synora Desktop ${version} from the release page below`;
  switch (detection.status) {
    case 'unsupported':
      return [
        `there is no Synora Desktop build for ${detection.platform}`,
        'Set SYNORA_DESKTOP_PATH to a Synora Desktop app or executable to use one anyway.',
      ];
    case 'missing':
      return [
        `no installed app was found (searched: ${detection.searched.join(', ')})`,
        `${install}, or set SYNORA_DESKTOP_PATH to a Synora Desktop app or executable.`,
      ];
    case 'incompatible': {
      const { location } = detection;
      const replace = `${install} and replace the app at ${location.path} with it (quit the old app first); this CLI leaves the existing installation untouched.`;
      if (detection.unreadable !== null) {
        return [
          `the app at ${location.path} cannot be checked for compatibility (${detection.unreadable})`,
          replace,
        ];
      }
      return [
        `the app at ${location.path} (version ${location.version ?? 'unknown'}) is too old for this CLI (launch protocol ${location.protocol ?? 0}, required ${detection.requiredProtocol})`,
        replace,
      ];
    }
  }
}

export function unavailableDiagnostic(detection: DesktopUnavailable, version: string): string[] {
  const [reason, advice] = describe(detection, version);
  return [
    `Error: Synora Desktop is not available: ${reason}`,
    advice,
    `  CLI version:  ${version}`,
    `  Platform:     ${detection.platform}`,
    `  Release:      ${releaseUrl(version)}`,
    `  All releases: ${RELEASES_PAGE}`,
  ];
}

export function launchFailure(location: DesktopLocation, reason: string): string[] {
  return [
    `Error: Cannot start Synora Desktop: ${location.executable} ${reason}`,
    `If macOS blocked the app, open ${location.path} once from Finder, then run this command again.`,
  ];
}
