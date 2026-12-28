export type InlineFormat = 'bold' | 'italic' | 'strike' | 'highlight' | 'code';
export type LineFormat = 'heading' | 'bullet' | 'numbered' | 'task' | 'quote';
export type Format = InlineFormat | LineFormat | 'codeBlock';

export interface FormatEdit {
  start: number;
  end: number;
  text: string;
  selectionStart: number;
  selectionEnd: number;
}

const MARKERS: Record<InlineFormat, string> = {
  bold: '**',
  italic: '_',
  strike: '~~',
  highlight: '==',
  code: '`',
};

const LINE_PREFIX: Record<LineFormat, RegExp> = {
  heading: /^#{1,6}[ \t]+/,
  bullet: /^[-*+][ \t]+(?!\[[ xX]\][ \t])/,
  numbered: /^\d{1,9}[.)][ \t]+/,
  task: /^[-*+][ \t]+\[[ xX]\][ \t]+/,
  quote: /^>[ \t]?/,
};

const ANY_LIST_OR_QUOTE =
  /^(?:[-*+][ \t]+(?:\[[ xX]\][ \t]+)?|\d{1,9}[.)][ \t]+|>[ \t]?|#{1,6}[ \t]+)/;

function inline(text: string, start: number, end: number, marker: string): FormatEdit {
  const before = text.slice(start - marker.length, start);
  const after = text.slice(end, end + marker.length);
  if (before === marker && after === marker) {
    return {
      start: start - marker.length,
      end: end + marker.length,
      text: text.slice(start, end),
      selectionStart: start - marker.length,
      selectionEnd: end - marker.length,
    };
  }
  const selected = text.slice(start, end);
  if (
    selected.length >= marker.length * 2 &&
    selected.startsWith(marker) &&
    selected.endsWith(marker)
  ) {
    const inner = selected.slice(marker.length, selected.length - marker.length);
    return { start, end, text: inner, selectionStart: start, selectionEnd: start + inner.length };
  }
  return {
    start,
    end,
    text: `${marker}${selected}${marker}`,
    selectionStart: start + marker.length,
    selectionEnd: end + marker.length,
  };
}

function lineRange(text: string, start: number, end: number): { from: number; to: number } {
  const from = text.lastIndexOf('\n', start - 1) + 1;
  const last = end > start && text[end - 1] === '\n' ? end - 1 : end;
  const newline = text.indexOf('\n', last);
  return { from, to: newline === -1 ? text.length : newline };
}

function prefixFor(format: LineFormat, index: number): string {
  switch (format) {
    case 'heading':
      return '# ';
    case 'bullet':
      return '- ';
    case 'numbered':
      return `${index + 1}. `;
    case 'task':
      return '- [ ] ';
    case 'quote':
      return '> ';
  }
}

function lines(text: string, start: number, end: number, format: LineFormat): FormatEdit {
  const { from, to } = lineRange(text, start, end);
  const original = text.slice(from, to).split('\n');
  const content = original.filter((line) => line.trim() !== '');
  const remove = content.length > 0 && content.every((line) => LINE_PREFIX[format].test(line));
  let counter = 0;
  const replaced = original.map((line) => {
    if (line.trim() === '') {
      return line;
    }
    if (remove) {
      return line.replace(LINE_PREFIX[format], '');
    }
    const prefix = prefixFor(format, counter);
    counter += 1;
    return prefix + line.replace(ANY_LIST_OR_QUOTE, '');
  });
  const result = replaced.join('\n');
  const single = original.length === 1 && start === end;
  const caret = single ? Math.max(from, start + result.length - (to - from)) : from;
  return {
    start: from,
    end: to,
    text: result,
    selectionStart: single ? caret : from,
    selectionEnd: single ? caret : from + result.length,
  };
}

function codeBlock(text: string, start: number, end: number): FormatEdit {
  const { from, to } = lineRange(text, start, end);
  const body = text.slice(from, to);
  const fenced = `\`\`\`\n${body}${body === '' ? '' : '\n'}\`\`\``;
  return {
    start: from,
    end: to,
    text: fenced,
    selectionStart: from + 4,
    selectionEnd: from + 4 + body.length,
  };
}

export function formatEdit(text: string, start: number, end: number, format: Format): FormatEdit {
  if (format === 'codeBlock') {
    return codeBlock(text, start, end);
  }
  if (format in MARKERS) {
    return inline(text, start, end, MARKERS[format as InlineFormat]);
  }
  return lines(text, start, end, format as LineFormat);
}

export function formatForShortcut(event: {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}): Format | null {
  if (!(event.metaKey || event.ctrlKey) || event.altKey) {
    return null;
  }
  const key = event.key.toLowerCase();
  if (!event.shiftKey) {
    return key === 'b' ? 'bold' : key === 'i' ? 'italic' : key === 'e' ? 'code' : null;
  }
  switch (key) {
    case 'x':
      return 'strike';
    case 'h':
      return 'highlight';
    case '7':
    case '&':
      return 'numbered';
    case '8':
    case '*':
      return 'bullet';
    case '9':
    case '(':
      return 'task';
    case '.':
    case '>':
      return 'quote';
    default:
      return null;
  }
}

const TASK_STATE: Readonly<Record<string, string>> = { ' ': 'x', x: ' ', X: ' ' };

export function toggleTaskAt(text: string, span: { start: number; end: number }): string | null {
  const at = span.start + 1;
  const next = TASK_STATE[text[at] ?? ''];
  if (
    next === undefined ||
    span.end - span.start !== 3 ||
    text[span.start] !== '[' ||
    text[span.start + 2] !== ']'
  ) {
    return null;
  }
  return `${text.slice(0, at)}${next}${text.slice(at + 1)}`;
}
