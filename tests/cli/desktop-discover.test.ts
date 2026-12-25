import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  detectDesktop,
  type DesktopDetection,
  type DiscoveryDependencies,
  type EntryKind,
} from '../../src/cli/desktop/discover.js';
import { readBoundedFile } from '../../src/cli/desktop/launch.js';
import {
  type CommandRunner,
  type FileReader,
  LAUNCH_PROTOCOL_FILE_LIMIT,
  linuxArm64,
  linuxDeb,
  linuxX64,
  macOSArm64,
  osReleaseIds,
  PLATFORMS,
  type PlatformAdapter,
  platformKey,
  type ProtocolReading,
  REQUIRED_LAUNCH_PROTOCOL,
} from '../../src/cli/desktop/platform.js';
import { LAUNCH_PROTOCOL } from '../../tools/graph-viewer/electron/protocol.js';

const DEV = '/repo/dist/viewer/electron/main.cjs';
const HOME = '/Users/me';

const noCommands: CommandRunner = () => ({ status: 1, stdout: '' });
const noFiles: FileReader = () => ({ ok: false, reason: 'cannot be read (ENOENT)' });

function fakeAdapter(readings: Record<string, ProtocolReading> = {}): PlatformAdapter {
  return {
    candidates: (homedir) => ['/opt/first', `${homedir}/second`],
    executable: (candidate) => `${candidate}/bin/synora`,
    readProtocol: (candidate) =>
      readings[candidate] ?? {
        readable: true,
        version: '9.9.9',
        protocol: REQUIRED_LAUNCH_PROTOCOL,
      },
    launchHint: (path) => [`fake hint ${path}`],
    assetName: (version) => `fake-${version}`,
    openInstaller: (path) => ({ command: 'fake-open', args: [path] }),
    installSteps: (path, rerun) => [`fake ${path}`, rerun],
    downloadBlocker: () => null,
    quote: (value) => value,
  };
}

function deps(
  entries: Record<string, EntryKind>,
  overrides: Partial<DiscoveryDependencies> = {},
): DiscoveryDependencies {
  return {
    env: {},
    platform: 'fake',
    arch: 'cpu',
    homedir: HOME,
    devMainScript: DEV,
    inspect: (path) => entries[path] ?? null,
    run: noCommands,
    readFile: noFiles,
    platforms: { 'fake-cpu': fakeAdapter() },
    ...overrides,
  };
}

function location(
  kind: 'override' | 'dev' | 'installed',
  path: string,
  executable: string,
  version: string | null,
  protocol: number | null,
) {
  return { kind, path, executable, leadingArgs: [], version, protocol };
}

describe('detectDesktop — precedence (AC-24.1)', () => {
  const all: Record<string, EntryKind> = {
    '/custom/synora': 'executable',
    [DEV]: 'file',
    '/opt/first': 'directory',
    [`${HOME}/second`]: 'directory',
  };

  it.each<[string, Record<string, EntryKind>, NodeJS.ProcessEnv, DesktopDetection]>([
    [
      'override first',
      all,
      { SYNORA_DESKTOP_PATH: '/custom/synora' },
      {
        status: 'found',
        location: location('override', '/custom/synora', '/custom/synora', null, null),
      },
    ],
    [
      'development checkout second',
      all,
      {},
      { status: 'found', location: location('dev', DEV, DEV, null, null) },
    ],
    [
      'an empty override is ignored',
      all,
      { SYNORA_DESKTOP_PATH: '' },
      { status: 'found', location: location('dev', DEV, DEV, null, null) },
    ],
    [
      'first installed candidate third',
      { '/opt/first': 'directory', [`${HOME}/second`]: 'directory' },
      {},
      {
        status: 'found',
        location: location('installed', '/opt/first', '/opt/first/bin/synora', '9.9.9', 1),
      },
    ],
    [
      'second installed candidate',
      { [`${HOME}/second`]: 'directory' },
      {},
      {
        status: 'found',
        location: location('installed', `${HOME}/second`, `${HOME}/second/bin/synora`, '9.9.9', 1),
      },
    ],
    [
      'missing last, listing every searched location',
      {},
      {},
      { status: 'missing', platform: 'fake-cpu', searched: ['/opt/first', `${HOME}/second`] },
    ],
  ])('%s', (_case, entries, env, expected) => {
    expect(detectDesktop(deps(entries, { env }))).toEqual(expected);
  });

  it('chooses the development checkout even when Electron is not installed, so the dev launcher reports it', () => {
    expect(detectDesktop(deps({ [DEV]: 'file' }, { platforms: {} }))).toMatchObject({
      status: 'found',
      location: { kind: 'dev' },
    });
  });

  it('never starts anything: only the injected runner and inspector are used', () => {
    const commands: string[] = [];
    const inspected: string[] = [];
    const read: string[] = [];
    detectDesktop(
      deps(
        {},
        {
          inspect: (path) => {
            inspected.push(path);
            return null;
          },
          run: (command, args) => {
            commands.push([command, ...args].join(' '));
            return { status: 1, stdout: '' };
          },
          readFile: (path) => {
            read.push(path);
            return { ok: false, reason: 'unexpected' };
          },
        },
      ),
    );
    expect(inspected).toEqual([DEV, '/opt/first', `${HOME}/second`]);
    expect(commands).toEqual([]);
    expect(read).toEqual([]);
  });
});

