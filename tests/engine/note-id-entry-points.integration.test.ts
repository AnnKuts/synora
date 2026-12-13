import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { RenameError, ScanError, SynoraEngine } from '../../src/index.js';
import { filesOf, stateOf, vaultWith } from './support/vault-files.js';

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function vault(files: Record<string, string>): Promise<string> {
  const root = await vaultWith(files);
  roots.push(root);
  return root;
}

async function built(
  files: Record<string, string>,
): Promise<{ root: string; engine: SynoraEngine }> {
  const root = await vault(files);
  const engine = new SynoraEngine();
  await engine.build(root);
  return { root, engine };
}

const NAMES: readonly (readonly [string, boolean])[] = [
  ['we\\ird.md', false],
  ['a\nb.md', false],
  ['a\rb.md', false],
  ['.md', false],
  ['dir/.md', false],
  ['a.mdx.md', true],
  ['x.md/Note.md', true],
  ['\u{1F600} emoji.md', true],
  ['Ａ.md', true],
];

describe('build(), update() and renameNote() agree on note ids', () => {
  it.each(NAMES)(
    'build() takes %j as a note only if it is a valid id, and reports it otherwise',
    async (name, valid) => {
      const { engine } = await built({ 'A.md': 'a', [name]: '[[A]]' });

      const ids = engine.getNotes().map((note) => note.id);
      const reported = engine
        .getDiagnostics()
        .filter((diagnostic) => diagnostic.kind === 'invalid-note-id');

      if (valid) {
        expect(ids).toEqual(['A.md', name].sort((a, b) => (a < b ? -1 : 1)));
        expect(engine.getEdges()).toEqual([{ from: name, to: 'A.md' }]);
        expect(reported).toEqual([]);
      } else {
        expect(ids).toEqual(['A.md']);
        expect(engine.getEdges()).toEqual([]);
        expect(reported).toEqual([
          {
            kind: 'invalid-note-id',
            message: `"${name}" is not a valid note id and was not added to the graph`,
            span: { start: 0, end: 0 },
            source: name,
          },
        ]);
      }
    },
  );

  it.each(NAMES)(
    'update() adds %j only if it is a valid id, and leaves the engine unchanged otherwise',
    async (name, valid) => {
      const { root, engine } = await built({ 'A.md': 'a' });
      await mkdir(dirname(join(root, name)), { recursive: true });
      await writeFile(join(root, name), '[[A]]');
      const before = stateOf(engine);

      const outcome = await engine.update({ added: [name], modified: [], deleted: [] }).then(
        () => null,
        (caught: unknown) => caught,
      );

      if (valid) {
        expect(outcome).toBeNull();
        expect(engine.getNotes().map((note) => note.id)).toContain(name);
        expect(engine.getEdges()).toEqual([{ from: name, to: 'A.md' }]);
      } else {
        expect(outcome).toBeInstanceOf(TypeError);
        expect((outcome as TypeError).message).toBe(
          `Invalid changed path "${name}": expected a path relative to the notes root, with "/" separators and ".md"`,
        );
        expect(stateOf(engine)).toEqual(before);
      }
    },
  );

  it.each(NAMES)(
    'renameNote() moves a note to %j only if it is a valid id, and changes nothing otherwise',
    async (name, valid) => {
      const { root, engine } = await built({ 'A.md': 'a', 'B.md': '[[A]]' });
      const bytes = await filesOf(root);
      const before = stateOf(engine);

      const outcome = await engine.renameNote('A.md', name).then(
        (result) => result,
        (caught: unknown) => caught,
      );

      if (valid) {
        expect(outcome).toMatchObject({ from: 'A.md', to: name });
        expect([...(await filesOf(root)).keys()]).toContain(name);
        const rebuilt = new SynoraEngine();
        await rebuilt.build(root);
        expect(stateOf(engine)).toEqual(stateOf(rebuilt));
      } else {
        expect(outcome).toBeInstanceOf(RenameError);
        expect((outcome as RenameError).reason).toBe('invalid-path');
        expect(await filesOf(root)).toEqual(bytes);
        expect(stateOf(engine)).toEqual(before);
      }
    },
  );

  it.each(['a\0b.md', '\uD800.md', 'x\uDFFF.md'])(
    'update() and renameNote() reject %j, a name that cannot be stored in a folder, before touching the disk',
    async (name) => {
      const { root, engine } = await built({ 'A.md': 'a' });
      const bytes = await filesOf(root);
      const before = stateOf(engine);

      await expect(engine.update({ added: [name], modified: [], deleted: [] })).rejects.toThrow(
        TypeError,
      );
      const error: unknown = await engine
        .renameNote('A.md', name)
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(RenameError);
      expect((error as RenameError).reason).toBe('invalid-path');
      expect(await filesOf(root)).toEqual(bytes);
      expect(stateOf(engine)).toEqual(before);
    },
  );

  it('clears a stale invalid-note-id diagnostic on update() after the invalid file is deleted', async () => {
    const { root, engine } = await built({ 'A.md': 'a', '.md': 'invalid' });
    expect(engine.getDiagnostics().map((d) => [d.kind, d.source])).toEqual([
      ['invalid-note-id', '.md'],
    ]);

    await rm(join(root, '.md'));
    await engine.update({ added: [], modified: [], deleted: [] });

    expect(engine.getDiagnostics()).toEqual([]);
  });

  it('does not create a case-variant duplicate note on update() when only another casing exists', async () => {
    const { engine } = await built({ 'A.md': 'a' });
    const before = stateOf(engine);

    const error: unknown = await engine
      .update({ added: ['a.md'], modified: [], deleted: [] })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ScanError);
    expect((error as ScanError).reason).toBe('not-found');
    expect(stateOf(engine)).toEqual(before);
  });
});
