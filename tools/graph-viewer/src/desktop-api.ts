import type {
  FolderCreateResult,
  NoteCreateResult,
  NoteReadResult,
  NoteSaveResult,
} from './note-source.js';
import type { GraphSnapshot } from './snapshot.js';

export type VaultOpenResult =
  | { ok: true; snapshot: GraphSnapshot }
  | { ok: false; cancelled: true }
  | { ok: false; cancelled: false; message: string };

export interface SynoraDesktopApi {
  getGraph(): Promise<GraphSnapshot | null>;
  openVault(): Promise<VaultOpenResult>;
  createVault(): Promise<VaultOpenResult>;
  readNote(id: string): Promise<NoteReadResult>;
  saveNote(id: string, text: string, baseline: string): Promise<NoteSaveResult>;
  listFolders(): Promise<string[]>;
  createNote(folder: string, name: string): Promise<NoteCreateResult>;
  createFolder(parent: string, name: string): Promise<FolderCreateResult>;
}

declare global {
  interface Window {
    synora: SynoraDesktopApi;
  }
}
