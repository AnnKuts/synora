import type { ChildProcess, SpawnOptions } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { DesktopLocation } from '../../src/cli/desktop/discover.js';
import {
  type DesktopRequest,
  desktopArguments,
  EARLY_EXIT_WINDOW_MS,
  launchDetached,
  type LaunchDependencies,
  systemDesktop,
  type LaunchResult,
} from '../../src/cli/desktop/launch.js';

const app: DesktopLocation = {
  kind: 'installed',
  path: '/Applications/synora.app',
  executable: '/Applications/synora.app/Contents/MacOS/synora',
  leadingArgs: [],
  version: '0.2.0',
  protocol: 1,
};

class FakeChild extends EventEmitter {
  unrefCalls = 0;
  unref(): void {
    this.unrefCalls += 1;
  }
}

function fakeClock() {
  const timers: Array<{ at: number; done: () => void; cancelled: boolean }> = [];
  let now = 0;
  const wait: LaunchDependencies['wait'] = (milliseconds, done) => {
    const timer = { at: now + milliseconds, done, cancelled: false };
    timers.push(timer);
    return () => {
      timer.cancelled = true;
    };
  };
  const advance = (milliseconds: number): void => {
    now += milliseconds;
    for (const timer of timers) {
      if (!timer.cancelled && timer.at <= now) {
        timer.cancelled = true;
        timer.done();
      }
    }
  };
  return { wait, advance, pending: () => timers.filter((timer) => !timer.cancelled).length };
}

