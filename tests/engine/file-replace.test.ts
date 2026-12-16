import { execFile } from 'node:child_process';
import {
  chmod,
  link,
  lstat,
  mkdtemp,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import fc from 'fast-check';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isTemporaryFile, ReplaceError, replaceFile } from '../../src/engine/file-replace.js';
import { runs } from '../support/property.js';
import { scaled } from '../support/timeouts.js';

const run = promisify(execFile);
const mac = process.platform === 'darwin';
const root = process.getuid?.() === 0;
const folders: string[] = [];

afterEach(async () => {
  vi.restoreAllMocks();
  for (const folder of folders.splice(0)) {
    if (mac) {
      await run('/usr/bin/chflags', ['-R', 'nouchg', folder]).catch(() => undefined);
    }
    await rm(folder, { recursive: true, force: true });
  }
});

async function folderWith(files: Record<string, string | Buffer>): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), 'synora-replace-'));
  folders.push(folder);
  for (const [name, content] of Object.entries(files)) {
    await writeFile(join(folder, name), content);
  }
  return folder;
}

async function names(folder: string): Promise<string[]> {
  return (await readdir(folder)).sort();
}

async function rejection(promise: Promise<unknown>): Promise<ReplaceError> {
  const error = await promise.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(ReplaceError);
  return error as ReplaceError;
}

describe('replaceFile writes a new copy and moves it over the original', () => {
  it('leaves exactly the new bytes, a new inode and no temporary file', async () => {
    const folder = await folderWith({ 'A.md': 'old', 'B.md': 'other' });
    const path = join(folder, 'A.md');
    const before = await stat(path);
    const bytes = Buffer.from('﻿# New\r\ntext 🙂\r\n');

    await replaceFile(path, bytes);

    expect(await readFile(path)).toEqual(bytes);
    expect((await stat(path)).ino).not.toBe(before.ino);
    expect(await names(folder)).toEqual(['A.md', 'B.md']);
  });

  it.each([0o600, 0o640, 0o644, 0o666, 0o604])('keeps permission bits %o', async (mode) => {
    const folder = await folderWith({ 'A.md': 'old' });
    const path = join(folder, 'A.md');
    await chmod(path, mode);

    await replaceFile(path, 'new');

    expect((await stat(path)).mode & 0o7777).toBe(mode);
    expect(await readFile(path, 'utf8')).toBe('new');
  });

  it.skipIf(!mac)(
    'keeps extended attributes such as Finder tags and the access control list',
    async () => {
      const folder = await folderWith({ 'A.md': 'old' });
      const path = join(folder, 'A.md');
      await run('/usr/bin/xattr', [
        '-w',
        'com.apple.metadata:_kMDItemUserTags',
        '("Red\n6")',
        path,
      ]);
      await run('/usr/bin/xattr', ['-w', 'user.synora.test', 'kept', path]);
      await run('/bin/chmod', ['+a', 'everyone allow read', path]);

      await replaceFile(path, 'new');

      const { stdout: tags } = await run('/usr/bin/xattr', [
        '-p',
        'com.apple.metadata:_kMDItemUserTags',
        path,
      ]);
      const { stdout: other } = await run('/usr/bin/xattr', ['-p', 'user.synora.test', path]);
      const { stdout: listing } = await run('/bin/ls', ['-le', path]);
      expect(tags).toBe('("Red\n6")\n');
      expect(other).toBe('kept\n');
      expect(listing.split('\n')[1]).toBe(' 0: group:everyone allow read');
      expect(await readFile(path, 'utf8')).toBe('new');
    },
  );
});

