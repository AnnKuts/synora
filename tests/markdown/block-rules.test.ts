import { describe, expect, it } from 'vitest';
import type {
  BlockQuoteNode,
  CodeBlockNode,
  ListNode,
  ParagraphNode,
} from '../../src/markdown/ast.js';
import { parseMarkdown } from '../../src/markdown/markdown-parser.js';

function types(source: string): string[] {
  return parseMarkdown(source).children.map((block) => block.type);
}

describe('Markdown Parser — named block rules (syntax 3.2, AC-02.5; expected results from commonmark.js 0.31.2)', () => {
  it('reads a line of markers separated by tabs as a thematic break', () => {
    expect(types('*\t*\t*')).toEqual(['thematicBreak']);
    expect(types('-\t-\t-')).toEqual(['thematicBreak']);
    expect(types('a\n-\t-\t-')).toEqual(['paragraph', 'thematicBreak']);
  });

  it('consumes the optional space after ">" by columns, so a tab leaves two columns of indentation', () => {
    const [quote] = parseMarkdown('>\t\tfoo').children as [BlockQuoteNode];

    expect(quote.type).toBe('blockQuote');
    expect(quote.children).toEqual([
      {
        type: 'codeBlock',
        fenced: false,
        value: '  foo\n',
        info: null,
        language: null,
        span: expect.any(Object),
      },
    ] satisfies Partial<CodeBlockNode>[]);
    expect(
      (parseMarkdown('>\tfoo').children[0] as BlockQuoteNode).children.map((block) => block.type),
    ).toEqual(['paragraph']);
  });

  it('continues a paragraph inside a list item lazily, so a lone tag line is inline HTML', () => {
    const [list] = parseMarkdown('- a\n<span>').children as [ListNode];
    const [paragraph] = list.children[0]?.children as [ParagraphNode];

    expect(types('- a\n<span>')).toEqual(['list']);
    expect(paragraph.children.map((node) => node.type)).toEqual([
      'text',
      'softBreak',
      'htmlInline',
    ]);
    expect(types('- a\n<div x="1">\nb')).toEqual(['list', 'htmlBlock']);
  });
});
