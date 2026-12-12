import type { NoteId } from '../types/index.js';

const MARKDOWN_EXTENSION = '.md';
const FORBIDDEN =
  /[\\\r\n\0]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

export function isValidNoteId(path: string): boolean {
  return (
    path.endsWith(MARKDOWN_EXTENSION) &&
    fileNameOf(path) !== MARKDOWN_EXTENSION &&
    !FORBIDDEN.test(path) &&
    path.split('/').every((segment) => segment !== '' && segment !== '.' && segment !== '..')
  );
}

export function fileNameOf(id: NoteId): string {
  return id.slice(id.lastIndexOf('/') + 1);
}

export function withoutExtension(name: string): string {
  return name.endsWith(MARKDOWN_EXTENSION) ? name.slice(0, -MARKDOWN_EXTENSION.length) : name;
}

export function compareNoteIds(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
