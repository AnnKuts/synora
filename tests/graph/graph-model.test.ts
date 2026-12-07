import { describe, expect, it } from 'vitest';
import { DuplicateNoteError, UnknownNoteError } from '../../src/graph/errors.js';
import { GraphModel } from '../../src/graph/graph-model.js';
import { sortedEdgeKeys } from './support/oracles.js';

interface TestNote {
  title: string;
}

function graphWith(ids: string[], edges: Array<[string, string]> = []): GraphModel<TestNote> {
  const graph = new GraphModel<TestNote>();
  for (const id of ids) {
    graph.addNote(id, { title: id });
  }
  for (const [from, to] of edges) {
    graph.addEdge(from, to);
  }
  return graph;
}

function captureError(action: () => unknown): unknown {
  try {
    action();
  } catch (error) {
    return error;
  }
  throw new Error('Expected the action to throw');
}

function expectAdjacencyInvariants(graph: GraphModel<TestNote>): void {
  const edges = graph.getEdges();
  for (const { from, to } of edges) {
    expect(graph.getOutgoing(from)).toContain(to);
    expect(graph.getIncoming(to)).toContain(from);
  }
  for (const id of graph.getNoteIds()) {
    const outgoingEdges = edges.filter((edge) => edge.from === id).map((edge) => edge.to);
    const incomingEdges = edges.filter((edge) => edge.to === id).map((edge) => edge.from);
    expect(new Set(graph.getOutgoing(id))).toEqual(new Set(outgoingEdges));
    expect(new Set(graph.getIncoming(id))).toEqual(new Set(incomingEdges));
    expect(graph.getDegree(id)).toEqual({
      inDegree: incomingEdges.length,
      outDegree: outgoingEdges.length,
    });
  }
  expect(graph.edgeCount).toBe(edges.length);
}

describe('GraphModel — vertices', () => {
  it('AC-03.4, AC-06.4: keeps a note without links as a vertex with empty lists and zero degrees', () => {
    const graph = graphWith(['a.md']);

    expect(graph.getNoteIds()).toEqual(['a.md']);
    expect(graph.getNote('a.md')).toEqual({ title: 'a.md' });
    expect(graph.getOutgoing('a.md')).toEqual([]);
    expect(graph.getIncoming('a.md')).toEqual([]);
    expect(graph.getDegree('a.md')).toEqual({ inDegree: 0, outDegree: 0 });
  });

  it('AC-03.5: stores two notes with the same title under different ids as separate vertices', () => {
    const graph = new GraphModel<TestNote>();
    graph.addNote('cs/Graphs.md', { title: 'Graphs' });
    graph.addNote('math/Graphs.md', { title: 'Graphs' });

    expect(graph.noteCount).toBe(2);
    expect(new Set(graph.getNoteIds())).toEqual(new Set(['cs/Graphs.md', 'math/Graphs.md']));
  });

  it('rejects a second note with an existing id and keeps the original note', () => {
    const graph = graphWith(['a.md']);

    const error = captureError(() => graph.addNote('a.md', { title: 'other' }));

    expect(error).toBeInstanceOf(DuplicateNoteError);
    expect(error).toMatchObject({
      name: 'DuplicateNoteError',
      message: 'Note already exists: a.md',
      noteId: 'a.md',
    });
    expect(graph.getNote('a.md')).toEqual({ title: 'a.md' });
    expect(graph.noteCount).toBe(1);
  });

  it('removes a note together with all incoming, outgoing and self-loop edges', () => {
    const graph = graphWith(
      ['a', 'b', 'c'],
      [
        ['a', 'b'],
        ['b', 'c'],
        ['c', 'b'],
        ['b', 'b'],
        ['a', 'c'],
      ],
    );

    expect(graph.removeNote('b')).toBe(true);

    expect(graph.hasNote('b')).toBe(false);
    expect(graph.getEdges()).toEqual([{ from: 'a', to: 'c' }]);
    expect(graph.getOutgoing('a')).toEqual(['c']);
    expect(graph.getIncoming('c')).toEqual(['a']);
    expect(graph.getOutgoing('c')).toEqual([]);
    expect(graph.getEdgeSupport('a', 'b')).toBe(0);
    expect(graph.getEdgeSupport('b', 'b')).toBe(0);
    expectAdjacencyInvariants(graph);
  });

  it('does not restore edges of a removed note when a note with the same id is added again', () => {
    const graph = graphWith(['a', 'b'], [['a', 'b']]);
    graph.removeNote('b');
    graph.addNote('b', { title: 'b again' });

    expect(graph.hasEdge('a', 'b')).toBe(false);
    expect(graph.getIncoming('b')).toEqual([]);
    graph.addEdge('a', 'b');
    expect(graph.getEdgeSupport('a', 'b')).toBe(1);
  });

  it('reports false when removing a note that does not exist', () => {
    const graph = graphWith(['a']);

    expect(graph.removeNote('missing')).toBe(false);
    expect(graph.getNoteIds()).toEqual(['a']);
  });
});

