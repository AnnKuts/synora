import { describe, expect, it } from 'vitest';
import type { TableNode } from '../../src/markdown/ast.js';
import { parseMarkdown } from '../../src/markdown/markdown-parser.js';

interface TableWork {
  table: TableNode;
  length: number;
  pushes: number;
  sliced: number;
  indexOfScanned: number;
}

function measure(source: string): TableWork {
  const arrayPush = Array.prototype.push;
  const stringSlice = String.prototype.slice;
  const stringIndexOf = String.prototype.indexOf;
  let pushes = 0;
  let sliced = 0;
  let indexOfScanned = 0;
  Array.prototype.push = function <T>(this: T[], ...items: T[]): number {
    pushes += 1;
    return arrayPush.apply(this, items);
  };
  String.prototype.slice = function (this: string, start?: number, end?: number): string {
    const result = stringSlice.call(this, start, end);
    sliced += result.length;
    return result;
  };
  String.prototype.indexOf = function (this: string, search: string, position?: number): number {
    const found = stringIndexOf.call(this, search, position);
    indexOfScanned += (found === -1 ? this.length : found + search.length) - (position ?? 0);
    return found;
  };
  let blocks;
  try {
    blocks = parseMarkdown(source).children;
  } finally {
    Array.prototype.push = arrayPush;
    String.prototype.slice = stringSlice;
    String.prototype.indexOf = stringIndexOf;
  }
  expect(blocks.map((block) => block.type)).toEqual(['table']);
  return { table: blocks[0] as TableNode, length: source.length, pushes, sliced, indexOfScanned };
}

const DOUBLING = 2.05;

function expectLinear(works: readonly TableWork[], perCharacter: number): void {
  for (const work of works) {
    expect(work.pushes).toBeLessThanOrEqual(perCharacter * work.length);
    expect(work.sliced).toBeLessThanOrEqual(perCharacter * work.length);
    expect(work.indexOfScanned).toBeLessThanOrEqual(perCharacter * work.length);
  }
  for (let index = 1; index < works.length; index++) {
    const [previous, next] = [works[index - 1] as TableWork, works[index] as TableWork];
    expect(next.length / previous.length).toBeGreaterThan(1.9);
    expect(next.pushes / previous.pushes).toBeLessThanOrEqual(DOUBLING);
    expect(next.sliced / previous.sliced).toBeLessThanOrEqual(DOUBLING);
  }
}

describe('MD-02b.5 table work counts grow linearly (array pushes, sliced and indexOf-scanned characters; not wall-clock)', () => {
  it('rows: 2,500 / 5,000 / 10,000 body rows with code spans, wiki links and escaped pipes', () => {
    const works = [2500, 5000, 10000].map((rows) => {
      const source = `| a | b | c |\n|---|:-:|--:|\n${'| `x|y` | [[T\\|l]] | z \\| w |\n'.repeat(rows)}`;
      const work = measure(source);
      expect(work.table.rows.length).toBe(rows);
      expect(work.table.rows.every((item) => item.cells.length === 3)).toBe(true);
      return work;
    });
    expectLinear(works, 6);
  });

  it('columns: a 250 / 500 / 1,000-column header and delimiter row with one body row', () => {
    const works = [250, 500, 1000].map((columns) => {
      const source = `|${' h |'.repeat(columns)}\n|${'---|'.repeat(columns)}\n|${' `c` |'.repeat(columns)}\n`;
      const work = measure(source);
      expect(work.table.align.length).toBe(columns);
      expect(work.table.header.cells.length).toBe(columns);
      expect(work.table.rows[0]?.cells.length).toBe(columns);
      return work;
    });
    expectLinear(works, 6);
  });

  it('cell length: one 25,000 / 50,000 / 100,000-character cell mixing backticks, brackets and pipes', () => {
    const works = [25000, 50000, 100000].map((size) => {
      const unit = 'ab `|` [[c|d]] \\| e ';
      const content = unit.repeat(Math.ceil(size / unit.length)).slice(0, size);
      const source = `| a |\n| - |\n| ${content} |\n`;
      const work = measure(source);
      expect(work.table.rows[0]?.cells.length).toBe(1);
      return work;
    });
    expectLinear(works, 6);
  });
});
