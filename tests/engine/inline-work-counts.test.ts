import { afterEach, describe, expect, it, vi } from 'vitest';
import type { InlineNode, ParagraphNode } from '../../src/markdown/ast.js';
import { HTML_INLINE } from '../../src/markdown/html.js';
import { parseNote } from '../../src/knowledge/knowledge-parser.js';
import { EmphasisResolver, ScanSource, TextMerger } from '../../src/markdown/inline-parser.js';
import { parseMarkdown } from '../../src/markdown/markdown-parser.js';
import type { WikiLinkCharacter, WikiLinkRange } from '../../src/markdown/wiki-link-syntax.js';
import { referenceShapeOf, shapeOf } from '../markdown/support/commonmark-reference.js';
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

describe('MD-F.4 wiki-link range work at four sizes: findWikiLinkRanges reads grow at most 2.05× per doubling and stay ≤ 4 per character', () => {
  for (const [name, make] of WIKI_PATTERNS) {
    it(`${name} at N = 2,000 / 4,000 / 8,000 / 16,000`, () => {
      const sizes = [2000, 4000, 8000, 16000];
      const reads = sizes.map((n) => recognizerReads(make(n)));
      console.log(`wiki-link ranges ${name}: ${sizes.map((n, i) => `${n}:${reads[i]}`).join(' ')}`);
      for (const [index, n] of sizes.entries()) {
        expect(reads[index]).toBeGreaterThan(0);
        expect(reads[index]).toBeLessThanOrEqual(4 * make(n).length);
        if (index > 0) {
          expect((reads[index] as number) / (reads[index - 1] as number)).toBeLessThanOrEqual(2.05);
        }
      }
    });
  }
});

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

interface EmphasisWork {
  searchSteps: number;
  removals: number;
  wraps: number;
  total: number;
  budgetExceeded: boolean;
}

class WorkBudgetExceeded extends Error {}

type Method = (...args: never[]) => unknown;

function countCalls<T extends object>(
  prototype: T,
  names: readonly string[],
  budget: number,
  run: () => void,
): { counts: Record<string, number>; budgetExceeded: boolean } {
  const counts: Record<string, number> = Object.fromEntries(names.map((name) => [name, 0]));
  const target = prototype as unknown as Record<string, Method>;
  const originals = names.map((name) => target[name] as Method);
  let total = 0;
  names.forEach((name, index) => {
    const original = originals[index] as Method;
    target[name] = function (this: unknown, ...args: never[]): unknown {
      counts[name] = (counts[name] ?? 0) + 1;
      total += 1;
      if (total > budget) {
        throw new WorkBudgetExceeded(`work budget of ${budget} calls exceeded in ${name}`);
      }
      return original.apply(this, args);
    } as Method;
  });
  let budgetExceeded = false;
  try {
    run();
  } catch (error) {
    if (!(error instanceof WorkBudgetExceeded)) throw error;
    budgetExceeded = true;
  } finally {
    names.forEach((name, index) => {
      target[name] = originals[index] as Method;
    });
  }
  return { counts, budgetExceeded };
}

function emphasisWork(source: string, budget = 8 * source.length + 64): EmphasisWork {
  const { counts, budgetExceeded } = countCalls(
    EmphasisResolver.prototype,
    ['isOpenerFor', 'removeDelimiter', 'wrap'],
    budget,
    () => {
      parseMarkdown(source);
    },
  );
  const searchSteps = counts['isOpenerFor'] ?? 0;
  const removals = counts['removeDelimiter'] ?? 0;
  const wraps = counts['wrap'] ?? 0;
  return { searchSteps, removals, wraps, total: searchSteps + removals + wraps, budgetExceeded };
}

function formattingDepth(nodes: readonly InlineNode[]): number {
  let depth = 0;
  const pending: Array<[InlineNode, number]> = nodes.map((node) => [node, 1]);
  for (let entry = pending.pop(); entry !== undefined; entry = pending.pop()) {
    const [node, level] = entry;
    if (
      node.type === 'emphasis' ||
      node.type === 'strong' ||
      node.type === 'strikethrough' ||
      node.type === 'highlight'
    ) {
      depth = Math.max(depth, level);
      for (const child of node.children) pending.push([child, level + 1]);
    }
  }
  return depth;
}

