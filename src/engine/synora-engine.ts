import { GraphAnalysis } from '../graph/graph-analysis.js';
import { buildGraph } from '../graph/graph-builder.js';
import type { GraphModel } from '../graph/graph-model.js';
import { parseNote } from '../knowledge/knowledge-parser.js';
import type { Diagnostic, KnowledgeNote } from '../knowledge/types.js';
import { type LinkResolution, LinkResolver, problemLinks } from '../resolver/link-resolver.js';
import { scanMarkdownFiles } from '../scanner/markdown-scanner.js';
import type {
  DegreeInfo,
  FileChanges,
  GraphEdge,
  LinkInfo,
  NoteId,
  NoteInfo,
  SynoraApi,
} from '../types/index.js';

export type NoteDiagnostic = Diagnostic & { source: NoteId };

export class UnsupportedOperationError extends Error {
  readonly operation: string;

  constructor(operation: string, reason: string) {
    super(`${operation} is not supported: ${reason}`);
    this.name = 'UnsupportedOperationError';
    this.operation = operation;
  }
}

interface EngineState {
  notes: KnowledgeNote[];
  resolutions: LinkResolution[];
  graph: GraphModel<KnowledgeNote>;
  analysis: GraphAnalysis;
}

function createState(notes: KnowledgeNote[]): EngineState {
  const resolutions = new LinkResolver(notes).resolveAll();
  const graph = buildGraph(notes, resolutions);
  const ordered = graph.getNoteIds().map((id) => graph.getNote(id) as KnowledgeNote);
  return { notes: ordered, resolutions, graph, analysis: new GraphAnalysis(graph) };
}

function copyLink(link: LinkInfo): LinkInfo {
  return link.status === 'ambiguous' ? { ...link, candidates: [...link.candidates] } : { ...link };
}

export class SynoraEngine implements SynoraApi {
  private state: EngineState = createState([]);

  async build(directory: string): Promise<void> {
    const files = await scanMarkdownFiles(directory);
    this.state = createState(files.map(parseNote));
  }

  update(_changes: FileChanges): Promise<void> {
    return Promise.reject(
      new UnsupportedOperationError(
        'update',
        'incremental updates are not implemented yet (task 07)',
      ),
    );
  }

  getNotes(): NoteInfo[] {
    return this.state.notes.map((note) => ({
      id: note.relativePath,
      path: note.relativePath,
      fileName: note.fileName,
      title: note.title,
      aliases: [...note.aliases],
      tags: [...note.tags],
    }));
  }

  getEdges(): GraphEdge[] {
    return this.state.graph.getEdges();
  }

  getLinks(): LinkInfo[] {
    return this.state.resolutions.map((resolution) => copyLink(resolution.link));
  }

  getProblemLinks(): LinkInfo[] {
    return problemLinks(this.state.resolutions).map(copyLink);
  }

  getIncoming(noteId: NoteId): NoteId[] {
    return this.state.graph.getIncoming(noteId);
  }

  getOutgoing(noteId: NoteId): NoteId[] {
    return this.state.graph.getOutgoing(noteId);
  }

  getDegree(noteId: NoteId): DegreeInfo {
    return this.state.graph.getDegree(noteId);
  }

  findShortestPath(from: NoteId, to: NoteId): NoteId[] | null {
    return this.state.analysis.findShortestPath(from, to);
  }

  getIsolatedNotes(): NoteId[] {
    return this.state.analysis.getIsolatedNotes();
  }

  getWeaklyConnectedComponents(): NoteId[][] {
    return this.state.analysis.getWeaklyConnectedComponents();
  }

  findCycle(): NoteId[] | null {
    return this.state.analysis.findCycle();
  }

  getDiagnostics(): NoteDiagnostic[] {
    return this.state.notes.flatMap((note) =>
      note.diagnostics.map((diagnostic) => ({
        ...diagnostic,
        span: { ...diagnostic.span },
        source: note.relativePath,
      })),
    );
  }
}
