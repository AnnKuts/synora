import type { ChildProcess, SpawnOptions } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { EXIT_FAILURE, EXIT_OK, EXIT_USAGE, HELP, runCli } from '../../src/cli/cli.js';
import {
  createElectronLauncher,
  defaultViewerLauncher,
  ELECTRON_BINARY_UNAVAILABLE,
  ELECTRON_MISSING,
  resolveElectron,
  type ViewerLauncher,
} from '../../src/cli/visualize.js';

vi.mock('../../src/cli/visualize.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/cli/visualize.js')>();
  return { ...actual, defaultViewerLauncher: vi.fn(actual.defaultViewerLauncher) };
});

let parent: string;
let vault: string;
let file: string;

beforeAll(async () => {
  parent = await mkdtemp(join(tmpdir(), 'synora-visualize-'));
  vault = join(parent, 'my notes');
  file = join(parent, 'note.md');
  await mkdir(vault);
  await writeFile(join(vault, 'A.md'), 'To [[A]].');
  await writeFile(file, '');
});

afterAll(async () => {
  await rm(parent, { recursive: true, force: true });
});

function recordingLauncher(code = EXIT_OK) {
  const calls: Array<string | null> = [];
  const launchViewer: ViewerLauncher = (directory) => {
    calls.push(directory);
    return Promise.resolve(code);
  };
  return { calls, launchViewer };
}

async function run(launchViewer: ViewerLauncher, ...args: string[]) {
  const out: string[] = [];
  const error: string[] = [];
  const code = await runCli(
    args,
    { out: (line) => out.push(line), error: (line) => error.push(line) },
    { launchViewer },
  );
  return { code, out, error };
}

describe('synora visualize — default launcher', () => {
  const prepare = vi.mocked(defaultViewerLauncher);
  beforeEach(() => prepare.mockClear());

  it.each([
    ['a missing directory', join('missing', 'dir')],
    ['a file', 'note.md'],
  ])('does not prepare Electron for %s', async (_case, name) => {
    const out: string[] = [];
    const error: string[] = [];
    const code = await runCli(['visualize', join(parent, name)], {
      out: (line) => out.push(line),
      error: (line) => error.push(line),
    });
    expect(code).toBe(EXIT_FAILURE);
    expect(error[0]).toMatch(/^Error: cannot read directory /);
    expect(prepare).not.toHaveBeenCalled();
  });

  it('prepares Electron once the directory is valid in a development checkout (AC-24.1, D-108)', async () => {
    const { calls, launchViewer } = recordingLauncher();
    prepare.mockReturnValueOnce(launchViewer);
    const devMainScript = join(parent, 'dist', 'viewer', 'electron', 'main.cjs');
    const code = await runCli(
      ['visualize', vault],
      { out: () => {}, error: () => {} },
      {
        desktop: {
          env: {},
          devMainScript,
          inspect: (path) => (path === devMainScript ? 'file' : null),
          run: () => ({ status: 1, stdout: '' }),
        },
      },
    );
    expect(code).toBe(EXIT_OK);
    expect(prepare).toHaveBeenCalledTimes(1);
    expect(calls).toEqual([vault]);
  });

  it('does not use the default launcher when a launcher is injected', async () => {
    const { launchViewer } = recordingLauncher();
    await run(launchViewer, 'visualize', vault);
    expect(prepare).not.toHaveBeenCalled();
  });
});

describe('synora visualize — arguments', () => {
  it('forwards an absolute directory with spaces unchanged', async () => {
    const { calls, launchViewer } = recordingLauncher();
    expect(await run(launchViewer, 'visualize', vault)).toEqual({
      code: EXIT_OK,
      out: [],
      error: [],
    });
    expect(calls).toEqual([vault]);
  });

  it('resolves a relative directory against the working directory', async () => {
    const { calls, launchViewer } = recordingLauncher();
    expect((await run(launchViewer, 'visualize', relative(process.cwd(), vault))).code).toBe(
      EXIT_OK,
    );
    expect(calls).toEqual([vault]);
  });

  it('resolves "." to the working directory', async () => {
    const { calls, launchViewer } = recordingLauncher();
    await run(launchViewer, 'visualize', '.');
    expect(calls).toEqual([process.cwd()]);
  });

  it('returns the exit code of the viewer', async () => {
    const { launchViewer } = recordingLauncher(3);
    expect((await run(launchViewer, 'visualize', vault)).code).toBe(3);
  });

  it.each([
    [join('missing', 'dir'), 'not-found'],
    ['note.md', 'not-a-directory'],
  ])('rejects %s without launching the viewer', async (name, reason) => {
    const { calls, launchViewer } = recordingLauncher();
    const path = join(parent, name);
    expect(await run(launchViewer, 'visualize', path)).toEqual({
      code: EXIT_FAILURE,
      out: [],
      error: [`Error: cannot read directory ${path} (${reason})`],
    });
    expect(calls).toEqual([]);
  });

  it.each([
    [['visualize'], '"visualize" needs a directory'],
    [['visualize', 'dir', 'extra'], '"visualize" expects 0 argument(s) after the directory, got 1'],
  ])('reports a usage error for %j', async (args, message) => {
    const { calls, launchViewer } = recordingLauncher();
    expect(await run(launchViewer, ...args)).toEqual({
      code: EXIT_USAGE,
      out: [],
      error: [`Error: ${message}`, 'Run "synora --help" for usage.'],
    });
    expect(calls).toEqual([]);
  });

  it('reports a launcher failure as an error', async () => {
    const launchViewer: ViewerLauncher = () =>
      Promise.reject(new Error('Electron is not installed'));
    expect(await run(launchViewer, 'visualize', vault)).toEqual({
      code: EXIT_FAILURE,
      out: [],
      error: ['Error: Electron is not installed'],
    });
  });

  it('lists the command in the help', () => {
    expect(HELP).toContain('visualize <directory>');
  });
});

