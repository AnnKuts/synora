import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { toNFC, toNFD } from '../../src/unicode/normalization.js';
import { fromHex, toHex } from './support.js';
import { scaled } from '../support/timeouts.js';

const TEST_FILE = join(
  import.meta.dirname,
  '..',
  '..',
  'data',
  'ucd',
  '18.0.0',
  'NormalizationTest.txt',
);
const MAX_REPORTED = 20;

interface Vector {
  part: string;
  line: number;
  columns: [string, string, string, string, string];
}

let header: string;
let vectors: Vector[];

beforeAll(() => {
  const text = readFileSync(TEST_FILE, 'utf8');
  header = text.split('\n', 1)[0] ?? '';
  vectors = [];
  let part = '';
  text.split('\n').forEach((line, index) => {
    if (line.startsWith('@')) {
      part = line.split(/\s/)[0] ?? '';
      return;
    }
    if (line === '' || line.startsWith('#')) {
      return;
    }
    const [c1 = '', c2 = '', c3 = '', c4 = '', c5 = ''] = line.split(';').slice(0, 5).map(fromHex);
    vectors.push({ part, line: index + 1, columns: [c1, c2, c3, c4, c5] });
  });
});

function mismatch(vector: Vector, form: string, column: number, actual: string, expected: string) {
  return `${vector.part} line ${vector.line}: ${form}(c${column}) = ${toHex(actual)}, expected ${toHex(expected)}`;
}

describe('Unicode Normalization — NormalizationTest-18.0.0.txt (AC-12.1, AC-12.2)', () => {
  it('reads the official 18.0.0 test file with all six parts', () => {
    expect(header).toBe('# NormalizationTest-18.0.0.txt');
    expect(vectors).toHaveLength(20171);
    expect([...new Set(vectors.map((vector) => vector.part))]).toEqual([
      '@Part0',
      '@Part1',
      '@Part2',
      '@Part3',
      '@Part4',
      '@Part5',
    ]);
  });

  it('satisfies c2 == toNFC(c1) == toNFC(c2) == toNFC(c3) and c4 == toNFC(c4) == toNFC(c5) on every line', () => {
    const failures: string[] = [];
    for (const vector of vectors) {
      const [c1, c2, c3, c4, c5] = vector.columns;
      const checks: Array<[number, string, string]> = [
        [1, c1, c2],
        [2, c2, c2],
        [3, c3, c2],
        [4, c4, c4],
        [5, c5, c4],
      ];
      for (const [column, input, expected] of checks) {
        const actual = toNFC(input);
        if (actual !== expected && failures.length < MAX_REPORTED) {
          failures.push(mismatch(vector, 'toNFC', column, actual, expected));
        }
      }
    }
    expect(failures).toEqual([]);
  });

  it('satisfies c3 == toNFD(c1) == toNFD(c2) == toNFD(c3) and c5 == toNFD(c4) == toNFD(c5) on every line', () => {
    const failures: string[] = [];
    for (const vector of vectors) {
      const [c1, c2, c3, c4, c5] = vector.columns;
      const checks: Array<[number, string, string]> = [
        [1, c1, c3],
        [2, c2, c3],
        [3, c3, c3],
        [4, c4, c5],
        [5, c5, c5],
      ];
      for (const [column, input, expected] of checks) {
        const actual = toNFD(input);
        if (actual !== expected && failures.length < MAX_REPORTED) {
          failures.push(mismatch(vector, 'toNFD', column, actual, expected));
        }
      }
    }
    expect(failures).toEqual([]);
  });

  it(
    'leaves every code point that Part 1 does not list unchanged under both forms',
    () => {
      const listed = new Set(
        vectors
          .filter((vector) => vector.part === '@Part1')
          .map((vector) => vector.columns[0].codePointAt(0)),
      );
      const failures: string[] = [];
      let checked = 0;
      for (let point = 0; point <= 0x10ffff; point++) {
        if ((point >= 0xd800 && point <= 0xdfff) || listed.has(point)) {
          continue;
        }
        checked += 1;
        const value = String.fromCodePoint(point);
        if ((toNFC(value) !== value || toNFD(value) !== value) && failures.length < MAX_REPORTED) {
          failures.push(`U+${toHex(value)} changed by normalization`);
        }
      }
      expect(failures).toEqual([]);
      expect(checked).toBe(0x110000 - 0x800 - listed.size);
    },
    scaled(120_000),
  );
});
