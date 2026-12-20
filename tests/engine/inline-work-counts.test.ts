import { afterEach, describe, expect, it, vi } from 'vitest';
import type { InlineNode, ParagraphNode } from '../../src/markdown/ast.js';
import { HTML_INLINE } from '../../src/markdown/html.js';
import { parseMarkdown } from '../../src/markdown/markdown-parser.js';
import type { WikiLinkCharacter, WikiLinkRange } from '../../src/markdown/wiki-link-syntax.js';
import { spanViolations } from '../markdown/support/spans.js';

const work = vi.hoisted(() => ({
  calls: 0,
  runCharacters: 0,
  reads: 0,
  countEntries: false,
  entryReads: 0,
}));

function countEntryReads(run: WikiLinkCharacter[]): void {
  for (let index = 0; index < run.length; index++) {
    run[index] = new Proxy(run[index] as WikiLinkCharacter, {
      get(target, property, receiver) {
        work.entryReads += 1;
        return Reflect.get(target, property, receiver);
      },
    });
  }
}

function countingRun(run: readonly WikiLinkCharacter[]): readonly WikiLinkCharacter[] {
  return new Proxy(run, {
    get(target, property, receiver) {
      if (typeof property === 'string' && /^\d+$/.test(property)) {
        work.reads += 1;
      }
      return Reflect.get(target, property, receiver);
    },
  });
}

vi.mock('../../src/markdown/wiki-link-syntax.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/markdown/wiki-link-syntax.js')>();
  return {
    ...actual,
    findWikiLinkRanges: (run: readonly WikiLinkCharacter[]): WikiLinkRange[] => {
      work.calls += 1;
      work.runCharacters += run.length;
      const ranges = actual.findWikiLinkRanges(countingRun(run));
      if (work.countEntries) {
        countEntryReads(run as WikiLinkCharacter[]);
      }
      return ranges;
    },
  };
});

const { findWikiLinkRanges: realFindWikiLinkRanges } = await vi.importActual<
  typeof import('../../src/markdown/wiki-link-syntax.js')
>('../../src/markdown/wiki-link-syntax.js');

afterEach(() => {
  vi.restoreAllMocks();
});

function resetWork(): void {
  work.calls = 0;
  work.runCharacters = 0;
  work.reads = 0;
  work.entryReads = 0;
}

function characters(source: string): WikiLinkCharacter[] {
  return Array.from({ length: source.length }, (_, index) => ({
    char: source[index] as string,
    escaped: false,
  }));
}

function recognizerReads(source: string): number {
  resetWork();
  realFindWikiLinkRanges(countingRun(characters(source)));
  return work.reads;
}

function emissionWork(source: string): { calls: number; runCharacters: number; reads: number } {
  resetWork();
  parseMarkdown(source);
  return { calls: work.calls, runCharacters: work.runCharacters, reads: work.reads };
}

const WIKI_PATTERNS: Array<[string, (n: number) => string]> = [
  ['"[[a" × N + "]]"', (n) => `${'[[a'.repeat(n)}]]`],
  ['"[[" × N', (n) => '[['.repeat(n)],
  ['"]]" × N', (n) => ']]'.repeat(n)],
  ['"[[a]b]]" × N', (n) => '[[a]b]]'.repeat(n)],
];

describe('MD-01a.7 wiki-link recognizer and wikiLink emission work counts (CP1 review F4)', () => {
  for (const [name, make] of WIKI_PATTERNS) {
    it(`reads each run character a bounded number of times in findWikiLinkRanges for ${name} at N = 2,000 and 8,000`, () => {
      const small = recognizerReads(make(2000));
      const large = recognizerReads(make(8000));

      expect(small).toBeGreaterThan(0);
      expect(large / small).toBeLessThanOrEqual(4.5);
      expect(large).toBeLessThanOrEqual(4 * make(8000).length);
    });

    it(`hands every character to the recognizer once per inline range when the parser emits wikiLink nodes for ${name}`, () => {
      const small = emissionWork(make(2000));
      const large = emissionWork(make(8000));

      expect([small.calls, large.calls]).toEqual([1, 1]);
      expect(large.runCharacters).toBe(make(8000).length);
      expect(small.runCharacters).toBe(make(2000).length);
      expect(large.reads / small.reads).toBeLessThanOrEqual(4.5);
      expect(large.reads).toBeLessThanOrEqual(4 * make(8000).length);
    });
  }

  it('emits one wikiLink per accepted range and none for rejected candidates', () => {
    const accepted = (parseMarkdown(`${'[[a'.repeat(50)}]]`).children[0] as ParagraphNode).children;
    const rejected = (parseMarkdown('[[a]b]]'.repeat(50)).children[0] as ParagraphNode).children;

    expect(accepted.filter((node) => node.type === 'wikiLink')).toHaveLength(1);
    expect(rejected.map((node) => node.type)).toEqual(['text']);
  });
});

