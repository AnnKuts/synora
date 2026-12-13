import { mkdir, mkdtemp, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { openVault } from '../note-service.js';
import { changesBetween, stampNotes, watchFolder } from '../vault-watch.js';

const roots: string[] = [];
afterEach(async () => {
  for (const root of roots.splice(0)) {
    await rm(root, { recursive: true, force: true });
  }
});

async function folder(files: Record<string, string>): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'synora-watch-'));
  roots.push(root);
  for (const [path, content] of Object.entries(files)) {
    await mkdir(join(root, path, '..'), { recursive: true });
    await writeFile(join(root, path), content);
  }
  return root;
}

describe('file stamps and changes', () => {
  it('stamps Markdown notes only, without following symbolic links', async () => {
    const root = await folder({ 'A.md': 'a', 'CS/B.md': 'b', 'img.png': 'x', '.hidden/C.md': 'c' });
    const outside = await folder({ 'D.md': 'd' });
    await symlink(outside, join(root, 'Linked'));

    expect([...(await stampNotes(root)).keys()].sort()).toEqual([
      '.hidden/C.md',
      'A.md',
      'CS/B.md',
    ]);
  });

  it('turns stamp differences into added, modified and deleted notes; a rename is a delete and an add', () => {
    const before = new Map([
      ['A.md', '1:1'],
      ['B.md', '1:1'],
      ['C.md', '1:1'],
    ]);
    const after = new Map([
      ['A.md', '1:1'],
      ['B.md', '2:5'],
      ['D.md', '1:1'],
    ]);

    expect(changesBetween(before, after)).toEqual({
      added: ['D.md'],
      modified: ['B.md'],
      deleted: ['C.md'],
    });
    expect(changesBetween(before, new Map(before))).toBeNull();
  });
});

describe('NoteService: following outside changes', () => {
  it('applies created, edited, renamed and deleted notes through the incremental update', async () => {
    const root = await folder({ 'A.md': 'see [[B]]', 'B.md': 'b', 'C.md': 'c' });
    const service = await openVault(root);

    await writeFile(join(root, 'New.md'), 'new [[A]]');
    await writeFile(join(root, 'B.md'), 'b changed [[C]]');
    await rename(join(root, 'C.md'), join(root, 'Moved.md'));
    const change = await service.syncExternal();

    expect(change?.changes).toEqual({
      added: ['Moved.md', 'New.md'],
      modified: ['B.md'],
      deleted: ['C.md'],
    });
    expect(change?.snapshot.notes.map((note) => note.id)).toEqual([
      'A.md',
      'B.md',
      'Moved.md',
      'New.md',
    ]);
    expect(change?.snapshot.edges).toEqual(
      expect.arrayContaining([
        { source: 'A.md', target: 'B.md' },
        { source: 'New.md', target: 'A.md' },
      ]),
    );
    expect(await service.syncExternal()).toBeNull();
  });

  it('does not report its own saves, creations, renames or deletions again', async () => {
    const root = await folder({ 'A.md': 'a', 'B.md': '[[A]]' });
    const service = await openVault(root);
    const opened = await service.read('A.md');
    if (!opened.ok) throw new Error(opened.message);

    await service.save('A.md', 'a saved', opened.note.baseline);
    await service.createNote('', 'C');
    await service.renameNote('C.md', 'D');
    await rm(join(root, 'D.md'));
    await service.removed(['D.md']);

    expect(await service.syncExternal()).toBeNull();
  });
});

describe('watching a folder', () => {
  it('calls back once after a burst of changes and stops when closed', async () => {
    const root = await folder({ 'A.md': 'a' });
    let calls = 0;
    const stop = watchFolder(root, () => (calls += 1), 150);
    await new Promise((resolve) => setTimeout(resolve, 100));
    for (const name of ['B.md', 'C.md', 'D.md']) {
      await writeFile(join(root, name), name);
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
    stop();
    const afterStop = calls;
    await writeFile(join(root, 'E.md'), 'e');
    await new Promise((resolve) => setTimeout(resolve, 400));

    expect(afterStop).toBe(1);
    expect(calls).toBe(1);
  });
});
