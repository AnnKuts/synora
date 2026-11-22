import { describe, expect, it } from 'vitest';
import { UnknownNoteError } from '../../src/graph/errors.js';
import type { GraphAnalysis } from '../../src/graph/graph-analysis.js';
import type { GraphModel } from '../../src/graph/graph-model.js';
import {
  buildGraph,
  canonicalPartition,
  type Edge,
  followsEdges,
  isClosedSimpleCycle,
} from './support/oracles.js';

function analysisOf(
  ids: string[],
  edges: Edge[] = [],
): { graph: GraphModel<null>; analysis: GraphAnalysis; edges: Edge[] } {
  return { ...buildGraph({ ids, edges }), edges };
}

function expectCycleOver(cycle: string[] | null, edges: Edge[], notes: string[]): void {
  expect(cycle).not.toBeNull();
  expect(isClosedSimpleCycle(cycle as string[], edges)).toBe(true);
  expect(new Set((cycle as string[]).slice(0, -1))).toEqual(new Set(notes));
}

describe('GraphAnalysis — shortest path (BFS)', () => {
  it('AC-07.1: returns the source and target of a direct edge', () => {
    const { analysis } = analysisOf(['a', 'b'], [['a', 'b']]);

    expect(analysis.findShortestPath('a', 'b')).toEqual(['a', 'b']);
  });

  it('AC-07.1, AC-07.3: returns every intermediate note of a two-hop path in order', () => {
    const { analysis, edges } = analysisOf(
      ['a', 'b', 'c'],
      [
        ['a', 'b'],
        ['b', 'c'],
      ],
    );

    const path = analysis.findShortestPath('a', 'c');

    expect(path).toEqual(['a', 'b', 'c']);
    expect(followsEdges(path as string[], edges)).toBe(true);
  });

  it('AC-07.2: prefers a shortcut added after a longer chain', () => {
    const { analysis } = analysisOf(
      ['a', 'b', 'c', 'd'],
      [
        ['a', 'b'],
        ['b', 'c'],
        ['c', 'd'],
        ['a', 'd'],
      ],
    );

    expect(analysis.findShortestPath('a', 'd')).toEqual(['a', 'd']);
  });

  it('AC-07.2, AC-07.3: returns one of several equally short paths with minimal length', () => {
    const { analysis, edges } = analysisOf(
      ['s', 'x', 'y', 't', 'long1', 'long2'],
      [
        ['s', 'long1'],
        ['long1', 'long2'],
        ['long2', 't'],
        ['s', 'x'],
        ['s', 'y'],
        ['x', 't'],
        ['y', 't'],
      ],
    );

    const path = analysis.findShortestPath('s', 't') as string[];

    expect(path).toHaveLength(3);
    expect(path[0]).toBe('s');
    expect(path[2]).toBe('t');
    expect(['x', 'y']).toContain(path[1]);
    expect(followsEdges(path, edges)).toBe(true);
  });

  it('AC-07.1, AC-07.5: does not walk edges backwards', () => {
    const { analysis } = analysisOf(
      ['a', 'b', 'c'],
      [
        ['a', 'b'],
        ['c', 'b'],
      ],
    );

    expect(analysis.findShortestPath('b', 'a')).toBeNull();
    expect(analysis.findShortestPath('a', 'c')).toBeNull();
  });

  it('AC-07.4: returns a single-note path for identical start and end, with or without a self-loop', () => {
    const { analysis } = analysisOf(['a', 'b'], [['b', 'b']]);

    expect(analysis.findShortestPath('a', 'a')).toEqual(['a']);
    expect(analysis.findShortestPath('b', 'b')).toEqual(['b']);
  });

  it('AC-07.5: returns null between disconnected parts of a graph that contains a cycle', () => {
    const { analysis } = analysisOf(
      ['a', 'b', 'c'],
      [
        ['a', 'b'],
        ['b', 'a'],
      ],
    );

    expect(analysis.findShortestPath('a', 'c')).toBeNull();
  });

  it('throws UnknownNoteError for an unknown start or end note', () => {
    const { analysis } = analysisOf(['a']);

    expect(() => analysis.findShortestPath('missing', 'a')).toThrow(UnknownNoteError);
    expect(() => analysis.findShortestPath('a', 'missing')).toThrow('Unknown note: missing');
  });

  it('finds a path through a long chain without recursion limits', () => {
    const ids = Array.from({ length: 20_000 }, (_, i) => `n${i}`);
    const edges = ids.slice(1).map((id, i): [string, string] => [`n${i}`, id]);
    const { analysis } = analysisOf(ids, edges);

    const path = analysis.findShortestPath('n0', 'n19999');

    expect(path).toEqual(ids);
  });
});

