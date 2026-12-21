import fc from 'fast-check';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseNote } from '../../src/knowledge/knowledge-parser.js';
import type { InlineNode, ParagraphNode, TextNode } from '../../src/markdown/ast.js';
import { EmphasisResolver } from '../../src/markdown/inline-parser.js';
import { parseMarkdown } from '../../src/markdown/markdown-parser.js';
import { runs } from '../support/property.js';
import { reach, share, shareOf } from '../support/reach.js';
import {
  acceptedDifference,
  isInSupportedSubset,
  referenceShapeOf,
  shapeOf,
  specExamples,
} from './support/commonmark-reference.js';
import { INLINE_IN_SCOPE_DELTA } from './support/differential-inline.js';
import { expectWellFormedSpans } from './support/spans.js';

type FormattingType = 'emphasis' | 'strong' | 'strikethrough' | 'highlight';

const WRAP_BUDGET = 100_000;
const resolver = EmphasisResolver.prototype as unknown as {
  resolve(): InlineNode[];
  wrap(opener: number, closer: number): void;
};
const originalResolve = resolver.resolve;
const originalWrap = resolver.wrap;
let wrapsInResolve = 0;

beforeAll(() => {
  resolver.resolve = function (this: EmphasisResolver): InlineNode[] {
    wrapsInResolve = 0;
    return originalResolve.call(this);
  };
  resolver.wrap = function (this: EmphasisResolver, opener: number, closer: number): void {
    wrapsInResolve += 1;
    if (wrapsInResolve > WRAP_BUDGET) {
      throw new Error(`MD-01b work budget: more than ${WRAP_BUDGET} wraps in one resolve()`);
    }
    originalWrap.call(this, opener, closer);
  };
});

afterAll(() => {
  resolver.resolve = originalResolve;
  resolver.wrap = originalWrap;
});

function inlines(source: string): InlineNode[] {
  const blocks = parseMarkdown(source).children;
  expect(blocks.map((block) => block.type)).toEqual(['paragraph']);
  return (blocks[0] as ParagraphNode).children;
}

function text(value: string, start: number): TextNode {
  return { type: 'text', value, span: { start, end: start + value.length } };
}

function escape(value: string, start: number): InlineNode {
  return { type: 'escape', value, span: { start, end: start + 2 } };
}

function format(
  type: FormattingType,
  start: number,
  end: number,
  children: InlineNode[],
): InlineNode {
  return { type, span: { start, end }, children } as InlineNode;
}

function wikiLink(raw: string, start: number): InlineNode {
  return {
    type: 'wikiLink',
    span: { start, end: start + raw.length },
    children: [text(raw.slice(2, -2), start + 2)],
  };
}

function lineEndingVariants(markdown: string): string[] {
  return [markdown, markdown.replace(/\n/g, '\r\n'), markdown.replace(/\n/g, '\r')];
}

function occurrences(content: string): [string, string | null, string, number, number][] {
  return parseNote({ relativePath: 'N.md', fileName: 'N.md', content }).wikiLinks.map((link) => [
    link.target,
    link.label,
    link.raw,
    link.span.start,
    link.span.end,
  ]);
}

describe('MD-01b.8 work budget guard of this file (S5 fails by a named error, not by memory exhaustion)', () => {
  it('wraps EmphasisResolver.wrap with a per-resolve budget of 100,000 wraps', () => {
    expect(resolver.wrap).not.toBe(originalWrap);
    expect(resolver.resolve).not.toBe(originalResolve);
    expect(inlines('*a*')).toEqual([format('emphasis', 0, 3, [text('a', 1)])]);
    expect(wrapsInResolve).toBe(1);
  });
});

