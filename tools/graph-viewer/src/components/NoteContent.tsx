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
import { isDirty, type Navigation, type Panel } from '../note-session.js';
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
          <h1 className="note-title">
            {title ?? id}
            {dirty && (
              <span className="dirty-mark" title="Unsaved changes">
                <Icon icon={faCircle} />
              </span>
            )}
          </h1>
          <p className="note-path mono">{id}</p>
          <TagChips key={id} tags={tags} activeTag={activeTag} onTag={onTag} />
        </div>
        <div className="note-actions">
          {editing && (
            <button
              type="button"
              className="button primary"
              onClick={onSave}
              disabled={!dirty || saving}
              title="Save (Ctrl+S / Cmd+S)"
            >
              <Icon icon={faFloppyDisk} />
              <span>{saving ? 'Saving' : 'Save'}</span>
            </button>
          )}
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
            {panel.error !== null && <Message kind="error">{panel.error}</Message>}
            <NoteEditor
              value={panel.text}
              readOnly={panel.saving}
              label={`Markdown of ${panel.note.path}`}
              onChange={onChange}
            />
          </>
        )}
      </div>
    </section>
  );
}
