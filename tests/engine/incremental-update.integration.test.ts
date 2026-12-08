import { chmod, mkdir, mkdtemp, rename, rm, symlink, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isMainThread } from 'node:worker_threads';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type FileChanges,
  ScanError,
  SynoraEngine,
  UnsupportedOperationError,
} from '../../src/index.js';
import { parseNote } from '../../src/knowledge/knowledge-parser.js';
import { LinkResolver } from '../../src/resolver/link-resolver.js';
import type { ScannedFile } from '../../src/scanner/markdown-scanner.js';

const runsAsRoot = typeof process.getuid === 'function' && process.getuid() === 0;

let root: string;
let parsed: string[];
let engine: SynoraEngine;

async function write(files: Record<string, string>): Promise<void> {
  for (const [relativePath, content] of Object.entries(files)) {
    await mkdir(join(root, relativePath, '..'), { recursive: true });
    await writeFile(join(root, relativePath), content);
  }
}

function changes(partial: Partial<FileChanges>): FileChanges {
  return { added: [], modified: [], deleted: [], ...partial };
}

function snapshot() {
  return structuredClone({
    notes: engine.getNotes(),
    links: engine.getLinks(),
    edges: engine.getEdges(),
    diagnostics: engine.getDiagnostics(),
  });
}

function linkTable(): string[] {
  return engine.getLinks().map((link) => {
    const result =
      link.status === 'resolved'
        ? link.target
        : link.status === 'ambiguous'
          ? link.candidates.join('|')
          : '-';
    return `${link.source} ${link.text} ${link.status} ${result}`;
  });
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'synora-update-'));
  parsed = [];
  engine = new SynoraEngine({
    parse: (file: ScannedFile) => {
      parsed.push(file.relativePath);
      return parseNote(file);
    },
  });
  await write({
    'A.md': 'See [[B]] and [[C]].\n',
    'C.md': '---\ntitle: Sea\n---\nBack to [[A]].\n',
    'Notes/D.md': 'Alone.\n',
  });
  await engine.build(root);
  parsed = [];
});

afterEach(async () => {
  await chmod(join(root, 'Notes'), 0o755).catch(() => undefined);
  await rm(root, { recursive: true, force: true });
});

