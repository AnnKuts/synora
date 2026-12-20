import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BlockNode, CalloutNode, CodeBlockNode, ListNode } from '../../src/markdown/ast.js';
import { parseMarkdown } from '../../src/markdown/markdown-parser.js';

const THEMATIC_BREAK_SOURCE = String.raw`^(?:(?:\*[ \t]*){3,}|(?:_[ \t]*){3,}|(?:-[ \t]*){3,})$`;

afterEach(() => {
  vi.restoreAllMocks();
});

interface BreakWork {
  executions: number;
  scanned: number;
  depth: number;
  innermost: string | undefined;
}

function thematicBreakWork(depth: number, tail: number): BreakWork {
  const test = vi.spyOn(RegExp.prototype, 'test');
  const blocks = parseMarkdown(`${'- '.repeat(depth)}${'* '.repeat(tail)}`).children;
  const inputs = test.mock.calls
    .filter((_, index) => (test.mock.contexts[index] as RegExp).source === THEMATIC_BREAK_SOURCE)
    .map(([input]) => String(input));
  vi.restoreAllMocks();
  let inner: BlockNode | undefined = blocks[0];
  let levels = 0;
  while (inner?.type === 'list') {
    levels += 1;
    inner = inner.children[0]?.children[0];
  }
  return {
    executions: inputs.length,
    scanned: inputs.reduce((sum, input) => sum + input.length, 0),
    depth: levels,
    innermost: inner?.type,
  };
}

describe('thematic-break regex work does not grow with list nesting (MD-02a.8, MD-A survivors #295 … #542)', () => {
  it('runs the thematic-break pattern on the same characters for nesting depth 50 and 100, and linearly more for a longer tail', () => {
    const shallow = thematicBreakWork(50, 500);
    const deep = thematicBreakWork(100, 500);
    const longer = thematicBreakWork(100, 1000);

    expect([shallow.depth, shallow.innermost]).toEqual([50, 'thematicBreak']);
    expect([deep.depth, deep.innermost]).toEqual([100, 'thematicBreak']);
    expect([longer.depth, longer.innermost]).toEqual([100, 'thematicBreak']);
    expect(deep.executions).toBeGreaterThan(0);
    expect(deep).toEqual({ ...shallow, depth: 100 });
    expect(longer.executions).toBe(deep.executions);
    expect(longer.scanned).toBe(2 * deep.scanned);
  });
});

const TASK_MARKER_SOURCE = String.raw`^\[([ xX])\][ \t]`;
const CALLOUT_MARKER_SOURCE = String.raw`^\[!([^\]\s]+)\]([+-])?(?![^ \t])`;
const LINE_BREAK_SOURCE = String.raw`[\r\n]`;
const ESCAPED_PUNCTUATION_SOURCE = String.raw`\\([!-/:-@[-` + '`' + String.raw`{-~])`;

interface PatternWork {
  executions: number;
  scanned: number;
  advanced: number;
}

interface ParseWork {
  blocks: BlockNode[];
  patterns: Map<string, PatternWork>;
  builderPredicates: number;
  sliced: number;
}

function isBlockBuilder(value: unknown): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { kind?: unknown }).kind === 'string' &&
    typeof (value as { startLine?: unknown }).startLine === 'number'
  );
}

