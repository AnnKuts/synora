import { describe, expect, it } from 'vitest';
import type { NoteContent } from '../src/note-source.js';
import {
  INITIAL_SESSION,
  isDirty,
  type NoteAction,
  noteSession,
  type NoteSession,
} from '../src/note-session.js';

function note(
  id: string,
  content = `# ${id}`,
  readOnly: NoteContent['readOnly'] = null,
): NoteContent {
  return { id, title: id, path: id, content, bodyStart: 0, readOnly, baseline: `hash-${id}` };
}

function run(...actions: NoteAction[]): NoteSession {
  return actions.reduce(noteSession, INITIAL_SESSION);
}

const openA: NoteAction = { type: 'navigate', navigation: { kind: 'open', id: 'A.md' } };
const openB: NoteAction = { type: 'navigate', navigation: { kind: 'open', id: 'B.md' } };
const loadedA: NoteAction = {
  type: 'loaded',
  id: 'A.md',
  result: { ok: true, note: note('A.md') },
};
const loadedB: NoteAction = {
  type: 'loaded',
  id: 'B.md',
  result: { ok: true, note: note('B.md') },
};
const back: NoteAction = { type: 'navigate', navigation: { kind: 'back' } };
const view: NoteAction = { type: 'navigate', navigation: { kind: 'view' } };
const edit: NoteAction = { type: 'edit' };
const typed: NoteAction = { type: 'change', text: '# A\nmore' };

describe('note session: opening and navigation (P-1, P-4, P-5)', () => {
  it('loads the selected note and shows it', () => {
    expect(run(openA).panel).toEqual({ kind: 'loading', id: 'A.md' });
    expect(run(openA, loadedA)).toEqual({
      selectedId: 'A.md',
      history: [],
      panel: { kind: 'viewing', note: note('A.md') },
      pending: null,
    });
  });

  it('shows a read error in the panel', () => {
    const session = run(openA, {
      type: 'loaded',
      id: 'A.md',
      result: { ok: false, message: 'gone' },
    });

    expect(session.panel).toEqual({ kind: 'failed', id: 'A.md', message: 'gone' });
  });

  it('ignores a late answer for a note that is no longer selected', () => {
    expect(run(openA, openB, loadedA).panel).toEqual({ kind: 'loading', id: 'B.md' });
  });

  it('protects a draft when clearing the explorer selection and keeps Back available', () => {
    const draft = run(openA, loadedA, edit, typed);
    const asked = noteSession(draft, { type: 'navigate', navigation: { kind: 'open', id: null } });
    expect(asked.panel).toEqual(draft.panel);
    expect(noteSession(asked, { type: 'keepEditing' })).toEqual(draft);
    const closed = noteSession(asked, { type: 'discard' });
    expect(closed.panel.kind).toBe('empty');
    expect(noteSession(closed, back).selectedId).toBe('A.md');
    expect(noteSession(asked, { type: 'saved', note: note('A.md', '# A\nmore') })).toEqual(closed);
  });

  it('goes back through the opened notes', () => {
    const atB = run(openA, loadedA, openB, loadedB);
    expect(atB.history).toEqual(['A.md']);

    const backAtA = noteSession(atB, back);
    expect(backAtA.selectedId).toBe('A.md');
    expect(backAtA.history).toEqual([]);
    expect(backAtA.panel).toEqual({ kind: 'loading', id: 'A.md' });
    const home = noteSession(backAtA, back);
    expect([home.selectedId, home.panel, home.history]).toEqual([null, { kind: 'empty' }, []]);
    expect(noteSession(home, back)).toEqual(home);
  });

  it('keeps the panel when the selected note is selected again and clears it on an empty selection', () => {
    const atA = run(openA, loadedA);

    expect(noteSession(atA, openA)).toEqual(atA);
    expect(noteSession(atA, { type: 'navigate', navigation: { kind: 'open', id: null } })).toEqual({
      selectedId: null,
      history: ['A.md'],
      panel: { kind: 'empty' },
      pending: null,
    });
  });
});

