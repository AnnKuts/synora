import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { toNFC, toNFD } from '../../src/unicode/normalization.js';
import { normalizationString } from './support.js';

const RUNS = { numRuns: 3000 };

describe('Unicode Normalization — properties of NFC and NFD', () => {
  it('AC-12.2: NFC and NFD are idempotent', () => {
    fc.assert(
      fc.property(normalizationString(), (value) => {
        const nfc = toNFC(value);
        const nfd = toNFD(value);
        expect([toNFC(nfc), toNFD(nfd)]).toEqual([nfc, nfd]);
      }),
      { seed: 120601, ...RUNS },
    );
  });

  it('AC-12.2: the result does not depend on normalizing to the other form first', () => {
    fc.assert(
      fc.property(normalizationString(), (value) => {
        expect([toNFC(toNFD(value)), toNFD(toNFC(value))]).toEqual([toNFC(value), toNFD(value)]);
      }),
      { seed: 120602, ...RUNS },
    );
  });

  it('AC-12.4: strings that differ in the case of one ASCII letter stay different', () => {
    const withLetter = fc
      .tuple(normalizationString(), fc.integer({ min: 0, max: 25 }), normalizationString())
      .map(([before, letter, after]) => ({
        lower: `${before}${String.fromCharCode(0x61 + letter)}${after}`,
        upper: `${before}${String.fromCharCode(0x41 + letter)}${after}`,
      }));
    fc.assert(
      fc.property(withLetter, ({ lower, upper }) => {
        expect(toNFC(lower)).not.toBe(toNFC(upper));
        expect(toNFD(lower)).not.toBe(toNFD(upper));
      }),
      { seed: 120603, ...RUNS },
    );
  });
});