describe('replaceFile refuses files it cannot replace without losing something', () => {
  it('refuses a file with other hard links and changes neither name', async () => {
    const folder = await folderWith({ 'A.md': 'shared' });
    await link(join(folder, 'A.md'), join(folder, 'Other.md'));

    const error = await rejection(replaceFile(join(folder, 'A.md'), 'new'));

    expect([error.reason, error.path, error.name, error.message]).toEqual([
      'hard-linked',
      join(folder, 'A.md'),
      'ReplaceError',
      `Cannot replace ${join(folder, 'A.md')}: hard-linked`,
    ]);
    const [a, other] = await Promise.all([
      stat(join(folder, 'A.md')),
      stat(join(folder, 'Other.md')),
    ]);
    expect([a.ino === other.ino, a.nlink]).toEqual([true, 2]);
    expect(await readFile(join(folder, 'A.md'), 'utf8')).toBe('shared');
    expect(await names(folder)).toEqual(['A.md', 'Other.md']);
  });

  it.skipIf(root)(
    'refuses a file without write permission, as an in-place write would',
    async () => {
      const folder = await folderWith({ 'A.md': 'read only' });
      await chmod(join(folder, 'A.md'), 0o444);

      const code = await replaceFile(join(folder, 'A.md'), 'new').then(
        () => null,
        (caught: NodeJS.ErrnoException) => caught.code,
      );

      expect(code).toBe('EACCES');
      expect(await readFile(join(folder, 'A.md'), 'utf8')).toBe('read only');
      expect(await names(folder)).toEqual(['A.md']);
    },
  );

  it.skipIf(!mac || root)(
    'keeps a file protected against deletion and removes the temporary copy',
    async () => {
      const folder = await folderWith({ 'A.md': 'protected' });
      await run('/bin/chmod', ['+a', 'everyone deny delete', join(folder, 'A.md')]);

      const code = await replaceFile(join(folder, 'A.md'), 'new').then(
        () => null,
        (caught: NodeJS.ErrnoException) => caught.code,
      );

      expect(code).toBe('EACCES');
      expect(await readFile(join(folder, 'A.md'), 'utf8')).toBe('protected');
      expect(await names(folder)).toEqual(['A.md']);
      await run('/bin/chmod', ['-N', join(folder, 'A.md')]);
    },
  );

  it('refuses a symbolic link and leaves its target alone', async () => {
    const folder = await folderWith({ 'Target.md': 'target' });
    await symlink(join(folder, 'Target.md'), join(folder, 'A.md'));

    const error = await rejection(replaceFile(join(folder, 'A.md'), 'new'));

    expect(error.reason).toBe('not-a-file');
    expect(await readFile(join(folder, 'Target.md'), 'utf8')).toBe('target');
    expect((await lstat(join(folder, 'A.md'))).isSymbolicLink()).toBe(true);
  });

  it('refuses a file of another user, whose owner the replacement would change', async () => {
    const folder = await folderWith({ 'A.md': 'theirs' });
    const owner = (await stat(join(folder, 'A.md'))).uid;
    vi.spyOn(process, 'getuid').mockReturnValue(owner + 1);

    const error = await rejection(replaceFile(join(folder, 'A.md'), 'new'));

    expect(error.reason).toBe('other-owner');
    expect(await readFile(join(folder, 'A.md'), 'utf8')).toBe('theirs');
    expect(await names(folder)).toEqual(['A.md']);
  });

  it('keeps a file whose content the caller no longer recognises', async () => {
    const folder = await folderWith({ 'A.md': 'edited elsewhere' });
    const seen: string[] = [];

    const error = await rejection(
      replaceFile(join(folder, 'A.md'), 'mine', {
        unchanged: (current) => {
          seen.push(current.toString('utf8'));
          return false;
        },
      }),
    );

    expect([error.reason, seen]).toEqual(['changed', ['edited elsewhere']]);
    expect(await readFile(join(folder, 'A.md'), 'utf8')).toBe('edited elsewhere');
    expect(await names(folder)).toEqual(['A.md']);
  });

  it('keeps a file that another program moved into place after the check', async () => {
    const folder = await folderWith({ 'A.md': 'original', 'Elsewhere.md': 'moved in' });

    const error = await rejection(
      replaceFile(join(folder, 'A.md'), 'mine', {
        unchanged: async () => {
          await rename(join(folder, 'Elsewhere.md'), join(folder, 'A.md'));
          return true;
        },
      }),
    );

    expect(error.reason).toBe('changed');
    expect(await readFile(join(folder, 'A.md'), 'utf8')).toBe('moved in');
    expect(await names(folder)).toEqual(['A.md']);
  });

  it.skipIf(!mac || root)('keeps an immutable file and removes the temporary copy', async () => {
    const folder = await folderWith({ 'A.md': 'locked' });
    await run('/usr/bin/chflags', ['uchg', join(folder, 'A.md')]);

    const error = await replaceFile(join(folder, 'A.md'), 'new').then(
      () => null,
      (caught: NodeJS.ErrnoException) => caught.code,
    );

    expect(error).toBe('EPERM');
    expect(await readFile(join(folder, 'A.md'), 'utf8')).toBe('locked');
    expect(await names(folder)).toEqual(['A.md']);
  });
});

describe('temporary file names', () => {
  it.each([
    ['.A.md.0123456789ab.synora-tmp', true],
    ['A.md.synora-tmp', false],
    ['.A.md', false],
    ['.synora-tmp.md', false],
  ])('%s is a temporary file: %s', (name, expected) => {
    expect(isTemporaryFile(name)).toBe(expected);
  });
});

describe('replaceFile on generated contents', () => {
  it(
    'stores every byte sequence exactly and keeps the permission bits',
    async () => {
      const folder = await folderWith({ 'A.md': 'start' });
      const path = join(folder, 'A.md');
      await chmod(path, 0o640);
      await fc.assert(
        fc.asyncProperty(fc.uint8Array({ maxLength: 4096, size: 'max' }), async (bytes) => {
          await replaceFile(path, Buffer.from(bytes));
          expect(await readFile(path)).toEqual(Buffer.from(bytes));
          expect((await stat(path)).mode & 0o7777).toBe(0o640);
          expect(await names(folder)).toEqual(['A.md']);
        }),
        runs(1214, 40),
      );
    },
    scaled(60_000),
  );
});
