import {
  faArrowLeftLong,
  faArrowRightLong,
  faArrowsLeftRight,
  type IconDefinition,
} from '@fortawesome/free-solid-svg-icons';
import type { SnapshotNote } from '../snapshot.js';
import { Icon } from './Icon.js';

export interface ConnectionCounts {
  incoming: number;
  outgoing: number;
  mutual: number;
}

/** Neighbours of a note by direction; a note linked both ways counts once, as mutual; a self-link is left out. */
export function connectionCounts(note: SnapshotNote): ConnectionCounts {
  const incoming = new Set(note.incoming.filter((id) => id !== note.id));
  const outgoing = new Set(note.outgoing.filter((id) => id !== note.id));
  const mutual = [...incoming].filter((id) => outgoing.has(id)).length;
  return { incoming: incoming.size - mutual, outgoing: outgoing.size - mutual, mutual };
}

const ITEMS: Array<{
  key: keyof ConnectionCounts;
  label: string;
  icon: IconDefinition;
  className: string;
}> = [
  { key: 'incoming', label: 'Incoming', icon: faArrowLeftLong, className: 'relation-in' },
  { key: 'outgoing', label: 'Outgoing', icon: faArrowRightLong, className: 'relation-out' },
  { key: 'mutual', label: 'Mutual', icon: faArrowsLeftRight, className: 'relation-both' },
];

/** Shown over the graph only while a note is selected and only for the kinds of connection it has. */
export function GraphLegend({ note }: { note: SnapshotNote }) {
  const counts = connectionCounts(note);
  const shown = ITEMS.filter(({ key }) => counts[key] > 0);
  if (shown.length === 0) {
    return null;
  }
  return (
    <ul className="graph-legend" aria-label="Connections of the selected note">
      {shown.map(({ key, label, icon, className }) => (
        <li key={key}>
          <Icon icon={icon} className={className} />
          <span>{label}</span>
          <span className="legend-count">{counts[key]}</span>
        </li>
      ))}
    </ul>
  );
}
