import { readFileSync } from 'node:fs';
import type { DesktopLocation, DesktopUnavailable, IncompatibleCandidate } from './discover.js';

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

export interface Description {
  reason: string;
  details: string[];
  advice: string;
}

function unreadableReason(unreadable: string): string {
  return `cannot be checked for compatibility (${unreadable})`;
}

function found({ version, protocol }: DesktopLocation): string {
  return `version ${version ?? 'unknown'}, launch protocol ${protocol ?? 0}`;
}

function listed({ location, unreadable }: IncompatibleCandidate): string {
  return `  ${location.path}: ${unreadable === null ? found(location) : unreadableReason(unreadable)}`;
}

export function describe(detection: DesktopUnavailable, version: string): Description {
  const install = `Install synora desktop ${version} from the release page below`;
  switch (detection.status) {
    case 'unsupported':
      return {
        reason: `there is no synora desktop build for ${detection.platform}`,
        details: [],
        advice: 'Set SYNORA_DESKTOP_PATH to a synora desktop app or executable to use one anyway.',
      };
    case 'missing':
      return {
        reason: `no installed app was found (searched: ${detection.searched.join(', ')})`,
        details: [],
        advice: `${install}, or set SYNORA_DESKTOP_PATH to a synora desktop app or executable.`,
      };
    case 'incompatible': {
      const { candidates, requiredProtocol } = detection;
      const [first] = candidates;
      if (candidates.length === 1 && first !== undefined) {
        const { path } = first.location;
        if (first.location.kind === 'override') {
          const which =
            first.unreadable === null
              ? `is too old for this CLI (${found(first.location)}, required ${requiredProtocol})`
              : unreadableReason(first.unreadable);
          return {
            reason: `SYNORA_DESKTOP_PATH points to ${path}, which ${which}`,
            details: [],
            advice: `Point SYNORA_DESKTOP_PATH to a synora desktop app with launch protocol ${requiredProtocol} or later, or unset it to use the installed app.`,
          };
        }
        return {
          reason:
            first.unreadable === null
              ? `the app at ${path} (version ${first.location.version ?? 'unknown'}) is too old for this CLI (launch protocol ${first.location.protocol ?? 0}, required ${requiredProtocol})`
              : `the app at ${path} ${unreadableReason(first.unreadable)}`,
          details: [],
          advice: `${install} and replace the app at ${path} with it (quit the old app first); this CLI leaves the existing installation untouched.`,
        };
      }
      return {
        reason: `none of the installed apps can be used by this CLI (required launch protocol ${requiredProtocol}):`,
        details: candidates.map(listed),
        advice: `${install} and replace one of these apps with it (quit the old app first); this CLI leaves the existing installations untouched.`,
      };
    }
  }
}

export function unavailableDiagnostic(
  detection: DesktopUnavailable,
  version: string,
  replacedAdvice: readonly string[] | null = null,
): string[] {
  const { reason, details, advice } = describe(detection, version);
  return [
    `Error: synora desktop is not available: ${reason}`,
    ...details,
    ...(replacedAdvice ?? [advice]),
    `  CLI version:  ${version}`,
    `  Platform:     ${detection.platform}`,
    `  Release:      ${releaseUrl(version)}`,
    `  All releases: ${RELEASES_PAGE}`,
  ];
}

export function launchFailure(
  location: DesktopLocation,
  reason: string,
  hint: readonly string[],
): string[] {
  return [`Error: Cannot start synora desktop: ${location.executable} ${reason}`, ...hint];
}
