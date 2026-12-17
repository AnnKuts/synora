import { comparable } from './comparable-snapshot.js';
import { writeFileSync } from 'node:fs';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SynoraEngine } from '../../../src/index.js';
import { scanMarkdownFiles } from '../../../src/scanner/markdown-scanner.js';
import { openVault, NoteService } from '../note-service.js';
import { stampNotes } from '../vault-watch.js';

type Step = 'write' | 'sync' | 'rename' | 'copy' | 'cleanup' | 'race';

const faults = vi.hoisted(() => ({
  root: '',
  failing: new Set<string>(),
  events: [] as string[],
  opened: '',
  trace: [] as string[],
  beforeWrite: null as null | (() => Promise<void>),
  beforeUnlink: null as null | (() => Promise<void>),
  afterLink: null as null | ((staged: string) => Promise<void>),
  lstatOverride: null as
    null | ((stats: import('node:fs').BigIntStats) => import('node:fs').BigIntStats),
  linkErrorCode: null as null | string,
  unlinkOnClose: false,
  replaceOnClose: false,
  rewriteOnClose: false,
}));

function injected(step: string): NodeJS.ErrnoException {
  return Object.assign(new Error(`ENOSPC: injected failure at ${step}`), { code: 'ENOSPC' });
}

function inVault(path: unknown): boolean {
  return faults.root !== '' && String(path).startsWith(faults.root);
}

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  const partial = async (path: unknown, data: unknown) => {
    const bytes = Buffer.from(typeof data === 'string' ? data : (data as Buffer));
    await actual.writeFile(String(path), bytes.subarray(0, 3));
    throw injected('write');
  };
  return {
    ...actual,
    readFile: async (...args: Parameters<typeof actual.readFile>) => {
      if (inVault(args[0]) && faults.failing.delete('read')) throw injected('read');
      return actual.readFile(...args);
    },
    lstat: async (...args: Parameters<typeof actual.lstat>) => {
      if (String(args[0]) === faults.opened && faults.failing.delete('lstat'))
        throw injected('lstat');
      const stats = await actual.lstat(...args);
      if (String(args[0]) === faults.opened && faults.lstatOverride !== null) {
        const mutate = faults.lstatOverride;
        faults.lstatOverride = null;
        return mutate(stats as import('node:fs').BigIntStats);
      }
      return stats;
    },
    link: async (...args: Parameters<typeof actual.link>) => {
      if (inVault(args[1])) {
        faults.trace.push('publish');
        if (faults.linkErrorCode !== null) {
          const code = faults.linkErrorCode;
          faults.linkErrorCode = null;
          throw Object.assign(new Error(`${code}: injected link failure`), { code });
        }
        if (faults.failing.delete('link')) throw injected('link');
      }
      await actual.link(...args);
      if (inVault(args[1]) && faults.afterLink !== null) {
        const hook = faults.afterLink;
        faults.afterLink = null;
        await hook(String(args[0]));
      }
    },
    writeFile: async (...args: Parameters<typeof actual.writeFile>) => {
      if (faults.failing.has('write') && inVault(args[0])) {
        return partial(args[0], args[1]);
      }
      return actual.writeFile(...args);
    },
    open: async (...args: Parameters<typeof actual.open>) => {
      if (
        String(args[0]) === faults.root &&
        args[1] === 'r' &&
        faults.failing.delete('directory-open')
      ) {
        faults.trace.push('directory-open-fail');
        throw Object.assign(new Error('EACCES: cannot open directory'), { code: 'EACCES' });
      }
      if (inVault(args[0]) && args[1] === 'wx' && faults.failing.delete('open'))
        throw injected('open');
      const handle = await actual.open(...args);
      if (String(args[0]) === faults.root && args[1] === 'r') {
        const sync = handle.sync.bind(handle);
        const close = handle.close.bind(handle);
        handle.sync = async () => {
          faults.trace.push('directory-sync');
          if (faults.failing.delete('directory-sync'))
            throw Object.assign(new Error('unsupported'), { code: 'EINVAL' });
          await sync();
        };
        handle.close = async () => {
          faults.trace.push('directory-close');
          await close();
          if (faults.failing.delete('directory-close'))
            throw Object.assign(new Error('EIO: directory close failed'), { code: 'EIO' });
        };
      }
      if (!inVault(args[0]) || args[1] === 'r') {
        return handle;
      }
      const path = String(args[0]);
      faults.opened = path;
      return new Proxy(handle, {
        get(target, property) {
          if (property === 'stat' && faults.failing.has('stat'))
            return async () => {
              throw injected('stat');
            };
          if (property === 'writeFile' && faults.failing.delete('short-write')) {
            return (bytes: Buffer) => target.writeFile(bytes.subarray(0, 3));
          }
          if (property === 'writeFile' && faults.beforeWrite)
            return async (data: Buffer) => {
              const inspect = faults.beforeWrite!;
              faults.beforeWrite = null;
              await target.writeFile(data.subarray(0, 3));
              await inspect();
              await target.writeFile(data.subarray(3));
            };
          if (property === 'sync') faults.trace.push('file-sync');
          if (property === 'writeFile' && faults.failing.has('write')) {
            return (data: unknown) => partial(path, data);
          }
          if (property === 'sync' && faults.failing.has('sync')) {
            return async () => {
              throw injected('sync');
            };
          }
          if (property === 'close') {
            return async () => {
              faults.trace.push('close');
              faults.events.push('close');
              await target.close();
              if (faults.unlinkOnClose) {
                faults.unlinkOnClose = false;
                await actual.unlink(path);
              }
              if (faults.rewriteOnClose) {
                faults.rewriteOnClose = false;
                await actual.writeFile(path, 'edited in place by another process');
              }
              if (faults.replaceOnClose) {
                faults.replaceOnClose = false;
                await actual.unlink(path);
                await actual.writeFile(path, 'replaced by another process');
              }
              if (faults.failing.has('close')) {
                throw injected('close');
              }
            };
          }
          const value = Reflect.get(target, property, target);
          return typeof value === 'function' ? value.bind(target) : value;
        },
      });
    },
    copyFile: async (...args: Parameters<typeof actual.copyFile>) => {
      if (faults.failing.has('copy') && inVault(args[1])) {
        throw injected('copy');
      }
      if (faults.failing.has('race') && inVault(args[1])) {
        await actual.writeFile(String(args[0]), 'written by another program while saving');
      }
      return actual.copyFile(...args);
    },
    rename: async (...args: Parameters<typeof actual.rename>) => {
      if (faults.failing.has('rename') && inVault(args[1])) {
        throw injected('rename');
      }
      return actual.rename(...args);
    },
    unlink: async (...args: Parameters<typeof actual.unlink>) => {
      if (inVault(args[0])) {
        faults.trace.push('unlink');
        faults.events.push('unlink');
        await faults.beforeUnlink?.();
      }
      if (faults.failing.has('cleanup') && inVault(args[0])) {
        throw injected('cleanup');
      }
      return actual.unlink(...args);
    },
  };
});

