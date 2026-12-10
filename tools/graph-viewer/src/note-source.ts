import type { GraphSnapshot } from './snapshot.js';

export const NOTE_ENDPOINT = '/__synora/note';

export type ReadOnlyReason = 'not-utf8' | 'mixed-line-endings';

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
}

export type NoteReadResult = { ok: true; note: NoteContent } | NoteFailure;

export type NoteSaveResult = { ok: true; note: NoteContent; snapshot: GraphSnapshot } | NoteFailure;

export interface NoteSource {
  readNote(id: string): Promise<NoteReadResult>;
  saveNote?: (id: string, text: string, baseline: string) => Promise<NoteSaveResult>;
}

export function editableText(note: NoteContent): string {
  return note.content.replace(/\r\n/g, '\n');
}