const EMPHASIS_PATTERNS: Array<[string, (n: number) => string]> = [
  ['nested "*a " × N + "b" + " a*" × N', (n) => `${'*a '.repeat(n)}b${' a*'.repeat(n)}`],
  ['"*" × N + "a" + "*" × N', (n) => `${'*'.repeat(n)}a${'*'.repeat(n)}`],
  ['alternating "a" + "*_" × N + "a"', (n) => `a${'*_'.repeat(n)}a`],
  ['mismatched openers and closers "*a_ " × N', (n) => '*a_ '.repeat(n)],
  ['openers only "_a " × N', (n) => '_a '.repeat(n)],
  ['closers only "a_ " × N', (n) => 'a_ '.repeat(n)],
  ['rule of three "a**b" + "c* " × N', (n) => `a**b${'c* '.repeat(n)}`],
  ['"~~a ==b " × N + "c== d~~" × N', (n) => `${'~~a ==b '.repeat(n)}${'c== d~~ '.repeat(n)}`],
  ['link openers and closers "[ a_" × N', (n) => '[ a_'.repeat(n)],
  ['longer tilde and equals runs "~~~a~~~ ===b=== " × N', (n) => '~~~a~~~ ===b=== '.repeat(n)],
  ['single tilde and equals "~a~ =b= " × N', (n) => '~a~ =b= '.repeat(n)],
];

describe('MD-01b.5 emphasis work counts: opener searches, delimiter removals and wraps stay linear (openers_bottom)', () => {
  for (const [name, make] of EMPHASIS_PATTERNS) {
    it(`keeps emphasis work linear for ${name} at N = 1,000, 4,000 and 16,000`, () => {
      const counts = [1000, 4000, 16000].map((n) => {
        const work = emphasisWork(make(n));
        return { n, work: work.total, budgetExceeded: work.budgetExceeded, length: make(n).length };
      });
      for (const count of counts) {
        expect([
          name,
          count.n,
          'work budget of 8·len calls exceeded',
          count.budgetExceeded,
        ]).toEqual([name, count.n, 'work budget of 8·len calls exceeded', false]);
        expect(count.work).toBeLessThanOrEqual(4 * count.length);
      }
      for (let index = 1; index < counts.length; index++) {
        const ratio = (counts[index]!.work + 1) / (counts[index - 1]!.work + 1);
        expect([name, index, ratio <= 4.5]).toEqual([name, index, true]);
      }
    });
  }

  it('matches commonmark.js on every pattern at N = 60 (structure of the inputs whose work is counted)', () => {
    for (const [, make] of EMPHASIS_PATTERNS.filter(([name]) => !/[~=]/.test(name))) {
      const source = make(60);
      expect(shapeOf(parseMarkdown(source))).toEqual(referenceShapeOf(source));
    }
  });

  it('counts the search steps of a closer that walks back to its opener (positive control for the spies)', () => {
    const work = emphasisWork(`*a${' a'.repeat(10)} b*`);
    expect(work).toEqual({
      searchSteps: 1,
      removals: 2,
      wraps: 1,
      total: 4,
      budgetExceeded: false,
    });
    const walk = emphasisWork(`_a ${'*b '.repeat(50)}c_`);
    expect(walk.searchSteps).toBe(51);
  });

  it('stops a run that exceeds the work budget and reports it (positive control for the budget)', () => {
    const source = `_a ${'*b '.repeat(50)}c_`;
    expect(emphasisWork(source, 10)).toMatchObject({ budgetExceeded: true, total: 11 });
  });
});

