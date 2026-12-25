import type { ChildProcess, SpawnOptions } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  type CliDependencies,
  EXIT_FAILURE,
  EXIT_OK,
  EXIT_UNAVAILABLE,
  EXIT_USAGE,
  HELP,
  runCli,
} from '../../src/cli/cli.js';
import { readCliVersion } from '../../src/cli/desktop/diagnostics.js';
import type { EntryKind } from '../../src/cli/desktop/discover.js';
import type { DesktopDependencies } from '../../src/cli/desktop/launch.js';
import type { CommandRunner } from '../../src/cli/desktop/platform.js';
import { defaultViewerLauncher, ELECTRON_MISSING } from '../../src/cli/visualize.js';

vi.mock('../../src/cli/visualize.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/cli/visualize.js')>();
  return { ...actual, defaultViewerLauncher: vi.fn(actual.defaultViewerLauncher) };
});

const HOME = '/Users/me';
const APP = '/Applications/synora.app';
const EXECUTABLE = `${APP}/Contents/MacOS/synora`;
const DEV = '/repo/dist/viewer/electron/main.cjs';
const VERSION = '0.2.0-beta.7';

let parent: string;
let vault: string;

beforeAll(async () => {
  parent = await mkdtemp(join(tmpdir(), 'synora-desktop-cli-'));
  vault = join(parent, 'my notes');
  await mkdir(vault);
});