describe('SynoraEngine.update() — file-level changes on real files (US-11)', () => {
  it('AC-11.1, AC-11.5: adds a file, parses only it, and resolves the link that was waiting for it', async () => {
    await write({ 'B.md': 'Points to [[C]].\n' });

    await engine.update(changes({ added: ['B.md'] }));

    expect(parsed).toEqual(['B.md']);
    expect(engine.getNotes().map((note) => note.id)).toEqual([
      'A.md',
      'B.md',
      'C.md',
      'Notes/D.md',
    ]);
    expect(linkTable()).toEqual([
      'A.md [[B]] resolved B.md',
      'A.md [[C]] resolved C.md',
      'B.md [[C]] resolved C.md',
      'C.md [[A]] resolved A.md',
    ]);
    expect(engine.getIncoming('C.md')).toEqual(expect.arrayContaining(['A.md', 'B.md']));
    expect(engine.getDegree('C.md')).toEqual({ inDegree: 2, outDegree: 1 });
  });

  it('AC-11.2, AC-11.5: re-parses a modified file once and replaces its metadata, links and edges', async () => {
    await write({
      'C.md': '---\ntitle: Ocean\naliases: [Sea]\n---\nNow [[Notes/D]] twice: [[Notes/D]].\n',
    });

    await engine.update(changes({ modified: ['C.md'] }));

    expect(parsed).toEqual(['C.md']);
    expect(engine.getNotes().find((note) => note.id === 'C.md')).toMatchObject({
      title: 'Ocean',
      aliases: ['Sea'],
    });
    expect(linkTable()).toEqual([
      'A.md [[B]] unresolved -',
      'A.md [[C]] resolved C.md',
      'C.md [[Notes/D]] resolved Notes/D.md',
      'C.md [[Notes/D]] resolved Notes/D.md',
    ]);
    expect(engine.getOutgoing('C.md')).toEqual(['Notes/D.md']);
    expect(engine.getIncoming('A.md')).toEqual([]);
    expect(engine.getIncoming('C.md')).toEqual(['A.md']);
  });

  it('AC-11.3: removes a deleted file with its edges and marks links to it unresolved without parsing anything', async () => {
    await rm(join(root, 'C.md'));

    await engine.update(changes({ deleted: ['C.md'] }));

    expect(parsed).toEqual([]);
    expect(engine.getNotes().map((note) => note.id)).toEqual(['A.md', 'Notes/D.md']);
    expect(linkTable()).toEqual(['A.md [[B]] unresolved -', 'A.md [[C]] unresolved -']);
    expect(engine.getEdges()).toEqual([]);
  });

  it.skipIf(runsAsRoot)(
    'AC-11.5: never reads unchanged files (an unreadable unchanged folder does not matter)',
    async () => {
      await chmod(join(root, 'Notes'), 0o000);
      await write({ 'A.md': 'Only [[C]].\n' });

      await engine.update(changes({ modified: ['A.md'] }));

      expect(parsed).toEqual(['A.md']);
      expect(linkTable()).toEqual(['A.md [[C]] resolved C.md', 'C.md [[A]] resolved A.md']);
    },
  );

  it('AC-02.4: keeps a changed note with broken YAML, records the diagnostic and extracts its links', async () => {
    await write({ 'A.md': '---\ntitle: [unclosed\n---\nStill [[C]].\n' });

    await engine.update(changes({ modified: ['A.md'] }));

    expect(engine.getNotes().find((note) => note.id === 'A.md')?.title).toBe('A');
    expect(
      engine.getDiagnostics().map((diagnostic) => [diagnostic.source, diagnostic.kind]),
    ).toEqual([['A.md', 'yaml-syntax-error']]);
    expect(linkTable()).toEqual(['A.md [[C]] resolved C.md', 'C.md [[A]] resolved A.md']);
  });

  it('accepts names written in another Unicode form (NFC keys, syntax §3.5)', async () => {
    await write({ 'Café.md': 'Back to [[A]].\n', 'A.md': 'See [[Café]].\n' });

    await engine.update(changes({ added: ['Café.md'], modified: ['A.md'] }));

    expect(linkTable()).toEqual([
      'A.md [[Café]] resolved Café.md',
      'C.md [[A]] resolved A.md',
      'Café.md [[A]] resolved A.md',
    ]);
  });
});

describe('SynoraEngine.update() — failures leave the previous state (D-028)', () => {
  it('rejects with ScanError not-found for a changed file that cannot be read, and applies nothing', async () => {
    const before = snapshot();
    await write({ 'B.md': 'New [[A]].\n' });

    const result = engine.update(
      changes({ added: ['B.md'], modified: ['Gone.md'], deleted: ['Notes/D.md'] }),
    );

    await expect(result).rejects.toBeInstanceOf(ScanError);
    await expect(result).rejects.toMatchObject({
      reason: 'not-found',
      path: join(root, 'Gone.md'),
    });
    expect(snapshot()).toEqual(before);
    expect(parsed).toEqual([]);
  });

  it.skipIf(runsAsRoot)(
    'rejects with ScanError unreadable for a changed file without read permission',
    async () => {
      const before = snapshot();
      await chmod(join(root, 'A.md'), 0o000);

      const result = engine.update(changes({ modified: ['A.md'] }));

      await expect(result).rejects.toMatchObject({ name: 'ScanError', reason: 'unreadable' });
      await chmod(join(root, 'A.md'), 0o644);
      expect(snapshot()).toEqual(before);
    },
  );

  it.each([
    ['/A.md', 'absolute'],
    ['../A.md', 'outside the root'],
    ['Notes\\D.md', 'backslash separator'],
    ['A', 'no .md'],
    ['Notes//D.md', 'empty segment'],
  ])('rejects the invalid path %j (%s) with TypeError before reading anything', async (path) => {
    const before = snapshot();

    await expect(engine.update(changes({ modified: [path] }))).rejects.toThrowError(
      `Invalid changed path "${path}"`,
    );
    expect(snapshot()).toEqual(before);
    expect(parsed).toEqual([]);
  });

  it('rejects a path listed more than once', async () => {
    await expect(
      engine.update(changes({ modified: ['A.md'], deleted: ['A.md'] })),
    ).rejects.toThrowError('Changed path "A.md" is listed more than once');
  });

  it('rejects update() before the first successful build', async () => {
    const fresh = new SynoraEngine();

    await expect(fresh.update(changes({ added: ['A.md'] }))).rejects.toBeInstanceOf(
      UnsupportedOperationError,
    );
    expect(fresh.getNotes()).toEqual([]);
  });
});

