import type {
  EntryDeleteResult,
  ExternalChange,
  FolderCreateResult,
  NoteContent,
  NoteCreateResult,
  NoteReadResult,
  NoteRenameResult,
  NoteSaveResult,
  Leftover,
  LeftoverRecoverResult,
} from './note-source.js';
import type { OpenRequest } from './open-request.js';
import type { GraphSnapshot } from './snapshot.js';
import type { WebGL2Status } from './webgl-status.js';

export type VaultOpenResult =
  | { ok: true; snapshot: GraphSnapshot; note?: NoteContent }
  | { ok: false; cancelled: true }
  | { ok: false; cancelled: false; message: string };

export type VaultAction = 'open' | 'create' | 'close';

export const VAULT_ACTIONS: readonly VaultAction[] = ['open', 'create', 'close'];

export type UnsavedChoice = 'save' | 'discard' | 'cancel';

export interface VaultControls {
  onGraphChanged(listener: (change: ExternalChange) => void): () => void;
  openVault(): Promise<VaultOpenResult>;
  createVault(): Promise<VaultOpenResult>;
  closeVault(): Promise<void>;
  confirmUnsaved(): Promise<UnsavedChoice>;
  onMenuAction(listener: (action: VaultAction) => void): () => void;
  openVaultAt?(directory: string): Promise<VaultOpenResult>;
  isOpenVault?(directory: string): Promise<boolean>;
  onOpenRequest?(listener: (request: OpenRequest) => void): () => void;
}

export interface SynoraDesktopApi extends VaultControls {
  openVaultAt(directory: string): Promise<VaultOpenResult>;
  onOpenRequest(listener: (request: OpenRequest) => void): () => void;
  startNote(): Promise<VaultOpenResult>;
  getGraph(): Promise<GraphSnapshot | null>;
  webgl2Status(): Promise<WebGL2Status>;
  readNote(id: string): Promise<NoteReadResult>;
  saveNote(id: string, text: string, baseline: string): Promise<NoteSaveResult>;
  listFolders(): Promise<string[]>;
  duplicateNote(id: string, folder?: string): Promise<NoteCreateResult>;
  createNote(folder: string, name: string): Promise<NoteCreateResult>;
  createFolder(parent: string, name: string): Promise<FolderCreateResult>;
  renameNote(id: string, name: string): Promise<NoteRenameResult>;
  revealPath(path: string): Promise<void>;
  deleteEntry(path: string): Promise<EntryDeleteResult>;
  listLeftovers(): Promise<Leftover[]>;
  recoverLeftover(path: string): Promise<LeftoverRecoverResult>;
}

declare global {
  interface Window {
    synora: SynoraDesktopApi;
  }
}
