import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { runs } from '../support/property.js';
import {
  buildGraph,
  distances,
  type Edge,
  edgeListGraph,
  isClosedSimpleCycle,
  UNREACHABLE,
  uniqueEdges,
} from './support/oracles.js';

function bruteForceCycles(ids: readonly string[], edges: readonly Edge[]): string[] {
  const unique = uniqueEdges(edges);
  const targets = (id: string) => unique.filter(([from]) => from === id).map(([, to]) => to);
  const found: string[] = [];
  const extend = (path: string[]): void => {
    const last = path.at(-1) as string;
    for (const next of targets(last)) {
      if (next === path[0]) {
        if (path.every((id) => (path[0] as string) <= id)) {
          found.push(JSON.stringify([...path, next]));
        }
      } else if (!path.includes(next)) {
        extend([...path, next]);
      }
    }
  };
  for (const id of ids) {
    extend([id]);
  }
  return found.sort();
}

describe('Strongly connected components and elementary cycles against independent oracles (EXT-04)', () => {
  it('two notes share a strongly connected component exactly when each reaches the other (Floyd–Warshall)', () => {
    fc.assert(
      fc.property(edgeListGraph(8), (input) => {
        const components = buildGraph(input).analysis.getStronglyConnectedComponents();
        const reach = distances(input);
        const componentOf = new Map(
          components.flatMap((component, index) => component.map((id) => [id, index] as const)),
        );

        expect(components.flat().sort()).toEqual([...input.ids].sort());
        for (const a of input.ids) {
          for (const b of input.ids) {
            const mutual =
              (reach.get(a)?.get(b) ?? UNREACHABLE) < UNREACHABLE &&
              (reach.get(b)?.get(a) ?? UNREACHABLE) < UNREACHABLE;
            expect([a, b, componentOf.get(a) === componentOf.get(b)]).toEqual([a, b, mutual]);
          }
        }
        for (const component of components) {
          expect(component.length).toBeGreaterThan(0);
          expect(component).toEqual([...component].sort());
        }
        expect(components.map((component) => component[0])).toEqual(
          components.map((component) => component[0]).sort(),
        );
      }),
      runs(20261260, 400),
    );
  });

  it('Johnson lists exactly the elementary cycles of a brute-force enumeration, each once and closed', () => {
    fc.assert(
      fc.property(edgeListGraph(7), (input) => {
        const cycles = [...buildGraph(input).analysis.iterateElementaryCycles()];
        const keys = cycles.map((cycle) => JSON.stringify(cycle));

        expect(new Set(keys).size).toBe(keys.length);
        expect([...keys].sort()).toEqual(bruteForceCycles(input.ids, input.edges));
        for (const cycle of cycles) {
          expect(isClosedSimpleCycle(cycle, input.edges)).toBe(true);
        }
      }),
      runs(20261261, 400),
    );
  });

  it('the generator reaches self-loops, several cycles per graph and multi-note components', () => {
    const samples = fc.sample(edgeListGraph(7), { seed: 20261261, numRuns: 400 });
    let selfLoops = 0;
    let severalCycles = 0;
    let bigComponents = 0;
    for (const input of samples) {
      const { analysis } = buildGraph(input);
      const cycles = [...analysis.iterateElementaryCycles()];
      if (cycles.some((cycle) => cycle.length === 2)) selfLoops += 1;
      if (cycles.length > 1) severalCycles += 1;
      if (analysis.getStronglyConnectedComponents().some((c) => c.length > 2)) bigComponents += 1;
    }

    expect(selfLoops).toBeGreaterThan(50);
    expect(severalCycles).toBeGreaterThan(50);
    expect(bigComponents).toBeGreaterThan(50);
  });
});