describe('detectDesktop — compatibility (AC-24.3)', () => {
  const installed = {
    '/opt/first': 'directory' as const,
    [`${HOME}/second`]: 'directory' as const,
  };

  it.each<[string, ProtocolReading, DesktopDetection['status'], string | null]>([
    ['protocol 1', { readable: true, version: '0.2.0', protocol: 1 }, 'found', null],
    ['a newer protocol', { readable: true, version: '0.3.0', protocol: 2 }, 'found', null],
    [
      'a missing key (protocol 0)',
      { readable: true, version: '0.1.1-beta', protocol: 0 },
      'incompatible',
      null,
    ],
    [
      'an unreadable plist',
      { readable: false, version: null, reason: 'cannot be read' },
      'incompatible',
      'cannot be read',
    ],
  ])('%s', (_case, reading, status, unreadable) => {
    const result = detectDesktop(
      deps(
        { '/opt/first': 'directory' },
        { platforms: { 'fake-cpu': fakeAdapter({ '/opt/first': reading }) } },
      ),
    );
    expect(result.status).toBe(status);
    if (result.status === 'incompatible') {
      expect(result).toEqual({
        status: 'incompatible',
        platform: 'fake-cpu',
        requiredProtocol: 1,
        candidates: [
          {
            location: location(
              'installed',
              '/opt/first',
              '/opt/first/bin/synora',
              reading.version,
              reading.readable ? reading.protocol : null,
            ),
            unreadable,
          },
        ],
      });
    }
  });

  it('skips an incompatible first candidate (CP-B decision: first compatible installation wins)', () => {
    const read: string[] = [];
    const adapter = fakeAdapter({
      '/opt/first': { readable: true, version: '0.1.0', protocol: 0 },
    });
    const result = detectDesktop(
      deps(installed, {
        platforms: {
          'fake-cpu': {
            ...adapter,
            readProtocol: (candidate, run, readFile) => {
              read.push(candidate);
              return adapter.readProtocol(candidate, run, readFile);
            },
          },
        },
      }),
    );
    expect(result).toEqual({
      status: 'found',
      location: location('installed', `${HOME}/second`, `${HOME}/second/bin/synora`, '9.9.9', 1),
    });
    expect(read).toEqual(['/opt/first', `${HOME}/second`]);
  });

  it('stops at the first compatible candidate without reading the next one', () => {
    const read: string[] = [];
    const adapter = fakeAdapter();
    detectDesktop(
      deps(installed, {
        platforms: {
          'fake-cpu': {
            ...adapter,
            readProtocol: (candidate, run, readFile) => {
              read.push(candidate);
              return adapter.readProtocol(candidate, run, readFile);
            },
          },
        },
      }),
    );
    expect(read).toEqual(['/opt/first']);
  });

  it('lists all incompatible candidates when none is compatible (CP-B decision)', () => {
    const result = detectDesktop(
      deps(installed, {
        platforms: {
          'fake-cpu': fakeAdapter({
            '/opt/first': { readable: true, version: '0.1.0', protocol: 0 },
            [`${HOME}/second`]: { readable: false, version: null, reason: 'broken plist' },
          }),
        },
      }),
    );
    expect(result).toEqual({
      status: 'incompatible',
      platform: 'fake-cpu',
      requiredProtocol: 1,
      candidates: [
        {
          location: location('installed', '/opt/first', '/opt/first/bin/synora', '0.1.0', 0),
          unreadable: null,
        },
        {
          location: location(
            'installed',
            `${HOME}/second`,
            `${HOME}/second/bin/synora`,
            null,
            null,
          ),
          unreadable: 'broken plist',
        },
      ],
    });
  });

  it('lists only the candidates that exist', () => {
    const result = detectDesktop(
      deps(
        { [`${HOME}/second`]: 'directory' },
        {
          platforms: {
            'fake-cpu': fakeAdapter({
              [`${HOME}/second`]: { readable: true, version: '0.1.1', protocol: 0 },
            }),
          },
        },
      ),
    );
    expect(result).toMatchObject({
      status: 'incompatible',
      candidates: [{ location: { path: `${HOME}/second`, protocol: 0 } }],
    });
    expect(result.status === 'incompatible' && result.candidates).toHaveLength(1);
  });

  it('requires the protocol the app advertises', () => {
    expect(REQUIRED_LAUNCH_PROTOCOL).toBe(LAUNCH_PROTOCOL);
  });
});

