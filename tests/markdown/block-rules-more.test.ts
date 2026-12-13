import { describe, expect, it } from 'vitest';
import type {
  CodeBlockNode,
  HeadingNode,
  InlineNode,
  ParagraphNode,
} from '../../src/markdown/ast.js';
import { parseMarkdown } from '../../src/markdown/markdown-parser.js';

function text(nodes: readonly InlineNode[]): string {
  return nodes.map((node) => ('value' in node ? node.value : '')).join('');
}

describe('Markdown Parser — fence indentation, ATX closing sequences and link destinations (syntax 3.2, AC-02.5)', () => {
  it('removes the fence indentation from a content line that starts with a tab, by columns (commonmark.js 0.31.2)', () => {
    const [code] = parseMarkdown('  ```\n\t code\n  ```').children as [CodeBlockNode];

    expect([code.type, code.fenced, code.value]).toEqual(['codeBlock', true, '   code\n']);
  });

  it('removes a closing sequence of "#" only when a space or tab precedes it (commonmark.js 0.31.2)', () => {
    const heading = (source: string) => {
      const [block] = parseMarkdown(source).children as [HeadingNode];
      return [block.type, block.level, text(block.children)];
    };

    expect(heading('# #x')).toEqual(['heading', 1, '#x']);
    expect(heading('# foo#')).toEqual(['heading', 1, 'foo#']);
    expect(heading('# foo #')).toEqual(['heading', 1, 'foo']);
    expect(heading('### ###')).toEqual(['heading', 3, '']);
    expect(heading('#   foo')).toEqual(['heading', 1, 'foo']);
    expect(heading('##\t\tbar ##')).toEqual(['heading', 2, 'bar']);
    expect((parseMarkdown('### ###').children[0] as HeadingNode).children).toEqual([]);
    expect((parseMarkdown('#').children[0] as HeadingNode).children).toEqual([]);
    expect(parseMarkdown('# a\nb [[x]]').children.map((block) => block.type)).toEqual([
      'heading',
      'paragraph',
    ]);
  });

  it('refuses DEL (U+007F) in a link destination, an ASCII control character by spec 6.3', () => {
    const [paragraph] = parseMarkdown('[a](b\u007Fc)').children as [ParagraphNode];

    expect(paragraph.children.some((node) => node.type === 'link')).toBe(false);
    expect(paragraph.children.find((node) => node.type === 'link')).toBeUndefined();
    const [plain] = parseMarkdown('[a](bc)').children as [ParagraphNode];
    expect(plain.children.map((node) => node.type)).toEqual(['link']);
  });
});
