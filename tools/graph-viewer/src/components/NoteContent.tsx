import {
  faArrowLeft,
  faCircle,
  faEye,
  faFloppyDisk,
  faPen,
  faTriangleExclamation,
} from '@fortawesome/free-solid-svg-icons';
import type { ReactNode } from 'react';
import type { LinkInfo } from '../../../../src/index.js';
import type { ReadOnlyReason } from '../note-source.js';
import {
  type Conflict,
  type ConflictChoice,
  isDirty,
  type Navigation,
  type Panel,
} from '../note-session.js';
import { Icon } from './Icon.js';
import { MarkdownView } from './MarkdownView.js';
import { NoteEditor } from './NoteEditor.js';
import { TagChips } from './TagChips.js';

const READ_ONLY_TEXT: Record<ReadOnlyReason, string> = {
  'not-utf8': 'This file is not valid UTF-8; it is shown approximately and cannot be edited.',
  'mixed-line-endings':
    'This file mixes line endings; it cannot be edited here without changing them.',
  'hard-linked':
    'This file has other hard links; saving would separate them, so it cannot be edited here.',
  'other-owner': 'This file belongs to another user; saving would change its owner.',
};

const BROWSER_ONLY_TEXT = 'Editing is available in the desktop app.';

interface NoteContentProps {
  panel: Panel;
  title: string | null;
  emptyMessage?: string;
  tags?: readonly string[] | undefined;
  activeTag?: string | null;
  onTag?: (tag: string) => void;
  links?: readonly LinkInfo[] | undefined;
  onOpenLink?: ((id: string) => void) | undefined;
  pending: Navigation | null;
  canEdit: boolean;
  onBack: (() => void) | undefined;
  onEdit: () => void;
  onView: () => void;
  onChange: (text: string) => void;
  onSave: () => void;
  onDiscard: () => void;
  onKeepEditing: () => void;
  onToggleTask?: ((body: string) => void) | undefined;
  notice?: string | null;
  conflictActions?: ConflictActions | undefined;
}

export interface ConflictActions {
  onConfirm: (choice: ConflictChoice | null) => void;
  onOverwrite: () => void;
  onReload: () => void;
  onRestore: () => void;
  onCopy: () => void;
}

function ConflictBanner({
  conflict,
  saving,
  actions,
}: {
  conflict: Conflict;
  saving: boolean;
  actions: ConflictActions;
}) {
  const copy = (
    <button type="button" className="button" onClick={actions.onCopy}>
      Copy my text
    </button>
  );
  if (conflict.kind === 'missing') {
    return (
      <div className="note-confirm" role="alertdialog" aria-label="Note deleted on disk">
        <p>This note was deleted or moved on disk. Your text is still here.</p>
        <button
          type="button"
          className="button primary"
          onClick={actions.onRestore}
          disabled={saving}
        >
          Restore with my text
        </button>
        {copy}
      </div>
    );
  }
  if (conflict.confirming === 'overwrite') {
    return (
      <div className="note-confirm" role="alertdialog" aria-label="Confirm overwrite">
        <p>
          Replace the version on disk with your text? The changes made outside synora will be lost.
        </p>
        <button
          type="button"
          className="button primary"
          onClick={actions.onOverwrite}
          disabled={saving}
        >
          Replace the file on disk
        </button>
        <button type="button" className="button" onClick={() => actions.onConfirm(null)}>
          Cancel
        </button>
      </div>
    );
  }
  if (conflict.confirming === 'reload') {
    return (
      <div className="note-confirm" role="alertdialog" aria-label="Confirm reload">
        <p>Discard your changes and load the version on disk?</p>
        <button type="button" className="button primary" onClick={actions.onReload}>
          Discard mine and reload
        </button>
        <button type="button" className="button" onClick={() => actions.onConfirm(null)}>
          Cancel
        </button>
      </div>
    );
  }
  return (
    <div className="note-confirm" role="alertdialog" aria-label="Note changed on disk">
      <p>This note changed on disk after you opened it. Your text has not been saved.</p>
      <button type="button" className="button" onClick={() => actions.onConfirm('overwrite')}>
        Overwrite…
      </button>
      <button type="button" className="button" onClick={() => actions.onConfirm('reload')}>
        Reload from disk…
      </button>
      {copy}
    </div>
  );
}

function Message({ kind, children }: { kind: 'error' | 'warning'; children: ReactNode }) {
  return (
    <p className={`note-${kind}`} role={kind === 'error' ? 'alert' : undefined}>
      <Icon icon={faTriangleExclamation} />
      <span>{children}</span>
    </p>
  );
}

