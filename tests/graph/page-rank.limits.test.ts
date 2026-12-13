import { describe, expect, it } from 'vitest';
import { pageRank } from '../../src/graph/page-rank.js';

const CHAIN = new Map([
  ['A', ['B']],
  ['B', ['C']],
  ['C', ['A']],
  ['D', ['A']],
]);

function error(run: () => unknown): unknown {
  try {
    run();
  } catch (caught) {
    return caught;
  }
  return null;
}

describe('PageRank options at their limits (EXT-05)', () => {
  it('accepts the closed bounds damping 0 and 1 and a single iteration', () => {
    expect(pageRank(CHAIN, { damping: 1 }).ranks).toHaveLength(4);
    expect(pageRank(CHAIN, { damping: 0 }).ranks.map(({ rank }) => rank)).toEqual([
      0.25, 0.25, 0.25, 0.25,
    ]);
    const once = pageRank(CHAIN, { maxIterations: 1 });

    expect([once.iterations, once.converged]).toEqual([1, false]);
    expect(once.ranks.map(({ noteId, rank }) => [noteId, Number(rank.toFixed(6))])).toEqual([
      ['A', Number((0.15 / 4 + 0.85 * 0.5).toFixed(6))],
      ['B', Number((0.15 / 4 + 0.85 * 0.25).toFixed(6))],
      ['C', Number((0.15 / 4 + 0.85 * 0.25).toFixed(6))],
      ['D', Number((0.15 / 4).toFixed(6))],
    ]);
  });

  it('names the option and the value it refuses', () => {
    expect(error(() => pageRank(CHAIN, { damping: 1.0001 }))).toEqual(
      new RangeError('PageRank damping must be between 0 and 1, got 1.0001'),
    );
    expect(error(() => pageRank(CHAIN, { damping: -0.1 }))).toEqual(
      new RangeError('PageRank damping must be between 0 and 1, got -0.1'),
    );
    expect(error(() => pageRank(CHAIN, { tolerance: 0 }))).toEqual(
      new RangeError('PageRank tolerance must be a positive number, got 0'),
    );
    expect(error(() => pageRank(CHAIN, { maxIterations: 0 }))).toEqual(
      new RangeError('PageRank maxIterations must be a positive integer, got 0'),
    );
    expect(error(() => pageRank(CHAIN, { maxIterations: 1.5 }))).toEqual(
      new RangeError('PageRank maxIterations must be a positive integer, got 1.5'),
    );
  });
});
