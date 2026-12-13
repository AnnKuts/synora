import { describe, expect, it } from 'vitest';
import { minSharedTags } from '../../src/graph/tag-relations.js';

describe('tag relations: the minSharedTags option (EXT-06)', () => {
  it('defaults to 1 and names the value it refuses', () => {
    expect(minSharedTags()).toBe(1);
    expect(minSharedTags({ minSharedTags: 3 })).toBe(3);
    expect(() => minSharedTags({ minSharedTags: 0 })).toThrow(
      new RangeError('minSharedTags must be an integer of at least 1, got 0'),
    );
    expect(() => minSharedTags({ minSharedTags: 1.5 })).toThrow(
      new RangeError('minSharedTags must be an integer of at least 1, got 1.5'),
    );
  });
});