afterAll(async () => {
  await rm(parent, { recursive: true, force: true });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function plutil(protocol: string | null, version = '0.2.0'): CommandRunner {
  return (command, args) => {
    if (command !== 'plutil') return { status: 1, stdout: '' };
    const key = args[1];
    if (key === 'CFBundleShortVersionString') return { status: 0, stdout: `${version}\n` };
    if (key === 'SynoraLaunchProtocol' && protocol !== null) {
      return { status: 0, stdout: args[0] === '-type' ? 'integer\n' : `${protocol}\n` };
    }
    return { status: 1, stdout: '' };
  };
}

function plutilByBundle(
  bundles: Record<string, { version: string; protocol: string | null } | null>,
): CommandRunner {
  return (command, args) => {
    const bundle = Object.keys(bundles).find(
      (path) => args.at(-1) === `${path}/Contents/Info.plist`,
    );
    const values = bundle === undefined ? null : bundles[bundle];
    if (command !== 'plutil' || values === null || values === undefined) {
      return { status: 1, stdout: '' };
    }
    return plutil(values.protocol, values.version)(command, args);
  };
}

const HOME_APP = `${HOME}/Applications/synora.app`;

interface Scenario {
  entries?: Record<string, EntryKind>;
  env?: NodeJS.ProcessEnv;
  platform?: string;
  arch?: string;
  run?: CommandRunner;
  files?: Record<string, string>;
  exit?: { code: number | null; signal: NodeJS.Signals | null } | Error;
}

function desktop(scenario: Scenario) {
  const spawned: Array<{ command: string; args: string[]; options: SpawnOptions }> = [];
  const children: EventEmitter[] = [];
  const deps: Partial<DesktopDependencies> = {
    env: scenario.env ?? {},
    platform: scenario.platform ?? 'darwin',
    arch: scenario.arch ?? 'arm64',
    homedir: HOME,
    devMainScript: DEV,
    inspect: (path) => scenario.entries?.[path] ?? null,
    run: scenario.run ?? plutil('1'),
    readFile: (path, maxBytes) => {
      const text = scenario.files?.[path];
      if (text === undefined) return { ok: false, reason: 'cannot be read (ENOENT)' };
      return text.length > maxBytes
        ? { ok: false, reason: `is larger than ${maxBytes} bytes` }
        : { ok: true, text };
    },
    spawn: (command, args, options) => {
      spawned.push({ command, args, options });
      const child = Object.assign(new EventEmitter(), { unref: () => {} });
      children.push(child);
      const outcome = scenario.exit;
      if (outcome !== undefined) {
        queueMicrotask(() =>
          outcome instanceof Error
            ? child.emit('error', outcome)
            : child.emit('exit', outcome.code, outcome.signal),
        );
      }
      return child as unknown as ChildProcess;
    },
    wait: (_milliseconds, done) => {
      const timer = setTimeout(done, 5);
      return () => clearTimeout(timer);
    },
  };
  return { deps, spawned, children };
}

async function run(args: string[], dependencies: CliDependencies) {
  const out: string[] = [];
  const error: string[] = [];
  const code = await runCli(
    args,
    { out: (line) => out.push(line), error: (line) => error.push(line) },
    { cliVersion: () => VERSION, ...dependencies },
  );
  return { code, out, error };
}

const installed = { [APP]: 'directory' as const };
const OPT = '/opt/synora';
const DEB_EXECUTABLE = `${OPT}/synora-desktop`;
const PROTOCOL_FILE = `${OPT}/resources/launch-protocol.json`;
const debInstalled = { [OPT]: 'directory' as const };
const debProtocol = { [PROTOCOL_FILE]: '{"protocol":1,"version":"0.2.0-beta.7"}' };

describe('synora open / visualize with an installed app (AC-25.1, AC-25.4)', () => {
  it.each<[string, (dir: string) => string[], string[] | ((dir: string) => string[])]>([
    ['open', () => ['open'], []],
    ['open <dir>', (dir) => ['open', dir], (dir) => ['--dir', dir]],
    ['open --dir <dir>', (dir) => ['open', '--dir', dir], (dir) => ['--dir', dir]],
    ['visualize <dir>', (dir) => ['visualize', dir], (dir) => ['--dir', dir, '--view', 'graph']],
  ])(
    '%s starts the app detached and returns 0 while it keeps running',
    async (_case, args, expected) => {
      const { deps, spawned } = desktop({
        entries: installed,
        env: { ELECTRON_RUN_AS_NODE: '1', A: 'b' },
      });
      expect(await run(args(vault), { desktop: deps })).toEqual({
        code: EXIT_OK,
        out: [],
        error: [],
      });
      expect(spawned).toEqual([
        {
          command: EXECUTABLE,
          args: typeof expected === 'function' ? expected(vault) : expected,
          options: { detached: true, stdio: 'ignore', env: { A: 'b' } },
        },
      ]);
    },
  );

  it('passes relative, spaced, NFC and NFD directories exactly as path.resolve returns them', async () => {
    const nfcParent = join(parent, 'nfc');
    const nfdParent = join(parent, 'nfd');
    const nfc = join(nfcParent, 'Café vault');
    const nfd = join(nfdParent, 'Café vault');
    await mkdir(nfc, { recursive: true });
    await mkdir(nfd, { recursive: true });
    const { deps, spawned } = desktop({ entries: installed });
    for (const input of [nfc, nfd, relative(process.cwd(), nfd)]) {
      expect((await run(['visualize', input], { desktop: deps })).code).toBe(EXIT_OK);
    }
    const directories = spawned.map(({ args }) => args[1] ?? '');
    expect(directories.map((path) => Buffer.from(path).toString('hex'))).toEqual(
      [resolve(nfc), resolve(nfd), resolve(nfd)].map((path) => Buffer.from(path).toString('hex')),
    );
    expect(directories[0]).not.toBe(directories[1]);
  });

  it('validates the directory before discovery', async () => {
    const { deps, spawned } = desktop({ entries: installed });
    const missing = join(parent, 'missing');
    expect(await run(['visualize', missing], { desktop: deps })).toEqual({
      code: EXIT_FAILURE,
      out: [],
      error: [`Error: cannot read directory ${missing} (not-found)`],
    });
    expect(spawned).toEqual([]);
  });

  it.each<[string, NonNullable<Scenario['exit']>, string]>([
    ['an early kill', { code: null, signal: 'SIGKILL' }, 'was terminated by SIGKILL'],
    ['an early exit', { code: 3, signal: null }, 'exited with code 3'],
    [
      'a spawn error',
      Object.assign(new Error('spawn EACCES'), { code: 'EACCES' }),
      'could not be started (EACCES)',
    ],
  ])('reports %s with exit 1 and the Finder hint', async (_case, exit, reason) => {
    const { deps } = desktop({ entries: installed, exit });
    expect(await run(['open', vault], { desktop: deps })).toEqual({
      code: EXIT_FAILURE,
      out: [],
      error: [
        `Error: Cannot start Synora Desktop: ${EXECUTABLE} ${reason}`,
        `If macOS blocked the app, open ${APP} once from Finder, then run this command again.`,
      ],
    });
  });

  it('treats an early exit 0 as a hand-off to the running app (AC-25.5)', async () => {
    const { deps } = desktop({ entries: installed, exit: { code: 0, signal: null } });
    expect((await run(['open', vault], { desktop: deps })).code).toBe(EXIT_OK);
  });
});

describe('synora open / visualize with the Linux deb (FR-29, D-118)', () => {
  const linux = { platform: 'linux', arch: 'x64' };

  it.each(
    (['x64', 'arm64'] as const).flatMap((arch) =>
      (
        [
          ['open', () => ['open'], () => []],
          ['open <dir>', (dir) => ['open', dir], (dir) => ['--dir', dir]],
          [
            'visualize <dir>',
            (dir) => ['visualize', dir],
            (dir) => ['--dir', dir, '--view', 'graph'],
          ],
        ] as Array<[string, (dir: string) => string[], (dir: string) => string[]]>
      ).map(([name, args, expected]) => [arch, name, args, expected] as const),
    ),
  )(
    'linux-%s: %s starts /opt/synora/synora-desktop detached without ELECTRON_RUN_AS_NODE (AC-29.3, D-119)',
    async (arch, _case, args, expected) => {
      const commands: string[] = [];
      const { deps, spawned } = desktop({
        platform: 'linux',
        arch,
        entries: debInstalled,
        files: debProtocol,
        env: { ELECTRON_RUN_AS_NODE: '1', DISPLAY: ':99' },
        run: (command, commandArgs) => {
          commands.push([command, ...commandArgs].join(' '));
          return { status: 1, stdout: '' };
        },
      });
      expect(await run(args(vault), { desktop: deps })).toEqual({
        code: EXIT_OK,
        out: [],
        error: [],
      });
      expect(spawned).toEqual([
        {
          command: DEB_EXECUTABLE,
          args: expected(vault),
          options: { detached: true, stdio: 'ignore', env: { DISPLAY: ':99' } },
        },
      ]);
      expect(commands).toEqual([]);
    },
  );

  it('treats an early exit 0 as a hand-off to the running app (AC-29.3)', async () => {
    const { deps, spawned } = desktop({
      ...linux,
      entries: debInstalled,
      files: debProtocol,
      exit: { code: 0, signal: null },
    });
    expect(await run(['visualize', vault], { desktop: deps })).toEqual({
      code: EXIT_OK,
      out: [],
      error: [],
    });
    expect(spawned).toHaveLength(1);
  });

  it.each<[string, NonNullable<Scenario['exit']>, string]>([
    ['an early exit', { code: 133, signal: null }, 'exited with code 133'],
    ['an early kill', { code: null, signal: 'SIGTRAP' }, 'was terminated by SIGTRAP'],
    [
      'a spawn error',
      Object.assign(new Error('spawn ENOENT'), { code: 'ENOENT' }),
      'could not be started (ENOENT)',
    ],
  ])(
    'reports %s with exit 1 and a Linux hint instead of the Finder hint',
    async (_case, exit, reason) => {
      const { deps } = desktop({ ...linux, entries: debInstalled, files: debProtocol, exit });
      expect(await run(['open', vault], { desktop: deps })).toEqual({
        code: EXIT_FAILURE,
        out: [],
        error: [
          `Error: Cannot start Synora Desktop: ${DEB_EXECUTABLE} ${reason}`,
          `Run ${DEB_EXECUTABLE} in a terminal to see why it does not start, then run this command again.`,
        ],
      });
    },
  );

  it('never starts or runs anything while deciding that the deb cannot be used', async () => {
    const commands: string[] = [];
    for (const files of [{}, { [PROTOCOL_FILE]: '{"protocol":0,"version":"0.1.9"}' }]) {
      const { deps, spawned } = desktop({
        ...linux,
        entries: debInstalled,
        files,
        env: { CI: '1' },
        run: (command, args) => {
          commands.push([command, ...args].join(' '));
          return { status: 0, stdout: '1\n' };
        },
      });
      expect((await run(['visualize', vault], { desktop: deps })).code).toBe(EXIT_UNAVAILABLE);
      expect(spawned).toEqual([]);
    }
    expect(commands).toEqual([]);
  });

  it('lets SYNORA_DESKTOP_PATH decide strictly over the installed deb', async () => {
    const missing = desktop({
      ...linux,
      entries: debInstalled,
      files: debProtocol,
      env: { SYNORA_DESKTOP_PATH: '/gone/synora-desktop' },
    });
    expect(await run(['open', vault], { desktop: missing.deps })).toEqual({
      code: EXIT_FAILURE,
      out: [],
      error: ['Error: SYNORA_DESKTOP_PATH points to nothing: /gone/synora-desktop'],
    });
    expect(missing.spawned).toEqual([]);

    const older = desktop({
      ...linux,
      entries: {
        ...debInstalled,
        '/srv/old': 'directory',
        '/srv/old/synora-desktop': 'executable',
      },
      files: {
        ...debProtocol,
        '/srv/old/resources/launch-protocol.json': '{"protocol":0,"version":"0.1.9"}',
      },
      env: { SYNORA_DESKTOP_PATH: '/srv/old', CI: '1' },
    });
    expect(await run(['open', vault], { desktop: older.deps })).toEqual({
      code: EXIT_UNAVAILABLE,
      out: [],
      error: [
        'Error: Synora Desktop is not available: SYNORA_DESKTOP_PATH points to /srv/old, which is too old for this CLI (version 0.1.9, launch protocol 0, required 1)',
        'Point SYNORA_DESKTOP_PATH to a Synora Desktop app with launch protocol 1 or later, or unset it to use the installed app.',
        ...footer('linux-x64'),
      ],
    });
    expect(older.spawned).toEqual([]);

    const custom = desktop({
      ...linux,
      entries: { ...debInstalled, '/home/me/bin/wrapper': 'executable' },
      files: debProtocol,
      env: { SYNORA_DESKTOP_PATH: '/home/me/bin/wrapper' },
    });
    expect((await run(['visualize', vault], { desktop: custom.deps })).code).toBe(EXIT_OK);
    expect(custom.spawned.map(({ command, args }) => [command, ...args])).toEqual([
      ['/home/me/bin/wrapper', '--dir', vault, '--view', 'graph'],
    ]);
  });

  it('adds no platform hint to a failed override launch where no Desktop build exists', async () => {
    const { deps } = desktop({
      platform: 'linux',
      arch: 'riscv64',
      entries: { '/home/me/bin/wrapper': 'executable' },
      env: { SYNORA_DESKTOP_PATH: '/home/me/bin/wrapper' },
      exit: { code: 3, signal: null },
    });
    expect(await run(['open', vault], { desktop: deps })).toEqual({
      code: EXIT_FAILURE,
      out: [],
      error: ['Error: Cannot start Synora Desktop: /home/me/bin/wrapper exited with code 3'],
    });
  });
});

describe('synora open with SYNORA_DESKTOP_PATH', () => {
  it('uses an executable on any platform', async () => {
    const { deps, spawned } = desktop({
      platform: 'linux',
      arch: 'x64',
      entries: { '/opt/synora': 'executable', ...installed },
      env: { SYNORA_DESKTOP_PATH: '/opt/synora' },
    });
    expect((await run(['visualize', vault], { desktop: deps })).code).toBe(EXIT_OK);
    expect(spawned.map(({ command }) => command)).toEqual(['/opt/synora']);
  });

  it('reports a path that points to nothing with exit 1', async () => {
    const { deps, spawned } = desktop({
      entries: installed,
      env: { SYNORA_DESKTOP_PATH: '/gone/synora.app' },
    });
    expect(await run(['open'], { desktop: deps })).toEqual({
      code: EXIT_FAILURE,
      out: [],
      error: ['Error: SYNORA_DESKTOP_PATH points to nothing: /gone/synora.app'],
    });
    expect(spawned).toEqual([]);
  });
});

describe('apps in /Applications and ~/Applications (CP-B decision: first compatible wins)', () => {
  const both = { [APP]: 'directory' as const, [HOME_APP]: 'directory' as const };

  it('launches the compatible ~/Applications app when the /Applications app is incompatible', async () => {
    const { deps, spawned } = desktop({
      entries: both,
      run: plutilByBundle({
        [APP]: { version: '0.1.1-beta', protocol: null },
        [HOME_APP]: { version: '0.2.0', protocol: '1' },
      }),
    });
    expect(await run(['open', vault], { desktop: deps })).toEqual({
      code: EXIT_OK,
      out: [],
      error: [],
    });
    expect(spawned.map(({ command, args }) => [command, ...args])).toEqual([
      [`${HOME_APP}/Contents/MacOS/synora`, '--dir', vault],
    ]);
  });

  it('launches the /Applications app when both are compatible', async () => {
    const { deps, spawned } = desktop({
      entries: both,
      run: plutilByBundle({
        [APP]: { version: '0.2.0', protocol: '1' },
        [HOME_APP]: { version: '0.2.0', protocol: '1' },
      }),
    });
    expect((await run(['open'], { desktop: deps })).code).toBe(EXIT_OK);
    expect(spawned.map(({ command }) => command)).toEqual([EXECUTABLE]);
  });

  it('exits 69 listing both apps when neither is compatible', async () => {
    const { deps, spawned } = desktop({
      entries: both,
      run: plutilByBundle({ [APP]: { version: '0.1.1-beta', protocol: null }, [HOME_APP]: null }),
    });
    expect(await run(['visualize', vault], { desktop: deps })).toEqual({
      code: EXIT_UNAVAILABLE,
      out: [],
      error: [
        'Error: Synora Desktop is not available: none of the installed apps can be used by this CLI (required launch protocol 1):',
        `  ${APP}: version 0.1.1-beta, launch protocol 0`,
        `  ${HOME_APP}: cannot be checked for compatibility (CFBundleShortVersionString cannot be read from ${HOME_APP}/Contents/Info.plist)`,
        `Install Synora Desktop ${VERSION} from the release page below and replace one of these apps with it (quit the old app first); this CLI leaves the existing installations untouched.`,
        ...footer('darwin-arm64'),
      ],
    });
    expect(spawned).toEqual([]);
  });
});

describe('SYNORA_DESKTOP_PATH diagnostics (CP-B decision)', () => {
  const custom = '/custom/synora.app';
  const bundle = {
    [custom]: 'directory' as const,
    [`${custom}/Contents/MacOS/synora`]: 'executable' as const,
    ...installed,
  };
  const advice =
    'Point SYNORA_DESKTOP_PATH to a Synora Desktop app with launch protocol 1 or later, or unset it to use the installed app.';

  it.each<[string, CommandRunner, string]>([
    [
      'an incompatible bundle',
      plutilByBundle({ [custom]: { version: '0.1.1-beta', protocol: null } }),
      `SYNORA_DESKTOP_PATH points to ${custom}, which is too old for this CLI (version 0.1.1-beta, launch protocol 0, required 1)`,
    ],
    [
      'an unreadable bundle',
      plutilByBundle({ [custom]: null, [APP]: { version: '0.2.0', protocol: '1' } }),
      `SYNORA_DESKTOP_PATH points to ${custom}, which cannot be checked for compatibility (CFBundleShortVersionString cannot be read from ${custom}/Contents/Info.plist)`,
    ],
  ])(
    'names the variable, the path and the reason for %s, even with a compatible installed app',
    async (_case, plist, reason) => {
      const { deps, spawned } = desktop({
        entries: bundle,
        env: { SYNORA_DESKTOP_PATH: custom },
        run: plist,
      });
      expect(await run(['open', vault], { desktop: deps })).toEqual({
        code: EXIT_UNAVAILABLE,
        out: [],
        error: [
          `Error: Synora Desktop is not available: ${reason}`,
          advice,
          ...footer('darwin-arm64'),
        ],
      });
      expect(spawned).toEqual([]);
    },
  );

  it.each<[string, Record<string, EntryKind>, string, string]>([
    ['missing', installed, '/gone/synora.app', 'points to nothing: /gone/synora.app'],
    [
      'not executable',
      { '/tmp/notes.txt': 'file', ...installed },
      '/tmp/notes.txt',
      'is not executable: /tmp/notes.txt',
    ],
    [
      'a bundle without its executable',
      { [custom]: 'directory', ...installed },
      custom,
      `does not contain the executable ${custom}/Contents/MacOS/synora`,
    ],
  ])(
    'keeps the exit-1 message for an override that is %s',
    async (_case, entries, path, reason) => {
      const { deps, spawned } = desktop({ entries, env: { SYNORA_DESKTOP_PATH: path } });
      expect(await run(['open', vault], { desktop: deps })).toEqual({
        code: EXIT_FAILURE,
        out: [],
        error: [`Error: SYNORA_DESKTOP_PATH ${reason}`],
      });
      expect(spawned).toEqual([]);
    },
  );

  it('launches an override executable without a protocol check', async () => {
    const commands: string[] = [];
    const { deps, spawned } = desktop({
      entries: { '/opt/synora': 'executable', ...installed },
      env: { SYNORA_DESKTOP_PATH: '/opt/synora' },
      run: (command, args) => {
        commands.push(command);
        return plutil(null, '0.1.1-beta')(command, args);
      },
    });
    expect((await run(['open', vault], { desktop: deps })).code).toBe(EXIT_OK);
    expect(spawned.map(({ command }) => command)).toEqual(['/opt/synora']);
    expect(commands).not.toContain('plutil');
  });
});

describe('development checkout (AC-24.1, AC-25.3)', () => {
  const prepare = vi.mocked(defaultViewerLauncher);

  it('hands over to the dev launcher, which keeps its Electron messages and exit 1', async () => {
    prepare.mockReturnValueOnce(() => Promise.reject(new Error(ELECTRON_MISSING)));
    const { deps, spawned } = desktop({ entries: { [DEV]: 'file', ...installed } });
    expect(await run(['open', vault], { desktop: deps })).toEqual({
      code: EXIT_FAILURE,
      out: [],
      error: [`Error: ${ELECTRON_MISSING}`],
    });
    expect(spawned).toEqual([]);
  });

  it('passes the view to the dev launcher for visualize and the child exit code through', async () => {
    const calls: unknown[][] = [];
    prepare.mockReturnValueOnce((...args) => {
      calls.push(args);
      return Promise.resolve(3);
    });
    prepare.mockReturnValueOnce((...args) => {
      calls.push(args);
      return Promise.resolve(0);
    });
    const { deps } = desktop({ entries: { [DEV]: 'file' } });
    expect((await run(['visualize', vault], { desktop: deps })).code).toBe(3);
    expect((await run(['open'], { desktop: deps })).code).toBe(EXIT_OK);
    expect(calls).toEqual([[vault, 'graph'], [null]]);
  });

  it('is skipped entirely when a launcher is injected', async () => {
    prepare.mockClear();
    const { deps, spawned } = desktop({ entries: { [DEV]: 'file', ...installed } });
    const inspect = vi.fn(deps.inspect);
    const calls: unknown[][] = [];
    const result = await run(['visualize', vault], {
      desktop: { ...deps, inspect },
      launchViewer: (...args) => {
        calls.push(args);
        return Promise.resolve(EXIT_OK);
      },
    });
    expect(result.code).toBe(EXIT_OK);
    expect(calls).toEqual([[vault, 'graph']]);
    expect(inspect).not.toHaveBeenCalled();
    expect(prepare).not.toHaveBeenCalled();
    expect(spawned).toEqual([]);
  });
});

function footer(platform: string): string[] {
  return [
    `  CLI version:  ${VERSION}`,
    `  Platform:     ${platform}`,
    `  Release:      https://github.com/AnnKuts/synora/releases/tag/v${VERSION}`,
    '  All releases: https://github.com/AnnKuts/synora/releases',
  ];
}

describe('Desktop unavailable (AC-26.1, AC-26.2, exit 69)', () => {
  it.each<[string, Scenario, string[]]>([
    [
      'missing',
      {},
      [
        `Error: Synora Desktop is not available: no installed app was found (searched: ${APP}, ${HOME}/Applications/synora.app)`,
        `Install Synora Desktop ${VERSION} from the release page below, or set SYNORA_DESKTOP_PATH to a Synora Desktop app or executable.`,
        ...footer('darwin-arm64'),
      ],
    ],
    [
      'unsupported (linux-riscv64; linux-x64 and linux-arm64 are supported rows since D-118 and D-119)',
      { platform: 'linux', arch: 'riscv64', entries: { ...installed, [OPT]: 'directory' } },
      [
        'Error: Synora Desktop is not available: there is no Synora Desktop build for linux-riscv64',
        'Set SYNORA_DESKTOP_PATH to a Synora Desktop app or executable to use one anyway.',
        ...footer('linux-riscv64'),
      ],
    ],
    [
      'missing on linux-arm64 (AC-29.1, D-119)',
      { platform: 'linux', arch: 'arm64', entries: installed },
      [
        `Error: Synora Desktop is not available: no installed app was found (searched: ${OPT})`,
        `Install Synora Desktop ${VERSION} from the release page below, or set SYNORA_DESKTOP_PATH to a Synora Desktop app or executable.`,
        ...footer('linux-arm64'),
      ],
    ],
    [
      'missing on linux-x64 (AC-29.1)',
      { platform: 'linux', arch: 'x64', entries: installed },
      [
        `Error: Synora Desktop is not available: no installed app was found (searched: ${OPT})`,
        `Install Synora Desktop ${VERSION} from the release page below, or set SYNORA_DESKTOP_PATH to a Synora Desktop app or executable.`,
        ...footer('linux-x64'),
      ],
    ],
    [
      'an installed deb with an older protocol (AC-29.2)',
      {
        platform: 'linux',
        arch: 'x64',
        entries: debInstalled,
        files: { [PROTOCOL_FILE]: '{"protocol":0,"version":"0.1.9"}' },
      },
      [
        `Error: Synora Desktop is not available: the app at ${OPT} (version 0.1.9) is too old for this CLI (launch protocol 0, required 1)`,
        `Install Synora Desktop ${VERSION} from the release page below and replace the app at ${OPT} with it (quit the old app first); this CLI leaves the existing installation untouched.`,
        ...footer('linux-x64'),
      ],
    ],
    [
      'an installed deb with a malformed protocol file (AC-29.2)',
      {
        platform: 'linux',
        arch: 'x64',
        entries: debInstalled,
        files: { [PROTOCOL_FILE]: '{"protocol":' },
      },
      [
        `Error: Synora Desktop is not available: the app at ${OPT} cannot be checked for compatibility (${PROTOCOL_FILE} is not valid JSON)`,
        `Install Synora Desktop ${VERSION} from the release page below and replace the app at ${OPT} with it (quit the old app first); this CLI leaves the existing installation untouched.`,
        ...footer('linux-x64'),
      ],
    ],
    [
      'unsupported x64 Node without Rosetta',
      { arch: 'x64', entries: installed },
      [
        'Error: Synora Desktop is not available: there is no Synora Desktop build for darwin-x64',
        'Set SYNORA_DESKTOP_PATH to a Synora Desktop app or executable to use one anyway.',
        ...footer('darwin-x64'),
      ],
    ],
    [
      'an installed 0.1.x app (protocol 0)',
      { entries: installed, run: plutil(null, '0.1.1-beta') },
      [
        `Error: Synora Desktop is not available: the app at ${APP} (version 0.1.1-beta) is too old for this CLI (launch protocol 0, required 1)`,
        `Install Synora Desktop ${VERSION} from the release page below and replace the app at ${APP} with it (quit the old app first); this CLI leaves the existing installation untouched.`,
        ...footer('darwin-arm64'),
      ],
    ],
    [
      'an unreadable plist',
      { entries: installed, run: () => ({ status: 1, stdout: '' }) },
      [
        `Error: Synora Desktop is not available: the app at ${APP} cannot be checked for compatibility (CFBundleShortVersionString cannot be read from ${APP}/Contents/Info.plist)`,
        `Install Synora Desktop ${VERSION} from the release page below and replace the app at ${APP} with it (quit the old app first); this CLI leaves the existing installation untouched.`,
        ...footer('darwin-arm64'),
      ],
    ],
  ])('%s: one diagnostic block, no network, no prompt', async (_case, scenario, lines) => {
    const fetch = vi.fn(() => Promise.reject(new Error('network used')));
    vi.stubGlobal('fetch', fetch);
    const read = vi.spyOn(process.stdin, 'read');
    const listen = vi.spyOn(process.stdin, 'on');
    for (const env of [{}, { CI: '1' }]) {
      const { deps, spawned } = desktop({ ...scenario, env });
      expect(await run(['open', vault], { desktop: deps })).toEqual({
        code: EXIT_UNAVAILABLE,
        out: [],
        error: lines,
      });
      expect(spawned).toEqual([]);
    }
    expect(fetch).not.toHaveBeenCalled();
    expect(read).not.toHaveBeenCalled();
    expect(listen).not.toHaveBeenCalled();
  });

  it('uses 69, distinct from the existing exit codes', () => {
    expect(EXIT_UNAVAILABLE).toBe(69);
    expect(new Set([EXIT_OK, EXIT_FAILURE, EXIT_USAGE, 130, EXIT_UNAVAILABLE]).size).toBe(5);
  });

  it('reads the CLI version from the package.json of the package (AC-26.3)', async () => {
    const manifest = JSON.parse(
      await readFile(join(import.meta.dirname, '..', '..', 'package.json'), 'utf8'),
    ) as {
      version: string;
    };
    expect(readCliVersion()).toBe(manifest.version);
    expect(readCliVersion(() => '{"version":"1.2.3"}')).toBe('1.2.3');
    expect(readCliVersion(() => 'not json')).toBe('unknown');
    expect(readCliVersion(() => '{}')).toBe('unknown');
    const { deps } = desktop({});
    const out: string[] = [];
    await runCli(['open'], { out: () => {}, error: (line) => out.push(line) }, { desktop: deps });
    expect(out).toContain(`  CLI version:  ${manifest.version}`);
    expect(out).toContain(
      `  Release:      https://github.com/AnnKuts/synora/releases/tag/v${manifest.version}`,
    );
  });

  it('documents Desktop discovery and exit 69 in the help', () => {
    expect(HELP).toContain('SYNORA_DESKTOP_PATH');
    expect(HELP).toContain('69 Synora Desktop not available');
    expect(HELP).toContain('in Graph View');
  });

  it('says what exit 0 of open and visualize means and what open without a directory does (CP-B)', () => {
    const text = HELP.replace(/\s+/g, ' ');
    expect(text).toContain(
      'open and visualize return once Synora Desktop has started or the request has been passed to the running Synora Desktop.',
    );
    expect(text).toContain(
      'Exit 0 does not mean the folder was opened: the app may ask about unsaved changes and reports problems in its own window.',
    );
    expect(text).toContain(
      'without a directory, show the welcome screen, or bring a running Synora Desktop to the front',
    );
    expect(text).toContain(
      'the first compatible app of /Applications/synora.app and ~/Applications/synora.app',
    );
    expect(text).toContain(
      '~/Applications/synora.app on macOS, or /opt/synora/synora-desktop on Linux.',
    );
    expect(text).not.toContain('returns once Synora Desktop has started.');
  });
});
