import { describe, expect, it } from 'vitest';
import { LineCursor } from '../../src/markdown/line-cursor.js';
import { parseMarkdown } from '../../src/markdown/markdown-parser.js';
import {
  CURSOR_CALLS_PER_LINE_CONSTANT,
  CURSOR_CALLS_PER_SOURCE_CHARACTER,
  CursorWorkBudgetError,
  installCursorWorkGuard,
  lineBudget,
  takeCursorWorkViolations,
} from './cursor-work-guard.js';

installCursorWorkGuard();

function spin(cursor: LineCursor, calls: number): void {
  for (let index = 0; index < calls; index++) {
    cursor.charAt(0);
  }
}

describe('cursor work guard (test infrastructure before CP2 Stryker)', () => {
  it('budgets each line by the source length: 32 calls per source character plus 256', () => {
    expect([CURSOR_CALLS_PER_SOURCE_CHARACTER, CURSOR_CALLS_PER_LINE_CONSTANT]).toEqual([32, 256]);
    expect(lineBudget(0)).toBe(288);
    expect(lineBudget(9)).toBe(576);
  });

  it('throws a named error at the first call over the budget and records it for the afterEach check', () => {
    const cursor = new LineCursor('abc');
    cursor.startLine(0, 3, 3);
    spin(cursor, lineBudget(3));
    let caught: unknown;
    try {
      cursor.charAt(0);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(CursorWorkBudgetError);
    expect(caught).toMatchObject({ calls: lineBudget(3) + 1, budget: lineBudget(3), lineStart: 0 });
    expect(takeCursorWorkViolations()).toEqual([
      `cursor work budget exceeded: ${lineBudget(3) + 1} LineCursor calls on the line at 0 of a 3-character source, budget ${lineBudget(3)}`,
    ]);
  });

  it('records a violation even when the caller swallows the error, so the test still fails in afterEach', () => {
    const cursor = new LineCursor('a');
    cursor.startLine(0, 1, 1);
    try {
      spin(cursor, lineBudget(1) + 1);
    } catch {
      /* swallowed on purpose */
    }
    expect(takeCursorWorkViolations()).toHaveLength(1);
  });

  it('resets the count at every startLine and keeps separate counts per cursor', () => {
    const first = new LineCursor('ab\ncd');
    const second = new LineCursor('ab\ncd');
    first.startLine(0, 2, 3);
    second.startLine(0, 2, 3);
    spin(first, lineBudget(5) - 1);
    first.startLine(3, 5, 5);
    spin(first, lineBudget(5) - 1);
    spin(second, lineBudget(5) - 1);
    expect(takeCursorWorkViolations()).toEqual([]);
  });

  it.each([
    [
      '10,000 nested quotes followed by blank and lazy lines',
      `${'> '.repeat(10_000)}a\n\nb\n${'> '.repeat(10_000)}c\n`,
    ],
    [
      '500 nested list items with blank lines between them (252,000 characters)',
      Array.from({ length: 500 }, (_, depth) => `${'  '.repeat(depth)}- i\n\n`).join(''),
    ],
    ['a 100,000-character table cell', `| a |\n| - |\n| ${'x `|` [[c|d]] '.repeat(7000)} |\n`],
    ['50,000 short lines with tabs and markers', '\t- [ ] a\n> b\n# c\n'.repeat(12_500)],
  ])('parses %s within the budget', (_name, source) => {
    expect(parseMarkdown(source).span).toEqual({ start: 0, end: source.length });
    expect(takeCursorWorkViolations()).toEqual([]);
  });
});