class FakeChild extends EventEmitter {
  readonly killed: NodeJS.Signals[] = [];
  kill(signal: NodeJS.Signals): boolean {
    this.killed.push(signal);
    return true;
  }
}

function fakeLauncher(overrides: { electronPath?: () => string; exists?: boolean } = {}) {
  const child = new FakeChild();
  const signals = new EventEmitter();
  const spawned: { command: string; args: string[]; options: SpawnOptions }[] = [];
  const launch = createElectronLauncher({
    electronPath: overrides.electronPath ?? (() => '/bin/electron'),
    mainScript: '/synora/dist/viewer/electron/main.cjs',
    exists: () => overrides.exists ?? true,
    env: { PATH: '/bin', ELECTRON_RUN_AS_NODE: '1' },
    signals: signals as unknown as Pick<NodeJS.Process, 'on' | 'off'>,
    spawn: (command, args, options) => {
      spawned.push({ command, args, options });
      return child as unknown as ChildProcess;
    },
  });
  return { child, signals, spawned, launch };
}

describe('createElectronLauncher', () => {
  it('starts the built main process with the directory and resolves with its exit code', async () => {
    const { child, spawned, launch } = fakeLauncher();
    const result = launch('/notes/my vault');
    child.emit('exit', 0, null);
    expect(await result).toBe(0);
    expect(spawned).toEqual([
      {
        command: '/bin/electron',
        args: ['/synora/dist/viewer/electron/main.cjs', '--dir', '/notes/my vault'],
        options: { stdio: 'inherit', env: { PATH: '/bin' } },
      },
    ]);
  });

  it('passes a non-zero exit code through and maps a signal exit to 128 + its number', async () => {
    const failing = fakeLauncher();
    const failed = failing.launch('/notes');
    failing.child.emit('exit', 2, null);
    expect(await failed).toBe(2);
    const killed = fakeLauncher();
    const result = killed.launch('/notes');
    killed.child.emit('exit', null, 'SIGKILL');
    expect(await result).toBe(137);
    const interrupted = fakeLauncher();
    const stopped = interrupted.launch('/notes');
    interrupted.child.emit('exit', null, 'SIGINT');
    expect(await stopped).toBe(130);
  });

  it('forwards SIGINT and SIGTERM to Electron until it exits', async () => {
    const { child, signals, launch } = fakeLauncher();
    const result = launch('/notes');
    signals.emit('SIGINT', 'SIGINT');
    signals.emit('SIGTERM', 'SIGTERM');
    expect(child.killed).toEqual(['SIGINT', 'SIGTERM']);
    child.emit('exit', 0, null);
    await result;
    expect(signals.listenerCount('SIGINT') + signals.listenerCount('SIGTERM')).toBe(0);
  });

  it('rejects when Electron cannot be started and removes its signal handlers', async () => {
    const { child, signals, launch } = fakeLauncher();
    const result = launch('/notes');
    child.emit('error', new Error('spawn EACCES'));
    await expect(result).rejects.toThrow('Cannot start Electron: spawn EACCES');
    expect(signals.listenerCount('SIGINT')).toBe(0);
  });

  it('rejects without spawning when Electron cannot be resolved', async () => {
    const { spawned, launch } = fakeLauncher({
      electronPath: () => {
        throw new Error(ELECTRON_MISSING);
      },
    });
    await expect(launch('/notes')).rejects.toThrow(ELECTRON_MISSING);
    expect(spawned).toEqual([]);
  });

  it('checks the build before resolving Electron, so no download starts without it', async () => {
    const electronPath = vi.fn(() => '/bin/electron');
    const { spawned, launch } = fakeLauncher({ exists: false, electronPath });
    await expect(launch('/notes')).rejects.toThrow('run "npm run build"');
    expect(electronPath).not.toHaveBeenCalled();
    expect(spawned).toEqual([]);
  });

  it('does not resolve Electron until a directory is launched', () => {
    const electronPath = vi.fn(() => '/bin/electron');
    fakeLauncher({ electronPath });
    expect(electronPath).not.toHaveBeenCalled();
  });
});

