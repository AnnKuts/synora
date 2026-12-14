import { folderOf } from './new-entry.js';
import type { NoteContent, NoteFailure, NoteSource } from './note-source.js';
import type { NoteAction } from './note-session.js';
import type { GraphSnapshot, SnapshotNote } from './snapshot.js';

type Dispatch = (action: NoteAction) => void;

export interface ConflictContext {
  source: NoteSource;
  dispatch: Dispatch;
  onSnapshot: (snapshot: GraphSnapshot) => void;
}

export async function followDisk({ source, dispatch }: ConflictContext, id: string): Promise<void> {
  const read = await source.readNote(id).catch(() => null);
  dispatch({ type: 'diskChanged', id, note: read !== null && read.ok ? read.note : null });
}

async function saveOver(
  context: ConflictContext,
  id: string,
  text: string,
  baseline: string,
): Promise<boolean> {
  const { source, dispatch, onSnapshot } = context;
  if (source.saveNote === undefined) {
    return false;
  }
  dispatch({ type: 'saveStarted' });
  const result = await source
    .saveNote(id, text, baseline)
    .catch((error: unknown): NoteFailure => ({ ok: false, message: String(error) }));
  if (result.ok) {
    onSnapshot(result.snapshot);
    dispatch({ type: 'saved', note: result.note });
    return true;
  }
  dispatch({ type: 'saveFailed', message: result.message, baseline: result.baseline });
  if (result.conflict !== undefined) {
    await followDisk(context, id);
  }
  return false;
}

export function overwrite(
  context: ConflictContext,
  id: string,
  text: string,
  disk: NoteContent,
): Promise<boolean> {
  return saveOver(context, id, text, disk.baseline);
}

export async function restore(
  context: ConflictContext,
  id: string,
  text: string,
): Promise<boolean> {
  const { source, dispatch } = context;
  if (source.createNote === undefined) {
    return false;
  }
  const name = id.slice(id.lastIndexOf('/') + 1).replace(/\.md$/, '');
  const created = await source
    .createNote(folderOf(id), name)
    .catch((error: unknown) => ({ ok: false as const, message: String(error) }));
  if (!created.ok) {
    dispatch({ type: 'saveFailed', message: created.message });
    await followDisk(context, id);
    return false;
  }
  if (created.note.id !== id) {
    dispatch({ type: 'saveFailed', message: `${created.note.id} was created instead of ${id}` });
    return false;
  }
  return saveOver(context, id, text, created.note.baseline);
}

export function renameBlocker(
  renamed: string,
  editing: { note: Pick<SnapshotNote, 'id' | 'links'>; dirty: boolean } | null,
): string | null {
  if (editing === null || !editing.dirty) {
    return null;
  }
  if (editing.note.id === renamed) {
    return 'Save or discard the changes of this note first';
  }
  return editing.note.links.some((link) => link.status === 'resolved' && link.target === renamed)
    ? `Save or discard the changes of ${editing.note.id} first; renaming would rewrite its links`
    : null;
}