describe('MD-01b.5 pathological delimiter inputs: valid trees', () => {
  it('nests 10,000 emphasis levels for "*a " × 10,000 + "b" + " a*" × 10,000 with valid spans', () => {
    const n = 10_000;
    const source = `${'*a '.repeat(n)}b${' a*'.repeat(n)}`;
    const document = parseMarkdown(source);
    const children = (document.children[0] as ParagraphNode).children;
    expect(children).toHaveLength(1);
    expect(children[0]?.span).toEqual({ start: 0, end: source.length });
    expect(formattingDepth(children)).toBe(n);
    expect(spanViolations(source, document, document.span)).toEqual([]);
  });

  it('nests 5,000 strong levels for "*" × 10,000 + "a" + "*" × 10,000 with valid spans', () => {
    const source = `${'*'.repeat(10_000)}a${'*'.repeat(10_000)}`;
    const document = parseMarkdown(source);
    const children = (document.children[0] as ParagraphNode).children;
    expect(children.map((node) => node.type)).toEqual(['strong']);
    expect(formattingDepth(children)).toBe(5000);
    expect(spanViolations(source, document, document.span)).toEqual([]);
  });

  for (const source of [
    `${'*'.repeat(100_000)}a`,
    `a${'*'.repeat(100_000)}`,
    `a ${'_'.repeat(100_000)} b`,
  ]) {
    it(`keeps a 100,000-character unmatched run as one text node (${JSON.stringify(source.slice(0, 3))}…)`, () => {
      const document = parseMarkdown(source);
      expect(document.children).toEqual([
        {
          type: 'paragraph',
          span: { start: 0, end: source.length },
          children: [{ type: 'text', value: source, span: { start: 0, end: source.length } }],
        },
      ]);
      expect(emphasisWork(source).total).toBeLessThanOrEqual(2);
    });
  }

  it('parses alternating "*_" × 50,000 into a valid tree that matches commonmark.js at N = 500', () => {
    const source = `a${'*_'.repeat(50_000)}a`;
    const document = parseMarkdown(source);
    expect(spanViolations(source, document, document.span)).toEqual([]);
    const small = `a${'*_'.repeat(500)}a`;
    expect(shapeOf(parseMarkdown(small))).toEqual(referenceShapeOf(small));
  });
});

interface RangeWork {
  resolves: number;
  mergerPushes: number;
  budgetExceeded: boolean;
}

function rangeWork(source: string): RangeWork {
  const budget = 16 * source.length + 64;
  let resolves = 0;
  let mergerPushes = 0;
  let budgetExceeded = false;
  const pushes = countCalls(TextMerger.prototype, ['push'], budget, () => {
    const resolved = countCalls(EmphasisResolver.prototype, ['resolve'], budget, () => {
      parseMarkdown(source);
    });
    resolves = resolved.counts['resolve'] ?? 0;
    budgetExceeded ||= resolved.budgetExceeded;
  });
  mergerPushes = pushes.counts['push'] ?? 0;
  budgetExceeded ||= pushes.budgetExceeded;
  return { resolves, mergerPushes, budgetExceeded };
}

function nestedImages(n: number): string {
  return `${'![*a* '.repeat(n)}b${'](x)'.repeat(n)}`;
}

describe('MD-01b.8 (scope 6c) link and image ranges with delimiters: resolver constructions and merger pushes stay linear', () => {
  const RANGE_PATTERNS: Array<[string, (n: number) => string, (n: number) => number]> = [
    ['"[*a*](b)" × N', (n) => '[*a*](b)'.repeat(n), (n) => n],
    ['nested "![*a* " × N + "b" + "](x)" × N', nestedImages, (n) => n + 1],
  ];

  for (const [name, make, ranges] of RANGE_PATTERNS) {
    it(`constructs one resolver per range with delimiters and keeps merger pushes linear for ${name} at N = 2,000 and 8,000`, () => {
      const counts = [2000, 8000].map((n) => ({
        n,
        length: make(n).length,
        ...rangeWork(make(n)),
      }));
      for (const count of counts) {
        expect([
          name,
          count.n,
          'work budget of 16·len calls exceeded',
          count.budgetExceeded,
        ]).toEqual([name, count.n, 'work budget of 16·len calls exceeded', false]);
        expect(count.resolves).toBeLessThanOrEqual(ranges(count.n));
        expect(count.mergerPushes).toBeLessThanOrEqual(2 * count.length);
      }
      const [small, large] = counts as [(typeof counts)[0], (typeof counts)[0]];
      expect(large.mergerPushes / small.mergerPushes).toBeLessThanOrEqual(4.5);
      expect(large.resolves / small.resolves).toBeLessThanOrEqual(4.5);
    });
  }

  it('builds the expected trees for both patterns at N = 3', () => {
    const links = (parseMarkdown('[*a*](b)'.repeat(3)).children[0] as ParagraphNode).children;
    expect(links.map((node) => node.type)).toEqual(['link', 'link', 'link']);
    for (const link of links) {
      expect(link.type === 'link' && link.children.map((child) => child.type)).toEqual([
        'emphasis',
      ]);
    }
    const images = (parseMarkdown(nestedImages(3)).children[0] as ParagraphNode).children;
    expect(images.map((node) => node.type)).toEqual(['image']);
    let depth = 0;
    for (let node = images[0]; node?.type === 'image'; node = node.children.at(-1)) {
      expect(node.children.map((child) => child.type).slice(0, 2)).toEqual(['emphasis', 'text']);
      depth += 1;
    }
    expect(depth).toBe(3);
  });
});