describe('GraphAnalysis — isolated notes', () => {
  it('AC-08.1, AC-08.2: lists exactly the notes without incoming and outgoing edges', () => {
    const { analysis } = analysisOf(
      ['a', 'b', 'lonely', 'loop', 'alone'],
      [
        ['a', 'b'],
        ['loop', 'loop'],
      ],
    );

    expect(new Set(analysis.getIsolatedNotes())).toEqual(new Set(['lonely', 'alone']));
  });

  it('AC-08.1: does not treat a note with only incoming or only outgoing edges as isolated', () => {
    const { analysis } = analysisOf(['source', 'target'], [['source', 'target']]);

    expect(analysis.getIsolatedNotes()).toEqual([]);
  });

  it('AC-08.3: returns an empty list when every note has a link, including a lone self-loop', () => {
    const { analysis } = analysisOf(
      ['a', 'b', 'c'],
      [
        ['a', 'b'],
        ['c', 'c'],
      ],
    );

    expect(analysis.getIsolatedNotes()).toEqual([]);
  });

  it('reflects edge removal: a note becomes isolated after its last edge is removed', () => {
    const { graph, analysis } = analysisOf(['a', 'b'], [['a', 'b']]);

    graph.removeEdge('a', 'b');

    expect(new Set(analysis.getIsolatedNotes())).toEqual(new Set(['a', 'b']));
  });
});

describe('GraphAnalysis — weakly connected components', () => {
  it('AC-09.1, AC-09.3, AC-09.4: groups notes regardless of edge direction and keeps isolated notes as singletons', () => {
    const { analysis } = analysisOf(
      ['a', 'b', 'c', 'd', 'e', 'f'],
      [
        ['a', 'b'],
        ['c', 'b'],
        ['e', 'd'],
      ],
    );

    expect(canonicalPartition(analysis.getWeaklyConnectedComponents())).toEqual(
      canonicalPartition([['a', 'b', 'c'], ['d', 'e'], ['f']]),
    );
  });

  it('AC-09.1: joins notes that are connected only through incoming edges of the start note', () => {
    const { analysis } = analysisOf(
      ['start', 'p', 'q'],
      [
        ['p', 'start'],
        ['q', 'p'],
      ],
    );

    expect(canonicalPartition(analysis.getWeaklyConnectedComponents())).toEqual(
      canonicalPartition([['start', 'p', 'q']]),
    );
  });

  it('AC-09.2: places every note in exactly one component', () => {
    const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
    const { analysis } = analysisOf(ids, [
      ['a', 'b'],
      ['b', 'a'],
      ['c', 'c'],
      ['d', 'e'],
      ['f', 'e'],
      ['g', 'a'],
    ]);

    const components = analysis.getWeaklyConnectedComponents();
    const members = components.flat();

    expect(members).toHaveLength(ids.length);
    expect(new Set(members)).toEqual(new Set(ids));
    expect(canonicalPartition(components)).toEqual(
      canonicalPartition([['a', 'b', 'g'], ['c'], ['d', 'e', 'f']]),
    );
  });

  it('splits a component after the only connecting edge is removed', () => {
    const { graph, analysis } = analysisOf(
      ['a', 'b', 'c'],
      [
        ['a', 'b'],
        ['b', 'c'],
      ],
    );

    graph.removeEdge('b', 'c');

    expect(canonicalPartition(analysis.getWeaklyConnectedComponents())).toEqual(
      canonicalPartition([['a', 'b'], ['c']]),
    );
  });

  it('returns no components for an empty graph', () => {
    const { analysis } = analysisOf([]);

    expect(analysis.getWeaklyConnectedComponents()).toEqual([]);
    expect(analysis.getIsolatedNotes()).toEqual([]);
  });
});

