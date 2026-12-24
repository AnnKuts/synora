import { resolve } from 'node:path';
import {
  type CommandRunner,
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

export type DesktopDetection =
  | { status: 'found'; location: DesktopLocation }
  | {
      status: 'incompatible';
      platform: string;
      location: DesktopLocation;
      requiredProtocol: number;
      unreadable: string | null;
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
  platforms?: PlatformTable;
}

function checkBundle(
  kind: DesktopLocation['kind'],
  platform: string,
  path: string,
  adapter: PlatformAdapter,
  run: CommandRunner,
): DesktopDetection {
  const reading = adapter.readProtocol(path, run);
  const location: DesktopLocation = {
    kind,
    path,
    executable: adapter.executable(path),
    leadingArgs: [],
    version: reading.version,
    protocol: reading.readable ? reading.protocol : null,
  };
  if (!reading.readable) {
    return {
      status: 'incompatible',
      platform,
      location,
      requiredProtocol: REQUIRED_LAUNCH_PROTOCOL,
      unreadable: reading.reason,
    };
  }
  if (reading.protocol < REQUIRED_LAUNCH_PROTOCOL) {
    return {
      status: 'incompatible',
      platform,
      location,
      requiredProtocol: REQUIRED_LAUNCH_PROTOCOL,
      unreadable: null,
    };
  }
  return { status: 'found', location };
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
  return checkBundle('override', platform, path, adapter, deps.run);
}

export function detectDesktop(deps: DiscoveryDependencies): DesktopDetection {
  const platform = platformKey(deps.platform, deps.arch, deps.run);
  const adapter = (deps.platforms ?? PLATFORMS)[platform];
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
  const candidate = searched.find((path) => deps.inspect(path) !== null);
  if (candidate === undefined) {
    return { status: 'missing', platform, searched };
  }
  return checkBundle('installed', platform, candidate, adapter, deps.run);
}