describe('MD-01b.8 (scope 6d) 10,000-level nesting through parseNote and the wiki-link collector', () => {
  for (const [name, open, close] of [
    ['emphasis', '*a ', ' a*'],
    ['strong', '**a ', ' a**'],
    ['strikethrough and highlight', '~~a ==b ', ' c== d~~'],
  ] as const) {
    it(`keeps the single occurrence of a wiki link inside 10,000 nested ${name} levels`, () => {
      const prefix = open.repeat(10_000);
      const content = `${prefix}[[Deep|label]]${close.repeat(10_000)}`;
      const note = parseNote({ relativePath: 'N.md', fileName: 'N.md', content });
      expect(note.wikiLinks).toEqual([
        {
          source: 'N.md',
          raw: '[[Deep|label]]',
          target: 'Deep',
          heading: null,
          label: 'label',
          span: { start: prefix.length, end: prefix.length + 14 },
        },
      ]);
    });
  }
});

interface LinkScanWork {
  reads: number;
  budgetExceeded: boolean;
}

function linkScanWork(source: string, budget = 16 * source.length + 64): LinkScanWork {
  const { counts, budgetExceeded } = countCalls(ScanSource.prototype, ['read'], budget, () => {
    parseMarkdown(source);
  });
  return { reads: counts['read'] ?? 0, budgetExceeded };
}

const LINK_SCAN_CONSTANT = 3;

const DESTINATION_PATTERNS: Array<[string, (n: number) => string]> = [
  ['"[a](b" × N', (n) => '[a](b'.repeat(n)],
  ['"[" × N + "](" × N', (n) => `${'['.repeat(n)}${']('.repeat(n)}`],
  ['"![[](" × N', (n) => '![[]('.repeat(n)],
  ['"[a](<b" × N', (n) => '[a](<b'.repeat(n)],
  ['"[a](b \\"t" × N', (n) => '[a](b "t'.repeat(n)],
  ['"[a](" + "(" × N', (n) => `[a](${'('.repeat(n)}`],
];

describe('MD-DF01.1 link-destination and link-title scans: characters inspected stay within 3·len and grow at most 2.2× per doubling at the measured sizes (proven bound 9n+8b in the handoff, DF-MD01a-1)', () => {
  for (const [name, make] of DESTINATION_PATTERNS) {
    it(`keeps ScanSource reads within 3·len for ${name} at N = 1,000, 2,000, 4,000 and 8,000`, () => {
      const counts = [1000, 2000, 4000, 8000].map((n) => ({
        n,
        length: make(n).length,
        ...linkScanWork(make(n)),
      }));
      for (const count of counts) {
        expect([
          name,
          count.n,
          'work budget of 16·len reads exceeded',
          count.budgetExceeded,
        ]).toEqual([name, count.n, 'work budget of 16·len reads exceeded', false]);
        expect(count.reads).toBeGreaterThan(0);
        expect([name, count.n, count.reads <= LINK_SCAN_CONSTANT * count.length]).toEqual([
          name,
          count.n,
          true,
        ]);
      }
      for (let index = 1; index < counts.length; index++) {
        const previous = counts[index - 1] as LinkScanWork;
        const current = counts[index] as LinkScanWork;
        expect(current.reads / previous.reads).toBeLessThanOrEqual(2.2);
      }
      const largest = counts[3] as (typeof counts)[0];
      expect(largest.reads).toBeLessThanOrEqual(LINK_SCAN_CONSTANT * largest.length);
    });
  }

  it('counts every character of a long destination and title (positive control for the counter)', () => {
    const destination = 'b'.repeat(1000);
    const title = 't'.repeat(1000);
    const source = `[a](${destination} "${title}")`;

    const work = linkScanWork(source);

    expect(work.reads).toBeGreaterThanOrEqual(destination.length + title.length);
    expect(work.reads).toBeLessThanOrEqual(LINK_SCAN_CONSTANT * source.length);
    expect(linkScanWork('[a] (b) [c]').reads).toBe(0);
  });

  it('keeps the parser under a 16·len budget at N = 200 and stops a quadratic rescan of the same input over it (budget control, both directions)', () => {
    const source = '[a](b'.repeat(200);
    const budget = 16 * source.length;

    const linear = linkScanWork(source, budget);
    const quadratic = countCalls(ScanSource.prototype, ['read'], budget, () => {
      const scanned = new ScanSource(source);
      for (let from = 0; from < source.length; from++) {
        if (scanned.read(from) !== '(') continue;
        for (let position = from + 1; position < source.length; position++) {
          scanned.read(position);
        }
      }
    });

    expect(linear).toEqual({ reads: 6 * 200, budgetExceeded: false });
    expect(quadratic.budgetExceeded).toBe(true);
    expect(quadratic.counts['read']).toBe(budget + 1);
  });
});

