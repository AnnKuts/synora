import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BlockNode } from '../../src/markdown/ast.js';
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
