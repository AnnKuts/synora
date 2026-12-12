import { mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { RenameError, SynoraEngine, UnknownNoteError } from '../../src/index.js';
import { filesOf, stateOf, textOf, vaultWith } from './support/vault-files.js';

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function built(files: Record<string, string>) {
  const root = await vaultWith(files);
  roots.push(root);
  const engine = new SynoraEngine();
  await engine.build(root);
  return { root, engine };
}

async function outcomeOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => null,
    (caught: unknown) => caught,
  );
}

async function rebuilt(root: string) {
  const fresh = new SynoraEngine();
  await fresh.build(root);
  return stateOf(fresh);
}

describe('SynoraEngine.renameNote() — error identities and escaping (EXT-03, D-034)', () => {
  it('names the unknown source note, not the destination', async () => {
    const { engine } = await built({ 'A.md': 'a' });

    const error = await outcomeOf(engine.renameNote('Missing.md', 'Other.md'));

    expect(error).toEqual(new UnknownNoteError('Missing.md'));
    expect((error as UnknownNoteError).noteId).toBe('Missing.md');
  });

  it('refuses a destination folder that is a symbolic link and leaves its target untouched', async () => {
    const { root, engine } = await built({ 'A.md': 'a', 'B.md': '[[A]]' });
    const outside = await mkdtemp(join(tmpdir(), 'synora-outside-'));
    roots.push(outside);
    await symlink(outside, join(root, 'Linked'));
    const state = stateOf(engine);

    const error = await outcomeOf(engine.renameNote('A.md', 'Linked/B2.md'));

    expect(error).toBeInstanceOf(RenameError);
    expect([(error as RenameError).reason, (error as RenameError).details]).toEqual([
      'destination-excluded',
      ['Linked/B2.md'],
    ]);
    expect(await readdir(outside)).toEqual([]);
    expect((await readdir(root)).sort()).toEqual(['A.md', 'B.md', 'Linked']);
    expect(await readFile(join(root, 'A.md'), 'utf8')).toBe('a');
    expect(stateOf(engine)).toEqual(state);
  });

  it('refuses when the renamed note itself changed on disk after build()', async () => {
    const { root, engine } = await built({ 'A.md': 'a', 'B.md': '[[A]]' });
    await writeFile(join(root, 'A.md'), 'a with [[B]]');
    const bytes = await filesOf(root);
    const state = stateOf(engine);

    const error = await outcomeOf(engine.renameNote('A.md', 'K.md'));

    expect(error).toBeInstanceOf(RenameError);
    expect([(error as RenameError).reason, (error as RenameError).details]).toEqual([
      'stale-note',
      ['A.md'],
    ]);
    expect(await filesOf(root)).toEqual(bytes);
    expect(stateOf(engine)).toEqual(state);
  });

  it.each([
    ['x<b>y.md', '[[x\\<b>y]]'],
    ['x`y`.md', '[[x\\`y\\`]]'],
    ['[a] b.md', '[[\\[a\\] b]]'],
    ['a|b.md', '[[a\\|b]]'],
    ['a#b.md', '[[a\\#b]]'],
    ['m<i> [n] `o` |p| #q.md', '[[m\\<i> \\[n\\] \\`o\\` \\|p\\| \\#q]]'],
  ])(
    'escapes every Markdown character of the new name %j so the rewritten link still resolves',
    async (to, link) => {
      const { root, engine } = await built({ 'A.md': 'a', 'B.md': 'see [[A]]' });

      await engine.renameNote('A.md', to);

      expect(textOf(await filesOf(root))).toEqual({ [to]: 'a', 'B.md': `see ${link}` });
      expect(engine.getProblemLinks()).toEqual([]);
      expect(engine.getEdges()).toEqual([{ from: 'B.md', to }]);
      expect(stateOf(engine)).toEqual(await rebuilt(root));
    },
  );
});
