import type { DegreeInfo, GraphEdge, NoteId } from '../types/index.js';
import { DuplicateNoteError, UnknownNoteError } from './errors.js';

interface Vertex<TNote> {
  note: TNote;
  readonly outgoing: Map<NoteId, number>;
  readonly incoming: Set<NoteId>;
}

export class GraphModel<TNote> {
  private readonly vertices = new Map<NoteId, Vertex<TNote>>();
  private edges = 0;

  get noteCount(): number {
    return this.vertices.size;
  }

  get edgeCount(): number {
    return this.edges;
  }

  addNote(id: NoteId, note: TNote): void {
    if (this.vertices.has(id)) {
      throw new DuplicateNoteError(id);
    }
    this.vertices.set(id, { note, outgoing: new Map(), incoming: new Set() });
  }

  removeNote(id: NoteId): boolean {
    const vertex = this.vertices.get(id);
    if (vertex === undefined) {
      return false;
    }
    for (const target of vertex.outgoing.keys()) {
      this.vertices.get(target)?.incoming.delete(id);
    }
    this.edges -= vertex.outgoing.size;
    for (const source of vertex.incoming) {
      if (this.vertices.get(source)?.outgoing.delete(id) === true) {
        this.edges -= 1;
      }
    }
    this.vertices.delete(id);
    return true;
  }

  replaceNote(id: NoteId, note: TNote): void {
    this.require(id).note = note;
  }

  hasNote(id: NoteId): boolean {
    return this.vertices.has(id);
  }

  getNote(id: NoteId): TNote | undefined {
    return this.vertices.get(id)?.note;
  }

  getNoteIds(): NoteId[] {
    return [...this.vertices.keys()];
  }

  addEdge(from: NoteId, to: NoteId): void {
    const source = this.require(from);
    const target = this.require(to);
    const support = source.outgoing.get(to) ?? 0;
    source.outgoing.set(to, support + 1);
    target.incoming.add(from);
    if (support === 0) {
      this.edges += 1;
    }
  }

  removeEdge(from: NoteId, to: NoteId): boolean {
    const source = this.vertices.get(from);
    const support = source?.outgoing.get(to);
    if (source === undefined || support === undefined) {
      return false;
    }
    if (support > 1) {
      source.outgoing.set(to, support - 1);
      return true;
    }
    source.outgoing.delete(to);
    this.vertices.get(to)?.incoming.delete(from);
    this.edges -= 1;
    return true;
  }

  hasEdge(from: NoteId, to: NoteId): boolean {
    return this.vertices.get(from)?.outgoing.has(to) === true;
  }

  getEdgeSupport(from: NoteId, to: NoteId): number {
    return this.vertices.get(from)?.outgoing.get(to) ?? 0;
  }

  getEdges(): GraphEdge[] {
    const edges: GraphEdge[] = [];
    for (const [from, vertex] of this.vertices) {
      for (const to of vertex.outgoing.keys()) {
        edges.push({ from, to });
      }
    }
    return edges;
  }

  getOutgoing(id: NoteId): NoteId[] {
    return [...this.require(id).outgoing.keys()];
  }

  getIncoming(id: NoteId): NoteId[] {
    return [...this.require(id).incoming];
  }

  getDegree(id: NoteId): DegreeInfo {
    const vertex = this.require(id);
    return { inDegree: vertex.incoming.size, outDegree: vertex.outgoing.size };
  }

  private require(id: NoteId): Vertex<TNote> {
    const vertex = this.vertices.get(id);
    if (vertex === undefined) {
      throw new UnknownNoteError(id);
    }
    return vertex;
  }
}
