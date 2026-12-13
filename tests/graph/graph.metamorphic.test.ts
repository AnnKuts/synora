import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  buildGraph,
  canonicalPartition,
  type Edge,
  edgeListGraph,
  type EdgeListGraph,
  sortedEdgeKeys,
} from './support/oracles.js';
import { runs } from '../support/property.js';
import { scaled } from '../support/timeouts.js';

interface Observation {
  edges: string[];
  degrees: Record<string, string>;
  pathLengths: Record<string, number | null>;
  components: string[];
  isolated: string[];
  hasCycle: boolean;
}

function observe(input: EdgeListGraph, rename: (id: string) => string = (id) => id): Observation {
  const { graph, analysis } = buildGraph(input);
  const pathLengths: Record<string, number | null> = {};
  for (const from of input.ids) {
    for (const to of input.ids) {
      const path = analysis.findShortestPath(from, to);
      pathLengths[JSON.stringify([rename(from), rename(to)])] =
        path === null ? null : path.length - 1;
    }
  }
  return {
    edges: sortedEdgeKeys(
      graph.getEdges().map(({ from, to }) => ({ from: rename(from), to: rename(to) })),
    ),
    degrees: Object.fromEntries(
      input.ids.map((id) => {
        const { inDegree, outDegree } = graph.getDegree(id);
        return [rename(id), `${inDegree}/${outDegree}`];
      }),
    ),
    pathLengths,
    components: canonicalPartition(
      analysis.getWeaklyConnectedComponents().map((component) => component.map(rename)),
    ),
    isolated: analysis.getIsolatedNotes().map(rename).sort(),
    hasCycle: analysis.findCycle() !== null,
  };
}

const graphWithShuffle = edgeListGraph().chain((input) =>
  fc
    .tuple(
      fc.shuffledSubarray(input.ids, { minLength: input.ids.length }),
      fc.shuffledSubarray(input.edges, { minLength: input.edges.length }),
    )
    .map(([ids, edges]) => ({ input, shuffled: { ids, edges } })),
);

describe('Graph Model and Graph Analysis — metamorphic relations', () => {
  it(
    'insertion order of notes and links does not change any result',
    () => {
      fc.assert(
        fc.property(graphWithShuffle, ({ input, shuffled }) => {
          expect(observe(shuffled)).toEqual(observe(input));
        }),
        runs(20261220, 200),
      );
    },
    scaled(30_000),
  );

  it(
    'renaming notes by a bijection renames every result accordingly',
    () => {
      fc.assert(
        fc.property(edgeListGraph(), (input) => {
          const rename = (id: string): string =>
            `renamed:${[...id].reverse().join('')}:${id.length}`;
          const renamed: EdgeListGraph = {
            ids: input.ids.map(rename),
            edges: input.edges.map(([from, to]): Edge => [rename(from), rename(to)]),
          };
          expect(observe(renamed)).toEqual(observe(input, rename));
        }),
        runs(20261221, 200),
      );
    },
    scaled(30_000),
  );

  it(
    'AC-03.6: repeating existing links does not change edges, degrees or analysis results',
    () => {
      fc.assert(
        fc.property(
          edgeListGraph().chain((input) =>
            fc.subarray(input.edges).map((repeated) => ({ input, repeated })),
          ),
          ({ input, repeated }) => {
            const withRepeats = {
              ids: input.ids,
              edges: [...input.edges, ...repeated, ...repeated],
            };
            expect(observe(withRepeats)).toEqual(observe(input));
          },
        ),
        runs(20261222, 200),
      );
    },
    scaled(30_000),
  );

  it(
    'reversing every edge keeps components, isolated notes and cycle existence, swaps degrees and reverses path lengths',
    () => {
      fc.assert(
        fc.property(edgeListGraph(), (input) => {
          const original = observe(input);
          const reversed = observe({
            ids: input.ids,
            edges: input.edges.map(([from, to]): Edge => [to, from]),
          });

          expect(reversed.components).toEqual(original.components);
          expect(reversed.isolated).toEqual(original.isolated);
          expect(reversed.hasCycle).toBe(original.hasCycle);
          for (const id of input.ids) {
            const [inDegree, outDegree] = (original.degrees[id] as string).split('/');
            expect(reversed.degrees[id]).toBe(`${outDegree}/${inDegree}`);
          }
          for (const from of input.ids) {
            for (const to of input.ids) {
              expect(reversed.pathLengths[JSON.stringify([to, from])]).toBe(
                original.pathLengths[JSON.stringify([from, to])],
              );
            }
          }
        }),
        runs(20261223, 200),
      );
    },
    scaled(30_000),
  );

  it(
    'AC-08.1, AC-09.3: adding a note without links adds one singleton component and one isolated note and changes nothing else',
    () => {
      fc.assert(
        fc.property(edgeListGraph(), (input) => {
          const extra = `isolated:${input.ids.join('').length}:${input.ids.length}`;
          fc.pre(!input.ids.includes(extra));
          const before = observe(input);
          const after = observe({ ids: [...input.ids, extra], edges: input.edges });

          expect(after.edges).toEqual(before.edges);
          expect(after.hasCycle).toBe(before.hasCycle);
          expect(after.components).toEqual(
            canonicalPartition([
              ...before.components.map((c) => JSON.parse(c) as string[]),
              [extra],
            ]),
          );
          expect(after.isolated).toEqual([...before.isolated, extra].sort());
          for (const [pair, length] of Object.entries(before.pathLengths)) {
            expect(after.pathLengths[pair]).toBe(length);
          }
          expect(after.pathLengths[JSON.stringify([extra, extra])]).toBe(0);
        }),
        runs(20261224, 200),
      );
    },
    scaled(30_000),
  );

  it(
    'adding a link and removing it again restores every result',
    () => {
      fc.assert(
        fc.property(
          edgeListGraph().filter((g) => g.ids.length > 0),
          fc.nat(),
          fc.nat(),
          (input, i, j) => {
            const from = input.ids[i % input.ids.length] as string;
            const to = input.ids[j % input.ids.length] as string;
            const { graph, analysis } = buildGraph(input);
            const supportBefore = graph.getEdgeSupport(from, to);
            const edgesBefore = sortedEdgeKeys(graph.getEdges());
            const componentsBefore = canonicalPartition(analysis.getWeaklyConnectedComponents());
            const cycleBefore = analysis.findCycle() !== null;

            graph.addEdge(from, to);
            graph.removeEdge(from, to);

            expect(graph.getEdgeSupport(from, to)).toBe(supportBefore);
            expect(sortedEdgeKeys(graph.getEdges())).toEqual(edgesBefore);
            expect(canonicalPartition(analysis.getWeaklyConnectedComponents())).toEqual(
              componentsBefore,
            );
            expect(analysis.findCycle() !== null).toBe(cycleBefore);
          },
        ),
        runs(20261225, 200),
      );
    },
    scaled(30_000),
  );
});