vi.mock('node:child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:child_process')>();
  return {
    ...actual,
    execFile: ((file: string, args: string[], callback: (error: Error | null) => void) => {
      if (faults.failing.has('copy') && args.some(inVault)) {
        callback(injected('copy'));
        return undefined;
      }
      if (faults.failing.has('race') && args.some(inVault)) {
        const target = args.find(inVault) ?? '';
        void import('node:fs').then(({ writeFileSync }) => {
          writeFileSync(target, 'written by another program while saving');
          actual.execFile(file, args, callback);
        });
        return undefined;
      }
      return actual.execFile(file, args, callback);
    }) as typeof actual.execFile,
  };
});

const ORIGINAL = '---\ntitle: Kept\n---\nimportant [[B]]\n';
const roots: string[] = [];

afterEach(async () => {
  faults.root = '';
  faults.failing.clear();
  faults.events.length = 0;
  faults.trace.length = 0;
  faults.opened = '';
  faults.beforeWrite = null;
  faults.beforeUnlink = null;
  faults.afterLink = null;
  faults.lstatOverride = null;
  faults.linkErrorCode = null;
  faults.unlinkOnClose = false;
  faults.rewriteOnClose = false;
  faults.replaceOnClose = false;
  for (const root of roots.splice(0)) {
    await rm(root, { recursive: true, force: true });
  }
});

