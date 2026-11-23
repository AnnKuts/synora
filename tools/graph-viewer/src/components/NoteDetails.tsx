import type { SnapshotNote } from '../snapshot.js';

interface NoteDetailsProps {
  note: SnapshotNote | null;
  notesById: ReadonlyMap<string, SnapshotNote>;
  onSelect: (id: string) => void;
}

function NoteList({
  ids,
  notesById,
  onSelect,
}: { ids: string[] } & Omit<NoteDetailsProps, 'note'>) {
  if (ids.length === 0) {
    return <p className="muted">None</p>;
  }
  return (
    <ul className="note-list">
      {ids.map((id) => (
        <li key={id}>
          <button type="button" className="link-button" onClick={() => onSelect(id)} title={id}>
            {notesById.get(id)?.title ?? id}
          </button>
        </li>
      ))}
    </ul>
  );
}

export function NoteDetails({ note, notesById, onSelect }: NoteDetailsProps) {
  if (note === null) {
    return (
      <aside className="details">
        <p className="muted">Select a note to see its details.</p>
      </aside>
    );
  }
  return (
    <aside className="details">
      <h2 className="details-title">{note.title}</h2>
      <dl className="properties">
        <dt>Path</dt>
        <dd className="mono">{note.path}</dd>
        <dt>Aliases</dt>
        <dd>{note.aliases.length > 0 ? note.aliases.join(', ') : '—'}</dd>
        <dt>Tags</dt>
        <dd>{note.tags.length > 0 ? note.tags.join(', ') : '—'}</dd>
        <dt>In-degree</dt>
        <dd>{note.inDegree}</dd>
        <dt>Out-degree</dt>
        <dd>{note.outDegree}</dd>
      </dl>
      <h3 className="section-title">Incoming</h3>
      <NoteList ids={note.incoming} notesById={notesById} onSelect={onSelect} />
      <h3 className="section-title">Outgoing</h3>
      <NoteList ids={note.outgoing} notesById={notesById} onSelect={onSelect} />
    </aside>
  );
}