describe('note session: editing and unsaved changes (E-1, E-3, E-5)', () => {
  it('edits with LF line endings and is dirty only when the text differs', () => {
    const crlf = run(
      openA,
      { type: 'loaded', id: 'A.md', result: { ok: true, note: note('A.md', 'a\r\nb') } },
      edit,
    );

    expect(crlf.panel).toMatchObject({ kind: 'editing', text: 'a\nb', saving: false, error: null });
    expect(isDirty(crlf.panel)).toBe(false);
    expect(isDirty(noteSession(crlf, { type: 'change', text: 'a\nc' }).panel)).toBe(true);
  });

  it('does not edit read-only notes', () => {
    const readOnly = run(openA, {
      type: 'loaded',
      id: 'A.md',
      result: { ok: true, note: note('A.md', 'x', 'not-utf8') },
    });

    expect(noteSession(readOnly, edit)).toEqual(readOnly);
  });

  it('leaves a clean editor at once', () => {
    expect(run(openA, loadedA, edit, view).panel).toEqual({ kind: 'viewing', note: note('A.md') });
    expect(run(openA, loadedA, edit, openB).panel).toEqual({ kind: 'loading', id: 'B.md' });
  });

  it.each([
    ['opening another note', openB],
    ['going back', back],
    ['switching to view mode', view],
  ])('asks before %s with unsaved changes', (_name, navigation) => {
    const dirty = run(openA, loadedA, edit, typed);

    const asked = noteSession(dirty, navigation);

    expect(asked.pending).toEqual(
      (navigation as Extract<NoteAction, { type: 'navigate' }>).navigation,
    );
    expect(asked.panel).toEqual(dirty.panel);
    expect(asked.selectedId).toBe('A.md');
  });

  it('keeps editing, discards, or saves and then continues', () => {
    const asked = run(openA, loadedA, edit, typed, openB);

    expect(noteSession(asked, { type: 'keepEditing' })).toEqual({ ...asked, pending: null });
    expect(noteSession(asked, { type: 'discard' }).panel).toEqual({ kind: 'loading', id: 'B.md' });

    const saving = noteSession(asked, { type: 'saveStarted' });
    expect(saving.panel).toMatchObject({ kind: 'editing', saving: true });
    const saved = noteSession(saving, { type: 'saved', note: note('A.md', '# A\nmore') });
    expect(saved.selectedId).toBe('B.md');
    expect(saved.history).toEqual(['A.md']);
    expect(saved.panel).toEqual({ kind: 'loading', id: 'B.md' });
  });

  it('discarding a switch to view mode shows the saved content', () => {
    const asked = run(openA, loadedA, edit, typed, view);

    expect(noteSession(asked, { type: 'discard' }).panel).toEqual({
      kind: 'viewing',
      note: note('A.md'),
    });
  });

  it('stays in the editor with the saved text after a save without a pending navigation', () => {
    const saved = run(
      openA,
      loadedA,
      edit,
      typed,
      { type: 'saveStarted' },
      {
        type: 'saved',
        note: note('A.md', '# A\r\nmore'),
      },
    );

    expect(saved.panel).toEqual({
      kind: 'editing',
      note: note('A.md', '# A\r\nmore'),
      text: '# A\nmore',
      saving: false,
      error: null,
    });
    expect(isDirty(saved.panel)).toBe(false);
  });

  it('keeps the text dirty after a failed save, drops the pending navigation and takes a new baseline', () => {
    const failed = run(
      openA,
      loadedA,
      edit,
      typed,
      openB,
      { type: 'saveStarted' },
      {
        type: 'saveFailed',
        message: 'Cannot write A.md: EACCES',
        baseline: 'hash-new',
      },
    );

    expect(failed.selectedId).toBe('A.md');
    expect(failed.pending).toBeNull();
    expect(failed.panel).toMatchObject({
      kind: 'editing',
      text: '# A\nmore',
      saving: false,
      error: 'Cannot write A.md: EACCES',
      note: { baseline: 'hash-new' },
    });
    expect(isDirty(failed.panel)).toBe(true);

    const withoutBaseline = run(openA, loadedA, edit, typed, { type: 'saveFailed', message: 'x' });
    expect(withoutBaseline.panel).toMatchObject({ note: { baseline: 'hash-A.md' } });
  });
});