describe('GraphModel — replacing a note payload', () => {
  it('replaces the payload of an existing note and keeps its edges and support counts', () => {
    const graph = new GraphModel<string>();
    graph.addNote('a', 'old');
    graph.addNote('b', 'b');
    graph.addEdge('b', 'a');
    graph.addEdge('b', 'a');
    graph.addEdge('a', 'a');

    graph.replaceNote('a', 'new');

    expect(graph.getNote('a')).toBe('new');
    expect(sortedEdgeKeys(graph.getEdges())).toEqual(
      sortedEdgeKeys([
        { from: 'a', to: 'a' },
        { from: 'b', to: 'a' },
      ]),
    );
    expect([graph.getEdgeSupport('b', 'a'), graph.getEdgeSupport('a', 'a')]).toEqual([2, 1]);
  });

  it('throws UnknownNoteError for an unknown note without adding it', () => {
    const graph = new GraphModel<string>();

    expect(() => graph.replaceNote('x', 'payload')).toThrowError(new UnknownNoteError('x'));
    expect(graph.hasNote('x')).toBe(false);
  });
});

describe('GraphModel — directed edges', () => {
  it('AC-06.1, AC-06.2: records a directed edge as outgoing for the source and incoming for the target only', () => {
    const graph = graphWith(['a', 'b'], [['a', 'b']]);

    expect(graph.getOutgoing('a')).toEqual(['b']);
    expect(graph.getIncoming('b')).toEqual(['a']);
    expect(graph.getIncoming('a')).toEqual([]);
    expect(graph.getOutgoing('b')).toEqual([]);
    expect(graph.hasEdge('a', 'b')).toBe(true);
    expect(graph.hasEdge('b', 'a')).toBe(false);
  });

  it('AC-03.6: keeps one edge for repeated links and counts their support', () => {
    const graph = graphWith(
      ['a', 'b'],
      [
        ['a', 'b'],
        ['a', 'b'],
        ['a', 'b'],
      ],
    );

    expect(graph.getEdges()).toEqual([{ from: 'a', to: 'b' }]);
    expect(graph.edgeCount).toBe(1);
    expect(graph.getEdgeSupport('a', 'b')).toBe(3);
    expect(graph.getDegree('a')).toEqual({ inDegree: 0, outDegree: 1 });
    expect(graph.getDegree('b')).toEqual({ inDegree: 1, outDegree: 0 });
  });

  it('AC-03.7: stores a self-loop as one outgoing and one incoming edge of the same note', () => {
    const graph = graphWith(['a'], [['a', 'a']]);

    expect(graph.getEdges()).toEqual([{ from: 'a', to: 'a' }]);
    expect(graph.getOutgoing('a')).toEqual(['a']);
    expect(graph.getIncoming('a')).toEqual(['a']);
    expect(graph.getDegree('a')).toEqual({ inDegree: 1, outDegree: 1 });
  });

  it('AC-06.3: degrees equal the number of distinct incoming and outgoing edges', () => {
    const graph = graphWith(
      ['hub', 'x', 'y', 'z'],
      [
        ['hub', 'x'],
        ['hub', 'y'],
        ['hub', 'y'],
        ['z', 'hub'],
        ['x', 'hub'],
        ['x', 'hub'],
      ],
    );

    expect(graph.getDegree('hub')).toEqual({ inDegree: 2, outDegree: 2 });
    expect(graph.getDegree('x')).toEqual({ inDegree: 1, outDegree: 1 });
    expect(graph.getDegree('y')).toEqual({ inDegree: 1, outDegree: 0 });
    expect(graph.getDegree('z')).toEqual({ inDegree: 0, outDegree: 1 });
    expectAdjacencyInvariants(graph);
  });

  it('removes an edge only after its last supporting link is removed', () => {
    const graph = graphWith(
      ['a', 'b'],
      [
        ['a', 'b'],
        ['a', 'b'],
      ],
    );

    expect(graph.removeEdge('a', 'b')).toBe(true);
    expect(graph.hasEdge('a', 'b')).toBe(true);
    expect(graph.getEdgeSupport('a', 'b')).toBe(1);
    expect(graph.getOutgoing('a')).toEqual(['b']);

    expect(graph.removeEdge('a', 'b')).toBe(true);
    expect(graph.hasEdge('a', 'b')).toBe(false);
    expect(graph.getOutgoing('a')).toEqual([]);
    expect(graph.getIncoming('b')).toEqual([]);
    expect(graph.edgeCount).toBe(0);

    expect(graph.removeEdge('a', 'b')).toBe(false);
  });

  it('does not remove the opposite edge when removing one direction', () => {
    const graph = graphWith(
      ['a', 'b'],
      [
        ['a', 'b'],
        ['b', 'a'],
      ],
    );

    graph.removeEdge('a', 'b');

    expect(graph.getEdges()).toEqual([{ from: 'b', to: 'a' }]);
    expectAdjacencyInvariants(graph);
  });

  it('rejects an edge with an unknown endpoint without changing the graph', () => {
    const graph = graphWith(['a']);

    expect(() => graph.addEdge('a', 'missing')).toThrow(UnknownNoteError);
    expect(() => graph.addEdge('missing', 'a')).toThrow('Unknown note: missing');
    expect(graph.getEdges()).toEqual([]);
    expect(graph.getOutgoing('a')).toEqual([]);
    expect(graph.getEdgeSupport('a', 'missing')).toBe(0);
  });

  it('distinguishes edges whose ids would collide under naive string concatenation', () => {
    const graph = graphWith(['a,b', 'c', 'a', 'b,c'], [['a,b', 'c']]);

    expect(graph.hasEdge('a,b', 'c')).toBe(true);
    expect(graph.hasEdge('a', 'b,c')).toBe(false);
    expect(graph.getEdgeSupport('a', 'b,c')).toBe(0);
  });

  it('AC-03.8: lists every vertex and every directed edge', () => {
    const graph = graphWith(
      ['a', 'b', 'c', 'd'],
      [
        ['a', 'b'],
        ['b', 'c'],
        ['c', 'a'],
        ['c', 'c'],
      ],
    );

    expect(new Set(graph.getNoteIds())).toEqual(new Set(['a', 'b', 'c', 'd']));
    expect(sortedEdgeKeys(graph.getEdges())).toEqual(
      sortedEdgeKeys([
        { from: 'a', to: 'b' },
        { from: 'b', to: 'c' },
        { from: 'c', to: 'a' },
        { from: 'c', to: 'c' },
      ]),
    );
    expectAdjacencyInvariants(graph);
  });
});

