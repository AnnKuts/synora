import { mkdir, mkdtemp, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { openVault } from '../note-service.js';
import { excludedDirectories } from '../../../src/scanner/markdown-scanner.js';
import { changesBetween, stampNotes, watchFolder } from '../vault-watch.js';
import { SERVICE_DIRECTORIES } from '../vault-policy.js';

const SERVICE = excludedDirectories(SERVICE_DIRECTORIES);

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

describe('service folders in the desktop service and the watcher (AUD-07)', () => {
  it('stamps, folder lists and deletion targets follow the scanner rule', async () => {
    const root = await folder({
      'A.md': 'a',
      '.trash/A.md': 'old',
      '.obsidian/app.md': 'x',
      '.hidden/C.md': 'c',
      'sub/.git/x.md': 'g',
    });
    await mkdir(join(root, '.empty-hidden'));
    const service = await openVault(root);

    expect([...(await stampNotes(root, SERVICE)).keys()].sort()).toEqual(['.hidden/C.md', 'A.md']);
    expect(service.snapshot().notes.map((note) => note.id)).toEqual(['.hidden/C.md', 'A.md']);
    expect(await service.folders()).toEqual(['.empty-hidden', '.hidden', 'sub']);
    expect(await service.deletionTarget('.hidden')).toEqual({
      ok: true,
      absolute: join(root, '.hidden'),
      notes: ['.hidden/C.md'],
      folder: true,
    });
    expect(await service.deletionTarget('.trash')).toEqual({
      ok: false,
      message: '.trash is not a note or folder of this vault',
    });
    expect((await service.createNote('.hidden', 'New')).ok).toBe(true);
    expect(await service.createNote('.obsidian', 'New')).toEqual({
      ok: false,
      message: '.obsidian is not a folder inside the vault',
    });
  });

  it('changes inside service folders do not reach the graph', async () => {
    const root = await folder({ 'A.md': 'a' });
    const service = await openVault(root);
    await mkdir(join(root, '.trash'));
    await writeFile(join(root, '.trash/B.md'), '[[A]]');
    await mkdir(join(root, '.git'));
    await writeFile(join(root, '.git/C.md'), 'c');

    expect(await service.syncExternal()).toBeNull();
  });

  it('does not call back for changes inside service folders only', async () => {
    const root = await folder({ 'A.md': 'a', '.git/index.md': 'i' });
    let calls = 0;
    const stop = watchFolder(root, () => (calls += 1), 100, { excluded: SERVICE });
    await new Promise((resolve) => setTimeout(resolve, 800));
    const settled = calls;
    await writeFile(join(root, '.git/index.md'), 'changed');
    await writeFile(join(root, '.git/HEAD'), 'ref');
    await new Promise((resolve) => setTimeout(resolve, 600));
    const ignored = calls - settled;
    await writeFile(join(root, 'A.md'), 'changed');
    await new Promise((resolve) => setTimeout(resolve, 600));
    stop();

    expect([ignored, calls - settled]).toEqual([0, 1]);
  });
});

describe('a watcher that fails and a vault folder that disappears (AUD-08)', () => {
  it('reports a watcher error, starts watching again and asks for a sync of what it missed', async () => {
    const { EventEmitter } = await import('node:events');
    const watchers: Array<InstanceType<typeof EventEmitter> & { closed: boolean }> = [];
    const open = (() => {
      const watcher = Object.assign(new EventEmitter(), {
        closed: false,
        close() {
          watcher.closed = true;
        },
      });
      watchers.push(watcher);
      return watcher;
    }) as unknown as typeof import('node:fs').watch;
    const events: string[] = [];

    const stop = watchFolder('/vault', () => events.push('sync'), 10, {
      onError: (message) => events.push(`error: ${message}`),
      retryMs: 20,
      open,
    });
    watchers[0]?.emit('error', new Error('EMFILE: too many open files'));
    await new Promise((resolve) => setTimeout(resolve, 80));
    stop();

    expect(events).toEqual(['error: EMFILE: too many open files', 'sync']);
    expect(watchers.map((watcher) => watcher.closed)).toEqual([true, true]);
  });

  it('keeps the graph and the stamps when the vault folder is gone, and finds nothing new when it returns', async () => {
    const { rename: move } = await import('node:fs/promises');
    const root = await folder({ 'A.md': '[[B]]', 'B.md': 'b' });
    const service = await openVault(root);
    const before = service.snapshot();
    await move(root, `${root}-moved`);
    roots.push(`${root}-moved`);

    const gone = await service.syncExternal();
    await move(`${root}-moved`, root);
    const back = await service.syncExternal();

    expect(gone).toEqual({
      changes: { added: [], modified: [], deleted: [] },
      snapshot: before,
      folders: [],
      message: 'The vault folder is no longer available',
    });
    expect(back).toBeNull();
    expect(service.snapshot()).toEqual(before);
  });
});
