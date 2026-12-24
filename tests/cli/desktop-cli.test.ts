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

interface Scenario {
  entries?: Record<string, EntryKind>;
  env?: NodeJS.ProcessEnv;
  platform?: string;
  arch?: string;
  run?: CommandRunner;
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
      'unsupported',
      { platform: 'linux', arch: 'x64', entries: installed },
      [
        'Error: Synora Desktop is not available: there is no Synora Desktop build for linux-x64',
        'Set SYNORA_DESKTOP_PATH to a Synora Desktop app or executable to use one anyway.',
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
});