function editReason(panel: Panel, canEdit: boolean): string | null {
  if (!canEdit) {
    return BROWSER_ONLY_TEXT;
  }
  if (panel.kind === 'viewing' && panel.note.readOnly !== null) {
    return READ_ONLY_TEXT[panel.note.readOnly];
  }
  return panel.kind === 'viewing' || panel.kind === 'editing' ? null : 'No note is open.';
}

export function NoteContent({
  panel,
  title,
  emptyMessage = 'Open a note from the file explorer or the graph.',
  tags = [],
  activeTag = null,
  onTag = () => undefined,
  links,
  onOpenLink,
  pending,
  canEdit,
  onBack,
  onEdit,
  onView,
  onChange,
  onSave,
  onDiscard,
  onKeepEditing,
  onToggleTask,
  notice = null,
  conflictActions,
}: NoteContentProps) {
  if (panel.kind === 'empty') {
    return (
      <section className="workspace" aria-label="Note">
        <p className="empty-state">{emptyMessage}</p>
      </section>
    );
  }
  const id = panel.kind === 'loading' || panel.kind === 'failed' ? panel.id : panel.note.id;
  const editing = panel.kind === 'editing';
  const dirty = isDirty(panel);
  const saving = editing && panel.saving;
  const reason = editReason(panel, canEdit);

  return (
    <section className="workspace" aria-label="Note">
      <header className="note-header">
        <button
          type="button"
          className="icon-button"
          onClick={onBack}
          disabled={onBack === undefined}
          aria-label="Back"
          title="Back"
        >
          <Icon icon={faArrowLeft} />
        </button>
        <div className="note-heading">
          <div className="note-title-row" title={title ?? id}>
            <h1 className="note-title">{title ?? id}</h1>
            {dirty && (
              <span className="dirty-mark" title="Unsaved changes">
                <Icon icon={faCircle} />
              </span>
            )}
          </div>
          <p className="note-path mono">{id}</p>
          <TagChips key={id} tags={tags} activeTag={activeTag} onTag={onTag} />
        </div>
        <div className="note-actions">
          <div className="segmented" role="group" aria-label="Mode">
            <button
              type="button"
              className="segment"
              aria-pressed={!editing}
              onClick={onView}
              disabled={saving}
              title="View"
            >
              <Icon icon={faEye} />
              <span>View</span>
            </button>
            <button
              type="button"
              className="segment"
              aria-pressed={editing}
              onClick={onEdit}
              disabled={editing || reason !== null}
              title={reason ?? 'Edit this note'}
            >
              <Icon icon={faPen} />
              <span>Edit</span>
            </button>
          </div>
        </div>
      </header>
      <div className="note-body">
        {panel.kind === 'loading' && <p className="muted">Loading the note</p>}
        {panel.kind === 'failed' && <Message kind="error">{panel.message}</Message>}
        {panel.kind === 'viewing' && (
          <>
            {panel.note.readOnly !== null && (
              <Message kind="warning">{READ_ONLY_TEXT[panel.note.readOnly]}</Message>
            )}
            {notice !== null && <Message kind="error">{notice}</Message>}
            <MarkdownView
              text={panel.note.content.slice(panel.note.bodyStart)}
              source={panel.note.id}
              links={links}
              onOpen={onOpenLink}
              onToggleTask={reason === null ? onToggleTask : undefined}
            />
          </>
        )}
        {panel.kind === 'editing' && (
          <>
            {pending !== null && (
              <div className="note-confirm" role="alertdialog" aria-label="Unsaved changes">
                <p>Save the changes before leaving this note?</p>
                <button type="button" className="button primary" onClick={onSave} disabled={saving}>
                  Save
                </button>
                <button type="button" className="button" onClick={onDiscard}>
                  Discard
                </button>
                <button type="button" className="button" onClick={onKeepEditing}>
                  Keep editing
                </button>
              </div>
            )}
            {panel.conflict !== undefined && conflictActions !== undefined && (
              <ConflictBanner
                conflict={panel.conflict}
                saving={panel.saving}
                actions={conflictActions}
              />
            )}
            {panel.error !== null && <Message kind="error">{panel.error}</Message>}
            <NoteEditor
              key={panel.note.id}
              value={panel.text}
              readOnly={panel.saving}
              label={`Markdown of ${panel.note.path}`}
              onChange={onChange}
            />
          </>
        )}
      </div>
      {editing && (
        <footer className="note-editor-footer">
          <button
            type="button"
            className="button primary"
            onClick={onSave}
            disabled={!dirty || saving || panel.conflict !== undefined}
            title="Save (Ctrl+S / Cmd+S)"
          >
            <Icon icon={faFloppyDisk} />
            <span>{saving ? 'Saving' : 'Save'}</span>
          </button>
        </footer>
      )}
    </section>
  );
}
