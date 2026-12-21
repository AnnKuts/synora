import { describe, expect, it } from 'vitest';
import { parseNote } from '../../src/knowledge/knowledge-parser.js';
import type {
  BlockNode,
  InlineNode,
  SourceSpan,
  TableCellNode,
  TableNode,
  TableRowNode,
  TextNode,
} from '../../src/markdown/ast.js';
import { parseMarkdown } from '../../src/markdown/markdown-parser.js';
import { spanViolations } from './support/spans.js';

type Align = TableNode['align'][number];

function blocks(source: string): BlockNode[] {
  const document = parseMarkdown(source);
  expect(spanViolations(source, document, document.span)).toEqual([]);
  return document.children;
}

function span(start: number, end: number): SourceSpan {
  return { start, end };
}

function find(source: string, needle: string, from = 0): number {
  const index = source.indexOf(needle, from);
  if (index === -1) throw new Error(`${JSON.stringify(needle)} not in ${JSON.stringify(source)}`);
  return index;
}

function txt(source: string, value: string, from = 0): InlineNode {
  const start = find(source, value, from);
  return { type: 'text', value, span: span(start, start + value.length) };
}

function cell(source: string, value: string, from = 0, children?: InlineNode[]): TableCellNode {
  const start = find(source, value, from);
  return {
    type: 'tableCell',
    span: span(start, start + value.length),
    children: children ?? [txt(source, value, start)],
  };
}

function emptyCell(at: number): TableCellNode {
  return { type: 'tableCell', span: span(at, at), children: [] };
}

function row(source: string, line: string, cells: TableCellNode[], from = 0): TableRowNode {
  const start = find(source, line, from);
  return { type: 'tableRow', span: span(start, start + line.length), cells };
}

function line(source: string, text: string, from = 0): SourceSpan {
  const start = find(source, text, from);
  return span(start, start + text.length);
}

function table(
  align: Align[],
  header: TableRowNode,
  delimiterSpan: SourceSpan,
  rows: TableRowNode[] = [],
): TableNode {
  return {
    type: 'table',
    align,
    delimiterSpan,
    header,
    rows,
    span: span(header.span.start, rows.at(-1)?.span.end ?? delimiterSpan.end),
  };
}

function paragraph(source: string, value: string, from = 0): BlockNode {
  const start = find(source, value, from);
  return {
    type: 'paragraph',
    span: span(start, start + value.length),
    children: [txt(source, value, start)],
  };
}

const AB = '| a | b |\n| - | - |\n';

function abTable(source: string, rows: TableRowNode[] = [], offset = 0): TableNode {
  return table(
    [null, null],
    row(source, '| a | b |', [cell(source, 'a', offset), cell(source, 'b', offset)], offset),
    line(source, '| - | - |', offset),
    rows,
  );
}

