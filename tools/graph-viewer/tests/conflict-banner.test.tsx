import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { type ConflictActions, NoteContent } from '../src/components/NoteContent.js';
import type { NoteContent as Note } from '../src/note-source.js';
import type { Conflict, Panel } from '../src/note-session.js';

const note: Note = {
  id: 'A.md',
  title: 'A',
  path: 'A.md',
  content: 'old',
  bodyStart: 0,
  readOnly: null,
  baseline: 'h',
};
const disk: Note = { ...note, content: 'theirs', baseline: 'h2' };
const ignore = () => undefined;
const actions: ConflictActions = {
  onConfirm: ignore,
  onOverwrite: ignore,
  onReload: ignore,
  onRestore: ignore,
  onCopy: ignore,
};

function render(conflict: Conflict | undefined): string {
  const panel: Panel = {
    kind: 'editing',
    note,
    text: 'mine',
    saving: false,
    error: null,
    ...(conflict === undefined ? {} : { conflict }),
  };
  return renderToStaticMarkup(
    <NoteContent
      panel={panel}
      title="A"
      pending={null}
      canEdit
      onBack={undefined}
      onEdit={ignore}
      onView={ignore}
      onChange={ignore}
      onSave={ignore}
      onDiscard={ignore}
      onKeepEditing={ignore}
      conflictActions={conflict === undefined ? undefined : actions}
    />,
  );
}

function buttons(html: string): string[] {
  const dialog = /role="alertdialog"[^>]*>(.*?)<\/div>/.exec(html)?.[1] ?? '';
  return [...dialog.matchAll(/<button[^>]*>([^<]*)<\/button>/g)].map((match) => match[1] ?? '');
}

function saveDisabled(html: string): boolean {
  return /<button type="button" class="button primary" disabled=""[^>]*title="Save/.test(html);
}

describe('the conflict banner in the editor (AUD-04)', () => {
  it('a changed note offers overwrite, reload and copy, and plain Save is disabled', () => {
    const html = render({ kind: 'changed', disk, confirming: null });
    expect(html).toContain('aria-label="Note changed on disk"');
    expect(buttons(html)).toEqual(['Overwrite…', 'Reload from disk…', 'Copy my text']);
    expect(saveDisabled(html)).toBe(true);
  });

  it('overwrite and reload each need a second, explicit confirmation', () => {
    expect(buttons(render({ kind: 'changed', disk, confirming: 'overwrite' }))).toEqual([
      'Replace the file on disk',
      'Cancel',
    ]);
    expect(buttons(render({ kind: 'changed', disk, confirming: 'reload' }))).toEqual([
      'Discard mine and reload',
      'Cancel',
    ]);
  });

  it('a deleted note offers to restore it with the text or copy the text', () => {
    const html = render({ kind: 'missing', disk: null, confirming: null });
    expect(html).toContain('aria-label="Note deleted on disk"');
    expect(buttons(html)).toEqual(['Restore with my text', 'Copy my text']);
  });

  it('without a conflict there is no banner and Save is enabled for changed text', () => {
    const html = render(undefined);
    expect(html).not.toContain('alertdialog');
    expect(saveDisabled(html)).toBe(false);
  });
});
