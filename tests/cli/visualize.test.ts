import type { ChildProcess, SpawnOptions } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EXIT_FAILURE, EXIT_OK, EXIT_USAGE, HELP, runCli } from '../../src/cli/cli.js';
import { createElectronLauncher, type ViewerLauncher } from '../../src/cli/visualize.js';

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
  const calls: string[] = [];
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

function fakeLauncher(overrides: { electronPath?: string | null; exists?: boolean } = {}) {
  const child = new FakeChild();
  const signals = new EventEmitter();
  const spawned: { command: string; args: string[]; options: SpawnOptions }[] = [];
  const launch = createElectronLauncher({
    electronPath: overrides.electronPath === undefined ? '/bin/electron' : overrides.electronPath,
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

  it('passes a non-zero exit code through and maps a signal exit to 1', async () => {
    const failing = fakeLauncher();
    const failed = failing.launch('/notes');
    failing.child.emit('exit', 2, null);
    expect(await failed).toBe(2);
    const killed = fakeLauncher();
    const result = killed.launch('/notes');
    killed.child.emit('exit', null, 'SIGKILL');
    expect(await result).toBe(1);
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

  it('rejects without spawning when Electron is not installed', async () => {
    const { spawned, launch } = fakeLauncher({ electronPath: null });
    await expect(launch('/notes')).rejects.toThrow('Electron is not installed');
    expect(spawned).toEqual([]);
  });

  it('rejects without spawning when the desktop viewer is not built', async () => {
    const { spawned, launch } = fakeLauncher({ exists: false });
    await expect(launch('/notes')).rejects.toThrow('run "npm run build"');
    expect(spawned).toEqual([]);
  });
});