describe('MD-02b.9 cmark-gfm termination matrix (D-090 item 1): the table ends and the line is read as its own block', () => {
  it('ends at a blank line; the next line is a paragraph', () => {
    const source = `${AB}| c | d |\n\n| e | f |`;
    expect(blocks(source)).toEqual([
      abTable(source, [row(source, '| c | d |', [cell(source, 'c'), cell(source, 'd')])]),
      paragraph(source, '| e | f |'),
    ]);
  });

  it('ends at a lazy continuation line of a quote: the line is never a row', () => {
    const source = '> | a | b |\n> | - | - |\n| c | d |';
    expect(blocks(source)).toEqual([
      { type: 'blockQuote', span: span(0, 23), children: [abTable(source)] },
      paragraph(source, '| c | d |'),
    ]);
  });

  it('ends at indented code with 4 spaces, also when the line holds pipes', () => {
    const source = `${AB}    c | d`;
    expect(blocks(source)).toEqual([
      abTable(source),
      {
        type: 'codeBlock',
        fenced: false,
        value: 'c | d\n',
        info: null,
        language: null,
        span: span(20, 29),
      },
    ]);
  });

  it('ends at indented code with a tab', () => {
    const source = `${AB}\tx`;
    expect(blocks(source)).toEqual([
      abTable(source),
      {
        type: 'codeBlock',
        fenced: false,
        value: 'x\n',
        info: null,
        language: null,
        span: span(20, 22),
      },
    ]);
  });

  it('ends at an ordered list start other than 1', () => {
    const source = `${AB}2. x`;
    expect(blocks(source)).toEqual([
      abTable(source),
      {
        type: 'list',
        ordered: true,
        start: 2,
        tight: true,
        span: span(20, 24),
        children: [
          {
            type: 'listItem',
            task: null,
            span: span(20, 24),
            children: [paragraph(source, 'x', 20)],
          },
        ],
      },
    ]);
  });

  it('ends at an empty list item ("-" and "* ")', () => {
    for (const marker of ['-', '* ']) {
      const source = `${AB}${marker}`;
      expect(blocks(source)).toEqual([
        abTable(source),
        {
          type: 'list',
          ordered: false,
          start: null,
          tight: true,
          span: span(20, 21),
          children: [{ type: 'listItem', task: null, span: span(20, 21), children: [] }],
        },
      ]);
    }
  });

  it('ends at a non-empty list item', () => {
    const source = `${AB}- x`;
    expect(blocks(source)).toEqual([
      abTable(source),
      {
        type: 'list',
        ordered: false,
        start: null,
        tight: true,
        span: span(20, 23),
        children: [
          {
            type: 'listItem',
            task: null,
            span: span(20, 23),
            children: [paragraph(source, 'x', 20)],
          },
        ],
      },
    ]);
  });

  it('ends at a block quote', () => {
    const source = `${AB}> q`;
    expect(blocks(source)).toEqual([
      abTable(source),
      { type: 'blockQuote', span: span(20, 23), children: [paragraph(source, 'q')] },
    ]);
  });

  it('ends at a fence', () => {
    const source = `${AB}\`\`\`\nx\n\`\`\``;
    expect(blocks(source)).toEqual([
      abTable(source),
      {
        type: 'codeBlock',
        fenced: true,
        value: 'x\n',
        info: '',
        language: null,
        span: span(20, 29),
      },
    ]);
  });

  it('ends at an ATX heading', () => {
    const source = `${AB}# h`;
    expect(blocks(source)).toEqual([
      abTable(source),
      { type: 'heading', level: 1, span: span(20, 23), children: [txt(source, 'h', 20)] },
    ]);
  });

  it('"---" after a body row is a thematic break, not a setext underline', () => {
    const source = `${AB}| c | d |\n---`;
    expect(blocks(source)).toEqual([
      abTable(source, [row(source, '| c | d |', [cell(source, 'c'), cell(source, 'd')])]),
      { type: 'thematicBreak', span: span(30, 33) },
    ]);
  });

  it('"***" ends the table as a thematic break', () => {
    const source = `${AB}***`;
    expect(blocks(source)).toEqual([
      abTable(source),
      { type: 'thematicBreak', span: span(20, 23) },
    ]);
  });

  it.each([
    ['1 (<script>)', '<script>\nx'],
    ['2 (comment)', '<!-- x -->'],
    ['3 (processing instruction)', '<?x y'],
    ['4 (declaration)', '<!X y'],
    ['5 (CDATA)', '<![CDATA[ y'],
    ['6 (<div>)', '<div>x'],
  ])('ends at an HTML block of condition %s', (_name, html) => {
    const source = `${AB}${html}`;
    expect(blocks(source)).toEqual([
      abTable(source),
      { type: 'htmlBlock', value: html, span: span(20, 20 + html.length) },
    ]);
  });

  it('ends at a complete HTML tag alone on its line (condition 7), as cmark-gfm 0.29.0.gfm.2 does', () => {
    const source = `${AB}| c |\n<span>\nz\n\nw`;
    expect(blocks(source)).toEqual([
      abTable(source, [row(source, '| c |', [cell(source, 'c')])]),
      { type: 'htmlBlock', value: '<span>\nz', span: line(source, '<span>\nz') },
      paragraph(source, 'w'),
    ]);
  });

  it('a lone "|" (also with trailing spaces) is not a row: the table ends and "|" starts a paragraph', () => {
    for (const lone of ['|', '| ', '  |']) {
      const source = `${AB}${lone}\nx`;
      const start = find(source, '|', 20);
      const lineEnd = 20 + lone.length;
      expect(blocks(source)).toEqual([
        abTable(source),
        {
          type: 'paragraph',
          span: span(start, source.length),
          children: [
            txt(source, '|', start),
            { type: 'softBreak', span: span(lineEnd, lineEnd + 1) },
            txt(source, 'x', lineEnd),
          ],
        },
      ]);
    }
  });
});

