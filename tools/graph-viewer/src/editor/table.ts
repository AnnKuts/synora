import MarkdownIt from 'markdown-it';

export type CellAlign = 'left' | 'center' | 'right' | null;

export interface TableCell {
  start: number;
  end: number;
  align: CellAlign;
}

export interface TableLayout {
  header: TableCell[];
  rows: TableCell[][];
}

interface Range {
  start: number;
  end: number;
}

const tables = new MarkdownIt('zero', { html: false }).enable('table');

function insideRange(position: number, ranges: readonly Range[]): Range | undefined {
  return ranges.find((range) => range.start <= position && position < range.end);
}

function blank(text: string, ranges: readonly Range[], start: number, end: number): string {
  let result = '';
  for (let position = start; position < end; position += 1) {
    const char = text[position] ?? '';
    result += insideRange(position, ranges) === undefined || char === '\n' ? char : 'x';
  }
  return result;
}

function lineRanges(text: string, start: number, end: number): Range[] {
  const lines: Range[] = [];
  let from = start;
  while (from <= end) {
    const newline = text.indexOf('\n', from);
    const to = newline === -1 || newline > end ? end : newline;
    lines.push({ start: from, end: text[to - 1] === '\r' ? to - 1 : to });
    if (to >= end) {
      break;
    }
    from = to + 1;
  }
  return lines;
}

function trimmed(text: string, start: number, end: number): Range {
  let from = start;
  let to = end;
  while (from < to && (text[from] === ' ' || text[from] === '\t')) {
    from += 1;
  }
  while (to > from && (text[to - 1] === ' ' || text[to - 1] === '\t')) {
    to -= 1;
  }
  return { start: from, end: to };
}

function cellRanges(text: string, line: Range, atomic: readonly Range[]): Range[] {
  const { start: from } = trimmed(text, line.start, line.end);
  let position = text[from] === '|' ? from + 1 : from;
  let cellStart = position;
  const cells: Range[] = [];
  while (position < line.end) {
    const whole = insideRange(position, atomic);
    if (whole !== undefined) {
      position = whole.end;
      continue;
    }
    const char = text[position];
    if (char === '\\') {
      position += 2;
      continue;
    }
    if (char === '|') {
      cells.push(trimmed(text, cellStart, position));
      cellStart = position + 1;
    }
    position += 1;
  }
  const rest = trimmed(text, cellStart, line.end);
  if (rest.start < rest.end || cells.length === 0) {
    cells.push(rest);
  }
  return cells;
}

function alignOf(style: string | number | null): CellAlign {
  const value = /text-align:\s*(left|center|right)/.exec(String(style ?? ''))?.[1];
  return value === 'left' || value === 'center' || value === 'right' ? value : null;
}

export function tableLayout(
  text: string,
  start: number,
  end: number,
  atomic: readonly Range[],
): TableLayout | null {
  if (!text.slice(start, end).includes('|')) {
    return null;
  }
  const tokens = tables.parse(blank(text, atomic, start, end), {});
  const open = tokens[0];
  const closeIndex = tokens.findIndex((token) => token.type === 'table_close');
  if (open?.type !== 'table_open' || closeIndex !== tokens.length - 1) {
    return null;
  }
  const aligns: CellAlign[] = [];
  let bodyRows = 0;
  for (const token of tokens) {
    if (token.type === 'th_open') {
      aligns.push(alignOf(token.attrGet('style')));
    }
    if (token.type === 'tr_open') {
      bodyRows += 1;
    }
  }
  bodyRows -= 1;
  const lines = lineRanges(text, start, end);
  const [headerLine, , ...bodyLines] = lines;
  if (headerLine === undefined || bodyLines.length !== bodyRows) {
    return null;
  }
  const header = cellRanges(text, headerLine, atomic);
  if (header.length !== aligns.length) {
    return null;
  }
  const cell = (range: Range | undefined, index: number): TableCell => ({
    start: range?.start ?? 0,
    end: range?.end ?? 0,
    align: aligns[index] ?? null,
  });
  return {
    header: header.map(cell),
    rows: bodyLines.map((line) => {
      const cells = cellRanges(text, line, atomic);
      return aligns.map((_, index) => cell(cells[index], index));
    }),
  };
}
