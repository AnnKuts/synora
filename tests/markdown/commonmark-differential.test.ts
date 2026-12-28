import { describe, expect, it } from 'vitest';
import { parseMarkdown } from '../../src/markdown/markdown-parser.js';
import {
  hasTabLinkDivergence,
  isInSupportedSubset,
  referenceShapeOf,
  shapeOf,
  specExamples,
} from './support/commonmark-reference.js';
import { BLOCK_IN_SCOPE_DELTA } from './support/differential-block.js';
import { BASE_IN_SCOPE_PER_SECTION, CROSS_IN_SCOPE_DELTA } from './support/differential-config.js';
import { INLINE_IN_SCOPE_DELTA } from './support/differential-inline.js';

function expectedInScope(): Record<string, number> {
  const counts: Record<string, number> = { ...BASE_IN_SCOPE_PER_SECTION };
  for (const delta of [BLOCK_IN_SCOPE_DELTA, INLINE_IN_SCOPE_DELTA, CROSS_IN_SCOPE_DELTA]) {
    for (const [section, change] of Object.entries(delta)) {
      counts[section] = (counts[section] ?? 0) + change;
    }
  }
  return Object.fromEntries(Object.entries(counts).filter(([, count]) => count !== 0));
}

const IN_SCOPE_PER_SECTION = expectedInScope();

const examples = specExamples(new Set(Object.keys(IN_SCOPE_PER_SECTION))).filter((example) =>
  isInSupportedSubset(example.markdown),
);

describe('AC-02.5: Markdown Parser vs commonmark.js 0.31.2 on the official spec examples of the supported subset', () => {
  it('selects the expected number of in-scope examples per spec section', () => {
    const counts: Record<string, number> = {};
    for (const example of examples) {
      counts[example.section] = (counts[example.section] ?? 0) + 1;
    }

    expect(counts).toEqual(IN_SCOPE_PER_SECTION);
  });

  for (const section of Object.keys(IN_SCOPE_PER_SECTION)) {
    it(`matches the reference block and inline structure for every in-scope example of "${section}"`, () => {
      const sectionExamples = examples.filter((example) => example.section === section);

      const mismatches = sectionExamples
        .filter(
          (example) =>
            JSON.stringify(shapeOf(parseMarkdown(example.markdown))) !==
            JSON.stringify(referenceShapeOf(example.markdown)),
        )
        .map((example) => example.number);

      expect(mismatches).toEqual([]);
    });
  }
});

describe('Markdown Parser vs commonmark.js 0.31.2 — tabs in inline links (known reference divergence)', () => {
  it('parses links with tabs like commonmark.js parses the same links with spaces, although commonmark.js rejects the tab form', () => {
    const sources = ['[x](\turl)', '[x](url\t"t")', '[x](\t<u v>\t)'];

    for (const source of sources) {
      const withSpaces = source.replace(/\t/g, ' ');

      expect(shapeOf(parseMarkdown(source))).toEqual(referenceShapeOf(withSpaces));
      expect(JSON.stringify(referenceShapeOf(source))).not.toContain('"link"');
    }
  });
});

describe('differential harness — exclusion of the commonmark.js tab-link divergence', () => {
  it('excludes only inputs where stock commonmark.js and the spec whitespace rule produce different trees', () => {
    const divergent = ['[x](\turl)', '[x](url\t"t")', '[x]([x]()\t)', '[x](\t)'];

    for (const source of divergent) {
      expect(hasTabLinkDivergence(source)).toBe(true);
      expect(isInSupportedSubset(source)).toBe(false);
    }
  });

  it('keeps documents with tabs outside link whitespace eligible, and they match commonmark.js', () => {
    const eligible = [
      '[x](url) ordinary\ttext',
      '[x](u\trl)',
      '- a\n\t- b [x](y)',
      '\tcode\n\n[x](y)',
    ];

    for (const source of eligible) {
      expect(hasTabLinkDivergence(source)).toBe(false);
      expect(isInSupportedSubset(source)).toBe(true);
      expect(shapeOf(parseMarkdown(source))).toEqual(referenceShapeOf(source));
    }
  });

  it('keeps ordinary links eligible, and they match commonmark.js', () => {
    for (const source of ['[x](url)', '[x](url "t")', '[x](<u v>)', '[x](\n  url\n)']) {
      expect(isInSupportedSubset(source)).toBe(true);
      expect(shapeOf(parseMarkdown(source))).toEqual(referenceShapeOf(source));
    }
  });
});