function setup(spawnError?: Error) {
  const child = new FakeChild();
  const clock = fakeClock();
  const spawned: Array<{ command: string; args: string[]; options: SpawnOptions }> = [];
  const deps: LaunchDependencies = {
    env: { PATH: '/bin', ELECTRON_RUN_AS_NODE: '1', HOME: '/Users/me' },
    wait: clock.wait,
    spawn: (command, args, options) => {
      spawned.push({ command, args, options });
      if (spawnError !== undefined) throw spawnError;
      return child as unknown as ChildProcess;
    },
  };
  let result: LaunchResult | undefined;
  const start = (request: DesktopRequest = { directory: '/v', view: null }) => {
    const promise = launchDetached(app, request, deps).then((value) => {
      result = value;
      return value;
    });
    return promise;
  };
  return { child, clock, spawned, start, settled: () => result };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

describe('desktopArguments (AC-25.1, AC-25.2)', () => {
  const nfc = '/Users/me/Café notes';
  const nfd = '/Users/me/Café notes';

  it.each<[string, { directory: string | null; view: 'graph' | null }, string[]]>([
    ['open', { directory: null, view: null }, []],
    [
      'open <dir>',
      { directory: '/Users/me/my notes', view: null },
      ['--dir', '/Users/me/my notes'],
    ],
    [
      'visualize <dir>',
      { directory: '/Users/me/my notes', view: 'graph' },
      ['--dir', '/Users/me/my notes', '--view', 'graph'],
    ],
    ['NFC path', { directory: nfc, view: null }, ['--dir', nfc]],
    ['NFD path', { directory: nfd, view: 'graph' }, ['--dir', nfd, '--view', 'graph']],
  ])('%s', (_case, request, expected) => {
    expect(desktopArguments(app, request)).toEqual(expected);
  });

  it('keeps NFC and NFD paths byte for byte and puts leading arguments first', () => {
    const [, nfdArgument] = desktopArguments(app, { directory: nfd, view: null });
    expect(Buffer.from(nfdArgument ?? '')).toEqual(Buffer.from(nfd));
    expect(nfdArgument).not.toBe(nfc);
    expect(
      desktopArguments({ ...app, leadingArgs: ['/main.cjs'] }, { directory: '/v', view: null }),
    ).toEqual(['/main.cjs', '--dir', '/v']);
  });
});

describe('launchDetached (AC-25.4)', () => {
  it('starts the executable detached, without stdio and without ELECTRON_RUN_AS_NODE', async () => {
    const { spawned, start, clock } = setup();
    const promise = start({ directory: '/my vault', view: 'graph' });
    clock.advance(EARLY_EXIT_WINDOW_MS);
    await promise;
    expect(spawned).toEqual([
      {
        command: app.executable,
        args: ['--dir', '/my vault', '--view', 'graph'],
        options: { detached: true, stdio: 'ignore', env: { PATH: '/bin', HOME: '/Users/me' } },
      },
    ]);
  });

  it('waits 1.5 s, then unrefs a running app and reports success', async () => {
    const { child, clock, start, settled } = setup();
    const promise = start();
    clock.advance(EARLY_EXIT_WINDOW_MS - 1);
    await flush();
    expect(settled()).toBeUndefined();
    expect(child.unrefCalls).toBe(0);
    clock.advance(1);
    expect(await promise).toEqual({ started: true });
    expect(child.unrefCalls).toBe(1);
    child.emit('exit', 1, null);
    child.emit('error', new Error('late'));
    expect(settled()).toEqual({ started: true });
  });

  it.each<[string, (child: FakeChild) => void, LaunchResult]>([
    [
      'an early non-zero exit',
      (child) => child.emit('exit', 1, null),
      { started: false, reason: 'exited with code 1' },
    ],
    [
      'an early kill by a signal (Gatekeeper)',
      (child) => child.emit('exit', null, 'SIGKILL'),
      { started: false, reason: 'was terminated by SIGKILL' },
    ],
    [
      'a spawn error with a code',
      (child) =>
        child.emit('error', Object.assign(new Error('spawn x EACCES'), { code: 'EACCES' })),
      { started: false, reason: 'could not be started (EACCES)' },
    ],
    [
      'a spawn error without a code',
      (child) => child.emit('error', new Error('boom')),
      { started: false, reason: 'could not be started (boom)' },
    ],
    [
      'an early exit 0 (request handed to the running app)',
      (child) => child.emit('exit', 0, null),
      { started: true },
    ],
  ])('reports %s within the window and cancels the timer', async (_case, act, expected) => {
    const { child, clock, start } = setup();
    const promise = start();
    clock.advance(EARLY_EXIT_WINDOW_MS - 1);
    act(child);
    expect(await promise).toEqual(expected);
    expect(clock.pending()).toBe(0);
    expect(child.unrefCalls).toBe(0);
  });

  it('reports a synchronous spawn failure', async () => {
    const { start, clock } = setup(
      Object.assign(new Error('bad'), { code: 'ERR_INVALID_ARG_TYPE' }),
    );
    expect(await start()).toEqual({
      started: false,
      reason: 'could not be started (ERR_INVALID_ARG_TYPE)',
    });
    expect(clock.pending()).toBe(0);
  });
});

describe('systemDesktop', () => {
  it('uses the real process boundaries', async () => {
    const root = await mkdtemp(join(tmpdir(), 'synora-system-'));
    try {
      const executable = join(root, 'run me');
      const plain = join(root, 'notes.txt');
      await writeFile(executable, '#!/bin/sh\n');
      await chmod(executable, 0o755);
      await writeFile(plain, '');
      const system = systemDesktop('/dev/main.cjs');
      expect(system).toMatchObject({
        env: process.env,
        platform: process.platform,
        arch: process.arch,
        devMainScript: '/dev/main.cjs',
      });
      expect([root, executable, plain, join(root, 'missing')].map(system.inspect)).toEqual([
        'directory',
        'executable',
        'file',
        null,
      ]);
      expect(system.run(process.execPath, ['-e', 'process.stdout.write("1\\n")'])).toEqual({
        status: 0,
        stdout: '1\n',
      });
      expect(system.run(process.execPath, ['-e', 'process.exit(4)'])).toEqual({
        status: 4,
        stdout: '',
      });
      expect(system.run(join(root, 'missing'), [])).toEqual({ status: null, stdout: '' });
      const fired: string[] = [];
      const cancel = system.wait(1, () => fired.push('cancelled'));
      cancel();
      await new Promise<void>((resolve) => system.wait(1, resolve));
      expect(fired).toEqual([]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('discards the error output of a probe command, however large it is', () => {
    const system = systemDesktop('/dev/main.cjs');
    expect(
      system.run(process.execPath, [
        '-e',
        'process.stderr.write("x".repeat(2000000)); process.stdout.write("1\\n")',
      ]),
    ).toEqual({ status: 0, stdout: '1\n' });
  });
});
