import { describe, expect, it } from 'vitest';
import { parseNote } from '../../src/knowledge/knowledge-parser.js';
import type { BlockNode, InlineNode } from '../../src/markdown/ast.js';
import { scanTableRow } from '../../src/markdown/block-parser.js';
import { codePointBefore } from '../../src/markdown/char-classes.js';
import { parseMarkdown } from '../../src/markdown/markdown-parser.js';
import { spanViolations } from './support/spans.js';

type Outline = string | { [kind: string]: Outline[] };

function inlineOutline(node: InlineNode): Outline {
  if (node.type === 'text') return node.value;
  if (node.type === 'softBreak') return '/';
  if (node.type === 'escape') return `\\${node.value}`;
  return { [node.type]: 'children' in node ? node.children.map(inlineOutline) : [] };
}

function blockOutline(node: BlockNode): Outline {
  switch (node.type) {
    case 'paragraph':
      return { paragraph: node.children.map(inlineOutline) };
    case 'table':
      return {
        table: [node.header, ...node.rows].map((row) => ({
          row: row.cells.map((cell) => ({ cell: cell.children.map(inlineOutline) })),
        })),
      };
    case 'callout':
      return {
        callout: [
          { title: (node.title ?? []).map(inlineOutline) },
          ...node.children.map(blockOutline),
        ],
      };
    case 'blockQuote':
      return { blockQuote: node.children.map(blockOutline) };
    case 'list':
      return {
        [node.tight ? 'tightList' : 'looseList']: node.children.map((item) => ({
          item: item.children.map(blockOutline),
        })),
      };
    case 'commentBlock':
      return { commentBlock: [node.value] };
    default:
      return node.type;
  }
}

function outline(source: string): Outline[] {
  const document = parseMarkdown(source);
  expect(spanViolations(source, document, document.span)).toEqual([]);
  return document.children.map(blockOutline);
}

function links(content: string): string[] {
  return parseNote({ relativePath: 'N.md', fileName: 'N.md', content }).wikiLinks.map(
    (link) => link.raw,
  );
}

describe('MD-F-r P1: table row scan keeps wiki-link ranges at the row start, after inline HTML and around "<" and "\\["', () => {
  it('protects the pipe of a wiki link that starts the row (first character of the row)', () => {
    expect(scanTableRow('[[T|l]]|x', 0, 9)).toEqual({
      pipes: [7],
      codeSpans: [],
      wikiLinks: [{ start: 0, end: 7 }],
    });
    expect(outline('[[T|l]] | x\n--|--')).toEqual([
      { table: [{ row: [{ cell: [{ wikiLink: ['T|l'] }] }, { cell: ['x'] }] }] },
    ]);
    expect(links('[[T|l]] | x\n--|--')).toEqual(['[[T|l]]']);
  });

  it('protects the pipe of a wiki link that starts right after inline HTML', () => {
    expect(scanTableRow('<b>[[T|l]] | x', 0, 14)).toEqual({
      pipes: [11],
      codeSpans: [],
      wikiLinks: [{ start: 3, end: 10 }],
    });
    expect(outline('<b>[[T|l]] | x\n--|--')).toEqual([
      {
        table: [{ row: [{ cell: [{ htmlInline: [] }, { wikiLink: ['T|l'] }] }, { cell: ['x'] }] }],
      },
    ]);
  });

  it('a "<" that does not open inline HTML does not split the wiki link around it', () => {
    expect(scanTableRow('[[a<b|l]] | x', 0, 13)).toEqual({
      pipes: [10],
      codeSpans: [],
      wikiLinks: [{ start: 0, end: 9 }],
    });
    expect(outline('[[a<b|l]] | x\n--|--')).toEqual([
      { table: [{ row: [{ cell: [{ wikiLink: ['a<b|l'] }] }, { cell: ['x'] }] }] },
    ]);
  });

  it('an escaped "\\[" is not a bracket: no wiki link, the pipe inside splits the cell', () => {
    expect(scanTableRow('\\[[T|l]] | x', 0, 12)).toEqual({
      pipes: [4, 9],
      codeSpans: [],
      wikiLinks: [],
    });
    expect(outline('\\[[T|l]] | x\n--|--|--')).toEqual([
      { table: [{ row: [{ cell: ['\\[', '[T'] }, { cell: ['l]]'] }, { cell: ['x'] }] }] },
    ]);
    expect(links('\\[[T|l]] | x\n--|--|--')).toEqual([]);
  });
});

