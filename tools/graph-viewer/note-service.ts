import type { BigIntStats } from 'node:fs';
import { createHash } from 'node:crypto';
import {
  type FileHandle,
  link,
  lstat,
  mkdir,
  open,
  unlink,
  readdir,
  readFile,
  realpath,
  writeFile,
} from 'node:fs/promises';
import {
  ReplaceError,
  type ReplaceErrorReason,
  replaceFile,
  temporaryPath,
  syncDirectory,
} from '../../src/engine/file-replace.js';
import { basename, dirname, join, resolve } from 'node:path';
import { type FileChanges, RenameError, ScanError, SynoraEngine } from '../../src/index.js';
import { readFrontmatter } from '../../src/knowledge/frontmatter.js';
import { isValidNoteId } from '../../src/notes/note-id.js';
import {
  type ExcludedDirectories,
  inExcludedDirectory,
  isSelectedFile,
} from '../../src/scanner/markdown-scanner.js';
import { SERVICE_DIRECTORIES } from './vault-policy.js';
import { findLeftovers } from './leftovers.js';
import { type EntryKind, folderOf, newEntryPath } from './src/new-entry.js';
import type {
  EntryDeleteResult,
  ExternalChange,
  FolderCreateResult,
  NoteContent,
  NoteCreateResult,
  NoteFailure,
  NoteReadResult,
  NoteRenameResult,
  NoteSaveResult,
  ReadOnlyReason,
  Leftover,
  LeftoverRecoverResult,
} from './src/note-source.js';
import { createSnapshot, type GraphSnapshot } from './src/snapshot.js';
import { IMAGE_EXTENSION } from './src/vault-image.js';
import { changesBetween, type Stamps, stampNotes, stampPaths } from './vault-watch.js';

const BYTE_ORDER_MARK = '﻿';

interface NoteFile {
  bytes: Buffer;
  note: NoteContent;
  byteOrderMark: string;
  crlf: boolean;
}

