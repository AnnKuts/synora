import type { LinkInfo, NoteId, SynoraEngine } from '../../../src/index.js';

export interface SnapshotNote {
  id: NoteId;
  title: string;
  path: string;
  aliases: string[];
  tags: string[];
  inDegree: number;
  outDegree: number;
  incoming: NoteId[];
  outgoing: NoteId[];
  links: LinkInfo[];
}

export interface SnapshotEdge {
  source: NoteId;
  target: NoteId;
}

export interface GraphSnapshot {
  vaultName: string;
  notes: SnapshotNote[];
  edges: SnapshotEdge[];
}

export function createSnapshot(engine: SynoraEngine, vaultName: string): GraphSnapshot {
  const links = engine.getLinks();
  return {
    vaultName,
    notes: engine.getNotes().map((note) => {
      const { inDegree, outDegree } = engine.getDegree(note.id);
      return {
        id: note.id,
        title: note.title,
        path: note.path,
        aliases: note.aliases,
        tags: note.tags,
        inDegree,
        outDegree,
        incoming: engine.getIncoming(note.id),
        outgoing: engine.getOutgoing(note.id),
        links: links.filter((link) => link.source === note.id),
      };
    }),
    edges: engine.getEdges().map((edge) => ({ source: edge.from, target: edge.to })),
  };
}
