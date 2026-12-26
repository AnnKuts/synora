import { type ChildProcess, spawn as nodeSpawn, type SpawnOptions } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { constants } from 'node:os';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export type ViewerLauncher = (directory: string | null, view?: 'graph') => Promise<number>;

export type DirectoryProblem = 'not-found' | 'not-a-directory';

export function checkDirectory(directory: string): DirectoryProblem | null {
  try {
    return statSync(directory).isDirectory() ? null : 'not-a-directory';
  } catch {
    return 'not-found';
  }
}

export interface ElectronLauncherOptions {
  electronPath: () => string;
  mainScript: string;
  spawn?: (command: string, args: string[], options: SpawnOptions) => ChildProcess;
  exists?: (path: string) => boolean;
  signals?: Pick<NodeJS.Process, 'on' | 'off'>;
  env?: NodeJS.ProcessEnv;
}

const FORWARDED_SIGNALS = ['SIGINT', 'SIGTERM'] as const;

export function createElectronLauncher(options: ElectronLauncherOptions): ViewerLauncher {
  const spawn = options.spawn ?? nodeSpawn;
  const exists = options.exists ?? existsSync;
  const signals = options.signals ?? process;
  return (directory, view) =>
    new Promise((resolvePromise, reject) => {
      if (!exists(options.mainScript)) {
        reject(
          new Error(
            `Desktop viewer is not built (${options.mainScript} is missing); run "npm run build" in the synora repository`,
          ),
        );
        return;
      }
      let electronPath: string;
      try {
        electronPath = options.electronPath();
      } catch (error) {
        reject(error);
        return;
      }
      const env = { ...(options.env ?? process.env) };
      delete env['ELECTRON_RUN_AS_NODE'];
      const args = [
        options.mainScript,
        ...(directory === null ? [] : ['--dir', directory]),
        ...(view === undefined ? [] : ['--view', view]),
      ];
      const child = spawn(electronPath, args, {
        stdio: 'inherit',
        env,
      });
      const forward = (signal: NodeJS.Signals): void => {
        child.kill(signal);
      };
      FORWARDED_SIGNALS.forEach((signal) => signals.on(signal, forward));
      const cleanUp = (): void => {
        FORWARDED_SIGNALS.forEach((signal) => signals.off(signal, forward));
      };
      child.once('error', (error) => {
        cleanUp();
        reject(new Error(`Cannot start Electron: ${error.message}`));
      });
      child.once('exit', (code, signal) => {
        cleanUp();
        resolvePromise(code ?? (signal === null ? 1 : 128 + constants.signals[signal]));
      });
    });
}

export const ELECTRON_MISSING =
  'Electron is not installed (the "electron" package is missing); run "npm ci" in the synora repository with Node.js >= 22.12';
export const ELECTRON_BINARY_UNAVAILABLE =
  'Electron binary is missing and could not be downloaded; check the network connection, then run "npx install-electron" in the synora repository';

export function resolveElectron(load: NodeJS.Require = createRequire(import.meta.url)): string {
  try {
    load.resolve('electron/package.json');
  } catch {
    throw new Error(ELECTRON_MISSING);
  }
  let path: unknown;
  try {
    path = load('electron');
  } catch {
    throw new Error(ELECTRON_BINARY_UNAVAILABLE);
  }
  if (typeof path !== 'string') {
    throw new Error(ELECTRON_BINARY_UNAVAILABLE);
  }
  return path;
}

export function viewerMainScript(): string {
  return resolve(
    join(dirname(fileURLToPath(import.meta.url)), '..', 'viewer', 'electron', 'main.cjs'),
  );
}

export function defaultViewerLauncher(): ViewerLauncher {
  return createElectronLauncher({
    electronPath: () => resolveElectron(),
    mainScript: viewerMainScript(),
  });
}
