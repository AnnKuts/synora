import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { SynoraEngine } from '../../../src/index.js';
import { entryRequestHandlers, RENDERER_ENTRY } from '../electron/protocol.js';
import { NoteService } from '../note-service.js';
import { SERVICE_DIRECTORIES } from '../vault-policy.js';
import { folderOf, newEntryPath } from '../src/new-entry.js';
import { INITIAL_SESSION, noteSession } from '../src/note-session.js';
import type { NoteContent } from '../src/note-source.js';
import { buildTree, visibleRows } from '../src/notes-tree.js';

const roots: string[] = [];

afterEach(async () => {
  for (const root of roots.splice(0)) {
    await rm(root, { recursive: true, force: true });
  }
});

async function vault(files: Record<string, string>) {
  const root = await mkdtemp(join(tmpdir(), 'synora-create-'));
  roots.push(root);
  for (const [path, content] of Object.entries(files)) {
    await mkdir(join(root, path, '..'), { recursive: true });
    await writeFile(join(root, path), content);
  }
  const engine = new SynoraEngine({ excludedDirectories: SERVICE_DIRECTORIES });
  await engine.build(root);
  return { root, engine, service: new NoteService(engine, root, 'vault') };
}

describe('names of new notes and folders', () => {
  it('adds .md to a note name, keeps a typed .md and joins the folder', () => {
    expect(newEntryPath('note', '', 'Ideas')).toEqual({ ok: true, path: 'Ideas.md' });
    expect(newEntryPath('note', 'CS', ' Graph.md ')).toEqual({ ok: true, path: 'CS/Graph.md' });
    expect(newEntryPath('folder', 'CS', 'Algorithms')).toEqual({ ok: true, path: 'CS/Algorithms' });
    expect(newEntryPath('note', '', 'Café ünïcode')).toEqual({ ok: true, path: 'Café ünïcode.md' });
  });

  it('refuses empty names, separators, dots, traversal and control characters', () => {
    const refused = ['', '   ', 'a/b', 'a\\b', '.hidden', '..', '.', '../x', 'a\nb', 'a\u0000b'];
    for (const name of refused) {
      expect([name, newEntryPath('note', '', name).ok]).toEqual([name, false]);
      expect([name, newEntryPath('folder', '', name).ok]).toEqual([name, false]);
    }
    expect(newEntryPath('note', '', '')).toEqual({ ok: false, message: 'Enter a name' });
    expect(newEntryPath('note', '', 'a/b')).toEqual({
      ok: false,
      message: 'A name cannot contain / or \\',
    });
  });

  it('finds the folder of a note id', () => {
    expect([folderOf('A.md'), folderOf('CS/Graph.md'), folderOf('a/b/c.md')]).toEqual([
      '',
      'CS',
      'a/b',
    ]);
  });
});

describe('NoteService: creating notes', () => {
  it('creates an empty note, adds it to the graph incrementally and resolves links waiting for it', async () => {
    const { root, service } = await vault({ 'Index.md': 'see [[Ideas]]' });

    const result = await service.createNote('', 'Ideas');

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.note.id).toBe('Ideas.md');
    expect(result.note.content).toBe('');
    expect(await readFile(join(root, 'Ideas.md'), 'utf8')).toBe('');
    expect(result.snapshot.edges).toEqual([{ source: 'Index.md', target: 'Ideas.md' }]);
  });

  it('creates a note inside a folder, also in an empty vault', async () => {
    const { root, service } = await vault({});
    await mkdir(join(root, 'CS'));

    const result = await service.createNote('CS', 'Graph');

    expect(result.ok && result.note.id).toBe('CS/Graph.md');
    expect(result.ok && result.folders).toEqual(['CS']);
  });

  it('never overwrites: an existing note, or a file the graph does not know yet, is refused unchanged', async () => {
    const { root, service } = await vault({ 'A.md': 'a' });
    await writeFile(join(root, 'Late.md'), 'written after the build');

    expect(await service.createNote('', 'A')).toEqual({
      ok: false,
      message: 'A.md already exists',
    });
    expect(await service.createNote('', 'Late')).toEqual({
      ok: false,
      message: 'Late.md already exists',
    });
    expect(await readFile(join(root, 'A.md'), 'utf8')).toBe('a');
    expect(await readFile(join(root, 'Late.md'), 'utf8')).toBe('written after the build');
  });

  it('refuses traversal, missing folders and folders reached through a symbolic link', async () => {
    const { root, service } = await vault({ 'A.md': 'a' });
    const outside = await mkdtemp(join(tmpdir(), 'synora-outside-'));
    roots.push(outside);
    await symlink(outside, join(root, 'Linked'));

    for (const folder of ['..', '../x', 'Missing', 'Linked', '/etc', 'A.md']) {
      const result = await service.createNote(folder, 'Escape');
      expect([folder, result.ok]).toEqual([folder, false]);
    }
    expect(await readdir(outside)).toEqual([]);
    expect((await readdir(root)).sort()).toEqual(['A.md', 'Linked']);
  });
});

