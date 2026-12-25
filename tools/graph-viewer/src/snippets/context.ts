import type { Snippet } from './definitions.js';

const FRONTMATTER_OPENING = /^---[ \t]*(\r\n|\n|\r)/;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const ABBREVIATION = /(?:^|[ \t])(;[a-z]+)$/;
const CLOSING_DELIMITER = /^---[ \t]*\r?$/;
const COMMENT_OPENER = /^ {0,3}%%/;
const CONTAINER = /^( *)(?:(>)( ?)|([-+*]|\d{1,9}[.)])( {1,4}))/;

export type SnippetZone = 'code' | 'frontmatter' | 'comment';

export function lineStart(text: string, position: number): number {
  return text.lastIndexOf('\n', position - 1) + 1;
}

export function hasFrontmatter(text: string): boolean {
  return FRONTMATTER_OPENING.test(text);
}

export function insideCode(text: string, position: number): boolean {
  const start = lineStart(text, position);
  let open: { char: string; length: number } | null = null;
  for (const line of text.slice(0, start).split('\n')) {
    const fence = FENCE.exec(line)?.[1];
    if (fence === undefined) {
      continue;
    }
    if (open === null) {
      open = { char: fence.charAt(0), length: fence.length };
    } else if (fence.charAt(0) === open.char && fence.length >= open.length) {
      open = null;
    }
  }
  if (open !== null) {
    return true;
  }
  const before = text.slice(start, position);
  return FENCE.test(before) || (before.match(/`/g)?.length ?? 0) % 2 === 1;
}

function frontmatterEnd(text: string): number | null {
  const opening = FRONTMATTER_OPENING.exec(text);
  if (opening === null) {
    return null;
  }
  let cursor = opening[0].length;
  while (cursor <= text.length) {
    const newline = text.indexOf('\n', cursor);
    const end = newline === -1 ? text.length : newline;
    if (CLOSING_DELIMITER.test(text.slice(cursor, end))) {
      return end;
    }
    if (newline === -1) {
      return null;
    }
    cursor = newline + 1;
  }
  return null;
}

function opensCommentBlock(line: string): boolean {
  const match = COMMENT_OPENER.exec(line);
  return match !== null && !line.includes('%%', match[0].length);
}

export function snippetZone(text: string, position: number): SnippetZone | null {
  const start = lineStart(text, position);
  const bodyEnd = frontmatterEnd(text);
  if (bodyEnd !== null && position > 0 && position <= bodyEnd) {
    return 'frontmatter';
  }
  const lastMarker = text.lastIndexOf('%%');
  let open: { char: string; length: number } | null = null;
  let comment = false;
  let cursor = bodyEnd === null ? 0 : Math.min(bodyEnd + 1, start);
  while (cursor < start) {
    const newline = text.indexOf('\n', cursor);
    const end = newline === -1 || newline > start ? start : newline;
    const line = text.slice(cursor, end);
    cursor = end + 1;
    if (comment) {
      comment = !line.includes('%%');
      continue;
    }
    const fence = FENCE.exec(line)?.[1];
    if (open !== null) {
      if (fence !== undefined && fence.charAt(0) === open.char && fence.length >= open.length) {
        open = null;
      }
      continue;
    }
    if (fence !== undefined) {
      open = { char: fence.charAt(0), length: fence.length };
    } else if (opensCommentBlock(line) && lastMarker >= end) {
      comment = true;
    }
  }
  if (open !== null) {
    return 'code';
  }
  let visible = start;
  if (comment) {
    const closer = text.indexOf('%%', start);
    if (closer >= position) {
      return 'comment';
    }
    visible = closer + 2;
  }
  const before = text.slice(visible, position);
  if (FENCE.test(before) || (before.match(/`/g)?.length ?? 0) % 2 === 1) {
    return 'code';
  }
  const newline = text.indexOf('\n', position);
  const after = text.slice(position, newline === -1 ? text.length : newline);
  const opener = comment ? null : COMMENT_OPENER.exec(before);
  if (opener !== null && opensCommentBlock(before + after) && lastMarker >= position) {
    return 'comment';
  }
  const markers = before.split('%%').length - 1;
  return markers % 2 === 1 && after.includes('%%') ? 'comment' : null;
}

export function continuationPrefix(prefix: string): string | null {
  let rest = prefix;
  let continuation = '';
  while (rest !== '') {
    const match = CONTAINER.exec(rest);
    if (match === null) {
      return null;
    }
    continuation +=
      match[2] === undefined ? ' '.repeat(match[0].length) : `${match[1] ?? ''}>${match[3] ?? ''}`;
    rest = rest.slice(match[0].length);
  }
  return continuation === '' ? null : continuation;
}

function containerContinuation(snippet: Snippet, text: string, start: number): string | null {
  return snippet.containers === true
    ? continuationPrefix(text.slice(lineStart(text, start), start))
    : null;
}

export function continuation(snippet: Snippet, text: string, start: number, end: number): string {
  const rest = text.slice(0, start) + text.slice(end);
  return snippet.place === 'line-start' && start !== lineStart(rest, start)
    ? (containerContinuation(snippet, rest, start) ?? '')
    : '';
}

export interface FoundAbbreviation {
  abbreviation: string;
  start: number;
  end: number;
}

export function abbreviationBefore(text: string, caret: number): FoundAbbreviation | null {
  const match = ABBREVIATION.exec(text.slice(lineStart(text, caret), caret));
  const abbreviation = match?.[1];
  return abbreviation === undefined
    ? null
    : { abbreviation, start: caret - abbreviation.length, end: caret };
}

export function expandableAbbreviation(text: string, caret: number): FoundAbbreviation | null {
  return /[a-z]/.test(text.charAt(caret)) ? null : abbreviationBefore(text, caret);
}

export function slashOpensMenu(text: string, caret: number): boolean {
  const slash = caret - 1;
  if (text.charAt(slash) !== '/') {
    return false;
  }
  const previous = text.charAt(slash - 1);
  return (
    (slash === lineStart(text, slash) || previous === ' ' || previous === '\t') &&
    snippetZone(text, slash) === null
  );
}

export function refusal(snippet: Snippet, text: string, start: number, end: number): string | null {
  const rest = text.slice(0, start) + text.slice(end);
  switch (snippetZone(rest, start)) {
    case 'code':
      return 'Snippets are not inserted inside code.';
    case 'frontmatter':
      return 'Snippets are not inserted inside frontmatter.';
    case 'comment':
      return 'Snippets are not inserted inside comments.';
    default:
      break;
  }
  switch (snippet.place) {
    case 'empty-note':
      return rest.trim() === '' ? null : 'Only for an empty note.';
    case 'document-start':
      if (hasFrontmatter(rest)) {
        return 'The note already has frontmatter.';
      }
      return start === 0 ? null : 'Only at the very start of the note.';
    case 'line-start':
      return start === lineStart(rest, start) ||
        containerContinuation(snippet, rest, start) !== null
        ? null
        : 'Only at the start of a line.';
    case 'inline':
      return null;
    default: {
      const unexpected: never = snippet.place;
      return unexpected;
    }
  }
}
