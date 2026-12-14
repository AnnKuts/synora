import { rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RenameError, SynoraEngine } from '../../src/index.js';
import { filesOf, stateOf, textOf, vaultWith } from './support/vault-files.js';

const faults = vi.hoisted(() => ({
  writes: new Map<string, number>(),
  failWrite: (_path: string, _attempt: number): boolean => false,
  failRead: (_path: string): boolean => false,
}));

function injected(path: string): Error {
  return Object.assign(new Error(`injected I/O failure: ${path}`), { code: 'EIO' });
}

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  return {
    ...actual,
    writeFile: async (...args: Parameters<typeof actual.writeFile>) => {
      const path = String(args[0]);
      const attempt = (faults.writes.get(path) ?? 0) + 1;
      faults.writes.set(path, attempt);
      if (faults.failWrite(path, attempt)) throw injected(path);
      return actual.writeFile(...args);
    },
    rename: async (...args: Parameters<typeof actual.rename>) => {
      const path = String(args[1]);
      const attempt = (faults.writes.get(path) ?? 0) + 1;
      faults.writes.set(path, attempt);
      if (faults.failWrite(path, attempt)) throw injected(path);
      return actual.rename(...args);
    },
    readFile: async (...args: Parameters<typeof actual.readFile>) => {
      if (faults.failRead(String(args[0]))) throw injected(String(args[0]));
      return actual.readFile(...args);
    },
  };
});

const roots: string[] = [];

afterEach(async () => {
  faults.writes.clear();
  faults.failWrite = () => false;
  faults.failRead = () => false;
  for (const root of roots.splice(0)) {
    await rm(root, { recursive: true, force: true });
  }
});

async function built(files: Record<string, string>) {
  const root = await vaultWith(files);
  roots.push(root);
  const engine = new SynoraEngine();
  await engine.build(root);
  faults.writes.clear();
  return { root, engine };
}

const VAULT = {
  'A.md': '---\ntitle: Alpha\n---\n[[A]] self\n',
  'Link1.md': 'First [[A]].\n',
  'Link2.md': 'Second [[A#H|h]].\n',
};

describe('SynoraEngine.renameNote() — rollback of injected I/O failures', () => {
  it('restores the deleted note, its bytes and mode and every rewritten file when update() cannot read the new file', async () => {
    const { root, engine } = await built(VAULT);
    const bytes = await filesOf(root);
    const mode = (await stat(join(root, 'A.md'))).mode;
    const state = stateOf(engine);
    faults.failRead = (path) => path === join(root, 'B.md');

    const error: unknown = await engine
      .renameNote('A.md', 'B.md')
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(RenameError);
    expect([(error as RenameError).reason, (error as RenameError).details]).toEqual([
      'write-failed',
      ['B.md'],
    ]);
    faults.failRead = () => false;
    expect(await filesOf(root)).toEqual(bytes);
    expect((await stat(join(root, 'A.md'))).mode).toBe(mode);
    expect(stateOf(engine)).toEqual(state);
    const fresh = new SynoraEngine();
    await fresh.build(root);
    expect(stateOf(fresh)).toEqual(state);
  });

  it('reports rollback-failed with the paths it could not restore, after undoing every other step', async () => {
    const { root, engine } = await built(VAULT);
    const state = stateOf(engine);
    const link1 = join(root, 'Link1.md');
    const link2 = join(root, 'Link2.md');
    faults.failWrite = (path, attempt) => path === link2 || (path === link1 && attempt === 2);

    const error: unknown = await engine
      .renameNote('A.md', 'B.md')
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(RenameError);
    expect((error as RenameError).reason).toBe('rollback-failed');
    expect((error as RenameError).details).toEqual([`Link1.md: injected I/O failure: ${link1}`]);
    expect((error as RenameError).cause).toMatchObject({ code: 'EIO' });
    expect(textOf(await filesOf(root))).toEqual({
      'A.md': VAULT['A.md'],
      'Link1.md': 'First [[B]].\n',
      'Link2.md': VAULT['Link2.md'],
    });
    expect(stateOf(engine)).toEqual(state);
  });
});