describe('detectDesktop — SYNORA_DESKTOP_PATH', () => {
  it.each<[string, Record<string, EntryKind>, string, DesktopDetection]>([
    [
      'a missing path',
      {},
      '/nowhere/synora.app',
      {
        status: 'invalid-override',
        path: '/nowhere/synora.app',
        reason: 'points to nothing: /nowhere/synora.app',
      },
    ],
    [
      'a file that is not executable',
      { '/tmp/notes.txt': 'file' },
      '/tmp/notes.txt',
      {
        status: 'invalid-override',
        path: '/tmp/notes.txt',
        reason: 'is not executable: /tmp/notes.txt',
      },
    ],
    [
      'a bundle without its executable',
      { '/b/app': 'directory' },
      '/b/app',
      {
        status: 'invalid-override',
        path: '/b/app',
        reason: 'does not contain the executable /b/app/bin/synora',
      },
    ],
    [
      'a bundle with its executable',
      { '/b/app': 'directory', '/b/app/bin/synora': 'executable' },
      '/b/app',
      {
        status: 'found',
        location: location('override', '/b/app', '/b/app/bin/synora', '9.9.9', 1),
      },
    ],
  ])('%s', (_case, entries, path, expected) => {
    expect(detectDesktop(deps(entries, { env: { SYNORA_DESKTOP_PATH: path } }))).toEqual(expected);
  });

  it('checks the protocol of an overriding bundle', () => {
    const result = detectDesktop(
      deps(
        { '/b/app': 'directory', '/b/app/bin/synora': 'executable' },
        {
          env: { SYNORA_DESKTOP_PATH: '/b/app' },
          platforms: {
            'fake-cpu': fakeAdapter({
              '/b/app': { readable: true, version: '0.1.1', protocol: 0 },
            }),
          },
        },
      ),
    );
    expect(result).toEqual({
      status: 'incompatible',
      platform: 'fake-cpu',
      requiredProtocol: 1,
      candidates: [
        {
          location: location('override', '/b/app', '/b/app/bin/synora', '0.1.1', 0),
          unreadable: null,
        },
      ],
    });
  });

  it('lets an incompatible override decide even when an installed app is compatible', () => {
    const result = detectDesktop(
      deps(
        {
          '/b/app': 'directory',
          '/b/app/bin/synora': 'executable',
          [DEV]: 'file',
          '/opt/first': 'directory',
          [`${HOME}/second`]: 'directory',
        },
        {
          env: { SYNORA_DESKTOP_PATH: '/b/app' },
          platforms: {
            'fake-cpu': fakeAdapter({
              '/b/app': { readable: false, version: null, reason: 'broken plist' },
            }),
          },
        },
      ),
    );
    expect(result).toEqual({
      status: 'incompatible',
      platform: 'fake-cpu',
      requiredProtocol: 1,
      candidates: [
        {
          location: location('override', '/b/app', '/b/app/bin/synora', null, null),
          unreadable: 'broken plist',
        },
      ],
    });
  });

  it('resolves a relative override against the working directory', () => {
    const absolute = resolve('build/synora');
    expect(
      detectDesktop(
        deps({ [absolute]: 'executable' }, { env: { SYNORA_DESKTOP_PATH: 'build/synora' } }),
      ),
    ).toMatchObject({ status: 'found', location: { executable: absolute } });
  });

  it('works on a platform without a Desktop build for an executable, and explains a directory (linux-riscv64 since D-119 made linux-arm64 a supported row)', () => {
    const linux = { platform: 'linux', arch: 'riscv64', platforms: PLATFORMS };
    expect(
      detectDesktop(
        deps(
          { '/opt/synora': 'executable' },
          { ...linux, env: { SYNORA_DESKTOP_PATH: '/opt/synora' } },
        ),
      ),
    ).toMatchObject({ status: 'found', location: { kind: 'override', executable: '/opt/synora' } });
    expect(
      detectDesktop(
        deps({ '/opt/app': 'directory' }, { ...linux, env: { SYNORA_DESKTOP_PATH: '/opt/app' } }),
      ),
    ).toEqual({
      status: 'invalid-override',
      path: '/opt/app',
      reason: 'is a directory, and no app layout is known for linux-riscv64: /opt/app',
    });
  });
});

function sysctl(translated: string | null): CommandRunner {
  return (command, args) =>
    command === 'sysctl' && args.join(' ') === '-n sysctl.proc_translated' && translated !== null
      ? { status: 0, stdout: `${translated}\n` }
      : { status: 1, stdout: '' };
}

describe('platform matrix (AC-24.4)', () => {
  const app = '/Applications/synora.app';

  it.each<[string, string, string | null, string, DesktopDetection['status']]>([
    ['darwin', 'arm64', null, 'darwin-arm64', 'found'],
    ['darwin', 'x64', '1', 'darwin-arm64', 'found'],
    ['darwin', 'x64', '0', 'darwin-x64', 'unsupported'],
    ['darwin', 'x64', null, 'darwin-x64', 'unsupported'],
    ['linux', 'x64', null, 'linux-x64', 'missing'],
    ['linux', 'arm64', null, 'linux-arm64', 'missing'],
    ['linux', 'riscv64', null, 'linux-riscv64', 'unsupported'],
    ['win32', 'x64', null, 'win32-x64', 'unsupported'],
  ])('%s/%s with Rosetta %s → %s', (platform, arch, translated, key, status) => {
    const run = sysctl(translated);
    expect(platformKey(platform, arch, run)).toBe(key);
    const plutil: CommandRunner = (command, args) => {
      if (command !== 'plutil') return run(command, args);
      if (args[0] === '-type') return { status: 0, stdout: 'integer\n' };
      return { status: 0, stdout: args[1] === 'SynoraLaunchProtocol' ? '1\n' : '0.2.0\n' };
    };
    const result = detectDesktop({
      env: {},
      platform,
      arch,
      homedir: HOME,
      devMainScript: DEV,
      inspect: (path) => (path === app ? 'directory' : null),
      run: plutil,
      readFile: noFiles,
    });
    expect(result.status).toBe(status);
    if (result.status === 'unsupported') expect(result.platform).toBe(key);
  });

  it('probes Rosetta only for x64 Node on macOS', () => {
    const calls: string[] = [];
    const run: CommandRunner = (command) => {
      calls.push(command);
      return { status: 1, stdout: '' };
    };
    platformKey('darwin', 'arm64', run);
    platformKey('linux', 'x64', run);
    expect(calls).toEqual([]);
    platformKey('darwin', 'x64', run);
    expect(calls).toEqual(['sysctl']);
  });

  it('supports macOS arm64 and, since D-118 and D-119, the Linux deb on x64 and arm64 and nothing else', () => {
    expect(Object.keys(PLATFORMS)).toEqual(['darwin-arm64', 'linux-x64', 'linux-arm64']);
    expect(PLATFORMS['linux-x64']).toBe(linuxX64);
    expect(PLATFORMS['linux-arm64']).toBe(linuxArm64);
    expect(PLATFORMS['linux-riscv64']).toBeUndefined();
    expect(PLATFORMS['win32-x64']).toBeUndefined();
  });
});

