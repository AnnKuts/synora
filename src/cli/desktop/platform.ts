import { join } from 'node:path';

export const REQUIRED_LAUNCH_PROTOCOL = 1;

export interface CommandResult {
  status: number | null;
  stdout: string;
}

export type CommandRunner = (command: string, args: readonly string[]) => CommandResult;

export type FileReading = { ok: true; text: string } | { ok: false; reason: string };

export type FileReader = (path: string, maxBytes: number) => FileReading;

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
  readProtocol(candidate: string, run: CommandRunner, readFile: FileReader): ProtocolReading;
  launchHint(path: string, executable: string): string[];
  assetName(version: string): string;
  openInstaller(path: string): InstallerOpener | null;
  installSteps(path: string, rerun: string, state: InstallerState): string[];
}

export type PlatformTable = Readonly<Record<string, PlatformAdapter | undefined>>;

export function shellQuote(value: string): string {
  return /^[\w./:=@%+-]+$/.test(value) ? value : `'${value.replace(/'/g, `'\\''`)}'`;
}

const PROTOCOL_KEY = 'SynoraLaunchProtocol';
const VERSION_KEY = 'CFBundleShortVersionString';

function plutil(run: CommandRunner, args: readonly string[]): string | null {
  const result = run('plutil', args);
  return result.status === 0 ? result.stdout.trim() : null;
}

export const macOSArm64 = {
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
  launchHint: (path) => [
    `If macOS blocked the app, open ${path} once from Finder, then run this command again.`,
  ],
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
} satisfies PlatformAdapter;

export const LAUNCH_PROTOCOL_FILE_LIMIT = 4096;

function readProtocolFile(file: string, readFile: FileReader): ProtocolReading {
  const content = readFile(file, LAUNCH_PROTOCOL_FILE_LIMIT);
  if (!content.ok) {
    return { readable: false, version: null, reason: `${file} ${content.reason}` };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(content.text);
  } catch {
    return { readable: false, version: null, reason: `${file} is not valid JSON` };
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return { readable: false, version: null, reason: `${file} does not hold a JSON object` };
  }
  const { protocol, version } = parsed as Record<string, unknown>;
  if (typeof version !== 'string' || version === '') {
    return { readable: false, version: null, reason: `"version" in ${file} is not a text` };
  }
  if (typeof protocol !== 'number' || !Number.isSafeInteger(protocol) || protocol < 0) {
    return {
      readable: false,
      version,
      reason: `"protocol" in ${file} is not a whole non-negative number`,
    };
  }
  return { readable: true, version, protocol };
}

export const linuxX64: PlatformAdapter = {
  candidates: () => ['/opt/synora'],
  executable: (candidate) => join(candidate, 'synora-desktop'),
  readProtocol: (candidate, _run, readFile) =>
    readProtocolFile(join(candidate, 'resources', 'launch-protocol.json'), readFile),
  launchHint: (_path, executable) => [
    `Run ${shellQuote(executable)} in a terminal to see why it does not start, then run this command again.`,
  ],
  assetName: (version) => `synora-desktop_${version}_amd64.deb`,
  openInstaller: () => null,
  installSteps: (path, rerun) => [
    'Synora Desktop is not installed yet; to finish:',
    `  1. Install the package: sudo apt install ${shellQuote(path)}`,
    `  2. Run again: ${rerun}`,
  ],
};

export const PLATFORMS: PlatformTable = { 'darwin-arm64': macOSArm64, 'linux-x64': linuxX64 };

export function platformKey(platform: string, arch: string, run: CommandRunner): string {
  if (platform === 'darwin' && arch === 'x64') {
    const translated = run('sysctl', ['-n', 'sysctl.proc_translated']);
    if (translated.status === 0 && translated.stdout.trim() === '1') {
      return 'darwin-arm64';
    }
  }
  return `${platform}-${arch}`;
}
