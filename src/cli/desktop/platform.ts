import { join } from 'node:path';

export const REQUIRED_LAUNCH_PROTOCOL = 1;

export interface CommandResult {
  status: number | null;
  stdout: string;
}

export type CommandRunner = (command: string, args: readonly string[]) => CommandResult;

export type FileReading = { ok: true; text: string } | { ok: false; reason: string };

export type FileReader = (path: string, maxBytes: number) => FileReading;

export type EntryKind = 'directory' | 'executable' | 'file';

export interface SystemProbe {
  env: NodeJS.ProcessEnv;
  inspect: (path: string) => EntryKind | null;
  readFile: FileReader;
}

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
  downloadBlocker(system: SystemProbe): string[] | null;
  quote(value: string): string;
}

export type PlatformTable = Readonly<Record<string, PlatformAdapter | undefined>>;

export function shellQuote(value: string): string {
  return /^[\w./:@%+-][\w./:=@%+-]*$/.test(value) ? value : `'${value.replace(/'/g, `'\\''`)}'`;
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
      ? ['synora desktop is not installed yet. The disk image was opened; to finish:']
      : [
          state.problem === null
            ? 'synora desktop is not installed yet; to finish:'
            : `Could not open the disk image (${state.problem}). synora desktop is not installed yet; to finish:`,
          `  0. Open ${path} in Finder.`,
        ]),
    '  1. In the disk image window, drag synora to Applications.',
    '  2. Eject the disk image.',
    `  3. Run again: ${rerun}`,
  ],
  downloadBlocker: () => null,
  quote: shellQuote,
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

export const OS_RELEASE_FILES = ['/etc/os-release', '/usr/lib/os-release'];
export const OS_RELEASE_LIMIT = 65_536;
const DEBIAN_FAMILY = ['debian', 'ubuntu'];

function unquote(value: string): string {
  if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
    return value.slice(1, -1).replace(/\\([\\"$`])/g, '$1');
  }
  if (value.length >= 2 && value.startsWith("'") && value.endsWith("'")) {
    return value.slice(1, -1);
  }
  return value;
}

export function osReleaseIds(text: string): string[] {
  const ids: string[] = [];
  for (const line of text.split('\n')) {
    const match = /^(ID|ID_LIKE)=(.*)$/.exec(line.trim());
    if (match === null) continue;
    ids.push(
      ...unquote((match[2] as string).trim())
        .toLowerCase()
        .split(/\s+/)
        .filter((id) => id !== ''),
    );
  }
  return ids;
}

function onPath(system: SystemProbe, name: string): boolean {
  return (system.env['PATH'] ?? '')
    .split(':')
    .filter((directory) => directory.startsWith('/'))
    .some((directory) => system.inspect(join(directory, name)) === 'executable');
}

function debianProblem(system: SystemProbe): string | null {
  let release: { file: string; text: string } | null = null;
  for (const file of OS_RELEASE_FILES) {
    const content = system.readFile(file, OS_RELEASE_LIMIT);
    if (content.ok) {
      release = { file, text: content.text };
      break;
    }
  }
  if (release === null) {
    return `${OS_RELEASE_FILES.join(' and ')} cannot be read`;
  }
  const ids = osReleaseIds(release.text);
  if (!ids.some((id) => DEBIAN_FAMILY.includes(id))) {
    return ids.length === 0
      ? `${release.file} names no distribution`
      : `${release.file} names ${ids.join(', ')}`;
  }
  for (const tool of ['dpkg', 'apt']) {
    if (!onPath(system, tool)) return `${tool} was not found on PATH`;
  }
  return null;
}

export type LinuxArch = 'x64' | 'arm64';

const DEB_ARCHITECTURES: Readonly<Record<LinuxArch, string>> = { x64: 'amd64', arm64: 'arm64' };

export function linuxDeb(arch: LinuxArch): PlatformAdapter {
  return {
    candidates: () => ['/opt/synora'],
    executable: (candidate) => join(candidate, 'synora-desktop'),
    readProtocol: (candidate, _run, readFile) =>
      readProtocolFile(join(candidate, 'resources', 'launch-protocol.json'), readFile),
    launchHint: (_path, executable) => [
      `Run ${shellQuote(executable)} in a terminal to see why it does not start, then run this command again.`,
    ],
    assetName: (version) => `synora-desktop_${version}_${DEB_ARCHITECTURES[arch]}.deb`,
    openInstaller: () => null,
    installSteps: (path, rerun) => [
      'synora desktop is not installed yet; to finish:',
      `  1. Install the package: sudo apt install ${shellQuote(path)}`,
      `  2. Run again: ${rerun}`,
    ],
    downloadBlocker: (system) => {
      const problem = debianProblem(system);
      return problem === null
        ? null
        : [
            `synora desktop for Linux is published only as a .deb package for Debian and Ubuntu on x64 and arm64, and this system does not look like one (${problem}), so no download is offered.`,
            'On Debian or Ubuntu, install the .deb from the release page below; on another system, set SYNORA_DESKTOP_PATH to a synora desktop executable.',
          ];
    },
    quote: shellQuote,
  };
}

export const linuxX64 = linuxDeb('x64');

export const linuxArm64 = linuxDeb('arm64');

export const PLATFORMS: PlatformTable = {
  'darwin-arm64': macOSArm64,
  'linux-x64': linuxX64,
  'linux-arm64': linuxArm64,
};

export function platformKey(platform: string, arch: string, run: CommandRunner): string {
  if (platform === 'darwin' && arch === 'x64') {
    const translated = run('sysctl', ['-n', 'sysctl.proc_translated']);
    if (translated.status === 0 && translated.stdout.trim() === '1') {
      return 'darwin-arm64';
    }
  }
  return `${platform}-${arch}`;
}