describe('GraphModel — queries', () => {
  it('throws UnknownNoteError with the note id for adjacency and degree queries of a missing note', () => {
    const graph = graphWith(['a']);

    const errors = [
      captureError(() => graph.getOutgoing('missing')),
      captureError(() => graph.getIncoming('missing')),
      captureError(() => graph.getDegree('missing')),
    ];

    for (const error of errors) {
      expect(error).toBeInstanceOf(UnknownNoteError);
      expect(error).toMatchObject({
        name: 'UnknownNoteError',
        message: 'Unknown note: missing',
        noteId: 'missing',
      });
    }
  });

  it('returns snapshots that callers cannot use to change the graph', () => {
    const graph = graphWith(['a', 'b'], [['a', 'b']]);

    graph.getOutgoing('a').push('a');
    graph.getIncoming('b').length = 0;
    graph.getNoteIds().push('ghost');
    const edges = graph.getEdges();
    (edges[0] as { to: string }).to = 'a';

    expect(graph.getOutgoing('a')).toEqual(['b']);
    expect(graph.getIncoming('b')).toEqual(['a']);
    expect(graph.hasNote('ghost')).toBe(false);
    expect(graph.getEdges()).toEqual([{ from: 'a', to: 'b' }]);
  });

  it('returns an empty graph for a new model', () => {
    const graph = new GraphModel<TestNote>();

    expect(graph.noteCount).toBe(0);
    expect(graph.edgeCount).toBe(0);
    expect(graph.getNoteIds()).toEqual([]);
    expect(graph.getEdges()).toEqual([]);
  });
});