describe('MD-01b.1 "Emphasis and strong emphasis" vs commonmark.js 0.31.2 (independent oracle)', () => {
  const section = 'Emphasis and strong emphasis';
  const all = specExamples(new Set([section]));
  const compared = all.filter((example) => isInSupportedSubset(example.markdown));

  it('compares 130 of the 132 examples; only #480 and #481 are excluded, as URI autolinks', () => {
    expect(all).toHaveLength(132);
    expect(compared).toHaveLength(130);
    expect(INLINE_IN_SCOPE_DELTA[section]).toBe(130);
    const excluded = all
      .filter((example) => !isInSupportedSubset(example.markdown))
      .map((example) => [example.number, acceptedDifference(example.markdown)]);
    expect(excluded).toEqual([
      [480, 'URI autolink'],
      [481, 'URI autolink'],
    ]);
  });

  it('matches the reference structure for every compared example, including emph and strong nodes', () => {
    const mismatches = compared
      .filter(
        (example) =>
          JSON.stringify(shapeOf(parseMarkdown(example.markdown))) !==
          JSON.stringify(referenceShapeOf(example.markdown)),
      )
      .map((example) => example.number);
    expect(mismatches).toEqual([]);
    const withFormatting = compared.filter((example) =>
      /"(?:emph|strong)"/.test(JSON.stringify(referenceShapeOf(example.markdown))),
    );
    expect(withFormatting).toHaveLength(85);
  });

  it('detects a structural difference (negative control)', () => {
    expect(shapeOf(parseMarkdown('*a*'))).not.toEqual(referenceShapeOf('**a**'));
    expect(shapeOf(parseMarkdown('***a***'))).not.toEqual(referenceShapeOf('**_a_**'));
  });

  it('admits the emphasis examples of other sections and they match: #15, #56, #66, #80–82, HTML blocks, #516, #519, #523, #638, #639', () => {
    const admitted = specExamples(
      new Set([
        'Backslash escapes',
        'Thematic breaks',
        'ATX headings',
        'Setext headings',
        'HTML blocks',
        'Links',
        'Hard line breaks',
      ]),
    ).filter(
      (example) =>
        isInSupportedSubset(example.markdown) &&
        /"(?:emph|strong)"/.test(JSON.stringify(referenceShapeOf(example.markdown))),
    );
    expect(admitted.map((example) => example.number)).toEqual([
      15, 56, 66, 80, 81, 82, 148, 152, 155, 167, 168, 176, 177, 188, 516, 519, 523, 638, 639,
    ]);
    for (const example of admitted) {
      expect([example.number, shapeOf(parseMarkdown(example.markdown))]).toEqual([
        example.number,
        referenceShapeOf(example.markdown),
      ]);
    }
  });
});

describe('MD-01b.2 strikethrough "~~" and highlight "==" (D-073 Q-5, Q-6)', () => {
  it('builds strikethrough and highlight nodes whose spans include the delimiters', () => {
    expect(inlines('a ~~b~~ c')).toEqual([
      text('a ', 0),
      format('strikethrough', 2, 7, [text('b', 4)]),
      text(' c', 7),
    ]);
    expect(inlines('a ==b c== d')).toEqual([
      text('a ', 0),
      format('highlight', 2, 9, [text('b c', 4)]),
      text(' d', 9),
    ]);
  });

  it('keeps single "~", "=" and runs longer than two as text', () => {
    for (const source of [
      '~a~',
      '=a=',
      'x ~~~a~~~',
      'x ===a===',
      'a ~~~ b ~~~',
      '~~a~~~',
      '==a===',
    ]) {
      expect([source, inlines(source)]).toEqual([source, [text(source, 0)]]);
    }
  });

  it('applies left/right flanking like "*": spaces inside the delimiters keep them literal; intraword pairs', () => {
    expect(inlines('~~ a~~')).toEqual([text('~~ a~~', 0)]);
    expect(inlines('== a ==')).toEqual([text('== a ==', 0)]);
    expect(inlines('a~~b~~c')).toEqual([
      text('a', 0),
      format('strikethrough', 1, 6, [text('b', 3)]),
      text('c', 6),
    ]);
    expect(inlines('x==y==z')).toEqual([
      text('x', 0),
      format('highlight', 1, 6, [text('y', 3)]),
      text('z', 6),
    ]);
  });

  it('pairs "~~" only with "~~" and "==" only with "=="', () => {
    expect(inlines('~~a==b~~c==')).toEqual([
      format('strikethrough', 0, 8, [text('a==b', 2)]),
      text('c==', 8),
    ]);
  });

  it('never crosses a paragraph boundary', () => {
    const blocks = parseMarkdown('~~a\n\nb~~').children;
    expect(blocks).toEqual([
      { type: 'paragraph', span: { start: 0, end: 3 }, children: [text('~~a', 0)] },
      { type: 'paragraph', span: { start: 5, end: 8 }, children: [text('b~~', 5)] },
    ]);
  });

  describe('vendored GFM 0.29 «Strikethrough (extension)» examples (independent oracle: the GFM spec HTML)', () => {
    it('GFM #491 "~~Hi~~ Hello, ~there~ world!": "~~Hi~~" is strikethrough; "~there~" stays text (accepted difference, Q-5)', () => {
      expect(inlines('~~Hi~~ Hello, ~there~ world!')).toEqual([
        format('strikethrough', 0, 6, [text('Hi', 2)]),
        text(' Hello, ~there~ world!', 6),
      ]);
    });

    it('GFM #492 "This ~~has a\\n\\nnew paragraph~~.": no strikethrough across paragraphs', () => {
      const blocks = parseMarkdown('This ~~has a\n\nnew paragraph~~.').children;
      expect(blocks.map((block) => (block as ParagraphNode).children)).toEqual([
        [text('This ~~has a', 0)],
        [text('new paragraph~~.', 14)],
      ]);
    });

    it('GFM #493 "This will ~~~not~~~ strike.": three tildes stay text', () => {
      expect(inlines('This will ~~~not~~~ strike.')).toEqual([
        text('This will ~~~not~~~ strike.', 0),
      ]);
    });
  });
});

