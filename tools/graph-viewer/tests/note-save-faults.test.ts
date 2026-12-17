import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SynoraEngine } from '../../../src/index.js';
import { scanMarkdownFiles } from '../../../src/scanner/markdown-scanner.js';
import { NoteService } from '../note-service.js';
import { stampNotes } from '../vault-watch.js';

type Step = 'write' | 'sync' | 'rename' | 'copy' | 'cleanup' | 'race';

const faults = vi.hoisted(() => ({
  root: '',
  failing: new Set<string>(),
  events: [] as string[],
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
    writeFile: async (...args: Parameters<typeof actual.writeFile>) => {
      if (faults.failing.has('write') && inVault(args[0])) {
        return partial(args[0], args[1]);
      }
      return actual.writeFile(...args);
    },
    open: async (...args: Parameters<typeof actual.open>) => {
      const handle = await actual.open(...args);
      if (!inVault(args[0]) || args[1] === 'r') {
        return handle;
      }
      const path = String(args[0]);
      return new Proxy(handle, {
        get(target, property) {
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
              faults.events.push('close');
              await target.close();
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
        faults.events.push('unlink');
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
  return { root, service, baseline: read.note.baseline };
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
      expect(await service.duplicateNote('A.md')).toMatchObject({
        ok: false,
        message: expect.stringContaining(`injected failure at ${step}`),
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

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.message).toContain('injected failure at write');
      expect(result.message).toContain('injected failure at close');
    }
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

      faults.failing.clear();
      expect(await service.duplicateNote('A.md')).toMatchObject({
        ok: true,
        note: { id: 'A copy 2.md', content: ORIGINAL },
      });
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
      expect(await readFile(join(root, 'A copy.md'), 'utf8')).toBe(
        'edited in place by another process',
      );
      expect(await readFile(join(root, 'A.md'), 'utf8')).toBe(ORIGINAL);
    },
  );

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
    expect(faults.events).toEqual(['close']);
    expect(await readFile(join(root, 'A copy.md'), 'utf8')).toBe('replaced by another process');
    expect(await readFile(join(root, 'A.md'), 'utf8')).toBe(ORIGINAL);
  });
});
