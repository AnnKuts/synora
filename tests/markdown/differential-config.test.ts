import { describe, expect, it } from 'vitest';
import {
  BLOCK_ACCEPTED_DIFFERENCES,
  BLOCK_ADDED_REFERENCE_TYPES,
  BLOCK_IN_SCOPE_DELTA,
} from './support/differential-block.js';
import {
  BASE_IN_SCOPE_PER_SECTION,
  BASE_REFERENCE_TYPES,
  CROSS_IN_SCOPE_DELTA,
} from './support/differential-config.js';
import {
  INLINE_ACCEPTED_WIKI_LINK_DIFFERENCES,
  INLINE_ADDED_REFERENCE_TYPES,
  INLINE_IN_SCOPE_DELTA,
  inlineAcceptedDifferences,
} from './support/differential-inline.js';

describe('differential config: frozen base, block delta (MD-02) and inline delta (MD-01)', () => {
  it('keeps the frozen pre-split base: 14 reference types and 347 in-scope examples', () => {
    expect(BASE_REFERENCE_TYPES).toHaveLength(14);
    expect(new Set(BASE_REFERENCE_TYPES).size).toBe(14);
    expect(Object.values(BASE_IN_SCOPE_PER_SECTION).reduce((sum, count) => sum + count, 0)).toBe(
      347,
    );
  });

  it('lets each line add only types that neither the base nor the other line has', () => {
    const base = new Set(BASE_REFERENCE_TYPES);
    expect(BLOCK_ADDED_REFERENCE_TYPES.filter((type) => base.has(type))).toEqual([]);
    expect(INLINE_ADDED_REFERENCE_TYPES.filter((type) => base.has(type))).toEqual([]);
    expect(
      BLOCK_ADDED_REFERENCE_TYPES.filter((type) => INLINE_ADDED_REFERENCE_TYPES.includes(type)),
    ).toEqual([]);
  });

  it('keeps accepted-difference names unique across the lines', () => {
    const names = [
      ...BLOCK_ACCEPTED_DIFFERENCES,
      ...inlineAcceptedDifferences(() => false),
      ...INLINE_ACCEPTED_WIKI_LINK_DIFFERENCES,
    ].map((difference) => difference.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it('never lets base plus deltas drop a section below zero examples', () => {
    const sections = new Set([
      ...Object.keys(BASE_IN_SCOPE_PER_SECTION),
      ...Object.keys(BLOCK_IN_SCOPE_DELTA),
      ...Object.keys(INLINE_IN_SCOPE_DELTA),
      ...Object.keys(CROSS_IN_SCOPE_DELTA),
    ]);
    for (const section of sections) {
      const total =
        (BASE_IN_SCOPE_PER_SECTION[section] ?? 0) +
        (BLOCK_IN_SCOPE_DELTA[section] ?? 0) +
        (INLINE_IN_SCOPE_DELTA[section] ?? 0) +
        (CROSS_IN_SCOPE_DELTA[section] ?? 0);
      expect([section, total >= 0]).toEqual([section, true]);
    }
  });
});
