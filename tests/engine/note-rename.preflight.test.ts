import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { RenameError, ScanError, SynoraEngine, UnknownNoteError } from '../../src/index.js';
import { parseNote } from '../../src/knowledge/knowledge-parser.js';
import type { ScannedFile } from '../../src/scanner/markdown-scanner.js';
import { filesOf, stateOf, vaultWith } from './support/vault-files.js';

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function built(
  files: Record<string, string>,
  engine = new SynoraEngine(),
): Promise<{ root: string; engine: SynoraEngine }> {
  const root = await vaultWith(files);
  roots.push(root);
  await engine.build(root);
  return { root, engine };
}

async function rebuilt(root: string): Promise<ReturnType<typeof stateOf>> {
  const fresh = new SynoraEngine();
  await fresh.build(root);
  return stateOf(fresh);
}

async function outcomeOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => null,
    (caught: unknown) => caught,
  );
}

describe('SynoraEngine.renameNote() — checks before the first write (EXT-03, D-047; early final cluster D)', () => {
  it('reports a link source that vanished after build() as not-found, as update() does, and changes nothing', async () => {
    const vault = { 'A.md': 'a', 'B.md': '[[A]]' };
    const renaming = await built(vault);
    const updating = await built(vault);
    await rm(join(renaming.root, 'B.md'));
    await rm(join(updating.root, 'B.md'));
    const bytes = await filesOf(renaming.root);
    const state = stateOf(renaming.engine);

    const renameError = await outcomeOf(renaming.engine.renameNote('A.md', 'K.md'));
    const updateError = await outcomeOf(
      updating.engine.update({ added: [], modified: ['B.md'], deleted: [] }),
    );

    expect(renameError).toBeInstanceOf(ScanError);
    expect(updateError).toBeInstanceOf(ScanError);
    expect((renameError as ScanError).reason).toBe('not-found');
    expect((renameError as ScanError).reason).toBe((updateError as ScanError).reason);
    expect((renameError as ScanError).path).toBe(join(renaming.root, 'B.md'));
    expect(await filesOf(renaming.root)).toEqual(bytes);
    expect(stateOf(renaming.engine)).toEqual(state);
  });

  it('reports a renamed note that vanished after build() as not-found and writes nothing', async () => {
    const { root, engine } = await built({ 'A.md': 'a', 'B.md': '[[A]]' });
    await rm(join(root, 'A.md'));
    const bytes = await filesOf(root);
    const state = stateOf(engine);

    const error = await outcomeOf(engine.renameNote('A.md', 'K.md'));

    expect(error).toBeInstanceOf(ScanError);
    expect([(error as ScanError).reason, (error as ScanError).path]).toEqual([
      'not-found',
      join(root, 'A.md'),
    ]);
    expect(await filesOf(root)).toEqual(bytes);
    expect(stateOf(engine)).toEqual(state);
  });

  it('refuses before any write when a link source of the note has an invalid id', async () => {
    const parse = (file: ScannedFile) => {
      const note = parseNote(file);
      if (file.relativePath !== 'W.md') return note;
      const id = 'we\\ird.md';
      return {
        ...note,
        relativePath: id,
        wikiLinks: note.wikiLinks.map((link) => ({ ...link, source: id })),
      };
    };
    const { root, engine } = await built(
      { 'A.md': 'a', 'W.md': '[[A]]' },
      new SynoraEngine({ parse }),
    );
    const bytes = await filesOf(root);
    const state = stateOf(engine);

    const error = await outcomeOf(engine.renameNote('A.md', 'K.md'));

    expect(error).toBeInstanceOf(RenameError);
    expect([(error as RenameError).reason, (error as RenameError).details]).toEqual([
      'invalid-path',
      ['we\\ird.md'],
    ]);
    expect(await filesOf(root)).toEqual(bytes);
    expect(stateOf(engine)).toEqual(state);
  });

  it('renames next to a file whose name is not a valid id, leaves that file alone and equals a rebuild', async () => {
    const { root, engine } = await built({ 'A.md': 'a', 'we\\ird.md': '[[A]]' });
    const weird = (await filesOf(root)).get('we\\ird.md');

    await engine.renameNote('A.md', 'K.md');

    const files = await filesOf(root);
    expect([...files.keys()]).toEqual(['K.md', 'we\\ird.md']);
    expect(files.get('we\\ird.md')).toEqual(weird);
    expect(stateOf(engine)).toEqual(await rebuilt(root));
    expect(engine.getDiagnostics().map(({ kind, source }) => [kind, source])).toEqual([
      ['invalid-note-id', 'we\\ird.md'],
    ]);
  });

  it('renames a note that links to a file whose name is not a valid id and equals a rebuild', async () => {
    const { root, engine } = await built({ 'A.md': 'x [[we\\\\ird]]', 'we\\ird.md': 'x [[A]]' });

    await engine.renameNote('A.md', 'K.md');

    expect([...(await filesOf(root)).keys()]).toEqual(['K.md', 'we\\ird.md']);
    expect(stateOf(engine)).toEqual(await rebuilt(root));
  });

  it('treats a file whose name is not a valid id as an unknown note and changes nothing', async () => {
    const { root, engine } = await built({ 'we\\ird.md': 'a', 'B.md': '[[we\\\\ird]]' });
    const bytes = await filesOf(root);
    const state = stateOf(engine);

    const error = await outcomeOf(engine.renameNote('we\\ird.md', 'K.md'));

    expect(error).toBeInstanceOf(UnknownNoteError);
    expect(await filesOf(root)).toEqual(bytes);
    expect(stateOf(engine)).toEqual(state);
  });

  it.each(['K\u0000k.md', 'K\ud800k.md', 'K\udc00k.md', 'K\nk.md', 'K\rk.md'])(
    'refuses the destination %j as invalid-path before touching the disk, and the engine equals a rebuild',
    async (to) => {
      const { root, engine } = await built({ 'A.md': 'a', 'B.md': '[[A]]' });
      const bytes = await filesOf(root);

      const error = await outcomeOf(engine.renameNote('A.md', to));

      expect(error).toBeInstanceOf(RenameError);
      expect([(error as RenameError).reason, (error as RenameError).details]).toEqual([
        'invalid-path',
        [to],
      ]);
      expect(await filesOf(root)).toEqual(bytes);
      expect(stateOf(engine)).toEqual(await rebuilt(root));
    },
  );
});
