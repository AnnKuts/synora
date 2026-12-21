import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { LinkInfo } from '../../../src/index.js';
import type { TableNode } from '../../../src/markdown/ast.js';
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

function tableHtml(head: string, body: string): string {
  return `<div class="md-table"><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
}

function firstTable(text: string): TableNode {
  const found = parseMarkdown(text).children.find((block) => block.type === 'table');
  if (found?.type !== 'table') throw new Error('no table node');
  return found;
}

describe('MD-02b.7 MarkdownView renders table nodes from the AST (D-089)', () => {
  it('the parser gives a table node, and the view renders alignment per column', () => {
    const text = '| L | C | R | N |\n|:-|:-:|-:|-|\n| 1 | 2 | 3 | 4 |';
    expect(firstTable(text).align).toEqual(['left', 'center', 'right', null]);
    expect(view(text)).toBe(
      `<div class="markdown">${tableHtml(
        '<th style="text-align:left">L</th><th style="text-align:center">C</th><th style="text-align:right">R</th><th>N</th>',
        '<tr><td style="text-align:left">1</td><td style="text-align:center">2</td><td style="text-align:right">3</td><td>4</td></tr>',
      )}</div>`,
    );
  });

  it('renders a missing cell empty and shows no excess cell, as the markdown-it display did', () => {
    const text = '| a | b |\n|---|---|\n| 1 |\n| 1 | 2 | 3 |';
    expect(firstTable(text).rows.map((row) => row.cells.length)).toEqual([1, 3]);
    expect(view(text)).toBe(
      `<div class="markdown">${tableHtml(
        '<th>a</th><th>b</th>',
        '<tr><td>1</td><td></td></tr><tr><td>1</td><td>2</td></tr>',
      )}</div>`,
    );
  });

  it('shows an escaped pipe as a pipe and keeps a pipe in a code span inside its cell', () => {
    const text = '| a | b |\n|---|---|\n| x \\| y | `p|q` |';
    expect(view(text)).toBe(
      `<div class="markdown">${tableHtml(
        '<th>a</th><th>b</th>',
        '<tr><td>x | y</td><td><code>p|q</code></td></tr>',
      )}</div>`,
    );
  });

  it('formats cell text and renders wiki links with their resolution, including a Q-4 label', () => {
    const text = '| **b** | ==h== | [[T\\|label]] | [[A|x]] |\n|---|---|---|---|';
    const html = view(text, [resolved('[[T\\|label]]', 'T.md'), resolved('[[A|x]]', 'A.md')]);
    expect(html).toBe(
      `<div class="markdown">${tableHtml(
        '<th><strong>b</strong></th><th><mark>h</mark></th><th><button type="button" class="wiki-link" title="T.md">label</button></th><th><button type="button" class="wiki-link" title="A.md">x</button></th>',
        '',
      )}</div>`,
    );
  });

  it('renders a table inside a list item, a quote and a callout body', () => {
    const table = tableHtml('<th>a</th>', '<tr><td>b</td></tr>');
    expect(view('- | a |\n  | - |\n  | b |')).toBe(
      `<div class="markdown"><ul><li>${table}</li></ul></div>`,
    );
    expect(view('> | a |\n> | - |\n> | b |')).toBe(
      `<div class="markdown"><blockquote>${table}</blockquote></div>`,
    );
    expect(view('> [!note] T\n> | a |\n> | - |\n> | b |')).toBe(
      `<div class="markdown"><div class="md-callout" data-callout="note"><p class="md-callout-title">T</p>${table}</div></div>`,
    );
  });

  it('renders the cells a table node carries, not a re-split of its source text', () => {
    const text = '| a | b |\n|---|---|\n| [[T|l]] | z |';
    expect(view(text, [resolved('[[T|l]]', 'T.md')])).toBe(
      `<div class="markdown">${tableHtml(
        '<th>a</th><th>b</th>',
        '<tr><td><button type="button" class="wiki-link" title="T.md">l</button></td><td>z</td></tr>',
      )}</div>`,
    );
  });
});

describe('CP2 §2.1 the merged tree renders the D-090 item 8 table with formatting in its cells (D-089 item 3)', () => {
  it('renders | **`x|y`** | z | as a table whose first header cell is strong > code', () => {
    const text = '| **`x|y`** | z |\n| - | - |';
    expect(view(text)).toBe(
      `<div class="markdown">${tableHtml('<th><strong><code>x|y</code></strong></th><th>z</th>', '')}</div>`,
    );
  });
});
