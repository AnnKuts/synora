import fc from 'fast-check';
import { loadNormalizationData } from '../../src/unicode/ucd-reader.js';

export function fromHex(sequence: string): string {
  return sequence
    .trim()
    .split(/\s+/)
    .filter((part) => part !== '')
    .map((part) => String.fromCodePoint(Number.parseInt(part, 16)))
    .join('');
}

export function toHex(value: string): string {
  const parts: string[] = [];
  for (let index = 0; index < value.length;) {
    const point = value.codePointAt(index) ?? 0;
    parts.push(point.toString(16).toUpperCase().padStart(4, '0'));
    index += point > 0xffff ? 2 : 1;
  }
  return parts.join(' ');
}

const data = loadNormalizationData();
const combiningMarks = [...data.combiningClasses.keys()];
const decomposable = [...data.decompositions.keys()];

export const normalizationCodePoint = fc.oneof(
  { weight: 3, arbitrary: fc.constantFrom(...combiningMarks) },
  { weight: 3, arbitrary: fc.constantFrom(...decomposable) },
  { weight: 2, arbitrary: fc.integer({ min: 0x41, max: 0x7a }) },
  { weight: 1, arbitrary: fc.integer({ min: 0x1100, max: 0x11ff }) },
  { weight: 1, arbitrary: fc.integer({ min: 0xac00, max: 0xd7a3 }) },
  { weight: 1, arbitrary: fc.integer({ min: 0, max: 0x10ffff }) },
);

export function normalizationString(
  point: fc.Arbitrary<number> = normalizationCodePoint,
): fc.Arbitrary<string> {
  return fc
    .array(point, { maxLength: 24, size: 'max' })
    .map((points) => points.map((value) => String.fromCodePoint(value)).join(''));
}
