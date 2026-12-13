import { isValidNoteId } from '../../../src/notes/note-id.js';

export type EntryKind = 'note' | 'folder';

export type EntryPath = { ok: true; path: string } | { ok: false; message: string };

const MARKDOWN_EXTENSION = '.md';
const SEPARATOR = /[/\\]/;
const CONTROL = /[\u0000-\u001f\u007f]/;

function checkName(name: string): string | null {
  if (name === '') {
    return 'Enter a name';
  }
  if (SEPARATOR.test(name)) {
    return 'A name cannot contain / or \\';
  }
  if (CONTROL.test(name)) {
    return 'A name cannot contain control characters';
  }
  if (name.startsWith('.')) {
    return 'A name cannot start with a dot';
  }
  return null;
}

function join(folder: string, name: string): string {
  return folder === '' ? name : `${folder}/${name}`;
}

export function newEntryPath(kind: EntryKind, folder: string, typed: string): EntryPath {
  const name = typed.trim();
  const problem = checkName(name);
  if (problem !== null) {
    return { ok: false, message: problem };
  }
  if (kind === 'folder') {
    const path = join(folder, name);
    return isValidNoteId(`${path}/x${MARKDOWN_EXTENSION}`)
      ? { ok: true, path }
      : { ok: false, message: 'This folder name is not allowed' };
  }
  const file = name.endsWith(MARKDOWN_EXTENSION) ? name : `${name}${MARKDOWN_EXTENSION}`;
  const path = join(folder, file);
  return isValidNoteId(path)
    ? { ok: true, path }
    : { ok: false, message: 'This note name is not allowed' };
}

export function folderOf(id: string): string {
  const slash = id.lastIndexOf('/');
  return slash === -1 ? '' : id.slice(0, slash);
}