function hash(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function lineEndings(text: string): 'lf' | 'crlf' | 'mixed' {
  const cr = text.match(/\r/g)?.length ?? 0;
  if (cr === 0) {
    return 'lf';
  }
  const crlf = text.match(/\r\n/g)?.length ?? 0;
  const lf = text.match(/\n/g)?.length ?? 0;
  return crlf === cr && crlf === lf ? 'crlf' : 'mixed';
}

function reasonOf(error: unknown): string {
  return error instanceof ScanError ? error.reason : (error as Error).message;
}

const HARD_LINK_UNSUPPORTED = new Set(['EPERM', 'ENOTSUP', 'EOPNOTSUPP', 'EXDEV', 'EMLINK']);

function publishFailure(path: string, error: unknown): string {
  const code = (error as NodeJS.ErrnoException).code;
  if (code !== undefined && HARD_LINK_UNSUPPORTED.has(code)) {
    return `Cannot create ${path}: this filesystem does not support hard links required for safe duplication (${code})`;
  }
  return createFailure(path, error);
}

function sameFileIdentity(owned: BigIntStats, current: BigIntStats, checkCtime: boolean): boolean {
  return (
    current.isFile() &&
    owned.ino === current.ino &&
    owned.dev === current.dev &&
    owned.size === current.size &&
    owned.birthtimeNs === current.birthtimeNs &&
    owned.mtimeNs === current.mtimeNs &&
    (!checkCtime || owned.ctimeNs === current.ctimeNs)
  );
}

function createFailure(path: string, error: unknown): string {
  const code = (error as NodeJS.ErrnoException).code;
  if (code === 'EEXIST') {
    return `${path} already exists`;
  }
  if (code === 'ENOENT' || code === 'ENOTDIR') {
    return `The folder of ${path} no longer exists`;
  }
  return `Cannot create ${path}: ${reasonOf(error)}`;
}

function saveFailure(id: string, error: unknown): string {
  if (!(error instanceof ReplaceError)) {
    return `Cannot write ${id}: ${reasonOf(error)}`;
  }
  switch (error.reason) {
    case 'changed':
      return `${id} changed on disk after it was opened`;
    case 'hard-linked':
      return `${id} has other hard links and was not changed`;
    case 'other-owner':
      return `${id} belongs to another user and was not changed`;
    default:
      return `${id} is no longer a regular file inside the vault`;
  }
}

const UNREPLACEABLE: Partial<Record<ReplaceErrorReason, string>> = {
  'hard-linked': 'has other hard links',
  'other-owner': 'belongs to another user',
  'not-a-file': 'is not a regular file',
};

function renameFailure(to: string, error: unknown): string {
  if (!(error instanceof RenameError)) {
    return `Cannot rename: ${reasonOf(error)}`;
  }
  switch (error.reason) {
    case 'destination-exists':
      return `${to} already exists`;
    case 'meaning-changed':
      return 'Renaming would change where other links lead';
    case 'stale-note':
      return 'A note changed on disk; save or reopen it first';
    case 'write-failed':
      return error.cause instanceof ReplaceError && error.cause.reason in UNREPLACEABLE
        ? `${error.details.join(', ')} ${UNREPLACEABLE[error.cause.reason]}; nothing was renamed`
        : error.message;
    default:
      return error.message;
  }
}

export class NoteService {
  constructor(
    private readonly engine: SynoraEngine,
    readonly root: string,
    private readonly vaultName: string,
    private readonly vaultId: string = root,
  ) {}

  private stamps: Stamps = new Map();

  get excluded(): ExcludedDirectories {
    return this.engine.excludedDirectories;
  }
  private queue: Promise<void> = Promise.resolve();

  private exclusive<T>(operation: () => Promise<T>): Promise<T> {
    const run = this.queue.then(operation);
    this.queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  async restamp(): Promise<void> {
    this.stamps = await stampNotes(this.root, this.excluded);
  }

  private keepStamps(paths: readonly string[], stamps: Stamps): void {
    for (const path of paths) {
      const stamp = stamps.get(path);
      if (stamp === undefined) {
        this.stamps.delete(path);
      } else {
        this.stamps.set(path, stamp);
      }
    }
  }

  private async updateTracked(changes: FileChanges): Promise<void> {
    const paths = [...changes.added, ...changes.modified, ...changes.deleted];
    const stamps = await stampPaths(this.root, paths, this.excluded);
    await this.engine.update(changes);
    this.keepStamps(paths, stamps);
  }

  syncExternal(): Promise<ExternalChange | null> {
    return this.exclusive(() => this.syncNow());
  }

  private async syncNow(): Promise<ExternalChange | null> {
    const available = await lstat(this.root).then(
      (stats) => stats.isDirectory(),
      () => false,
    );
    if (!available) {
      return {
        changes: { added: [], modified: [], deleted: [] },
        snapshot: this.snapshot(),
        folders: [],
        message: 'The vault folder is no longer available',
      };
    }
    const after = await stampNotes(this.root, this.excluded);
    const changes = changesBetween(this.stamps, after);
    if (changes === null) {
      return null;
    }
    const failures = await this.applyChanges(changes);
    const applied = [...changes.added, ...changes.modified, ...changes.deleted].filter(
      (path) => !failures.has(path),
    );
    this.keepStamps(applied, after);
    const message =
      failures.size === 0
        ? null
        : [...failures].map(([path, reason]) => `${path}: ${reason}`).join('; ');
    return { changes, snapshot: this.snapshot(), folders: await this.folders(), message };
  }

  private async applyChanges(changes: FileChanges): Promise<Map<string, string>> {
    const failures = new Map<string, string>();
    try {
      await this.engine.update(changes);
      return failures;
    } catch {
      const single: Array<[string, FileChanges]> = [
        ...changes.deleted.map((path): [string, FileChanges] => [
          path,
          { added: [], modified: [], deleted: [path] },
        ]),
        ...changes.added.map((path): [string, FileChanges] => [
          path,
          { added: [path], modified: [], deleted: [] },
        ]),
        ...changes.modified.map((path): [string, FileChanges] => [
          path,
          { added: [], modified: [path], deleted: [] },
        ]),
      ];
      for (const [path, change] of single) {
        try {
          await this.engine.update(change);
        } catch (error) {
          failures.set(path, reasonOf(error));
        }
      }
    }
    return failures;
  }

  snapshot(): GraphSnapshot {
    return { ...createSnapshot(this.engine, this.vaultName), vaultId: this.vaultId };
  }

  async read(id: string): Promise<NoteReadResult> {
    const file = await this.load(id);
    return typeof file === 'string' ? { ok: false, message: file } : { ok: true, note: file.note };
  }

  save(id: string, text: string, baseline: string): Promise<NoteSaveResult> {
    return this.exclusive(() => this.saveNow(id, text, baseline));
  }

  private async saveNow(id: string, text: string, baseline: string): Promise<NoteSaveResult> {
    const file = await this.load(id);
    if (typeof file === 'string') {
      const present = await isSelectedFile(this.root, id, this.excluded).catch(() => false);
      return present || !this.engine.getNotes().some((note) => note.id === id)
        ? { ok: false, message: file }
        : { ok: false, message: `${id} is no longer on disk`, conflict: 'missing' };
    }
    if (file.note.readOnly !== null) {
      return { ok: false, message: `${id} is read-only (${file.note.readOnly})` };
    }
    if (file.note.baseline !== baseline) {
      return {
        ok: false,
        message: `${id} changed on disk after it was opened`,
        conflict: 'changed',
      };
    }
    const lf = text.replace(/\r\n?/g, '\n');
    const bytes = Buffer.from(file.byteOrderMark + (file.crlf ? lf.replace(/\n/g, '\r\n') : lf));
    try {
      await replaceFile(join(this.root, id), bytes, {
        unchanged: async (current) =>
          hash(current) === baseline &&
          (await isSelectedFile(this.root, id, this.excluded).catch(() => false)),
      });
    } catch (error) {
      return error instanceof ReplaceError && error.reason === 'changed'
        ? { ok: false, message: saveFailure(id, error), conflict: 'changed' }
        : { ok: false, message: saveFailure(id, error) };
    }
    try {
      await this.updateTracked({ added: [], modified: [id], deleted: [] });
    } catch (error) {
      return {
        ok: false,
        message: `Saved ${id}, but the graph was not updated: ${reasonOf(error)}`,
        baseline: hash(bytes),
      };
    }
    const saved = await this.read(id);
    return saved.ok ? { ok: true, note: saved.note, snapshot: this.snapshot() } : saved;
  }

  async folders(): Promise<string[]> {
    const found: string[] = [];
    const pending = [''];
    for (let folder = pending.pop(); folder !== undefined; folder = pending.pop()) {
      const entries = await readdir(join(this.root, folder), { withFileTypes: true });
      for (const entry of entries) {
        if (entry.isDirectory() && !this.excluded.has(entry.name)) {
          const path = folder === '' ? entry.name : `${folder}/${entry.name}`;
          found.push(path);
          pending.push(path);
        }
      }
    }
    return found.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  }

  createNote(folder: string, name: string): Promise<NoteCreateResult> {
    return this.exclusive(() => this.createNoteNow(folder, name));
  }

  createUntitled(): Promise<NoteCreateResult> {
    return this.exclusive(() => this.createNoteNow('', 'Untitled', true));
  }

  duplicateNote(id: string, targetFolder?: string): Promise<NoteCreateResult> {
    return this.exclusive(async () => {
      const original = await this.load(id);
      if (typeof original === 'string') return { ok: false, message: original };
      const stem = id.slice(id.lastIndexOf('/') + 1, -3);
      const sourceFolder = folderOf(id);
      const folder = targetFolder ?? sourceFolder;
      const name = folder === sourceFolder ? `${stem} copy` : stem;
      return this.createNoteNow(folder, name, true, original.bytes);
    });
  }

  private async createNoteNow(
    folder: string,
    name: string,
    numbered = false,
    bytes?: Buffer,
  ): Promise<NoteCreateResult> {
    const existing = new Set(this.engine.getNotes().map((note) => note.id));
    for (let number = 1; ; number++) {
      const candidate = number === 1 ? name : `${name} ${number}`;
      const target = await this.target(
        'note',
        folder,
        bytes === undefined ? candidate : candidate + '.md',
      );
      if (!target.ok) {
        return target;
      }
      const id = target.path;
      if (existing.has(id)) {
        if (numbered) continue;
        return { ok: false, message: `${id} already exists` };
      }
      const path = join(this.root, id);
      // Empty notes have no intermediate content. Stage copies beside their
      // destination so link() publishes the complete bytes without overwriting.
      let staged = bytes === undefined ? path : temporaryPath(path);
      if (bytes !== undefined && Buffer.byteLength(basename(staged)) > 255) {
        staged = temporaryPath(join(dirname(path), 'copy.md'));
      }
      let file: FileHandle;
      try {
        file = await open(staged, 'wx');
      } catch (error) {
        if (numbered && (error as NodeJS.ErrnoException).code === 'EEXIST') continue;
        return { ok: false, message: createFailure(id, error) };
      }
      if (bytes === undefined) {
        try {
          await file.close();
        } catch (error) {
          return { ok: false, message: createFailure(id, error) };
        }
      } else {
        const stagedResult = await this.writeExclusiveFile(id, staged, file, bytes);
        if (!stagedResult.ok) return { ok: false, message: stagedResult.message };
        let publishError: unknown;
        try {
          await link(staged, path);
        } catch (error) {
          publishError = error;
        }
        const cleanupError = await this.removeStagedFile(
          staged,
          stagedResult.owned,
          publishError !== undefined,
        );
        if (cleanupError !== null) {
          if (publishError === undefined) {
            await syncDirectory(dirname(path));
          }
          const status = publishError ? publishFailure(id, publishError) : `Created ${id}`;
          return { ok: false, message: `${status}. Check ${basename(staged)}: ${cleanupError}` };
        }
        if (publishError) {
          if ((publishError as NodeJS.ErrnoException).code === 'EEXIST') continue;
          return { ok: false, message: publishFailure(id, publishError) };
        }
      }
      await syncDirectory(dirname(path));
      return this.finishCreation(id);
    }
  }

  private async removeStagedFile(
    staged: string,
    owned: BigIntStats,
    checkCtime: boolean,
  ): Promise<string | null> {
    try {
      const current = await lstat(staged, { bigint: true });
      if (!sameFileIdentity(owned, current, checkCtime)) {
        return 'file changed before cleanup and was left in place';
      }
      await unlink(staged);
      return null;
    } catch (error) {
      return (error as NodeJS.ErrnoException).code === 'ENOENT' ? null : reasonOf(error);
    }
  }

  private async writeExclusiveFile(
    id: string,
    path: string,
    file: FileHandle,
    bytes: Buffer,
  ): Promise<{ ok: true; owned: BigIntStats } | { ok: false; message: string }> {
    let owned: BigIntStats | null = null;
    let statError: unknown = null;
    let writeError: unknown = null;
    let closeError: unknown = null;

    try {
      await file.writeFile(bytes);
      await file.sync();
    } catch (error) {
      writeError = error;
    }

    // Capture the actual partial write before closing. A filesystem may reuse
    // the inode immediately after close, and an in-place edit keeps it unchanged.
    try {
      owned = await file.stat({ bigint: true });
    } catch (error) {
      statError = error;
    }

    try {
      await file.close();
    } catch (error) {
      closeError = error;
    }

    const failure = writeError ?? closeError ?? statError;
    const notes: string[] = [];
    if (writeError !== null && closeError !== null) {
      notes.push(`close failed: ${reasonOf(closeError)}`);
    }

    // Close first for Windows compatibility. Leave any changed file in place.
    if (owned === null) {
      notes.push(`Check ${id}: ${reasonOf(statError)}`);
    } else {
      try {
        const current = await lstat(path, { bigint: true });
        if (sameFileIdentity(owned, current, true)) {
          if (failure === null) {
            if (current.size === BigInt(bytes.length)) {
              return { ok: true, owned };
            }
            await unlink(path).catch(() => undefined);
            return { ok: false, message: `Cannot publish ${id}: incomplete write` };
          }
          await unlink(path);
        } else {
          if (failure === null) {
            return { ok: false, message: `Cannot publish ${id}: staged file changed` };
          }
          notes.push(`Check ${id}: file changed before cleanup and was left in place`);
        }
      } catch (cleanup) {
        if (failure === null) return { ok: false, message: createFailure(id, cleanup) };
        if ((cleanup as NodeJS.ErrnoException).code !== 'ENOENT') {
          notes.push(`Check ${id}: ${reasonOf(cleanup)}`);
        }
      }
    }

    return { ok: false, message: [createFailure(id, failure), ...notes].join('. ') };
  }

  private async finishCreation(id: string): Promise<NoteCreateResult> {
    try {
      await this.updateTracked({ added: [id], modified: [], deleted: [] });
    } catch (error) {
      return {
        ok: false,
        message: `Created ${id}, but the graph was not updated: ${reasonOf(error)}`,
      };
    }
    const created = await this.read(id);
    return created.ok
      ? { ok: true, note: created.note, snapshot: this.snapshot(), folders: await this.folders() }
      : created;
  }

  createFolder(parent: string, name: string): Promise<FolderCreateResult> {
    return this.exclusive(() => this.createFolderNow(parent, name));
  }

  private async createFolderNow(parent: string, name: string): Promise<FolderCreateResult> {
    const target = await this.target('folder', parent, name);
    if (!target.ok) {
      return target;
    }
    try {
      await mkdir(join(this.root, target.path));
    } catch (error) {
      return { ok: false, message: createFailure(target.path, error) };
    }
    return { ok: true, path: target.path, folders: await this.folders() };
  }

  renameNote(id: string, name: string): Promise<NoteRenameResult> {
    return this.exclusive(() => this.renameNoteNow(id, name));
  }

  private async renameNoteNow(id: string, name: string): Promise<NoteRenameResult> {
    if (!this.engine.getNotes().some((note) => note.id === id)) {
      return { ok: false, message: `${id} is not a note of this vault` };
    }
    const target = newEntryPath('note', folderOf(id), name);
    if (!target.ok) {
      return target;
    }
    if (target.path === id) {
      return { ok: false, message: 'The name is unchanged' };
    }
    try {
      const result = await this.engine.renameNote(id, target.path);
      const touched = [id, target.path, ...result.rewritten.map((link) => link.source)];
      this.keepStamps(touched, await stampPaths(this.root, touched, this.excluded));
    } catch (error) {
      return { ok: false, message: renameFailure(target.path, error) };
    }
    const renamed = await this.read(target.path);
    return renamed.ok
      ? { ok: true, from: id, note: renamed.note, snapshot: this.snapshot() }
      : renamed;
  }

  async imageFile(path: string): Promise<string | null> {
    const segments = path.split('/');
    const named = segments.every(
      (segment) => segment !== '' && segment !== '.' && segment !== '..',
    );
    if (!named || !IMAGE_EXTENSION.test(path) || path.includes('\\') || path.includes('\0')) {
      return null;
    }
    return (await isSelectedFile(this.root, path, this.excluded).catch(() => false))
      ? join(this.root, path)
      : null;
  }

  async deletionTarget(
    path: string,
  ): Promise<{ ok: true; absolute: string; notes: string[]; folder: boolean } | NoteFailure> {
    if (path === '') {
      return { ok: false, message: 'The vault itself cannot be deleted' };
    }
    const ids = this.engine.getNotes().map((note) => note.id);
    if (ids.includes(path)) {
      return (await isSelectedFile(this.root, path, this.excluded).catch(() => false))
        ? { ok: true, absolute: join(this.root, path), notes: [path], folder: false }
        : { ok: false, message: `${path} is no longer a regular file inside the vault` };
    }
    if (!(await this.isVaultFolder(path))) {
      return { ok: false, message: `${path} is not a note or folder of this vault` };
    }
    const notes = ids.filter((id) => id.startsWith(`${path}/`));
    return { ok: true, absolute: join(this.root, path), notes, folder: true };
  }

  removed(notes: string[]): Promise<EntryDeleteResult> {
    return this.exclusive(() => this.removedNow(notes));
  }

  private async removedNow(notes: string[]): Promise<EntryDeleteResult> {
    try {
      await this.updateTracked({ added: [], modified: [], deleted: notes });
    } catch (error) {
      return { ok: false, message: `Deleted, but the graph was not updated: ${reasonOf(error)}` };
    }
    return { ok: true, deleted: notes, snapshot: this.snapshot(), folders: await this.folders() };
  }

  leftovers(): Promise<Leftover[]> {
    return findLeftovers(this.root, this.excluded);
  }

  recoverLeftover(path: string): Promise<LeftoverRecoverResult> {
    return this.exclusive(() => this.recoverLeftoverNow(path));
  }

  private async recoverLeftoverNow(path: string): Promise<LeftoverRecoverResult> {
    const leftover = (await this.leftovers()).find((found) => found.path === path);
    if (leftover === undefined) {
      return { ok: false, message: `${path} is not a left-over file of this vault` };
    }
    const folder = leftover.note.includes('/')
      ? leftover.note.slice(0, leftover.note.lastIndexOf('/'))
      : '';
    if (folder !== '' && !(await this.isVaultFolder(folder))) {
      return { ok: false, message: `${folder} is not a folder inside the vault` };
    }
    let bytes: Buffer;
    try {
      bytes = await readFile(join(this.root, path));
    } catch (error) {
      return { ok: false, message: `Cannot read ${path}: ${reasonOf(error)}` };
    }
    const stem = leftover.note.replace(/\.md$/, '');
    const candidates = [
      ...(leftover.kind === 'rename' ? [leftover.note] : []),
      ...Array.from({ length: 99 }, (_, index) =>
        index === 0 ? `${stem} (recovered).md` : `${stem} (recovered ${index + 1}).md`,
      ),
    ];
    for (const target of candidates) {
      if (!isValidNoteId(target) || inExcludedDirectory(target, this.excluded)) {
        continue;
      }
      try {
        await writeFile(join(this.root, target), bytes, { flag: 'wx' });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
          continue;
        }
        return { ok: false, message: createFailure(target, error) };
      }
      try {
        await this.updateTracked({ added: [target], modified: [], deleted: [] });
      } catch (error) {
        return {
          ok: false,
          message: `Recovered ${target}, but the graph was not updated: ${reasonOf(error)}`,
        };
      }
      const restored = await this.read(target);
      return restored.ok
        ? {
            ok: true,
            note: restored.note,
            snapshot: this.snapshot(),
            folders: await this.folders(),
            leftovers: await this.leftovers(),
          }
        : restored;
    }
    return { ok: false, message: `No free name to recover ${path} next to ${leftover.note}` };
  }

  async revealPath(path: string): Promise<string | null> {
    if (path === '') {
      return this.root;
    }
    if ((await this.leftovers()).some((found) => found.path === path)) {
      return join(this.root, path);
    }
    if (this.engine.getNotes().some((note) => note.id === path)) {
      return (await isSelectedFile(this.root, path, this.excluded).catch(() => false))
        ? join(this.root, path)
        : null;
    }
    return (await this.isVaultFolder(path)) ? join(this.root, path) : null;
  }

  private async target(
    kind: EntryKind,
    folder: string,
    name: string,
  ): Promise<{ ok: true; path: string } | { ok: false; message: string }> {
    const target = newEntryPath(kind, folder, name);
    if (!target.ok) {
      return target;
    }
    if (folder !== '' && !(await this.isVaultFolder(folder))) {
      return { ok: false, message: `${folder} is not a folder inside the vault` };
    }
    return target;
  }

  private async isVaultFolder(folder: string): Promise<boolean> {
    const segments = folder.split('/');
    if (
      !isValidNoteId(`${folder}/x.md`) ||
      segments.some((segment) => this.excluded.has(segment))
    ) {
      return false;
    }
    let path = this.root;
    for (const segment of segments) {
      path = join(path, segment);
      try {
        if (!(await lstat(path)).isDirectory()) {
          return false;
        }
      } catch {
        return false;
      }
    }
    return true;
  }

  private async load(id: string): Promise<NoteFile | string> {
    const info = this.engine.getNotes().find((note) => note.id === id);
    if (info === undefined) {
      return `${id} is not a note of this vault`;
    }
    let bytes: Buffer;
    let protectedBy: ReadOnlyReason | null;
    try {
      if (!(await isSelectedFile(this.root, id, this.excluded))) {
        return `${id} is no longer a regular file inside the vault`;
      }
      const stats = await lstat(join(this.root, id));
      const uid = process.getuid?.();
      protectedBy =
        stats.nlink > 1
          ? 'hard-linked'
          : uid !== undefined && uid !== 0 && stats.uid !== uid
            ? 'other-owner'
            : null;
      bytes = await readFile(join(this.root, id));
    } catch (error) {
      return `Cannot read ${id}: ${reasonOf(error)}`;
    }
    const text = bytes.toString('utf8');
    const byteOrderMark = text.startsWith(BYTE_ORDER_MARK) ? BYTE_ORDER_MARK : '';
    const content = text.slice(byteOrderMark.length);
    const endings = lineEndings(content);
    const utf8 = Buffer.from(text, 'utf8').equals(bytes);
    return {
      note: {
        id,
        title: info.title,
        path: info.path,
        content,
        bodyStart: readFrontmatter(content).bodyStart,
        readOnly: !utf8 ? 'not-utf8' : endings === 'mixed' ? 'mixed-line-endings' : protectedBy,
        baseline: hash(bytes),
      },
      bytes,
      byteOrderMark,
      crlf: endings === 'crlf',
    };
  }
}

export async function openVault(directory: string): Promise<NoteService> {
  const root = resolve(directory);
  const engine = new SynoraEngine({ excludedDirectories: SERVICE_DIRECTORIES });
  await engine.build(root);
  const service = new NoteService(engine, root, basename(root), await realpath(root));
  await service.restamp();
  return service;
}
