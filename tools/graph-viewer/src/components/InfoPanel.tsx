import type { LinkInfo } from '../../../../src/index.js';
import type { GraphSnapshot, SnapshotNote } from '../snapshot.js';
import { faFileLines } from '@fortawesome/free-solid-svg-icons';
import { Icon } from './Icon.js';
import { NoteButton, NoteDetails } from './NoteDetails.js';

export interface GraphStatistics {
  notes: number;
  edges: number;
  isolated: number;
  links: number;
  problemLinks: number;
}

export interface EdgeSelection {
  source: string;
  target: string;
  mutual: boolean;
  /** Present for a tag relation (undirected, derived from shared tags); absent for a wiki-link edge. */
  sharedTags?: string[];
}

export type Selection = { kind: 'node'; id: string } | { kind: 'edge'; edge: EdgeSelection } | null;

export function graphStatistics(snapshot: GraphSnapshot): GraphStatistics {
  const links = snapshot.notes.flatMap((note) => note.links);
  return {
    notes: snapshot.notes.length,
    edges: snapshot.edges.length,
    isolated: snapshot.notes.filter((note) => note.inDegree + note.outDegree === 0).length,
    links: links.length,
    problemLinks: links.filter((link) => link.status !== 'resolved').length,
  };
}

/** The wiki-link occurrences behind one direction of an edge, as the engine resolved them. */
export function edgeLinks(
  notesById: ReadonlyMap<string, SnapshotNote>,
  source: string,
  target: string,
): LinkInfo[] {
  return (notesById.get(source)?.links ?? []).filter(
    (link) => link.status === 'resolved' && link.target === target,
  );
}

interface InfoPanelProps {
  snapshot: GraphSnapshot;
  selection: Selection;
  notesById: ReadonlyMap<string, SnapshotNote>;
  onSelect: (id: string) => void;
  tagMatch?: { tag: string; count: number } | null;
  /** Graph statistics and the empty-state prompt belong to Graph and Split, not to Notes. */
  overview?: boolean;
  onOpenNote?: (id: string) => void;
  /** Activates the tag filter, used by the shared-tag chips of a tag relation. */
  onTag?: (tag: string) => void;
  tagRelatedOf?: (id: string) => { count: number; atLeast: boolean };
  /** The note open in the workspace; a selected node that is already open needs no Open action. */
  openNoteId?: string | null;
}

function GraphStats({ snapshot }: { snapshot: GraphSnapshot }) {
  const stats = graphStatistics(snapshot);
  return (
    <section className="graph-stats" aria-label="Graph statistics">
      <h2 className="section-title">Graph</h2>
      <dl className="properties">
        <dt>Notes</dt>
        <dd>{stats.notes}</dd>
        <dt>Edges</dt>
        <dd>{stats.edges}</dd>
        <dt>Isolated notes</dt>
        <dd>{stats.isolated}</dd>
        <dt>Wiki links</dt>
        <dd>{stats.links}</dd>
        <dt>Unresolved or ambiguous</dt>
        <dd>{stats.problemLinks}</dd>
      </dl>
    </section>
  );
}

function LinkTexts({ links }: { links: LinkInfo[] }) {
  return (
    <ul className="note-list">
      {links.map((link, index) => (
        <li key={index} className="mono">
          {link.text}
        </li>
      ))}
    </ul>
  );
}