describe('MD-02b.9 cmark-gfm row matrix (D-090 item 1): these lines continue the table as rows', () => {
  it('a line without "|" is a row with one cell; missing cells stay missing', () => {
    const source = `${AB}plain x`;
    expect(blocks(source)).toEqual([
      abTable(source, [row(source, 'plain x', [cell(source, 'plain x')])]),
    ]);
  });

  it('"===" is a row, not a setext underline', () => {
    const source = `${AB}| c | d |\n===`;
    expect(blocks(source)).toEqual([
      abTable(source, [
        row(source, '| c | d |', [cell(source, 'c'), cell(source, 'd')]),
        row(source, '===', [cell(source, '===')]),
      ]),
    ]);
  });

  it('a line indented by 1–3 spaces is a row; the row span starts at its first non-space', () => {
    for (const indent of [' ', '  ', '   ']) {
      const source = `${AB}${indent}c`;
      expect(blocks(source)).toEqual([
        abTable(source, [row(source, 'c', [cell(source, 'c', 20)], 20)]),
      ]);
    }
  });

  it('a line starting with an HTML tag followed by more text (not condition 7) is a row', () => {
    const source = `${AB}<span>x</span>\n</span> y`;
    const open = find(source, '<span>');
    const close = find(source, '</span>');
    const second = find(source, '</span> y');
    expect(blocks(source)).toEqual([
      abTable(source, [
        row(source, '<span>x</span>', [
          cell(source, '<span>x</span>', 0, [
            { type: 'htmlInline', value: '<span>', span: span(open, open + 6) },
            txt(source, 'x', open),
            { type: 'htmlInline', value: '</span>', span: span(close, close + 7) },
          ]),
        ]),
        row(source, '</span> y', [
          cell(source, '</span> y', 0, [
            { type: 'htmlInline', value: '</span>', span: span(second, second + 7) },
            txt(source, ' y', second),
          ]),
        ]),
      ]),
    ]);
  });

  it('"||" is a row with one empty cell anchored after its first "|"', () => {
    const source = `${AB}||`;
    expect(blocks(source)).toEqual([abTable(source, [row(source, '||', [emptyCell(21)], 20)])]);
  });

  it('a row of dashes after the delimiter row is a body row', () => {
    const source = `${AB}| - | - |`;
    expect(blocks(source)).toEqual([
      abTable(source, [
        row(source, '| - | - |', [cell(source, '-', 20), cell(source, '-', 24)], 20),
      ]),
    ]);
  });
});

describe('MD-02b.9 table start (D-090 item 1, cmark-gfm)', () => {
  it('interrupts a paragraph: the lines before the header stay a paragraph', () => {
    const source = 'p\n| a | b |\n| - | - |\n| c | d |';
    expect(blocks(source)).toEqual([
      paragraph(source, 'p'),
      abTable(source, [row(source, '| c | d |', [cell(source, 'c'), cell(source, 'd')])], 2),
    ]);
  });

  it('needs no pipe in the header or in the delimiter row when the cell counts match', () => {
    for (const [source, align] of [
      ['a\n:-:', 'center'],
      ['a\n-:', 'right'],
      ['a\n|-', null],
      ['| a\n:-', 'left'],
    ] as const) {
      const header = source.slice(0, source.indexOf('\n'));
      expect(blocks(source)).toEqual([
        table(
          [align],
          row(source, header, [cell(source, 'a')]),
          line(source, source.slice(header.length + 1)),
        ),
      ]);
    }
  });

  it('a setext underline and a non-empty list item take precedence over a delimiter row', () => {
    expect(blocks('a\n---')).toEqual([
      { type: 'heading', level: 2, span: span(0, 5), children: [txt('a\n---', 'a')] },
    ]);
    expect(blocks('| a\n---')).toEqual([
      { type: 'heading', level: 2, span: span(0, 7), children: [txt('| a\n---', '| a')] },
    ]);
    const source = 'a | b\n- | -';
    expect(blocks(source)).toEqual([
      paragraph(source, 'a | b'),
      {
        type: 'list',
        ordered: false,
        start: null,
        tight: true,
        span: span(6, 11),
        children: [
          {
            type: 'listItem',
            task: null,
            span: span(6, 11),
            children: [paragraph(source, '| -', 6)],
          },
        ],
      },
    ]);
  });

  it('a delimiter row indented by 4 spaces stays paragraph text; 3 spaces start a table', () => {
    const four = '| a |\n    | - |';
    expect(blocks(four)).toEqual([
      {
        type: 'paragraph',
        span: span(0, 15),
        children: [
          txt(four, '| a |'),
          { type: 'softBreak', span: span(5, 6) },
          txt(four, '| - |', 6),
        ],
      },
    ]);
    const three = '| a |\n   | - |';
    expect(blocks(three)).toEqual([
      table([null], row(three, '| a |', [cell(three, 'a')]), line(three, '| - |', 6)),
    ]);
  });

  it('an indented paragraph continuation line can be the header', () => {
    const source = 'x\n    | a |\n| - |';
    expect(blocks(source)).toEqual([
      paragraph(source, 'x'),
      table([null], row(source, '| a |', [cell(source, 'a')]), line(source, '| - |', 7)),
    ]);
  });

  it('a lazy delimiter line does not start a table in the quote', () => {
    const source = '> | a |\n| - |';
    expect(blocks(source)).toEqual([
      {
        type: 'blockQuote',
        span: span(0, 13),
        children: [
          {
            type: 'paragraph',
            span: span(2, 13),
            children: [
              txt(source, '| a |'),
              { type: 'softBreak', span: span(7, 8) },
              txt(source, '| - |', 8),
            ],
          },
        ],
      },
    ]);
  });

  it('an invalid delimiter row or a column-count mismatch leaves the lines a paragraph exactly as before', () => {
    for (const source of [
      '| a | b |\n| - |\n| c |',
      '| a |\n| -x |',
      'a\n-|-',
      '| a | b |\n| : | - |',
    ]) {
      const lines = source.split('\n');
      const children: InlineNode[] = [];
      let offset = 0;
      lines.forEach((text, index) => {
        if (index > 0) children.push({ type: 'softBreak', span: span(offset - 1, offset) });
        children.push({ type: 'text', value: text, span: span(offset, offset + text.length) });
        offset += text.length + 1;
      });
      expect(blocks(source)).toEqual([
        { type: 'paragraph', span: span(0, source.length), children },
      ]);
    }
  });
});