describe('MD-01b.3 exact trees', () => {
  it('"***a***" → emphasis(strong(a))', () => {
    expect(inlines('***a***')).toEqual([
      format('emphasis', 0, 7, [format('strong', 1, 6, [text('a', 3)])]),
    ]);
  });

  it('"**a *b* c**" → strong(a, emphasis(b), c)', () => {
    expect(inlines('**a *b* c**')).toEqual([
      format('strong', 0, 11, [
        text('a ', 2),
        format('emphasis', 4, 7, [text('b', 5)]),
        text(' c', 7),
      ]),
    ]);
  });

  it('"~~**a**~~" → strikethrough(strong(a)); "==*a*==" → highlight(emphasis(a))', () => {
    expect(inlines('~~**a**~~')).toEqual([
      format('strikethrough', 0, 9, [format('strong', 2, 7, [text('a', 4)])]),
    ]);
    expect(inlines('==*a*==')).toEqual([
      format('highlight', 0, 7, [format('emphasis', 2, 5, [text('a', 3)])]),
    ]);
  });

  it('"**«Цитата»**" → strong; Unicode punctuation «» counts, so "a**«b»**c" stays text', () => {
    expect(inlines('**«Цитата»**')).toEqual([format('strong', 0, 12, [text('«Цитата»', 2)])]);
    expect(inlines('a**«b»**c')).toEqual([text('a**«b»**c', 0)]);
    expect(inlines('a _«b»_ c')).toEqual([
      text('a ', 0),
      format('emphasis', 2, 7, [text('«b»', 3)]),
      text(' c', 7),
    ]);
  });

  it('NBSP is Unicode whitespace: it blocks flanking on its side and opens like a space', () => {
    expect(inlines('*\u00A0a*')).toEqual([text('*\u00A0a*', 0)]);
    expect(inlines('*a\u00A0*')).toEqual([text('*a\u00A0*', 0)]);
    expect(inlines('a\u00A0*b*')).toEqual([
      text('a\u00A0', 0),
      format('emphasis', 2, 5, [text('b', 3)]),
    ]);
    expect(inlines('a\u00A0_b_\u00A0c')).toEqual([
      text('a\u00A0', 0),
      format('emphasis', 2, 5, [text('b', 3)]),
      text('\u00A0c', 5),
    ]);
  });

  it('non-BMP neighbours are classified by code point: a non-BMP symbol is punctuation, a non-BMP letter is not', () => {
    expect(inlines('a*😀b*')).toEqual([text('a*😀b*', 0)]);
    expect(inlines('*a😀*b')).toEqual([text('*a😀*b', 0)]);
    expect(inlines('😀*😀*😀')).toEqual([
      text('😀', 0),
      format('emphasis', 2, 6, [text('😀', 3)]),
      text('😀', 6),
    ]);
    expect(inlines('𝔸_b_')).toEqual([text('𝔸_b_', 0)]);
    expect(acceptedDifference('𝔸*b*')).toBeNull();
    expect(shapeOf(parseMarkdown('𝔸*b*'))).toEqual(referenceShapeOf('𝔸*b*'));
    expect(inlines('𝔸*b*')).toEqual([text('𝔸', 0), format('emphasis', 2, 5, [text('b', 3)])]);
  });

  it('accepted difference "non-BMP punctuation next to an emphasis delimiter": commonmark.js reads code units and pairs, synora follows the spec', () => {
    for (const source of ['a*😀b*', '*a😀*b']) {
      expect(acceptedDifference(source)).toBe('non-BMP punctuation next to an emphasis delimiter');
      expect(JSON.stringify(referenceShapeOf(source))).toContain('"emph"');
      expect(JSON.stringify(shapeOf(parseMarkdown(source)))).not.toContain('"emph"');
    }
    for (const source of ['a*𝔸b*', '*a😀 b*', '😀 *a*']) {
      expect(acceptedDifference(source)).toBeNull();
      expect(shapeOf(parseMarkdown(source))).toEqual(referenceShapeOf(source));
    }
  });

  it('escapes "\\*", "\\~~", "\\==" keep the delimiters literal', () => {
    expect(inlines('\\*a*')).toEqual([escape('*', 0), text('a*', 2)]);
    expect(inlines('\\~~a~~')).toEqual([escape('~', 0), text('~a~~', 2)]);
    expect(inlines('\\==a==')).toEqual([escape('=', 0), text('=a==', 2)]);
    expect(inlines('*a\\*')).toEqual([text('*a', 0), escape('*', 2)]);
  });

  it('empty "****", "~~~~", "====" never make an empty node', () => {
    for (const source of [
      'x ****',
      'x ~~~~',
      'x ====',
      'x====y',
      'a **** b',
      'x****y',
      'a ~~~~ b',
      'a ==== b',
    ]) {
      expect([source, inlines(source)]).toEqual([source, [text(source, 0)]]);
    }
  });

  it('rule of three: "*foo**bar**baz*" nests; "*foo**bar*" keeps the inner run literal', () => {
    expect(inlines('*foo**bar**baz*')).toEqual([
      format('emphasis', 0, 15, [
        text('foo', 1),
        format('strong', 4, 11, [text('bar', 6)]),
        text('baz', 11),
      ]),
    ]);
    expect(inlines('*foo**bar*')).toEqual([format('emphasis', 0, 10, [text('foo**bar', 1)])]);
    expect(inlines('foo***bar***baz')).toEqual([
      text('foo', 0),
      format('emphasis', 3, 12, [format('strong', 4, 11, [text('bar', 6)])]),
      text('baz', 12),
    ]);
  });

  it('intraword "_" never opens or closes; intraword "*" does', () => {
    expect(inlines('snake_case_name')).toEqual([text('snake_case_name', 0)]);
    expect(inlines('a*b*c')).toEqual([
      text('a', 0),
      format('emphasis', 1, 4, [text('b', 2)]),
      text('c', 4),
    ]);
  });

  it('keeps leftover delimiters as text merged with their neighbours', () => {
    expect(inlines('***a*')).toEqual([text('**', 0), format('emphasis', 2, 5, [text('a', 3)])]);
    expect(inlines('**a***')).toEqual([format('strong', 0, 5, [text('a', 2)]), text('*', 5)]);
  });

  it('formats across a soft break and contains code, links and HTML', () => {
    expect(inlines('*a\nb*')).toEqual([
      format('emphasis', 0, 5, [
        text('a', 1),
        { type: 'softBreak', span: { start: 2, end: 3 } },
        text('b', 3),
      ]),
    ]);
    expect(inlines('**a `b*` [c](d) <i x="*">**')).toEqual([
      format('strong', 0, 27, [
        text('a ', 2),
        { type: 'inlineCode', value: 'b*', span: { start: 4, end: 8 } },
        text(' ', 8),
        {
          type: 'link',
          destination: 'd',
          title: null,
          span: { start: 9, end: 15 },
          children: [text('c', 10)],
        },
        text(' ', 15),
        { type: 'htmlInline', value: '<i x="*">', span: { start: 16, end: 25 } },
      ]),
    ]);
  });

  it('never pairs across a link or image boundary', () => {
    expect(inlines('*[a*](b)')).toEqual([
      text('*', 0),
      {
        type: 'link',
        destination: 'b',
        title: null,
        span: { start: 1, end: 8 },
        children: [text('a*', 2)],
      },
    ]);
    expect(inlines('![*a](b)*')).toEqual([
      {
        type: 'image',
        destination: 'b',
        title: null,
        span: { start: 0, end: 8 },
        children: [text('*a', 2)],
      },
      text('*', 8),
    ]);
    expect(inlines('[*a*](b)')).toEqual([
      {
        type: 'link',
        destination: 'b',
        title: null,
        span: { start: 0, end: 8 },
        children: [format('emphasis', 1, 4, [text('a', 2)])],
      },
    ]);
  });

  it('keeps exact trees and spans for CRLF and CR inside formatting', () => {
    for (const [source, ending] of [
      ['**a\r\nb**', 2],
      ['**a\rb**', 1],
    ] as const) {
      expect(inlines(source)).toEqual([
        format('strong', 0, source.length, [
          text('a', 2),
          { type: 'softBreak', span: { start: 3, end: 3 + ending } },
          text('b', 3 + ending),
        ]),
      ]);
    }
  });
});

