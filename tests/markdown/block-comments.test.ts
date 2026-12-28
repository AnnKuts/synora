import { describe, expect, it } from 'vitest';
import type { DocumentNode } from '../../src/markdown/ast.js';
import { parseMarkdown } from '../../src/markdown/markdown-parser.js';
import { expectWellFormedSpans } from './support/spans.js';

type Compact = unknown;

function compact(value: unknown): Compact {
  if (Array.isArray(value)) return value.map(compact);
  if (value === null || typeof value !== 'object') return value;
  const out: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(value)) {
    const span = field as { start?: unknown; end?: unknown } | null;
    out[key] =
      /span$/i.test(key) && span !== null && typeof span === 'object' && 'start' in span
        ? `${String(span.start)}-${String(span.end)}`
        : compact(field);
  }
  return out;
}

function blocks(source: string): Compact {
  const document: DocumentNode = parseMarkdown(source);
  expectWellFormedSpans(source, document, document.span);
  return compact(document.children);
}

const text = (value: string, span: string) => ({ type: 'text', value, span });
const soft = (span: string) => ({ type: 'softBreak', span });
const para = (span: string, children: unknown[]) => ({ type: 'paragraph', span, children });
const commentBlock = (value: string, span: string) => ({ type: 'commentBlock', value, span });
const item = (span: string, children: unknown[]) => ({
  type: 'listItem',
  task: null,
  span,
  children,
});
const bullets = (span: string, children: unknown[], tight = true) => ({
  type: 'list',
  ordered: false,
  start: null,
  tight,
  span,
  children,
});

describe('MD-03.2 block rule (a): a %% line opens a commentBlock only with a valid closer (D-095 item 4a)', () => {
  it('opens with a closer; span from the opening %% to the end of the closing %%, value the raw slice', () => {
    expect(blocks('%%\n[[A]]\n%%')).toEqual([commentBlock('\n[[A]]\n', '0-11')]);
    expect(blocks('   %%\nx\n%%')).toEqual([commentBlock('\nx\n', '3-10')]);
    expect(blocks('%%%\nx\n%%')).toEqual([commentBlock('%\nx\n', '0-8')]);
  });

  it('without a closer the lines are parsed normally and %% stays text (Q-1b)', () => {
    expect(blocks('%%\nx')).toEqual([
      para('0-4', [text('%%', '0-2'), soft('2-3'), text('x', '3-4')]),
    ]);
  });

  it('interrupts a paragraph only with a closer', () => {
    expect(blocks('a\n%%\nb\n%%')).toEqual([
      para('0-1', [text('a', '0-1')]),
      commentBlock('\nb\n', '2-9'),
    ]);
    expect(blocks('a\n%%\nb')).toEqual([
      para('0-6', [
        text('a', '0-1'),
        soft('1-2'),
        text('%%', '2-4'),
        soft('4-5'),
        text('b', '5-6'),
      ]),
    ]);
  });

  it('ends a table only with a closer (D-090 item 5); otherwise the %% line is a row', () => {
    const header = {
      type: 'tableRow',
      span: '0-5',
      cells: [{ type: 'tableCell', span: '2-3', children: [text('a', '2-3')] }],
    };
    const row = (value: string, span: string) => ({
      type: 'tableRow',
      span,
      cells: [{ type: 'tableCell', span, children: [text(value, span)] }],
    });
    const table = (span: string, rows: unknown[]) => ({
      type: 'table',
      align: [null],
      delimiterSpan: '6-11',
      header,
      rows,
      span,
    });
    expect(blocks('| a |\n| - |\n| b |\n%%\nx\n%%')).toEqual([
      table('0-17', [
        {
          type: 'tableRow',
          span: '12-17',
          cells: [{ type: 'tableCell', span: '14-15', children: [text('b', '14-15')] }],
        },
      ]),
      commentBlock('\nx\n', '18-25'),
    ]);
    expect(blocks('| a |\n| - |\n%%\nx')).toEqual([
      table('0-16', [row('%%', '12-14'), row('x', '15-16')]),
    ]);
  });

  it('\\%% at a line start opens nothing; four-space indentation is indented code', () => {
    expect(blocks('\\%%\nx\n%%')).toEqual([
      para('0-8', [
        { type: 'escape', value: '%', span: '0-2' },
        text('%', '2-3'),
        soft('3-4'),
        text('x', '4-5'),
        soft('5-6'),
        text('%%', '6-8'),
      ]),
    ]);
    expect(blocks('    %%\nx\n%%')).toEqual([
      { type: 'codeBlock', fenced: false, value: '%%\n', info: null, language: null, span: '0-6' },
      para('7-11', [text('x', '7-8'), soft('8-9'), text('%%', '9-11')]),
    ]);
  });

  it('an opener closed on its own line (%%a%% %%b) opens no block; the line stays inline content', () => {
    expect(blocks('%%a%% %%b\nc\n%%')).toEqual([
      para('0-14', [
        { type: 'comment', value: 'a', span: '0-5' },
        text(' ', '5-6'),
        { type: 'comment', value: 'b\nc\n', span: '6-14' },
      ]),
    ]);
    expect(blocks('%%%%\nx')).toEqual([
      para('0-6', [{ type: 'comment', value: '', span: '0-4' }, soft('4-5'), text('x', '5-6')]),
    ]);
  });
});