describe('MD-02b.1 vendored GFM spec 0.29-gfm «Tables (extension)» examples 198–205: structure and alignment', () => {
  it('example 198: header, delimiter and one body row', () => {
    const source = '| foo | bar |\n| --- | --- |\n| baz | bim |\n';
    expect(blocks(source)).toEqual([
      table(
        [null, null],
        row(source, '| foo | bar |', [cell(source, 'foo'), cell(source, 'bar')]),
        line(source, '| --- | --- |'),
        [row(source, '| baz | bim |', [cell(source, 'baz'), cell(source, 'bim')])],
      ),
    ]);
  });

  it('example 199: alignment, rows without leading and trailing pipes', () => {
    const source = '| abc | defghi |\n:-: | -----------:\nbar | baz\n';
    expect(blocks(source)).toEqual([
      table(
        ['center', 'right'],
        row(source, '| abc | defghi |', [cell(source, 'abc'), cell(source, 'defghi')]),
        line(source, ':-: | -----------:'),
        [row(source, 'bar | baz', [cell(source, 'bar'), cell(source, 'baz')])],
      ),
    ]);
  });

  it('example 200: "\\|" does not split, stays an escape outside code and gives "|" in a cell code span (D-090 item 1)', () => {
    const source = '| f\\|oo  |\n| ------ |\n| b `\\|` az |\n| b **\\|** im |\n';
    const escape = (at: number): InlineNode => ({
      type: 'escape',
      value: '|',
      span: span(at, at + 2),
    });
    const code = find(source, '`\\|`');
    const strongEscape = find(source, '\\|', find(source, '**'));
    expect(blocks(source)).toEqual([
      table(
        [null],
        row(source, '| f\\|oo  |', [
          cell(source, 'f\\|oo', 0, [txt(source, 'f'), escape(3), txt(source, 'oo', 5)]),
        ]),
        line(source, '| ------ |'),
        [
          row(source, '| b `\\|` az |', [
            cell(source, 'b `\\|` az', 0, [
              txt(source, 'b ', code - 2),
              { type: 'inlineCode', value: '|', span: span(code, code + 4) },
              txt(source, ' az', code),
            ]),
          ]),
          row(source, '| b **\\|** im |', [
            cell(source, 'b **\\|** im', 0, [
              txt(source, 'b ', strongEscape - 4),
              {
                type: 'strong',
                span: span(strongEscape - 2, strongEscape + 4),
                children: [escape(strongEscape)],
              },
              txt(source, ' im', strongEscape + 4),
            ]),
          ]),
        ],
      ),
    ]);
  });

  it('example 201: the table ends at a block quote', () => {
    const source = '| abc | def |\n| --- | --- |\n| bar | baz |\n> bar\n';
    expect(blocks(source)).toEqual([
      table(
        [null, null],
        row(source, '| abc | def |', [cell(source, 'abc'), cell(source, 'def')]),
        line(source, '| --- | --- |'),
        [row(source, '| bar | baz |', [cell(source, 'bar'), cell(source, 'baz')])],
      ),
      { type: 'blockQuote', span: span(42, 47), children: [paragraph(source, 'bar', 42)] },
    ]);
  });

  it('example 202: a line without pipes is a row; the table ends at a blank line', () => {
    const source = '| abc | def |\n| --- | --- |\n| bar | baz |\nbar\n\nbar\n';
    expect(blocks(source)).toEqual([
      table(
        [null, null],
        row(source, '| abc | def |', [cell(source, 'abc'), cell(source, 'def')]),
        line(source, '| --- | --- |'),
        [
          row(source, '| bar | baz |', [cell(source, 'bar'), cell(source, 'baz')]),
          row(source, 'bar', [cell(source, 'bar', 42)], 42),
        ],
      ),
      paragraph(source, 'bar', 47),
    ]);
  });

  it('example 203: header and delimiter cell counts differ, so there is no table', () => {
    const source = '| abc | def |\n| --- |\n| bar |\n';
    expect(blocks(source)).toEqual([
      {
        type: 'paragraph',
        span: span(0, 29),
        children: [
          txt(source, '| abc | def |'),
          { type: 'softBreak', span: span(13, 14) },
          txt(source, '| --- |'),
          { type: 'softBreak', span: span(21, 22) },
          txt(source, '| bar |'),
        ],
      },
    ]);
  });

  it('example 204: a missing cell stays missing and an excess cell is kept (Synora keeps all source cells)', () => {
    const source = '| abc | def |\n| --- | --- |\n| bar |\n| bar | baz | boo |\n';
    expect(blocks(source)).toEqual([
      table(
        [null, null],
        row(source, '| abc | def |', [cell(source, 'abc'), cell(source, 'def')]),
        line(source, '| --- | --- |'),
        [
          row(source, '| bar |', [cell(source, 'bar', 28)], 28),
          row(source, '| bar | baz | boo |', [
            cell(source, 'bar', 36),
            cell(source, 'baz'),
            cell(source, 'boo'),
          ]),
        ],
      ),
    ]);
  });

  it('example 205: a header-only table has no body rows', () => {
    const source = '| abc | def |\n| --- | --- |\n';
    expect(blocks(source)).toEqual([
      table(
        [null, null],
        row(source, '| abc | def |', [cell(source, 'abc'), cell(source, 'def')]),
        line(source, '| --- | --- |'),
      ),
    ]);
  });
});