describe('note session: the note changes on disk while it is edited (AUD-04)', () => {
  const disk = { ...note('A.md', '# A from elsewhere'), baseline: 'hash-disk' };
  const changed: NoteAction = { type: 'diskChanged', id: 'A.md', note: disk };
  const deleted: NoteAction = { type: 'diskChanged', id: 'A.md', note: null };

  it('reloads an editor without local changes', () => {
    expect(run(openA, loadedA, edit, changed).panel).toEqual({
      kind: 'editing',
      note: disk,
      text: '# A from elsewhere',
      saving: false,
      error: null,
    });
  });

  it('keeps local changes and records a conflict with the version on disk', () => {
    expect(run(openA, loadedA, edit, typed, changed).panel).toEqual({
      kind: 'editing',
      note: note('A.md'),
      text: '# A\nmore',
      saving: false,
      error: null,
      conflict: { kind: 'changed', disk, confirming: null },
    });
  });

  it('ignores a report about the version it already has', () => {
    const same: NoteAction = { type: 'diskChanged', id: 'A.md', note: note('A.md', '# A') };
    expect(run(openA, loadedA, edit, typed, same)).toEqual(run(openA, loadedA, edit, typed));
  });

  it('keeps local changes of a note deleted on disk and offers to restore it', () => {
    const session = run(openA, loadedA, edit, typed, deleted);
    expect(session.selectedId).toBe('A.md');
    expect(session.panel).toEqual({
      kind: 'editing',
      note: note('A.md'),
      text: '# A\nmore',
      saving: false,
      error: null,
      conflict: { kind: 'missing', disk: null, confirming: null },
    });
  });

  it('closes an unchanged editor whose note was deleted', () => {
    expect(run(openA, loadedA, edit, deleted)).toEqual({
      selectedId: null,
      history: [],
      panel: { kind: 'empty' },
      pending: null,
    });
  });

  it('refreshes a viewed note and closes a viewed note that was deleted', () => {
    expect(run(openA, loadedA, changed).panel).toEqual({ kind: 'viewing', note: disk });
    expect(run(openA, loadedA, deleted).panel).toEqual({ kind: 'empty' });
  });

  it('asks before discarding local changes and only then loads the version on disk', () => {
    const asked = run(openA, loadedA, edit, typed, changed, { type: 'confirm', choice: 'reload' });
    expect(asked.panel).toMatchObject({ text: '# A\nmore', conflict: { confirming: 'reload' } });
    expect(noteSession(asked, { type: 'reload' }).panel).toEqual({
      kind: 'editing',
      note: disk,
      text: '# A from elsewhere',
      saving: false,
      error: null,
    });
    expect(noteSession(asked, { type: 'confirm', choice: null }).panel).toEqual(
      run(openA, loadedA, edit, typed, changed).panel,
    );
  });

  it('a reload without a confirmed choice changes nothing', () => {
    const conflict = run(openA, loadedA, edit, typed, changed);
    expect(noteSession(conflict, { type: 'reload' })).toEqual(conflict);
  });

  it('a successful overwrite clears the conflict; a newer disk version replaces the one confirmed', () => {
    const asked = run(openA, loadedA, edit, typed, changed, {
      type: 'confirm',
      choice: 'overwrite',
    });
    const saved = note('A.md', '# A\nmore');
    expect(noteSession(asked, { type: 'saved', note: saved }).panel).toEqual({
      kind: 'editing',
      note: saved,
      text: '# A\nmore',
      saving: false,
      error: null,
    });
    const newer = { ...note('A.md', '# newer'), baseline: 'hash-newer' };
    expect(noteSession(asked, { type: 'diskChanged', id: 'A.md', note: newer }).panel).toEqual({
      kind: 'editing',
      note: note('A.md'),
      text: '# A\nmore',
      saving: false,
      error: null,
      conflict: { kind: 'changed', disk: newer, confirming: null },
    });
  });

  it('a report about another note does not touch the editor', () => {
    const other: NoteAction = { type: 'diskChanged', id: 'B.md', note: note('B.md') };
    expect(run(openA, loadedA, edit, typed, other)).toEqual(run(openA, loadedA, edit, typed));
  });
});

describe('note session: explicit save vs internal save and draft preservation', () => {
  it('switches to View mode with updated content after an explicit save', () => {
    const savedNote = note('A.md', '# A\nmore');
    const result = run(
      openA,
      loadedA,
      edit,
      typed,
      { type: 'saveStarted' },
      {
        type: 'saved',
        note: savedNote,
        view: true,
      },
    );
    expect(result.panel).toEqual({ kind: 'viewing', note: savedNote });
    expect(isDirty(result.panel)).toBe(false);
  });

  it('keeps Edit mode after an internal save without view: true', () => {
    const savedNote = note('A.md', '# A\nmore');
    const result = run(
      openA,
      loadedA,
      edit,
      typed,
      { type: 'saveStarted' },
      {
        type: 'saved',
        note: savedNote,
      },
    );
    expect(result.panel).toEqual({
      kind: 'editing',
      note: savedNote,
      text: '# A\nmore',
      saving: false,
      error: null,
    });
  });

  it('still completes pending navigation on explicit save when leaving a dirty note', () => {
    const savedNote = note('A.md', '# A\nmore');
    const result = run(
      openA,
      loadedA,
      edit,
      typed,
      openB,
      { type: 'saveStarted' },
      {
        type: 'saved',
        note: savedNote,
        view: true,
      },
    );
    expect(result.selectedId).toBe('B.md');
    expect(result.panel).toEqual({ kind: 'loading', id: 'B.md' });
    expect(result.pending).toBeNull();
  });

  it('stays in Edit mode and preserves the draft when saving fails or hits a conflict', () => {
    const failed = run(
      openA,
      loadedA,
      edit,
      typed,
      { type: 'saveStarted' },
      {
        type: 'saveFailed',
        message: 'disk full',
      },
    );
    expect(failed.panel).toEqual({
      kind: 'editing',
      note: note('A.md'),
      text: '# A\nmore',
      saving: false,
      error: 'disk full',
    });
    expect(isDirty(failed.panel)).toBe(true);

    const disk = { ...note('A.md', '# elsewhere'), baseline: 'hash-elsewhere' };
    const conflicted = noteSession(failed, { type: 'diskChanged', id: 'A.md', note: disk });
    expect(conflicted.panel).toMatchObject({
      kind: 'editing',
      text: '# A\nmore',
      conflict: { kind: 'changed', disk, confirming: null },
    });
  });
});
