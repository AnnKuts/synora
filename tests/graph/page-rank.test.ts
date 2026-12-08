import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { PAGE_RANK_DEFAULTS } from '../../src/graph/page-rank.js';
import { runs } from '../support/property.js';
import { buildGraph, type EdgeListGraph, edgeListGraph, uniqueEdges } from './support/oracles.js';

function ranksOf(input: EdgeListGraph, damping = 0.85) {
  return buildGraph(input).analysis.getPageRank({ damping, maxIterations: 10_000 });
}

function linearSystemRanks({ ids, edges }: EdgeListGraph, damping: number): Map<string, number> {
  const n = ids.length;
  const unique = uniqueEdges(edges);
  const index = new Map(ids.map((id, position) => [id, position]));
  const matrix: number[][] = ids.map((_, row) => ids.map((__, column) => (row === column ? 1 : 0)));
  for (const source of ids) {
    const out = unique.filter(([from]) => from === source).map(([, to]) => to);
    const column = index.get(source) as number;
    const targets = out.length === 0 ? ids : out;
    for (const target of targets) {
      const row = matrix[index.get(target) as number] as number[];
      row[column] = (row[column] as number) - damping / targets.length;
    }
  }
  const rhs = ids.map(() => (1 - damping) / n);
  for (let pivot = 0; pivot < n; pivot++) {
    let best = pivot;
    for (let row = pivot + 1; row < n; row++) {
      if (Math.abs(matrix[row]?.[pivot] as number) > Math.abs(matrix[best]?.[pivot] as number)) {
        best = row;
      }
    }
    [matrix[pivot], matrix[best]] = [matrix[best] as number[], matrix[pivot] as number[]];
    [rhs[pivot], rhs[best]] = [rhs[best] as number, rhs[pivot] as number];
    for (let row = 0; row < n; row++) {
      if (row === pivot) continue;
      const factor = (matrix[row]?.[pivot] as number) / (matrix[pivot]?.[pivot] as number);
      for (let column = pivot; column < n; column++) {
        (matrix[row] as number[])[column] =
          (matrix[row]?.[column] as number) - factor * (matrix[pivot]?.[column] as number);
      }
      rhs[row] = (rhs[row] as number) - factor * (rhs[pivot] as number);
    }
  }
  return new Map(ids.map((id, row) => [id, (rhs[row] as number) / (matrix[row]?.[row] as number)]));
}

describe('GraphAnalysis — PageRank by power iteration (extension x5)', () => {
  it('matches a hand-computed result: with a → b and damping 0.85, a has 20/57 and the dangling b redistributes its rank', () => {
    const result = ranksOf({ ids: ['b', 'a'], edges: [['a', 'b']] });

    expect(result.converged).toBe(true);
    expect(result.ranks.map((rank) => rank.noteId)).toEqual(['a', 'b']);
    expect(result.ranks[0]?.rank).toBeCloseTo(20 / 57, 9);
    expect(result.ranks[1]?.rank).toBeCloseTo(37 / 57, 9);
  });

  it('uses damping 0.85, tolerance 1e-10 and at most 100 iterations by default', () => {
    expect(PAGE_RANK_DEFAULTS).toEqual({ damping: 0.85, tolerance: 1e-10, maxIterations: 100 });
    const result = buildGraph({
      ids: ['a', 'b', 'c'],
      edges: [
        ['a', 'b'],
        ['b', 'c'],
        ['c', 'a'],
      ],
    }).analysis.getPageRank();

    expect(result).toEqual({
      ranks: [
        { noteId: 'a', rank: 1 / 3 },
        { noteId: 'b', rank: 1 / 3 },
        { noteId: 'c', rank: 1 / 3 },
      ],
      iterations: 1,
      converged: true,
    });
  });

  it('gives every note the same rank with damping 0 and returns no ranks for an empty graph', () => {
    expect(
      ranksOf({ ids: ['a', 'b', 'c'], edges: [['a', 'b']] }, 0).ranks.map((r) => r.rank),
    ).toEqual([1 / 3, 1 / 3, 1 / 3]);
    expect(buildGraph({ ids: [], edges: [] }).analysis.getPageRank()).toEqual({
      ranks: [],
      iterations: 0,
      converged: true,
    });
  });

  it('stops at the iteration cap and reports that it did not converge', () => {
    const result = buildGraph({
      ids: ['a', 'b', 'c'],
      edges: [
        ['a', 'b'],
        ['a', 'c'],
        ['b', 'c'],
      ],
    }).analysis.getPageRank({ maxIterations: 3, tolerance: 1e-15 });

    expect([result.iterations, result.converged]).toEqual([3, false]);
    expect(result.ranks.reduce((sum, rank) => sum + rank.rank, 0)).toBeCloseTo(1, 12);
  });

  it('rejects a damping outside [0, 1], a non-positive tolerance and a non-integer iteration cap', () => {
    const { analysis } = buildGraph({ ids: ['a'], edges: [] });

    for (const options of [
      { damping: -0.1 },
      { damping: 1.5 },
      { damping: Number.NaN },
      { tolerance: 0 },
      { tolerance: Number.POSITIVE_INFINITY },
      { maxIterations: 0 },
      { maxIterations: 2.5 },
    ]) {
      expect(() => analysis.getPageRank(options)).toThrow(RangeError);
    }
  });
});

describe('PageRank against an independent linear-system oracle (extension x5)', () => {
  it('equals the solution of (I − dM) r = (1 − d)/n on generated graphs with self-loops and dangling notes', () => {
    fc.assert(
      fc.property(edgeListGraph(7), fc.constantFrom(0, 0.5, 0.85, 0.95), (input, damping) => {
        fc.pre(input.ids.length > 0);
        const result = ranksOf(input, damping);
        const expected = linearSystemRanks(input, damping);

        expect(result.converged).toBe(true);
        expect(result.ranks.map((rank) => rank.noteId)).toEqual([...input.ids].sort());
        for (const { noteId, rank } of result.ranks) {
          expect(Math.abs(rank - (expected.get(noteId) as number))).toBeLessThan(1e-8);
        }
        expect(Math.abs(result.ranks.reduce((sum, rank) => sum + rank.rank, 0) - 1)).toBeLessThan(
          1e-9,
        );
      }),
      runs(20261270, 400),
    );
  });

  it('renaming notes does not change their ranks', () => {
    fc.assert(
      fc.property(edgeListGraph(7), (input) => {
        fc.pre(input.ids.length > 0);
        const rename = new Map(
          input.ids.map((id, position) => [id, `${input.ids.length - position}~${id}`]),
        );
        const renamed: EdgeListGraph = {
          ids: input.ids.map((id) => rename.get(id) as string),
          edges: input.edges.map(([from, to]) => [
            rename.get(from) as string,
            rename.get(to) as string,
          ]),
        };
        const original = new Map(ranksOf(input).ranks.map((r) => [r.noteId, r.rank]));
        const after = new Map(ranksOf(renamed).ranks.map((r) => [r.noteId, r.rank]));

        for (const id of input.ids) {
          expect(
            Math.abs(
              (original.get(id) as number) - (after.get(rename.get(id) as string) as number),
            ),
          ).toBeLessThan(1e-12);
        }
      }),
      runs(20261271, 300),
    );
  });
});