async function vault() {
  const root = await mkdtemp(join(tmpdir(), 'synora-faults-'));
  roots.push(root);
  await writeFile(join(root, 'A.md'), ORIGINAL);
  await writeFile(join(root, 'B.md'), 'b');
  const engine = new SynoraEngine();
  await engine.build(root);
  const service = new NoteService(engine, root, 'vault');
  await service.restamp();
  const read = await service.read('A.md');
  if (!read.ok) {
    throw new Error(read.message);
  }
  return { root, service, engine, baseline: read.note.baseline };
}

describe('a failed save leaves the note on disk as it was (AUD-01)', () => {
  it.each<Step>(['write', 'sync', 'rename', 'copy'])(
    'a failure at %s keeps the original bytes and leaves no other file behind',
    async (step) => {
      const { root, service, baseline } = await vault();
      faults.root = root;
      faults.failing.add(step);

      const result = await service.save('A.md', 'replacement text [[B]]', baseline);
      faults.failing.clear();

      expect(result).toEqual({
        ok: false,
        message: `Cannot write A.md: ENOSPC: injected failure at ${step}`,
      });
      expect(await readFile(join(root, 'A.md'), 'utf8')).toBe(ORIGINAL);
      expect((await readdir(root)).sort()).toEqual(['A.md', 'B.md']);
      const again = await service.save('A.md', 'replacement text', baseline);
      expect(again.ok).toBe(true);
      expect(await readFile(join(root, 'A.md'), 'utf8')).toBe('replacement text');
    },
  );

  it('when the process dies before the replacement, the original stays and the left-over copy is ignored', async () => {
    const { root, service, baseline } = await vault();
    faults.root = root;
    faults.failing.add('rename');
    faults.failing.add('cleanup');

    const result = await service.save('A.md', 'new text', baseline);
    faults.failing.clear();

    expect(result.ok).toBe(false);
    expect(await readFile(join(root, 'A.md'), 'utf8')).toBe(ORIGINAL);
    const names = (await readdir(root)).sort();
    expect(names).toHaveLength(3);
    const leftover = names.find((name) => name !== 'A.md' && name !== 'B.md') ?? '';
    expect(leftover).toMatch(/^\.A\.md\.[0-9a-f]{12}\.synora-tmp$/);
    expect(await readFile(join(root, leftover), 'utf8')).toBe('new text');
    expect((await scanMarkdownFiles(root)).map((file) => file.relativePath)).toEqual([
      'A.md',
      'B.md',
    ]);
    expect([...(await stampNotes(root)).keys()].sort()).toEqual(['A.md', 'B.md']);
    expect(await service.syncExternal()).toBeNull();
  });
});

describe('the file is checked again just before it is replaced (AUD-01)', () => {
  it('an outside edit made while the new copy is being written is kept and reported', async () => {
    const { root, service, baseline } = await vault();
    faults.root = root;
    faults.failing.add('race');

    const result = await service.save('A.md', 'mine', baseline);
    faults.failing.clear();

    expect(result).toEqual({
      ok: false,
      message: 'A.md changed on disk after it was opened',
      conflict: 'changed',
    });
    expect(await readFile(join(root, 'A.md'), 'utf8')).toBe(
      'written by another program while saving',
    );
    expect((await readdir(root)).sort()).toEqual(['A.md', 'B.md']);
  });
});

describe('notes that cannot be replaced safely are read-only (AUD-01)', () => {
  it('a hard-linked note opens read-only and a save leaves both names unchanged', async () => {
    const { root, service, baseline } = await vault();
    const { link, stat } = await import('node:fs/promises');
    await link(join(root, 'A.md'), join(root, 'Linked.txt'));

    const read = await service.read('A.md');
    const result = await service.save('A.md', 'mine', baseline);

    expect(read.ok && read.note.readOnly).toBe('hard-linked');
    expect(result).toEqual({ ok: false, message: 'A.md is read-only (hard-linked)' });
    const [a, other] = await Promise.all([
      stat(join(root, 'A.md')),
      stat(join(root, 'Linked.txt')),
    ]);
    expect([a.ino === other.ino, a.nlink]).toEqual([true, 2]);
    expect(await readFile(join(root, 'Linked.txt'), 'utf8')).toBe(ORIGINAL);
  });
});