function parseWithCounters(source: string, patternSources: readonly string[]): ParseWork {
  const regexpExec = RegExp.prototype.exec;
  const arrayEvery = Array.prototype.every;
  const stringSlice = String.prototype.slice;
  const patterns = new Map<string, PatternWork>(
    patternSources.map((pattern) => [pattern, { executions: 0, scanned: 0, advanced: 0 }]),
  );
  let builderPredicates = 0;
  let sliced = 0;
  RegExp.prototype.exec = function (this: RegExp, input: string) {
    const work = patterns.get(this.source);
    const from = this.global || this.sticky ? this.lastIndex : 0;
    const match = regexpExec.call(this, input);
    if (work !== undefined) {
      work.executions += 1;
      work.scanned += input.length;
      work.advanced += (match === null ? input.length : match.index + match[0].length) - from;
    }
    return match;
  };
  Array.prototype.every = function <T>(
    this: T[],
    predicate: (value: T, index: number, array: T[]) => unknown,
    thisArg?: unknown,
  ): boolean {
    return arrayEvery.call(
      this,
      (value: T, index: number, array: T[]) => {
        if (isBlockBuilder(value)) builderPredicates += 1;
        return predicate.call(thisArg, value, index, array);
      },
      thisArg,
    );
  } as typeof Array.prototype.every;
  String.prototype.slice = function (this: string, start?: number, end?: number): string {
    const result = stringSlice.call(this, start, end);
    sliced += result.length;
    return result;
  };
  try {
    return { blocks: parseMarkdown(source).children, patterns, builderPredicates, sliced };
  } finally {
    RegExp.prototype.exec = regexpExec;
    Array.prototype.every = arrayEvery;
    String.prototype.slice = stringSlice;
  }
}

function patternWork(work: ParseWork, pattern: string): PatternWork {
  return work.patterns.get(pattern) as PatternWork;
}

const SIZES = [2000, 8000] as const;
const LINEAR_RATIO = 4.01;

