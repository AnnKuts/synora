import { chmod, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { RenameError, SynoraEngine } from '../../src/index.js';
import { filesOf, stateOf, textOf, vaultWith } from './support/vault-files.js';

const roots: string[] = [];

afterEach(async () => {
  for (const root of roots.splice(0)) {
    await rm(root, { recursive: true, force: true });
  }
});

async function sameFile(folder: string, a: string, b: string): Promise<boolean> {
  await writeFile(join(folder, a), 'probe');
  const found = await stat(join(folder, b)).then(
    () => true,
    () => false,
  );
  await rm(join(folder, a));
  return found;
}

const probe = await vaultWith({});
const caseInsensitive = await sameFile(probe, 'probe.md', 'PROBE.md');
const normalizationInsensitive = await sameFile(probe, 'Café.md', 'Café.md');
await rm(probe, { recursive: true, force: true });

async function built(files: Record<string, string>) {
  const root = await vaultWith(files);
  roots.push(root);
  const engine = new SynoraEngine();
  await engine.build(root);
  return { root, engine };
}

async function rebuilt(root: string) {
  const engine = new SynoraEngine();
  await engine.build(root);
  return stateOf(engine);
}

describe.skipIf(!caseInsensitive)('renaming that changes only the letter case (AUD-06)', () => {
  it('renames note.md to Note.md, rewrites the links and equals a fresh build()', async () => {
    const { root, engine } = await built({
      'note.md': '# note\n[[note]] self\n',
      'Index.md': 'See [[note]] and [[note#Part|label]].\n',
    });
    await chmod(join(root, 'note.md'), 0o640);

    const result = await engine.renameNote('note.md', 'Note.md');

    expect(result).toEqual({
      from: 'note.md',
      to: 'Note.md',
      rewritten: [
        { source: 'Note.md', before: '[[note]]', after: '[[Note]]' },
        { source: 'Index.md', before: '[[note]]', after: '[[Note]]' },
        { source: 'Index.md', before: '[[note#Part|label]]', after: '[[Note#Part|label]]' },
      ],
    });
    expect((await readdir(root)).sort()).toEqual(['Index.md', 'Note.md']);
    expect(textOf(await filesOf(root))).toEqual({
      'Index.md': 'See [[Note]] and [[Note#Part|label]].\n',
      'Note.md': '# note\n[[Note]] self\n',
    });
    expect((await stat(join(root, 'Note.md'))).mode & 0o777).toBe(0o640);
    expect(engine.getNotes().map((note) => note.id)).toEqual(['Index.md', 'Note.md']);
    expect(stateOf(engine)).toEqual(await rebuilt(root));
  });

  it('renames a note in a folder without touching the folder name', async () => {
    const { root, engine } = await built({ 'CS/graph.md': 'g', 'A.md': '[[CS/graph]]' });

    await engine.renameNote('CS/graph.md', 'CS/Graph.md');

    expect(textOf(await filesOf(root))).toEqual({ 'A.md': '[[CS/Graph]]', 'CS/Graph.md': 'g' });
    expect(stateOf(engine)).toEqual(await rebuilt(root));
  });

  it('still refuses a different file whose name differs only in case', async () => {
    const { root, engine } = await built({ 'a/note.md': 'one', 'b/x.md': 'two' });

    const error: unknown = await engine
      .renameNote('b/x.md', 'a/NOTE.md')
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(RenameError);
    expect([(error as RenameError).reason, (error as RenameError).details]).toEqual([
      'destination-exists',
      ['a/NOTE.md'],
    ]);
    expect(textOf(await filesOf(root))).toEqual({ 'a/note.md': 'one', 'b/x.md': 'two' });
  });

  it('refuses a case change of a folder in the path, which would rename the folder', async () => {
    const { root, engine } = await built({ 'CS/graph.md': 'g' });

    const error: unknown = await engine
      .renameNote('CS/graph.md', 'cs/graph.md')
      .catch((caught: unknown) => caught);

    expect((error as RenameError).reason).toBe('destination-exists');
    expect(textOf(await filesOf(root))).toEqual({ 'CS/graph.md': 'g' });
  });
});

describe.skipIf(!normalizationInsensitive)(
  'renaming that changes only the Unicode normalization (AUD-06)',
  () => {
    it('renames an NFD file name to its NFC form', async () => {
      const { root, engine } = await built({ 'Café.md': 'c', 'A.md': '[[Index]]' });

      await engine.renameNote('Café.md', 'Café.md');

      expect(await readdir(root)).toContain('Café.md');
      expect(await readdir(root)).not.toContain('Café.md');
      expect(engine.getNotes().map((note) => note.id)).toEqual(['A.md', 'Café.md']);
      expect(stateOf(engine)).toEqual(await rebuilt(root));
    });
  },
);

describe('case-only rename on a case-sensitive volume', () => {
  it.skipIf(caseInsensitive)('treats Note.md as a new name', async () => {
    const { root, engine } = await built({ 'note.md': 'n' });
    await engine.renameNote('note.md', 'Note.md');
    expect(await readdir(root)).toEqual(['Note.md']);
  });
});
