import type { GraphSnapshot } from '../src/snapshot.js';

export function comparable(snapshot: GraphSnapshot): GraphSnapshot {
  const key = (edge: { source: string; target: string }) => `${edge.source}\u0000${edge.target}`;
  return {
    ...snapshot,
    edges: [...snapshot.edges].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0)),
    notes: snapshot.notes.map((note) => ({
      ...note,
      incoming: [...note.incoming].sort(),
      outgoing: [...note.outgoing].sort(),
    })),
  };
}
