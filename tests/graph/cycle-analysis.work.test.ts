import { describe, expect, it } from 'vitest';
import { elementaryCycles } from '../../src/graph/cycle-analysis.js';

class CountingAdjacency extends Map<string, string[]> {
  reads = 0;

  override get(key: string): string[] | undefined {
    this.reads += 1;
    return super.get(key);
  }
}

function diamondsBackToTheMiddle(diamonds: number): CountingAdjacency {
  const edges: Array<[string, string[]]> = [
    ['A', ['M']],
    ['M', ['D0', 'A']],
  ];
  for (let index = 0; index < diamonds; index++) {
    edges.push([`D${index}`, [`L${index}`, `R${index}`]]);
    edges.push([`L${index}`, [`D${index + 1}`]]);
    edges.push([`R${index}`, [`D${index + 1}`]]);
  }
  edges.push([`D${diamonds}`, ['M']]);
  return new CountingAdjacency(edges);
}

describe("elementary cycles: Johnson's blocking keeps the work between two cycles linear in the graph, not in its paths (EXT-04, design 4.6)", () => {
  it('before the first cycle through A, visits once a chain of diamonds whose 2^k paths only return to the path itself', () => {
    const work = (diamonds: number) => {
      const adjacency = diamondsBackToTheMiddle(diamonds);
      const before = adjacency.reads;
      const first = elementaryCycles(adjacency).next();
      return { first: first.value, reads: adjacency.reads - before, size: adjacency.size };
    };

    const small = work(8);
    const large = work(16);

    expect(small.first).toEqual(['A', 'M', 'A']);
    expect(large.first).toEqual(['A', 'M', 'A']);
    expect(large.reads - small.reads).toBeLessThan(6 * (large.size - small.size));
  });
});
