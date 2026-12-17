import { comparable } from './comparable-snapshot.js';
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { SynoraEngine } from '../../../src/index.js';
import { fileRequestHandlers, RENDERER_ENTRY } from '../electron/protocol.js';
import { openVault, NoteService } from '../note-service.js';
import { FileExplorer } from '../src/components/FileExplorer.js';
import { INITIAL_SESSION, noteSession } from '../src/note-session.js';
import type { NoteContent } from '../src/note-source.js';
import type { SnapshotNote } from '../src/snapshot.js';

const roots: string[] = [];

afterEach(async () => {
  for (const root of roots.splice(0)) {
    await rm(root, { recursive: true, force: true });
  }
});

async function vault(files: Record<string, string>) {
  const root = await mkdtemp(join(tmpdir(), 'synora-menu-'));
  roots.push(root);
  for (const [path, content] of Object.entries(files)) {
    await mkdir(join(root, path, '..'), { recursive: true });
    await writeFile(join(root, path), content);
  }
  const engine = new SynoraEngine();
  await engine.build(root);
  return { root, service: new NoteService(engine, root, 'vault') };
}

describe('NoteService: renaming a note through the engine', () => {
  it('renames the file in its folder and rewrites the links that led to it', async () => {
    const { root, service } = await vault({ 'CS/Old.md': 'old', 'Index.md': 'see [[Old]]' });

    const result = await service.renameNote('CS/Old.md', 'New');

    expect(result.ok && [result.from, result.note.id]).toEqual(['CS/Old.md', 'CS/New.md']);
    expect(await readdir(join(root, 'CS'))).toEqual(['New.md']);
    expect(await readFile(join(root, 'Index.md'), 'utf8')).toBe('see [[New]]');
    expect(result.ok && result.snapshot.edges).toEqual([
      { source: 'Index.md', target: 'CS/New.md' },
    ]);
  });

  it('refuses an unknown note, an invalid or unchanged name and an existing destination, and changes nothing', async () => {
    const { root, service } = await vault({ 'A.md': 'a', 'B.md': 'b' });

    expect(await service.renameNote('Missing.md', 'X')).toEqual({
      ok: false,
      message: 'Missing.md is not a note of this vault',
    });
    expect((await service.renameNote('A.md', 'x/y')).ok).toBe(false);
    expect(await service.renameNote('A.md', 'A')).toEqual({
      ok: false,
      message: 'The name is unchanged',
    });
    expect(await service.renameNote('A.md', 'B')).toEqual({
      ok: false,
      message: 'B.md already exists',
    });
    expect((await readdir(root)).sort()).toEqual(['A.md', 'B.md']);
  });
});

describe('NoteService: what may be revealed in the file manager', () => {
  it('reveals notes, real folders and the vault root only', async () => {
    const { root, service } = await vault({ 'CS/A.md': 'a' });
    const outside = await mkdtemp(join(tmpdir(), 'synora-outside-'));
    roots.push(outside);
    await symlink(outside, join(root, 'Linked'));

    expect(await service.revealPath('CS/A.md')).toBe(join(root, 'CS/A.md'));
    expect(await service.revealPath('CS')).toBe(join(root, 'CS'));
    expect(await service.revealPath('')).toBe(root);
    for (const path of ['Linked', '../x', 'CS/Missing.md', '/etc', 'CS/../..']) {
      expect([path, await service.revealPath(path)]).toEqual([path, null]);
    }
  });
});

describe('rename and reveal IPC', () => {
  it('passes only validated strings from the trusted page', async () => {
    const calls: unknown[][] = [];
    const handlers = fileRequestHandlers(
      {
        renameNote: async (id, name) => {
          calls.push(['rename', id, name]);
          return { ok: false, message: 'x' };
        },
      },
      async (path) => {
        calls.push(['reveal', path]);
      },
      undefined,
    );
    const trusted = { senderFrame: { url: RENDERER_ENTRY } };

    await handlers.rename(trusted, 'A.md', 'B');
    await handlers.reveal(trusted, 'A.md');
    expect(() => handlers.rename(trusted, 'A.md')).toThrow('a note id and a name');
    expect(() => handlers.reveal(trusted, 1)).toThrow('one path');
    expect(() => handlers.reveal({ senderFrame: { url: 'https://example.com/' } }, 'A.md')).toThrow(
      'untrusted',
    );
    expect(calls).toEqual([
      ['rename', 'A.md', 'B'],
      ['reveal', 'A.md'],
    ]);
  });
});

describe('explorer state after a rename', () => {
  const note = (id: string): NoteContent => ({
    id,
    title: id,
    path: id,
    content: '',
    bodyStart: 0,
    readOnly: null,
    baseline: 'h',
  });

  it('follows the renamed note in the selection and the history', () => {
    const opened = noteSession(
      noteSession(
        noteSession(INITIAL_SESSION, {
          type: 'navigate',
          navigation: { kind: 'open', id: 'A.md' },
        }),
        {
          type: 'loaded',
          id: 'A.md',
          result: { ok: true, note: note('A.md') },
        },
      ),
      { type: 'navigate', navigation: { kind: 'open', id: 'B.md' } },
    );

    const renamed = noteSession(opened, { type: 'renamed', from: 'A.md', note: note('C.md') });
    expect([renamed.selectedId, renamed.history]).toEqual(['B.md', ['C.md']]);

    const current = noteSession(renamed, { type: 'renamed', from: 'B.md', note: note('D.md') });
    expect([current.selectedId, current.panel]).toEqual([
      'D.md',
      { kind: 'viewing', note: note('D.md') },
    ]);
  });

  it('shows the rename field in place of the note, filled with its name', () => {
    const notes = [{ id: 'CS/Old.md' }, { id: 'Other.md' }] as SnapshotNote[];
    const html = renderToStaticMarkup(
      <FileExplorer
        notes={notes}
        activeId={null}
        dirty={false}
        onOpen={() => undefined}
        pending={{ kind: 'note', folder: 'CS', error: null, busy: false, renaming: 'CS/Old.md' }}
        onCreate={() => undefined}
        onCancelCreate={() => undefined}
      />,
    );

    expect(html).toContain('aria-label="New name of the note"');
    expect(html).toContain('value="Old"');
    expect(html).not.toContain('title="CS/Old.md"');
    expect(html).toContain('title="Other.md"');
  });
});

