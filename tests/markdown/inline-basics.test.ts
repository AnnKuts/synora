import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { parseNote } from '../../src/knowledge/knowledge-parser.js';
import type { InlineNode, ParagraphNode, TextNode } from '../../src/markdown/ast.js';
import { parseMarkdown } from '../../src/markdown/markdown-parser.js';
import { descendants } from './support/ast-walk.js';
import {
  acceptedDifference,
  allSpecExamples,
  isInSupportedSubset,
  referenceShapeOf,
  shapeOf,
  specExamples,
} from './support/commonmark-reference.js';
import { INLINE_IN_SCOPE_DELTA } from './support/differential-inline.js';
import { markdownToken } from './support/generators.js';
import { expectWellFormedSpans } from './support/spans.js';
import { reach, share } from '../support/reach.js';
import { runs } from '../support/property.js';

function inlines(source: string): InlineNode[] {
  const blocks = parseMarkdown(source).children;
  expect(blocks.map((block) => block.type)).toEqual(['paragraph']);
  return (blocks[0] as ParagraphNode).children;
}

function text(value: string, start: number): TextNode {
  return { type: 'text', value, span: { start, end: start + value.length } };
}

function wikiLink(raw: string, start: number): InlineNode {
  return {
    type: 'wikiLink',
    span: { start, end: start + raw.length },
    children: raw.length > 4 ? [text(raw.slice(2, -2), start + 2)] : [],
  };
}

function lineEndingVariants(markdown: string): string[] {
  return [markdown, markdown.replace(/\n/g, '\r\n'), markdown.replace(/\n/g, '\r')];
}

const imageToken = fc.constantFrom(
  '![',
  '!',
  '![a](b)',
  '![a](b "t")',
  "![](<c d> 'e')",
  '![x [y](z)](w (v))',
  '[![i](j)](k)',
  '![[w]]',
  '[[w]](x)',
  '  \n',
  '\\\n',
  '   \r\n',
);

const generatedMarkdown = fc
  .array(fc.oneof(markdownToken, imageToken), { maxLength: 30, size: 'max' })
  .map((tokens) => tokens.join(''));

describe('MD-01a images (CommonMark 0.31.2 §6.4): exact trees', () => {
  it('parses an image with alt inlines, destination, title and a span from "!"', () => {
    expect(inlines('x ![alt `c`](d "t") y')).toEqual([
      text('x ', 0),
      {
        type: 'image',
        destination: 'd',
        title: 't',
        span: { start: 2, end: 19 },
        children: [
          text('alt ', 4),
          { type: 'inlineCode', value: 'c', span: { start: 8, end: 11 } },
        ],
      },
      text(' y', 19),
    ]);
  });

  it('parses an empty image and decodes escapes in destination and title', () => {
    expect(inlines('![]()')).toEqual([
      { type: 'image', destination: '', title: null, span: { start: 0, end: 5 }, children: [] },
    ]);
    expect(inlines('![a](b\\(c "d\\"e")')).toEqual([
      {
        type: 'image',
        destination: 'b(c',
        title: 'd"e',
        span: { start: 0, end: 17 },
        children: [text('a', 2)],
      },
    ]);
  });

  it('keeps malformed images as text with their original spans: "![a](", "![a](<b)", "![a] (b)", "!" alone', () => {
    for (const source of ['![a](', '![a](<b)', '![a] (b)', 'a ! b', '![a]', '![']) {
      expect(inlines(source)).toEqual([text(source, 0)]);
    }
  });

  it('nests an image inside link text', () => {
    expect(inlines('[![a](b)](c)')).toEqual([
      {
        type: 'link',
        destination: 'c',
        title: null,
        span: { start: 0, end: 12 },
        children: [
          {
            type: 'image',
            destination: 'b',
            title: null,
            span: { start: 1, end: 8 },
            children: [text('a', 3)],
          },
        ],
      },
    ]);
  });

  it('nests a link and an image inside image alt; a link inside alt does not deactivate the image opener', () => {
    expect(inlines('![x [a](b) ![c](d)](e)')).toEqual([
      {
        type: 'image',
        destination: 'e',
        title: null,
        span: { start: 0, end: 22 },
        children: [
          text('x ', 2),
          {
            type: 'link',
            destination: 'b',
            title: null,
            span: { start: 4, end: 10 },
            children: [text('a', 5)],
          },
          text(' ', 10),
          {
            type: 'image',
            destination: 'd',
            title: null,
            span: { start: 11, end: 18 },
            children: [text('c', 13)],
          },
        ],
      },
    ]);
  });

  it('still deactivates earlier "[" openers after a link: [a [b](c)](d) has only the inner link', () => {
    expect(inlines('[a [b](c)](d)')).toEqual([
      text('[a ', 0),
      {
        type: 'link',
        destination: 'c',
        title: null,
        span: { start: 3, end: 9 },
        children: [text('b', 4)],
      },
      text('](d)', 9),
    ]);
  });

  it('keeps "![[Note]]" as "!" plus a wiki link (D-073 Q-7) and "![[Note]](x)" as an image with alt "[Note]"', () => {
    expect(inlines('![[Note]]')).toEqual([text('!', 0), wikiLink('[[Note]]', 1)]);
    expect(inlines('![[Note]](x)')).toEqual([
      {
        type: 'image',
        destination: 'x',
        title: null,
        span: { start: 0, end: 12 },
        children: [text('[Note]', 2)],
      },
    ]);
  });
});

