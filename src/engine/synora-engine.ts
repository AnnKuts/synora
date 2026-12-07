import { parseNote } from '../knowledge/knowledge-parser.js';
import type { Diagnostic, KnowledgeNote } from '../knowledge/types.js';
import { problemLinks } from '../resolver/link-resolver.js';
import { resolve } from 'node:path';
import {
  readSelectedMarkdownFile,
  type ScannedFile,
  scanMarkdownFiles,
} from '../scanner/markdown-scanner.js';
import type {
  DegreeInfo,
  FileChanges,
  GraphEdge,
  LinkInfo,
  NoteId,
  NoteInfo,
  SynoraApi,
} from '../types/index.js';
import { KnowledgeGraph } from './knowledge-graph.js';

export type NoteDiagnostic = Diagnostic & { source: NoteId };

export class UnsupportedOperationError extends Error {
  readonly operation: string;

  constructor(operation: string, reason: string) {
    super(`${operation} is not supported: ${reason}`);
    this.name = 'UnsupportedOperationError';
    this.operation = operation;
  }
}

export interface SynoraEngineOptions {
  parse?: (file: ScannedFile) => KnowledgeNote;
}

function validChangePath(path: string): boolean {
  const segments = path.split('/');
  return (
    path.endsWith('.md') &&
    !path.includes('\\') &&
    segments.every((segment) => segment !== '' && segment !== '.' && segment !== '..')
  );
}

function changedPaths(changes: FileChanges): { changed: string[]; deleted: string[] } {
  const all = [...changes.added, ...changes.modified, ...changes.deleted];
  const invalid = all.find((path) => !validChangePath(path));
  if (invalid !== undefined) {
    throw new TypeError(
      `Invalid changed path "${invalid}": expected a path relative to the notes root, with "/" separators and ".md"`,
    );
  }
  const repeated = all.find((path, index) => all.indexOf(path) !== index);
  if (repeated !== undefined) {
    throw new TypeError(`Changed path "${repeated}" is listed more than once`);
  }
  return { changed: [...changes.added, ...changes.modified], deleted: [...changes.deleted] };
}

function copyLink(link: LinkInfo): LinkInfo {
  return link.status === 'ambiguous' ? { ...link, candidates: [...link.candidates] } : { ...link };
}

export class SynoraEngine implements SynoraApi {
  private state = new KnowledgeGraph([]);
  private root: string | null = null;
  private readonly parse: (file: ScannedFile) => KnowledgeNote;

  constructor(options: SynoraEngineOptions = {}) {
    this.parse = options.parse ?? parseNote;
  }

  async build(directory: string): Promise<void> {
    const root = resolve(directory);
    const files = await scanMarkdownFiles(root);
    this.state = new KnowledgeGraph(files.map((file) => this.parse(file)));
    this.root = root;
  }

  async update(changes: FileChanges): Promise<void> {
    const root = this.root;
    if (root === null) {
      throw new UnsupportedOperationError('update', 'build() must succeed before update()');
    }
    const { changed, deleted } = changedPaths(changes);
    const reads = await Promise.all(
      changed.map(async (path) => ({ path, file: await readSelectedMarkdownFile(root, path) })),
    );
    const notes: KnowledgeNote[] = [];
    const excluded: string[] = [];
    for (const { path, file } of reads) {
      if (file === null) {
        excluded.push(path);
      } else {
        notes.push(this.parse(file));
      }
    }
    this.state.apply(notes, [...deleted, ...excluded]);
  }

  getNotes(): NoteInfo[] {
    return this.state.notes().map((note) => ({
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
    return this.state.links().map((resolution) => copyLink(resolution.link));
  }

  getProblemLinks(): LinkInfo[] {
    return problemLinks(this.state.links()).map(copyLink);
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
    return this.state.notes().flatMap((note) =>
      note.diagnostics.map((diagnostic) => ({
        ...diagnostic,
        span: { ...diagnostic.span },
        source: note.relativePath,
      })),
    );
  }
}
