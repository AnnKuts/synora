import { compareNoteIds } from '../notes/note-id.js';
import type { KnowledgeNote } from '../knowledge/types.js';
import type { LinkResolution } from '../resolver/link-resolver.js';
import { GraphModel } from './graph-model.js';

export function buildGraph(
  notes: readonly KnowledgeNote[],
  resolutions: readonly LinkResolution[],
): GraphModel<KnowledgeNote> {
  const graph = new GraphModel<KnowledgeNote>();
  const ordered = [...notes].sort((a, b) => compareNoteIds(a.relativePath, b.relativePath));
  for (const note of ordered) {
    graph.addNote(note.relativePath, note);
  }
  for (const { link } of resolutions) {
    if (link.status === 'resolved') {
      graph.addEdge(link.source, link.target);
    }
  }
  return graph;
}
