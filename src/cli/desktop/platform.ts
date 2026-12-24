import { join } from 'node:path';

export const REQUIRED_LAUNCH_PROTOCOL = 1;

export interface CommandResult {
  status: number | null;
  stdout: string;
}

export type CommandRunner = (command: string, args: readonly string[]) => CommandResult;

export type ProtocolReading =
  | { readable: true; version: string | null; protocol: number }
  | { readable: false; version: string | null; reason: string };

export interface InstallerOpener {
  command: string;
  args: string[];
}

export type InstallerState = { opened: true } | { opened: false; problem: string | null };

export interface PlatformAdapter {
  candidates(homedir: string): string[];
  executable(candidate: string): string;
  readProtocol(candidate: string, run: CommandRunner): ProtocolReading;
  assetName(version: string): string;
  openInstaller(path: string): InstallerOpener;
  installSteps(path: string, rerun: string, state: InstallerState): string[];
}

export type PlatformTable = Readonly<Record<string, PlatformAdapter | undefined>>;

const PROTOCOL_KEY = 'SynoraLaunchProtocol';
const VERSION_KEY = 'CFBundleShortVersionString';

function plutil(run: CommandRunner, args: readonly string[]): string | null {
  const result = run('plutil', args);
  return result.status === 0 ? result.stdout.trim() : null;
}

export const macOSArm64: PlatformAdapter = {
  candidates: (homedir) => [
    '/Applications/synora.app',
    join(homedir, 'Applications', 'synora.app'),
  ],
  executable: (candidate) => join(candidate, 'Contents', 'MacOS', 'synora'),
  readProtocol: (candidate, run) => {
    const plist = join(candidate, 'Contents', 'Info.plist');
    const version = plutil(run, ['-extract', VERSION_KEY, 'raw', '-o', '-', plist]);
    if (version === null) {
      return {
        readable: false,
        version: null,
        reason: `${VERSION_KEY} cannot be read from ${plist}`,
      };
    }
    const type = plutil(run, ['-type', PROTOCOL_KEY, plist]);
    if (type === null) {
      return { readable: true, version, protocol: 0 };
    }
    const value =
      type === 'integer' ? plutil(run, ['-extract', PROTOCOL_KEY, 'raw', '-o', '-', plist]) : null;
    if (value === null || !/^\d+$/.test(value)) {
      return { readable: false, version, reason: `${PROTOCOL_KEY} in ${plist} is not an integer` };
    }
    return { readable: true, version, protocol: Number(value) };
  },
  assetName: (version) => `synora-${version}-arm64.dmg`,
  openInstaller: (path) => ({ command: 'open', args: [path] }),
  installSteps: (path, rerun, state) => [
    ...(state.opened
      ? ['Synora Desktop is not installed yet. The disk image was opened; to finish:']
      : [
          state.problem === null
            ? 'Synora Desktop is not installed yet; to finish:'
            : `Could not open the disk image (${state.problem}). Synora Desktop is not installed yet; to finish:`,
          `  0. Open ${path} in Finder.`,
        ]),
    '  1. In the disk image window, drag synora to Applications.',
    '  2. Eject the disk image.',
    `  3. Run again: ${rerun}`,
  ],
};

export const PLATFORMS: PlatformTable = { 'darwin-arm64': macOSArm64 };

export function platformKey(platform: string, arch: string, run: CommandRunner): string {
  if (platform === 'darwin' && arch === 'x64') {
    const translated = run('sysctl', ['-n', 'sysctl.proc_translated']);
    if (translated.status === 0 && translated.stdout.trim() === '1') {
      return 'darwin-arm64';
    }
  }
  return `${platform}-${arch}`;
}