describe('duplicating a note', () => {
  it('preserves bytes and re-resolves title, aliases and self-links exactly like a rebuild', async () => {
    const original = 'Курс/Алгоритми.md';
    const copy = 'Курс/Алгоритми copy.md';
    const text =
      '\ufeff---\r\ntitle: Sorting\r\naliases: [Sort]\r\n---\r\n**bold**  \r\n[[Алгоритми]] ![img](pic.png)\r\n';
    const { root } = await vault({
      [original]: text,
      'Index.md': '[[Sorting]] [[Sort]] [[Алгоритми copy]]',
    });
    const service = await openVault(root);
    const result = await service.duplicateNote(original);
    if (!result.ok) throw new Error(result.message);
    expect(result.note.id).toBe(copy);
    for (const path of [original, copy])
      expect(await readFile(join(root, path))).toEqual(Buffer.from(text));
    expect(
      result.snapshot.notes.find((n) => n.id === 'Index.md')?.links.map((l) => l.status),
    ).toEqual(['ambiguous', 'ambiguous', 'resolved']);
    expect(result.snapshot.edges).toEqual(
      expect.arrayContaining([
        { source: original, target: original },
        { source: copy, target: original },
        { source: 'Index.md', target: copy },
      ]),
    );
    expect(await service.syncExternal()).toBeNull();
    expect(comparable(result.snapshot)).toEqual(comparable((await openVault(root)).snapshot()));
    const session = noteSession(INITIAL_SESSION, { type: 'created', note: result.note });
    expect(session.panel.kind).toBe('editing');
    const html = renderToStaticMarkup(
      <FileExplorer
        notes={result.snapshot.notes}
        activeId={session.selectedId}
        onOpen={() => undefined}
        dirty={false}
      />,
    );
    expect(html).toContain(`aria-selected="true" title="${copy}"`);
  });
  it('serializes save and copies, and skips even unindexed collisions', async () => {
    const { root, service } = await vault({ 'A.md': 'old' });
    const initial = await service.read('A.md');
    if (!initial.ok) throw new Error(initial.message);
    await writeFile(join(root, 'A copy.md'), 'external');
    await mkdir(join(root, 'A copy 2.md'));
    const [saved, ...copies] = await Promise.all([
      service.save('A.md', 'new', initial.note.baseline),
      ...Array.from({ length: 3 }, () => service.duplicateNote('A.md')),
    ]);
    expect(saved?.ok).toBe(true);
    expect(copies.map((r) => r.ok && [r.note.id, r.note.content])).toEqual(
      [3, 4, 5].map((i) => [`A copy ${i}.md`, 'new']),
    );
    expect(await readFile(join(root, 'A copy.md'), 'utf8')).toBe('external');
  });
  it('keeps a mixed-ending duplicate read-only and leaves a dirty editor intact', async () => {
    const { service } = await vault({ 'Mixed.md': 'a\r\nb\n', 'Clean.md': 'body' });
    const copy = await service.duplicateNote('Mixed.md');
    const clean = await service.read('Clean.md');
    if (!copy.ok || !clean.ok) throw new Error('Missing note');
    expect(copy.note.readOnly).toBe('mixed-line-endings');
    const created = { type: 'created' as const, note: copy.note };
    expect(noteSession(INITIAL_SESSION, created).panel.kind).toBe('viewing');
    const editing = noteSession(INITIAL_SESSION, { type: 'created', note: clean.note });
    const dirty = noteSession(editing, { type: 'change', text: 'draft' });
    expect(noteSession(dirty, created).panel).toEqual(dirty.panel);
  });
  it('uses exclusive creation even across independent services', async () => {
    const { root, service } = await vault({ 'Algorithms.md': '# Markdown' });
    const second = await openVault(root);
    const copies = await Promise.all(
      [service, second].map((s) => s.duplicateNote('Algorithms.md')),
    );
    expect(copies.map((r) => r.ok && r.note.id).sort()).toEqual([
      'Algorithms copy 2.md',
      'Algorithms copy.md',
    ]);
    for (const r of copies) expect(r.ok && r.note.content).toBe('# Markdown');
  });
  it('rejects traversal and a source replaced by a symbolic link', async () => {
    const { root, service } = await vault({ 'A.md': 'old', 'B.md': 'private' });
    await rm(join(root, 'A.md'));
    await symlink(join(root, 'B.md'), join(root, 'A.md'));
    for (const id of ['A.md', '../B.md', 'missing.md'])
      expect((await service.duplicateNote(id)).ok).toBe(false);
    expect((await readdir(root)).sort()).toEqual(['A.md', 'B.md']);
  });
});