describe('MD-01a link and image titles (CommonMark 0.31.2 §6.3)', () => {
  it('stores the decoded title for each quote kind on links and images', () => {
    const cases: Array<[string, string]> = [
      ['[a](b "t \\" q")', 't " q'],
      ["[a](b 't \\' q')", "t ' q"],
      ['[a](b (t \\) q))', 't ) q'],
      ['![a](b "t")', 't'],
      ["![a](b 't')", 't'],
      ['![a](b (t))', 't'],
      ['[a](b "")', ''],
    ];
    for (const [source, title] of cases) {
      const [node] = inlines(source);
      expect([
        source,
        node?.type === 'link' || node?.type === 'image' ? node.title : 'none',
      ]).toEqual([source, title]);
      expect(node?.span).toEqual({ start: 0, end: source.length });
    }
  });

  const exactTitleTrees: Array<[string, string, InlineNode]> = [
    [
      'link, double quotes',
      '[ab](d/e "t \\" q")',
      {
        type: 'link',
        destination: 'd/e',
        title: 't " q',
        span: { start: 0, end: 18 },
        children: [text('ab', 1)],
      },
    ],
    [
      'link, single quotes',
      "[ab](<d e> 't \\' q')",
      {
        type: 'link',
        destination: 'd e',
        title: "t ' q",
        span: { start: 0, end: 20 },
        children: [text('ab', 1)],
      },
    ],
    [
      'link, parentheses',
      '[a\\*b](d\\(e (t \\) q))',
      {
        type: 'link',
        destination: 'd(e',
        title: 't ) q',
        span: { start: 0, end: 21 },
        children: [
          text('a', 1),
          { type: 'escape', value: '*', span: { start: 2, end: 4 } },
          text('b', 4),
        ],
      },
    ],
    [
      'image, double quotes',
      '![al t](i.png "t \\" q")',
      {
        type: 'image',
        destination: 'i.png',
        title: 't " q',
        span: { start: 0, end: 23 },
        children: [text('al t', 2)],
      },
    ],
    [
      'image, single quotes',
      "![x\\]y](<d/i j.png> 't \\' q')",
      {
        type: 'image',
        destination: 'd/i j.png',
        title: "t ' q",
        span: { start: 0, end: 29 },
        children: [
          text('x', 2),
          { type: 'escape', value: ']', span: { start: 3, end: 5 } },
          text('y', 5),
        ],
      },
    ],
    [
      'image, parentheses',
      '![[a](b)](i.png (t \\) q))',
      {
        type: 'image',
        destination: 'i.png',
        title: 't ) q',
        span: { start: 0, end: 25 },
        children: [
          {
            type: 'link',
            destination: 'b',
            title: null,
            span: { start: 2, end: 8 },
            children: [text('a', 3)],
          },
        ],
      },
    ],
  ];

  for (const [name, source, node] of exactTitleTrees) {
    it(`MD-01a-r.2: builds the exact ${name} title tree for ${source}`, () => {
      expect(source.length).toBe(node.span.end);
      expect(inlines(source)).toEqual([node]);
    });
  }

  it('sets title to null without a title and keeps a line ending inside a title', () => {
    expect(inlines('[a](b) [c](<d>) [e]()')).toMatchObject([
      { type: 'link', destination: 'b', title: null },
      text(' ', 6),
      { type: 'link', destination: 'd', title: null },
      text(' ', 15),
      { type: 'link', destination: '', title: null },
    ]);
    expect(inlines('[a](b "x\ny")')).toMatchObject([{ type: 'link', title: 'x\ny' }]);
    expect(inlines('[a](b "x\r\ny")')).toMatchObject([
      { type: 'link', title: 'x\ny', span: { start: 0, end: 13 } },
    ]);
  });

  it('C1: a title directly after an angle-bracket destination without whitespace is no link: [a](<b>"t")', () => {
    expect(inlines('[a](<b>"t")')).toEqual([
      text('[a](', 0),
      { type: 'htmlInline', value: '<b>', span: { start: 4, end: 7 } },
      text('"t")', 7),
    ]);
  });

  it('C1: with whitespace the same input is a link with title "t": [a](<b> "t")', () => {
    expect(inlines('[a](<b> "t")')).toEqual([
      {
        type: 'link',
        destination: 'b',
        title: 't',
        span: { start: 0, end: 12 },
        children: [text('a', 1)],
      },
    ]);
  });

  it('MD-01a.8: sets title (string or null, never undefined) on every link and image of the 652 spec examples (LF, CRLF, CR)', () => {
    let checked = 0;
    for (const example of allSpecExamples()) {
      for (const source of lineEndingVariants(example.markdown)) {
        for (const node of descendants(parseMarkdown(source).children)) {
          if (node.type === 'link' || node.type === 'image') {
            expect([example.number, 'title' in node, typeof node.title]).toEqual([
              example.number,
              true,
              node.title === null ? 'object' : 'string',
            ]);
            expect(node.title === null || typeof node.title === 'string').toBe(true);
            checked += 1;
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(150);
  });

  it('MD-01a.8: sets title on every link and image of generated inputs', () => {
    fc.assert(
      fc.property(generatedMarkdown, (markdown) => {
        for (const node of descendants(parseMarkdown(markdown).children)) {
          if (node.type === 'link' || node.type === 'image') {
            expect(node.title === null || typeof node.title === 'string').toBe(true);
          }
        }
      }),
      { numRuns: 1500 },
    );
  });
});

describe('MD-01a hard line breaks (CommonMark 0.31.2 §6.7): exact trees', () => {
  it('makes two or more spaces before a line ending a hard break covering the spaces and the line ending', () => {
    expect(inlines('a  \nb')).toEqual([
      text('a', 0),
      { type: 'hardBreak', span: { start: 1, end: 4 } },
      text('b', 4),
    ]);
    expect(inlines('a     \r\nb')).toEqual([
      text('a', 0),
      { type: 'hardBreak', span: { start: 1, end: 8 } },
      text('b', 8),
    ]);
  });

  it('makes a backslash before a line ending a hard break covering "\\" and the line ending (LF, CRLF, CR)', () => {
    expect(inlines('a\\\nb')).toEqual([
      text('a', 0),
      { type: 'hardBreak', span: { start: 1, end: 3 } },
      text('b', 3),
    ]);
    expect(inlines('a  \\\r\nb')).toEqual([
      text('a  ', 0),
      { type: 'hardBreak', span: { start: 3, end: 6 } },
      text('b', 6),
    ]);
    expect(inlines('a\\\rb')).toEqual([
      text('a', 0),
      { type: 'hardBreak', span: { start: 1, end: 3 } },
      text('b', 3),
    ]);
  });

  it('keeps one trailing space a soft break and never makes a hard break at block end', () => {
    expect(inlines('a \nb')).toEqual([
      text('a', 0),
      { type: 'softBreak', span: { start: 2, end: 3 } },
      text('b', 3),
    ]);
    expect(inlines('a\t\nb')).toEqual([
      text('a\t', 0),
      { type: 'softBreak', span: { start: 2, end: 3 } },
      text('b', 3),
    ]);
    expect(inlines('foo  ')).toEqual([text('foo', 0)]);
    expect(inlines('foo\\')).toEqual([text('foo\\', 0)]);
    expect(inlines('foo\\\n')).toEqual([text('foo\\', 0)]);
    expect(parseMarkdown('### foo\\').children).toEqual([
      { type: 'heading', level: 3, span: { start: 0, end: 8 }, children: [text('foo\\', 4)] },
    ]);
  });

  it('does not cover the indentation of the next line, and makes no hard break inside code spans', () => {
    const [list] = parseMarkdown('- a  \n  b').children;
    expect(list?.type === 'list' && list.children[0]?.children[0]).toEqual({
      type: 'paragraph',
      span: { start: 2, end: 9 },
      children: [text('a', 2), { type: 'hardBreak', span: { start: 3, end: 6 } }, text('b', 8)],
    });
    expect(inlines('`a  \nb`')).toEqual([
      { type: 'inlineCode', value: 'a   b', span: { start: 0, end: 7 } },
    ]);
  });

  it('puts a hard break inside link text and image alt', () => {
    expect(inlines('[a\\\nb](c)')).toEqual([
      {
        type: 'link',
        destination: 'c',
        title: null,
        span: { start: 0, end: 9 },
        children: [text('a', 1), { type: 'hardBreak', span: { start: 2, end: 4 } }, text('b', 4)],
      },
    ]);
  });
});

describe('MD-01a wikiLink nodes (D-074 Q-2, contract «Precedence» 4–5)', () => {
  it('emits a wikiLink node with text and escape children between [[ and ]]', () => {
    expect(inlines('See [[A\\|b#c]] now')).toEqual([
      text('See ', 0),
      {
        type: 'wikiLink',
        span: { start: 4, end: 14 },
        children: [
          text('A', 6),
          { type: 'escape', value: '|', span: { start: 7, end: 9 } },
          text('b#c', 9),
        ],
      },
      text(' now', 14),
    ]);
  });

  it('forms links before wiki links: [[Note]](x) stays a Markdown link with text "[Note]"', () => {
    expect(inlines('[[Note]](x)')).toEqual([
      {
        type: 'link',
        destination: 'x',
        title: null,
        span: { start: 0, end: 11 },
        children: [text('[Note]', 1)],
      },
    ]);
  });

  it('emits wiki links inside link text and image alt, and an empty [[]] node with no children', () => {
    expect(inlines('[[[A]]](u) ![[[B]]](i) [[]]')).toEqual([
      {
        type: 'link',
        destination: 'u',
        title: null,
        span: { start: 0, end: 10 },
        children: [wikiLink('[[A]]', 1)],
      },
      text(' ', 10),
      {
        type: 'image',
        destination: 'i',
        title: null,
        span: { start: 11, end: 22 },
        children: [wikiLink('[[B]]', 13)],
      },
      text(' ', 22),
      wikiLink('[[]]', 23),
    ]);
  });

  it('keeps today run rules: a later [[ replaces an open one, an inner bracket rejects, breaks and code end a run', () => {
    expect(inlines('[[a [[b]] [[c]d]] [[e\nf]] [[g `h` i]]')).toEqual([
      text('[[a ', 0),
      wikiLink('[[b]]', 4),
      text(' [[c]d]] [[e', 9),
      { type: 'softBreak', span: { start: 21, end: 22 } },
      text('f]] [[g ', 22),
      { type: 'inlineCode', value: 'h', span: { start: 30, end: 33 } },
      text(' i]]', 33),
    ]);
  });

  it('collects image alt, link text and hard-break-separated wiki links through the knowledge pipeline', () => {
    const content = '![[[Alt]]](x.png "t") [[[Text]]](u) [[A]]  \n[[B]]\\\n[[C]]';
    const note = parseNote({ relativePath: 'N.md', fileName: 'N.md', content });
    expect(note.wikiLinks.map((link) => [link.target, link.span.start, link.span.end])).toEqual([
      ['Alt', 2, 9],
      ['Text', 23, 31],
      ['A', 36, 41],
      ['B', 44, 49],
      ['C', 51, 56],
    ]);
  });

  it('keeps well-formed spans on all spec examples and generated inputs with images, titles and breaks', () => {
    for (const example of allSpecExamples()) {
      for (const source of lineEndingVariants(example.markdown)) {
        const document = parseMarkdown(source);
        expectWellFormedSpans(source, document, document.span);
      }
    }
    fc.assert(
      fc.property(generatedMarkdown, (markdown) => {
        const document = parseMarkdown(markdown);
        expectWellFormedSpans(markdown, document, document.span);
      }),
      { numRuns: 1500 },
    );
  });
});

describe('MD-01a.1 differential scope of images and hard line breaks (independent oracle: commonmark.js 0.31.2)', () => {
  function inScopeNumbers(section: string): number[] {
    return specExamples(new Set([section]))
      .filter((example) => isInSupportedSubset(example.markdown))
      .map((example) => example.number);
  }

  it('compares the 8 "Images" examples outside link reference definitions; every other one is excluded only for them', () => {
    expect(inScopeNumbers('Images')).toEqual([572, 574, 575, 578, 579, 580, 581, 590]);
    const excluded = specExamples(new Set(['Images'])).filter(
      (example) => !isInSupportedSubset(example.markdown),
    );
    expect(new Set(excluded.map((example) => acceptedDifference(example.markdown)))).toEqual(
      new Set(['link reference definition']),
    );
    expect(excluded).toHaveLength(14);
    expect(INLINE_IN_SCOPE_DELTA.Images).toBe(8);
  });

  it('compares all 15 "Hard line breaks" examples; #638 and #639 joined with emphasis (MD-01b)', () => {
    expect(inScopeNumbers('Hard line breaks')).toEqual([
      633, 634, 635, 636, 637, 638, 639, 640, 641, 642, 643, 644, 645, 646, 647,
    ]);
    for (const number of [638, 639]) {
      const example = specExamples(new Set(['Hard line breaks'])).find(
        (candidate) => candidate.number === number,
      );
      expect(acceptedDifference(example?.markdown ?? '')).toBeNull();
      expect(JSON.stringify(referenceShapeOf(example?.markdown ?? ''))).toContain('"emph"');
    }
    expect(INLINE_IN_SCOPE_DELTA['Hard line breaks']).toBe(15);
  });

  it('admits the image and hard-break examples of other sections: Backslash escapes #16, Paragraphs #226, Links #517, #520', () => {
    const admitted = allSpecExamples()
      .filter(
        (example) =>
          !['Images', 'Hard line breaks'].includes(example.section) &&
          isInSupportedSubset(example.markdown) &&
          /linebreak|"image"/.test(JSON.stringify(referenceShapeOf(example.markdown))),
      )
      .map((example) => [example.section, example.number]);
    expect(admitted).toEqual([
      ['Backslash escapes', 16],
      ['Paragraphs', 226],
      ['Links', 517],
      ['Links', 520],
    ]);
  });

  it('compares titles: equal titles match the reference, a different title does not', () => {
    for (const source of ['[a](b "t")', "![a](b 't')", '[a](b)', '![a](b (t))']) {
      expect(shapeOf(parseMarkdown(source))).toEqual(referenceShapeOf(source));
    }
    expect(shapeOf(parseMarkdown('[a](b "t")'))).not.toEqual(referenceShapeOf('[a](b "u")'));
    expect(shapeOf(parseMarkdown('![a](b "t")'))).not.toEqual(referenceShapeOf('![a](b)'));
  });
});

describe('MD-F.3 generator reach (fc.statistics): generatedMarkdown of the image, title and hard-break properties', () => {
  it('reaches links and images with and without titles and hard breaks', () => {
    const shares = reach(
      generatedMarkdown,
      (markdown) => {
        const labels = new Set<string>();
        for (const node of descendants(parseMarkdown(markdown).children)) {
          if (node.type === 'link' || node.type === 'image') {
            labels.add(node.title === null ? node.type : `${node.type} with title`);
          }
          if (node.type === 'hardBreak') labels.add('hard break');
        }
        return labels.size === 0 ? ['none of them'] : [...labels];
      },
      runs(20261220, 1500),
    );
    expect(share(shares, 'link')).toBeGreaterThan(30);
    expect(share(shares, 'image')).toBeGreaterThan(25);
    expect(share(shares, 'image with title')).toBeGreaterThan(30);
    expect(share(shares, 'link with title')).toBeGreaterThan(8);
    expect(share(shares, 'hard break')).toBeGreaterThan(20);
  });
});
