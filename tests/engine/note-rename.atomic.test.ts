import { readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RenameError, SynoraEngine } from '../../src/index.js';
import { filesOf, stateOf, textOf, vaultWith } from './support/vault-files.js';

const faults = vi.hoisted(() => ({
  attempts: new Map<string, number>(),
  partial: (_path: string, _attempt: number): boolean => false,
  afterReplace: (_path: string): void => undefined,
  afterCreate: (_path: string): void => undefined,
  afterOpenCopy: (_path: string): void => undefined,
}));

function injected(path: string): Error {
  return Object.assign(new Error(`injected I/O failure: ${path}`), { code: 'EIO' });
}

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  const attempt = (path: string) => {
    const next = (faults.attempts.get(path) ?? 0) + 1;
    faults.attempts.set(path, next);
    return next;
  };
  return {
    ...actual,
    writeFile: async (...args: Parameters<typeof actual.writeFile>) => {
      const path = String(args[0]);
      if (faults.partial(path, attempt(path))) {
        await actual.writeFile(path, Buffer.from(String(args[1])).subarray(0, 3));
        throw injected(path);
      }
      await actual.writeFile(...args);
      faults.afterReplace(path);
    },
    rename: async (...args: Parameters<typeof actual.rename>) => {
      const path = String(args[1]);
      if (faults.partial(path, attempt(path))) {
        throw injected(path);
      }
      await actual.rename(...args);
      faults.afterReplace(path);
    },
    open: async (...args: Parameters<typeof actual.open>) => {
      const handle = await actual.open(...args);
      if (args[1] === 'wx') {
        faults.afterCreate(String(args[0]));
      }
      if (args[1] === 'r+') {
        faults.afterOpenCopy(String(args[0]));
      }
      return handle;
    },
  };
});

const roots: string[] = [];

afterEach(async () => {
  faults.attempts.clear();
  faults.partial = () => false;
  faults.afterReplace = () => undefined;
  faults.afterCreate = () => undefined;
  faults.afterOpenCopy = () => undefined;
  for (const root of roots.splice(0)) {
    await rm(root, { recursive: true, force: true });
  }
});

const VAULT = {
  'A.md': '# A\n',
  'Link1.md': 'First [[A]] and more text that must survive.\n',
  'Link2.md': 'Second [[A#H|h]].\n',
};

async function built() {
  const root = await vaultWith(VAULT);
  roots.push(root);
  const engine = new SynoraEngine();
  await engine.build(root);
  faults.attempts.clear();
  return { root, engine };
}

async function failure(promise: Promise<unknown>): Promise<RenameError> {
  const error = await promise.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(RenameError);
  return error as RenameError;
}

describe('renameNote() never leaves a half-written link source (AUD-01)', () => {
  it('a failed rewrite whose rollback also fails keeps every source whole', async () => {
    const { root, engine } = await built();
    const link1 = join(root, 'Link1.md');
    const link2 = join(root, 'Link2.md');
    faults.partial = (path, attempt) => path === link2 || (path === link1 && attempt === 2);

    const error = await failure(engine.renameNote('A.md', 'B.md'));

    expect(error.reason).toBe('rollback-failed');
    expect(error.details).toEqual([`Link1.md: injected I/O failure: ${link1}`]);
    expect(textOf(await filesOf(root))).toEqual({
      'A.md': VAULT['A.md'],
      'Link1.md': 'First [[B]] and more text that must survive.\n',
      'Link2.md': VAULT['Link2.md'],
    });
    expect((await readdir(root)).sort()).toEqual(['A.md', 'Link1.md', 'Link2.md']);
  });
});

