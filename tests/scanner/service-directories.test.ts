import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import fc from 'fast-check';
import { afterEach, describe, expect, it } from 'vitest';
import { RenameError, SynoraEngine } from '../../src/index.js';
import { excludedDirectories, scanMarkdownFiles } from '../../src/scanner/markdown-scanner.js';
import { runs } from '../support/property.js';
import { scaled } from '../support/timeouts.js';

const roots: string[] = [];

afterEach(async () => {
  for (const root of roots.splice(0)) {
    await rm(root, { recursive: true, force: true });
  }
});

async function folderFile(root: string, path: string, content: string): Promise<void> {
  await mkdir(dirname(join(root, path)), { recursive: true });
  await writeFile(join(root, path), content);
}

async function folderWith(files: Record<string, string>): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'synora-service-'));
  roots.push(root);
  for (const [path, content] of Object.entries(files)) {
    await folderFile(root, path, content);
  }
  return root;
}

const SERVICE = ['.git', '.obsidian', '.synora', '.trash'];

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

const EVERY_FILE = [
  '.git/notes.md',
  '.hidden/C.md',
  '.obsidian/workspace.md',
  '.synora/cache.md',
  '.trash/Note.md',
  '.trashcan/D.md',
  'Note.md',
  'git/E.md',
  'sub/.git/hooks.md',
  'sub/.trash/Old.md',
  'sub/.trashx/G.md',
  'trash/F.md',
  'x.md',
];

const OUTSIDE_SERVICE = [
  '.hidden/C.md',
  '.trashcan/D.md',
  'Note.md',
  'git/E.md',
  'sub/.trashx/G.md',
  'trash/F.md',
  'x.md',
];

describe('AC-01.1 by default: every .md file is found, in every folder', () => {
  it('the scanner and build() keep files in .git, .obsidian, .synora and .trash', async () => {
    const root = await folderWith(FILES);
    const engine = new SynoraEngine();

    await engine.build(root);

    expect((await scanMarkdownFiles(root)).map((file) => file.relativePath)).toEqual(EVERY_FILE);
    expect(engine.getNotes().map((note) => note.id)).toEqual(EVERY_FILE);
    expect(engine.getLinks()).toEqual([
      {
        source: 'x.md',
        text: '[[Note]]',
        status: 'ambiguous',
        candidates: ['.trash/Note.md', 'Note.md'],
      },
    ]);
  });

  it('update() adds a note in .trash and renameNote() may move a note there', async () => {
    const root = await folderWith({ 'Note.md': 'n' });
    const engine = new SynoraEngine();
    await engine.build(root);
    await folderFile(root, '.trash/Old.md', 'old');

    await engine.update({ added: ['.trash/Old.md'], modified: [], deleted: [] });
    await engine.renameNote('Note.md', '.trash/Note.md');

    expect(engine.getNotes().map((note) => note.id)).toEqual(['.trash/Note.md', '.trash/Old.md']);
  });
});

describe('excluded directories, an engine option the desktop app sets (AUD-07)', () => {
  it('the scanner skips them at any depth and keeps every other folder, hidden or not', async () => {
    const root = await folderWith(FILES);

    const files = await scanMarkdownFiles(root, [], excludedDirectories(SERVICE));

    expect(files.map((file) => file.relativePath)).toEqual(OUTSIDE_SERVICE);
  });

  it('build() leaves them out, so a copy in .trash does not make a link ambiguous', async () => {
    const root = await folderWith(FILES);
    const engine = new SynoraEngine({ excludedDirectories: SERVICE });

    await engine.build(root);

    expect(engine.getNotes().map((note) => note.id)).toEqual(OUTSIDE_SERVICE);
    expect(engine.getLinks()).toEqual([
      { source: 'x.md', text: '[[Note]]', target: 'Note.md', status: 'resolved' },
    ]);
    expect(engine.getEdges()).toEqual([{ from: 'x.md', to: 'Note.md' }]);
    expect(engine.getDiagnostics()).toEqual([]);
  });

  it('update() ignores files added there and removes a note moved there', async () => {
    const root = await folderWith({ 'Note.md': 'n', 'x.md': '[[Note]]' });
    const engine = new SynoraEngine({ excludedDirectories: SERVICE });
    await engine.build(root);
    await folderFile(root, '.trash/Note.md', 'n');
    await rm(join(root, 'Note.md'));
    await writeFile(join(root, '.obsidian.md'), 'a note, not a folder');

    await engine.update({
      added: ['.obsidian.md', '.trash/Note.md'],
      modified: [],
      deleted: ['Note.md'],
    });

    expect(engine.getNotes().map((note) => note.id)).toEqual(['.obsidian.md', 'x.md']);
    expect(engine.getLinks()).toEqual([{ source: 'x.md', text: '[[Note]]', status: 'unresolved' }]);
    const fresh = new SynoraEngine({ excludedDirectories: SERVICE });
    await fresh.build(root);
    expect(fresh.getNotes()).toEqual(engine.getNotes());
    expect(fresh.getLinks()).toEqual(engine.getLinks());
  });

  it('renameNote() refuses to move a note into one of them', async () => {
    const root = await folderWith({ 'Note.md': 'n' });
    const engine = new SynoraEngine({ excludedDirectories: SERVICE });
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

  it.each([[''], ['a/b'], ['.'], ['..'], ['a\\b'], ['x\0y']])(
    'rejects the folder name %j, which is not a single folder name',
    (name) => {
      expect(() => new SynoraEngine({ excludedDirectories: [name] })).toThrow(
        new TypeError(`Invalid excluded directory "${name}": expected one folder name`),
      );
    },
  );
});

function selectedBySpecification(path: string, excluded: ReadonlySet<string>): boolean {
  const folders = path.split('/').slice(0, -1);
  return folders.every((folder) => !excluded.has(folder));
}

describe('generated folder trees and excluded lists against the written rule', () => {
  it(
    'build() contains exactly the notes outside the excluded folders',
    async () => {
      const names = ['.git', '.obsidian', '.synora', '.trash', '.hidden', 'trash', 'a', '.gitx'];
      const path = fc
        .tuple(
          fc.array(fc.constantFrom(...names), { maxLength: 3 }),
          fc.constantFrom('A', 'B', '.git', 'trash'),
        )
        .map(([folders, name]) => [...folders, `${name}.md`].join('/'));
      await fc.assert(
        fc.asyncProperty(
          fc.uniqueArray(path, { maxLength: 8, size: 'max' }),
          fc.subarray(names),
          async (paths, excluded) => {
            const root = await folderWith(
              Object.fromEntries(paths.map((notePath) => [notePath, notePath])),
            );
            const engine = new SynoraEngine({ excludedDirectories: excluded });
            await engine.build(root);
            const expected = paths
              .filter((notePath) => selectedBySpecification(notePath, new Set(excluded)))
              .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
            expect(engine.getNotes().map((note) => note.id)).toEqual(expected);
            await rm(root, { recursive: true, force: true });
          },
        ),
        runs(20261207, 50),
      );
    },
    scaled(60_000),
  );
});
