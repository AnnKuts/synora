import { describe, expect, it } from 'vitest';
import type { BlockNode, InlineNode, SourceSpan, TextNode } from '../../src/markdown/ast.js';
import { parseMarkdown } from '../../src/markdown/markdown-parser.js';
import { spanViolations } from './support/spans.js';

function blocks(source: string): BlockNode[] {
  const document = parseMarkdown(source);
  expect(spanViolations(source, document, document.span)).toEqual([]);
  return document.children;
}

function span(start: number, end: number): SourceSpan {
  return { start, end };
}

function text(value: string, start: number): TextNode {
  return { type: 'text', value, span: span(start, start + value.length) };
}

function wiki(target: string, start: number): InlineNode {
  return {
    type: 'wikiLink',
    span: span(start, start + target.length + 4),
    children: [text(target, start + 2)],
  };
}

describe('CP2 §2.1 table cells parse formatting through the MD-01b path (D-090 item 8, D-089 item 3)', () => {
  it('| **`x|y`** | z | with a delimiter row is a table whose cell holds strong > inlineCode "x|y"', () => {
    const source = '| **`x|y`** | z |\n| - | - |';
    expect(blocks(source)).toEqual([
      {
        type: 'table',
        align: [null, null],
        delimiterSpan: span(18, 27),
        header: {
          type: 'tableRow',
          span: span(0, 17),
          cells: [
            {
              type: 'tableCell',
              span: span(2, 11),
              children: [
                {
                  type: 'strong',
                  span: span(2, 11),
                  children: [{ type: 'inlineCode', value: 'x|y', span: span(4, 9) }],
                },
              ],
            },
            { type: 'tableCell', span: span(14, 15), children: [text('z', 14)] },
          ],
        },
        rows: [],
        span: span(0, 27),
      },
    ]);
  });

  it('an escaped pipe in that code span gives "|" in the value and keeps the backslash in the span (D-090 item 1)', () => {
    const source = '| a |\n|-|\n| **`x\\|y`** |';
    const table = blocks(source)[0];
    expect(table?.type === 'table' && table.rows[0]?.cells[0]?.children).toEqual([
      {
        type: 'strong',
        span: span(12, 22),
        children: [{ type: 'inlineCode', value: 'x|y', span: span(14, 20) }],
      },
    ]);
  });
});

describe('CP2 §2.3 callout title with formatting and a table in the callout body (D-084 × D-090 × MD-01b)', () => {
  it('keeps the formatted title with its wiki link and parses the body table with formatted cells', () => {
    const source = '> [!note] **Bold [[A]]**\n> | a | b |\n> | - | - |\n> | [[B]] | *c* |';
    expect(blocks(source)).toEqual([
      {
        type: 'callout',
        calloutType: 'note',
        fold: null,
        title: [
          {
            type: 'strong',
            span: span(10, 24),
            children: [text('Bold ', 12), wiki('A', 17)],
          },
        ],
        titleSpan: span(10, 24),
        span: span(0, 66),
        children: [
          {
            type: 'table',
            align: [null, null],
            delimiterSpan: span(39, 48),
            header: {
              type: 'tableRow',
              span: span(27, 36),
              cells: [
                { type: 'tableCell', span: span(29, 30), children: [text('a', 29)] },
                { type: 'tableCell', span: span(33, 34), children: [text('b', 33)] },
              ],
            },
            rows: [
              {
                type: 'tableRow',
                span: span(51, 66),
                cells: [
                  { type: 'tableCell', span: span(53, 58), children: [wiki('B', 53)] },
                  {
                    type: 'tableCell',
                    span: span(61, 64),
                    children: [{ type: 'emphasis', span: span(61, 64), children: [text('c', 62)] }],
                  },
                ],
              },
            ],
            span: span(27, 66),
          },
        ],
      },
    ]);
  });
});
