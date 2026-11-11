import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { BlockNode, DocumentNode, InlineNode, SourceSpan } from '../../src/markdown/ast.js';
import { parseMarkdown } from '../../src/markdown/markdown-parser.js';
import { isInSupportedSubset, referenceShapeOf, shapeOf } from './support/commonmark-reference.js';

const markdownToken = fc.constantFrom(
  'a',
  'b c',
  ' ',
  '  ',
  '    ',
  '\t',
  '\n',
  '\n',
  '\r\n',
  '\r',
  '# ',
  '###### x',
  '- ',
  '-\t',
  '+ ',
  '1. ',
  '10) ',
  '  - ',
  '    - ',
  '```',
  '````',
  '~~~',
  '``` js',
  '`',
  '``',
  '[',
  ']',
  '(',
  ')',
  '[x](y)',
  '[x](<y z>)',
  '\\',
  '\\[',
  '\\`',
  '[[w]]',
  'é',
  '😀',
);
const markdownLike = fc.array(markdownToken, { maxLength: 30 }).map((tokens) => tokens.join(''));
const anyText = fc.oneof(markdownLike, fc.string({ unit: 'binary', maxLength: 60 }));

type Node = DocumentNode | BlockNode | InlineNode;

function childrenOf(node: Node): Node[] {
  return 'children' in node ? node.children : [];
}

function expectWellFormedSpans(source: string, node: Node, parent: SourceSpan): void {
  const { start, end } = node.span;
  expect(start).toBeGreaterThanOrEqual(parent.start);
  expect(end).toBeLessThanOrEqual(parent.end);
  expect(start).toBeLessThanOrEqual(end);
  const slice = source.slice(start, end);
  switch (node.type) {
    case 'text':
      expect(slice).toBe(node.value);
      expect(node.value).not.toMatch(/[\r\n]/);
      break;
    case 'escape':
      expect(slice).toBe(`\\${node.value}`);
      break;
    case 'softBreak':
      expect(['\n', '\r\n', '\r']).toContain(slice);
      break;
    case 'inlineCode':
      expect(slice.startsWith('`') && slice.endsWith('`')).toBe(true);
      break;
    case 'link':
      expect(slice.startsWith('[') && slice.endsWith(')')).toBe(true);
      break;
  }
  let previousEnd = start;
  for (const child of childrenOf(node)) {
    expect(child.span.start).toBeGreaterThanOrEqual(previousEnd);
    expectWellFormedSpans(source, child, node.span);
    previousEnd = child.span.end;
  }
}

describe('Markdown Parser — properties', () => {
  it('produces a tree of ordered, nested spans for any input, with text and escapes equal to their source slices', () => {
    fc.assert(
      fc.property(anyText, (source) => {
        const document = parseMarkdown(source);

        expect(document.span).toEqual({ start: 0, end: source.length });
        expectWellFormedSpans(source, document, document.span);
      }),
      { numRuns: 2000 },
    );
  });

  it('AC-02.5: generated documents in the supported subset have the same structure as commonmark.js 0.31.2', () => {
    fc.assert(
      fc.property(markdownLike, (source) => {
        fc.pre(isInSupportedSubset(source));

        expect(shapeOf(parseMarkdown(source))).toEqual(referenceShapeOf(source));
      }),
      { numRuns: 3000 },
    );
  });

  it('line ending style (LF, CRLF, CR) does not change the document structure', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.constantFrom('a', ' ', '  ', '    ', '- ', '1. ', '# ', '```', '`', '[x](y)', '\n'),
          {
            maxLength: 30,
          },
        ),
        (tokens) => {
          const lf = tokens.join('');

          const structure = shapeOf(parseMarkdown(lf));

          expect(shapeOf(parseMarkdown(lf.replace(/\n/g, '\r\n')))).toEqual(structure);
          expect(shapeOf(parseMarkdown(lf.replace(/\n/g, '\r')))).toEqual(structure);
        },
      ),
      { numRuns: 1000 },
    );
  });
});
