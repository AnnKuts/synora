import { describe, expect, it } from 'vitest';
import { parseNote } from '../../src/knowledge/knowledge-parser.js';
import { parseMarkdown } from '../../src/markdown/markdown-parser.js';
import { referenceShapeOf, shapeOf } from './support/commonmark-reference.js';

const span = (start: number, end: number) => ({ start, end });

function occurrences(content: string) {
  return parseNote({ fileName: 'N.md', relativePath: 'N.md', content }).wikiLinks.map(
    ({ raw, target, heading, label, span: at }) => ({ raw, target, heading, label, span: at }),
  );
}

describe('F-W3-1 fuzz counterexamples (MD-F scope 3): exact trees', () => {
  it('a link around a wiki-link-like run and an image follows CommonMark: image openers stay active, the outer link forms (commonmark.js and cmark-gfm agree)', () => {
    expect(parseMarkdown('[[[A]]![](x)](x)')).toEqual({
      type: 'document',
      span: span(0, 16),
      children: [
        {
          type: 'paragraph',
          span: span(0, 16),
          children: [
            {
              type: 'link',
              destination: 'x',
              title: null,
              span: span(0, 16),
              children: [
                {
                  type: 'wikiLink',
                  span: span(1, 6),
                  children: [{ type: 'text', value: 'A', span: span(3, 4) }],
                },
                {
                  type: 'image',
                  destination: 'x',
                  title: null,
                  span: span(6, 12),
                  children: [],
                },
              ],
            },
          ],
        },
      ],
    });
    for (const source of [
      '[[[A]]![](x)](x)',
      '[[[a*b_c~d=e%f]]![](x)](x)',
      '![[[Graph Theory]][](x)](x)',
      '[[[A]][](x)](x)',
    ]) {
      expect([source, shapeOf(parseMarkdown(source))]).toEqual([source, referenceShapeOf(source)]);
    }
  });

  it('D-101 item 1: the wiki link inside the enclosing link or image is an occurrence; one in the outer link title is not', () => {
    const link = (raw: string, start: number) => ({
      raw,
      target: raw.slice(2, -2),
      heading: null,
      label: null,
      span: span(start, start + raw.length),
    });

    expect(occurrences('[[[A]]![](x)](x)')).toEqual([link('[[A]]', 1)]);
    expect(occurrences('[[[a*b_c~d=e%f]]![](x)](x)')).toEqual([link('[[a*b_c~d=e%f]]', 1)]);
    expect(occurrences('![[[Graph Theory]][](x)](x)')).toEqual([link('[[Graph Theory]]', 2)]);
    expect(occurrences('[a ![](y)](z "[[A]]") [[B]]')).toEqual([link('[[B]]', 22)]);
    expect(occurrences('[[[A]][](x)](x)')).toEqual([]);
  });

  it('a wiki-link range is found before emphasis, so "*" inside it never pairs with a "*" after it (contract «Precedence» 5)', () => {
    const source = '[[* * *]]>* * *';

    expect(parseMarkdown(source)).toEqual({
      type: 'document',
      span: span(0, 15),
      children: [
        {
          type: 'paragraph',
          span: span(0, 15),
          children: [
            {
              type: 'wikiLink',
              span: span(0, 9),
              children: [{ type: 'text', value: '* * *', span: span(2, 7) }],
            },
            { type: 'text', value: '>* * *', span: span(9, 15) },
          ],
        },
      ],
    });
    expect(occurrences(source)).toEqual([
      { raw: '[[* * *]]', target: '* * *', heading: null, label: null, span: span(0, 9) },
    ]);
    expect(occurrences('[[*]]>* * *')).toEqual([
      { raw: '[[*]]', target: '*', heading: null, label: null, span: span(0, 5) },
    ]);
  });

  it('a one-column table in a quote takes the backticks of the header as text; the code span of the pre-track paragraph is gone (D-090, cmark-gfm 0.29.0.gfm.2)', () => {
    const expected = (ending: string) => {
      const delimiter = 2 + 2 + ending.length + 1;
      const after = delimiter + 3 + ending.length;
      return {
        type: 'document',
        span: span(0, after + 2),
        children: [
          {
            type: 'blockQuote',
            span: span(0, delimiter + 2),
            children: [
              {
                type: 'table',
                align: [null],
                delimiterSpan: span(delimiter, delimiter + 2),
                header: {
                  type: 'tableRow',
                  span: span(2, 4),
                  cells: [
                    {
                      type: 'tableCell',
                      span: span(2, 4),
                      children: [{ type: 'text', value: '``', span: span(2, 4) }],
                    },
                  ],
                },
                rows: [],
                span: span(2, delimiter + 2),
              },
            ],
          },
          {
            type: 'paragraph',
            span: span(after, after + 2),
            children: [{ type: 'text', value: '``', span: span(after, after + 2) }],
          },
        ],
      };
    };

    for (const ending of ['\n', '\r\n', '\r']) {
      const source = `> \`\`${ending}>|- ${ending}\`\``;
      expect([source, parseMarkdown(source)]).toEqual([source, expected(ending)]);
    }
  });
});
