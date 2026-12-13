import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { SynoraEngine } from '../../../src/index.js';
import { pathRequestHandler, RENDERER_ENTRY } from '../electron/protocol.js';
import { NoteService } from '../note-service.js';
import { INITIAL_SESSION, noteSession } from '../src/note-session.js';
import type { NoteContent } from '../src/note-source.js';

const roots: string[] = [];
afterEach(async () => {
  for (const root of roots.splice(0)) {
    await rm(root, { recursive: true, force: true });
  }
});

async function vault(files: Record<string, string>) {
  const root = await mkdtemp(join(tmpdir(), 'synora-delete-'));
  roots.push(root);
  for (const [path, content] of Object.entries(files)) {
    await mkdir(join(root, path, '..'), { recursive: true });
    await writeFile(join(root, path), content);
  }
  const engine = new SynoraEngine();
  await engine.build(root);
  return { root, service: new NoteService(engine, root, 'vault') };
}

describe('deleting notes and folders', () => {
  it('names the note or every note inside a folder, and refuses the vault, links and outside paths', async () => {
    const { root, service } = await vault({ 'A.md': 'a', 'CS/B.md': 'b', 'CS/Deep/C.md': 'c' });
    const outside = await mkdtemp(join(tmpdir(), 'synora-outside-'));
    roots.push(outside);
    await symlink(outside, join(root, 'Linked'));

    expect(await service.deletionTarget('A.md')).toEqual({
      ok: true,
      absolute: join(root, 'A.md'),
      notes: ['A.md'],
      folder: false,
    });
    expect(await service.deletionTarget('CS')).toEqual({
      ok: true,
      absolute: join(root, 'CS'),
      notes: ['CS/B.md', 'CS/Deep/C.md'],
      folder: true,
    });
    for (const path of ['', '..', '../x', 'Linked', 'Missing.md', '/etc']) {
      expect([path, (await service.deletionTarget(path)).ok]).toEqual([path, false]);
    }
  });

  it('removes the deleted notes from the graph and keeps links to them as unresolved', async () => {
    const { root, service } = await vault({
      'A.md': 'see [[B]] and [[C]]',
      'CS/B.md': 'b',
      'CS/C.md': 'c',
    });
    await rm(join(root, 'CS'), { recursive: true });

    const result = await service.removed(['CS/B.md', 'CS/C.md']);

    expect(result.ok && result.deleted).toEqual(['CS/B.md', 'CS/C.md']);
    expect(result.ok && result.snapshot.notes.map((note) => note.id)).toEqual(['A.md']);
    expect(result.ok && result.snapshot.edges).toEqual([]);
    expect(result.ok && result.folders).toEqual([]);
    expect(await readFile(join(root, 'A.md'), 'utf8')).toBe('see [[B]] and [[C]]');
    expect(await readdir(root)).toEqual(['A.md']);
  });

  it('accepts one path from the trusted page only', async () => {
    const handle = pathRequestHandler(async (path) => path.length, undefined);
    const trusted = { senderFrame: { url: RENDERER_ENTRY } };

    expect(await handle(trusted, 'A.md')).toBe(4);
    await expect(handle(trusted)).rejects.toThrow('one path');
    await expect(handle({ senderFrame: { url: 'https://example.com/' } }, 'A.md')).rejects.toThrow(
      'untrusted',
    );
  });

  it('closes a deleted open note, even with unsaved changes, and drops it from the history', () => {
    const note: NoteContent = {
      id: 'CS/B.md',
      title: 'B',
      path: 'CS/B.md',
      content: 'b',
      bodyStart: 0,
      readOnly: null,
      baseline: 'h',
    };
    const open = noteSession(INITIAL_SESSION, { type: 'created', note });
    const dirty = noteSession(open, { type: 'change', text: 'changed' });

    const after = noteSession(dirty, { type: 'removed', ids: ['CS/B.md'] });
    expect([after.selectedId, after.panel, after.pending]).toEqual([null, { kind: 'empty' }, null]);
    const other = noteSession(dirty, { type: 'removed', ids: ['A.md'] });
    expect(other.selectedId).toBe('CS/B.md');
  });
});
