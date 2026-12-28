import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  codePointBefore,
  codePointFrom,
  isUnicodePunctuation,
  isUnicodeWhitespace,
} from '../../src/markdown/char-classes.js';
import { ageOf, readDerivedAge, versionNumber } from '../unicode/derived-age.js';

const UNICODE_DATA = join(process.cwd(), 'data', 'ucd', '18.0.0', 'UnicodeData.txt');

function generalCategories(): Map<number, string> {
  const categories = new Map<number, string>();
  let rangeStart = -1;
  for (const line of readFileSync(UNICODE_DATA, 'utf8').split('\n')) {
    if (line === '') continue;
    const [code, name, category] = line.split(';') as [string, string, string];
    const point = Number.parseInt(code, 16);
    if (name.endsWith(', First>')) {
      rangeStart = point;
    } else if (name.endsWith(', Last>')) {
      for (let inRange = rangeStart; inRange <= point; inRange++) {
        categories.set(inRange, category);
      }
    } else {
      categories.set(point, category);
    }
  }
  return categories;
}

function ranges(points: readonly number[]): string[] {
  const hex = (point: number) => point.toString(16).toUpperCase().padStart(4, '0');
  const result: string[] = [];
  let start = -1;
  let previous = -2;
  for (const point of [...points, -1]) {
    if (point === previous + 1) {
      previous = point;
      continue;
    }
    if (start !== -1)
      result.push(start === previous ? hex(start) : `${hex(start)}..${hex(previous)}`);
    start = point;
    previous = point;
  }
  return result;
}

const UNICODE_16_PUNCTUATION_DIFFERENCES = [
  '20C1..20C4',
  '2B96',
  '2E60..2E63',
  'FBC3..FBD2',
  'FD90..FD91',
  'FDC8..FDCE',
  '10EC9..10ECA',
  '10ED0..10ED8',
  '1CCFA..1CCFC',
  '1CEBA..1CED0',
  '1CED2..1CED4',
  '1CEDD..1CEFD',
  '1D1EB..1D1FF',
  '1D253..1D25A',
  '1D25D..1D25E',
  '1D260..1D27F',
  '1DB00..1DB1C',
  '1F1AE',
  '1F6D8..1F6D9',
  '1F777..1F77A',
  '1F7DA..1F7DB',
  '1F7F1..1F7FF',
  '1F8D0..1F8D8',
  '1FA54..1FA57',
  '1FA8A..1FA8E',
  '1FAC8',
  '1FACC..1FACD',
  '1FADD',
  '1FAEA..1FAEB',
  '1FAEF',
  '1FAF9..1FAFA',
  '1FBFA',
];