describe('MD-02b.2 cells: exact trees and spans', () => {
  it('missing, excess, empty and blank cells; leading and trailing pipes are optional', () => {
    const source = 'a | b\n--|--\n| c |\nd | e | f\n|  | \t |';
    const last = find(source, '|  | \t |');
    expect(blocks(source)).toEqual([
      table(
        [null, null],
        row(source, 'a | b', [cell(source, 'a'), cell(source, 'b')]),
        line(source, '--|--'),
        [
          row(source, '| c |', [cell(source, 'c')]),
          row(source, 'd | e | f', [cell(source, 'd'), cell(source, 'e'), cell(source, 'f')]),
          row(source, '|  | \t |', [emptyCell(last + 1), emptyCell(last + 4)]),
        ],
      ),
    ]);
  });

  it('a pipe inside a code span or a wiki link does not split; an escaped pipe never splits', () => {
    const source = '| a | b |\n|---|---|\n| `x|y` | [[T|l]] | c \\| d |';
    const code = find(source, '`x|y`');
    const escape = find(source, '\\|');
    expect(blocks(source)).toEqual([
      table(
        [null, null],
        row(source, '| a | b |', [cell(source, 'a'), cell(source, 'b')]),
        line(source, '|---|---|'),
        [
          row(source, '| `x|y` | [[T|l]] | c \\| d |', [
            cell(source, '`x|y`', 0, [
              { type: 'inlineCode', value: 'x|y', span: span(code, code + 5) },
            ]),
            cell(source, '[[T|l]]', 0, [
              {
                type: 'wikiLink',
                span: span(find(source, '[[T|l]]'), find(source, '[[T|l]]') + 7),
                children: [txt(source, 'T|l') as TextNode],
              },
            ]),
            cell(source, 'c \\| d', 0, [
              txt(source, 'c ', escape - 2),
              { type: 'escape', value: '|', span: span(escape, escape + 2) },
              txt(source, ' d', escape),
            ]),
          ]),
        ],
      ),
    ]);
  });

  it('rows split by CRLF and CR keep spans without line endings', () => {
    for (const ending of ['\r\n', '\r']) {
      const source = `| a | b |${ending}| - | - |${ending}| c |${ending}`;
      expect(blocks(source)).toEqual([
        abTable(source, [row(source, '| c |', [cell(source, 'c')])]),
      ]);
    }
  });

  it('a table in a list item, in a quote and in a callout body', () => {
    const inList = '- | a | b |\n  | - | - |\n  | c | d |';
    expect(blocks(inList)).toEqual([
      {
        type: 'list',
        ordered: false,
        start: null,
        tight: true,
        span: span(0, inList.length),
        children: [
          {
            type: 'listItem',
            task: null,
            span: span(0, inList.length),
            children: [
              abTable(inList, [row(inList, '| c | d |', [cell(inList, 'c'), cell(inList, 'd')])]),
            ],
          },
        ],
      },
    ]);
    const inQuote = '> | a | b |\n> | - | - |\n> c\nd';
    expect(blocks(inQuote)).toEqual([
      {
        type: 'blockQuote',
        span: span(0, 27),
        children: [abTable(inQuote, [row(inQuote, 'c', [cell(inQuote, 'c')], 24)])],
      },
      paragraph(inQuote, 'd', 28),
    ]);
    const inCallout = '> [!note] T\n> | a | b |\n> | - | - |\n> | c | d |';
    expect(blocks(inCallout)).toEqual([
      {
        type: 'callout',
        calloutType: 'note',
        fold: null,
        title: [txt(inCallout, 'T')],
        titleSpan: span(10, 11),
        span: span(0, inCallout.length),
        children: [
          abTable(
            inCallout,
            [row(inCallout, '| c | d |', [cell(inCallout, 'c', 12), cell(inCallout, 'd')])],
            12,
          ),
        ],
      },
    ]);
  });

  it('a list continuation line that is not indented is lazy and ends the table in the item', () => {
    const source = '- | a | b |\n  | - | - |\n| c | d |';
    expect(blocks(source)).toEqual([
      {
        type: 'list',
        ordered: false,
        start: null,
        tight: true,
        span: span(0, 23),
        children: [
          { type: 'listItem', task: null, span: span(0, 23), children: [abTable(source)] },
        ],
      },
      paragraph(source, '| c | d |'),
    ]);
  });

  it('cells are inline-parsed on their own: a code span opened in the header does not reach a body cell (T1)', () => {
    const source = '| `a | b |\n| - | - |\n| [[X]] ` | c |';
    expect(blocks(source)).toEqual([
      table(
        [null, null],
        row(source, '| `a | b |', [cell(source, '`a'), cell(source, 'b')]),
        line(source, '| - | - |'),
        [
          row(source, '| [[X]] ` | c |', [
            cell(source, '[[X]] `', 0, [
              {
                type: 'wikiLink',
                span: span(find(source, '[[X]]'), find(source, '[[X]]') + 5),
                children: [txt(source, 'X', find(source, '[[X]]')) as TextNode],
              },
              txt(source, ' `', find(source, '[[X]]')),
            ]),
            cell(source, 'c', 30),
          ]),
        ],
      ),
    ]);
  });
});

