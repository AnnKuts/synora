import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RenameError, SynoraEngine } from '../../src/index.js';

const faults = vi.hoisted(() => ({
  failRead: '',
  failRestore: '',
  failCreate: '',
  failMoveBack: false,
}));

function injected(what: string): NodeJS.ErrnoException {
  return Object.assign(new Error(`injected ${what}`), { code: 'EIO' });
}

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  return {
    ...actual,
    readFile: async (...args: Parameters<typeof actual.readFile>) => {
      const path = String(args[0]);
      if (faults.failRead !== '' && path.endsWith(faults.failRead) && args[1] === 'utf8') {
        throw injected('read failure');
      }
      return actual.readFile(...args);
    },
    writeFile: async (...args: Parameters<typeof actual.writeFile>) => {
      const options = args[2] as { flag?: string } | undefined;
      if (
        faults.failRestore !== '' &&
        String(args[0]).endsWith(faults.failRestore) &&
        options?.flag === 'wx'
      ) {
        throw injected('restore failure');
      }
      return actual.writeFile(...args);
    },
    open: async (...args: Parameters<typeof actual.open>) => {
      if (
        faults.failCreate !== '' &&
        args[1] === 'wx' &&
        String(args[0]).endsWith(faults.failCreate)
      ) {
        throw injected('create failure');
      }
      return actual.open(...args);
    },
    rename: async (...args: Parameters<typeof actual.rename>) => {
      if (faults.failMoveBack && String(args[0]).endsWith('.synora-rename')) {
        throw injected('move failure');
      }
      return actual.rename(...args);
    },
  };
});

const roots: string[] = [];

afterEach(async () => {
  Object.assign(faults, { failRead: '', failRestore: '', failCreate: '', failMoveBack: false });
  for (const root of roots.splice(0)) {
    await rm(root, { recursive: true, force: true });
  }
});

async function built(files: Record<string, string>) {
  const root = await mkdtemp(join(tmpdir(), 'synora-recovery-'));
  roots.push(root);
  for (const [path, content] of Object.entries(files)) {
    await writeFile(join(root, path), content);
  }
  const engine = new SynoraEngine();
  await engine.build(root);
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

describe('a rollback that cannot restore the renamed note keeps its only copy', () => {
  it('keeps the new file when the deleted original cannot be written back, and says where the text is', async () => {
    const { root, engine } = await built({ 'A.md': 'precious A' });
    faults.failRead = 'B.md';
    faults.failRestore = 'A.md';

    const error = await failure(engine.renameNote('A.md', 'B.md'));
    faults.failRead = '';

    expect([error.reason, error.details]).toEqual([
      'rollback-failed',
      [
        'A.md: injected restore failure; its text is kept in B.md',
        'B.md: kept because A.md could not be restored',
      ],
    ]);
    expect(await readdir(root)).toEqual(['B.md']);
    expect(await readFile(join(root, 'B.md'), 'utf8')).toBe('precious A');
  });

  it('names the hidden file that holds a note whose case-only rename could not be undone', async () => {
    const { root, engine } = await built({ 'note.md': 'precious', 'Index.md': '[[note]]' });
    const insensitive = await readFile(join(root, 'NOTE.md')).then(
      () => true,
      () => false,
    );
    if (!insensitive) {
      return;
    }
    faults.failCreate = 'Note.md';
    faults.failMoveBack = true;

    const error = await failure(engine.renameNote('note.md', 'Note.md'));
    faults.failMoveBack = false;

    const hidden = (await readdir(root)).find((name) => name.endsWith('.synora-rename')) ?? '';
    expect(hidden).toMatch(/^\.note\.md\.[0-9a-f]{12}\.synora-rename$/);
    expect([error.reason, error.details]).toEqual([
      'rollback-failed',
      [`note.md: injected move failure; the note is kept as ${hidden}`],
    ]);
    expect(await readFile(join(root, hidden), 'utf8')).toBe('precious');
  });
});
