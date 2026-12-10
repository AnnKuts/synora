import type { NoteReadResult, NoteSaveResult } from './note-source.js';
import type { GraphSnapshot } from './snapshot.js';

export interface SynoraDesktopApi {
  getGraph(): Promise<GraphSnapshot>;
  readNote(id: string): Promise<NoteReadResult>;
  saveNote(id: string, text: string, baseline: string): Promise<NoteSaveResult>;
}

declare global {
  interface Window {
    synora: SynoraDesktopApi;
  }
}
