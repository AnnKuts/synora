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
  it('accepts damping 0 and a single iteration', () => {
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

  it('reports non-convergence for damping 1 when rank keeps rotating around a periodic graph', () => {
    // D transfers its initial 1/4 to A; that extra mass then rotates A → B → C → A.
    const phases = [
      [0.5, 0.25, 0.25, 0],
      [0.25, 0.5, 0.25, 0],
      [0.25, 0.25, 0.5, 0],
    ];
    for (const maxIterations of [1, 2, 3, 100]) {
      const result = pageRank(CHAIN, { damping: 1, maxIterations });
      expect(result).toEqual({
        ranks: ['A', 'B', 'C', 'D'].map((noteId, index) => ({
          noteId,
          rank: phases[(maxIterations - 1) % 3]?.[index],
        })),
        iterations: maxIterations,
        converged: false,
      });
      expect(result.ranks.reduce((sum, { rank }) => sum + rank, 0)).toBe(1);
    }
  });

  it('converges immediately at damping 1 on a periodic graph whose uniform start is stationary', () => {
    expect(
      pageRank(
        new Map([
          ['A', ['B']],
          ['B', ['A']],
        ]),
        { damping: 1 },
      ),
    ).toEqual({
      ranks: [
        { noteId: 'A', rank: 0.5 },
        { noteId: 'B', rank: 0.5 },
      ],
      iterations: 1,
      converged: true,
    });
  });

  it('requires change strictly below tolerance, not equality (EXT-05.2)', () => {
    const absorbing = new Map([
      ['A', ['B']],
      ['B', ['B']],
    ]);
    // (1/2, 1/2) → (0, 1) has L1 change exactly 1, with no rounding ambiguity.
    const ranks = [
      { noteId: 'A', rank: 0 },
      { noteId: 'B', rank: 1 },
    ];
    expect(pageRank(absorbing, { damping: 1, tolerance: 1, maxIterations: 1 })).toEqual({
      ranks,
      iterations: 1,
      converged: false,
    });
    expect(pageRank(absorbing, { damping: 1, tolerance: 1, maxIterations: 2 })).toEqual({
      ranks,
      iterations: 2,
      converged: true,
    });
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