describe('macOS adapter', () => {
  const bundle = '/Applications/synora.app';
  const plist = `${bundle}/Contents/Info.plist`;

  it('searches /Applications, then ~/Applications, and runs the bundle executable (AC-24.2)', () => {
    expect(macOSArm64.candidates(HOME)).toEqual([bundle, `${HOME}/Applications/synora.app`]);
    expect(macOSArm64.executable(bundle)).toBe(`${bundle}/Contents/MacOS/synora`);
    expect(macOSArm64.assetName('0.2.0-beta.0')).toBe('synora-0.2.0-beta.0-arm64.dmg');
    expect(macOSArm64.openInstaller('/d/x.dmg')).toEqual({ command: 'open', args: ['/d/x.dmg'] });
  });

  function plutilModel(values: Record<string, { type: string; raw: string }> | null): {
    run: CommandRunner;
    calls: string[];
  } {
    const calls: string[] = [];
    const run: CommandRunner = (command, args) => {
      calls.push([command, ...args].join(' '));
      if (command !== 'plutil' || values === null || args.at(-1) !== plist) {
        return { status: 1, stdout: '' };
      }
      const key = args[1] ?? '';
      const value = values[key];
      if (value === undefined) return { status: 1, stdout: '' };
      if (args[0] === '-type') return { status: 0, stdout: `${value.type}\n` };
      return { status: 0, stdout: `${value.raw}\n` };
    };
    return { run, calls };
  }

  const version = { type: 'string', raw: '0.2.0' };

  it.each<[string, Record<string, { type: string; raw: string }> | null, ProtocolReading]>([
    [
      'protocol 1',
      { CFBundleShortVersionString: version, SynoraLaunchProtocol: { type: 'integer', raw: '1' } },
      { readable: true, version: '0.2.0', protocol: 1 },
    ],
    [
      'a missing key (0.1.x)',
      { CFBundleShortVersionString: { type: 'string', raw: '0.1.1-beta' } },
      { readable: true, version: '0.1.1-beta', protocol: 0 },
    ],
    [
      'a string value',
      { CFBundleShortVersionString: version, SynoraLaunchProtocol: { type: 'string', raw: '1' } },
      {
        readable: false,
        version: '0.2.0',
        reason: `SynoraLaunchProtocol in ${plist} is not an integer`,
      },
    ],
    [
      'an unreadable plist',
      null,
      {
        readable: false,
        version: null,
        reason: `CFBundleShortVersionString cannot be read from ${plist}`,
      },
    ],
  ])('reads %s with plutil', (_case, values, expected) => {
    const { run, calls } = plutilModel(values);
    expect(macOSArm64.readProtocol(bundle, run)).toEqual(expected);
    expect(calls.every((call) => call.startsWith('plutil '))).toBe(true);
  });

  it.each<[string, ProtocolReading]>([
    ['12', { readable: true, version: '0.2.0', protocol: 12 }],
    [
      '-1',
      {
        readable: false,
        version: '0.2.0',
        reason: `SynoraLaunchProtocol in ${plist} is not an integer`,
      },
    ],
    [
      '1x',
      {
        readable: false,
        version: '0.2.0',
        reason: `SynoraLaunchProtocol in ${plist} is not an integer`,
      },
    ],
  ])('accepts only a whole non-negative number as the protocol: %j', (raw, expected) => {
    const { run } = plutilModel({
      CFBundleShortVersionString: version,
      SynoraLaunchProtocol: { type: 'integer', raw },
    });
    expect(macOSArm64.readProtocol(bundle, run)).toEqual(expected);
  });
});

describe('Rosetta probe result', () => {
  it('ignores the output of a failed sysctl', () => {
    const run: CommandRunner = () => ({ status: 1, stdout: '1\n' });
    expect(platformKey('darwin', 'x64', run)).toBe('darwin-x64');
  });
});