describe('the rollback of renameNote() keeps edits made by other programs (AUD-01)', () => {
  it('a source edited after its rewrite is left as edited and reported', async () => {
    const { root, engine } = await built();
    const link1 = join(root, 'Link1.md');
    const link2 = join(root, 'Link2.md');
    const { writeFileSync } = await import('node:fs');
    faults.afterReplace = (path) => {
      if (path === link1) {
        faults.afterReplace = () => undefined;
        writeFileSync(link1, 'edited by another program [[B]]\n');
      }
    };
    faults.partial = (path) => path === link2;

    const error = await failure(engine.renameNote('A.md', 'B.md'));

    expect(error.reason).toBe('rollback-failed');
    expect(error.details).toEqual([
      'Link1.md: changed by another program during the rename; left as it is',
    ]);
    expect(textOf(await filesOf(root))).toEqual({
      'A.md': VAULT['A.md'],
      'Link1.md': 'edited by another program [[B]]\n',
      'Link2.md': VAULT['Link2.md'],
    });
  });

  it('a source edited while the rollback prepares its copy is left as edited and reported', async () => {
    const { root, engine } = await built();
    const link1 = join(root, 'Link1.md');
    const link2 = join(root, 'Link2.md');
    const { writeFileSync } = await import('node:fs');
    let copies = 0;
    faults.afterOpenCopy = (path) => {
      if (path.includes('/.Link1.md.') && ++copies === 2) {
        writeFileSync(link1, 'edited by another program during the rollback\n');
      }
    };
    faults.partial = (path) => path === link2;

    const error = await failure(engine.renameNote('A.md', 'B.md'));

    expect(copies).toBe(2);
    expect([error.reason, error.details]).toEqual([
      'rollback-failed',
      [`Link1.md: Cannot replace ${link1}: changed`],
    ]);
    expect(textOf(await filesOf(root))).toEqual({
      'A.md': VAULT['A.md'],
      'Link1.md': 'edited by another program during the rollback\n',
      'Link2.md': VAULT['Link2.md'],
    });
  });

  it('a source edited between the plan and its rewrite is not overwritten', async () => {
    const { root, engine } = await built();
    const state = stateOf(engine);
    const { writeFileSync } = await import('node:fs');
    faults.afterCreate = (path) => {
      if (path === join(root, 'B.md')) {
        writeFileSync(join(root, 'Link1.md'), 'edited while renaming [[A]]\n');
      }
    };

    const error = await failure(engine.renameNote('A.md', 'B.md'));

    expect([error.reason, error.details]).toEqual(['stale-note', ['Link1.md']]);
    expect(textOf(await filesOf(root))).toEqual({
      'A.md': VAULT['A.md'],
      'Link1.md': 'edited while renaming [[A]]\n',
      'Link2.md': VAULT['Link2.md'],
    });
    expect(stateOf(engine)).toEqual(state);
  });
});

describe('renameNote() and hard links (AUD-01)', () => {
  it('refuses to rewrite a link source with other hard links and restores everything', async () => {
    const { root, engine } = await built();
    const { link, stat } = await import('node:fs/promises');
    const { ReplaceError } = await import('../../src/engine/file-replace.js');
    await link(join(root, 'Link1.md'), join(root, 'Elsewhere.txt'));
    const state = stateOf(engine);

    const error = await failure(engine.renameNote('A.md', 'B.md'));

    expect([error.reason, error.details]).toEqual(['write-failed', ['Link1.md']]);
    expect(error.cause).toBeInstanceOf(ReplaceError);
    expect((error.cause as InstanceType<typeof ReplaceError>).reason).toBe('hard-linked');
    expect(textOf(await filesOf(root))).toEqual({ ...VAULT, 'Elsewhere.txt': VAULT['Link1.md'] });
    const [a, b] = await Promise.all([
      stat(join(root, 'Link1.md')),
      stat(join(root, 'Elsewhere.txt')),
    ]);
    expect([a.ino === b.ino, a.nlink]).toEqual([true, 2]);
    expect(stateOf(engine)).toEqual(state);
  });
});

describe('a failed case-only rename is rolled back to the original name (AUD-06)', () => {
  it('restores note.md with its original letter case and leaves no parked file', async () => {
    const root = await vaultWith({ 'note.md': '# n\n', 'Index.md': 'see [[note]]\n' });
    roots.push(root);
    const engine = new SynoraEngine();
    await engine.build(root);
    const { stat } = await import('node:fs/promises');
    const insensitive = await stat(join(root, 'NOTE.md')).then(
      () => true,
      () => false,
    );
    if (!insensitive) {
      return;
    }
    const state = stateOf(engine);
    faults.attempts.clear();
    faults.partial = (path) => path === join(root, 'Index.md');

    const error = await failure(engine.renameNote('note.md', 'Note.md'));

    expect([error.reason, error.details]).toEqual(['write-failed', ['Index.md']]);
    expect((await readdir(root)).sort()).toEqual(['Index.md', 'note.md']);
    expect(textOf(await filesOf(root))).toEqual({
      'Index.md': 'see [[note]]\n',
      'note.md': '# n\n',
    });
    expect(stateOf(engine)).toEqual(state);
  });
});

describe('the rollback accepts a source that another program already restored (AUD-01)', () => {
  it('treats a source holding its original bytes again as restored', async () => {
    const { root, engine } = await built();
    const link1 = join(root, 'Link1.md');
    const link2 = join(root, 'Link2.md');
    const { writeFileSync } = await import('node:fs');
    faults.afterReplace = (path) => {
      if (path === link1) {
        faults.afterReplace = () => undefined;
        writeFileSync(link1, VAULT['Link1.md']);
      }
    };
    faults.partial = (path) => path === link2;

    const error = await failure(engine.renameNote('A.md', 'B.md'));

    expect([error.reason, error.details]).toEqual(['write-failed', ['Link2.md']]);
    expect(textOf(await filesOf(root))).toEqual(VAULT);
  });
});
