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
import { reach, share } from '../support/reach.js';
import { descendants } from './support/ast-walk.js';
import {
  ACCEPTED_DIFFERENCES,
  allSpecExamples,
  referenceDocument,
} from './support/commonmark-reference.js';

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

function referenceCodeValues(markdown: string): string[] {
  const values: string[] = [];
  const walker = referenceDocument(markdown).walker();
  for (let event = walker.next(); event !== null; event = walker.next()) {
    if (event.entering && event.node.type === 'code') values.push(event.node.literal ?? '');
  }
  return values;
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

describe('inline parser on the shared module finds the code spans of the commonmark.js reference (independent oracle; replaces the pre-track code-span oracle in MD-F)', () => {
  it('finds the same code span values in order on all 652 CommonMark spec examples, except #346 (URI autolink, outside the subset)', () => {
    const examples = allSpecExamples();
    expect(examples).toHaveLength(652);
    const failures = examples.flatMap((example) =>
      JSON.stringify(codeSpans(parseMarkdown(example.markdown)).map((code) => code.value)) ===
      JSON.stringify(referenceCodeValues(example.markdown))
        ? []
        : [example.number],
    );
    expect(failures).toEqual([346]);
    const autolink = examples.find((example) => example.number === 346)?.markdown ?? '';
    expect(
      ACCEPTED_DIFFERENCES.filter((difference) => difference.applies(autolink)).map(
        (difference) => difference.name,
      ),
    ).toContain('URI autolink');
    expect(codeSpans(parseMarkdown(autolink)).map((code) => code.value)).toEqual(['baz>']);
    expect(
      examples.filter((example) => codeSpans(parseMarkdown(example.markdown)).length > 0).length,
    ).toBeGreaterThanOrEqual(30);
  });

  it('finds the same code span values on generated backtick-heavy documents without table pipes', () => {
    let withCode = 0;
    let compared = 0;
    fc.assert(
      fc.property(
        backtickHeavy.map((text) => text.replace(/\|/g, 'a')),
        (text) => {
          const values = codeSpans(parseMarkdown(text)).map((code) => code.value);
          compared += 1;
          if (values.length > 0) withCode += 1;
          expect([text, values]).toEqual([text, referenceCodeValues(text)]);
        },
      ),
      runs(20261221, 1500),
    );
    expect(withCode / compared).toBeGreaterThan(0.2);
  });

  it('D-101 item 3: a code span never crosses a table header; cell code spans stay inside their cell', () => {
    for (const ending of ['\n', '\r\n', '\r']) {
      const text = `\`x\`${ending}${ending}> \`\`${ending}>|- ${ending}\`\``;
      expect(codeSpans(parseMarkdown(text))).toEqual([{ span: { start: 0, end: 3 }, value: 'x' }]);
    }
    const cells = '| `a|b` | `c` |\n|---|---|\n| `d` | e |';
    expect(codeSpans(parseMarkdown(cells))).toEqual([
      { span: { start: 2, end: 7 }, value: 'a|b' },
      { span: { start: 10, end: 13 }, value: 'c' },
      { span: { start: 28, end: 31 }, value: 'd' },
    ]);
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

describe('MD-F.3 generator reach (fc.statistics): backtick-heavy documents', () => {
  it('reaches code spans, multi-backtick spans, line endings inside code and unmatched runs', () => {
    const shares = reach(
      backtickHeavy.map((text) => text.replace(/\|/g, 'a')),
      (text) => {
        const codes = codeSpans(parseMarkdown(text));
        const labels = new Set<string>();
        for (const code of codes) {
          labels.add(
            text[code.span.start + 1] === '`' ? 'code span, 2+ backticks' : 'code span, 1 backtick',
          );
          if (/[\r\n]/.test(text.slice(code.span.start, code.span.end)))
            labels.add('line ending inside code');
        }
        if (codes.length === 0)
          labels.add(text.includes('`') ? 'backticks, no code span' : 'no backtick');
        return [...labels];
      },
      runs(20261221, 1500),
    );
    expect(share(shares, 'code span, 1 backtick')).toBeGreaterThan(5);
    expect(share(shares, 'code span, 2+ backticks')).toBeGreaterThan(8);
    expect(share(shares, 'line ending inside code')).toBeGreaterThan(3);
    expect(share(shares, 'backticks, no code span')).toBeGreaterThan(20);
  });
});