describe('MD-DF01.4 commonmark.js pathological "unclosed links A" and "unclosed links B" at 30,000 repetitions', () => {
  for (const [name, unit] of [
    ['A', '[a](<b'],
    ['B', '[a](b'],
  ] as const) {
    it(`parses "unclosed links ${name}" ("${unit}" × 30,000) into one text node with bounded link-scan work`, () => {
      const source = unit.repeat(30_000);

      const work = linkScanWork(source);
      const document = parseMarkdown(source);

      expect(document.children).toEqual([
        {
          type: 'paragraph',
          span: { start: 0, end: source.length },
          children: [{ type: 'text', value: source, span: { start: 0, end: source.length } }],
        },
      ]);
      expect(spanViolations(source, document, document.span)).toEqual([]);
      const reference = unit.repeat(3_000);
      expect(shapeOf(parseMarkdown(reference))).toEqual(referenceShapeOf(reference));
      expect(work.budgetExceeded).toBe(false);
      expect(work.reads).toBeLessThanOrEqual(LINK_SCAN_CONSTANT * source.length);
    });
  }
});

const TABLE_CELL_DESTINATION_PATTERNS: Array<[string, (n: number) => string]> = [
  ['"[a](b(c)" × N in one cell', (n) => `| h |\n| - |\n| ${'[a](b(c)'.repeat(n)} |`],
  ['"[a](" + "(" × N in one cell', (n) => `| h |\n| - |\n| [a](${'('.repeat(n)} |`],
  ['"[a](b(c)d) " × N over N rows', (n) => `| h |\n| - |\n${'| [a](b(c)d) |\n'.repeat(n)}`],
];

describe('CP2 §2.6 link-destination scans inside table cells keep the MD-DF01 read bound (merged tree)', () => {
  for (const [name, make] of TABLE_CELL_DESTINATION_PATTERNS) {
    it(`keeps ScanSource reads within 3·len for ${name} at N = 1,000, 2,000, 4,000 and 8,000`, () => {
      const counts = [1000, 2000, 4000, 8000].map((n) => ({
        n,
        length: make(n).length,
        ...linkScanWork(make(n)),
      }));
      for (const count of counts) {
        expect([
          name,
          count.n,
          'work budget of 16·len reads exceeded',
          count.budgetExceeded,
        ]).toEqual([name, count.n, 'work budget of 16·len reads exceeded', false]);
        expect(count.reads).toBeGreaterThan(0);
        expect([name, count.n, count.reads <= LINK_SCAN_CONSTANT * count.length]).toEqual([
          name,
          count.n,
          true,
        ]);
      }
      for (let index = 1; index < counts.length; index++) {
        const previous = counts[index - 1] as LinkScanWork;
        const current = counts[index] as LinkScanWork;
        expect(current.reads / previous.reads).toBeLessThanOrEqual(2.2);
      }
      const largest = counts[3] as (typeof counts)[0];
      expect(largest.reads).toBeLessThanOrEqual(LINK_SCAN_CONSTANT * largest.length);
    });
  }
});