describe('renaming through the desktop service when a link source is hard-linked (AUD-01)', () => {
  it('explains why nothing was renamed', async () => {
    const { root, service } = await vault();
    const { link } = await import('node:fs/promises');
    await writeFile(join(root, 'B.md'), 'see [[A]]');
    await service.syncExternal();
    await link(join(root, 'B.md'), join(root, 'B-copy.txt'));

    expect(await service.renameNote('A.md', 'Renamed')).toEqual({
      ok: false,
      message: 'B.md has other hard links; nothing was renamed',
    });
    expect((await readdir(root)).sort()).toEqual(['A.md', 'B-copy.txt', 'B.md']);
  });
});

describe('duplicating a note under file system faults', () => {
  it.each(['write', 'sync', 'close'])(
    'closes before unlinking a partial duplicate after a failed %s and keeps the queue usable',
    async (step) => {
      const { root, service } = await vault();
      faults.root = root;
      faults.failing.add(step);
      expect(await service.duplicateNote('A.md')).toEqual({
        ok: false,
        message: `Cannot create A copy.md: ENOSPC: injected failure at ${step}`,
      });
      expect(faults.events).toEqual(['close', 'unlink']);
      expect((await readdir(root)).sort()).toEqual(['A.md', 'B.md']);
      expect(await readFile(join(root, 'A.md'), 'utf8')).toBe(ORIGINAL);
      faults.failing.clear();
      expect(await service.duplicateNote('A.md')).toMatchObject({
        ok: true,
        note: { id: 'A copy.md', content: ORIGINAL },
      });
    },
  );

  it('surfaces both write and close failures without hiding either error', async () => {
    const { root, service } = await vault();
    faults.root = root;
    faults.failing.add('write');
    faults.failing.add('close');

    const result = await service.duplicateNote('A.md');

    expect(result).toEqual({
      ok: false,
      message:
        'Cannot create A copy.md: ENOSPC: injected failure at write. close failed: ENOSPC: injected failure at close',
    });
    expect(faults.events).toEqual(['close', 'unlink']);
    expect((await readdir(root)).sort()).toEqual(['A.md', 'B.md']);
    expect(await readFile(join(root, 'A.md'), 'utf8')).toBe(ORIGINAL);
  });

  it.each(['write', 'sync', 'close'])(
    'reports cleanup failure after a failed %s while preserving NoteCreateResult and queue',
    async (step) => {
      const { root, service } = await vault();
      faults.root = root;
      faults.failing.add(step);
      faults.failing.add('cleanup');

      const result = await service.duplicateNote('A.md');

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.message).toContain(`injected failure at ${step}`);
        expect(result.message).toContain('injected failure at cleanup');
      }
      expect(faults.events).toEqual(['close', 'unlink']);
      expect(await readFile(join(root, 'A.md'), 'utf8')).toBe(ORIGINAL);

      const leftover = faults.opened;
      expect(leftover).toMatch(/\.synora-tmp$/);
      const partial = await readFile(leftover);
      expect(await readdir(root)).not.toContain('A copy.md');
      faults.failing.clear();
      expect(await service.duplicateNote('A.md')).toMatchObject({
        ok: true,
        note: { id: 'A copy.md', content: ORIGINAL },
      });
      expect(await readFile(leftover)).toEqual(partial);
    },
  );

  it.each(['write', 'sync', 'close'])(
    'preserves an external edit on the same inode after a failed %s',
    async (step) => {
      const { root, service } = await vault();
      faults.root = root;
      faults.failing.add(step);
      faults.rewriteOnClose = true;
      expect(await service.duplicateNote('A.md')).toMatchObject({
        ok: false,
        message: expect.stringContaining(`injected failure at ${step}`),
      });
      expect(faults.events).toEqual(['close']);
      expect(await readdir(root)).not.toContain('A copy.md');
      expect(await readFile(faults.opened, 'utf8')).toBe('edited in place by another process');
      expect(await readFile(join(root, 'A.md'), 'utf8')).toBe(ORIGINAL);
    },
  );

  it('refuses a short write even if the writer incorrectly reports success', async () => {
    const { root, service } = await vault();
    const before = service.snapshot();
    faults.root = root;
    faults.failing.add('short-write');
    expect(await service.duplicateNote('A.md')).toMatchObject({
      ok: false,
      message: expect.stringContaining('incomplete write'),
    });
    expect((await readdir(root)).sort()).toEqual(['A.md', 'B.md']);
    expect(await readFile(join(root, 'A.md'), 'utf8')).toBe(ORIGINAL);
    expect(service.snapshot()).toEqual(before);
    expect(await service.syncExternal()).toBeNull();
    expect(await service.duplicateNote('A.md')).toMatchObject({
      ok: true,
      note: { id: 'A copy.md', content: ORIGINAL },
    });
  });
  it('does not remove a replacement written by another process before cleanup', async () => {
    const { root, service } = await vault();
    faults.root = root;
    faults.failing.add('write');
    faults.replaceOnClose = true;

    const result = await service.duplicateNote('A.md');

    expect(result).toMatchObject({
      ok: false,
      message: expect.stringContaining('injected failure at write'),
    });
    expect(result).toMatchObject({
      message: expect.stringContaining('file changed before cleanup'),
    });
    expect(faults.events).toEqual(['close']);
    expect(await readdir(root)).not.toContain('A copy.md');
    expect(await readFile(faults.opened, 'utf8')).toBe('replaced by another process');
    expect(await readFile(join(root, 'A.md'), 'utf8')).toBe(ORIGINAL);
  });
});

