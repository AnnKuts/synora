import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const AGE_FILE = join(import.meta.dirname, '..', '..', 'data', 'ucd', '18.0.0', 'DerivedAge.txt');
const AGE_LINE = /^([0-9A-F]{4,6})(?:\.\.([0-9A-F]{4,6}))?\s*;\s*(\d+)\.(\d+)\s/;

interface AgeRange {
  first: number;
  last: number;
  age: number;
}

export function versionNumber(version: string): number {
  const [major = '0', minor = '0'] = version.split('.');
  return Number(major) * 100 + Number(minor);
}

export function readDerivedAge(): { header: string; ranges: AgeRange[] } {
  const text = readFileSync(AGE_FILE, 'utf8');
  const ranges: AgeRange[] = [];
  for (const line of text.split('\n')) {
    const match = AGE_LINE.exec(line);
    if (match === null) {
      continue;
    }
    const first = Number.parseInt(match[1] ?? '', 16);
    const last = match[2] === undefined ? first : Number.parseInt(match[2], 16);
    ranges.push({ first, last, age: Number(match[3]) * 100 + Number(match[4]) });
  }
  ranges.sort((a, b) => a.first - b.first);
  return { header: text.split('\n', 1)[0] ?? '', ranges };
}

export function ageOf(point: number, ranges: readonly AgeRange[]): number | null {
  let low = 0;
  let high = ranges.length - 1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    const range = ranges[middle];
    if (range === undefined) {
      return null;
    }
    if (point < range.first) {
      high = middle - 1;
    } else if (point > range.last) {
      low = middle + 1;
    } else {
      return range.age;
    }
  }
  return null;
}

export function newerThan(value: string, runtime: number, ranges: readonly AgeRange[]): boolean {
  for (let index = 0; index < value.length;) {
    const point = value.codePointAt(index) ?? 0;
    const age = ageOf(point, ranges);
    if (age !== null && age > runtime) {
      return true;
    }
    index += point > 0xffff ? 2 : 1;
  }
  return false;
}
