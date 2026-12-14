import { describe, expect, it } from 'vitest';
import { overwrite, renameBlocker, restore } from '../src/conflict-actions.js';
import type { NoteContent, NoteSource } from '../src/note-source.js';
import { INITIAL_SESSION, type NoteAction, noteSession } from '../src/note-session.js';
import type { GraphSnapshot } from '../src/snapshot.js';

function note(id: string, content: string, baseline: string): NoteContent {
  return { id, title: id, path: id, content, bodyStart: 0, readOnly: null, baseline };
}

const SNAPSHOT = { vaultName: 'v', notes: [], edges: [] } as unknown as GraphSnapshot;

function harness(source: NoteSource) {
  const actions: NoteAction[] = [];
  const snapshots: GraphSnapshot[] = [];
  return {
    actions,
    snapshots,
    context: {
      source,
      dispatch: (a: NoteAction) => {
        actions.push(a);
      },
      onSnapshot: (s: GraphSnapshot) => snapshots.push(s),
    },
  };
}

describe('overwriting the version on disk after a confirmed choice (AUD-04)', () => {
  it('saves against the baseline of the disk version the user confirmed', async () => {
    const calls: string[] = [];
    const saved = note('A.md', 'mine', 'h-mine');
    const { actions, snapshots, context } = harness({
      readNote: async () => ({ ok: true, note: saved }),
      saveNote: async (id, text, baseline) => {
        calls.push(`save ${id} ${text} ${baseline}`);
        return { ok: true, note: saved, snapshot: SNAPSHOT };
      },
    });

    const done = await overwrite(context, 'A.md', 'mine', note('A.md', 'theirs', 'h-theirs'));

    expect(done).toBe(true);
    expect(calls).toEqual(['save A.md mine h-theirs']);
    expect(actions).toEqual([{ type: 'saveStarted' }, { type: 'saved', note: saved }]);
    expect(snapshots).toEqual([SNAPSHOT]);
  });

  it('when the file changed again after the confirmation, nothing is written and the newer version is shown', async () => {
    const newer = note('A.md', 'newer', 'h-newer');
    const { actions, context } = harness({
      readNote: async () => ({ ok: true, note: newer }),
      saveNote: async () => ({
        ok: false,
        message: 'A.md changed on disk after it was opened',
        conflict: 'changed',
      }),
    });

    const done = await overwrite(context, 'A.md', 'mine', note('A.md', 'theirs', 'h-theirs'));

    expect(done).toBe(false);
    expect(actions).toEqual([
      { type: 'saveStarted' },
      {
        type: 'saveFailed',
        message: 'A.md changed on disk after it was opened',
        baseline: undefined,
      },
      { type: 'diskChanged', id: 'A.md', note: newer },
    ]);
  });

  it('the whole flow through the session ends with a new conflict that needs a new confirmation', async () => {
    const first = note('A.md', 'start', 'h0');
    const theirs = note('A.md', 'theirs', 'h1');
    const newer = note('A.md', 'newer', 'h2');
    let session = [
      { type: 'navigate', navigation: { kind: 'open', id: 'A.md' } },
      { type: 'loaded', id: 'A.md', result: { ok: true, note: first } },
      { type: 'edit' },
      { type: 'change', text: 'mine' },
      { type: 'diskChanged', id: 'A.md', note: theirs },
      { type: 'confirm', choice: 'overwrite' },
    ].reduce((s, a) => noteSession(s, a as NoteAction), INITIAL_SESSION);
    const { context } = harness({
      readNote: async () => ({ ok: true, note: newer }),
      saveNote: async () => ({ ok: false, message: 'changed', conflict: 'changed' }),
    });
    context.dispatch = (action) => {
      session = noteSession(session, action);
    };

    await overwrite(context, 'A.md', 'mine', theirs);

    expect(session.panel).toEqual({
      kind: 'editing',
      note: first,
      text: 'mine',
      saving: false,
      error: 'changed',
      conflict: { kind: 'changed', disk: newer, confirming: null },
    });
  });
});