describe('deliberate deviations from cmark-gfm (D-090 item 1), each with its own test', () => {
  it('protective scan: cmark-gfm splits "`x|y`" and "[[T|l]]" into two cells; Synora keeps one cell', () => {
    const source = `${AB}| \`x|y\` | z |\n| [[T|l]] | z |`;
    const rows = blocks(source).flatMap((block) => (block.type === 'table' ? block.rows : []));
    expect(
      rows.map((item) => item.cells.map((entry) => source.slice(entry.span.start, entry.span.end))),
    ).toEqual([
      ['`x|y`', 'z'],
      ['[[T|l]]', 'z'],
    ]);
  });

  it('protective scan: a header with a protected pipe forms a table where cmark-gfm counts two header cells', () => {
    const source = '`|` a\n| - |';
    const code = find(source, '`|`');
    expect(blocks(source)).toEqual([
      table(
        [null],
        row(source, '`|` a', [
          cell(source, '`|` a', 0, [
            { type: 'inlineCode', value: '|', span: span(code, code + 3) },
            txt(source, ' a', code),
          ]),
        ]),
        line(source, '| - |'),
      ),
    ]);
  });

  it('Q-4: an escaped pipe in a cell wiki link stays an escape node; the collector reads it as the label separator', () => {
    const source = `${AB}| [[Graph\\|graph]] | [[A\\|B]] |`;
    const link = find(source, '[[Graph');
    const tableNode = blocks(source)[0] as TableNode;
    expect(tableNode.rows[0]?.cells[0]?.children).toEqual([
      {
        type: 'wikiLink',
        span: span(link, link + 16),
        children: [
          txt(source, 'Graph', link),
          { type: 'escape', value: '|', span: span(link + 7, link + 9) },
          txt(source, 'graph', link + 9),
        ],
      },
    ]);
    const links = parseNote({ fileName: 'N.md', relativePath: 'N.md', content: source }).wikiLinks;
    expect(links.map((entry) => [entry.target, entry.label])).toEqual([
      ['Graph', 'graph'],
      ['A', 'B'],
    ]);
  });

  it('D-084: a callout marker line is never a header (cmark-gfm has no callouts)', () => {
    const source = '> [!note] | a |\n> | - |';
    expect(blocks(source)).toEqual([
      {
        type: 'callout',
        calloutType: 'note',
        fold: null,
        title: [txt(source, '| a |')],
        titleSpan: span(10, 15),
        span: span(0, source.length),
        children: [paragraph(source, '| - |', 16)],
      },
    ]);
  });

  it('D-084: a table may interrupt the first callout body paragraph; the marker-only line keeps no paragraph', () => {
    const source = '> [!note]\n> | a |\n> | - |';
    expect(blocks(source)).toEqual([
      {
        type: 'callout',
        calloutType: 'note',
        fold: null,
        title: null,
        titleSpan: null,
        span: span(0, source.length),
        children: [
          table([null], row(source, '| a |', [cell(source, 'a')]), line(source, '| - |', 12)),
        ],
      },
    ]);
  });

  it('GFM example 200 (D-090 item 1, user 2026-12-20): "\\|" in a cell code span contributes "|" to the value; the span keeps the backslash', () => {
    const source = '| a | b |\n|-|-|\n| `x\\|y` | ` \\| ` |';
    const code = find(source, '`x\\|y`');
    const spaced = find(source, '` \\| `');
    const tableNode = blocks(source)[0] as TableNode;
    expect(tableNode.rows[0]?.cells.map((entry) => entry.children)).toEqual([
      [{ type: 'inlineCode', value: 'x|y', span: span(code, code + 6) }],
      [{ type: 'inlineCode', value: '|', span: span(spaced, spaced + 6) }],
    ]);
    expect(source.slice(code, code + 6)).toBe('`x\\|y`');
  });

  it('the same code span outside a table keeps "\\|" in its value (D-090 item 1)', () => {
    const source = '`x\\|y` and [`a\\|b`](u)';
    expect(blocks(source)).toEqual([
      {
        type: 'paragraph',
        span: span(0, source.length),
        children: [
          { type: 'inlineCode', value: 'x\\|y', span: span(0, 6) },
          txt(source, ' and '),
          {
            type: 'link',
            destination: 'u',
            title: null,
            span: span(11, source.length),
            children: [{ type: 'inlineCode', value: 'a\\|b', span: span(12, 18) }],
          },
        ],
      },
    ]);
  });

  it('a cell code span inside link text is decoded too; an escape next to it stays an escape node', () => {
    const source = '| a |\n|-|\n| [`a\\|b`](u) \\| |';
    const tableNode = blocks(source)[0] as TableNode;
    const link = find(source, '[`');
    const escape = find(source, '\\|', link + 10);
    expect(tableNode.rows[0]?.cells[0]?.children).toEqual([
      {
        type: 'link',
        destination: 'u',
        title: null,
        span: span(link, link + 11),
        children: [{ type: 'inlineCode', value: 'a|b', span: span(link + 1, link + 7) }],
      },
      txt(source, ' ', link + 11),
      { type: 'escape', value: '|', span: span(escape, escape + 2) },
    ]);
  });

  it('Q-4 and renameNote next to such a cell: the link target is still split at "\\|"', () => {
    const source = '| `x\\|y` | [[T\\|label]] |\n|-|-|';
    const links = parseNote({ fileName: 'N.md', relativePath: 'N.md', content: source }).wikiLinks;
    expect(links.map((entry) => [entry.target, entry.label, entry.raw])).toEqual([
      ['T', 'label', '[[T\\|label]]'],
    ]);
  });
});

