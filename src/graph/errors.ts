import type { NoteId } from '../types/index.js';

export class UnknownNoteError extends Error {
  readonly noteId: NoteId;

  constructor(noteId: NoteId) {
    super(`Unknown note: ${noteId}`);
    this.name = 'UnknownNoteError';
    this.noteId = noteId;
  }
}

export class DuplicateNoteError extends Error {
  readonly noteId: NoteId;

  constructor(noteId: NoteId) {
    super(`Note already exists: ${noteId}`);
    this.name = 'DuplicateNoteError';
    this.noteId = noteId;
  }
}
