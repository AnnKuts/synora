import { type ChildProcess, spawn as nodeSpawn, type SpawnOptions } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export type ViewerLauncher = (directory: string) => Promise<number>;

export type DirectoryProblem = 'not-found' | 'not-a-directory';

export function checkDirectory(directory: string): DirectoryProblem | null {
  try {
    return statSync(directory).isDirectory() ? null : 'not-a-directory';
  } catch {
    return 'not-found';
  }
}

export interface ElectronLauncherOptions {
  electronPath: string | null;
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
  return (directory) =>
    new Promise((resolvePromise, reject) => {
      if (options.electronPath === null) {
        reject(new Error('Electron is not installed; run "npm install" in the Synora repository'));
        return;
      }
      if (!exists(options.mainScript)) {
        reject(
          new Error(
            `Desktop viewer is not built (${options.mainScript} is missing); run "npm run build"`,
          ),
        );
        return;
      }
      const env = { ...(options.env ?? process.env) };
      delete env['ELECTRON_RUN_AS_NODE'];
      const child = spawn(options.electronPath, [options.mainScript, '--dir', directory], {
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
      child.once('exit', (code) => {
        cleanUp();
        resolvePromise(code ?? 1);
      });
    });
}

function installedElectron(): string | null {
  try {
    const path: unknown = createRequire(import.meta.url)('electron');
    return typeof path === 'string' ? path : null;
  } catch {
    return null;
  }
}

export function defaultViewerLauncher(): ViewerLauncher {
  const here = dirname(fileURLToPath(import.meta.url));
  return createElectronLauncher({
    electronPath: installedElectron(),
    mainScript: resolve(join(here, '..', 'viewer', 'electron', 'main.cjs')),
  });
}
