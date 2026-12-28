import { describe, expect, it } from 'vitest';
import { parseMarkdown } from '../../src/markdown/markdown-parser.js';
import {
  ACCEPTED_DIFFERENCES,
  allSpecExamples,
  referenceShapeOf,
  shapeOf,
} from './support/commonmark-reference.js';
import { BLOCK_IN_SCOPE_DELTA } from './support/differential-block.js';
import { BASE_IN_SCOPE_PER_SECTION, CROSS_IN_SCOPE_DELTA } from './support/differential-config.js';
import { INLINE_IN_SCOPE_DELTA } from './support/differential-inline.js';
import { descendants } from './support/ast-walk.js';

const OUTSIDE = 'section outside the supported subset';

function inScopeSections(): Set<string> {
  const counts: Record<string, number> = { ...BASE_IN_SCOPE_PER_SECTION };
  for (const delta of [BLOCK_IN_SCOPE_DELTA, INLINE_IN_SCOPE_DELTA, CROSS_IN_SCOPE_DELTA]) {
    for (const [section, change] of Object.entries(delta)) {
      counts[section] = (counts[section] ?? 0) + change;
    }
  }
  return new Set(
    Object.entries(counts)
      .filter(([, count]) => count !== 0)
      .map(([section]) => section),
  );
}

interface SectionCensus {
  total: number;
  compared: number;
  excluded: Record<string, number>;
}

function census(): { sections: Record<string, SectionCensus>; mismatches: number[] } {
  const sections: Record<string, SectionCensus> = {};
  const mismatches: number[] = [];
  const scope = inScopeSections();
  for (const example of allSpecExamples()) {
    const entry = (sections[example.section] ??= { total: 0, compared: 0, excluded: {} });
    entry.total += 1;
    const reason = scope.has(example.section)
      ? (ACCEPTED_DIFFERENCES.find((difference) => difference.applies(example.markdown))?.name ??
        null)
      : OUTSIDE;
    if (reason !== null) {
      entry.excluded[reason] = (entry.excluded[reason] ?? 0) + 1;
      continue;
    }
    entry.compared += 1;
    if (
      JSON.stringify(shapeOf(parseMarkdown(example.markdown))) !==
      JSON.stringify(referenceShapeOf(example.markdown))
    ) {
      mismatches.push(example.number);
    }
  }
  return { sections, mismatches };
}

const EXPECTED_CENSUS: Record<string, SectionCensus> = {
  Tabs: { total: 11, compared: 11, excluded: {} },
  'Backslash escapes': {
    total: 13,
    compared: 10,
    excluded: {
      'entity or numeric character reference': 1,
      'URI autolink': 1,
      'link reference definition': 1,
    },
  },
  'Entity and numeric character references': {
    total: 17,
    compared: 0,
    excluded: { [OUTSIDE]: 17 },
  },
  Precedence: { total: 1, compared: 1, excluded: {} },
  'Thematic breaks': { total: 19, compared: 19, excluded: {} },
  'ATX headings': { total: 18, compared: 18, excluded: {} },
  'Setext headings': { total: 27, compared: 27, excluded: {} },
  'Indented code blocks': { total: 12, compared: 12, excluded: {} },
  'Fenced code blocks': { total: 29, compared: 29, excluded: {} },
  'HTML blocks': { total: 44, compared: 44, excluded: {} },
  'Link reference definitions': { total: 27, compared: 0, excluded: { [OUTSIDE]: 27 } },
  Paragraphs: { total: 8, compared: 8, excluded: {} },
  'Blank lines': { total: 1, compared: 1, excluded: {} },
  'Block quotes': { total: 25, compared: 25, excluded: {} },
  'List items': { total: 48, compared: 48, excluded: {} },
  Lists: { total: 26, compared: 25, excluded: { 'link reference definition': 1 } },
  Inlines: { total: 1, compared: 1, excluded: {} },
  'Code spans': { total: 22, compared: 20, excluded: { 'URI autolink': 2 } },
  'Emphasis and strong emphasis': { total: 132, compared: 130, excluded: { 'URI autolink': 2 } },
  Links: {
    total: 90,
    compared: 45,
    excluded: {
      'entity or numeric character reference': 2,
      'URI autolink': 1,
      'link reference definition': 42,
    },
  },
  Images: { total: 22, compared: 8, excluded: { 'link reference definition': 14 } },
  Autolinks: { total: 19, compared: 0, excluded: { [OUTSIDE]: 19 } },
  'Raw HTML': { total: 20, compared: 19, excluded: { 'entity or numeric character reference': 1 } },
  'Hard line breaks': { total: 15, compared: 15, excluded: {} },
  'Soft line breaks': { total: 2, compared: 2, excluded: {} },
  'Textual content': { total: 3, compared: 3, excluded: {} },
};

describe('MD-F.2 differential census: compared and excluded CommonMark 0.31.2 examples per section, with every exclusion reason (independent oracle: commonmark.js)', () => {
  it('accounts for all 652 examples; every compared example matches the reference', () => {
    const { sections, mismatches } = census();
    expect(mismatches).toEqual([]);
    expect(Object.values(sections).reduce((sum, entry) => sum + entry.total, 0)).toBe(652);
    expect(sections).toEqual(EXPECTED_CENSUS);
    expect(Object.values(sections).reduce((sum, entry) => sum + entry.compared, 0)).toBe(521);
  });
});

function taskFacts(source: string): Array<[boolean | null, number | null, string]> {
  return descendants(parseMarkdown(source).children).flatMap((node) =>
    node.type === 'listItem'
      ? [
          [
            node.task?.checked ?? null,
            node.task?.span.start ?? null,
            node.children[0]?.type === 'paragraph'
              ? node.children[0].children
                  .map((child) => ('value' in child ? child.value : ''))
                  .join('')
              : '',
          ],
        ]
      : [],
  );
}

describe('MD-F.2 vendored GFM 0.29 «Task list items (extension)» examples 279–280 (independent oracle: the GFM spec HTML)', () => {
  it('GFM #279: an unchecked and a checked task item', () => {
    expect(taskFacts('- [ ] foo\n- [x] bar\n')).toEqual([
      [false, 2, 'foo'],
      [true, 12, 'bar'],
    ]);
  });

  it('GFM #280: nested task items keep their own state', () => {
    expect(taskFacts('- [x] foo\n  - [ ] bar\n  - [x] baz\n- [ ] bim\n')).toEqual([
      [true, 2, 'foo'],
      [false, 14, 'bar'],
      [true, 26, 'baz'],
      [false, 36, 'bim'],
    ]);
  });
});