describe('GraphAnalysis — directed cycles (DFS)', () => {
  it('AC-10.1, AC-10.2: returns a closed chain along directed edges for a cycle reached through a tail', () => {
    const { analysis, edges } = analysisOf(
      ['tail', 'a', 'b', 'c'],
      [
        ['tail', 'a'],
        ['a', 'b'],
        ['b', 'c'],
        ['c', 'a'],
      ],
    );

    expectCycleOver(analysis.findCycle(), edges, ['a', 'b', 'c']);
  });

  it('AC-10.3: reports a self-loop as a cycle of length one', () => {
    const { analysis } = analysisOf(
      ['a', 'b'],
      [
        ['a', 'b'],
        ['b', 'b'],
      ],
    );

    expect(analysis.findCycle()).toEqual(['b', 'b']);
  });

  it('AC-10.2: finds a two-note cycle', () => {
    const { analysis, edges } = analysisOf(
      ['a', 'b'],
      [
        ['a', 'b'],
        ['b', 'a'],
      ],
    );

    expectCycleOver(analysis.findCycle(), edges, ['a', 'b']);
  });

  it('AC-10.1, AC-10.4: returns null for a cycle that exists only when directions are ignored', () => {
    const { analysis } = analysisOf(
      ['a', 'b', 'c'],
      [
        ['a', 'b'],
        ['a', 'c'],
        ['c', 'b'],
      ],
    );

    expect(analysis.findCycle()).toBeNull();
  });

  it('AC-10.4: returns null for an acyclic graph with shared descendants and for an empty graph', () => {
    const diamond = analysisOf(
      ['top', 'left', 'right', 'bottom', 'below'],
      [
        ['top', 'left'],
        ['top', 'right'],
        ['left', 'bottom'],
        ['right', 'bottom'],
        ['bottom', 'below'],
      ],
    );

    expect(diamond.analysis.findCycle()).toBeNull();
    expect(analysisOf([]).analysis.findCycle()).toBeNull();
  });

  it('AC-10.2: finds a cycle that is not reachable from the first explored notes', () => {
    const { analysis, edges } = analysisOf(
      ['a', 'b', 'c', 'd'],
      [
        ['a', 'b'],
        ['b', 'c'],
        ['d', 'c'],
        ['c', 'd'],
      ],
    );

    expectCycleOver(analysis.findCycle(), edges, ['c', 'd']);
  });

  it('returns null after the edge that closed the only cycle is removed', () => {
    const { graph, analysis } = analysisOf(
      ['a', 'b', 'c'],
      [
        ['a', 'b'],
        ['b', 'c'],
        ['c', 'a'],
      ],
    );

    graph.removeEdge('c', 'a');

    expect(analysis.findCycle()).toBeNull();
  });

  it('closes a cycle through a long chain without recursion limits', () => {
    const ids = Array.from({ length: 20_000 }, (_, i) => `n${i}`);
    const edges = ids.slice(1).map((id, i): [string, string] => [`n${i}`, id]);
    edges.push(['n19999', 'n0']);
    const { analysis } = analysisOf(ids, edges);

    expectCycleOver(analysis.findCycle(), edges, ids);
  });
});

describe('GraphAnalysis — traversal cost', () => {
  it('AC-07.2, AC-10.4: completes on a ladder of 40 diamonds (2^40 distinct paths) in both insertion orders, finding no cycle and an 80-edge shortest path', () => {
    const ids = ['n0'];
    const edges: Edge[] = [];
    for (let i = 0; i < 40; i++) {
      ids.push(`l${i}`, `r${i}`, `n${i + 1}`);
      edges.push(
        [`n${i}`, `l${i}`],
        [`n${i}`, `r${i}`],
        [`l${i}`, `n${i + 1}`],
        [`r${i}`, `n${i + 1}`],
      );
    }
    for (const order of [ids, [...ids].reverse()]) {
      const { analysis } = analysisOf(order, edges);

      expect(analysis.findCycle()).toBeNull();
      expect(analysis.findShortestPath('n0', 'n40')).toHaveLength(81);
    }
  });
});

describe('GraphAnalysis — read-only behaviour', () => {
  it('does not change notes or edges when running every analysis', () => {
    const { graph, analysis } = analysisOf(
      ['a', 'b', 'c', 'd'],
      [
        ['a', 'b'],
        ['b', 'a'],
        ['c', 'c'],
      ],
    );
    const notesBefore = graph.getNoteIds();
    const edgesBefore = graph.getEdges();

    analysis.findShortestPath('a', 'b');
    analysis.findShortestPath('a', 'd');
    analysis.findCycle();
    analysis.getIsolatedNotes();
    analysis.getWeaklyConnectedComponents();

    expect(graph.getNoteIds()).toEqual(notesBefore);
    expect(graph.getEdges()).toEqual(edgesBefore);
    expect(graph.getEdgeSupport('a', 'b')).toBe(1);
  });
});