describe('MD-01b.4 formatting around and inside wiki links never changes an occurrence (Precedence 5)', () => {
  it('"**Read [[Graph Theory]] today**" → strong(text, wikiLink, text)', () => {
    const source = '**Read [[Graph Theory]] today**';
    expect(inlines(source)).toEqual([
      format('strong', 0, 31, [
        text('Read ', 2),
        wikiLink('[[Graph Theory]]', 7),
        text(' today', 23),
      ]),
    ]);
    expect(occurrences(source)).toEqual([['Graph Theory', null, '[[Graph Theory]]', 7, 23]]);
  });

  it('a delimiter inside "[[a*b]]" never pairs with one outside', () => {
    expect(inlines('*x [[a*b]]')).toEqual([text('*x ', 0), wikiLink('[[a*b]]', 3)]);
    expect(inlines('[[a*b]] c*')).toEqual([wikiLink('[[a*b]]', 0), text(' c*', 7)]);
    expect(inlines('*[[a*b]]*')).toEqual([format('emphasis', 0, 9, [wikiLink('[[a*b]]', 1)])]);
    expect(inlines('**a [[b** c]]')).toEqual([text('**a ', 0), wikiLink('[[b** c]]', 4)]);
    expect(inlines('_a [[b_c]] d_')).toEqual([
      format('emphasis', 0, 13, [text('a ', 1), wikiLink('[[b_c]]', 3), text(' d', 10)]),
    ]);
    expect(occurrences('*x [[a*b]] [[b** c]] **')).toEqual([
      ['a*b', null, '[[a*b]]', 3, 10],
      ['b** c', null, '[[b** c]]', 11, 20],
    ]);
  });

  it('formatting inside a label is literal (Q-6), and ~~ / == around links keep them', () => {
    expect(inlines('[[A|b ==c== *d*]]')).toEqual([wikiLink('[[A|b ==c== *d*]]', 0)]);
    expect(inlines('==[[A|b==c]]==')).toEqual([
      format('highlight', 0, 14, [wikiLink('[[A|b==c]]', 2)]),
    ]);
    expect(inlines('~~[[A]] [[B#h]]~~')).toEqual([
      format('strikethrough', 0, 17, [wikiLink('[[A]]', 2), text(' ', 7), wikiLink('[[B#h]]', 8)]),
    ]);
    expect(occurrences('==[[A|b==c]]== ~~[[A]]~~ [[A|b ==c== *d*]]')).toEqual([
      ['A', 'b==c', '[[A|b==c]]', 2, 12],
      ['A', null, '[[A]]', 17, 22],
      ['A', 'b ==c== *d*', '[[A|b ==c== *d*]]', 25, 42],
    ]);
  });

  it('keeps every repeated occurrence when formatting wraps or splits the text between links', () => {
    expect(occurrences('*[[A]]* **[[A]]** [[A]] _[[A]]_')).toEqual([
      ['A', null, '[[A]]', 1, 6],
      ['A', null, '[[A]]', 10, 15],
      ['A', null, '[[A]]', 18, 23],
      ['A', null, '[[A]]', 25, 30],
    ]);
  });

  const wrapper = fc.constantFrom('*', '**', '***', '_', '__', '~~', '==');
  const target = fc
    .array(fc.constantFrom('a', 'B', ' ', '*', '_', '~', '=', '«', 'é', '😀'), {
      minLength: 1,
      maxLength: 6,
    })
    .map((chars) => chars.join(''))
    .filter((value) => value.trim() !== '' && value[0] !== '#');
  const plantedLink = fc.record({
    open: fc.option(wrapper, { nil: '' }),
    close: fc.option(wrapper, { nil: '' }),
    target,
    label: fc.option(target, { nil: null }),
    before: fc.constantFrom('', ' ', 'x', '*', '_ ', ' ~~', '== ', '«'),
    after: fc.constantFrom('', ' ', 'y', '*', ' _', '~~ ', ' ==', '»'),
  });

  it('property: every planted wiki link keeps its occurrence (target, label, raw, span) under any surrounding delimiters', () => {
    let wrapped = 0;
    fc.assert(
      fc.property(fc.array(plantedLink, { minLength: 1, maxLength: 5 }), (links) => {
        let content = 'p ';
        const expected: [string, string | null, string, number, number][] = [];
        for (const link of links) {
          const raw = `[[${link.target}${link.label === null ? '' : `|${link.label}`}]]`;
          content += `${link.before}${link.open}`;
          expected.push([
            link.target,
            link.label,
            raw,
            content.length,
            content.length + raw.length,
          ]);
          content += `${raw}${link.close}${link.after} `;
        }
        expect(occurrences(content)).toEqual(expected);
        const document = parseMarkdown(content);
        expectWellFormedSpans(content, document, document.span);
        if (JSON.stringify(document).includes('"children":[{"type":"wikiLink"')) wrapped += 1;
      }),
      runs(20261220, 1000),
    );
    expect(wrapped).toBeGreaterThan(100);
  });

  it('MD-F.3 reach (fc.statistics): planted links inside formatting, with labels and with delimiter characters in the target', () => {
    const shares = reach(
      fc.array(plantedLink, { minLength: 1, maxLength: 5 }),
      (links) => {
        const labels = new Set<string>();
        for (const link of links) {
          if (link.open !== '' && link.close !== '') labels.add('wrapped on both sides');
          if (link.label !== null) labels.add('label');
          if (/[*_~=]/.test(link.target)) labels.add('delimiter in target');
          if (/[\u{10000}-\u{10FFFF}]/u.test(link.target)) labels.add('non-BMP in target');
        }
        return labels.size === 0 ? ['plain'] : [...labels];
      },
      runs(20261220, 1000),
    );
    expect(share(shares, 'label')).toBeGreaterThan(50);
    expect(share(shares, 'delimiter in target')).toBeGreaterThan(50);
    expect(share(shares, 'wrapped on both sides')).toBeGreaterThan(50);
    expect(share(shares, 'non-BMP in target')).toBeGreaterThan(30);
  });
});

