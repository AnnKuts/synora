import { fileNameOf, isValidNoteId } from '../notes/note-id.js';
import {
  minSharedTags,
  type TagRelatedNote,
  type TagRelation,
  type TagRelationOptions,
} from '../graph/tag-relations.js';
import {
  chmod,
  lstat,
  mkdir,
  open,
  readFile,
  rename,
  rmdir,
  stat,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { UnknownNoteError } from '../graph/errors.js';
import type { PageRankOptions, PageRankResult } from '../graph/page-rank.js';
import { parseNote } from '../knowledge/knowledge-parser.js';
import type { Diagnostic, KnowledgeNote } from '../knowledge/types.js';
import { RenameError } from '../rename/errors.js';
import { NoteRename, type RenamePlan, type RewrittenLink } from '../rename/note-rename.js';
import { problemLinks } from '../resolver/link-resolver.js';
import {
  type ExcludedDirectories,
  excludedDirectories,
  inExcludedDirectory,
  reasonFor,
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
import { parkingName, ReplaceError, replaceFile } from './file-replace.js';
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
  bytes: Buffer;
  mode: number;
}

async function readOriginal(root: string, relativePath: NoteId): Promise<OriginalFile> {
  const path = join(root, relativePath);
  let bytes: Buffer;
  let mode: number;
  try {
    bytes = await readFile(path);
    mode = (await stat(path)).mode & 0o7777;
  } catch (error) {
    throw new ScanError(path, reasonFor(error), error);
  }
  const text = bytes.toString('utf8');
  if (!Buffer.from(text, 'utf8').equals(bytes)) {
    throw new RenameError('not-utf8', [relativePath]);
  }
  const byteOrderMark = text.startsWith(BYTE_ORDER_MARK) ? BYTE_ORDER_MARK : '';
  return {
    file: {
      relativePath,
      fileName: fileNameOf(relativePath),
      content: text.slice(byteOrderMark.length),
    },
    byteOrderMark,
    bytes,
    mode,
  };
}

class RenameJournal {
  private readonly undo: Array<{ path: string; run: () => Promise<void> }> = [];
  private originalLost: string | null = null;

  constructor(private readonly root: string) {}

  async createFolders(relativeFolder: string): Promise<void> {
    const folder = join(this.root, relativeFolder);
    const first = await mkdir(folder, { recursive: true });
    if (first === undefined) {
      return;
    }
    const created: string[] = [];
    for (let current = folder; current.length >= first.length; current = dirname(current)) {
      created.unshift(current);
    }
    for (const path of created) {
      this.undo.push({ path: relative(this.root, path), run: () => rmdir(path) });
    }
  }

  async createFile(relativePath: string, content: string, mode: number): Promise<void> {
    const path = join(this.root, relativePath);
    const handle = await open(path, 'wx', mode);
    this.undo.push({
      path: relativePath,
      run: async () => {
        if (this.originalLost !== null) {
          throw new Error(`kept because ${this.originalLost} could not be restored`);
        }
        await unlink(path);
      },
    });
    try {
      await handle.writeFile(content);
      await handle.chmod(mode);
    } finally {
      await handle.close();
    }
  }

  async rewriteFile(original: OriginalFile, content: string): Promise<void> {
    const path = join(this.root, original.file.relativePath);
    const written = Buffer.from(content);
    try {
      await replaceFile(path, written, { unchanged: (now) => now.equals(original.bytes) });
    } catch (error) {
      if (error instanceof ReplaceError && error.reason === 'changed') {
        throw new RenameError('stale-note', [original.file.relativePath]);
      }
      throw error;
    }
    this.undo.push({
      path: original.file.relativePath,
      run: async () => {
        const current = await readFile(path);
        if (current.equals(original.bytes)) {
          return;
        }
        if (!current.equals(written)) {
          throw new Error('changed by another program during the rename; left as it is');
        }
        await replaceFile(path, original.bytes, { unchanged: (now) => now.equals(written) });
      },
    });
  }

  async moveAside(relativePath: string, aside: string): Promise<void> {
    await rename(join(this.root, relativePath), join(this.root, aside));
    this.undo.push({
      path: relativePath,
      run: async () => {
        try {
          await rename(join(this.root, aside), join(this.root, relativePath));
        } catch (error) {
          throw new Error(`${(error as Error).message}; the note is kept as ${aside}`);
        }
      },
    });
  }

  async deleteFile(
    original: OriginalFile,
    keptIn: string,
    relativePath = original.file.relativePath,
  ): Promise<void> {
    const path = join(this.root, relativePath);
    await unlink(path);
    this.undo.push({
      path: relativePath,
      run: async () => {
        try {
          await writeFile(path, original.bytes, { flag: 'wx', mode: original.mode });
          await chmod(path, original.mode);
        } catch (error) {
          this.originalLost = relativePath;
          throw new Error(`${(error as Error).message}; its text is kept in ${keptIn}`);
        }
      },
    });
  }

  async rollback(): Promise<string[]> {
    const failures: string[] = [];
    for (const step of this.undo.reverse()) {
      try {
        await step.run();
      } catch (error) {
        failures.push(`${step.path}: ${(error as Error).message}`);
      }
    }
    return failures;
  }
}

async function isSameFile(root: string, from: NoteId, to: NoteId): Promise<boolean> {
  if (dirname(from) !== dirname(to)) {
    return false;
  }
  const [a, b] = await Promise.all([lstat(join(root, from)), lstat(join(root, to))]);
  return a.isFile() && a.dev === b.dev && a.ino === b.ino;
}

async function checkDestination(root: string, from: NoteId, to: NoteId): Promise<boolean> {
  const segments = to.split('/');
  let path = root;
  for (const [index, segment] of segments.entries()) {
    path = join(path, segment);
    let isDirectory: boolean;
    try {
      isDirectory = (await lstat(path)).isDirectory();
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === 'ENOENT') {
        return false;
      }
      if (code === 'ENAMETOOLONG') {
        throw new RenameError('invalid-path', [to], { cause: error });
      }
      throw new ScanError(path, reasonFor(error), error);
    }
    if (index === segments.length - 1) {
      if (await isSameFile(root, from, to)) {
        return true;
      }
      throw new RenameError('destination-exists', [to]);
    }
    if (!isDirectory) {
      throw new RenameError('destination-excluded', [to]);
    }
  }
  return false;
}

