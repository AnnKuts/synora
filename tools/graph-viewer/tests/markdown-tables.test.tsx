import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { LinkInfo } from '../../../src/index.js';
import { parseMarkdown } from '../../../src/markdown/markdown-parser.js';
import { MarkdownView } from '../src/components/MarkdownView.js';

const resolved = (raw: string, target: string): LinkInfo => ({
  text: raw,
  source: 'N.md',
  status: 'resolved',
  target,
});

function view(text: string, links?: LinkInfo[]): string {
  return renderToStaticMarkup(<MarkdownView text={text} source="N.md" links={links} />);
}

function cells(text: string) {
  const blocks = parseMarkdown(text).children;
  const table = blocks[0];
  if (table?.type !== 'table') {
    return null;
  }
  expect(blocks).toHaveLength(1);
  return {
    header: table.header.cells.map((cell, index) => [
      text.slice(cell.span.start, cell.span.end),
      table.align[index],
    ]),
    rows: table.rows.map((row) =>
      row.cells.map((cell) => text.slice(cell.span.start, cell.span.end)),
    ),
  };
}

describe('table cells and alignment from the table node (MD-04b, migrated from the markdown-it layout tests)', () => {
  it('finds header and body cells with their alignment at their source positions', () => {
    expect(cells('| A | B | C |\n|:--|:-:|--:|\n| 1 | 2 | 3 |\n| x | y | z |')).toEqual({
      header: [
        ['A', 'left'],
        ['B', 'center'],
        ['C', 'right'],
      ],
      rows: [
        ['1', '2', '3'],
        ['x', 'y', 'z'],
      ],
    });
    expect(cells('A | B\n--- | ---\n1 | 2')).toEqual({
      header: [
        ['A', null],
        ['B', null],
      ],
      rows: [['1', '2']],
    });
  });

  it('keeps short rows, extra cells and an escaped pipe in the node, and the view pads and hides cells', () => {
    const text = '| A | B |\n|---|---|\n| 1 |\n| 1 | 2 | 3 |\n| a \\| b | c |';
    expect(cells(text)?.rows).toEqual([['1'], ['1', '2', '3'], ['a \\| b', 'c']]);
    expect(view(text)).toBe(
      '<div class="markdown"><div class="md-table"><table><thead><tr><th>A</th><th>B</th></tr></thead><tbody>' +
        '<tr><td>1</td><td></td></tr><tr><td>1</td><td>2</td></tr><tr><td>a | b</td><td>c</td></tr>' +
        '</tbody></table></div></div>',
    );
  });

  it('is not a table without a matching delimiter row', () => {
    for (const text of ['a | b', '| a | b |\n|---|', '| a | b |\n| c | d |']) {
      expect(cells(text)).toBeNull();
      expect(parseMarkdown(text).children.map((block) => block.type)).toEqual(['paragraph']);
      expect(view(text)).toMatch(
        /^<div class="markdown"><p>[^<]*(<br class="md-soft-break"\/>[^<]*)*<\/p><\/div>$/,
      );
    }
  });
});

describe('MarkdownView: tables', () => {
  it('renders a scrollable table with header cells and alignment, and formats cell text', () => {
    const html = view('| Name | **Count** |\n|:-----|------:|\n| `a|b` | ==2== |');

    expect(html).toContain('<div class="md-table"><table><thead><tr>');
    expect(html).toContain('<th style="text-align:left">Name</th>');
    expect(html).toContain('<th style="text-align:right"><strong>Count</strong></th>');
    expect(html).not.toContain('<p>');
  });

  it('keeps wiki links, with or without a label, inside one cell with their resolution', () => {
    const html = view('| Note | Link |\n|---|---|\n| one | [[A|label]] |\n| two | [[B]] |', [
      resolved('[[A|label]]', 'A.md'),
      resolved('[[B]]', 'B.md'),
    ]);

    expect(html).toContain(
      '<td><button type="button" class="wiki-link" title="A.md">label</button></td>',
    );
    expect(html).toContain(
      '<td><button type="button" class="wiki-link" title="B.md">B</button></td>',
    );
    expect(html.match(/<tr>/g)).toHaveLength(3);
  });

  it('keeps a code span with a pipe in one cell, as the parser reads it', () => {
    const html = view('| a | b |\n|---|---|\n| `x|y` | z |');

    expect(html).toContain('<tbody><tr><td><code>x|y</code></td><td>z</td></tr></tbody>');
  });

  it('shows an escaped pipe as a pipe and leaves text that is not a table as a paragraph', () => {
    expect(view('| A |\n|---|\n| x \\| y |')).toContain('<td>x | y</td>');
    expect(view('just a | pipe')).toBe('<div class="markdown"><p>just a | pipe</p></div>');
  });
});
