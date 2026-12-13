import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { DuplicateNoteError, UnknownNoteError } from '../../src/graph/errors.js';
import { GraphModel } from '../../src/graph/graph-model.js';
import {
  buildGraph,
  canonicalPartition,
  degrees,
  distances,
  edgeListGraph,
  followsEdges,
  hasDirectedCycle,
  isClosedSimpleCycle,
  isolatedNotes,
  sortedEdgeKeys,
  UNREACHABLE,
  weakPartition,
} from './support/oracles.js';
import { runs } from '../support/property.js';

const POOL = ['a', 'b', 'c', 'd', 'a,b', '"q"'] as const;

type Operation =
  | { kind: 'addNote'; id: string }
  | { kind: 'removeNote'; id: string }
  | { kind: 'addEdge'; from: string; to: string }
  | { kind: 'removeEdge'; from: string; to: string };

const noteId = fc.constantFrom(...POOL);
const operation: fc.Arbitrary<Operation> = fc.oneof(
  noteId.map((id) => ({ kind: 'addNote' as const, id })),
  noteId.map((id) => ({ kind: 'removeNote' as const, id })),
  fc.tuple(noteId, noteId).map(([from, to]) => ({ kind: 'addEdge' as const, from, to })),
  fc.tuple(noteId, noteId).map(([from, to]) => ({ kind: 'removeEdge' as const, from, to })),
);

class ReferenceGraph {
  readonly notes = new Set<string>();
  readonly support = new Map<string, number>();

  apply(op: Operation): 'ok' | 'duplicate' | 'unknown' | boolean {
    switch (op.kind) {
      case 'addNote':
        if (this.notes.has(op.id)) return 'duplicate';
        this.notes.add(op.id);
        return 'ok';
      case 'removeNote': {
        if (!this.notes.has(op.id)) return false;
        this.notes.delete(op.id);
        for (const key of [...this.support.keys()]) {
          const [from, to] = JSON.parse(key) as [string, string];
          if (from === op.id || to === op.id) this.support.delete(key);
        }
        return true;
      }
      case 'addEdge': {
        if (!this.notes.has(op.from) || !this.notes.has(op.to)) return 'unknown';
        const key = JSON.stringify([op.from, op.to]);
        this.support.set(key, (this.support.get(key) ?? 0) + 1);
        return 'ok';
      }
      case 'removeEdge': {
        const key = JSON.stringify([op.from, op.to]);
        const count = this.support.get(key);
        if (count === undefined) return false;
        if (count === 1) this.support.delete(key);
        else this.support.set(key, count - 1);
        return true;
      }
    }
  }

  edges(): Array<[string, string]> {
    return [...this.support.keys()].map((key) => JSON.parse(key) as [string, string]);
  }
}

function applyToModel(
  graph: GraphModel<null>,
  op: Operation,
): 'ok' | 'duplicate' | 'unknown' | boolean {
  try {
    switch (op.kind) {
      case 'addNote':
        graph.addNote(op.id, null);
        return 'ok';
      case 'removeNote':
        return graph.removeNote(op.id);
      case 'addEdge':
        graph.addEdge(op.from, op.to);
        return 'ok';
      case 'removeEdge':
        return graph.removeEdge(op.from, op.to);
    }
  } catch (error) {
    if (error instanceof DuplicateNoteError) return 'duplicate';
    if (error instanceof UnknownNoteError) return 'unknown';
    throw error;
  }
}