describe('restoring a note deleted on disk (AUD-04)', () => {
  it('creates the file again at the same path and saves the text into it', async () => {
    const calls: string[] = [];
    const empty = note('CS/A.md', '', 'h-empty');
    const saved = note('CS/A.md', 'mine', 'h-mine');
    const { actions, context } = harness({
      readNote: async () => ({ ok: false, message: 'gone' }),
      createNote: async (folder, name) => {
        calls.push(`create ${folder} ${name}`);
        return { ok: true, note: empty, snapshot: SNAPSHOT, folders: ['CS'] };
      },
      saveNote: async (id, text, baseline) => {
        calls.push(`save ${id} ${text} ${baseline}`);
        return { ok: true, note: saved, snapshot: SNAPSHOT };
      },
    });

    expect(await restore(context, 'CS/A.md', 'mine')).toBe(true);
    expect(calls).toEqual(['create CS A', 'save CS/A.md mine h-empty']);
    expect(actions).toEqual([{ type: 'saveStarted' }, { type: 'saved', note: saved }]);
  });

  it('does not overwrite a file another program created meanwhile; it becomes a changed conflict', async () => {
    const theirs = note('A.md', 'theirs', 'h-theirs');
    const { actions, context } = harness({
      readNote: async () => ({ ok: true, note: theirs }),
      createNote: async () => ({ ok: false, message: 'A.md already exists' }),
      saveNote: async () => {
        throw new Error('must not save');
      },
    });

    expect(await restore(context, 'A.md', 'mine')).toBe(false);
    expect(actions).toEqual([
      { type: 'saveFailed', message: 'A.md already exists' },
      { type: 'diskChanged', id: 'A.md', note: theirs },
    ]);
  });
});

describe('renaming while a note has unsaved changes (AUD-05)', () => {
  const links = [
    { source: 'B.md', text: '[[A]]', target: 'A.md', status: 'resolved' },
    { source: 'B.md', text: '[[C]]', status: 'ambiguous', candidates: ['C.md', 'x/C.md'] },
    { source: 'B.md', text: '[[Gone]]', status: 'unresolved' },
  ] as never;
  const B = { id: 'B.md', links };

  it('blocks renaming a note whose links the edited note would get rewritten', () => {
    expect(renameBlocker('A.md', { note: B, dirty: true })).toBe(
      'Save or discard the changes of B.md first; renaming would rewrite its links',
    );
    expect(renameBlocker('B.md', { note: B, dirty: true })).toBe(
      'Save or discard the changes of this note first',
    );
  });

  it('allows it when nothing unsaved would be touched', () => {
    expect(renameBlocker('A.md', { note: B, dirty: false })).toBeNull();
    expect(renameBlocker('C.md', { note: B, dirty: true })).toBeNull();
    expect(renameBlocker('Gone.md', { note: B, dirty: true })).toBeNull();
    expect(renameBlocker('A.md', null)).toBeNull();
  });
});

describe('conflict resolution against real files (AUD-04)', () => {
  async function setUp() {
    const { mkdtemp, writeFile } = await import('node:fs/promises');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const { openVault } = await import('../note-service.js');
    const root = await mkdtemp(join(tmpdir(), 'synora-conflict-'));
    await writeFile(join(root, 'A.md'), 'original');
    const service = await openVault(root);
    const source: NoteSource = {
      readNote: (id) => service.read(id),
      saveNote: (id, text, baseline) => service.save(id, text, baseline),
      createNote: (folder, name) => service.createNote(folder, name),
    };
    return { root, service, source, join, writeFile };
  }

  it('overwrites only the version that was read, and refuses one written after it', async () => {
    const { root, service, source, join, writeFile } = await setUp();
    const { readFile, rm } = await import('node:fs/promises');
    const opened = await service.read('A.md');
    if (!opened.ok) throw new Error(opened.message);
    await writeFile(join(root, 'A.md'), 'theirs');
    const conflict = await service.save('A.md', 'mine', opened.note.baseline);
    const theirs = await service.read('A.md');
    if (!theirs.ok) throw new Error(theirs.message);
    await writeFile(join(root, 'A.md'), 'theirs, edited again');
    const { actions, context } = harness(source);

    const refused = await overwrite(context, 'A.md', 'mine', theirs.note);
    const latest = actions.at(-1);
    const accepted =
      latest?.type === 'diskChanged' && latest.note !== null
        ? await overwrite(context, 'A.md', 'mine', latest.note)
        : false;

    expect(conflict).toMatchObject({ ok: false, conflict: 'changed' });
    expect([refused, accepted]).toEqual([false, true]);
    expect(await readFile(join(root, 'A.md'), 'utf8')).toBe('mine');
    await rm(root, { recursive: true, force: true });
  });

  it('restores a note deleted on disk with the text from the editor', async () => {
    const { root, service, source, join } = await setUp();
    const { readFile, rm } = await import('node:fs/promises');
    await rm(join(root, 'A.md'));
    const missing = await service.save('A.md', 'mine', 'whatever');
    await service.syncExternal();
    const { context } = harness(source);

    expect(missing).toMatchObject({ ok: false, conflict: 'missing' });
    expect(await restore(context, 'A.md', 'kept text')).toBe(true);
    expect(await readFile(join(root, 'A.md'), 'utf8')).toBe('kept text');
    expect(await service.syncExternal()).toBeNull();
    await rm(root, { recursive: true, force: true });
  });
});
