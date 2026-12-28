import { SNIPPETS, type Snippet } from './definitions.js';

const FRONTMATTER_OPENING = /^---[ \t]*(\r\n|\n|\r)/;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const ABBREVIATION = /(?:^|[ \t])(;[a-z]+)$/;
const CLOSING_DELIMITER = /^---[ \t]*$/;
const LINE = /([^\r\n]*)(\r\n|\n|\r|$)/y;
const QUOTE_MARKER = /^ {0,3}>[ \t]?/;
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
  LINE.lastIndex = opening[0].length;
  while (LINE.lastIndex < text.length) {
    const start = LINE.lastIndex;
    const content = (LINE.exec(text) as RegExpExecArray)[1] as string;
    if (CLOSING_DELIMITER.test(content)) {
      return start + content.length;
    }
  }
  return null;
}

type ChainLink = 'quote' | number;

interface CommentOpener {
  marker: number;
  chain: ChainLink[];
}

function commentOpener(line: string): CommentOpener | null {
  const chain: ChainLink[] = [];
  let rest = line;
  for (let match = CONTAINER.exec(rest); match !== null; match = CONTAINER.exec(rest)) {
    chain.push(match[2] === undefined ? match[0].length : 'quote');
    rest = rest.slice(match[0].length);
  }
  const opener = COMMENT_OPENER.exec(rest);
  if (opener === null || rest.includes('%%', opener[0].length)) {
    return null;
  }
  return { marker: line.length - rest.length + opener[0].length - 2, chain };
}

function continued(line: string, chain: readonly ChainLink[]): string | null {
  let rest = line;
  for (const link of chain) {
    if (link === 'quote') {
      const marker = QUOTE_MARKER.exec(rest);
      if (marker === null) {
        return null;
      }
      rest = rest.slice(marker[0].length);
    } else if (rest.trim() === '') {
      rest = '';
    } else if ((/^ */.exec(rest)?.[0].length ?? 0) >= link) {
      rest = rest.slice(link);
    } else {
      return null;
    }
  }
  return rest;
}

function commentCloser(text: string, newline: number, chain: readonly ChainLink[]): number | null {
  for (let end = newline; end !== -1;) {
    const start = end + 1;
    end = text.indexOf('\n', start);
    const line = text.slice(start, end === -1 ? text.length : end);
    const rest = continued(line, chain);
    if (rest === null) {
      return null;
    }
    const marker = rest.indexOf('%%');
    if (marker !== -1) {
      return start + line.length - rest.length + marker;
    }
  }
  return null;
}

function blockCloser(
  text: string,
  line: string,
  newline: number,
  lastMarker: number,
): number | null {
  const opener = commentOpener(line);
  return opener === null || newline === -1 || lastMarker < newline
    ? null
    : commentCloser(text, newline, opener.chain);
}

export function snippetZone(text: string, position: number): SnippetZone | null {
  const start = lineStart(text, position);
  const bodyEnd = frontmatterEnd(text);
  if (bodyEnd !== null && position > 0 && position <= bodyEnd) {
    return 'frontmatter';
  }
  const lastMarker = text.lastIndexOf('%%');
  let open: { char: string; length: number } | null = null;
  let visible = start;
  let cursor = bodyEnd === null ? 0 : Math.min(bodyEnd + 1, start);
  while (cursor < start) {
    const newline = text.indexOf('\n', cursor);
    const end = newline === -1 || newline > start ? start : newline;
    const line = text.slice(cursor, end);
    cursor = end + 1;
    const fence = FENCE.exec(line)?.[1];
    if (open !== null) {
      if (fence !== undefined && fence.charAt(0) === open.char && fence.length >= open.length) {
        open = null;
      }
      continue;
    }
    if (fence !== undefined) {
      open = { char: fence.charAt(0), length: fence.length };
      continue;
    }
    const closer = blockCloser(text, line, end, lastMarker);
    if (closer === null) {
      continue;
    }
    if (closer >= start) {
      if (closer >= position) {
        return 'comment';
      }
      visible = closer + 2;
      break;
    }
    const closerEnd = text.indexOf('\n', closer);
    cursor = closerEnd === -1 ? start : closerEnd + 1;
  }
  if (open !== null) {
    return 'code';
  }
  const before = text.slice(Math.min(visible, position), position);
  if (FENCE.test(before) || (before.match(/`/g)?.length ?? 0) % 2 === 1) {
    return 'code';
  }
  const newline = text.indexOf('\n', position);
  const after = text.slice(position, newline === -1 ? text.length : newline);
  if (visible === start) {
    const opener = commentOpener(before + after);
    if (
      opener !== null &&
      position >= start + opener.marker + 2 &&
      blockCloser(text, before + after, newline, lastMarker) !== null
    ) {
      return 'comment';
    }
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

export function expandableAbbreviation(
  text: string,
  caret: number,
  snippets: readonly Snippet[] = SNIPPETS,
): FoundAbbreviation | null {
  const found = abbreviationBefore(text, caret);
  if (found === null) {
    return null;
  }
  const typed = found.abbreviation + (/^[a-z]*/.exec(text.slice(caret))?.[0] ?? '');
  return snippets.some(
    ({ abbreviation }) =>
      abbreviation.length > found.abbreviation.length && typed.startsWith(abbreviation),
  )
    ? null
    : found;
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