describe('publication of a duplicate', () => {
  it('an independent reader sees no incomplete Markdown file during the write', async () => {
    const { root, service } = await vault();
    faults.root = root;
    let visible: string[] = [];
    faults.beforeWrite = async () => {
      visible = (await readdir(root)).filter((path) => path.endsWith('.md')).sort();
    };
    expect((await service.duplicateNote('A.md')).ok).toBe(true);
    expect(visible).toEqual(['A.md', 'B.md']);
    expect(await readFile(join(root, 'A copy.md'), 'utf8')).toBe(ORIGINAL);
  });
  it('preserves a competing file installed between the cleanup check and unlink', async () => {
    const { root, service } = await vault();
    faults.root = root;
    faults.failing.add('write');
    const destination = join(root, 'A copy.md');
    faults.beforeUnlink = async () => {
      await rm(destination, { force: true });
      writeFileSync(destination, 'competitor', { flag: 'wx' });
    };
    expect((await service.duplicateNote('A.md')).ok).toBe(false);
    expect(await readFile(destination, 'utf8')).toBe('competitor');
    expect(await readFile(join(root, 'A.md'), 'utf8')).toBe(ORIGINAL);
    expect(service.snapshot().notes.map((n) => n.id)).toEqual(['A.md', 'B.md']);
  });
  it('flushes data before publication and attempts directory sync after cleanup', async () => {
    const { root, service } = await vault();
    faults.root = root;
    faults.failing.add('directory-sync');
    expect((await service.duplicateNote('A.md')).ok).toBe(true);
    expect(faults.trace).toEqual([
      'file-sync',
      'close',
      'publish',
      'unlink',
      'directory-sync',
      'directory-close',
    ]);
    expect(await readFile(join(root, 'A copy.md'), 'utf8')).toBe(ORIGINAL);
    expect(await service.syncExternal()).toBeNull();
  });

  it.each([
    ['directory-open'],
    ['directory-sync'],
    ['directory-close'],
    ['directory-sync', 'directory-close'],
  ])(
    'keeps a published duplicate and graph consistent when %s fails in syncDirectory',
    async (...steps) => {
      const { root, service } = await vault();
      faults.root = root;
      for (const step of steps) faults.failing.add(step);

      const result = await service.duplicateNote('A.md');

      expect(result).toMatchObject({
        ok: true,
        note: { id: 'A copy.md', content: ORIGINAL },
      });
      expect(await readFile(join(root, 'A copy.md'), 'utf8')).toBe(ORIGINAL);
      expect((await readdir(root)).sort()).toEqual(['A copy.md', 'A.md', 'B.md']);
      expect(comparable(service.snapshot()).notes).toEqual(
        comparable((await openVault(root)).snapshot()).notes,
      );
      expect(await service.syncExternal()).toBeNull();
      expect(await service.duplicateNote('A.md')).toMatchObject({
        ok: true,
        note: { id: 'A copy 2.md', content: ORIGINAL },
      });
    },
  );

  it('keeps save() successful when syncDirectory close fails after rename', async () => {
    const { root, service, baseline } = await vault();
    faults.root = root;
    faults.failing.add('directory-close');

    const result = await service.save('A.md', 'updated [[B]]', baseline);

    expect(result).toMatchObject({ ok: true, note: { id: 'A.md', content: 'updated [[B]]' } });
    expect(await readFile(join(root, 'A.md'), 'utf8')).toBe('updated [[B]]');
    expect(await service.syncExternal()).toBeNull();
  });

  it.each(['EPERM', 'ENOTSUP', 'EOPNOTSUPP', 'EXDEV', 'EMLINK'])(
    'reports filesystem hard-link limitation clearly when link() fails with %s',
    async (code) => {
      const { root, service } = await vault();
      const before = service.snapshot();
      faults.root = root;
      faults.linkErrorCode = code;

      const result = await service.duplicateNote('A.md');

      expect(result).toEqual({
        ok: false,
        message: `Cannot create A copy.md: this filesystem does not support hard links required for safe duplication (${code})`,
      });
      expect((await readdir(root)).sort()).toEqual(['A.md', 'B.md']);
      expect(await readFile(join(root, 'A.md'), 'utf8')).toBe(ORIGINAL);
      expect(service.snapshot()).toEqual(before);
      expect(await service.duplicateNote('A.md')).toMatchObject({
        ok: true,
        note: { id: 'A copy.md', content: ORIGINAL },
      });
    },
  );

  it('reports EACCES from link() as a standard creation failure without misclassifying it', async () => {
    const { root, service } = await vault();
    faults.root = root;
    faults.linkErrorCode = 'EACCES';

    const result = await service.duplicateNote('A.md');

    expect(result).toEqual({
      ok: false,
      message: 'Cannot create A copy.md: EACCES: injected link failure',
    });
    expect((await readdir(root)).sort()).toEqual(['A.md', 'B.md']);
  });

  it.each([
    [
      'non-regular file (symlink)',
      (s: import('node:fs').BigIntStats) => ({ ...s, isFile: () => false }),
    ],
    ['ino', (s: import('node:fs').BigIntStats) => ({ ...s, isFile: () => true, ino: s.ino + 1n })],
    ['dev', (s: import('node:fs').BigIntStats) => ({ ...s, isFile: () => true, dev: s.dev + 1n })],
    [
      'size',
      (s: import('node:fs').BigIntStats) => ({ ...s, isFile: () => true, size: s.size + 1n }),
    ],
    [
      'birthtimeNs',
      (s: import('node:fs').BigIntStats) => ({
        ...s,
        isFile: () => true,
        birthtimeNs: s.birthtimeNs + 1n,
      }),
    ],
    [
      'mtimeNs',
      (s: import('node:fs').BigIntStats) => ({ ...s, isFile: () => true, mtimeNs: s.mtimeNs + 1n }),
    ],
    [
      'ctimeNs',
      (s: import('node:fs').BigIntStats) => ({ ...s, isFile: () => true, ctimeNs: s.ctimeNs + 1n }),
    ],
  ])('refuses publication when only %s differs on the staged file', async (_field, mutate) => {
    const { root, service } = await vault();
    faults.root = root;
    faults.lstatOverride = mutate;

    const result = await service.duplicateNote('A.md');

    expect(result).toEqual({
      ok: false,
      message: 'Cannot publish A copy.md: staged file changed',
    });
    expect(await readdir(root)).not.toContain('A copy.md');
    expect(await readFile(faults.opened, 'utf8')).toBe(ORIGINAL);
  });

  it('does not delete a foreign replacement installed at the staged path after link() succeeds', async () => {
    const { root, service } = await vault();
    faults.root = root;
    faults.afterLink = async (staged) => {
      await rm(staged);
      await writeFile(staged, 'foreign file at staged path');
    };

    const result = await service.duplicateNote('A.md');

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.message).toContain('Created A copy.md');
      expect(result.message).toContain('file changed before cleanup and was left in place');
    }
    expect(await readFile(join(root, 'A copy.md'), 'utf8')).toBe(ORIGINAL);
    expect(await readFile(faults.opened, 'utf8')).toBe('foreign file at staged path');
  });

  it('does not add a cleanup warning when the failed staged file is already gone (ENOENT)', async () => {
    const { root, service } = await vault();
    faults.root = root;
    faults.failing.add('write');
    faults.unlinkOnClose = true;

    const result = await service.duplicateNote('A.md');

    expect(result).toEqual({
      ok: false,
      message: 'Cannot create A copy.md: ENOSPC: injected failure at write',
    });
    expect((await readdir(root)).sort()).toEqual(['A.md', 'B.md']);
  });

  it('reports stat failure details and leaves staged file untouched when stat fails', async () => {
    const { root, service } = await vault();
    faults.root = root;
    faults.failing.add('stat');

    const result = await service.duplicateNote('A.md');

    expect(result).toEqual({
      ok: false,
      message:
        'Cannot create A copy.md: ENOSPC: injected failure at stat. Check A copy.md: ENOSPC: injected failure at stat',
    });
  });

  it('uses the normal staged name at 255 bytes and falls back to copy.md at 256 bytes', async () => {
    const { root, service } = await vault();
    // Staged name format: `.${base}.${12-hex}.synora-tmp` => overhead = 1 + 1 + 12 + 11 = 25 bytes.
    // Target `${stem} copy.md` has length stem.length + 8.
    // So total staged length = stem.length + 8 + 25 = stem.length + 33.
    const exactStem = 'a'.repeat(222); // 222 + 33 = 255 bytes
    const overStem = 'b'.repeat(223); // 223 + 33 = 256 bytes
    await writeFile(join(root, `${exactStem}.md`), 'exact');
    await writeFile(join(root, `${overStem}.md`), 'over');
    await service.syncExternal();

    faults.root = root;
    expect((await service.duplicateNote(`${exactStem}.md`)).ok).toBe(true);
    expect(faults.opened).toContain(`.${exactStem} copy.md.`);

    expect((await service.duplicateNote(`${overStem}.md`)).ok).toBe(true);
    expect(faults.opened).toContain('/.copy.md.');

    // createNote with >255-byte name must NOT silently substitute .copy.md
    faults.opened = '';
    const tooLong = await service.createNote('', 'c'.repeat(253));
    expect(tooLong.ok).toBe(false);
    expect(faults.opened).toBe('');
  });

  it('handles .md suffix in createNote, indexed-but-deleted collisions, and untracked createUntitled collisions', async () => {
    const { root, service } = await vault();

    const withExt = await service.createNote('', 'Draft.md');
    expect(withExt).toMatchObject({ ok: true, note: { id: 'Draft.md' } });

    await rm(join(root, 'A.md'));
    expect(await service.createNote('', 'A')).toEqual({
      ok: false,
      message: 'A.md already exists',
    });

    await writeFile(join(root, 'Untitled.md'), 'external');
    expect(await service.createUntitled()).toMatchObject({
      ok: true,
      note: { id: 'Untitled 2.md' },
    });
  });
});