describe('MD-01b property: delimiter-dense inputs match commonmark.js 0.31.2 (independent oracle)', () => {
  const token = fc.constantFrom(
    ' *a',
    'a* ',
    ' **a',
    'a** ',
    ' _a',
    'a_ ',
    ' __a',
    'a__ ',
    '*',
    '**',
    '***',
    '_',
    '__',
    '___',
    'a',
    'b',
    'foo',
    ' ',
    ' ',
    '.',
    ',',
    '(',
    ')',
    '«',
    '»',
    '\u00A0x',
    '\u3000x',
    '𝔸',
    'é',
    'é',
    '😀',
    '\\*',
    '\\_',
    '`c`',
    '`',
    '[',
    ']',
    '[x](y)',
    '](z)',
    '![i](j)',
    '<i>',
    '</i>',
    'y\nz',
    'y  \nz',
  );
  const markdown = fc
    .array(token, { maxLength: 24, size: 'max' })
    .map((tokens) => `p ${tokens.join('')} q`);

  it('equal structure for every generated input in the supported subset, with LF, CRLF and CR', () => {
    let compared = 0;
    let formatted = 0;
    let excluded = 0;
    const config = runs(20261221, 2500);
    fc.assert(
      fc.property(markdown, (source) => {
        if (!isInSupportedSubset(source)) {
          excluded += 1;
          return;
        }
        compared += 1;
        const reference = referenceShapeOf(source);
        if (/"(?:emph|strong)"/.test(JSON.stringify(reference))) formatted += 1;
        for (const variant of lineEndingVariants(source)) {
          const document = parseMarkdown(variant);
          expect([variant, shapeOf(document)]).toEqual([variant, reference]);
          expectWellFormedSpans(variant, document, document.span);
        }
      }),
      config,
    );
    expect(compared).toBeGreaterThan(2000);
    expect(formatted / compared).toBeGreaterThan(0.4);
    expect(excluded).toBeLessThan(0.2 * config.numRuns);
  });

  it('MD-F.3 reach (fc.statistics): delimiter-dense inputs in and outside the supported subset', () => {
    const shares = reach(
      markdown,
      (source) => {
        if (!isInSupportedSubset(source)) return 'excluded';
        const shape = JSON.stringify(referenceShapeOf(source));
        const labels = [
          ...(shape.includes('"emph"') ? ['emphasis'] : []),
          ...(shape.includes('"strong"') ? ['strong'] : []),
        ];
        return labels.length === 0 ? ['compared, no formatting'] : labels;
      },
      runs(20261221, 2500),
    );
    expect(share(shares, 'excluded')).toBeLessThan(20);
    expect(share(shares, 'emphasis')).toBeGreaterThan(10);
    expect(share(shares, 'strong')).toBeGreaterThan(8);
  });

  const tildeToken = fc.constantFrom(
    '~~a',
    'a~~',
    ' ~~',
    '~~ ',
    '_',
    '__',
    'a',
    'b',
    ' ',
    '.',
    '«',
    '😀',
    '`~~`',
    '\\~',
    '[x](y)',
    'y\nz',
  );
  const equalsToken = fc.constantFrom(
    '==a',
    'a==',
    ' ==',
    '== ',
    '_',
    '__',
    'a',
    'b',
    ' ',
    '.',
    '»',
    '\u00A0b',
    '`==`',
    '\\=',
    '[x](y)',
    'y\nz',
  );

  function renamed(shape: unknown, from: string, char: string): string {
    return JSON.stringify(shape)
      .replaceAll(`"type":"${from}"`, '"type":"strong"')
      .replaceAll(char, '*');
  }

  function exactlyTwo(source: string, char: string): boolean {
    const runsOf = source.match(new RegExp(`\\${char}+`, 'g')) ?? [];
    return runsOf.every((run) => run.length === 2);
  }

  for (const [name, generator, char, type] of [
    ['~~ → strikethrough', tildeToken, '~', 'strikethrough'],
    ['== → highlight', equalsToken, '=', 'highlight'],
  ] as const) {
    it(`metamorphic: ${name} pairs exactly like "**" pairs in commonmark.js when every run has length 2`, () => {
      let compared = 0;
      let formatted = 0;
      fc.assert(
        fc.property(
          fc
            .array(generator, { maxLength: 20, size: 'max' })
            .map((tokens) => `p ${tokens.join('')} q`),
          (source) => {
            const escaped = source.replaceAll(`\\${char}`, '');
            if (!exactlyTwo(escaped, char) || source.includes('*')) return;
            const starred = source.replaceAll(char, '*');
            if (!isInSupportedSubset(starred) || /^\s*(?:==+|--+)\s*$/m.test(source)) return;
            const reference = referenceShapeOf(starred);
            if (reference.children?.some((block) => block.type !== 'paragraph')) return;
            compared += 1;
            const ours = shapeOf(parseMarkdown(source));
            if (JSON.stringify(ours).includes(`"${type}"`)) formatted += 1;
            expect([source, renamed(ours, type, char)]).toEqual([
              source,
              JSON.stringify(reference),
            ]);
          },
        ),
        runs(20261222, 2000),
      );
      expect(compared).toBeGreaterThan(500);
      expect(formatted / compared).toBeGreaterThan(0.2);
    });

    it(`MD-F.3 reach (fc.statistics): ${name} inputs compared versus filtered out`, () => {
      const shares = reach(
        fc
          .array(generator, { maxLength: 20, size: 'max' })
          .map((tokens) => `p ${tokens.join('')} q`),
        (source) => {
          const escaped = source.replaceAll(`\\${char}`, '');
          if (!exactlyTwo(escaped, char) || source.includes('*')) return 'run of another length';
          const starred = source.replaceAll(char, '*');
          if (!isInSupportedSubset(starred) || /^\s*(?:==+|--+)\s*$/m.test(source)) {
            return 'outside the subset or a setext line';
          }
          if (referenceShapeOf(starred).children?.some((block) => block.type !== 'paragraph')) {
            return 'not a single paragraph';
          }
          return JSON.stringify(shapeOf(parseMarkdown(source))).includes(`"${type}"`)
            ? 'compared, formatted'
            : 'compared, no formatting';
        },
        runs(20261222, 2000),
      );
      expect(share(shares, 'compared, formatted')).toBeGreaterThan(8);
      expect(shareOf(shares, 'compared')).toBeGreaterThan(40);
    });
  }
});
