import { describe, expect, it } from 'vitest';
import type { DocumentNode } from '../../src/markdown/ast.js';
import { parseMarkdown } from '../../src/markdown/markdown-parser.js';

const RECORDED: Array<[string, string, DocumentNode]> = [
  [
    '[a](b \u00d7 3',
    '[a](b'.repeat(3),
    {
      type: 'document',
      span: { start: 0, end: 15 },
      children: [
        {
          type: 'paragraph',
          span: { start: 0, end: 15 },
          children: [{ type: 'text', value: '[a](b[a](b[a](b', span: { start: 0, end: 15 } }],
        },
      ],
    },
  ],
  [
    '[ \u00d7 3 + ]( \u00d7 3',
    '['.repeat(3) + ']('.repeat(3),
    {
      type: 'document',
      span: { start: 0, end: 9 },
      children: [
        {
          type: 'paragraph',
          span: { start: 0, end: 9 },
          children: [{ type: 'text', value: '[[[](](](', span: { start: 0, end: 9 } }],
        },
      ],
    },
  ],
  [
    '![[]( \u00d7 3',
    '![[]('.repeat(3),
    {
      type: 'document',
      span: { start: 0, end: 15 },
      children: [
        {
          type: 'paragraph',
          span: { start: 0, end: 15 },
          children: [{ type: 'text', value: '![[](![[](![[](', span: { start: 0, end: 15 } }],
        },
      ],
    },
  ],
  [
    '[a](<b \u00d7 3',
    '[a](<b'.repeat(3),
    {
      type: 'document',
      span: { start: 0, end: 18 },
      children: [
        {
          type: 'paragraph',
          span: { start: 0, end: 18 },
          children: [{ type: 'text', value: '[a](<b[a](<b[a](<b', span: { start: 0, end: 18 } }],
        },
      ],
    },
  ],
  [
    '[a](b "t \u00d7 3',
    '[a](b "t'.repeat(3),
    {
      type: 'document',
      span: { start: 0, end: 24 },
      children: [
        {
          type: 'paragraph',
          span: { start: 0, end: 24 },
          children: [
            { type: 'text', value: '[a](b "t[a](b "t[a](b "t', span: { start: 0, end: 24 } },
          ],
        },
      ],
    },
  ],
  [
    '[a]( + ( \u00d7 3',
    '[a](' + '('.repeat(3),
    {
      type: 'document',
      span: { start: 0, end: 7 },
      children: [
        {
          type: 'paragraph',
          span: { start: 0, end: 7 },
          children: [{ type: 'text', value: '[a]((((', span: { start: 0, end: 7 } }],
        },
      ],
    },
  ],
  [
    'title start reached by an unbracketed and an angle destination',
    '[a](x[b](<c)> "t"',
    {
      type: 'document',
      span: { start: 0, end: 17 },
      children: [
        {
          type: 'paragraph',
          span: { start: 0, end: 17 },
          children: [{ type: 'text', value: '[a](x[b](<c)> "t"', span: { start: 0, end: 17 } }],
        },
      ],
    },
  ],
  [
    'escaped parentheses and quotes',
    '[a](b\\)c "t\\"" [a](b\\)c "t\\"" [x](y\\(z)',
    {
      type: 'document',
      span: { start: 0, end: 39 },
      children: [
        {
          type: 'paragraph',
          span: { start: 0, end: 39 },
          children: [
            { type: 'text', value: '[a](b', span: { start: 0, end: 5 } },
            { type: 'escape', value: ')', span: { start: 5, end: 7 } },
            { type: 'text', value: 'c "t', span: { start: 7, end: 11 } },
            { type: 'escape', value: '"', span: { start: 11, end: 13 } },
            { type: 'text', value: '" [a](b', span: { start: 13, end: 20 } },
            { type: 'escape', value: ')', span: { start: 20, end: 22 } },
            { type: 'text', value: 'c "t', span: { start: 22, end: 26 } },
            { type: 'escape', value: '"', span: { start: 26, end: 28 } },
            { type: 'text', value: '" ', span: { start: 28, end: 30 } },
            {
              type: 'link',
              destination: 'y(z',
              title: null,
              span: { start: 30, end: 39 },
              children: [{ type: 'text', value: 'x', span: { start: 31, end: 32 } }],
            },
          ],
        },
      ],
    },
  ],
  [
    'balanced parentheses, escaped backslashes, angle escapes and control characters',
    '[a](b(c)d) [e](f(g) [h](\\\\(i)) [j](k\\\\)l) [m](<n\\>o>) [p](q\u007fr) [s](t\u0001u)',
    {
      type: 'document',
      span: { start: 0, end: 71 },
      children: [
        {
          type: 'paragraph',
          span: { start: 0, end: 71 },
          children: [
            {
              type: 'link',
              destination: 'b(c)d',
              title: null,
              span: { start: 0, end: 10 },
              children: [{ type: 'text', value: 'a', span: { start: 1, end: 2 } }],
            },
            { type: 'text', value: ' [e](f(g) ', span: { start: 10, end: 20 } },
            {
              type: 'link',
              destination: '\\(i)',
              title: null,
              span: { start: 20, end: 30 },
              children: [{ type: 'text', value: 'h', span: { start: 21, end: 22 } }],
            },
            { type: 'text', value: ' ', span: { start: 30, end: 31 } },
            {
              type: 'link',
              destination: 'k\\',
              title: null,
              span: { start: 31, end: 39 },
              children: [{ type: 'text', value: 'j', span: { start: 32, end: 33 } }],
            },
            { type: 'text', value: 'l) ', span: { start: 39, end: 42 } },
            {
              type: 'link',
              destination: 'n>o',
              title: null,
              span: { start: 42, end: 53 },
              children: [{ type: 'text', value: 'm', span: { start: 43, end: 44 } }],
            },
            { type: 'text', value: ' [p](q\u007fr) [s](t\u0001u)', span: { start: 53, end: 71 } },
          ],
        },
      ],
    },
  ],
  [
    'titles across lines and line endings in angle destinations',
    '[a](b\n"t\nu") [c](d \'e\nf\') [g](h (i\\(j)) [k](l (m(n)) [o](<p\nq>)',
    {
      type: 'document',
      span: { start: 0, end: 63 },
      children: [
        {
          type: 'paragraph',
          span: { start: 0, end: 63 },
          children: [
            {
              type: 'link',
              destination: 'b',
              title: 't\nu',
              span: { start: 0, end: 12 },
              children: [{ type: 'text', value: 'a', span: { start: 1, end: 2 } }],
            },
            { type: 'text', value: ' ', span: { start: 12, end: 13 } },
            {
              type: 'link',
              destination: 'd',
              title: 'e\nf',
              span: { start: 13, end: 25 },
              children: [{ type: 'text', value: 'c', span: { start: 14, end: 15 } }],
            },
            { type: 'text', value: ' ', span: { start: 25, end: 26 } },
            {
              type: 'link',
              destination: 'h',
              title: 'i(j',
              span: { start: 26, end: 39 },
              children: [{ type: 'text', value: 'g', span: { start: 27, end: 28 } }],
            },
            { type: 'text', value: ' [k](l (m(n)) [o](', span: { start: 39, end: 57 } },
            { type: 'htmlInline', value: '<p\nq>', span: { start: 57, end: 62 } },
            { type: 'text', value: ')', span: { start: 62, end: 63 } },
          ],
        },
      ],
    },
  ],
  [
    'unclosed titles and angle destinations before closed links',
    '[a](b "t" [c](d) [e](<f "g" [h](<i>)',
    {
      type: 'document',
      span: { start: 0, end: 36 },
      children: [
        {
          type: 'paragraph',
          span: { start: 0, end: 36 },
          children: [
            { type: 'text', value: '[a](b "t" ', span: { start: 0, end: 10 } },
            {
              type: 'link',
              destination: 'd',
              title: null,
              span: { start: 10, end: 16 },
              children: [{ type: 'text', value: 'c', span: { start: 11, end: 12 } }],
            },
            { type: 'text', value: ' [e](<f "g" ', span: { start: 16, end: 28 } },
            {
              type: 'link',
              destination: 'i',
              title: null,
              span: { start: 28, end: 36 },
              children: [{ type: 'text', value: 'h', span: { start: 29, end: 30 } }],
            },
          ],
        },
      ],
    },
  ],
  [
    'a closed link inside an unclosed destination',
    '[a](b(c) [d](e) "f")',
    {
      type: 'document',
      span: { start: 0, end: 20 },
      children: [
        {
          type: 'paragraph',
          span: { start: 0, end: 20 },
          children: [
            { type: 'text', value: '[a](b(c) ', span: { start: 0, end: 9 } },
            {
              type: 'link',
              destination: 'e',
              title: null,
              span: { start: 9, end: 15 },
              children: [{ type: 'text', value: 'd', span: { start: 10, end: 11 } }],
            },
            { type: 'text', value: ' "f")', span: { start: 15, end: 20 } },
          ],
        },
      ],
    },
  ],
  [
    'a destination ending at a line ending and at the end of the paragraph',
    '[a](b\nc) [d](e(f)\ng) [h](i\\',
    {
      type: 'document',
      span: { start: 0, end: 27 },
      children: [
        {
          type: 'paragraph',
          span: { start: 0, end: 27 },
          children: [
            { type: 'text', value: '[a](b', span: { start: 0, end: 5 } },
            { type: 'softBreak', span: { start: 5, end: 6 } },
            { type: 'text', value: 'c) [d](e(f)', span: { start: 6, end: 17 } },
            { type: 'softBreak', span: { start: 17, end: 18 } },
            { type: 'text', value: 'g) [h](i\\', span: { start: 18, end: 27 } },
          ],
        },
      ],
    },
  ],
  [
    'nested links and images after failed destinations',
    '[a](b( ![c](d(e)) [f]([g](h)) [i](j)k)',
    {
      type: 'document',
      span: { start: 0, end: 38 },
      children: [
        {
          type: 'paragraph',
          span: { start: 0, end: 38 },
          children: [
            { type: 'text', value: '[a](b( ', span: { start: 0, end: 7 } },
            {
              type: 'image',
              destination: 'd(e)',
              title: null,
              span: { start: 7, end: 17 },
              children: [{ type: 'text', value: 'c', span: { start: 9, end: 10 } }],
            },
            { type: 'text', value: ' ', span: { start: 17, end: 18 } },
            {
              type: 'link',
              destination: '[g](h)',
              title: null,
              span: { start: 18, end: 29 },
              children: [{ type: 'text', value: 'f', span: { start: 19, end: 20 } }],
            },
            { type: 'text', value: ' ', span: { start: 29, end: 30 } },
            {
              type: 'link',
              destination: 'j',
              title: null,
              span: { start: 30, end: 36 },
              children: [{ type: 'text', value: 'i', span: { start: 31, end: 32 } }],
            },
            { type: 'text', value: 'k)', span: { start: 36, end: 38 } },
          ],
        },
      ],
    },
  ],
  [
    'a backslash before a non-punctuation character and a tab',
    '[a](b\\c\td) [e](f\\ g) [h](\\\\\\(i)',
    {
      type: 'document',
      span: { start: 0, end: 31 },
      children: [
        {
          type: 'paragraph',
          span: { start: 0, end: 31 },
          children: [
            { type: 'text', value: '[a](b\\c\td) [e](f\\ g) ', span: { start: 0, end: 21 } },
            {
              type: 'link',
              destination: '\\(i',
              title: null,
              span: { start: 21, end: 31 },
              children: [{ type: 'text', value: 'h', span: { start: 22, end: 23 } }],
            },
          ],
        },
      ],
    },
  ],
  [
    'destinations after a code span and raw HTML containing parentheses',
    '`(` [a](b) <span title="(">[c](d(e)</span> [f](g))',
    {
      type: 'document',
      span: { start: 0, end: 50 },
      children: [
        {
          type: 'paragraph',
          span: { start: 0, end: 50 },
          children: [
            { type: 'inlineCode', value: '(', span: { start: 0, end: 3 } },
            { type: 'text', value: ' ', span: { start: 3, end: 4 } },
            {
              type: 'link',
              destination: 'b',
              title: null,
              span: { start: 4, end: 10 },
              children: [{ type: 'text', value: 'a', span: { start: 5, end: 6 } }],
            },
            { type: 'text', value: ' ', span: { start: 10, end: 11 } },
            { type: 'htmlInline', value: '<span title="(">', span: { start: 11, end: 27 } },
            { type: 'text', value: '[c](d(e)', span: { start: 27, end: 35 } },
            { type: 'htmlInline', value: '</span>', span: { start: 35, end: 42 } },
            { type: 'text', value: ' ', span: { start: 42, end: 43 } },
            {
              type: 'link',
              destination: 'g',
              title: null,
              span: { start: 43, end: 49 },
              children: [{ type: 'text', value: 'f', span: { start: 44, end: 45 } }],
            },
            { type: 'text', value: ')', span: { start: 49, end: 50 } },
          ],
        },
      ],
    },
  ],
  [
    'destinations starting with parentheses',
    '[a]((b)c) [d]((e) [f](g) [h](((i))j)',
    {
      type: 'document',
      span: { start: 0, end: 36 },
      children: [
        {
          type: 'paragraph',
          span: { start: 0, end: 36 },
          children: [
            {
              type: 'link',
              destination: '(b)c',
              title: null,
              span: { start: 0, end: 9 },
              children: [{ type: 'text', value: 'a', span: { start: 1, end: 2 } }],
            },
            { type: 'text', value: ' [d]((e) ', span: { start: 9, end: 18 } },
            {
              type: 'link',
              destination: 'g',
              title: null,
              span: { start: 18, end: 24 },
              children: [{ type: 'text', value: 'f', span: { start: 19, end: 20 } }],
            },
            { type: 'text', value: ' ', span: { start: 24, end: 25 } },
            {
              type: 'link',
              destination: '((i))j',
              title: null,
              span: { start: 25, end: 36 },
              children: [{ type: 'text', value: 'h', span: { start: 26, end: 27 } }],
            },
          ],
        },
      ],
    },
  ],
  [
    'destinations starting with a control character',
    '[a](\u0001) [b](\u007fc) [d](\u0001 "t")',
    {
      type: 'document',
      span: { start: 0, end: 25 },
      children: [
        {
          type: 'paragraph',
          span: { start: 0, end: 25 },
          children: [
            {
              type: 'text',
              value: '[a](\u0001) [b](\u007fc) [d](\u0001 "t")',
              span: { start: 0, end: 25 },
            },
          ],
        },
      ],
    },
  ],
  [
    'consecutive titles of each kind',
    '[a](b "t") [c](d \'u\') [e](f (v)) [g](h "t"',
    {
      type: 'document',
      span: { start: 0, end: 42 },
      children: [
        {
          type: 'paragraph',
          span: { start: 0, end: 42 },
          children: [
            {
              type: 'link',
              destination: 'b',
              title: 't',
              span: { start: 0, end: 10 },
              children: [{ type: 'text', value: 'a', span: { start: 1, end: 2 } }],
            },
            { type: 'text', value: ' ', span: { start: 10, end: 11 } },
            {
              type: 'link',
              destination: 'd',
              title: 'u',
              span: { start: 11, end: 21 },
              children: [{ type: 'text', value: 'c', span: { start: 12, end: 13 } }],
            },
            { type: 'text', value: ' ', span: { start: 21, end: 22 } },
            {
              type: 'link',
              destination: 'f',
              title: 'v',
              span: { start: 22, end: 32 },
              children: [{ type: 'text', value: 'e', span: { start: 23, end: 24 } }],
            },
            { type: 'text', value: ' [g](h "t"', span: { start: 32, end: 42 } },
          ],
        },
      ],
    },
  ],
];

describe('MD-DF01.3 exact trees recorded from the pre-change parser (e129f04, regression oracle)', () => {
  for (const [name, source, tree] of RECORDED) {
    it(`builds the pre-change tree for ${name}`, () => {
      expect(parseMarkdown(source)).toEqual(tree);
    });
  }
});
