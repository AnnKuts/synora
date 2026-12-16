import { rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RenameError, SynoraEngine } from '../../src/index.js';
import { filesOf, stateOf, textOf, vaultWith } from './support/vault-files.js';

const fault = vi.hoisted(() => ({ path: '', writes: [] as Array<[string, string]> }));

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  return {
    ...actual,
    writeFile: async (...args: Parameters<typeof actual.writeFile>) => {
      const path = String(args[0]);
      fault.writes.push([path, String(args[1])]);
      if (path === fault.path) {
        fault.path = '';
        throw Object.assign(new Error('injected write failure'), { code: 'EIO' });
      }
      return actual.writeFile(...args);
    },
    rename: async (...args: Parameters<typeof actual.rename>) => {
      const path = String(args[1]);
      fault.writes.push([path, await actual.readFile(String(args[0]), 'utf8')]);
      if (path === fault.path) {
        fault.path = '';
        throw Object.assign(new Error('injected write failure'), { code: 'EIO' });
      }
      return actual.rename(...args);
    },
  };
});

const roots: string[] = [];

afterEach(async () => {
  fault.path = '';
  fault.writes.length = 0;
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function vault(files: Record<string, string>): Promise<string> {
  const root = await vaultWith(files);
  roots.push(root);
  return root;
}

async function built(files: Record<string, string>) {
  const root = await vault(files);
  const engine = new SynoraEngine();
  await engine.build(root);
  return { root, engine };
}

async function rebuilt(root: string): Promise<ReturnType<typeof stateOf>> {
  const fresh = new SynoraEngine();
  await fresh.build(root);
  return stateOf(fresh);
}

describe('SynoraEngine runs build(), update() and renameNote() one at a time', () => {
  it('two renames started together both succeed in call order and the vault equals a rebuild', async () => {
    const { root, engine } = await built({ 'A.md': 'a', 'B.md': '[[A]] [[B]]', 'C.md': '[[A]]' });

    const outcomes = await Promise.allSettled([
      engine.renameNote('A.md', 'A1.md'),
      engine.renameNote('B.md', 'B1.md'),
    ]);

    expect(outcomes.map((outcome) => outcome.status)).toEqual(['fulfilled', 'fulfilled']);
    expect(textOf(await filesOf(root))).toEqual({
      'A1.md': 'a',
      'B1.md': '[[A1]] [[B1]]',
      'C.md': '[[A1]]',
    });
    expect(engine.getProblemLinks()).toEqual([]);
    expect(stateOf(engine)).toEqual(await rebuilt(root));
  });

  it('renames two notes that link to each other, started together, without losing a rewrite', async () => {
    const { root, engine } = await built({ 'A.md': 'to [[B]]', 'B.md': 'to [[A]]' });

    const outcomes = await Promise.allSettled([
      engine.renameNote('A.md', 'X.md'),
      engine.renameNote('B.md', 'Y.md'),
    ]);

    expect(outcomes.map((outcome) => outcome.status)).toEqual(['fulfilled', 'fulfilled']);
    expect(textOf(await filesOf(root))).toEqual({ 'X.md': 'to [[Y]]', 'Y.md': 'to [[X]]' });
    expect(stateOf(engine)).toEqual(await rebuilt(root));
  });

  it('runs an update() called before a rename first, so the rename rewrites the note it added', async () => {
    const { root, engine } = await built({ 'A.md': 'a' });
    await writeFile(join(root, 'C.md'), 'see [[A]]');

    const [updated, renamed] = await Promise.allSettled([
      engine.update({ added: ['C.md'], modified: [], deleted: [] }),
      engine.renameNote('A.md', 'K.md'),
    ]);

    expect([updated.status, renamed.status]).toEqual(['fulfilled', 'fulfilled']);
    expect(textOf(await filesOf(root))).toEqual({ 'C.md': 'see [[K]]', 'K.md': 'a' });
    expect(stateOf(engine)).toEqual(await rebuilt(root));
  });

  it('runs an update() called right after build() once the build has finished', async () => {
    const root = await vault({ 'A.md': 'a' });
    await writeFile(join(root, 'N.md'), '[[A]]');
    const engine = new SynoraEngine();

    const [build, update] = await Promise.allSettled([
      engine.build(root),
      engine.update({ added: ['N.md'], modified: [], deleted: [] }),
    ]);

    expect([build.status, update.status]).toEqual(['fulfilled', 'fulfilled']);
    expect(engine.getEdges()).toEqual([{ from: 'N.md', to: 'A.md' }]);
    expect(stateOf(engine)).toEqual(await rebuilt(root));
  });

  it('keeps running queued operations after a rejected one', async () => {
    const { root, engine } = await built({ 'A.md': 'a', 'B.md': '[[A]]' });

    const outcomes = await Promise.allSettled([
      engine.renameNote('A.md', 'bad.txt'),
      engine.update({ added: ['missing.md'], modified: [], deleted: [] }),
      engine.renameNote('A.md', 'K.md'),
    ]);

    expect(outcomes.map((outcome) => outcome.status)).toEqual([
      'rejected',
      'rejected',
      'fulfilled',
    ]);
    expect((outcomes[0] as PromiseRejectedResult).reason).toMatchObject({ reason: 'invalid-path' });
    expect(textOf(await filesOf(root))).toEqual({ 'B.md': '[[K]]', 'K.md': 'a' });
    expect(stateOf(engine)).toEqual(await rebuilt(root));
  });

  it('runs the next operation on the restored state after a rename that failed and rolled back', async () => {
    const { root, engine } = await built({
      'A.md': 'a',
      'B.md': '[[A]]',
      'B1.md': 'also [[A]]',
    });
    fault.writes.length = 0;
    fault.path = join(root, 'B1.md');
    const [failed, next] = await Promise.allSettled([
      engine.renameNote('A.md', 'K.md'),
      engine.renameNote('A.md', 'E.md'),
    ]);

    expect(failed.status).toBe('rejected');
    expect((failed as PromiseRejectedResult).reason).toBeInstanceOf(RenameError);
    expect((failed as PromiseRejectedResult).reason).toMatchObject({
      reason: 'write-failed',
      cause: { code: 'EIO' },
    });
    expect(next.status).toBe('fulfilled');
    expect(textOf(await filesOf(root))).toEqual({
      'B.md': '[[E]]',
      'B1.md': 'also [[E]]',
      'E.md': 'a',
    });
    expect(
      fault.writes.filter(([path]) => path === join(root, 'B.md')).map(([, text]) => text),
    ).toEqual(['[[K]]', '[[A]]', '[[E]]']);
    expect(stateOf(engine)).toEqual(await rebuilt(root));
  });

  it('keeps separate engines independent', async () => {
    const root = await vault({ 'A.md': 'a' });
    const first = new SynoraEngine();
    const second = new SynoraEngine();

    await Promise.all([first.build(root), second.build(root)]);

    expect(stateOf(first)).toEqual(stateOf(second));
  });
});