describe('protective scan reads code spans as the inline parser does (MD-02b.6, D-090 item 3)', () => {
  it('a backtick run inside raw HTML does not open a protecting code span, so the pipe after it splits', () => {
    const source = '| a | b | c |\n|-|-|-|\n| <a title="``"> | `` |  |';
    const rows = (blocks(source)[0] as TableNode).rows;
    expect(
      rows.map((item) => item.cells.map((entry) => source.slice(entry.span.start, entry.span.end))),
    ).toEqual([['<a title="``">', '``', '']]);
  });

  it('a backtick run before the HTML still pairs with a backtick inside it (leftmost construct wins)', () => {
    const source = '| a | b |\n|-|-|\n| `x <b title="|` y"> | z |';
    const rows = (blocks(source)[0] as TableNode).rows;
    expect(
      rows.map((item) => item.cells.map((entry) => source.slice(entry.span.start, entry.span.end))),
    ).toEqual([['`x <b title="|` y">', 'z']]);
  });
});

describe('MD-02b.12 raw HTML wins over wiki links and code spans in the row scan (D-090 item 9b)', () => {
  it.each([
    ['| <a title="[[x|y]]"> | b |', ['<a title="[[x', 'y]]">', 'b']],
    ['| [[<a>|x]] | b |', ['[[<a>', 'x]]', 'b']],
    ['| <a title="`"> | x ` |', ['<a title="`">', 'x `']],
  ])('%j splits at every pipe in or after the HTML', (rowLine, expected) => {
    const source = `| h | b |\n|-|-|\n${rowLine}`;
    const rows = (blocks(source)[0] as TableNode).rows;
    expect(rows[0]?.cells.map((entry) => source.slice(entry.span.start, entry.span.end))).toEqual(
      expected,
    );
  });
});

describe('table span invariants (MD-A review, scope 6)', () => {
  it('hold for every input of this file', () => {
    expect(new Set(TABLE_INPUTS).size).toBe(77);
    const violations = TABLE_INPUTS.flatMap((source) => {
      const document = parseMarkdown(source);
      return spanViolations(source, document, document.span).map(
        (message) => `${JSON.stringify(source)}: ${message}`,
      );
    });
    expect(violations).toEqual([]);
  });

  it('the checker reports a row with a line ending, a cell holding its pipe and a misplaced delimiter span', () => {
    const source = '| a |\n| - |\n| b |';
    const good = parseMarkdown(source);
    const tableNode = good.children[0] as TableNode;
    const bad = (patch: Partial<TableNode>) => ({
      ...good,
      children: [{ ...tableNode, ...patch }],
    });
    const header = tableNode.header;
    expect(
      spanViolations(source, bad({ header: { ...header, span: span(0, 7) } }), good.span),
    ).toContain('tableRow@0-7: row contains a line ending');
    expect(
      spanViolations(
        source,
        bad({
          header: {
            ...header,
            cells: [{ ...(header.cells[0] as TableCellNode), span: span(0, 3), children: [] }],
          },
        }),
        good.span,
      ),
    ).toContain('tableCell@0-3: cell span includes a splitting "|"');
    expect(spanViolations(source, bad({ delimiterSpan: span(13, 16) }), good.span)).toContain(
      'table@0-17: delimiterSpan ends after the first body row starts',
    );
  });
});