describe('GraphModel — model-based property test against a reference multiset of links', () => {
  it('AC-03.4, AC-03.6, AC-03.7, AC-06.1 … AC-06.4: every operation sequence keeps notes, edges, support counts, adjacency and degrees consistent', () => {
    fc.assert(
      fc.property(fc.array(operation, { maxLength: 40, size: 'max' }), (operations) => {
        const graph = new GraphModel<null>();
        const reference = new ReferenceGraph();
        for (const op of operations) {
          expect(applyToModel(graph, op)).toBe(reference.apply(op));

          const edges = reference.edges();
          expect(new Set(graph.getNoteIds())).toEqual(reference.notes);
          expect([graph.noteCount, graph.edgeCount]).toEqual([reference.notes.size, edges.length]);
          expect(sortedEdgeKeys(graph.getEdges())).toEqual(
            sortedEdgeKeys(edges.map(([from, to]) => ({ from, to }))),
          );
          for (const [key, count] of reference.support) {
            const [from, to] = JSON.parse(key) as [string, string];
            expect(graph.getEdgeSupport(from, to)).toBe(count);
          }
          for (const id of reference.notes) {
            expect(new Set(graph.getOutgoing(id))).toEqual(
              new Set(edges.filter(([from]) => from === id).map(([, to]) => to)),
            );
            expect(new Set(graph.getIncoming(id))).toEqual(
              new Set(edges.filter(([, to]) => to === id).map(([from]) => from)),
            );
          }
          const expectedDegrees = degrees({ ids: [...reference.notes], edges });
          for (const id of reference.notes) {
            expect(graph.getDegree(id)).toEqual(expectedDegrees.get(id));
          }
        }
      }),
      runs(20261210, 300),
    );
  });
});

describe('GraphAnalysis — properties against independent oracles on arbitrary note ids', () => {
  it('AC-07.1 … AC-07.5: a returned path starts and ends correctly, follows directed edges and has the Floyd–Warshall length; null exactly when unreachable', () => {
    fc.assert(
      fc.property(
        edgeListGraph().filter((g) => g.ids.length > 0),
        fc.nat(),
        fc.nat(),
        (input, i, j) => {
          const from = input.ids[i % input.ids.length] as string;
          const to = input.ids[j % input.ids.length] as string;
          const path = buildGraph(input).analysis.findShortestPath(from, to);
          const expected = distances(input).get(from)?.get(to) ?? UNREACHABLE;
          if (expected === UNREACHABLE) {
            expect(path).toBeNull();
            return;
          }
          expect(path).not.toBeNull();
          expect(path?.[0]).toBe(from);
          expect(path?.at(-1)).toBe(to);
          expect((path as string[]).length - 1).toBe(expected);
          expect(followsEdges(path as string[], input.edges)).toBe(true);
        },
      ),
      runs(20261211, 300),
    );
  });

  it('AC-10.1 … AC-10.4: findCycle returns a closed simple cycle over existing edges exactly when the graph has a directed cycle', () => {
    fc.assert(
      fc.property(edgeListGraph(), (input) => {
        const cycle = buildGraph(input).analysis.findCycle();
        expect(cycle !== null).toBe(hasDirectedCycle(input));
        if (cycle !== null) {
          expect(isClosedSimpleCycle(cycle, input.edges)).toBe(true);
        }
      }),
      runs(20261212, 300),
    );
  });

  it('AC-09.1 … AC-09.4: weak components form a partition of all notes equal to the union-find partition', () => {
    fc.assert(
      fc.property(edgeListGraph(), (input) => {
        const components = buildGraph(input).analysis.getWeaklyConnectedComponents();
        expect(components.flat()).toHaveLength(input.ids.length);
        expect(components.every((component) => component.length > 0)).toBe(true);
        expect(canonicalPartition(components)).toEqual(canonicalPartition(weakPartition(input)));
      }),
      runs(20261213, 300),
    );
  });

  it('AC-08.1 … AC-08.3: isolated notes are exactly the notes that appear in no edge', () => {
    fc.assert(
      fc.property(edgeListGraph(), (input) => {
        const isolated = buildGraph(input).analysis.getIsolatedNotes();
        expect(new Set(isolated)).toEqual(new Set(isolatedNotes(input)));
        expect(isolated).toHaveLength(new Set(isolated).size);
      }),
      runs(20261214, 300),
    );
  });
});
