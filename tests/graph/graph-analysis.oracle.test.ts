import { describe, expect, it } from 'vitest';
import {
  buildGraph,
  canonicalPartition,
  degrees,
  distances,
  type Edge,
  type EdgeListGraph,
  followsEdges,
  hasDirectedCycle,
  isClosedSimpleCycle,
  isolatedNotes,
  UNREACHABLE,
  weakPartition,
} from './support/oracles.js';

const SEED = 0x5eed;
const GRAPH_COUNT = 400;

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function seededCorpus(): EdgeListGraph[] {
  const random = mulberry32(SEED);
  return Array.from({ length: GRAPH_COUNT }, () => {
    const ids = Array.from({ length: Math.floor(random() * 9) }, (_, i) => `note-${i}`);
    const density = random() * 0.35;
    const edges: Edge[] = [];
    for (const from of ids) {
      for (const to of ids) {
        if (random() < density) {
          edges.push([from, to]);
          if (random() < 0.2) {
            edges.push([from, to]);
          }
        }
      }
    }
    return { ids, edges };
  });
}

describe(`GraphAnalysis against independent oracles (seed ${SEED}, ${GRAPH_COUNT} graphs)`, () => {
  const corpus = seededCorpus();

  it('AC-07.1 … AC-07.5: shortest path lengths match Floyd–Warshall and every path follows the generated edges', () => {
    for (const input of corpus) {
      const { analysis } = buildGraph(input);
      const distance = distances(input);
      for (const from of input.ids) {
        for (const to of input.ids) {
          const path = analysis.findShortestPath(from, to);
          const expected = distance.get(from)?.get(to) ?? UNREACHABLE;
          if (expected === UNREACHABLE) {
            expect(path).toBeNull();
            continue;
          }
          expect(path).not.toBeNull();
          expect((path as string[]).length - 1).toBe(expected);
          expect(path?.[0]).toBe(from);
          expect(path?.at(-1)).toBe(to);
          expect(followsEdges(path as string[], input.edges)).toBe(true);
        }
      }
    }
  });

  it('AC-10.1 … AC-10.4: a cycle is reported exactly when Kahn’s algorithm cannot order all notes, and it is a closed walk over generated edges', () => {
    let cyclic = 0;
    for (const input of corpus) {
      const cycle = buildGraph(input).analysis.findCycle();
      expect(cycle !== null).toBe(hasDirectedCycle(input));
      if (cycle !== null) {
        cyclic++;
        expect(isClosedSimpleCycle(cycle, input.edges)).toBe(true);
      }
    }
    expect(cyclic).toBeGreaterThan(0);
    expect(cyclic).toBeLessThan(corpus.length);
  });

  it('AC-09.1 … AC-09.3: weak components equal the union-find partition of the undirected edge list', () => {
    for (const input of corpus) {
      const components = buildGraph(input).analysis.getWeaklyConnectedComponents();
      expect(canonicalPartition(components)).toEqual(canonicalPartition(weakPartition(input)));
    }
  });

  it('AC-08.1, AC-06.3: isolated notes and degrees match counts taken from the edge list', () => {
    for (const input of corpus) {
      const { graph, analysis } = buildGraph(input);
      expect(new Set(analysis.getIsolatedNotes())).toEqual(new Set(isolatedNotes(input)));
      const expectedDegrees = degrees(input);
      for (const id of input.ids) {
        expect(graph.getDegree(id)).toEqual(expectedDegrees.get(id));
      }
    }
  });
});