interface EmissionCount {
  children: InlineNode[];
  pieces: number;
  entryReads: number;
  copiedCharacters: number;
}

function countEmission(source: string): EmissionCount {
  resetWork();
  const slice = String.prototype.slice;
  let copiedCharacters = 0;
  String.prototype.slice = function (this: string, start?: number, end?: number): string {
    const result = slice.call(this, start, end);
    copiedCharacters += result.length;
    return result;
  };
  work.countEntries = true;
  let children: InlineNode[];
  try {
    children = (parseMarkdown(source).children[0] as ParagraphNode).children;
  } finally {
    String.prototype.slice = slice;
    work.countEntries = false;
  }
  let pieces = 0;
  for (const node of children) {
    if (node.type === 'text' || node.type === 'escape') {
      pieces += 1;
    } else if (node.type === 'wikiLink') {
      pieces += node.children.length;
    }
  }
  return { children, pieces, entryReads: work.entryReads, copiedCharacters };
}

function acceptedRanges(n: number): InlineNode[] {
  const expected: InlineNode[] = [];
  for (let index = 0; index < n; index++) {
    const start = 6 * index;
    expected.push({
      type: 'wikiLink',
      span: { start, end: start + 5 },
      children: [{ type: 'text', value: 'a', span: { start: start + 2, end: start + 3 } }],
    });
    if (index < n - 1) {
      expected.push({ type: 'text', value: ' ', span: { start: start + 5, end: start + 6 } });
    }
  }
  return expected;
}

describe('MD-01a-r.1 wikiLink emission work for many accepted ranges in one run (review F2)', () => {
  it('emits N wikiLink nodes for "[[a]] " × N and keeps pieces, character-entry reads and copied characters linear at N = 2,000 and 8,000', () => {
    const counts = [2000, 8000].map((n) => {
      const source = '[[a]] '.repeat(n);
      const count = countEmission(source);
      expect(count.children).toEqual(acceptedRanges(n));
      expect(count.children.filter((node) => node.type === 'wikiLink')).toHaveLength(n);
      expect(count.pieces).toBe(2 * n - 1);
      expect(count.entryReads).toBeLessThanOrEqual(3 * source.length);
      expect(count.copiedCharacters).toBeLessThanOrEqual(3 * source.length);
      return {
        emission: count.pieces + count.entryReads + count.copiedCharacters,
        length: source.length,
      };
    });
    const [small, large] = counts as [(typeof counts)[0], (typeof counts)[0]];

    expect(large.emission / small.emission).toBeLessThanOrEqual(4.5);
    expect(large.emission).toBeLessThanOrEqual(8 * large.length);
  });
});

describe('MD-01a.4 100,000 repeated "![", "[[", "](": valid trees and bounded work', () => {
  for (const unit of ['![', '[[', '](']) {
    it(`parses "${unit}" × 100,000 into one text node with valid spans and linear recognizer work`, () => {
      const source = unit.repeat(100_000);

      const document = parseMarkdown(source);

      expect(document.children).toEqual([
        {
          type: 'paragraph',
          span: { start: 0, end: source.length },
          children: [{ type: 'text', value: source, span: { start: 0, end: source.length } }],
        },
      ]);
      expect(spanViolations(source, document, document.span)).toEqual([]);

      const small = emissionWork(unit.repeat(25_000));
      const large = emissionWork(source);
      expect(large.runCharacters).toBe(source.length);
      expect(large.reads).toBeLessThanOrEqual(4 * source.length);
      expect(large.reads / small.reads).toBeLessThanOrEqual(4.5);
    });
  }
});

describe('MD-01a.6 raw-HTML terminator guard: HTML_INLINE executions per unit do not grow with N (D-081)', () => {
  function htmlExecutions(source: string): number {
    const exec = vi.spyOn(HTML_INLINE, 'exec');
    parseMarkdown(source);
    const count = exec.mock.calls.length;
    vi.restoreAllMocks();
    return count;
  }

  it('counts one execution per closed tag (positive control for the spy)', () => {
    expect(htmlExecutions(`p ${'<a> '.repeat(2000)}`)).toBe(2000);
  });

  for (const unit of ['<!-- ', '<? ', '<![CDATA[ ', '<a ']) {
    it(`runs HTML_INLINE the same bounded number of times for "p " + "${unit}" × 2,000 and × 8,000`, () => {
      const small = htmlExecutions(`p ${unit.repeat(2000)}`);
      const large = htmlExecutions(`p ${unit.repeat(8000)}`);

      expect(large).toBe(small);
      expect(large).toBeLessThanOrEqual(1);
    });
  }
});