function comparable(target: SynoraEngine) {
  return {
    notes: target.getNotes(),
    links: target.getLinks(),
    edges: target
      .getEdges()
      .map(({ from, to }) => `${from}->${to}`)
      .sort(),
    diagnostics: target.getDiagnostics(),
  };
}

async function rebuilt(): Promise<ReturnType<typeof comparable>> {
  const fresh = new SynoraEngine();
  await fresh.build(root);
  return comparable(fresh);
}

describe('SynoraEngine.update() — same notes root and file selection as build()', () => {
  it.skipIf(!isMainThread)(
    'keeps reading the vault that build() resolved, even after the working directory changes',
    async () => {
      const parent = await mkdtemp(join(tmpdir(), 'synora-cwd-'));
      const original = process.cwd();
      try {
        for (const [folder, target] of [
          ['first', 'First'],
          ['second', 'Second'],
        ] as const) {
          await mkdir(join(parent, folder, 'vault'), { recursive: true });
          await writeFile(join(parent, folder, 'vault', 'A.md'), `[[${target}]]\n`);
        }
        const relative = new SynoraEngine();
        process.chdir(join(parent, 'first'));
        await relative.build('vault');
        await writeFile(join(parent, 'first', 'vault', 'A.md'), '[[First changed]]\n');
        process.chdir(join(parent, 'second'));

        await relative.update(changes({ modified: ['A.md'] }));

        expect(relative.getLinks().map((link) => link.text)).toEqual(['[[First changed]]']);
      } finally {
        process.chdir(original);
        await rm(parent, { recursive: true, force: true });
      }
    },
  );

  it('keeps the previous root when a later build() fails', async () => {
    await expect(engine.build(join(root, 'missing'))).rejects.toBeInstanceOf(ScanError);
    await write({ 'B.md': 'Still the first vault.\n' });

    await engine.update(changes({ added: ['B.md'] }));

    expect(engine.getNotes().map((note) => note.id)).toContain('B.md');
  });

  it('ignores symbolic links to files and folders exactly as build() does', async () => {
    await symlink(join(root, 'C.md'), join(root, 'Alias.md'));
    await symlink(join(root, 'Notes'), join(root, 'Linked'));

    await engine.update(changes({ added: ['Alias.md', 'Linked/D.md'] }));

    expect(engine.getNotes().map((note) => note.id)).toEqual(['A.md', 'C.md', 'Notes/D.md']);
    expect(parsed).toEqual([]);
    expect(comparable(engine)).toEqual(await rebuilt());
  });

  it('removes a note whose file was replaced by a symbolic link, as a rebuild would', async () => {
    await unlink(join(root, 'C.md'));
    await symlink(join(root, 'A.md'), join(root, 'C.md'));

    await engine.update(changes({ modified: ['C.md'] }));

    expect(engine.getNotes().map((note) => note.id)).toEqual(['A.md', 'Notes/D.md']);
    expect(comparable(engine)).toEqual(await rebuilt());
  });

  it.skipIf(runsAsRoot)(
    'still rejects with ScanError when a changed file lies in an unreadable folder',
    async () => {
      const before = snapshot();
      await write({ 'Notes/E.md': 'New.\n' });
      await chmod(join(root, 'Notes'), 0o000);

      await expect(engine.update(changes({ added: ['Notes/E.md'] }))).rejects.toMatchObject({
        name: 'ScanError',
        reason: 'unreadable',
      });
      expect(snapshot()).toEqual(before);
    },
  );
});