it.each(['open', 'read', 'stat', 'lstat', 'link'])(
  'rejects %s errors before publication and retries safely',
  async (step) => {
    const { root, service } = await vault();
    const initial = service.snapshot();
    faults.root = root;
    faults.failing.add(step);
    expect(await service.duplicateNote('A.md')).toMatchObject({
      ok: false,
      message: expect.stringContaining('injected failure at ' + step),
    });
    expect(service.snapshot()).toEqual(initial);
    expect(await readFile(join(root, 'A.md'), 'utf8')).toBe(ORIGINAL);
    expect(await readFile(join(root, 'B.md'), 'utf8')).toBe('b');
    const entries = await readdir(root);
    expect(entries.filter((path) => !path.endsWith('.synora-tmp')).sort()).toEqual([
      'A.md',
      'B.md',
    ]);
    expect(entries).toHaveLength(['stat', 'lstat'].includes(step) ? 3 : 2);
    faults.failing.clear();
    expect(await service.duplicateNote('A.md')).toMatchObject({
      ok: true,
      note: { id: 'A copy.md', content: ORIGINAL },
    });
    expect(await service.syncExternal()).toBeNull();
  },
);

it('reports a published copy if graph update fails and lets the next sync recover it', async () => {
  const { root, service, engine } = await vault();
  const initial = service.snapshot();
  vi.spyOn(engine, 'update').mockRejectedValueOnce(injected('update'));
  expect(await service.duplicateNote('A.md')).toMatchObject({
    ok: false,
    message: expect.stringContaining('Created A copy.md, but the graph was not updated'),
  });
  expect(service.snapshot()).toEqual(initial);
  expect(await readFile(join(root, 'A copy.md'), 'utf8')).toBe(ORIGINAL);
  expect((await service.syncExternal())?.changes.added).toEqual(['A copy.md']);
  expect(await service.duplicateNote('A.md')).toMatchObject({
    ok: true,
    note: { id: 'A copy 2.md' },
  });
  expect(await service.syncExternal()).toBeNull();
});