describe('MD-03.2 block rule (b): the rest of the closer line is a new paragraph, never a block start (D-095 item 4b)', () => {
  it('%% # h gives paragraph text "# h"; - a and > q stay text', () => {
    expect(blocks('%%\nx\n%% # h')).toEqual([
      commentBlock('\nx\n', '0-7'),
      para('8-11', [text('# h', '8-11')]),
    ]);
    expect(blocks('%%\n%% - a')).toEqual([
      commentBlock('\n', '0-5'),
      para('6-9', [text('- a', '6-9')]),
    ]);
    expect(blocks('%%\n%% > q')).toEqual([
      commentBlock('\n', '0-5'),
      para('6-9', [text('> q', '6-9')]),
    ]);
  });

  it('only spaces and tabs after the closer give no node; the next line starts fresh', () => {
    expect(blocks('%%\nx\n%%  \t\ny')).toEqual([
      commentBlock('\nx\n', '0-7'),
      para('11-12', [text('y', '11-12')]),
    ]);
  });

  it('following lines continue the remainder paragraph by the ordinary rules (continuation, setext)', () => {
    expect(blocks('%%\n%% a\nb')).toEqual([
      commentBlock('\n', '0-5'),
      para('6-9', [text('a', '6-7'), soft('7-8'), text('b', '8-9')]),
    ]);
    expect(blocks('a\n%%\nb\n%% c\n===')).toEqual([
      para('0-1', [text('a', '0-1')]),
      commentBlock('\nb\n', '2-9'),
      { type: 'heading', level: 1, span: '10-15', children: [text('c', '10-11')] },
    ]);
  });

  it('a remainder in a list item keeps the list tight (no blank line between the comment and its remainder)', () => {
    expect(blocks('- a\n  %%\n  b\n  %% c\n- d')).toEqual([
      bullets('0-23', [
        item('0-19', [
          para('2-3', [text('a', '2-3')]),
          commentBlock('\n  b\n  ', '6-17'),
          para('18-19', [text('c', '18-19')]),
        ]),
        item('20-23', [para('22-23', [text('d', '22-23')])]),
      ]),
    ]);
  });
});

describe('MD-03.2 block rule (c): the closer is the first %% on a later line continuing the same container (D-095 item 4c)', () => {
  it('the first %% of the later line closes; the rest of the line is the remainder', () => {
    expect(blocks('%%\nx %% y %%')).toEqual([
      commentBlock('\nx ', '0-7'),
      para('8-12', [text('y %%', '8-12')]),
    ]);
  });

  it('a lazy line never continues a quoted comment block: no block, the lines are one paragraph', () => {
    expect(blocks('> %%\n> a\nb\n> %%')).toEqual([
      {
        type: 'blockQuote',
        span: '0-15',
        children: [para('2-15', [{ type: 'comment', value: '\n> a\nb\n> ', span: '2-15' }])],
      },
    ]);
  });

  it('a line that closes the container ends the search: list item and quote with the closer outside', () => {
    expect(blocks('- %%\n  a\n- %%')).toEqual([
      bullets('0-13', [
        item('0-8', [para('2-8', [text('%%', '2-4'), soft('4-5'), text('a', '7-8')])]),
        item('9-13', [para('11-13', [text('%%', '11-13')])]),
      ]),
    ]);
    expect(blocks('> %%\n> a\n\n%%')).toEqual([
      {
        type: 'blockQuote',
        span: '0-8',
        children: [para('2-8', [text('%%', '2-4'), soft('4-5'), text('a', '7-8')])],
      },
      para('10-12', [text('%%', '10-12')]),
    ]);
  });

  it('container prefixes are consumed on every comment line; the value keeps them (nested quote and list)', () => {
    expect(blocks('> - %%\n>   x\n>   %%')).toEqual([
      {
        type: 'blockQuote',
        span: '0-19',
        children: [bullets('2-19', [item('2-19', [commentBlock('\n>   x\n>   ', '4-19')])])],
      },
    ]);
    expect(blocks('- %%\n\n  x\n  %%')).toEqual([
      bullets('0-14', [item('0-14', [commentBlock('\n\n  x\n  ', '2-14')])]),
    ]);
  });

  it('LF, CRLF and CR line endings', () => {
    expect(blocks('%%\r\nx\r%% y')).toEqual([
      commentBlock('\r\nx\r', '0-8'),
      para('9-10', [text('y', '9-10')]),
    ]);
  });
});

