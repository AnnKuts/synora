import { describe, expect, it } from 'vitest';
import { buildGraph } from './support/oracles.js';

function analysisOf(ids: string[], edges: Array<[string, string]>) {
  return buildGraph({ ids, edges }).analysis;
}

function allCycles(ids: string[], edges: Array<[string, string]>): string[][] {
  return [...analysisOf(ids, edges).iterateElementaryCycles()];
}

describe('GraphAnalysis — strongly connected components (iterative Tarjan, extension x4)', () => {
  it('groups notes that reach each other, keeps every other note alone and orders members and components by NoteId', () => {
    const analysis = analysisOf(
      ['e', 'd', 'c', 'b', 'a', 'f'],
      [
        ['a', 'b'],
        ['b', 'c'],
        ['c', 'a'],
        ['c', 'd'],
        ['d', 'e'],
        ['e', 'd'],
        ['f', 'f'],
      ],
    );

    expect(analysis.getStronglyConnectedComponents()).toEqual([['a', 'b', 'c'], ['d', 'e'], ['f']]);
  });

  it('does not join notes connected only one way or only when directions are ignored', () => {
    const analysis = analysisOf(
      ['a', 'b', 'c'],
      [
        ['a', 'b'],
        ['c', 'b'],
      ],
    );

    expect(analysis.getStronglyConnectedComponents()).toEqual([['a'], ['b'], ['c']]);
    expect(analysis.getWeaklyConnectedComponents()).toEqual([['a', 'b', 'c']]);
  });

  it('returns no components for an empty graph', () => {
    expect(analysisOf([], []).getStronglyConnectedComponents()).toEqual([]);
  });

  it('handles a ring of 20,000 notes and a chain of 20,000 notes without recursion limits', () => {
    const ids = Array.from({ length: 20_000 }, (_, index) => `n${String(index).padStart(5, '0')}`);
    const chain = ids.slice(1).map((id, index): [string, string] => [ids[index] as string, id]);
    const ring: Array<[string, string]> = [...chain, [ids.at(-1) as string, ids[0] as string]];

    expect(analysisOf(ids, ring).getStronglyConnectedComponents()).toEqual([ids]);
    expect(allCycles(ids, ring)).toEqual([[...ids, ids[0]]]);
    expect(analysisOf(ids, chain).getStronglyConnectedComponents()).toEqual(ids.map((id) => [id]));
    expect(allCycles(ids, chain)).toEqual([]);
  });
});

describe('GraphAnalysis — elementary cycles (Johnson, lazy, extension x4)', () => {
  it('lists every elementary cycle once, starting at its smallest note, closed like findCycle()', () => {
    expect(
      allCycles(
        ['a', 'b', 'c', 'd'],
        [
          ['a', 'b'],
          ['b', 'a'],
          ['b', 'c'],
          ['c', 'a'],
          ['c', 'c'],
          ['d', 'a'],
        ],
      ),
    ).toEqual([
      ['a', 'b', 'a'],
      ['a', 'b', 'c', 'a'],
      ['c', 'c'],
    ]);
  });

  it('finds all five cycles of a complete graph on three notes and none in an acyclic diamond', () => {
    const complete: Array<[string, string]> = [
      ['a', 'b'],
      ['a', 'c'],
      ['b', 'a'],
      ['b', 'c'],
      ['c', 'a'],
      ['c', 'b'],
    ];

    expect(allCycles(['a', 'b', 'c'], complete)).toEqual([
      ['a', 'b', 'a'],
      ['a', 'b', 'c', 'a'],
      ['a', 'c', 'a'],
      ['a', 'c', 'b', 'a'],
      ['b', 'c', 'b'],
    ]);
    expect(
      allCycles(
        ['a', 'b', 'c', 'd'],
        [
          ['a', 'b'],
          ['a', 'c'],
          ['b', 'd'],
          ['c', 'd'],
        ],
      ),
    ).toEqual([]);
  });

  it('produces cycles lazily: the first ones of a complete graph on 12 notes arrive without enumerating all', () => {
    const ids = Array.from({ length: 12 }, (_, index) => String.fromCharCode(97 + index));
    const edges = ids.flatMap((from) =>
      ids.filter((to) => to !== from).map((to): [string, string] => [from, to]),
    );
    const cycles = analysisOf(ids, edges).iterateElementaryCycles();

    const first = [cycles.next().value, cycles.next().value, cycles.next().value];

    expect(first).toEqual([
      ['a', 'b', 'a'],
      ['a', 'b', 'c', 'a'],
      ['a', 'b', 'c', 'd', 'a'],
    ]);
  });

  it('keeps enumerating the graph it started with when the graph changes during iteration', () => {
    const { graph, analysis } = buildGraph({
      ids: ['a', 'b'],
      edges: [
        ['a', 'b'],
        ['b', 'a'],
        ['b', 'b'],
      ],
    });
    const cycles = analysis.iterateElementaryCycles();

    graph.removeEdge('b', 'a');

    expect([...cycles]).toEqual([
      ['a', 'b', 'a'],
      ['b', 'b'],
    ]);
    expect([...analysis.iterateElementaryCycles()]).toEqual([['b', 'b']]);
  });
});
