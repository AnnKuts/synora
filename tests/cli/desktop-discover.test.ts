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
import {
  type CommandRunner,
  macOSArm64,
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
    assetName: (version) => `fake-${version}`,
    openInstaller: (path) => ({ command: 'fake-open', args: [path] }),
    installSteps: (path, rerun) => [`fake ${path}`, rerun],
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
        },
      ),
    );
    expect(inspected).toEqual([DEV, '/opt/first', `${HOME}/second`]);
    expect(commands).toEqual([]);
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
            readProtocol: (candidate, run) => {
              read.push(candidate);
              return adapter.readProtocol(candidate, run);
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
            readProtocol: (candidate, run) => {
              read.push(candidate);
              return adapter.readProtocol(candidate, run);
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

  it('works on a platform without a Desktop build for an executable, and explains a directory', () => {
    const linux = { platform: 'linux', arch: 'x64', platforms: PLATFORMS };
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
      reason: 'is a directory, and no app layout is known for linux-x64: /opt/app',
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
    ['linux', 'x64', null, 'linux-x64', 'unsupported'],
    ['linux', 'arm64', null, 'linux-arm64', 'unsupported'],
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

  it('has exactly one supported platform today', () => {
    expect(Object.keys(PLATFORMS)).toEqual(['darwin-arm64']);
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