it('publishes exactly once per writer when a second service wins during a partial write', async () => {
  const { root, service } = await vault();
  const other = await openVault(root);
  faults.root = root;
  let release!: () => void;
  const resume = new Promise<void>((resolve) => {
    release = resolve;
  });
  let entered!: () => void;
  const paused = new Promise<void>((resolve) => {
    entered = resolve;
  });
  faults.beforeWrite = async () => {
    entered();
    await resume;
  };
  const slow = service.duplicateNote('A.md');
  await paused;
  const fast = other.duplicateNote('A.md').finally(release);
  const results = await Promise.allSettled([slow, fast]);
  expect(results).toMatchObject(
    ['A copy 2.md', 'A copy.md'].map((id) => ({
      status: 'fulfilled',
      value: { ok: true, note: { id, content: ORIGINAL } },
    })),
  );
  expect((await readdir(root)).sort()).toEqual(['A copy 2.md', 'A copy.md', 'A.md', 'B.md']);
  for (const id of ['A copy 2.md', 'A copy.md', 'A.md'])
    expect(await readFile(join(root, id), 'utf8')).toBe(ORIGINAL);
  expect((await service.syncExternal())?.changes.added).toEqual(['A copy.md']);
  expect((await other.syncExternal())?.changes.added).toEqual(['A copy 2.md']);
  const rebuilt = await openVault(root);
  for (const view of [service, other]) {
    expect(comparable(view.snapshot()).notes).toEqual(comparable(rebuilt.snapshot()).notes);
    expect(await view.syncExternal()).toBeNull();
  }
});

