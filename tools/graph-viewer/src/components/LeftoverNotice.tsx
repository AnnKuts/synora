import type { Leftover } from '../note-source.js';

export interface LeftoverNoticeProps {
  leftovers: readonly Leftover[];
  message: string | null;
  busy: boolean;
  onRestore: (path: string) => void;
  onReveal: ((path: string) => void) | undefined;
  onDismiss: () => void;
}

const KIND_TEXT: Record<Leftover['kind'], string> = {
  save: 'copy from an interrupted save of',
  rename: 'note parked by an interrupted rename of',
};

export function LeftoverNotice({
  leftovers,
  message,
  busy,
  onRestore,
  onReveal,
  onDismiss,
}: LeftoverNoticeProps) {
  if (leftovers.length === 0) {
    return null;
  }
  return (
    <div className="note-confirm vault-notice" role="alert" aria-label="Left-over files">
      <p>
        synora found {leftovers.length === 1 ? 'a hidden file' : `${leftovers.length} hidden files`}{' '}
        left by an interrupted save or rename. Nothing has been deleted; restoring copies the text
        into a new note.
      </p>
      <ul className="vault-notice-list">
        {leftovers.map((leftover) => (
          <li key={leftover.path}>
            <span className="mono">{leftover.path}</span>{' '}
            <span className="muted">
              ({KIND_TEXT[leftover.kind]} {leftover.note})
            </span>{' '}
            <button
              type="button"
              className="button"
              disabled={busy}
              onClick={() => onRestore(leftover.path)}
            >
              Restore as note
            </button>
            {onReveal !== undefined && (
              <button type="button" className="button" onClick={() => onReveal(leftover.path)}>
                Reveal in Finder
              </button>
            )}
          </li>
        ))}
      </ul>
      {message !== null && <p>{message}</p>}
      <button type="button" className="button" onClick={onDismiss}>
        Hide
      </button>
    </div>
  );
}
