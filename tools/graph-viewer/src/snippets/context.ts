import type { Snippet } from './definitions.js';

const FRONTMATTER_OPENING = /^---[ \t]*(\r\n|\n|\r)/;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const ABBREVIATION = /(?:^|[ \t])(;[a-z]+)$/;

export function lineStart(text: string, position: number): number {
  return text.lastIndexOf('\n', position - 1) + 1;
}

/** D-020: a frontmatter block can only start with a `---` line at the very beginning of the file. */
export function hasFrontmatter(text: string): boolean {
  return FRONTMATTER_OPENING.test(text);
}

/** True inside a fenced code block (fences opened above and not closed) or an inline code span of the line. */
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

export interface FoundAbbreviation {
  abbreviation: string;
  start: number;
  end: number;
}

/** An abbreviation that ends at the caret and starts at the line start or after a space or tab. */
export function abbreviationBefore(text: string, caret: number): FoundAbbreviation | null {
  const match = ABBREVIATION.exec(text.slice(lineStart(text, caret), caret));
  const abbreviation = match?.[1];
  return abbreviation === undefined
    ? null
    : { abbreviation, start: caret - abbreviation.length, end: caret };
}

/** A `/` just typed at the line start or after a space or tab, outside code, opens the snippet menu. */
export function slashOpensMenu(text: string, caret: number): boolean {
  const slash = caret - 1;
  if (text.charAt(slash) !== '/') {
    return false;
  }
  const previous = text.charAt(slash - 1);
  return (
    (slash === lineStart(text, slash) || previous === ' ' || previous === '\t') &&
    !insideCode(text, slash)
  );
}

/**
 * Whether the snippet may replace [start, end) of the text; null if it may, otherwise the reason.
 * The replaced range (the abbreviation, the slash or the selection) is ignored when the rest is checked.
 */
export function refusal(snippet: Snippet, text: string, start: number, end: number): string | null {
  const rest = text.slice(0, start) + text.slice(end);
  if (insideCode(rest, start)) {
    return 'Snippets are not inserted inside code.';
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
      return start === lineStart(rest, start) ? null : 'Only at the start of a line.';
    case 'inline':
      return null;
    default: {
      const unexpected: never = snippet.place;
      return unexpected;
    }
  }
}
