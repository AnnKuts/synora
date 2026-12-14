import { chmod, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const probe = vi.hoisted(() => ({
  opened: 0,
  closed: 0,
  failWrite: false,
  failSync: false,
  lstatError: '' as string,
  spawned: [] as string[],
}));

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  return {
    ...actual,
    lstat: async (...args: Parameters<typeof actual.lstat>) => {
      if (probe.lstatError !== '' && String(args[0]).endsWith('.synora-tmp')) {
        throw Object.assign(new Error(`${probe.lstatError}: injected`), { code: probe.lstatError });
      }
      return actual.lstat(...args);
    },
    open: async (...args: Parameters<typeof actual.open>) => {
      const handle = await actual.open(...args);
      probe.opened += 1;
      return new Proxy(handle, {
        get(target, property) {
          if (property === 'close') {
            return async () => {
              probe.closed += 1;
              return target.close();
            };
          }
          if (property === 'writeFile' && probe.failWrite) {
            return async () => {
              throw Object.assign(new Error('EIO: injected'), { code: 'EIO' });
            };
          }
          if (property === 'sync' && probe.failSync) {
            return async () => {
              throw Object.assign(new Error('EIO: injected'), { code: 'EIO' });
            };
          }
          const value = Reflect.get(target, property, target);
          return typeof value === 'function' ? value.bind(target) : value;
        },
      });
    },
  };
});

vi.mock('node:child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:child_process')>();
  return {
    ...actual,
    execFile: ((file: string, args: string[], callback: (error: Error | null) => void) => {
      probe.spawned.push(file);
      return actual.execFile(file, args, callback);
    }) as typeof actual.execFile,
  };
});

const { replaceFile } = await import('../../src/engine/file-replace.js');
const folders: string[] = [];
const platform = process.platform;

afterEach(async () => {
  Object.defineProperty(process, 'platform', { value: platform });
  Object.assign(probe, {
    opened: 0,
    closed: 0,
    failWrite: false,
    failSync: false,
    lstatError: '',
    spawned: [],
  });
  for (const folder of folders.splice(0)) {
    await rm(folder, { recursive: true, force: true });
  }
});

async function note(content: string, mode = 0o640): Promise<{ folder: string; path: string }> {
  const folder = await mkdtemp(join(tmpdir(), 'synora-branches-'));
  folders.push(folder);
  const path = join(folder, 'A.md');
  await writeFile(path, content);
  await chmod(path, mode);
  return { folder, path };
}

describe('replaceFile closes every file it opens', () => {
  it.each([
    ['a successful replacement', {}],
    ['a failed write', { failWrite: true }],
    ['a failed sync', { failSync: true }],
  ])('after %s', async (_name, faults) => {
    const { path } = await note('old');
    Object.assign(probe, faults);

    await replaceFile(path, 'new').catch(() => undefined);

    expect(probe.opened).toBeGreaterThan(0);
    expect(probe.closed).toBe(probe.opened);
  });
});

describe('replaceFile and errors of the temporary name check', () => {
  it.each(['EACCES', 'EIO'])(
    'passes on %s instead of treating the name as taken or free',
    async (code) => {
      const { folder, path } = await note('old');
      probe.lstatError = code;

      const error = await replaceFile(path, 'new').then(
        () => null,
        (caught: NodeJS.ErrnoException) => caught,
      );

      expect([error?.code, error?.message]).toEqual([code, `${code}: injected`]);
      expect(await readFile(path, 'utf8')).toBe('old');
      expect(await readdir(folder)).toEqual(['A.md']);
      expect(probe.spawned).toEqual([]);
    },
  );
});

describe('replaceFile on other platforms than macOS', () => {
  it.each(['linux', 'win32'])(
    'on %s copies with copyFile, starts no process and keeps the permission bits',
    async (name) => {
      Object.defineProperty(process, 'platform', { value: name });
      const { folder, path } = await note('old', 0o604);

      await replaceFile(path, 'new text');

      expect(probe.spawned).toEqual([]);
      expect(await readFile(path, 'utf8')).toBe('new text');
      expect((await stat(path)).mode & 0o7777).toBe(0o604);
      expect(await readdir(folder)).toEqual(['A.md']);
    },
  );

  it('on linux a failure removes the copy without macOS tools', async () => {
    Object.defineProperty(process, 'platform', { value: 'linux' });
    const { folder, path } = await note('old');
    probe.failWrite = true;

    const error = await replaceFile(path, 'new').then(
      () => null,
      (caught: NodeJS.ErrnoException) => caught.code,
    );

    expect(error).toBe('EIO');
    expect(probe.spawned).toEqual([]);
    expect(await readFile(path, 'utf8')).toBe('old');
    expect(await readdir(folder)).toEqual(['A.md']);
  });

  it.skipIf(platform !== 'darwin')(
    'on macOS uses cp -p, which keeps extended attributes',
    async () => {
      const { path } = await note('old');

      await replaceFile(path, 'new');

      expect(probe.spawned).toEqual(['/bin/cp']);
    },
  );
});