describe.runIf(process.platform === 'darwin')('macOS adapter with the real plutil', () => {
  let root: string;
  const run: CommandRunner = (command, args) => {
    const result = spawnSync(command, args, { encoding: 'utf8' });
    return { status: result.status, stdout: result.stdout };
  };

  async function bundle(name: string, plist: string | null): Promise<string> {
    const path = join(root, name, 'synora.app');
    await mkdir(join(path, 'Contents'), { recursive: true });
    if (plist !== null) await writeFile(join(path, 'Contents', 'Info.plist'), plist);
    return path;
  }

  function plist(entries: string): string {
    return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>CFBundleShortVersionString</key><string>0.2.0</string>${entries}</dict></plist>`;
  }

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'synora-plist-'));
  });

  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('distinguishes protocol 1, a missing key, a string value, a broken and a missing plist', async () => {
    const integer = await bundle(
      'integer',
      plist('<key>SynoraLaunchProtocol</key><integer>1</integer>'),
    );
    const missing = await bundle('missing', plist(''));
    const text = await bundle('string', plist('<key>SynoraLaunchProtocol</key><string>1</string>'));
    const broken = await bundle('broken', '<plist><dict><key>');
    const absent = await bundle('absent', null);

    expect(macOSArm64.readProtocol(integer, run)).toEqual({
      readable: true,
      version: '0.2.0',
      protocol: 1,
    });
    expect(macOSArm64.readProtocol(missing, run)).toEqual({
      readable: true,
      version: '0.2.0',
      protocol: 0,
    });
    expect(macOSArm64.readProtocol(text, run)).toMatchObject({ readable: false, version: '0.2.0' });
    expect(macOSArm64.readProtocol(broken, run)).toMatchObject({ readable: false, version: null });
    expect(macOSArm64.readProtocol(absent, run)).toMatchObject({ readable: false, version: null });
  });
});

describe('Linux deb adapters on x64 and arm64 (FR-29, D-118, D-119)', () => {
  const OPT = '/opt/synora';
  const EXE = `${OPT}/synora-desktop`;
  const FILE = `${OPT}/resources/launch-protocol.json`;

  function files(contents: Record<string, string>, reads: string[] = []): FileReader {
    return (path, maxBytes) => {
      reads.push(`${path} ${maxBytes}`);
      const text = contents[path];
      if (text === undefined) return { ok: false, reason: 'cannot be read (ENOENT)' };
      if (Buffer.byteLength(text) > maxBytes) {
        return { ok: false, reason: `is larger than ${maxBytes} bytes` };
      }
      return { ok: true, text };
    };
  }

  function linux(
    entries: Record<string, EntryKind>,
    contents: Record<string, string>,
    overrides: Partial<DiscoveryDependencies> = {},
  ): DiscoveryDependencies {
    return deps(entries, {
      platform: 'linux',
      arch: 'x64',
      homedir: '/home/me',
      platforms: PLATFORMS,
      readFile: files(contents),
      ...overrides,
    });
  }

  const CURRENT = '{"protocol":1,"version":"0.2.0-beta.0"}';

  it('describes the deb layout, the release asset and the install steps', () => {
    expect(linuxX64.candidates('/home/me')).toEqual([OPT]);
    expect(linuxX64.candidates('/root')).toEqual([OPT]);
    expect(linuxX64.executable(OPT)).toBe(EXE);
    expect(linuxX64.assetName('0.2.0-beta.0')).toBe('synora-desktop_0.2.0-beta.0_amd64.deb');
    expect(linuxX64.openInstaller('/home/me/Downloads/x.deb')).toBeNull();
    expect(
      linuxX64.installSteps('/home/me/Down loads/x.deb', 'synora open /v', {
        opened: false,
        problem: null,
      }),
    ).toEqual([
      'synora desktop is not installed yet; to finish:',
      "  1. Install the package: sudo apt install '/home/me/Down loads/x.deb'",
      '  2. Run again: synora open /v',
    ]);
    expect(linuxX64.launchHint(OPT, EXE)).toEqual([
      `Run ${EXE} in a terminal to see why it does not start, then run this command again.`,
    ]);
    expect(linuxX64.launchHint('/x y', '/x y/synora-desktop')).toEqual([
      "Run '/x y/synora-desktop' in a terminal to see why it does not start, then run this command again.",
    ]);
  });

  it('finds the installed deb and reads its protocol file without running anything (AC-29.1, AC-29.2)', () => {
    const reads: string[] = [];
    const commands: string[] = [];
    const result = detectDesktop(
      linux(
        { [OPT]: 'directory' },
        {},
        {
          readFile: files({ [FILE]: CURRENT }, reads),
          run: (command, args) => {
            commands.push([command, ...args].join(' '));
            return { status: 1, stdout: '' };
          },
        },
      ),
    );
    expect(result).toEqual({
      status: 'found',
      location: location('installed', OPT, EXE, '0.2.0-beta.0', 1),
    });
    expect(reads).toEqual([`${FILE} ${LAUNCH_PROTOCOL_FILE_LIMIT}`]);
    expect(LAUNCH_PROTOCOL_FILE_LIMIT).toBe(4096);
    expect(commands).toEqual([]);
  });

  it.each<[string, Record<string, EntryKind>, NodeJS.ProcessEnv, DesktopDetection]>([
    [
      'an executable override wins over the deb, without a protocol check',
      { '/custom/run.sh': 'executable', [DEV]: 'file', [OPT]: 'directory' },
      { SYNORA_DESKTOP_PATH: '/custom/run.sh' },
      {
        status: 'found',
        location: location('override', '/custom/run.sh', '/custom/run.sh', null, null),
      },
    ],
    [
      'a directory override uses the deb layout and its protocol file',
      {
        '/custom/synora': 'directory',
        '/custom/synora/synora-desktop': 'executable',
        [OPT]: 'directory',
      },
      { SYNORA_DESKTOP_PATH: '/custom/synora' },
      {
        status: 'found',
        location: location(
          'override',
          '/custom/synora',
          '/custom/synora/synora-desktop',
          '0.3.0',
          2,
        ),
      },
    ],
    [
      'a missing override fails even though the deb is installed (strict)',
      { [OPT]: 'directory' },
      { SYNORA_DESKTOP_PATH: '/gone' },
      { status: 'invalid-override', path: '/gone', reason: 'points to nothing: /gone' },
    ],
    [
      'a directory override without synora-desktop fails',
      { '/custom/other': 'directory', [OPT]: 'directory' },
      { SYNORA_DESKTOP_PATH: '/custom/other' },
      {
        status: 'invalid-override',
        path: '/custom/other',
        reason: 'does not contain the executable /custom/other/synora-desktop',
      },
    ],
    [
      'the development checkout comes before the deb',
      { [DEV]: 'file', [OPT]: 'directory' },
      {},
      { status: 'found', location: location('dev', DEV, DEV, null, null) },
    ],
    [
      'missing names /opt/synora as the only searched location',
      {},
      {},
      { status: 'missing', platform: 'linux-x64', searched: [OPT] },
    ],
  ])('%s', (_case, entries, env, expected) => {
    expect(
      detectDesktop(
        linux(
          entries,
          {
            [FILE]: CURRENT,
            '/custom/synora/resources/launch-protocol.json': '{"version":"0.3.0","protocol":2}',
          },
          { env },
        ),
      ),
    ).toEqual(expected);
  });

  it('lets an older override decide even when the deb is compatible', () => {
    const result = detectDesktop(
      linux(
        {
          '/custom/synora': 'directory',
          '/custom/synora/synora-desktop': 'executable',
          [OPT]: 'directory',
        },
        {
          [FILE]: CURRENT,
          '/custom/synora/resources/launch-protocol.json': '{"protocol":0,"version":"0.1.9"}',
        },
        { env: { SYNORA_DESKTOP_PATH: '/custom/synora' } },
      ),
    );
    expect(result).toEqual({
      status: 'incompatible',
      platform: 'linux-x64',
      requiredProtocol: 1,
      candidates: [
        {
          location: location(
            'override',
            '/custom/synora',
            '/custom/synora/synora-desktop',
            '0.1.9',
            0,
          ),
          unreadable: null,
        },
      ],
    });
  });

  it.each<[string, string | undefined, string | null, number | null, string | null]>([
    ['protocol 1', CURRENT, '0.2.0-beta.0', 1, null],
    ['a newer protocol', '{"protocol":7,"version":"1.0.0"}', '1.0.0', 7, null],
    ['an older protocol', '{"protocol":0,"version":"0.1.9"}', '0.1.9', 0, null],
    ['a missing file', undefined, null, null, `${FILE} cannot be read (ENOENT)`],
    [
      'an oversized file',
      `{"protocol":1,"version":"0.2.0","pad":"${'x'.repeat(5000)}"}`,
      null,
      null,
      `${FILE} is larger than 4096 bytes`,
    ],
    ['malformed JSON', '{"protocol":1,', null, null, `${FILE} is not valid JSON`],
    ['an empty file', '', null, null, `${FILE} is not valid JSON`],
    ['a JSON array', '[1,"0.2.0"]', null, null, `${FILE} does not hold a JSON object`],
    ['JSON null', 'null', null, null, `${FILE} does not hold a JSON object`],
    ['a bare number', '1', null, null, `${FILE} does not hold a JSON object`],
    ['no version', '{"protocol":1}', null, null, `"version" in ${FILE} is not a text`],
    [
      'an empty version',
      '{"protocol":1,"version":""}',
      null,
      null,
      `"version" in ${FILE} is not a text`,
    ],
    [
      'a numeric version',
      '{"protocol":1,"version":2}',
      null,
      null,
      `"version" in ${FILE} is not a text`,
    ],
    [
      'no protocol',
      '{"version":"0.2.0"}',
      '0.2.0',
      null,
      `"protocol" in ${FILE} is not a whole non-negative number`,
    ],
    [
      'a protocol string',
      '{"protocol":"1","version":"0.2.0"}',
      '0.2.0',
      null,
      `"protocol" in ${FILE} is not a whole non-negative number`,
    ],
    [
      'a fractional protocol',
      '{"protocol":1.5,"version":"0.2.0"}',
      '0.2.0',
      null,
      `"protocol" in ${FILE} is not a whole non-negative number`,
    ],
    [
      'a negative protocol',
      '{"protocol":-1,"version":"0.2.0"}',
      '0.2.0',
      null,
      `"protocol" in ${FILE} is not a whole non-negative number`,
    ],
    [
      'an unsafe protocol',
      '{"protocol":1e300,"version":"0.2.0"}',
      '0.2.0',
      null,
      `"protocol" in ${FILE} is not a whole non-negative number`,
    ],
  ])('protocol file with %s', (_case, text, version, protocol, unreadable) => {
    const result = detectDesktop(
      linux({ [OPT]: 'directory' }, text === undefined ? {} : { [FILE]: text }),
    );
    const found = protocol !== null && protocol >= REQUIRED_LAUNCH_PROTOCOL;
    expect(result).toEqual(
      found
        ? { status: 'found', location: location('installed', OPT, EXE, version, protocol) }
        : {
            status: 'incompatible',
            platform: 'linux-x64',
            requiredProtocol: 1,
            candidates: [
              { location: location('installed', OPT, EXE, version, protocol), unreadable },
            ],
          },
    );
  });

  it('describes the arm64 deb with the same layout, protocol file, steps and hints as x64; only the asset differs (D-119)', () => {
    const steps = (adapter: PlatformAdapter) =>
      adapter.installSteps('/home/me/Down loads/x.deb', 'synora open /v', {
        opened: false,
        problem: null,
      });
    expect(linuxArm64.candidates('/home/me')).toEqual([OPT]);
    expect(linuxArm64.executable(OPT)).toBe(EXE);
    expect(linuxArm64.assetName('0.2.0-beta.0')).toBe('synora-desktop_0.2.0-beta.0_arm64.deb');
    expect(linuxArm64.openInstaller('/home/me/Downloads/x.deb')).toBeNull();
    expect(steps(linuxArm64)).toEqual(steps(linuxX64));
    expect(steps(linuxArm64)[1]).toBe(
      "  1. Install the package: sudo apt install '/home/me/Down loads/x.deb'",
    );
    expect(linuxArm64.launchHint(OPT, EXE)).toEqual(linuxX64.launchHint(OPT, EXE));
    expect(linuxArm64.quote("it's")).toBe("'it'\\''s'");
    const reads: string[] = [];
    expect(linuxArm64.readProtocol(OPT, noCommands, files({ [FILE]: CURRENT }, reads))).toEqual({
      readable: true,
      version: '0.2.0-beta.0',
      protocol: 1,
    });
    expect(reads).toEqual([`${FILE} ${LAUNCH_PROTOCOL_FILE_LIMIT}`]);
  });

  it.each<['x64' | 'arm64', string]>([
    ['x64', 'synora-desktop_1.2.3_amd64.deb'],
    ['arm64', 'synora-desktop_1.2.3_arm64.deb'],
  ])('linuxDeb(%s) names the Debian architecture in the asset: %s', (arch, asset) => {
    expect(linuxDeb(arch).assetName('1.2.3')).toBe(asset);
  });

  it.each<['x64' | 'arm64', PlatformAdapter]>([
    ['x64', linuxX64],
    ['arm64', linuxArm64],
  ])(
    'finds the installed deb on linux-%s through its own table row without running anything (AC-29.1, D-119)',
    (arch, adapter) => {
      const reads: string[] = [];
      const commands: string[] = [];
      const result = detectDesktop(
        linux(
          { [OPT]: 'directory' },
          {},
          {
            arch,
            platforms: { [`linux-${arch}`]: adapter },
            readFile: files({ [FILE]: CURRENT }, reads),
            run: (command, args) => {
              commands.push([command, ...args].join(' '));
              return { status: 1, stdout: '' };
            },
          },
        ),
      );
      expect(result).toEqual({
        status: 'found',
        location: location('installed', OPT, EXE, '0.2.0-beta.0', 1),
      });
      expect(reads).toEqual([`${FILE} ${LAUNCH_PROTOCOL_FILE_LIMIT}`]);
      expect(commands).toEqual([]);
    },
  );

  it('reports a missing deb on linux-arm64 with the arm64 platform key (D-119)', () => {
    expect(detectDesktop(linux({}, {}, { arch: 'arm64' }))).toEqual({
      status: 'missing',
      platform: 'linux-arm64',
      searched: [OPT],
    });
  });

  it('keeps linux-riscv64 unsupported without probing or reading anything (AC-29.4; linux-arm64 is a supported row since D-119)', () => {
    const inspected: string[] = [];
    const reads: string[] = [];
    const result = detectDesktop(
      linux(
        { [OPT]: 'directory' },
        {},
        {
          arch: 'riscv64',
          inspect: (path) => {
            inspected.push(path);
            return path === OPT ? 'directory' : null;
          },
          readFile: files({ [FILE]: CURRENT }, reads),
        },
      ),
    );
    expect(result).toEqual({ status: 'unsupported', platform: 'linux-riscv64' });
    expect(inspected).toEqual([DEV]);
    expect(reads).toEqual([]);
  });
});

describe('bounded protocol file reader', () => {
  let root: string;

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'synora-protocol-file-'));
  });

  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('reads a file up to the limit as UTF-8 text', async () => {
    const path = join(root, 'exact.json');
    const text = `{"version":"é","pad":"${'x'.repeat(LAUNCH_PROTOCOL_FILE_LIMIT - 25)}"}`;
    expect(Buffer.byteLength(text)).toBe(LAUNCH_PROTOCOL_FILE_LIMIT);
    await writeFile(path, text);
    expect(readBoundedFile(path, LAUNCH_PROTOCOL_FILE_LIMIT)).toEqual({ ok: true, text });
  });

  it('refuses a file one byte over the limit, a directory, a missing path and invalid UTF-8', async () => {
    const big = join(root, 'big.json');
    await writeFile(big, 'x'.repeat(LAUNCH_PROTOCOL_FILE_LIMIT + 1));
    const binary = join(root, 'binary.json');
    await writeFile(binary, Buffer.from([0x7b, 0xff, 0xfe, 0x7d]));
    expect(readBoundedFile(big, LAUNCH_PROTOCOL_FILE_LIMIT)).toEqual({
      ok: false,
      reason: 'is larger than 4096 bytes',
    });
    expect(readBoundedFile(root, LAUNCH_PROTOCOL_FILE_LIMIT)).toEqual({
      ok: false,
      reason: 'is not a regular file',
    });
    expect(readBoundedFile(join(root, 'none.json'), LAUNCH_PROTOCOL_FILE_LIMIT)).toEqual({
      ok: false,
      reason: 'cannot be read (ENOENT)',
    });
    expect(readBoundedFile(binary, LAUNCH_PROTOCOL_FILE_LIMIT)).toEqual({
      ok: false,
      reason: 'is not UTF-8 text',
    });
  });

  it.skipIf(process.platform === 'win32')('refuses a named pipe without blocking', () => {
    const fifo = join(root, 'pipe.json');
    expect(spawnSync('mkfifo', [fifo]).status).toBe(0);
    expect(readBoundedFile(fifo, LAUNCH_PROTOCOL_FILE_LIMIT)).toEqual({
      ok: false,
      reason: 'is not a regular file',
    });
  });

  it('reads the protocol of a deb-like install folder with the real reader', async () => {
    const install = join(root, 'opt-synora');
    await mkdir(join(install, 'resources'), { recursive: true });
    await writeFile(
      join(install, 'resources', 'launch-protocol.json'),
      `{"protocol":${LAUNCH_PROTOCOL},"version":"0.2.0-beta.0"}`,
    );
    expect(linuxX64.readProtocol(install, noCommands, readBoundedFile)).toEqual({
      readable: true,
      version: '0.2.0-beta.0',
      protocol: LAUNCH_PROTOCOL,
    });
    const empty = join(root, 'empty-install');
    await mkdir(empty);
    expect(linuxX64.readProtocol(empty, noCommands, readBoundedFile)).toEqual({
      readable: false,
      version: null,
      reason: `${join(empty, 'resources', 'launch-protocol.json')} cannot be read (ENOENT)`,
    });
  });
});

describe('Debian detection for the deb offer (AC-30.1, D-117)', () => {
  it.each<[string, string[]]>([
    ['ID=debian\n', ['debian']],
    ['ID="ubuntu"\nID_LIKE=debian\n', ['ubuntu', 'debian']],
    ["ID='raspbian'\r\nID_LIKE='debian'\r\n", ['raspbian', 'debian']],
    ['ID=linuxmint\nID_LIKE="ubuntu  debian"\n', ['linuxmint', 'ubuntu', 'debian']],
    ['  ID=Pop\n', ['pop']],
    ['ID="a\\"b"\n', ['a"b']],
    ['ID="\n', ['"']],
    ['# ID=debian\nVERSION_ID=debian\nXID=debian\nID =debian\n', []],
    ['ID=\nID_LIKE=""\n', []],
    ['', []],
  ])('reads the distribution names of %j', (text, ids) => {
    expect(osReleaseIds(text)).toEqual(ids);
  });

  it('asks nothing of the system on macOS', () => {
    const touched: string[] = [];
    const adapter: PlatformAdapter = macOSArm64;
    expect(
      adapter.downloadBlocker({
        env: { PATH: '/usr/bin' },
        inspect: (path) => {
          touched.push(path);
          return null;
        },
        readFile: (path) => {
          touched.push(path);
          return { ok: false, reason: 'unused' };
        },
      }),
    ).toBeNull();
    expect(touched).toEqual([]);
  });

  it('reads at most 64 KiB of os-release, falls back to /usr/lib/os-release and stops at the first readable file', () => {
    const reads: Array<[string, number]> = [];
    const probe = (files: Record<string, string>) => ({
      env: { PATH: '/usr/bin' },
      inspect: (path: string): EntryKind | null =>
        path === '/usr/bin/dpkg' || path === '/usr/bin/apt' ? 'executable' : null,
      readFile: (path: string, limit: number) => {
        reads.push([path, limit]);
        const text = files[path];
        return text === undefined
          ? { ok: false as const, reason: 'cannot be read (ENOENT)' }
          : { ok: true as const, text };
      },
    });
    expect(linuxX64.downloadBlocker(probe({ '/usr/lib/os-release': 'ID=ubuntu\n' }))).toBeNull();
    expect(reads).toEqual([
      ['/etc/os-release', 65_536],
      ['/usr/lib/os-release', 65_536],
    ]);
    reads.length = 0;
    expect(
      linuxX64.downloadBlocker(
        probe({ '/etc/os-release': 'ID=fedora\n', '/usr/lib/os-release': 'ID=debian\n' }),
      )?.[0],
    ).toContain('(/etc/os-release names fedora)');
    expect(reads).toEqual([['/etc/os-release', 65_536]]);
  });
});