describe('NoteService: creating and listing folders', () => {
  it('creates a folder once, lists empty folders and skips service folders and symbolic links', async () => {
    const { root, service } = await vault({ 'CS/A.md': 'a' });
    await mkdir(join(root, '.obsidian'));
    await symlink(join(root, 'CS'), join(root, 'Alias'));

    expect(await service.createFolder('CS', 'Empty')).toEqual({
      ok: true,
      path: 'CS/Empty',
      folders: ['CS', 'CS/Empty'],
    });
    expect(await service.createFolder('CS', 'Empty')).toEqual({
      ok: false,
      message: 'CS/Empty already exists',
    });
    expect(await service.createFolder('Alias', 'X')).toEqual({
      ok: false,
      message: 'Alias is not a folder inside the vault',
    });
    expect(await service.folders()).toEqual(['CS', 'CS/Empty']);
  });
});

describe('creation IPC', () => {
  it('passes only two strings from the trusted page', async () => {
    const calls: string[][] = [];
    const handlers = entryRequestHandlers(
      {
        folders: async () => [],
        createNote: async (folder, name) => {
          calls.push([folder, name]);
          return { ok: false, message: 'x' };
        },
        createFolder: async (parent, name) => {
          calls.push([parent, name]);
          return { ok: false, message: 'x' };
        },
      },
      undefined,
    );
    const trusted = { senderFrame: { url: RENDERER_ENTRY } };

    await handlers.createNote(trusted, 'CS', 'A');
    expect(() => handlers.createNote(trusted, 'CS')).toThrow('a folder and a name');
    expect(() => handlers.createFolder(trusted, 'CS', 1)).toThrow('a parent folder and a name');
    expect(() => handlers.folders({ senderFrame: { url: 'https://example.com/' } })).toThrow(
      'untrusted',
    );
    expect(calls).toEqual([['CS', 'A']]);
  });
});

describe('explorer tree and session for new entries', () => {
  it('shows empty folders next to the folders of notes', () => {
    const rows = visibleRows(buildTree([{ id: 'CS/A.md' }], ['CS/Empty', 'Drafts']), new Set());
    expect(
      rows.map(({ node, depth }) => [node.kind === 'file' ? node.id : node.path, depth]),
    ).toEqual([
      ['CS', 0],
      ['CS/Empty', 1],
      ['CS/A.md', 1],
      ['Drafts', 0],
    ]);
  });

  it('opens a created note in the editor, or asks first when the open note has unsaved changes', () => {
    const note: NoteContent = {
      id: 'New.md',
      title: 'New',
      path: 'New.md',
      content: '',
      bodyStart: 0,
      readOnly: null,
      baseline: 'h',
    };
    const created = noteSession(INITIAL_SESSION, { type: 'created', note });
    expect([created.selectedId, created.panel.kind]).toEqual(['New.md', 'editing']);

    const dirty = noteSession(created, { type: 'change', text: 'unsaved' });
    const other = noteSession(dirty, { type: 'created', note: { ...note, id: 'Other.md' } });
    expect([other.selectedId, other.pending]).toEqual(['New.md', { kind: 'open', id: 'Other.md' }]);
  });
});
