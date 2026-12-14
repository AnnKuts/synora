import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import fc from 'fast-check';
import { afterEach, describe, expect, it } from 'vitest';
import { RenameError, SynoraEngine } from '../../src/index.js';
import { scanMarkdownFiles } from '../../src/scanner/markdown-scanner.js';
import { runs } from '../support/property.js';
import { scaled } from '../support/timeouts.js';

const roots: string[] = [];

afterEach(async () => {
  for (const root of roots.splice(0)) {
    await rm(root, { recursive: true, force: true });
  }
});

async function folderWith(files: Record<string, string>): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'synora-service-'));
  roots.push(root);
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), content);
  }
  return root;
}

const FILES = {
  'Note.md': 'n',
  'x.md': '[[Note]]',
  '.obsidian/workspace.md': 'settings',
  '.trash/Note.md': 'deleted copy',
  '.git/notes.md': 'git',
  '.synora/cache.md': 'cache',
  'sub/.trash/Old.md': 'nested trash',
  'sub/.git/hooks.md': 'nested git',
  '.hidden/C.md': 'hidden but ordinary',
  '.trashcan/D.md': 'similar name',
  'git/E.md': 'no dot',
  'trash/F.md': 'no dot',
  'sub/.trashx/G.md': 'longer name',
};

const SELECTED = [
  '.hidden/C.md',
  '.trashcan/D.md',
  'Note.md',
  'git/E.md',
  'sub/.trashx/G.md',
  'trash/F.md',
  'x.md',
];

describe('service folders .git, .obsidian, .synora and .trash are not part of the vault (AUD-07)', () => {
  it('the scanner skips them at any depth and keeps every other folder, hidden or not', async () => {
    const root = await folderWith(FILES);

    expect((await scanMarkdownFiles(root)).map((file) => file.relativePath)).toEqual(SELECTED);
  });

  it('build() leaves them out, so a copy in .trash does not make a link ambiguous', async () => {
    const root = await folderWith(FILES);
    const engine = new SynoraEngine();

    await engine.build(root);

    expect(engine.getNotes().map((note) => note.id)).toEqual(SELECTED);
    expect(engine.getLinks()).toEqual([
      expect.objectContaining({
        source: 'x.md',
        text: '[[Note]]',
        status: 'resolved',
        target: 'Note.md',
      }),
    ]);
    expect(engine.getEdges()).toEqual([{ from: 'x.md', to: 'Note.md' }]);
    expect(engine.getDiagnostics()).toEqual([]);
  });

  it('update() ignores files added there and removes a note moved there', async () => {
    const root = await folderWith({ 'Note.md': 'n', 'x.md': '[[Note]]' });
    const engine = new SynoraEngine();
    await engine.build(root);
    await mkdir(join(root, '.trash'));
    await writeFile(join(root, '.trash/Note.md'), 'n');
    await rm(join(root, 'Note.md'));
    await writeFile(join(root, '.obsidian.md'), 'a note, not a folder');

    await engine.update({
      added: ['.obsidian.md', '.trash/Note.md'],
      modified: [],
      deleted: ['Note.md'],
    });

    expect(engine.getNotes().map((note) => note.id)).toEqual(['.obsidian.md', 'x.md']);
    expect(engine.getLinks()).toEqual([
      expect.objectContaining({ source: 'x.md', status: 'unresolved' }),
    ]);
    const fresh = new SynoraEngine();
    await fresh.build(root);
    expect(fresh.getNotes()).toEqual(engine.getNotes());
    expect(fresh.getLinks()).toEqual(engine.getLinks());
  });

  it('renameNote() refuses to move a note into one of them', async () => {
    const root = await folderWith({ 'Note.md': 'n' });
    const engine = new SynoraEngine();
    await engine.build(root);

    for (const to of [
      '.trash/Note.md',
      '.obsidian/Note.md',
      'sub/.git/Note.md',
      '.synora/Note.md',
    ]) {
      const error: unknown = await engine
        .renameNote('Note.md', to)
        .catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(RenameError);
      expect([(error as RenameError).reason, (error as RenameError).details]).toEqual([
        'destination-excluded',
        [to],
      ]);
    }
    expect((await scanMarkdownFiles(root)).map((file) => file.relativePath)).toEqual(['Note.md']);
  });
});

const SERVICE = new Set(['.git', '.obsidian', '.synora', '.trash']);

function selectedBySpecification(path: string): boolean {
  const folders = path.split('/').slice(0, -1);
  return folders.every((folder) => !SERVICE.has(folder));
}

describe('generated folder trees against the written rule (AUD-07)', () => {
  it(
    'build() contains exactly the notes outside service folders',
    async () => {
      const segment = fc.constantFrom(
        '.git',
        '.obsidian',
        '.synora',
        '.trash',
        '.hidden',
        'trash',
        'a',
        '.gitx',
      );
      const path = fc
        .tuple(fc.array(segment, { maxLength: 3 }), fc.constantFrom('A', 'B', '.git', 'trash'))
        .map(([folders, name]) => [...folders, `${name}.md`].join('/'));
      await fc.assert(
        fc.asyncProperty(fc.uniqueArray(path, { maxLength: 8, size: 'max' }), async (paths) => {
          const files = Object.fromEntries(paths.map((notePath) => [notePath, notePath]));
          const root = await folderWith(files);
          const engine = new SynoraEngine();
          await engine.build(root);
          const expected = paths
            .filter(selectedBySpecification)
            .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
          expect(engine.getNotes().map((note) => note.id)).toEqual(expected);
          await rm(root, { recursive: true, force: true });
        }),
        runs(20261207, 50),
      );
    },
    scaled(60_000),
  );
});
