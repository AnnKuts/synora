import type { DegreeInfo, GraphEdge, NoteId } from '../types/index.js';
import { DuplicateNoteError, UnknownNoteError } from './errors.js';

type EdgeKey = string;

function edgeKey(from: NoteId, to: NoteId): EdgeKey {
  return JSON.stringify([from, to]);
}

export class GraphModel<TNote> {
  private readonly notes = new Map<NoteId, TNote>();
  private readonly outgoing = new Map<NoteId, Set<NoteId>>();
  private readonly incoming = new Map<NoteId, Set<NoteId>>();
  private readonly edgeSupport = new Map<EdgeKey, number>();

  get noteCount(): number {
    return this.notes.size;
  }

  get edgeCount(): number {
    return this.edgeSupport.size;
  }

  addNote(id: NoteId, note: TNote): void {
    if (this.notes.has(id)) {
      throw new DuplicateNoteError(id);
    }
    this.notes.set(id, note);
    this.outgoing.set(id, new Set());
    this.incoming.set(id, new Set());
  }

  removeNote(id: NoteId): boolean {
    const targets = this.outgoing.get(id);
    const sources = this.incoming.get(id);
    if (targets === undefined || sources === undefined) {
      return false;
    }
    for (const target of targets) {
      this.incoming.get(target)?.delete(id);
      this.edgeSupport.delete(edgeKey(id, target));
    }
    for (const source of sources) {
      this.outgoing.get(source)?.delete(id);
      this.edgeSupport.delete(edgeKey(source, id));
    }
    this.outgoing.delete(id);
    this.incoming.delete(id);
    this.notes.delete(id);
    return true;
  }

  replaceNote(id: NoteId, note: TNote): void {
    if (!this.notes.has(id)) {
      throw new UnknownNoteError(id);
    }
    this.notes.set(id, note);
  }

  hasNote(id: NoteId): boolean {
    return this.notes.has(id);
  }

  getNote(id: NoteId): TNote | undefined {
    return this.notes.get(id);
  }

  getNoteIds(): NoteId[] {
    return [...this.notes.keys()];
  }

  addEdge(from: NoteId, to: NoteId): void {
    const targets = this.requireAdjacency(this.outgoing, from);
    const sources = this.requireAdjacency(this.incoming, to);
    const key = edgeKey(from, to);
    this.edgeSupport.set(key, (this.edgeSupport.get(key) ?? 0) + 1);
    targets.add(to);
    sources.add(from);
  }

  removeEdge(from: NoteId, to: NoteId): boolean {
    const key = edgeKey(from, to);
    const support = this.edgeSupport.get(key);
    if (support === undefined) {
      return false;
    }
    if (support > 1) {
      this.edgeSupport.set(key, support - 1);
      return true;
    }
    this.edgeSupport.delete(key);
    this.outgoing.get(from)?.delete(to);
    this.incoming.get(to)?.delete(from);
    return true;
  }

  hasEdge(from: NoteId, to: NoteId): boolean {
    return this.edgeSupport.has(edgeKey(from, to));
  }

  getEdgeSupport(from: NoteId, to: NoteId): number {
    return this.edgeSupport.get(edgeKey(from, to)) ?? 0;
  }

  getEdges(): GraphEdge[] {
    const edges: GraphEdge[] = [];
    for (const [from, targets] of this.outgoing) {
      for (const to of targets) {
        edges.push({ from, to });
      }
    }
    return edges;
  }

  getOutgoing(id: NoteId): NoteId[] {
    return [...this.requireAdjacency(this.outgoing, id)];
  }

  getIncoming(id: NoteId): NoteId[] {
    return [...this.requireAdjacency(this.incoming, id)];
  }

  getDegree(id: NoteId): DegreeInfo {
    return {
      inDegree: this.requireAdjacency(this.incoming, id).size,
      outDegree: this.requireAdjacency(this.outgoing, id).size,
    };
  }

  private requireAdjacency(index: Map<NoteId, Set<NoteId>>, id: NoteId): Set<NoteId> {
    const adjacent = index.get(id);
    if (adjacent === undefined) {
      throw new UnknownNoteError(id);
    }
    return adjacent;
  }
}