it('refuses to publish a different file substituted after a successful close', async () => {
  const { root, service } = await vault();
  faults.root = root;
  faults.replaceOnClose = true;
  expect(await service.duplicateNote('A.md')).toMatchObject({
    ok: false,
    message: expect.stringContaining('staged file changed'),
  });
  expect(await readFile(faults.opened, 'utf8')).toBe('replaced by another process');
  expect(await readdir(root)).not.toContain('A copy.md');
  expect(await service.syncExternal()).toBeNull();
});

it.each([false, true])(
  'reports cleanup errors with the actual publication outcome (link failure %s)',
  async (linkFailure) => {
    const { root, service } = await vault();
    faults.root = root;
    if (linkFailure) faults.failing.add('link');
    faults.failing.add('cleanup');
    const result = await service.duplicateNote('A.md');
    if (result.ok) throw Error('cleanup failure hidden');
    expect(result.message).toContain(
      linkFailure ? 'injected failure at link' : 'Created A copy.md',
    );
    expect(result.message).toContain('injected failure at cleanup');
    expect(await readFile(faults.opened, 'utf8')).toBe(ORIGINAL);
    expect(await readFile(join(root, 'A.md'), 'utf8')).toBe(ORIGINAL);
    expect((await readdir(root)).includes('A copy.md')).toBe(!linkFailure);
    expect((await service.syncExternal())?.changes.added ?? []).toEqual(
      linkFailure ? [] : ['A copy.md'],
    );
    faults.failing.clear();
    expect(await service.duplicateNote('A.md')).toMatchObject({
      ok: true,
      note: { id: linkFailure ? 'A copy.md' : 'A copy 2.md' },
    });
  },
);

it('reports a failed close for an empty note without removing its public name', async () => {
  const { root, service } = await vault();
  faults.root = root;
  faults.failing.add('close');
  expect(await service.createNote('', 'Empty')).toMatchObject({
    ok: false,
    message: expect.stringContaining('injected failure at close'),
  });
  expect(await readFile(join(root, 'Empty.md'), 'utf8')).toBe('');
  expect((await service.syncExternal())?.changes.added).toEqual(['Empty.md']);
});