const TABLE_INPUTS: readonly string[] = [
  '| a | b |\n| - | - |\n| c | d |\n\n| e | f |',
  '> | a | b |\n> | - | - |\n| c | d |',
  '| a | b |\n| - | - |\n    c | d',
  '| a | b |\n| - | - |\n\tx',
  '| a | b |\n| - | - |\n2. x',
  '| a | b |\n| - | - |\n-',
  '| a | b |\n| - | - |\n* ',
  '| a | b |\n| - | - |\n- x',
  '| a | b |\n| - | - |\n> q',
  '| a | b |\n| - | - |\n```\nx\n```',
  '| a | b |\n| - | - |\n# h',
  '| a | b |\n| - | - |\n| c | d |\n---',
  '| a | b |\n| - | - |\n***',
  '| a | b |\n| - | - |\n<script>\nx',
  '| a | b |\n| - | - |\n<!-- x -->',
  '| a | b |\n| - | - |\n<?x y',
  '| a | b |\n| - | - |\n<!X y',
  '| a | b |\n| - | - |\n<![CDATA[ y',
  '| a | b |\n| - | - |\n<div>x',
  '| a | b |\n| - | - |\n| c |\n<span>\nz\n\nw',
  '| a | b |\n| - | - |\n|\nx',
  '| a | b |\n| - | - |\n| \nx',
  '| a | b |\n| - | - |\n  |\nx',
  '| a | b |\n| - | - |\nplain x',
  '| a | b |\n| - | - |\n| c | d |\n===',
  '| a | b |\n| - | - |\n c',
  '| a | b |\n| - | - |\n  c',
  '| a | b |\n| - | - |\n   c',
  '| a | b |\n| - | - |\n<span>x</span>\n</span> y',
  '| a | b |\n| - | - |\n||',
  '| a | b |\n| - | - |\n| - | - |',
  'p\n| a | b |\n| - | - |\n| c | d |',
  'a\n:-:',
  'a\n-:',
  'a\n|-',
  '| a\n:-',
  'a\n---',
  '| a\n---',
  'a | b\n- | -',
  '| a |\n    | - |',
  '| a |\n   | - |',
  'x\n    | a |\n| - |',
  '> | a |\n| - |',
  '| a | b |\n| - |\n| c |',
  '| a |\n| -x |',
  'a\n-|-',
  '| a | b |\n| : | - |',
  '| foo | bar |\n| --- | --- |\n| baz | bim |\n',
  '| abc | defghi |\n:-: | -----------:\nbar | baz\n',
  '| f\\|oo  |\n| ------ |\n| b `\\|` az |\n| b **\\|** im |\n',
  '| abc | def |\n| --- | --- |\n| bar | baz |\n> bar\n',
  '| abc | def |\n| --- | --- |\n| bar | baz |\nbar\n\nbar\n',
  '| abc | def |\n| --- |\n| bar |\n',
  '| abc | def |\n| --- | --- |\n| bar |\n| bar | baz | boo |\n',
  '| abc | def |\n| --- | --- |\n',
  'a | b\n--|--\n| c |\nd | e | f\n|  | \t |',
  '| a | b |\n|---|---|\n| `x|y` | [[T|l]] | c \\| d |',
  '| a | b |\r\n| - | - |\r\n| c |\r\n',
  '| a | b |\r| - | - |\r| c |\r',
  '- | a | b |\n  | - | - |\n  | c | d |',
  '> | a | b |\n> | - | - |\n> c\nd',
  '> [!note] T\n> | a | b |\n> | - | - |\n> | c | d |',
  '- | a | b |\n  | - | - |\n| c | d |',
  '| `a | b |\n| - | - |\n| [[X]] ` | c |',
  '| a | b |\n| - | - |\n| `x|y` | z |\n| [[T|l]] | z |',
  '`|` a\n| - |',
  '| a | b |\n| - | - |\n| [[Graph\\|graph]] | [[A\\|B]] |',
  '> [!note] | a |\n> | - |',
  '> [!note]\n> | a |\n> | - |',
  '| a | b |\n|-|-|\n| `x\\|y` | ` \\| ` |',
  '`x\\|y` and [`a\\|b`](u)',
  '| a |\n|-|\n| [`a\\|b`](u) \\| |',
  '| a | b | c |\n|-|-|-|\n| <a title="``"> | `` |  |',
  '| a | b |\n|-|-|\n| `x <b title="|` y"> | z |',
  '| h | b |\n|-|-|\n| <a title="[[x|y]]"> | b |',
  '| h | b |\n|-|-|\n| [[<a>|x]] | b |',
  '| h | b |\n|-|-|\n| <a title="`"> | x ` |',
];
