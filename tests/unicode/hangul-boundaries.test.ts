import { describe, expect, it } from 'vitest';
import { toNFC } from '../../src/unicode/normalization.js';

const nfc = (...points: number[]) =>
  [...toNFC(String.fromCodePoint(...points))].map((c) => c.codePointAt(0));

describe('NFC composition of Hangul at the edges of the jamo ranges (AC-12.*, Unicode 3.12; checked against String.prototype.normalize)', () => {
  it('composes the last leading consonant and the last vowel, not the code points just past them', () => {
    expect(nfc(0x1112, 0x1161)).toEqual([0xd558]);
    expect(nfc(0x1113, 0x1161)).toEqual([0x1113, 0x1161]);
    expect(nfc(0x1100, 0x1175)).toEqual([0xae30]);
    expect(nfc(0x1100, 0x1176)).toEqual([0x1100, 0x1176]);
  });

  it('adds a trailing consonant only from U+11A8 to U+11C2 and only to an LV syllable', () => {
    expect(nfc(0xac00, 0x11c2)).toEqual([0xac1b]);
    expect(nfc(0xac00, 0x11c3)).toEqual([0xac00, 0x11c3]);
    expect(nfc(0xac00, 0x11a7)).toEqual([0xac00, 0x11a7]);
    expect(nfc(0xac01, 0x11a8)).toEqual([0xac01, 0x11a8]);
    expect(nfc(0xd788, 0x11a8)).toEqual([0xd789]);
    expect(nfc(0xd7a3, 0x11a8)).toEqual([0xd7a3, 0x11a8]);
    expect(nfc(0xd7a4, 0x11a8)).toEqual([0xd7a4, 0x11a8]);
  });
});
