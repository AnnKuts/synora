import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { LinkInfo } from '../../../src/index.js';
import { parseMarkdown } from '../../../src/markdown/markdown-parser.js';
import { MarkdownView } from '../src/components/MarkdownView.js';
import { tableLayout } from '../src/editor/table.js';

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
  const [paragraph] = parseMarkdown(text).children;
  if (paragraph === undefined) throw new Error('no block');
  const layout = tableLayout(text, paragraph.span.start, paragraph.span.end, []);
  return layout === null
    ? null
    : {
        header: layout.header.map((cell) => [text.slice(cell.start, cell.end), cell.align]),
        rows: layout.rows.map((row) => row.map((cell) => text.slice(cell.start, cell.end))),
      };
}

describe('table layout from the source text, recognised by markdown-it', () => {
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

  it('pads short rows, drops extra cells and keeps an escaped pipe inside its cell', () => {
    expect(cells('| A | B |\n|---|---|\n| 1 |\n| 1 | 2 | 3 |\n| a \\| b | c |')?.rows).toEqual([
      ['1', ''],
      ['1', '2'],
      ['a \\| b', 'c'],
    ]);
  });

  it('is not a table without a matching delimiter row', () => {
    expect(cells('a | b')).toBeNull();
    expect(cells('| a | b |\n|---|')).toBeNull();
    expect(cells('| a | b |\n| c | d |')).toBeNull();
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
