export type NoteId = string;

export interface NoteInfo {
  id: NoteId;
  path: string;
  fileName: string;
  title: string;
  aliases: string[];
  tags: string[];
}

export interface GraphEdge {
  from: NoteId;
  to: NoteId;
}

export type LinkStatus = 'resolved' | 'unresolved' | 'ambiguous';

interface LinkOccurrence {
  text: string;
  source: NoteId;
}

export interface ResolvedLinkInfo extends LinkOccurrence {
  status: 'resolved';
  target: NoteId;
}

export interface UnresolvedLinkInfo extends LinkOccurrence {
  status: 'unresolved';
}

export interface AmbiguousLinkInfo extends LinkOccurrence {
  status: 'ambiguous';
  candidates: NoteId[];
}

export type LinkInfo = ResolvedLinkInfo | UnresolvedLinkInfo | AmbiguousLinkInfo;

export interface FileChanges {
  added: string[];
  modified: string[];
  deleted: string[];
}

export interface DegreeInfo {
  inDegree: number;
  outDegree: number;
}

export interface SynoraApi {
  build(directory: string): Promise<void>;
  update(changes: FileChanges): Promise<void>;
  getNotes(): NoteInfo[];
  getEdges(): GraphEdge[];
  getLinks(): LinkInfo[];
  getProblemLinks(): LinkInfo[];
  getIncoming(noteId: NoteId): NoteId[];
  getOutgoing(noteId: NoteId): NoteId[];
  getDegree(noteId: NoteId): DegreeInfo;
  findShortestPath(from: NoteId, to: NoteId): NoteId[] | null;
  getIsolatedNotes(): NoteId[];
  getWeaklyConnectedComponents(): NoteId[][];
  findCycle(): NoteId[] | null;
}