describe('MD-F-r P1: a comment block opens only on a line whose first non-space characters are "%%" (MD-03, D-095 item 4a)', () => {
  it('"a%" followed by a later "%%" line is a paragraph, not a comment', () => {
    expect(outline('a%\nb\n%%')).toEqual([{ paragraph: ['a%', '/', 'b', '/', '%%'] }]);
    expect(outline('*%\n[[B]]\n%%')).toEqual([
      { paragraph: ['*%', '/', { wikiLink: ['B'] }, '/', '%%'] },
    ]);
    expect(links('a%\n[[B]]\n%%')).toEqual(['[[B]]']);
  });
});

describe('MD-F-r P2: only the callout marker line of a callout is kept out of a table header (D-090)', () => {
  it('the marker line of a callout stays the title, the delimiter row stays text', () => {
    expect(outline('> [!note] a|b\n> -|-')).toEqual([
      { callout: [{ title: ['a|b'] }, { paragraph: ['-|-'] }] },
    ]);
  });

  it('a "[!x]" line that is not a callout marker line becomes the table header', () => {
    const header = { row: [{ cell: ['[!note] a'] }, { cell: ['b'] }] };
    expect(outline('[!note] a|b\n-|-')).toEqual([{ table: [header] }]);
    expect(outline('> x\n>\n> [!note] a|b\n> -|-')).toEqual([
      { blockQuote: [{ paragraph: ['x'] }, { table: [header] }] },
    ]);
    expect(outline('> x\n> [!note] a|b\n> -|-')).toEqual([
      { blockQuote: [{ paragraph: ['x'] }, { table: [header] }] },
    ]);
    expect(outline('>\n> [!note] a|b\n> -|-')).toEqual([{ blockQuote: [{ table: [header] }] }]);
  });
});

describe('MD-F-r P2: a list item whose paragraph is followed by a table stays tight', () => {
  it('the table starts on its header line', () => {
    expect(outline('- p\n  a|b\n  -|-\n- q')).toEqual([
      {
        tightList: [
          {
            item: [{ paragraph: ['p'] }, { table: [{ row: [{ cell: ['a'] }, { cell: ['b'] }] }] }],
          },
          { item: [{ paragraph: ['q'] }] },
        ],
      },
    ]);
  });
});

describe('MD-F-r P2: codePointBefore combines only a valid surrogate pair (D-074 Q-13)', () => {
  it('combines pairs at the lead and trail boundaries', () => {
    expect(codePointBefore('𐀀', 2)).toBe(0x10000);
    expect(codePointBefore('􏿿', 2)).toBe(0x10ffff);
    expect(codePointBefore('􏰀', 2)).toBe(0x10fc00);
    expect(codePointBefore('x\u{1D000}', 3)).toBe(0x1d000);
    expect(codePointBefore('x\u{10100}', 3)).toBe(0x10100);
  });

  it('returns the last code unit when it is not a trail or the unit before it is not a lead', () => {
    expect(codePointBefore('\uD800a', 2)).toBe(0x61);
    expect(codePointBefore('\uD800', 2)).toBe(0xe000);
    expect(codePointBefore('\uDC00\uDC00', 2)).toBe(0xdc00);
    expect(codePointBefore('\uDC00', 1)).toBe(0xdc00);
    expect(codePointBefore('', 0)).toBeNull();
  });
});
