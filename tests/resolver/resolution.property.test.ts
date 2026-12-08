import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { buildGraph } from '../../src/graph/graph-builder.js';
import type { KnowledgeNote, WikiLinkOccurrence } from '../../src/knowledge/types.js';
import {
  type LinkResolution,
  LinkResolver,
  type LookupTier,
} from '../../src/resolver/link-resolver.js';
import { sortedEdgeKeys } from '../graph/support/oracles.js';
import { runs } from '../support/property.js';
import { ambiguous, note, resolved, unresolved } from './fixtures.js';

const SEED = 20261111;
const NAMES = ['G', 'H', 'g'] as const;
const TARGETS = ['G', 'H', 'g', 'X', 'a/G', 'b/H', 'a/g', 'G.md'] as const;

const vault: fc.Arbitrary<KnowledgeNote[]> = fc
  .uniqueArray(fc.tuple(fc.constantFrom('', 'a/', 'b/'), fc.constantFrom(...NAMES)), {
    minLength: 1,
    maxLength: 6,
    selector: ([folder, stem]) => folder + stem,
  })
  .chain((paths) =>
    fc.tuple(
      ...paths.map(([folder, stem]) =>
        fc
          .record({
            title: fc.option(fc.constantFrom(...NAMES), { nil: undefined }),
            aliases: fc.array(fc.constantFrom(...NAMES), { maxLength: 3 }),
            links: fc.array(fc.constantFrom(...TARGETS), { maxLength: 4 }),
          })
          .map((spec) => note(`${folder}${stem}.md`, spec)),
      ),
    ),
  );

const shuffledVault = vault.chain((notes) =>
  fc.shuffledSubarray(notes, { minLength: notes.length }).map((shuffled) => ({ notes, shuffled })),
);

function referenceResolve(
  notes: readonly KnowledgeNote[],
  occurrence: WikiLinkOccurrence,
): LinkResolution {
  const target = occurrence.target;
  const tiers: Array<[LookupTier, (n: KnowledgeNote) => boolean]> = target.includes('/')
    ? [['path', (n) => n.relativePath.slice(0, -3) === target]]
    : [
        ['fileName', (n) => n.fileName.slice(0, -3) === target],
        ['title', (n) => n.title === target],
        ['alias', (n) => n.aliases.includes(target)],
      ];
  for (const [tier, matches] of tiers) {
    const candidates = notes
      .filter(matches)
      .map((n) => n.relativePath)
      .sort();
    if (candidates.length === 1) return resolved(occurrence, candidates[0] as string, tier);
    if (candidates.length > 1) return ambiguous(occurrence, candidates, tier);
  }
  return unresolved(occurrence);
}

function referenceResolveAll(notes: readonly KnowledgeNote[]): LinkResolution[] {
  return [...notes]
    .sort((a, b) => (a.relativePath < b.relativePath ? -1 : 1))
    .flatMap((n) => n.wikiLinks.map((occurrence) => referenceResolve(notes, occurrence)));
}

function resolvedPairs(resolutions: readonly LinkResolution[]): string[] {
  const pairs = new Set<string>();
  for (const { link } of resolutions) {
    if (link.status === 'resolved') pairs.add(JSON.stringify([link.source, link.target]));
  }
  return [...pairs].sort();
}

describe('Link Resolver and Graph Builder — properties (fast-check, seed 20261111)', () => {
  it('the generator reaches every status and every lookup tier (a path lookup cannot be ambiguous: paths are unique)', () => {
    const samples = fc.sample(vault, { seed: SEED, numRuns: 300 });

    const reached = new Set(
      samples.flatMap((notes) =>
        new LinkResolver(notes).resolveAll().map((r) => `${r.link.status}:${r.tier ?? 'none'}`),
      ),
    );

    expect([...reached].sort()).toEqual([
      'ambiguous:alias',
      'ambiguous:fileName',
      'ambiguous:title',
      'resolved:alias',
      'resolved:fileName',
      'resolved:path',
      'resolved:title',
      'unresolved:none',
    ]);
  });

  it('AC-04.1 … AC-04.4: every resolution equals that of a linear-scan reference implementation of syntax §3.4', () => {
    fc.assert(
      fc.property(vault, (notes) => {
        expect(new LinkResolver(notes).resolveAll()).toEqual(referenceResolveAll(notes));
      }),
      runs(SEED, 500),
    );
  });

  it('the input order of notes changes neither the resolutions nor the graph', () => {
    fc.assert(
      fc.property(shuffledVault, ({ notes, shuffled }) => {
        const original = new LinkResolver(notes).resolveAll();
        const permuted = new LinkResolver(shuffled).resolveAll();

        expect(permuted).toEqual(original);
        const graph = buildGraph(notes, original);
        const permutedGraph = buildGraph(shuffled, permuted);
        expect(new Set(permutedGraph.getNoteIds())).toEqual(new Set(graph.getNoteIds()));
        expect(sortedEdgeKeys(permutedGraph.getEdges())).toEqual(sortedEdgeKeys(graph.getEdges()));
      }),
      runs(SEED, 300),
    );
  });

  it('AC-03.2, AC-03.3, AC-03.6: graph edges are exactly the unique resolved pairs, support equals the resolved occurrences per pair, and repeating every link doubles support without changing edges or degrees', () => {
    fc.assert(
      fc.property(vault, (notes) => {
        const resolutions = new LinkResolver(notes).resolveAll();
        const repeated = notes.map((n) => ({ ...n, wikiLinks: [...n.wikiLinks, ...n.wikiLinks] }));
        const repeatedResolutions = new LinkResolver(repeated).resolveAll();

        const graph = buildGraph(notes, resolutions);
        const repeatedGraph = buildGraph(repeated, repeatedResolutions);

        expect(sortedEdgeKeys(graph.getEdges())).toEqual(resolvedPairs(resolutions));
        expect(repeatedResolutions).toHaveLength(resolutions.length * 2);
        expect(sortedEdgeKeys(repeatedGraph.getEdges())).toEqual(sortedEdgeKeys(graph.getEdges()));
        const occurrencesPerPair = new Map<string, number>();
        for (const { link } of resolutions) {
          if (link.status === 'resolved') {
            const key = JSON.stringify([link.source, link.target]);
            occurrencesPerPair.set(key, (occurrencesPerPair.get(key) ?? 0) + 1);
          }
        }
        for (const [key, count] of occurrencesPerPair) {
          const [from, to] = JSON.parse(key) as [string, string];
          expect(graph.getEdgeSupport(from, to)).toBe(count);
          expect(repeatedGraph.getEdgeSupport(from, to)).toBe(count * 2);
        }
        for (const id of graph.getNoteIds()) {
          expect(repeatedGraph.getDegree(id)).toEqual(graph.getDegree(id));
        }
      }),
      runs(SEED, 300),
    );
  });
});