function fakeRequire(behaviour: { resolve?: () => string; load?: () => unknown }): NodeJS.Require {
  const load = vi.fn(behaviour.load ?? (() => '/bin/electron'));
  return Object.assign(load, {
    resolve: vi.fn(behaviour.resolve ?? (() => '/node_modules/electron/package.json')),
  }) as unknown as NodeJS.Require;
}

describe('resolveElectron', () => {
  it('returns the executable path exported by the electron package', () => {
    expect(resolveElectron(fakeRequire({}))).toBe('/bin/electron');
  });

  it('reports a missing package without loading it', () => {
    const load = fakeRequire({
      resolve: () => {
        throw Object.assign(new Error('Cannot find module'), { code: 'MODULE_NOT_FOUND' });
      },
    });
    expect(() => resolveElectron(load)).toThrow(ELECTRON_MISSING);
    expect(load).not.toHaveBeenCalled();
  });

  it('reports a binary that could not be downloaded separately from a missing package', () => {
    const load = fakeRequire({
      load: () => {
        throw new Error('Electron failed to install correctly.');
      },
    });
    expect(() => resolveElectron(load)).toThrow(ELECTRON_BINARY_UNAVAILABLE);
    expect(() => resolveElectron(fakeRequire({ load: () => ({}) }))).toThrow(
      ELECTRON_BINARY_UNAVAILABLE,
    );
  });

  it('gives an actionable instruction in both messages', () => {
    expect(ELECTRON_MISSING).toContain('npm ci');
    expect(ELECTRON_BINARY_UNAVAILABLE).toContain('npx install-electron');
    expect(ELECTRON_MISSING).not.toBe(ELECTRON_BINARY_UNAVAILABLE);
  });
});

describe('synora open', () => {
  it('opens the welcome screen without a directory', async () => {
    const { calls, launchViewer } = recordingLauncher();

    expect((await run(launchViewer, 'open')).code).toBe(EXIT_OK);
    expect(calls).toEqual([null]);
  });

  it('opens a vault given as an argument or with --dir, relative or absolute, with spaces and Unicode', async () => {
    const unicode = join(parent, 'нотатки é');
    await mkdir(unicode, { recursive: true });
    const { calls, launchViewer } = recordingLauncher();
    const cwd = vi.spyOn(process, 'cwd').mockReturnValue(vault);
    try {
      await run(launchViewer, 'open', '.');
      await run(launchViewer, 'open', '--dir', relative(vault, unicode));
    } finally {
      cwd.mockRestore();
    }
    await run(launchViewer, 'open', vault);

    expect(calls.map((path) => path?.normalize('NFC'))).toEqual(
      [vault, unicode, vault].map((path) => path.normalize('NFC')),
    );
  });

  it('refuses two directories, a missing directory and --dir outside "open", without launching', async () => {
    const { calls, launchViewer } = recordingLauncher();

    expect(await run(launchViewer, 'open', vault, vault)).toMatchObject({ code: EXIT_USAGE });
    expect(await run(launchViewer, 'open', '--dir', vault, vault)).toMatchObject({
      code: EXIT_USAGE,
    });
    expect(await run(launchViewer, 'open', join(parent, 'missing'))).toMatchObject({
      code: EXIT_FAILURE,
    });
    expect(await run(launchViewer, 'notes', '--dir', vault)).toMatchObject({ code: EXIT_USAGE });
    expect(calls).toEqual([]);
    expect(HELP).toContain('open [directory]');
  });

  it('starts Electron without --dir for the welcome screen', async () => {
    const spawned: string[][] = [];
    const launch = createElectronLauncher({
      electronPath: () => '/electron',
      mainScript: '/app/main.cjs',
      exists: () => true,
      signals: new EventEmitter() as unknown as Pick<NodeJS.Process, 'on' | 'off'>,
      spawn: (_command, args) => {
        spawned.push(args);
        const child = new EventEmitter() as ChildProcess;
        queueMicrotask(() => child.emit('exit', 0, null));
        return child;
      },
    });

    expect(await launch(null)).toBe(0);
    expect(await launch('/v')).toBe(0);
    expect(spawned).toEqual([['/app/main.cjs'], ['/app/main.cjs', '--dir', '/v']]);
  });
});

describe('empty path arguments', () => {
  it('are refused for open, --dir and the other commands, without launching or building', async () => {
    const { calls, launchViewer } = recordingLauncher();

    for (const args of [
      ['open', ''],
      ['open', '--dir', ''],
      ['visualize', ''],
      ['notes', ''],
      ['path', vault, '', 'A.md'],
    ]) {
      const result = await run(launchViewer, ...args);
      expect([args, result.code, result.error[0]]).toEqual([
        args,
        EXIT_USAGE,
        'Error: a directory or note argument must not be empty',
      ]);
    }
    expect(calls).toEqual([]);
    expect((await run(launchViewer, 'open', vault)).code).toBe(EXIT_OK);
  });
});
