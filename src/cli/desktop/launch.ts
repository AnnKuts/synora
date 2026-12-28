import {
  type ChildProcess,
  spawn as nodeSpawn,
  spawnSync,
  type SpawnOptions,
} from 'node:child_process';
import { accessSync, closeSync, constants, fstatSync, openSync, readSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import type { DesktopLocation, DiscoveryDependencies, EntryKind } from './discover.js';
import type { CommandRunner, FileReader } from './platform.js';

export type LaunchView = 'graph';

export interface DesktopRequest {
  directory: string | null;
  view: LaunchView | null;
}

export const EARLY_EXIT_WINDOW_MS = 1500;

export type LaunchResult = { started: true } | { started: false; reason: string };

export interface LaunchDependencies {
  env: NodeJS.ProcessEnv;
  spawn: (command: string, args: string[], options: SpawnOptions) => ChildProcess;
  wait: (milliseconds: number, done: () => void) => () => void;
}

export type DesktopDependencies = DiscoveryDependencies & LaunchDependencies;

export function desktopArguments(location: DesktopLocation, request: DesktopRequest): string[] {
  return [
    ...location.leadingArgs,
    ...(request.directory === null ? [] : ['--dir', request.directory]),
    ...(request.view === null ? [] : ['--view', request.view]),
  ];
}

function errorReason(error: unknown): string {
  const { code, message } = error as NodeJS.ErrnoException;
  return `could not be started (${typeof code === 'string' ? code : String(message)})`;
}

function exitReason(code: number | null, signal: NodeJS.Signals | null): string {
  return signal === null ? `exited with code ${code ?? 'unknown'}` : `was terminated by ${signal}`;
}

export function launchDetached(
  location: DesktopLocation,
  request: DesktopRequest,
  deps: LaunchDependencies,
): Promise<LaunchResult> {
  return new Promise((resolvePromise) => {
    const env = { ...deps.env };
    delete env['ELECTRON_RUN_AS_NODE'];
    let child: ChildProcess;
    try {
      child = deps.spawn(location.executable, desktopArguments(location, request), {
        detached: true,
        stdio: 'ignore',
        env,
      });
    } catch (error) {
      resolvePromise({ started: false, reason: errorReason(error) });
      return;
    }
    let settled = false;
    const cancel = deps.wait(EARLY_EXIT_WINDOW_MS, () => {
      if (settled) return;
      settled = true;
      child.unref();
      resolvePromise({ started: true });
    });
    const finish = (result: LaunchResult): void => {
      if (settled) return;
      settled = true;
      cancel();
      resolvePromise(result);
    };
    child.on('error', (error) => finish({ started: false, reason: errorReason(error) }));
    child.once('exit', (code, signal) =>
      finish(code === 0 ? { started: true } : { started: false, reason: exitReason(code, signal) }),
    );
  });
}

function inspectPath(path: string): EntryKind | null {
  try {
    if (statSync(path).isDirectory()) return 'directory';
  } catch {
    return null;
  }
  try {
    accessSync(path, constants.X_OK);
    return 'executable';
  } catch {
    return 'file';
  }
}

function errorCode(error: unknown): string {
  const { code } = error as NodeJS.ErrnoException;
  return typeof code === 'string' ? code : 'unknown error';
}

const UTF8 = new TextDecoder('utf-8', { fatal: true });

export const readBoundedFile: FileReader = (path, maxBytes) => {
  try {
    if (!statSync(path).isFile()) return { ok: false, reason: 'is not a regular file' };
  } catch (error) {
    return { ok: false, reason: `cannot be read (${errorCode(error)})` };
  }
  let descriptor: number;
  try {
    descriptor = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK);
  } catch (error) {
    return { ok: false, reason: `cannot be read (${errorCode(error)})` };
  }
  try {
    if (!fstatSync(descriptor).isFile()) return { ok: false, reason: 'is not a regular file' };
    const buffer = Buffer.alloc(maxBytes + 1);
    let length = 0;
    while (length < buffer.length) {
      const count = readSync(descriptor, buffer, length, buffer.length - length, null);
      if (count === 0) break;
      length += count;
    }
    if (length > maxBytes) return { ok: false, reason: `is larger than ${maxBytes} bytes` };
    try {
      return { ok: true, text: UTF8.decode(buffer.subarray(0, length)) };
    } catch {
      return { ok: false, reason: 'is not UTF-8 text' };
    }
  } catch (error) {
    return { ok: false, reason: `cannot be read (${errorCode(error)})` };
  } finally {
    closeSync(descriptor);
  }
};

const runCommand: CommandRunner = (command, args) => {
  const result = spawnSync(command, args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    timeout: 5000,
  });
  return { status: result.status, stdout: result.stdout ?? '' };
};

export function systemDesktop(devMainScript: string): DesktopDependencies {
  return {
    env: process.env,
    platform: process.platform,
    arch: process.arch,
    homedir: homedir(),
    devMainScript,
    inspect: inspectPath,
    run: runCommand,
    readFile: readBoundedFile,
    spawn: nodeSpawn,
    wait: (milliseconds, done) => {
      const timer = setTimeout(done, milliseconds);
      return () => clearTimeout(timer);
    },
  };
}
