import type { ReactNode } from 'react';
import {
  faArrowLeftLong,
  faArrowRightLong,
  faArrowsLeftRight,
} from '@fortawesome/free-solid-svg-icons';
import type { LinkInfo } from '../../../../src/index.js';
import type { SnapshotNote } from '../snapshot.js';
import { Icon } from './Icon.js';

interface NoteDetailsProps {
  note: SnapshotNote | null;
  notesById: ReadonlyMap<string, SnapshotNote>;
  onSelect: (id: string) => void;
  action?: ReactNode;
  /** Notes related through shared tags (EXT-06), kept apart from the wiki-link statistics. */
  tagRelated?: { count: number; atLeast: boolean } | undefined;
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

/** Neighbours of a note split by direction, each note once; a self-link is reported apart. */
export function neighbourGroups(note: SnapshotNote) {
  const incoming = new Set(note.incoming.filter((id) => id !== note.id));
  const outgoing = new Set(note.outgoing.filter((id) => id !== note.id));
  const mutual = [...incoming].filter((id) => outgoing.has(id));
  return {
    mutual,
    incoming: [...incoming].filter((id) => !outgoing.has(id)),
    outgoing: [...outgoing].filter((id) => !incoming.has(id)),
    neighbours: new Set([...incoming, ...outgoing]).size,
    selfLink: note.outgoing.includes(note.id),
  };
}

export function NoteDetails({ note, notesById, onSelect, action, tagRelated }: NoteDetailsProps) {
  if (note === null) {
    return (
      <aside className="details">
        <p className="muted">Open a note to see its details.</p>
      </aside>
    );
  }
  const groups = neighbourGroups(note);
  const problems = note.links.filter((link) => link.status !== 'resolved').length;
  return (
    <aside className="details">
      <div className="details-heading">
        <h2 className="details-title">{note.title}</h2>
        {action}
      </div>
      <dl className="properties">
        <dt>Path</dt>
        <dd className="mono">{note.path}</dd>
        <dt>Aliases</dt>
        <dd>
          {note.aliases.length > 0 ? note.aliases.join(', ') : <span className="muted">None</span>}
        </dd>
        <dt>Tags</dt>
        <dd>{note.tags.length > 0 ? note.tags.join(', ') : <span className="muted">None</span>}</dd>
        <dt>Neighbours</dt>
        <dd>
          {groups.neighbours} {groups.neighbours === 1 ? 'note' : 'notes'}
          {groups.selfLink && <span className="muted"> · links to itself</span>}
        </dd>
        <dt>Incoming edges</dt>
        <dd>{note.inDegree}</dd>
        <dt>Outgoing edges</dt>
        <dd>{note.outDegree}</dd>
        <dt>Wiki links</dt>
        <dd>
          {note.links.length} in this note
          {problems > 0 && (
            <span className="link-status unresolved"> · {problems} unresolved or ambiguous</span>
          )}
        </dd>
        {tagRelated !== undefined && (
          <>
            <dt>Related by tags</dt>
            <dd>
              {tagRelated.atLeast ? 'at least ' : ''}
              {tagRelated.count} {tagRelated.count === 1 ? 'note' : 'notes'}
            </dd>
          </>
        )}
      </dl>
      {groups.mutual.length > 0 && (
        <>
          <h3 className="section-title">
            <Icon icon={faArrowsLeftRight} className="relation-both" />
            Mutual ({groups.mutual.length})
          </h3>
          <NoteList ids={groups.mutual} notesById={notesById} onSelect={onSelect} />
        </>
      )}
      <h3 className="section-title">
        <Icon icon={faArrowLeftLong} className="relation-in" />
        Incoming ({groups.incoming.length})
      </h3>
      <NoteList ids={groups.incoming} notesById={notesById} onSelect={onSelect} />
      <h3 className="section-title">
        <Icon icon={faArrowRightLong} className="relation-out" />
        Outgoing ({groups.outgoing.length})
      </h3>
      <NoteList ids={groups.outgoing} notesById={notesById} onSelect={onSelect} />
      <h3 className="section-title">Links in this note ({note.links.length})</h3>
      <LinkList links={note.links} notesById={notesById} onSelect={onSelect} />
    </aside>
  );
}