describe('work of the MD-02a block attributes grows linearly with the input (MD-02a-r.4, review F6)', () => {
  it('isTight: the tightness predicates over block builders run 5 times per item for N items that each hold a nested list (≤ 0.5 per input character)', () => {
    const measured = SIZES.map((n) => {
      const source = '- a\n  - b\n'.repeat(n);
      const work = parseWithCounters(source, []);
      const [list] = work.blocks as [ListNode];
      const nested = list.children.map((item) => (item.children[1] as ListNode).tight);
      return { n, length: source.length, work, items: list.children.length, list, nested };
    });

    for (const { n, length, work, items, list, nested } of measured) {
      expect([items, list.tight, nested.length, nested.every(Boolean)]).toEqual([n, true, n, true]);
      expect(work.builderPredicates).toBe(5 * n);
      expect(work.builderPredicates).toBeLessThanOrEqual(0.5 * length);
    }
    const [small, large] = measured as [(typeof measured)[0], (typeof measured)[0]];
    expect(large.work.builderPredicates / small.work.builderPredicates).toBeLessThanOrEqual(
      LINEAR_RATIO,
    );
  });

  it('taskMarker: one task-marker match over at most 4 characters per item for N task items (≤ 0.5 per input character)', () => {
    const measured = SIZES.map((n) => {
      const source = '- [x] a\n'.repeat(n);
      const work = parseWithCounters(source, [TASK_MARKER_SOURCE]);
      const [list] = work.blocks as [ListNode];
      return { n, length: source.length, work, list };
    });

    for (const { n, length, work, list } of measured) {
      expect(list.children.length).toBe(n);
      expect(list.children.every((item) => item.task?.checked === true)).toBe(true);
      expect(patternWork(work, TASK_MARKER_SOURCE)).toEqual({
        executions: n,
        scanned: 4 * n,
        advanced: 4 * n,
      });
      expect(patternWork(work, TASK_MARKER_SOURCE).scanned).toBeLessThanOrEqual(0.5 * length);
    }
    const [small, large] = measured as [(typeof measured)[0], (typeof measured)[0]];
    expect(
      patternWork(large.work, TASK_MARKER_SOURCE).scanned /
        patternWork(small.work, TASK_MARKER_SOURCE).scanned,
    ).toBeLessThanOrEqual(LINEAR_RATIO);
  });

  it('calloutMarker: one line-break check over the quote prefix and one marker match over the first line per callout for N callouts; sliced characters stay ≤ 3 per input character', () => {
    const measured = SIZES.map((n) => {
      const source = '> [!note] T\n> b\n\n'.repeat(n);
      const work = parseWithCounters(source, [CALLOUT_MARKER_SOURCE, LINE_BREAK_SOURCE]);
      return { n, length: source.length, work };
    });

    for (const { n, length, work } of measured) {
      expect(work.blocks.length).toBe(n);
      expect(
        work.blocks.every(
          (block) =>
            block.type === 'callout' &&
            block.titleSpan !== null &&
            block.children.length === 1 &&
            block.children[0]?.type === 'paragraph',
        ),
      ).toBe(true);
      expect(patternWork(work, LINE_BREAK_SOURCE)).toEqual({
        executions: n,
        scanned: 2 * n,
        advanced: 2 * n,
      });
      expect(patternWork(work, CALLOUT_MARKER_SOURCE)).toEqual({
        executions: n,
        scanned: 9 * n,
        advanced: 7 * n,
      });
      expect(work.sliced).toBeLessThanOrEqual(3 * length);
    }
    const [small, large] = measured as [(typeof measured)[0], (typeof measured)[0]];
    expect(large.work.sliced / small.work.sliced).toBeLessThanOrEqual(LINEAR_RATIO);
  });

  it('calloutMarker: a first paragraph of N lines costs one marker match over the title line only, independent of N', () => {
    const measured = SIZES.map((n) => {
      const source = `> [!note] T\n${'> line\n'.repeat(n)}`;
      const work = parseWithCounters(source, [CALLOUT_MARKER_SOURCE, LINE_BREAK_SOURCE]);
      const [callout] = work.blocks as [CalloutNode];
      return { n, length: source.length, work, callout };
    });

    for (const { n, length, work, callout } of measured) {
      expect([callout.type, callout.titleSpan, callout.children.length]).toEqual([
        'callout',
        { start: 10, end: 11 },
        1,
      ]);
      expect(callout.children[0]?.span).toEqual({ start: 14, end: length - 1 });
      expect((callout.children[0] as { children: unknown[] }).children.length).toBe(2 * n - 1);
      expect(patternWork(work, LINE_BREAK_SOURCE)).toEqual({
        executions: 1,
        scanned: 2,
        advanced: 2,
      });
      expect(patternWork(work, CALLOUT_MARKER_SOURCE)).toEqual({
        executions: 1,
        scanned: 9,
        advanced: 7,
      });
      expect(work.sliced).toBeLessThanOrEqual(3 * length);
    }
    const [small, large] = measured as [(typeof measured)[0], (typeof measured)[0]];
    expect(large.work.sliced / small.work.sliced).toBeLessThanOrEqual(LINEAR_RATIO);
  });

  it('code info: unescaping an info string of N escapes advances the escape pattern once over the string (N + 1 executions, 2N characters)', () => {
    const measured = SIZES.map((n) => {
      const info = '\\*'.repeat(n);
      const work = parseWithCounters(`\`\`\`${info}\nx\n\`\`\``, [ESCAPED_PUNCTUATION_SOURCE]);
      const [code] = work.blocks as [CodeBlockNode];
      return { n, info, work, code };
    });

    for (const { n, info, work, code } of measured) {
      expect([code.type, code.info, code.value]).toEqual(['codeBlock', '*'.repeat(n), 'x\n']);
      expect(patternWork(work, ESCAPED_PUNCTUATION_SOURCE)).toEqual({
        executions: n + 1,
        scanned: (n + 1) * info.length,
        advanced: info.length,
      });
    }
    const [small, large] = measured as [(typeof measured)[0], (typeof measured)[0]];
    expect(
      patternWork(large.work, ESCAPED_PUNCTUATION_SOURCE).advanced /
        patternWork(small.work, ESCAPED_PUNCTUATION_SOURCE).advanced,
    ).toBeLessThanOrEqual(LINEAR_RATIO);
  });
});
