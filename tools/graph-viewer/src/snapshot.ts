import type { LinkInfo, NoteId, SynoraEngine, TagRelation } from '../../../src/index.js';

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

/** Tag relations for drawing: at most `limit`; `truncated` says that the engine has more (EXT-06). */
export interface SnapshotTagRelations {
  relations: TagRelation[];
  truncated: boolean;
  limit: number;
}

export interface GraphSnapshot {
  vaultName: string;
  notes: SnapshotNote[];
  edges: SnapshotEdge[];
  tagRelations: SnapshotTagRelations;
}

/** The viewer draws at most this many tag relations; the engine itself has no limit. */
export const TAG_RELATION_LIMIT = 3000;

export const NO_TAG_RELATIONS: SnapshotTagRelations = {
  relations: [],
  truncated: false,
  limit: TAG_RELATION_LIMIT,
};

function tagRelationsOf(engine: SynoraEngine, limit: number): SnapshotTagRelations {
  const relations: TagRelation[] = [];
  for (const relation of engine.iterateTagRelations()) {
    if (relations.length === limit) {
      return { relations, truncated: true, limit };
    }
    relations.push(relation);
  }
  return { relations, truncated: false, limit };
}

export function createSnapshot(
  engine: SynoraEngine,
  vaultName: string,
  tagRelationLimit = TAG_RELATION_LIMIT,
): GraphSnapshot {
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
    tagRelations: tagRelationsOf(engine, tagRelationLimit),
  };
}
