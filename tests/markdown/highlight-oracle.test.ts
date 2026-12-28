import { describe, expect, it } from 'vitest';
import { parseMarkdown } from '../../src/markdown/markdown-parser.js';
import {
  acceptedDifference,
  isInSupportedSubset,
  referenceShapeOf,
  shapeOf,
} from './support/commonmark-reference.js';
import { exactHighlightRuns } from './support/differential-inline.js';

const HIGHLIGHT = 'highlight delimiter pair';

function hasHighlight(source: string): boolean {
  return JSON.stringify(shapeOf(parseMarkdown(source))).includes('"highlight"');
}

describe('F-REL-1 highlight oracle: "==" runs measured with backslash escapes', () => {
  const outside: Array<[string, number, string]> = [
    [
      '\\===\\===',
      2,
      'escape, "==", escape, "==": two exact runs, highlight around the second escape',
    ],
    ['\\\\==a==', 2, '"\\\\" is an escaped backslash, so "==a==" is a plain pair'],
    ['a\\===b==', 2, '"\\=" is an escape and "==" after it is an exact run, closed by "=="'],
    ['==a==', 2, 'plain pair'],
  ];
  const inside: Array<[string, number, string]> = [
    ['\\==a==', 1, 'escape, then a single "=": only one exact run, no highlight'],
    ['==a\\==', 1, 'the closing "=" run is an escape plus a single "=": only one exact run'],
    ['a===b===', 0, 'runs of three never form a highlight'],
    ['\\=\\=a\\=\\=', 0, 'every "=" is escaped'],
  ];

  it.each(outside)('%j is outside the compared subset: %s', (source, runs) => {
    expect(exactHighlightRuns(source)).toBe(runs);
    expect(acceptedDifference(source)).toBe(HIGHLIGHT);
    expect(isInSupportedSubset(source)).toBe(false);
    expect(hasHighlight(source)).toBe(true);
    expect(JSON.stringify(referenceShapeOf(source))).not.toContain('"highlight"');
  });

  it.each(inside)('%j stays in the compared subset: %s', (source, runs) => {
    expect(exactHighlightRuns(source)).toBe(runs);
    expect(acceptedDifference(source)).toBeNull();
    expect(hasHighlight(source)).toBe(false);
    expect(shapeOf(parseMarkdown(source))).toEqual(referenceShapeOf(source));
  });

  it('keeps the parser contract for the failing input: escape, highlight containing an escape', () => {
    const [paragraph] = parseMarkdown('\\===\\===').children;
    expect(paragraph?.type).toBe('paragraph');
    const types =
      paragraph?.type === 'paragraph' ? paragraph.children.map((child) => child.type) : [];
    expect(types).toEqual(['escape', 'highlight']);
  });
});
