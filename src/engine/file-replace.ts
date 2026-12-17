import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import {
  access,
  chmod,
  copyFile,
  constants,
  lstat,
  open,
  readFile,
  rename,
  unlink,
} from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { promisify } from 'node:util';

export type ReplaceErrorReason = 'not-a-file' | 'hard-linked' | 'other-owner' | 'changed';

export class ReplaceError extends Error {
  readonly path: string;
  readonly reason: ReplaceErrorReason;

  constructor(path: string, reason: ReplaceErrorReason) {
    super(`Cannot replace ${path}: ${reason}`);
    this.name = 'ReplaceError';
    this.path = path;
    this.reason = reason;
  }
}

export interface ReplaceOptions {
  unchanged?: (current: Buffer) => boolean | Promise<boolean>;
}

const TEMPORARY_SUFFIX = '.synora-tmp';
const PARKED_SUFFIX = '.synora-rename';
const LEFTOVER = /^\.(.+)\.[0-9a-f]{12}\.synora-(tmp|rename)$/;

export type LeftoverKind = 'save' | 'rename';

export function leftoverOf(name: string): { original: string; kind: LeftoverKind } | null {
  const match = LEFTOVER.exec(name);
  if (match === null || match[1] === undefined) {
    return null;
  }
  return { original: match[1], kind: match[2] === 'tmp' ? 'save' : 'rename' };
}

export function parkingName(name: string): string {
  return `.${name}.${randomBytes(6).toString('hex')}${PARKED_SUFFIX}`;
}
const run = promisify(execFile);

export function isTemporaryFile(name: string): boolean {
  return name.startsWith('.') && name.endsWith(TEMPORARY_SUFFIX);
}

export function temporaryPath(path: string): string {
  return join(
    dirname(path),
    `.${basename(path)}.${randomBytes(6).toString('hex')}${TEMPORARY_SUFFIX}`,
  );
}

async function copyWithMetadata(from: string, to: string): Promise<void> {
  if (process.platform === 'darwin') {
    await run('/bin/cp', ['-p', '-n', from, to]);
    await lstat(to);
  } else {
    await copyFile(from, to, constants.COPYFILE_EXCL);
  }
  await chmod(to, 0o600);
}

async function removeTemporary(path: string): Promise<void> {
  try {
    await unlink(path);
  } catch {
    if (process.platform === 'darwin') {
      await run('/bin/chmod', ['-N', path]).catch(() => undefined);
      await unlink(path).catch(() => undefined);
    }
  }
}

async function absent(path: string): Promise<boolean> {
  return lstat(path).then(
    () => false,
    (error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') {
        return true;
      }
      throw error;
    },
  );
}

export async function syncDirectory(path: string): Promise<void> {
  const handle = await open(path, 'r').catch(() => null);
  if (handle === null) {
    return;
  }
  try {
    await handle.sync();
  } catch {
    return;
  } finally {
    await handle.close().catch(() => undefined);
  }
}

async function checkReplaceable(path: string) {
  const stats = await lstat(path);
  if (!stats.isFile()) {
    throw new ReplaceError(path, 'not-a-file');
  }
  if (stats.nlink > 1) {
    throw new ReplaceError(path, 'hard-linked');
  }
  const uid = process.getuid?.();
  if (uid !== undefined && uid !== 0 && stats.uid !== uid) {
    throw new ReplaceError(path, 'other-owner');
  }
  await access(path, constants.W_OK);
  return stats;
}

export async function replaceFile(
  path: string,
  content: string | Buffer,
  options: ReplaceOptions = {},
): Promise<void> {
  const before = await checkReplaceable(path);
  const temporary = temporaryPath(path);
  if (!(await absent(temporary))) {
    throw new ReplaceError(temporary, 'changed');
  }
  let created = true;
  try {
    await copyWithMetadata(path, temporary);
    const handle = await open(temporary, 'r+');
    try {
      await handle.truncate(0);
      await handle.writeFile(content);
      await handle.chmod(before.mode & 0o7777);
      await handle.sync();
    } finally {
      await handle.close();
    }
    if (options.unchanged !== undefined && !(await options.unchanged(await readFile(path)))) {
      throw new ReplaceError(path, 'changed');
    }
    const current = await checkReplaceable(path);
    if (current.ino !== before.ino || current.dev !== before.dev) {
      throw new ReplaceError(path, 'changed');
    }
    await rename(temporary, path);
    created = false;
  } finally {
    if (created) {
      await removeTemporary(temporary);
    }
  }
  await syncDirectory(dirname(path));
}
