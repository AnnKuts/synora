import type { GraphSnapshot } from './snapshot.js';

export const NOTE_ENDPOINT = '/__synora/note';

export type ReadOnlyReason = 'not-utf8' | 'mixed-line-endings' | 'hard-linked' | 'other-owner';

export interface NoteContent {
  id: string;
  title: string;
  path: string;
  content: string;
  bodyStart: number;
  readOnly: ReadOnlyReason | null;
  baseline: string;
}

export interface NoteFailure {
  ok: false;
  message: string;
  baseline?: string;
  conflict?: 'changed' | 'missing';
}

export type NoteReadResult = { ok: true; note: NoteContent } | NoteFailure;

export type NoteSaveResult = { ok: true; note: NoteContent; snapshot: GraphSnapshot } | NoteFailure;

export type NoteCreateResult =
  { ok: true; note: NoteContent; snapshot: GraphSnapshot; folders: string[] } | NoteFailure;

export type FolderCreateResult = { ok: true; path: string; folders: string[] } | NoteFailure;

export type NoteRenameResult =
  { ok: true; from: string; note: NoteContent; snapshot: GraphSnapshot } | NoteFailure;

export type EntryDeleteResult =
  | { ok: true; deleted: string[]; snapshot: GraphSnapshot; folders: string[] }
  | { ok: false; cancelled: true }
  | NoteFailure;

export interface ExternalChange {
  changes: { added: string[]; modified: string[]; deleted: string[] };
  snapshot: GraphSnapshot;
  folders: string[];
  message: string | null;
}

export interface Leftover {
  path: string;
  kind: 'save' | 'rename';
  note: string;
}

export type LeftoverRecoverResult =
  | {
      ok: true;
      note: NoteContent;
      snapshot: GraphSnapshot;
      folders: string[];
      leftovers: Leftover[];
    }
  | NoteFailure;

export interface NoteSource {
  readNote(id: string): Promise<NoteReadResult>;
  saveNote?: (id: string, text: string, baseline: string) => Promise<NoteSaveResult>;
  listFolders?: () => Promise<string[]>;
  duplicateNote?: (id: string, folder?: string) => Promise<NoteCreateResult>;
  createNote?: (folder: string, name: string) => Promise<NoteCreateResult>;
  createFolder?: (parent: string, name: string) => Promise<FolderCreateResult>;
  renameNote?: (id: string, name: string) => Promise<NoteRenameResult>;
  revealPath?: (path: string) => Promise<void>;
  deleteEntry?: (path: string) => Promise<EntryDeleteResult>;
  listLeftovers?: () => Promise<Leftover[]>;
  recoverLeftover?: (path: string) => Promise<LeftoverRecoverResult>;
}

export function editableText(note: NoteContent): string {
  return note.content.replace(/\r\n/g, '\n');
}