describe('SynoraEngine.update() — dependent links on real files (AC-11.4, AC-11.7, AC-11.8)', () => {
  beforeEach(async () => {
    await write({
      'Index.md': 'See [[A]], [[Sea]] and [[Archive]].\n',
      'Archive/Old.md': '---\ntitle: Archive\n---\nOld notes, see [[Index]].\n',
      'Unrelated.md': 'Only [[Notes/D]] and [[Nowhere]].\n',
    });
    await engine.build(root);
    parsed = [];
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function resolvedDuring(run: () => Promise<void>): Promise<string[]> {
    const spy = vi.spyOn(LinkResolver.prototype, 'resolve');
    return run().then(() =>
      spy.mock.calls.map(([occurrence]) => `${occurrence.source} ${occurrence.raw}`).sort(),
    );
  }

  it('AC-11.8: a body-only edit parses one file and resolves only its own links', async () => {
    await write({ 'Unrelated.md': 'Now [[Notes/D]], [[Index]] and [[Nowhere]].\n' });

    const calls = await resolvedDuring(() =>
      engine.update(changes({ modified: ['Unrelated.md'] })),
    );

    expect(parsed).toEqual(['Unrelated.md']);
    expect(calls).toEqual([
      'Unrelated.md [[Index]]',
      'Unrelated.md [[Notes/D]]',
      'Unrelated.md [[Nowhere]]',
    ]);
    expect(comparable(engine)).toEqual(await rebuilt());
  });

  it('AC-11.4, AC-11.8: a title change re-resolves only the links that use the old or the new title', async () => {
    await write({ 'C.md': '---\ntitle: Ocean\n---\nBack to [[A]].\n' });

    const calls = await resolvedDuring(() => engine.update(changes({ modified: ['C.md'] })));

    expect(parsed).toEqual(['C.md']);
    expect(calls).toEqual(['C.md [[A]]', 'Index.md [[Sea]]']);
    expect(engine.getLinks().find((link) => link.text === '[[Sea]]')).toMatchObject({
      status: 'unresolved',
    });
    expect(comparable(engine)).toEqual(await rebuilt());
  });

  it('AC-11.7: a renamed file is processed as deletion plus addition and matches a rebuild', async () => {
    await mkdir(join(root, 'Library'));
    await rename(join(root, 'Archive', 'Old.md'), join(root, 'Library', 'Kept.md'));

    const calls = await resolvedDuring(() =>
      engine.update(changes({ deleted: ['Archive/Old.md'], added: ['Library/Kept.md'] })),
    );

    expect(parsed).toEqual(['Library/Kept.md']);
    expect(calls).toEqual(['Index.md [[Archive]]', 'Library/Kept.md [[Index]]']);
    expect(engine.getNotes().map((note) => note.id)).not.toContain('Archive/Old.md');
    expect(engine.getLinks().find((link) => link.text === '[[Archive]]')).toEqual({
      status: 'resolved',
      text: '[[Archive]]',
      source: 'Index.md',
      target: 'Library/Kept.md',
    });
    expect(engine.getIncoming('Index.md')).toEqual(['Library/Kept.md']);
    expect(comparable(engine)).toEqual(await rebuilt());
  });

  it('AC-11.4: a new note with an existing file name makes a resolved link ambiguous, and deleting it resolves it again', async () => {
    await write({ 'Notes/A.md': 'Second A.\n' });

    await engine.update(changes({ added: ['Notes/A.md'] }));
    expect(engine.getLinks().find((link) => link.text === '[[A]]')).toMatchObject({
      status: 'ambiguous',
      candidates: ['A.md', 'Notes/A.md'],
    });
    expect(comparable(engine)).toEqual(await rebuilt());

    await rm(join(root, 'Notes', 'A.md'));
    await engine.update(changes({ deleted: ['Notes/A.md'] }));
    expect(engine.getLinks().find((link) => link.text === '[[A]]')).toMatchObject({
      status: 'resolved',
      target: 'A.md',
    });
    expect(comparable(engine)).toEqual(await rebuilt());
  });

  it('an empty update parses and resolves nothing', async () => {
    const before = snapshot();

    const calls = await resolvedDuring(() => engine.update(changes({})));

    expect([parsed, calls]).toEqual([[], []]);
    expect(snapshot()).toEqual(before);
  });
});
