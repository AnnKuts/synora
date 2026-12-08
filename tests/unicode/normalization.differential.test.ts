import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { toNFC, toNFD } from '../../src/unicode/normalization.js';
import { runs } from '../support/property.js';
import { newerThan, readDerivedAge, versionNumber } from './derived-age.js';
import { fromHex, normalizationCodePoint, normalizationString, toHex } from './support.js';

const TEST_FILE = join(
  import.meta.dirname,
  '..',
  '..',
  'data',
  'ucd',
  '18.0.0',
  'NormalizationTest.txt',
);
const runtimeVersion = process.versions.unicode ?? '';
const runtime = versionNumber(runtimeVersion);
const { header: ageHeader, ranges } = readDerivedAge();

function columns(): string[][] {
  return readFileSync(TEST_FILE, 'utf8')
    .split('\n')
    .filter((line) => line !== '' && !line.startsWith('#') && !line.startsWith('@'))
    .map((line) => line.split(';').slice(0, 5).map(fromHex));
}

function differs(value: string): boolean {
  return toNFC(value) !== value.normalize('NFC') || toNFD(value) !== value.normalize('NFD');
}

describe(`Unicode Normalization — differential with String.prototype.normalize (Unicode ${runtimeVersion})`, () => {
  it('reads DerivedAge 18.0.0 and the runtime Unicode version', () => {
    expect(ageHeader).toBe('# DerivedAge-18.0.0.txt');
    expect(runtimeVersion).toMatch(/^\d+\.\d+$/);
  });

  it('agrees on every NormalizationTest line whose characters the runtime knows; every difference is explained by DerivedAge', () => {
    const lines = columns();
    const skipped = lines.filter((line) => line.some((value) => newerThan(value, runtime, ranges)));
    const unexplained = lines
      .filter((line) => !skipped.includes(line) && line.some(differs))
      .map((line) => line.map(toHex).join(';'));

    expect(lines).toHaveLength(20171);
    expect(unexplained).toEqual([]);
    expect(skipped.length > 0).toBe(runtime < versionNumber('18.0'));
  });

  it('agrees on generated strings of characters that the runtime knows', () => {
    const known = normalizationCodePoint.filter(
      (point) => !newerThan(String.fromCodePoint(point), runtime, ranges),
    );
    fc.assert(
      fc.property(normalizationString(known), (value) => {
        expect([toHex(toNFC(value)), toHex(toNFD(value))]).toEqual([
          toHex(value.normalize('NFC')),
          toHex(value.normalize('NFD')),
        ]);
      }),
      runs(120618, 3000),
    );
  });
});
