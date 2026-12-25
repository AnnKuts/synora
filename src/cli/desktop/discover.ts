import { resolve } from 'node:path';
import {
  type CommandRunner,
  type FileReader,
  PLATFORMS,
  type PlatformAdapter,
  type PlatformTable,
  platformKey,
  REQUIRED_LAUNCH_PROTOCOL,
} from './platform.js';

export type EntryKind = 'directory' | 'executable' | 'file';

export interface DesktopLocation {
  kind: 'override' | 'dev' | 'installed';
  path: string;
  executable: string;
  leadingArgs: string[];
  version: string | null;
  protocol: number | null;
}

export interface IncompatibleCandidate {
  location: DesktopLocation;
  unreadable: string | null;
}

export type DesktopDetection =
  | { status: 'found'; location: DesktopLocation }
  | {
      status: 'incompatible';
      platform: string;
      requiredProtocol: number;
      candidates: IncompatibleCandidate[];
    }
  | { status: 'missing'; platform: string; searched: string[] }
  | { status: 'unsupported'; platform: string }
  | { status: 'invalid-override'; path: string; reason: string };

export type DesktopUnavailable = Extract<
  DesktopDetection,
  { status: 'incompatible' | 'missing' | 'unsupported' }
>;

export interface DiscoveryDependencies {
  env: NodeJS.ProcessEnv;
  platform: string;
  arch: string;
  homedir: string;
  devMainScript: string;
  inspect: (path: string) => EntryKind | null;
  run: CommandRunner;
  readFile: FileReader;
  platforms?: PlatformTable;
}

function checkBundle(
  kind: DesktopLocation['kind'],
  path: string,
  adapter: PlatformAdapter,
  deps: DiscoveryDependencies,
): { found: DesktopLocation } | { incompatible: IncompatibleCandidate } {
  const reading = adapter.readProtocol(path, deps.run, deps.readFile);
  const location: DesktopLocation = {
    kind,
    path,
    executable: adapter.executable(path),
    leadingArgs: [],
    version: reading.version,
    protocol: reading.readable ? reading.protocol : null,
  };
  if (!reading.readable) {
    return { incompatible: { location, unreadable: reading.reason } };
  }
  if (reading.protocol < REQUIRED_LAUNCH_PROTOCOL) {
    return { incompatible: { location, unreadable: null } };
  }
  return { found: location };
}

function incompatibleDetection(
  platform: string,
  candidates: IncompatibleCandidate[],
): DesktopDetection {
  return {
    status: 'incompatible',
    platform,
    requiredProtocol: REQUIRED_LAUNCH_PROTOCOL,
    candidates,
  };
}

function detectOverride(
  path: string,
  adapter: PlatformAdapter | undefined,
  platform: string,
  deps: DiscoveryDependencies,
): DesktopDetection {
  const kind = deps.inspect(path);
  if (kind === null) {
    return { status: 'invalid-override', path, reason: `points to nothing: ${path}` };
  }
  if (kind === 'file') {
    return { status: 'invalid-override', path, reason: `is not executable: ${path}` };
  }
  if (kind === 'executable') {
    return {
      status: 'found',
      location: {
        kind: 'override',
        path,
        executable: path,
        leadingArgs: [],
        version: null,
        protocol: null,
      },
    };
  }
  if (adapter === undefined) {
    return {
      status: 'invalid-override',
      path,
      reason: `is a directory, and no app layout is known for ${platform}: ${path}`,
    };
  }
  const executable = adapter.executable(path);
  if (deps.inspect(executable) !== 'executable') {
    return {
      status: 'invalid-override',
      path,
      reason: `does not contain the executable ${executable}`,
    };
  }
  const checked = checkBundle('override', path, adapter, deps);
  return 'found' in checked
    ? { status: 'found', location: checked.found }
    : incompatibleDetection(platform, [checked.incompatible]);
}

export function platformAdapter(
  deps: Pick<DiscoveryDependencies, 'platform' | 'arch' | 'run' | 'platforms'>,
): { platform: string; adapter: PlatformAdapter | undefined } {
  const platform = platformKey(deps.platform, deps.arch, deps.run);
  return { platform, adapter: (deps.platforms ?? PLATFORMS)[platform] };
}

export function detectDesktop(deps: DiscoveryDependencies): DesktopDetection {
  const { platform, adapter } = platformAdapter(deps);
  const override = deps.env['SYNORA_DESKTOP_PATH'];
  if (override !== undefined && override !== '') {
    return detectOverride(resolve(override), adapter, platform, deps);
  }
  if (deps.inspect(deps.devMainScript) !== null) {
    return {
      status: 'found',
      location: {
        kind: 'dev',
        path: deps.devMainScript,
        executable: deps.devMainScript,
        leadingArgs: [],
        version: null,
        protocol: null,
      },
    };
  }
  if (adapter === undefined) {
    return { status: 'unsupported', platform };
  }
  const searched = adapter.candidates(deps.homedir);
  const incompatible: IncompatibleCandidate[] = [];
  for (const path of searched) {
    if (deps.inspect(path) === null) continue;
    const checked = checkBundle('installed', path, adapter, deps);
    if ('found' in checked) {
      return { status: 'found', location: checked.found };
    }
    incompatible.push(checked.incompatible);
  }
  if (incompatible.length === 0) {
    return { status: 'missing', platform, searched };
  }
  return incompatibleDetection(platform, incompatible);
}
