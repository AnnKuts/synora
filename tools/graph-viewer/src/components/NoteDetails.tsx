import { faArrowLeftLong, faArrowRightLong } from '@fortawesome/free-solid-svg-icons';
import type { LinkInfo } from '../../../../src/index.js';
import type { SnapshotNote } from '../snapshot.js';
import { Icon } from './Icon.js';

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
          <NoteButton id={id} notesById={notesById} onSelect={onSelect} />
        </li>
      ))}
    </ul>
  );
}

export function NoteButton({
  id,
  notesById,
  onSelect,
}: { id: string } & Omit<NoteDetailsProps, 'note'>) {
  return (
    <button type="button" className="link-button" onClick={() => onSelect(id)} title={id}>
      {notesById.get(id)?.title ?? id}
    </button>
  );
}

function LinkList({
  links,
  notesById,
  onSelect,
}: { links: LinkInfo[] } & Omit<NoteDetailsProps, 'note'>) {
  if (links.length === 0) {
    return <p className="muted">None</p>;
  }
  return (
    <ul className="note-list">
      {links.map((link, index) => (
        <li key={index}>
          <span className="mono">{link.text}</span>{' '}
          {link.status === 'resolved' && (
            <NoteButton id={link.target} notesById={notesById} onSelect={onSelect} />
          )}
          {link.status === 'unresolved' && (
            <span className="link-status unresolved">unresolved</span>
          )}
          {link.status === 'ambiguous' && (
            <>
              <span className="link-status">ambiguous:</span>{' '}
              {link.candidates.map((id) => (
                <NoteButton key={id} id={id} notesById={notesById} onSelect={onSelect} />
              ))}
            </>
          )}
        </li>
      ))}
    </ul>
  );
}

export function NoteDetails({ note, notesById, onSelect }: NoteDetailsProps) {
  if (note === null) {
    return (
      <aside className="details">
        <p className="muted">Open a note to see its details.</p>
      </aside>
    );
  }
  return (
    <aside className="details">
      <h2 className="details-title">{note.title}</h2>
      <dl className="properties">
        <dt>Path</dt>
        <dd className="mono">{note.path}</dd>
        <dt>Note id</dt>
        <dd className="mono">{note.id}</dd>
        <dt>Aliases</dt>
        <dd>
          {note.aliases.length > 0 ? note.aliases.join(', ') : <span className="muted">None</span>}
        </dd>
        <dt>Tags</dt>
        <dd>{note.tags.length > 0 ? note.tags.join(', ') : <span className="muted">None</span>}</dd>
        <dt>In-degree</dt>
        <dd>{note.inDegree}</dd>
        <dt>Out-degree</dt>
        <dd>{note.outDegree}</dd>
        <dt>Degree</dt>
        <dd>{note.inDegree + note.outDegree}</dd>
      </dl>
      <h3 className="section-title">Links in this note ({note.links.length})</h3>
      <LinkList links={note.links} notesById={notesById} onSelect={onSelect} />
      <h3 className="section-title">
        <Icon icon={faArrowLeftLong} className="relation-in" />
        Incoming ({note.incoming.length})
      </h3>
      <NoteList ids={note.incoming} notesById={notesById} onSelect={onSelect} />
      <h3 className="section-title">
        <Icon icon={faArrowRightLong} className="relation-out" />
        Outgoing ({note.outgoing.length})
      </h3>
      <NoteList ids={note.outgoing} notesById={notesById} onSelect={onSelect} />
    </aside>
  );
}
