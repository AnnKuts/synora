import { lstat, mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { UnknownNoteError } from '../graph/errors.js';
import { parseNote } from '../knowledge/knowledge-parser.js';
import type { Diagnostic, KnowledgeNote } from '../knowledge/types.js';
import { RenameError } from '../rename/errors.js';
import { NoteRename, type RewrittenLink } from '../rename/note-rename.js';
import { problemLinks } from '../resolver/link-resolver.js';
import {
  readSelectedMarkdownFile,
  ScanError,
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

export interface RenameResult {
  from: NoteId;
  to: NoteId;
  rewritten: RewrittenLink[];
}

const BYTE_ORDER_MARK = '\uFEFF';

interface OriginalFile {
  file: ScannedFile;
  byteOrderMark: string;
}

async function readOriginal(root: string, relativePath: NoteId): Promise<OriginalFile> {
  const path = join(root, relativePath);
  let bytes: Buffer;
  try {
    bytes = await readFile(path);
  } catch (error) {
    throw new ScanError(path, 'unreadable', error);
  }
  const text = bytes.toString('utf8');
  if (!Buffer.from(text, 'utf8').equals(bytes)) {
    throw new RenameError('not-utf8', [relativePath]);
  }
  const byteOrderMark = text.startsWith(BYTE_ORDER_MARK) ? BYTE_ORDER_MARK : '';
  return {
    file: {
      relativePath,
      fileName: relativePath.slice(relativePath.lastIndexOf('/') + 1),
      content: text.slice(byteOrderMark.length),
    },
    byteOrderMark,
  };
}

async function checkDestination(root: string, to: NoteId): Promise<void> {
  const segments = to.split('/');
  let path = root;
  for (const [index, segment] of segments.entries()) {
    path = join(path, segment);
    let isDirectory: boolean;
    try {
      isDirectory = (await lstat(path)).isDirectory();
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return;
      }
      throw new ScanError(path, 'unreadable', error);
    }
    if (index === segments.length - 1) {
      throw new RenameError('destination-exists', [to]);
    }
    if (!isDirectory) {
      throw new RenameError('destination-excluded', [to]);
    }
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

  async renameNote(from: NoteId, to: NoteId): Promise<RenameResult> {
    const root = this.root;
    if (root === null) {
      throw new UnsupportedOperationError('renameNote', 'build() must succeed before renameNote()');
    }
    const notes = this.state.notes();
    if (!notes.some((note) => note.relativePath === from)) {
      throw new UnknownNoteError(from);
    }
    if (!validChangePath(to) || /[\r\n]/.test(to)) {
      throw new RenameError('invalid-path', [to]);
    }
    if (to === from) {
      throw new RenameError('same-path', [to]);
    }
    if (notes.some((note) => note.relativePath === to)) {
      throw new RenameError('destination-exists', [to]);
    }
    await checkDestination(root, to);
    const sourcePaths = new Set(
      this.state
        .links()
        .filter(({ link }) => link.status === 'resolved' && link.target === from)
        .map(({ occurrence }) => occurrence.source)
        .filter((source) => source !== from),
    );
    const renamed = await readOriginal(root, from);
    const sources = await Promise.all([...sourcePaths].map((path) => readOriginal(root, path)));
    const plan = new NoteRename({
      notes,
      renamed: renamed.file,
      sources: sources.map((source) => source.file),
      to,
      parse: this.parse,
    }).plan();
    const marks = new Map(
      [renamed, ...sources].map((original) => [original.file.relativePath, original.byteOrderMark]),
    );
    const [moved, ...changed] = plan.files;
    await mkdir(dirname(join(root, to)), { recursive: true });
    await writeFile(join(root, to), renamed.byteOrderMark + (moved?.content ?? ''), {
      flag: 'wx',
    });
    for (const file of changed) {
      await writeFile(
        join(root, file.relativePath),
        (marks.get(file.relativePath) ?? '') + file.content,
      );
    }
    await unlink(join(root, from));
    await this.update({
      added: [to],
      modified: changed.map((file) => file.relativePath),
      deleted: [from],
    });
    return { from, to, rewritten: plan.rewritten };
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
