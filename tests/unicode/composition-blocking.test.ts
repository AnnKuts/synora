import { describe, expect, it } from 'vitest';
import { toNFC } from '../../src/unicode/normalization.js';

describe('NFC composition and blocking (AC-12.*, UAX #15 canonical composition)', () => {
  it('lets a second mark compose after the first one has composed with the starter', () => {
    expect(toNFC('e\u0302\u0301')).toBe('\u1EBF');
    expect(toNFC('E\u0302\u0300')).toBe('\u1EC0');
  });

  it('keeps composing after a composed mark when an uncomposed mark of a lower class stands before it', () => {
    expect(toNFC('e\u0316\u0302\u0301')).toBe('\u1EBF\u0316');
  });

  it('blocks a mark when an uncomposed mark of the same class stands between it and the starter', () => {
    expect(toNFC('n\u0302\u0301')).toBe('n\u0302\u0301');
  });

  it('keeps a mark of another class after a composed one when no composition exists', () => {
    expect(toNFC('a\u0328\u0301')).toBe('\u0105\u0301');
  });
});
