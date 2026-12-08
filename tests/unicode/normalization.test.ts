import { describe, expect, it } from 'vitest';
import { toNFC, toNFD } from '../../src/unicode/normalization.js';
import { fromHex, toHex } from './support.js';

function forms(input: string): { nfd: string; nfc: string } {
  const value = fromHex(input);
  return { nfd: toHex(toNFD(value)), nfc: toHex(toNFC(value)) };
}

describe('Unicode Normalization — canonical decomposition (architecture §4.3)', () => {
  it('AC-12.1: applies decomposition mappings recursively', () => {
    expect(forms('01D5')).toEqual({ nfd: '0055 0308 0304', nfc: '01D5' });
    expect(forms('0055 0308 0304')).toEqual({ nfd: '0055 0308 0304', nfc: '01D5' });
  });

  it('AC-12.1: decomposes a supplementary-plane character into supplementary code points', () => {
    expect(forms('1D15E')).toEqual({ nfd: '1D157 1D165', nfc: '1D157 1D165' });
  });

  it('AC-12.4: does not change case', () => {
    expect(forms('00C9')).toEqual({ nfd: '0045 0301', nfc: '00C9' });
    expect(forms('00E9')).toEqual({ nfd: '0065 0301', nfc: '00E9' });
  });
});

describe('Unicode Normalization — canonical ordering', () => {
  it('AC-12.2: sorts combining marks of different classes by combining class', () => {
    expect(forms('0061 0301 0323')).toEqual({ nfd: '0061 0323 0301', nfc: '1EA1 0301' });
  });

  it('keeps marks of the same combining class in their original order', () => {
    expect(forms('0061 0301 0300')).toEqual({ nfd: '0061 0301 0300', nfc: '00E1 0300' });
    expect(forms('0061 0300 0301')).toEqual({ nfd: '0061 0300 0301', nfc: '00E0 0301' });
  });
});

describe('Unicode Normalization — canonical composition', () => {
  it('composes through a mark of a lower class that does not block', () => {
    expect(forms('0061 0323 0302')).toEqual({ nfd: '0061 0323 0302', nfc: '1EAD' });
  });

  it('does not compose a mark blocked by a starter between it and the last starter', () => {
    expect(forms('0041 0062 030A')).toEqual({ nfd: '0041 0062 030A', nfc: '0041 0062 030A' });
  });

  it('never produces a Full_Composition_Exclusion character', () => {
    expect(forms('0958')).toEqual({ nfd: '0915 093C', nfc: '0915 093C' });
    expect(forms('0915 093C')).toEqual({ nfd: '0915 093C', nfc: '0915 093C' });
    expect(forms('0344')).toEqual({ nfd: '0308 0301', nfc: '0308 0301' });
  });

  it('replaces singletons by their canonical equivalent', () => {
    expect(forms('212B')).toEqual({ nfd: '0041 030A', nfc: '00C5' });
    expect(forms('2126')).toEqual({ nfd: '03A9', nfc: '03A9' });
  });
});

describe('Unicode Normalization — Hangul syllables', () => {
  it('decomposes LV and LVT syllables algorithmically', () => {
    expect(forms('D4DB')).toEqual({ nfd: '1111 1171 11B6', nfc: 'D4DB' });
    expect(forms('AC00')).toEqual({ nfd: '1100 1161', nfc: 'AC00' });
  });

  it('composes L+V, L+V+T and LV+T', () => {
    expect(forms('1100 1161').nfc).toBe('AC00');
    expect(forms('1100 1161 11A8').nfc).toBe('AC01');
    expect(forms('AC00 11A8')).toEqual({ nfd: '1100 1161 11A8', nfc: 'AC01' });
  });

  it('does not compose an invalid trailing consonant or a second one after LVT', () => {
    expect(forms('AC00 11A7')).toEqual({ nfd: '1100 1161 11A7', nfc: 'AC00 11A7' });
    expect(forms('AC01 11A8')).toEqual({ nfd: '1100 1161 11A8 11A8', nfc: 'AC01 11A8' });
  });
});

describe('Unicode Normalization — strings', () => {
  it('iterates by code point and keeps lone surrogates, ASCII and the empty string unchanged', () => {
    for (const value of ['', 'Index', '\u{1F600}', '\uD800x', 'x\uDC00', '\uDC00\uD800']) {
      expect([toNFD(value), toNFC(value)]).toEqual([value, value]);
    }
  });

  it('AC-12.2: gives canonically equivalent note names one representation', () => {
    const composed = 'Café';
    const decomposed = 'Café';
    expect(toNFC(decomposed)).toBe(composed);
    expect(toNFD(composed)).toBe(decomposed);
    expect(toNFC(composed)).toBe(toNFC(decomposed));
  });
});
