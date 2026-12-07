import fc from 'fast-check';
import { GraphAnalysis } from '../../../src/graph/graph-analysis.js';
import { GraphModel } from '../../../src/graph/graph-model.js';

export type Edge = readonly [from: string, to: string];

export interface EdgeListGraph {
  ids: string[];
  edges: Edge[];
}

export const UNREACHABLE = Number.POSITIVE_INFINITY;

export function buildGraph({ ids, edges }: EdgeListGraph): {
  graph: GraphModel<null>;
  analysis: GraphAnalysis;
} {
  const graph = new GraphModel<null>();
  for (const id of ids) {
    graph.addNote(id, null);
  }
  for (const [from, to] of edges) {
    graph.addEdge(from, to);
  }
  return { graph, analysis: new GraphAnalysis(graph) };
}

export function edgeKeySet(edges: readonly Edge[]): Set<string> {
  return new Set(edges.map(([from, to]) => JSON.stringify([from, to])));
}

export function uniqueEdges(edges: readonly Edge[]): Edge[] {
  return [...edgeKeySet(edges)].map((key) => JSON.parse(key) as [string, string]);
}

export function followsEdges(walk: readonly string[], edges: readonly Edge[]): boolean {
  const keys = edgeKeySet(edges);
  for (let i = 0; i + 1 < walk.length; i++) {
    if (!keys.has(JSON.stringify([walk[i], walk[i + 1]]))) {
      return false;
    }
  }
  return true;
}

export function isClosedSimpleCycle(cycle: readonly string[], edges: readonly Edge[]): boolean {
  const body = cycle.slice(0, -1);
  return (
    cycle.length >= 2 &&
    cycle[0] === cycle.at(-1) &&
    new Set(body).size === body.length &&
    followsEdges(cycle, edges)
  );
}

export function distances({ ids, edges }: EdgeListGraph): Map<string, Map<string, number>> {
  const distance = new Map(
    ids.map((from) => [from, new Map(ids.map((to) => [to, from === to ? 0 : UNREACHABLE]))]),
  );
  for (const [from, to] of edges) {
    if (from !== to) {
      distance.get(from)?.set(to, 1);
    }
  }
  for (const k of ids) {
    for (const i of ids) {
      for (const j of ids) {
        const viaK =
          (distance.get(i)?.get(k) ?? UNREACHABLE) + (distance.get(k)?.get(j) ?? UNREACHABLE);
        if (viaK < (distance.get(i)?.get(j) ?? UNREACHABLE)) {
          distance.get(i)?.set(j, viaK);
        }
      }
    }
  }
  return distance;
}

export function hasDirectedCycle({ ids, edges }: EdgeListGraph): boolean {
  const unique = uniqueEdges(edges);
  const inDegree = new Map(ids.map((id) => [id, 0]));
  for (const [, to] of unique) {
    inDegree.set(to, (inDegree.get(to) ?? 0) + 1);
  }
  const ready = ids.filter((id) => inDegree.get(id) === 0);
  let ordered = 0;
  while (ready.length > 0) {
    const node = ready.pop() as string;
    ordered++;
    for (const [from, to] of unique) {
      if (from === node) {
        inDegree.set(to, (inDegree.get(to) ?? 0) - 1);
        if (inDegree.get(to) === 0) {
          ready.push(to);
        }
      }
    }
  }
  return ordered < ids.length;
}

export function weakPartition({ ids, edges }: EdgeListGraph): string[][] {
  const parent = new Map(ids.map((id) => [id, id]));
  const find = (id: string): string => {
    let root = id;
    while (parent.get(root) !== root) {
      root = parent.get(root) as string;
    }
    return root;
  };
  for (const [from, to] of edges) {
    parent.set(find(from), find(to));
  }
  const groups = new Map<string, string[]>();
  for (const id of ids) {
    const root = find(id);
    groups.set(root, [...(groups.get(root) ?? []), id]);
  }
  return [...groups.values()];
}

export function isolatedNotes({ ids, edges }: EdgeListGraph): string[] {
  return ids.filter((id) => !edges.some(([from, to]) => from === id || to === id));
}

export function degrees({
  ids,
  edges,
}: EdgeListGraph): Map<string, { inDegree: number; outDegree: number }> {
  const unique = uniqueEdges(edges);
  return new Map(
    ids.map((id) => [
      id,
      {
        inDegree: unique.filter(([, to]) => to === id).length,
        outDegree: unique.filter(([from]) => from === id).length,
      },
    ]),
  );
}

export function canonicalPartition(groups: readonly (readonly string[])[]): string[] {
  return groups.map((group) => JSON.stringify([...group].sort())).sort();
}

export function sortedEdgeKeys(edges: readonly { from: string; to: string }[]): string[] {
  return edges.map(({ from, to }) => JSON.stringify([from, to])).sort();
}

export const edgeListGraph = (maxNotes = 8): fc.Arbitrary<EdgeListGraph> =>
  fc
    .uniqueArray(fc.string({ minLength: 1, maxLength: 6 }), { maxLength: maxNotes, size: 'max' })
    .chain((ids) =>
      ids.length === 0
        ? fc.constant({ ids, edges: [] })
        : fc
            .array(fc.tuple(fc.constantFrom(...ids), fc.constantFrom(...ids)), {
              maxLength: ids.length * 3,
              size: 'max',
            })
            .map((edges) => ({ ids, edges })),
    );
