import fc from 'fast-check';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  backtickRunLength,
  type CodeSpanMatch,
  codeSpanContent,
  matchCodeSpan,
} from '../../src/markdown/code-span-syntax.js';
import type { SourceSpan } from '../../src/markdown/ast.js';
import { parseMarkdown } from '../../src/markdown/markdown-parser.js';
import { runs } from '../support/property.js';
import { parseMarkdown as legacyParseMarkdown } from '../support/legacy-markdown/markdown-parser.js';
import { descendants } from './support/ast-walk.js';
import { allSpecExamples } from './support/commonmark-reference.js';

afterEach(() => {
  vi.restoreAllMocks();
});

function referenceMatch(text: string, start: number): CodeSpanMatch | null {
  const opening = /^`+/.exec(text.slice(start));
  if (opening === null) return null;
  const length = opening[0].length;
  const contentStart = start + length;
  const runPattern = /`+/g;
  runPattern.lastIndex = contentStart;
  for (let run = runPattern.exec(text); run !== null; run = runPattern.exec(text)) {
    if (run[0].length === length) {
      return { contentStart, contentEnd: run.index, end: run.index + length };
    }
  }
  return null;
}

interface CodeSpanFacts {
  span: SourceSpan;
  value: string;
}

function codeSpans(document: { children: readonly unknown[] }): CodeSpanFacts[] {
  return descendants(document.children as Parameters<typeof descendants>[0]).flatMap((node) =>
    node.type === 'inlineCode' ? [{ span: node.span, value: node.value }] : [],
  );
}

const backtickHeavy = fc
  .array(
    fc.constantFrom(
      '`',
      '``',
      '```',
      '````',
      'a',
      ' ',
      '  ',
      '\n',
      '\r\n',
      '\n\n',
      '\\`',
      '\\',
      '[',
      ']',
      '](u)',
      '[[A]]',
      '<a>',
      '<',
      '>',
      '|',
      '*',
      '    ',
      '- ',
      '> ',
      '# ',
      'é',
      '😀',
    ),
    { maxLength: 40, size: 'max' },
  )
  .map((tokens) => tokens.join(''));

describe('code-span-syntax: shared code-span boundary rule (D-082)', () => {
  it('measures a maximal backtick run from a position', () => {
    expect(backtickRunLength('```a', 0)).toBe(3);
    expect(backtickRunLength('a``b', 1)).toBe(2);
    expect(backtickRunLength('a``b', 0)).toBe(0);
    expect(backtickRunLength('``', 2)).toBe(0);
  });

  it('closes at the first later run of exactly the opening length and skips longer or shorter runs', () => {
    expect(matchCodeSpan('`a`', 0)).toEqual({ contentStart: 1, contentEnd: 2, end: 3 });
    expect(matchCodeSpan('x ``a ` b``` c `` d', 2)).toEqual({
      contentStart: 4,
      contentEnd: 15,
      end: 17,
    });
    expect(matchCodeSpan('`a``', 0)).toBeNull();
    expect(matchCodeSpan('``a`', 0)).toBeNull();
    expect(matchCodeSpan('`a\nb`', 0)).toEqual({ contentStart: 1, contentEnd: 4, end: 5 });
    expect(matchCodeSpan('`\\`', 0)).toEqual({ contentStart: 1, contentEnd: 2, end: 3 });
    expect(matchCodeSpan('``', 0)).toBeNull();
  });

  it('strips one space on both sides only when the content is not all spaces, and turns line endings into spaces', () => {
    expect(codeSpanContent(' a ')).toBe('a');
    expect(codeSpanContent('  a  ')).toBe(' a ');
    expect(codeSpanContent('   ')).toBe('   ');
    expect(codeSpanContent(' a')).toBe(' a');
    expect(codeSpanContent('a\nb')).toBe('a b');
    expect(codeSpanContent('\na\n')).toBe('a');
  });

  it('agrees with an independent regex reference at every backtick of generated text', () => {
    fc.assert(
      fc.property(backtickHeavy, (text) => {
        for (let index = 0; index < text.length; index++) {
          if (text[index] === '`' && text[index - 1] !== '`') {
            expect(matchCodeSpan(text, index)).toEqual(referenceMatch(text, index));
          }
        }
      }),
      runs(20261220, 1000),
    );
  });
});

describe('inline parser on the shared module keeps the frozen pre-track code spans (legacy oracle, D-079)', () => {
  it('finds the same code spans (span and value) on all 652 CommonMark spec examples', () => {
    const examples = allSpecExamples();
    expect(examples).toHaveLength(652);
    const failures = examples.flatMap((example) =>
      JSON.stringify(codeSpans(parseMarkdown(example.markdown))) ===
      JSON.stringify(codeSpans(legacyParseMarkdown(example.markdown)))
        ? []
        : [example.number],
    );
    expect(failures).toEqual([]);
    expect(
      examples.filter((example) => codeSpans(parseMarkdown(example.markdown)).length > 0).length,
    ).toBeGreaterThanOrEqual(30);
  });

  it('finds the same code spans on generated backtick-heavy documents', () => {
    let withCode = 0;
    let compared = 0;
    fc.assert(
      fc.property(backtickHeavy, (text) => {
        const current = codeSpans(parseMarkdown(text));
        compared += 1;
        if (current.length > 0) withCode += 1;
        expect(current).toEqual(codeSpans(legacyParseMarkdown(text)));
      }),
      runs(20261221, 1500),
    );
    expect(withCode / compared).toBeGreaterThan(0.2);
  });
});

describe('code-span work counts (D-082: complexity of the pre-track scan preserved)', () => {
  function backtickSearches(text: string): number {
    const indexOf = vi.spyOn(String.prototype, 'indexOf');
    parseMarkdown(text);
    const searches = indexOf.mock.calls.filter(([needle]) => needle === '`').length;
    vi.restoreAllMocks();
    return searches;
  }

  it('looks for each closing run once per matched code span: linear in the number of spans', () => {
    for (const count of [2_000, 8_000]) {
      expect(backtickSearches('`a` '.repeat(count))).toBe(count);
    }
  });

  it('visits each later run at most once per failed opener, as the pre-track scan does', () => {
    for (const runsCount of [40, 80]) {
      const text = Array.from({ length: runsCount }, (_, index) => '`'.repeat(index + 2)).join('x');
      const bound = (runsCount * (runsCount + 1)) / 2;
      expect(backtickSearches(text)).toBeLessThanOrEqual(bound);
      expect(backtickSearches(text)).toBeGreaterThanOrEqual(runsCount);
    }
  });

  it('a lone unmatched run costs one search', () => {
    expect(backtickSearches(`\`\`${'a'.repeat(100_000)}`)).toBe(1);
  });
});