describe('MD-01b.6 delimiter character classes vs UCD 18.0.0 UnicodeData.txt (independent oracle, D-074 Q-13)', () => {
  const categories = generalCategories();
  const punctuationDifferences: number[] = [];
  const whitespaceDifferences: number[] = [];
  for (let point = 0; point <= 0x10ffff; point++) {
    const category = categories.get(point) ?? 'Cn';
    const punctuation = category.startsWith('P') || category.startsWith('S');
    const whitespace = category === 'Zs' || [0x09, 0x0a, 0x0c, 0x0d].includes(point);
    if (punctuation !== isUnicodePunctuation(point)) punctuationDifferences.push(point);
    if (whitespace !== isUnicodeWhitespace(point)) whitespaceDifferences.push(point);
  }

  it('reads the whole code space from the vendored file (ranges expanded)', () => {
    expect(categories.get(0x4e00)).toBe('Lo');
    expect(categories.get(0xac00)).toBe('Lo');
    expect(categories.get(0x00ab)).toBe('Pi');
    expect(categories.get(0x00a0)).toBe('Zs');
    expect(categories.get(0x1f600)).toBe('So');
  });

  const ages = readDerivedAge().ranges;
  const runtime = versionNumber(process.versions.unicode ?? '0.0');

  function expectedDifferences(
    runtimeVersion: number,
    inClass: (category: string, point: number) => boolean,
  ): number[] {
    const expected: number[] = [];
    for (let point = 0; point <= 0x10ffff; point++) {
      const age = ageOf(point, ages);
      if (age !== null && age > runtimeVersion && inClass(categories.get(point) ?? 'Cn', point)) {
        expected.push(point);
      }
    }
    return expected;
  }

  const isPunctuationCategory = (category: string) => /^[PS]/.test(category);
  const isWhitespaceCategory = (category: string, point: number) =>
    category === 'Zs' || [0x09, 0x0a, 0x0c, 0x0d].includes(point);

  it('reads DerivedAge.txt of UCD 18 and knows the runtime Unicode version', () => {
    expect(ageOf(0x0041, ages)).toBe(101);
    expect(ageOf(0x1f600, ages)).toBe(601);
    expect(runtime).toBeGreaterThanOrEqual(1500);
  });

  it(`whitespace (Zs, tab, LF, FF, CR) differs from UCD 18 exactly on Zs characters newer than the runtime (Unicode ${process.versions.unicode ?? 'unknown'})`, () => {
    expect(ranges(whitespaceDifferences)).toEqual(
      ranges(expectedDifferences(runtime, isWhitespaceCategory)),
    );
  });

  it(`punctuation (P*, S*) differs from UCD 18 exactly on P/S characters newer than the runtime (Unicode ${process.versions.unicode ?? 'unknown'})`, () => {
    expect(ranges(punctuationDifferences)).toEqual(
      ranges(expectedDifferences(runtime, isPunctuationCategory)),
    );
    for (const point of punctuationDifferences) {
      expect([point.toString(16), /^\p{Cn}$/u.test(String.fromCodePoint(point))]).toEqual([
        point.toString(16),
        true,
      ]);
    }
  });

  it('recorded instance: for a Unicode 16.0 runtime the derived list is 251 code points in 32 ranges', () => {
    const derived = expectedDifferences(versionNumber('16.0'), isPunctuationCategory);
    expect(derived).toHaveLength(251);
    expect(ranges(derived)).toEqual(UNICODE_16_PUNCTUATION_DIFFERENCES);
    expect(expectedDifferences(versionNumber('16.0'), isWhitespaceCategory)).toEqual([]);
  });

  it('classifies the flanking examples of the spec and the track', () => {
    for (const char of ['!', '*', '_', '~', '=', '«', '»', '„', '¡', '€', '😀', '⸺']) {
      expect([char, isUnicodePunctuation(char.codePointAt(0) as number)]).toEqual([char, true]);
    }
    for (const char of ['a', 'Я', '𝔸', '1', ' ', ' ', '́']) {
      expect([char, isUnicodePunctuation(char.codePointAt(0) as number)]).toEqual([char, false]);
    }
    for (const char of [' ', '\t', '\n', '\r', '\f', ' ', '　', ' ']) {
      expect([char, isUnicodeWhitespace(char.codePointAt(0) as number)]).toEqual([char, true]);
    }
    for (const char of ['​', ' ', '\u000B', 'a', '﻿']) {
      expect([char, isUnicodeWhitespace(char.codePointAt(0) as number)]).toEqual([char, false]);
    }
  });
});

describe('MD-01b.6 code points around a delimiter run (surrogate pairs)', () => {
  it('reads the code point before an index, pairing a low surrogate with its high surrogate', () => {
    const value = 'a😀*';
    expect(codePointBefore(value, 0)).toBeNull();
    expect(codePointBefore(value, 1)).toBe(0x61);
    expect(codePointBefore(value, 3)).toBe(0x1f600);
    expect(codePointBefore('\uDE00*', 1)).toBe(0xde00);
    expect(codePointBefore('x\uDE00*', 2)).toBe(0xde00);
    expect(codePointBefore('\uD83D*', 1)).toBe(0xd83d);
  });

  it('reads the code point from an index, or null at the end', () => {
    expect(codePointFrom('*😀', 1)).toBe(0x1f600);
    expect(codePointFrom('*a', 1)).toBe(0x61);
    expect(codePointFrom('*', 1)).toBeNull();
    expect(codePointFrom('*\uD83D', 1)).toBe(0xd83d);
  });

  it('never treats a lone surrogate as punctuation or whitespace', () => {
    for (const point of [0xd800, 0xdbff, 0xdc00, 0xdfff]) {
      expect(isUnicodePunctuation(point)).toBe(false);
      expect(isUnicodeWhitespace(point)).toBe(false);
    }
  });
});