function EdgeDetails({
  edge,
  notesById,
  onSelect,
}: { edge: EdgeSelection } & Omit<InfoPanelProps, 'snapshot' | 'selection'>) {
  const { source, target, mutual } = edge;
  const title = (id: string) => notesById.get(id)?.title ?? id;
  const forward = edgeLinks(notesById, source, target);
  const backward = mutual ? edgeLinks(notesById, target, source) : [];
  const direction = mutual
    ? 'Both ways: each note links to the other'
    : source === target
      ? 'The note links to itself'
      : `From ${title(source)} to ${title(target)}`;
  return (
    <section className="details" aria-label="Selected edge">
      <h2 className="details-title">
        {mutual ? 'Mutual link' : source === target ? 'Self-link' : 'Link'}
      </h2>
      <dl className="properties">
        <dt>Source</dt>
        <dd>
          <NoteButton id={source} notesById={notesById} onSelect={onSelect} />
        </dd>
        <dt>Target</dt>
        <dd>
          <NoteButton id={target} notesById={notesById} onSelect={onSelect} />
        </dd>
        <dt>Direction</dt>
        <dd>{direction}</dd>
        <dt>Wiki links</dt>
        <dd>{forward.length + backward.length}</dd>
      </dl>
      <h3 className="section-title">
        Links in {title(source)} ({forward.length})
      </h3>
      <LinkTexts links={forward} />
      {mutual && (
        <>
          <h3 className="section-title">
            Links in {title(target)} ({backward.length})
          </h3>
          <LinkTexts links={backward} />
        </>
      )}
    </section>
  );
}

/** A derived relation between two notes that share tags: undirected, not a wiki link (EXT-06). */
function TagRelationDetails({
  notes,
  sharedTags,
  notesById,
  onSelect,
  onTag,
}: {
  notes: [string, string];
  sharedTags: readonly string[];
  notesById: ReadonlyMap<string, SnapshotNote>;
  onSelect: (id: string) => void;
  onTag: ((tag: string) => void) | undefined;
}) {
  return (
    <section className="details" aria-label="Selected tag relation">
      <h2 className="details-title">Tag relation</h2>
      <dl className="properties">
        <dt>Notes</dt>
        <dd>
          <NoteButton id={notes[0]} notesById={notesById} onSelect={onSelect} />
          {' and '}
          <NoteButton id={notes[1]} notesById={notesById} onSelect={onSelect} />
        </dd>
        <dt>Direction</dt>
        <dd>Undirected: the notes share tags; neither links to the other through it</dd>
        <dt>Shared tags</dt>
        <dd>{sharedTags.length}</dd>
      </dl>
      <ul className="tag-row expanded" aria-label="Shared tags">
        {sharedTags.map((tag) => (
          <li key={tag}>
            <button
              type="button"
              className="tag"
              title={`Show notes tagged ${tag}`}
              onClick={() => onTag?.(tag)}
            >
              {tag}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function InfoPanel({
  snapshot,
  selection,
  notesById,
  onSelect,
  tagMatch = null,
  overview = true,
  onOpenNote,
  onTag,
  tagRelatedOf,
  openNoteId = null,
}: InfoPanelProps) {
  if (selection === null) {
    if (!overview) {
      return (
        <div className="info-panel">
          <p className="muted info-empty">Open a note to see its details.</p>
        </div>
      );
    }
    return (
      <div className="info-panel">
        <p className="muted info-empty">Select a node or edge to view details.</p>
        {tagMatch !== null && (
          <p className="muted info-empty">
            {tagMatch.count} of {snapshot.notes.length} notes have the tag {tagMatch.tag}.
          </p>
        )}
        <GraphStats snapshot={snapshot} />
      </div>
    );
  }
  return (
    <div className="info-panel">
      {selection.kind === 'edge' && selection.edge.sharedTags !== undefined ? (
        <TagRelationDetails
          notes={[selection.edge.source, selection.edge.target]}
          sharedTags={selection.edge.sharedTags}
          notesById={notesById}
          onSelect={onSelect}
          onTag={onTag}
        />
      ) : selection.kind === 'edge' ? (
        <EdgeDetails edge={selection.edge} notesById={notesById} onSelect={onSelect} />
      ) : (
        <NoteDetails
          note={notesById.get(selection.id) ?? null}
          notesById={notesById}
          onSelect={onSelect}
          tagRelated={tagRelatedOf?.(selection.id)}
          action={
            onOpenNote !== undefined && selection.id !== openNoteId ? (
              <button type="button" className="button" onClick={() => onOpenNote(selection.id)}>
                <Icon icon={faFileLines} />
                <span>Open note</span>
              </button>
            ) : undefined
          }
        />
      )}
    </div>
  );
}
