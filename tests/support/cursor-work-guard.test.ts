import { describe, expect, it } from 'vitest';
import { LineCursor } from '../../src/markdown/line-cursor.js';
import { parseMarkdown } from '../../src/markdown/markdown-parser.js';
import {
  CursorWorkBudgetError,
  INNER_CALLS_PER_CALL_CONSTANT,
  INNER_CALLS_PER_LINE_CHARACTER,
  OUTER_CALLS_PER_LINE_CONSTANT,
  OUTER_CALLS_PER_SOURCE_CHARACTER,
  innerBudget,
  installCursorWorkGuard,
  outerBudget,
  takeCursorWorkViolations,
} from './cursor-work-guard.js';

installCursorWorkGuard();

function spin(cursor: LineCursor, calls: number): void {
  for (let index = 0; index < calls; index++) {
    cursor.charAt(0);
  }
}

function caught(run: () => void): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  return undefined;
}

const nestedLists = Array.from({ length: 40 }, (_, depth) => `${'  '.repeat(depth)}- i\n`).join('');

describe('cursor work guard (test infrastructure before CP2 Stryker)', () => {
  it('budgets outer calls per line by the source length and inner calls per outer call by the line length', () => {
    expect([OUTER_CALLS_PER_SOURCE_CHARACTER, OUTER_CALLS_PER_LINE_CONSTANT]).toEqual([16, 256]);
    expect([INNER_CALLS_PER_LINE_CHARACTER, INNER_CALLS_PER_CALL_CONSTANT]).toEqual([2, 16]);
    expect([outerBudget(0), outerBudget(9)]).toEqual([272, 416]);
    expect([innerBudget(0), innerBudget(9)]).toEqual([18, 36]);
  });

  it('throws a named outer-budget error at the first outer call over the budget and records it', () => {
    const cursor = new LineCursor('abc');
    cursor.startLine(0, 3, 3);
    spin(cursor, outerBudget(3));
    const error = caught(() => cursor.charAt(0));
    expect(error).toBeInstanceOf(CursorWorkBudgetError);
    expect(error).toMatchObject({
      kind: 'outer',
      calls: outerBudget(3) + 1,
      budget: outerBudget(3),
    });
    expect(takeCursorWorkViolations()).toEqual([
      `cursor work budget exceeded: ${outerBudget(3) + 1} outer LineCursor calls on the line at 0 (line length 3, source length 3), budget ${outerBudget(3)}`,
    ]);
  });

  it('throws a named inner-budget error when one outer call reads its line more than twice', () => {
    const source = ' '.repeat(40);
    const cursor = new LineCursor(source);
    cursor.startLine(0, 40, 40);
    const charAt = LineCursor.prototype.charAt;
    cursor.charAt = function (this: LineCursor, position: number): string {
      charAt.call(this, position);
      charAt.call(this, position);
      return charAt.call(this, position);
    };
    const error = caught(() => cursor.findNextNonspace());
    expect(error).toBeInstanceOf(CursorWorkBudgetError);
    expect(error).toMatchObject({
      kind: 'inner',
      calls: innerBudget(40) + 1,
      budget: innerBudget(40),
    });
    expect(takeCursorWorkViolations()).toHaveLength(1);
  });

  it('lets one outer call read its whole line once, the most a correct scan does', () => {
    const source = ' '.repeat(40);
    const cursor = new LineCursor(source);
    cursor.startLine(0, 40, 40);
    cursor.findNextNonspace();
    expect([cursor.nextNonspace, cursor.blank]).toEqual([40, true]);
    expect(takeCursorWorkViolations()).toEqual([]);
  });

  it('after an inner-budget error on a line, the next outer calls of that line start a fresh inner count (depth restored)', () => {
    const source = ' '.repeat(40);
    const cursor = new LineCursor(source);
    cursor.startLine(0, 40, 40);
    const charAt = LineCursor.prototype.charAt;
    cursor.charAt = function (this: LineCursor, position: number): string {
      charAt.call(this, position);
      charAt.call(this, position);
      return charAt.call(this, position);
    };
    expect(caught(() => cursor.findNextNonspace())).toBeInstanceOf(CursorWorkBudgetError);
    expect(takeCursorWorkViolations()).toHaveLength(1);
    Reflect.deleteProperty(cursor, 'charAt');
    cursor.findNextNonspace();
    cursor.findNextNonspace();
    expect([cursor.nextNonspace, cursor.blank]).toEqual([40, true]);
    expect(takeCursorWorkViolations()).toEqual([]);
  });

  it('records a violation even when the caller swallows the error, so the test still fails in afterEach', () => {
    const cursor = new LineCursor('a');
    cursor.startLine(0, 1, 1);
    try {
      spin(cursor, outerBudget(1) + 1);
    } catch {
      /* swallowed on purpose */
    }
    expect(takeCursorWorkViolations()).toHaveLength(1);
  });

  it('resets the counts at every startLine and keeps separate counts per cursor', () => {
    const first = new LineCursor('ab\ncd');
    const second = new LineCursor('ab\ncd');
    first.startLine(0, 2, 3);
    second.startLine(0, 2, 3);
    spin(first, outerBudget(5) - 1);
    first.startLine(3, 5, 5);
    spin(first, outerBudget(5) - 1);
    spin(second, outerBudget(5) - 1);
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
    [
      'a 1,200-space line under 40 nested list items (review counterexample)',
      `${nestedLists}${' '.repeat(1200)}x\n`,
    ],
    [
      'a 100,000-space line under 40 nested list items (review counterexample)',
      `${nestedLists}${' '.repeat(100_000)}x\n`,
    ],
    [
      'tabs and spaces mixed in a long indent under nested lists',
      `${nestedLists}${' \t'.repeat(20_000)}x\n`,
    ],
  ])('parses %s within the budget', (_name, source) => {
    expect(parseMarkdown(source).span).toEqual({ start: 0, end: source.length });
    expect(takeCursorWorkViolations()).toEqual([]);
  });
});