describe('MD-03.2 block interactions: fences, HTML blocks, callouts, quotes', () => {
  it('a fence opener inside a comment block is hidden; a %% inside a fence is code', () => {
    expect(blocks('%%\n```\n%%\n[[X]]')).toEqual([
      commentBlock('\n```\n', '0-9'),
      para('10-15', [{ type: 'wikiLink', span: '10-15', children: [text('X', '12-13')] }]),
    ]);
    expect(blocks('```\n%%\n```\n%%')).toEqual([
      { type: 'codeBlock', fenced: true, value: '%%\n', info: '', language: null, span: '0-10' },
      para('11-13', [text('%%', '11-13')]),
    ]);
  });

  it('a %% line inside an HTML block is HTML', () => {
    expect(blocks('<div>\n%%\n</div>\n\n%%')).toEqual([
      { type: 'htmlBlock', value: '<div>\n%%\n</div>', span: '0-15' },
      para('17-19', [text('%%', '17-19')]),
    ]);
  });

  it('a %% line on the second line of a callout follows rule (a): block with a closer, text without', () => {
    const callout = (span: string, children: unknown[]) => ({
      type: 'callout',
      calloutType: 'note',
      fold: null,
      title: [text('T', '10-11')],
      titleSpan: '10-11',
      span,
      children,
    });
    expect(blocks('> [!note] T\n> %%\n> x\n> %%')).toEqual([
      callout('0-25', [commentBlock('\n> x\n> ', '14-25')]),
    ]);
    expect(blocks('> [!note] T\n> %%\n> x')).toEqual([
      callout('0-20', [para('14-20', [text('%%', '14-16'), soft('16-17'), text('x', '19-20')])]),
    ]);
  });

  it('a callout title %% and a body %% never pair; a callout marker followed by an untitled comment block', () => {
    expect(blocks('> [!note] %%\n> x\n> %%')).toEqual([
      {
        type: 'callout',
        calloutType: 'note',
        fold: null,
        title: [text('%%', '10-12')],
        titleSpan: '10-12',
        span: '0-21',
        children: [para('15-21', [text('x', '15-16'), soft('16-17'), text('%%', '19-21')])],
      },
    ]);
    expect(blocks('> [!note]\n> %%\n> x\n> %%')).toEqual([
      {
        type: 'callout',
        calloutType: 'note',
        fold: null,
        title: null,
        titleSpan: null,
        span: '0-23',
        children: [commentBlock('\n> x\n> ', '12-23')],
      },
    ]);
  });

  it('a quote whose first child is a comment block is not a callout even with a marker-like remainder', () => {
    expect(blocks('> %%\n> %% [!note] x')).toEqual([
      {
        type: 'blockQuote',
        span: '0-19',
        children: [commentBlock('\n> ', '2-9'), para('10-19', [text('[!note] x', '10-19')])],
      },
    ]);
  });
});

describe('D-096 items 4 and 5: block-level \\%% closer and the loose-list counterpart of rule (b)', () => {
  it('\\%% never opens but closes a comment block: %%\\nx\\n\\%% y closes at offset 6, remainder y', () => {
    expect(blocks('%%\nx\n\\%% y')).toEqual([
      commentBlock('\nx\n\\', '0-8'),
      para('9-10', [text('y', '9-10')]),
    ]);
  });

  it('a blank line between items loosens the list; the remainder paragraph stays in its item', () => {
    expect(blocks('- a\n  %%\n  b\n  %% c\n\n- d')).toEqual([
      bullets(
        '0-24',
        [
          item('0-19', [
            para('2-3', [text('a', '2-3')]),
            commentBlock('\n  b\n  ', '6-17'),
            para('18-19', [text('c', '18-19')]),
          ]),
          item('21-24', [para('23-24', [text('d', '23-24')])]),
        ],
        false,
      ),
    ]);
  });

  it('blank lines inside a comment block do not loosen a list (like fences)', () => {
    expect(blocks('- a\n  %%\n\n  b\n  %%\n- d')).toEqual([
      bullets('0-22', [
        item('0-18', [para('2-3', [text('a', '2-3')]), commentBlock('\n\n  b\n  ', '6-18')]),
        item('19-22', [para('21-22', [text('d', '21-22')])]),
      ]),
    ]);
  });
});
