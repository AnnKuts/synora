import { describe, expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  buildNormalizationData,
  compositionKey,
  findDataDirectory,
  loadNormalizationData,
  parseCompositionExclusions,
  parseUnicodeData,
} from '../../src/unicode/ucd-reader.js';

const UNICODE_DATA = [
  '0041;LATIN CAPITAL LETTER A;Lu;0;L;;;;;N;;;;0061;',
  '00C5;LATIN CAPITAL LETTER A WITH RING ABOVE;Lu;0;L;0041 030A;;;;N;;;;00E5;',
  '01FA;LATIN CAPITAL LETTER A WITH RING ABOVE AND ACUTE;Lu;0;L;00C5 0301;;;;N;;;;01FB;',
  '0301;COMBINING ACUTE ACCENT;Mn;230;NSM;;;;;N;;;;;',
  '030A;COMBINING RING ABOVE;Mn;230;NSM;;;;;N;;;;;',
  '00BD;VULGAR FRACTION ONE HALF;No;0;ON;<fraction> 0031 2044 0032;;;1/2;N;;;;;',
  '212B;ANGSTROM SIGN;Lu;0;L;00C5;;;;N;;;;00E5;',
  '0958;DEVANAGARI LETTER QA;Lo;0;L;0915 093C;;;;N;;;;;',
  '4E00;<CJK Ideograph, First>;Lo;0;L;;;;;N;;;;;',
  '',
].join('\n');

const PROPS = [
  '# DerivedNormalizationProps-18.0.0.txt',
  '0958..095F    ; Full_Composition_Exclusion # Lo   [8] DEVANAGARI LETTER QA..',
  '212B          ; Full_Composition_Exclusion # L&       ANGSTROM SIGN',
  '0340..0341    ; NFC_QC; M # Mn   [2] COMBINING GRAVE TONE MARK..',
  '',
].join('\n');

describe('UCD reader', () => {
  it('reads combining classes and canonical mappings and ignores compatibility mappings', () => {
    const { decompositions, combiningClasses } = parseUnicodeData(UNICODE_DATA);

    expect([...combiningClasses]).toEqual([
      [0x0301, 230],
      [0x030a, 230],
    ]);
    expect([...decompositions]).toEqual([
      [0x00c5, [0x0041, 0x030a]],
      [0x01fa, [0x00c5, 0x0301]],
      [0x212b, [0x00c5]],
      [0x0958, [0x0915, 0x093c]],
    ]);
  });

  it('reads Full_Composition_Exclusion ranges and single code points only', () => {
    expect([...parseCompositionExclusions(PROPS)]).toEqual([
      0x0958, 0x0959, 0x095a, 0x095b, 0x095c, 0x095d, 0x095e, 0x095f, 0x212b,
    ]);
  });

  it('rejects normalization properties of another Unicode version', () => {
    expect(() => parseCompositionExclusions(PROPS.replace('18.0.0', '17.0.0'))).toThrowError(
      'DerivedNormalizationProps.txt is version 17.0.0, expected 18.0.0',
    );
    expect(() => parseCompositionExclusions('0958 ; Full_Composition_Exclusion')).toThrowError(
      'version unknown',
    );
  });

  it('stores full recursive decompositions and composes only primary composites', () => {
    const data = buildNormalizationData(UNICODE_DATA, PROPS);

    expect(data.decompositions.get(0x01fa)).toEqual([0x0041, 0x030a, 0x0301]);
    expect(data.decompositions.get(0x212b)).toEqual([0x0041, 0x030a]);
    expect([...data.compositions]).toEqual([
      [compositionKey(0x0041, 0x030a), 0x00c5],
      [compositionKey(0x00c5, 0x0301), 0x01fa],
    ]);
  });

  it('loads the vendored 18.0.0 data files', () => {
    const data = loadNormalizationData();

    expect(data.combiningClasses.get(0x0301)).toBe(230);
    expect(data.decompositions.get(0x00e9)).toEqual([0x0065, 0x0301]);
    expect(data.compositions.get(compositionKey(0x0065, 0x0301))).toBe(0x00e9);
    expect(data.compositionExclusions.has(0x0958)).toBe(true);
  });

  it('finds the versioned data directory in an ancestor of the module location', () => {
    const repository = join(import.meta.dirname, '..', '..');
    const expected = join(repository, 'data', 'ucd', '18.0.0');

    expect(findDataDirectory(join(repository, 'dist', 'viewer', 'electron'))).toBe(expected);
    expect(findDataDirectory(join(repository, 'node_modules', '.synora-cli-test', 'unicode'))).toBe(
      expected,
    );
  });

  it('reports a missing data directory with the searched location', async () => {
    const outside = await mkdtemp(join(tmpdir(), 'synora-ucd-'));
    try {
      expect(() => findDataDirectory(outside)).toThrowError(
        `Unicode 18.0.0 data (${join('data', 'ucd', '18.0.0')}) not found above ${outside}`,
      );
    } finally {
      await rm(outside, { recursive: true, force: true });
    }
  });
});