interface PlannedRename {
  from: NoteId;
  to: NoteId;
  renamed: OriginalFile;
  sources: OriginalFile[];
  plan: RenamePlan;
  sameFile: boolean;
}

export interface SynoraEngineOptions {
  /**
   * Custom note parser.
   *
   * @experimental This option and the internal types reachable through it are
   * unstable and may change in any 0.x release.
   */
  parse?: (file: ScannedFile) => KnowledgeNote;
  excludedDirectories?: readonly string[];
}

function changedPaths(changes: FileChanges): { changed: string[]; deleted: string[] } {
  const all = [...changes.added, ...changes.modified, ...changes.deleted];
  const invalid = all.find((path) => !isValidNoteId(path));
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
  private invalidIds: string[] = [];
  private queue: Promise<void> = Promise.resolve();
  private readonly parse: (file: ScannedFile) => KnowledgeNote;
  private readonly excluded: ExcludedDirectories;

  constructor(options: SynoraEngineOptions = {}) {
    this.parse = options.parse ?? parseNote;
    this.excluded = excludedDirectories(options.excludedDirectories ?? []);
  }

  get excludedDirectories(): ExcludedDirectories {
    return this.excluded;
  }

  build(directory: string): Promise<void> {
    return this.exclusive(() => this.buildNow(directory));
  }

  update(changes: FileChanges): Promise<void> {
    return this.exclusive(() => this.updateNow(changes));
  }

  renameNote(from: NoteId, to: NoteId): Promise<RenameResult> {
    return this.exclusive(() => this.renameNow(from, to));
  }

  private exclusive<T>(operation: () => Promise<T>): Promise<T> {
    const run = this.queue.then(operation);
    this.queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private async buildNow(directory: string): Promise<void> {
    const root = resolve(directory);
    const invalid: string[] = [];
    const files = await scanMarkdownFiles(root, invalid, this.excluded);
    this.state = new KnowledgeGraph(files.map((file) => this.parse(file)));
    this.root = root;
    this.invalidIds = invalid;
  }

  private async updateNow(changes: FileChanges): Promise<void> {
    const root = this.root;
    if (root === null) {
      throw new UnsupportedOperationError('update', 'build() must succeed before update()');
    }
    const { changed, deleted } = changedPaths(changes);
    await this.commit(root, changed, deleted);
  }

  private async commit(
    root: string,
    changed: readonly NoteId[],
    deleted: readonly NoteId[],
  ): Promise<void> {
    const reads = await Promise.all(
      changed.map(async (path) => ({
        path,
        file: await readSelectedMarkdownFile(root, path, this.excluded),
      })),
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
    const invalidIds = await this.existingInvalidIds(root);
    this.state.apply(notes, [...deleted, ...excluded]);
    this.invalidIds = invalidIds;
  }

  private async existingInvalidIds(root: string): Promise<string[]> {
    if (this.invalidIds.length === 0) {
      return this.invalidIds;
    }
    const checks = await Promise.all(
      this.invalidIds.map((path) =>
        lstat(join(root, path)).then(
          (stats) => (stats.isFile() ? path : null),
          () => null,
        ),
      ),
    );
    return checks.filter((path): path is string => path !== null);
  }

  private async renameNow(from: NoteId, to: NoteId): Promise<RenameResult> {
    const root = this.root;
    if (root === null) {
      throw new UnsupportedOperationError('renameNote', 'build() must succeed before renameNote()');
    }
    const planned = await this.planRename(root, from, to);
    await this.applyRename(root, planned);
    return { from, to, rewritten: planned.plan.rewritten };
  }

  private async planRename(root: string, from: NoteId, to: NoteId): Promise<PlannedRename> {
    const notes = this.state.notes();
    if (!notes.some((note) => note.relativePath === from)) {
      throw new UnknownNoteError(from);
    }
    if (!isValidNoteId(to)) {
      throw new RenameError('invalid-path', [to]);
    }
    if (inExcludedDirectory(to, this.excluded)) {
      throw new RenameError('destination-excluded', [to]);
    }
    if (to === from) {
      throw new RenameError('same-path', [to]);
    }
    if (notes.some((note) => note.relativePath === to)) {
      throw new RenameError('destination-exists', [to]);
    }
    const sourcePaths = [
      ...new Set(
        this.state
          .links()
          .filter(({ link }) => link.status === 'resolved' && link.target === from)
          .map(({ occurrence }) => occurrence.source)
          .filter((source) => source !== from),
      ),
    ];
    const invalid = [from, ...sourcePaths].filter((path) => !isValidNoteId(path));
    if (invalid.length > 0) {
      throw new RenameError('invalid-path', invalid);
    }
    const sameFile = await checkDestination(root, from, to);
    const renamed = await readOriginal(root, from);
    const sources = await Promise.all(sourcePaths.map((path) => readOriginal(root, path)));
    const plan = new NoteRename({
      notes,
      renamed: renamed.file,
      sources: sources.map((source) => source.file),
      to,
      parse: this.parse,
    }).plan();
    return { from, to, renamed, sources, plan, sameFile };
  }

  private async applyRename(root: string, planned: PlannedRename): Promise<void> {
    const { from, to, renamed, sources, plan, sameFile } = planned;
    const originals = new Map(sources.map((source) => [source.file.relativePath, source]));
    const [moved, ...changed] = plan.files;
    const journal = new RenameJournal(root);
    let failedPath: string = to;
    const aside = sameFile ? join(dirname(from), parkingName(fileNameOf(from))) : from;
    try {
      if (sameFile) {
        failedPath = from;
        await journal.moveAside(from, aside);
        failedPath = to;
      }
      await journal.createFolders(dirname(to));
      await journal.createFile(to, renamed.byteOrderMark + (moved?.content ?? ''), renamed.mode);
      for (const file of changed) {
        const original = originals.get(file.relativePath) as OriginalFile;
        failedPath = file.relativePath;
        await journal.rewriteFile(original, original.byteOrderMark + file.content);
      }
      failedPath = from;
      await journal.deleteFile(renamed, to, aside);
      failedPath = to;
      await this.commit(root, [to, ...changed.map((file) => file.relativePath)], [from]);
    } catch (error) {
      const failures = await journal.rollback();
      if (failures.length > 0) {
        throw new RenameError('rollback-failed', failures, { cause: error });
      }
      if (error instanceof RenameError) {
        throw error;
      }
      const reason =
        (error as NodeJS.ErrnoException).code === 'ENAMETOOLONG' ? 'invalid-path' : 'write-failed';
      throw new RenameError(reason, [failedPath], { cause: error });
    }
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

  getStronglyConnectedComponents(): NoteId[][] {
    return this.state.analysis.getStronglyConnectedComponents();
  }

  iterateElementaryCycles(): Generator<NoteId[], void, undefined> {
    return this.state.analysis.iterateElementaryCycles();
  }

  getPageRank(options?: PageRankOptions): PageRankResult {
    return this.state.analysis.getPageRank(options);
  }

  iterateTagRelations(options?: TagRelationOptions): Generator<TagRelation, void, undefined> {
    return this.state.tags.relations(minSharedTags(options));
  }

  getTagRelatedNotes(noteId: NoteId, options?: TagRelationOptions): TagRelatedNote[] {
    const minShared = minSharedTags(options);
    this.requireNote(noteId);
    return this.state.tags.related(noteId, minShared);
  }

  getSharedTags(a: NoteId, b: NoteId): string[] {
    this.requireNote(a);
    this.requireNote(b);
    return a === b ? [] : this.state.tags.shared(a, b);
  }

  private requireNote(noteId: NoteId): void {
    if (!this.state.graph.hasNote(noteId)) {
      throw new UnknownNoteError(noteId);
    }
  }

  getDiagnostics(): NoteDiagnostic[] {
    const notes = this.state.notes().flatMap((note) =>
      note.diagnostics.map((diagnostic) => ({
        ...diagnostic,
        span: { ...diagnostic.span },
        source: note.relativePath,
      })),
    );
    const skipped = this.invalidIds.map((path) => ({
      kind: 'invalid-note-id' as const,
      message: `"${path}" is not a valid note id and was not added to the graph`,
      span: { start: 0, end: 0 },
      source: path,
    }));
    return [...notes, ...skipped];
  }
}
