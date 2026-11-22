import { describe, expect, it } from 'vitest';
import { UnknownNoteError } from '../../src/graph/errors.js';
import { GraphAnalysis } from '../../src/graph/graph-analysis.js';
import { buildGraph } from '../../src/graph/graph-builder.js';
import type { LinkResolution } from '../../src/resolver/link-resolver.js';
import { ambiguous, firstLink, note, resolved, unresolved } from '../resolver/fixtures.js';
import { canonicalPartition, sortedEdgeKeys } from './support/oracles.js';

function edges(...pairs: Array<[string, string]>): string[] {
  return sortedEdgeKeys(pairs.map(([from, to]) => ({ from, to })));
}

describe('Graph Builder (US-03)', () => {
  it('AC-03.1, AC-03.4, AC-03.8: creates one vertex per note, storing the note, including notes without links', () => {
    const notes = [note('b.md'), note('a.md'), note('lonely/c.md')];

    const graph = buildGraph(notes, []);

    expect(new Set(graph.getNoteIds())).toEqual(new Set(['a.md', 'b.md', 'lonely/c.md']));
    expect(graph.getNote('lonely/c.md')).toBe(notes[2]);
    expect(graph.getEdges()).toEqual([]);
    expect(new GraphAnalysis(graph).getIsolatedNotes().sort()).toEqual([
      'a.md',
      'b.md',
      'lonely/c.md',
    ]);
  });

  it('creates an empty graph from no notes', () => {
    const graph = buildGraph([], []);

    expect(graph.noteCount).toBe(0);
    expect(graph.getEdges()).toEqual([]);
  });

  it('AC-03.5: keeps files with the same name and title in different folders as different vertices', () => {
    const graph = buildGraph(
      [note('CS/Graph.md', { title: 'Graph' }), note('Math/Graph.md', { title: 'Graph' })],
      [],
    );

    expect(new Set(graph.getNoteIds())).toEqual(new Set(['CS/Graph.md', 'Math/Graph.md']));
  });

  it('AC-03.2: creates a directed edge for a resolved link, with correct incoming and outgoing adjacency', () => {
    const a = note('a.md', { links: ['b'] });
    const b = note('b.md');

    const graph = buildGraph([a, b], [resolved(firstLink(a), 'b.md', 'fileName')]);

    expect(sortedEdgeKeys(graph.getEdges())).toEqual(edges(['a.md', 'b.md']));
    expect(graph.getOutgoing('a.md')).toEqual(['b.md']);
    expect(graph.getIncoming('b.md')).toEqual(['a.md']);
    expect(graph.getIncoming('a.md')).toEqual([]);
    expect(graph.getOutgoing('b.md')).toEqual([]);
  });

  it('AC-03.3: creates no edge for unresolved or ambiguous links', () => {
    const a = note('a.md', { links: ['Missing', 'Graph'] });

    const graph = buildGraph(
      [a, note('x/Graph.md'), note('y/Graph.md')],
      [
        unresolved(firstLink(a, 0)),
        ambiguous(firstLink(a, 1), ['x/Graph.md', 'y/Graph.md'], 'fileName'),
      ],
    );

    expect(graph.getEdges()).toEqual([]);
    expect(graph.getDegree('a.md')).toEqual({ inDegree: 0, outDegree: 0 });
  });

  it('AC-03.6: creates one edge for three resolved links between the same pair, with support 3 and unique-edge degrees', () => {
    const a = note('a.md', { links: ['b', 'b', 'b'] });
    const resolutions: LinkResolution[] = a.wikiLinks.map((occurrence) =>
      resolved(occurrence, 'b.md', 'fileName'),
    );

    const graph = buildGraph([a, note('b.md')], resolutions);

    expect(sortedEdgeKeys(graph.getEdges())).toEqual(edges(['a.md', 'b.md']));
    expect(graph.getEdgeSupport('a.md', 'b.md')).toBe(3);
    expect(graph.getDegree('a.md')).toEqual({ inDegree: 0, outDegree: 1 });
    expect(graph.getDegree('b.md')).toEqual({ inDegree: 1, outDegree: 0 });
  });

  it('counts only resolved occurrences as edge support, never unresolved or ambiguous ones', () => {
    const a = note('a.md', { links: ['b', 'B', 'b', 'Missing'] });

    const graph = buildGraph(
      [a, note('b.md'), note('x/B.md'), note('y/B.md')],
      [
        resolved(firstLink(a, 0), 'b.md', 'fileName'),
        ambiguous(firstLink(a, 1), ['x/B.md', 'y/B.md'], 'fileName'),
        resolved(firstLink(a, 2), 'b.md', 'fileName'),
        unresolved(firstLink(a, 3)),
      ],
    );

    expect(graph.getEdgeSupport('a.md', 'b.md')).toBe(2);
    expect(graph.getEdgeSupport('a.md', 'x/B.md')).toBe(0);
    expect(graph.getEdgeSupport('a.md', 'y/B.md')).toBe(0);
    expect(sortedEdgeKeys(graph.getEdges())).toEqual(edges(['a.md', 'b.md']));
  });

  it('keeps a built edge while supporting links remain and removes it with the last one', () => {
    const a = note('a.md', { links: ['b', 'b', 'b'] });
    const graph = buildGraph(
      [a, note('b.md')],
      a.wikiLinks.map((occurrence) => resolved(occurrence, 'b.md', 'fileName')),
    );

    graph.removeEdge('a.md', 'b.md');

    expect(graph.getEdgeSupport('a.md', 'b.md')).toBe(2);
    expect(graph.getOutgoing('a.md')).toEqual(['b.md']);
    expect(graph.getIncoming('b.md')).toEqual(['a.md']);

    graph.removeEdge('a.md', 'b.md');
    graph.removeEdge('a.md', 'b.md');

    expect(graph.hasEdge('a.md', 'b.md')).toBe(false);
    expect(graph.getEdgeSupport('a.md', 'b.md')).toBe(0);
    expect(graph.getOutgoing('a.md')).toEqual([]);
    expect(graph.getIncoming('b.md')).toEqual([]);
  });

  it('AC-03.7: creates a self-loop for a note that links to itself', () => {
    const a = note('a.md', { links: ['a'] });

    const graph = buildGraph([a], [resolved(firstLink(a), 'a.md', 'fileName')]);

    expect(sortedEdgeKeys(graph.getEdges())).toEqual(edges(['a.md', 'a.md']));
    expect(graph.getDegree('a.md')).toEqual({ inDegree: 1, outDegree: 1 });
  });

  it('rejects a resolved link whose target is not one of the notes', () => {
    const a = note('a.md', { links: ['ghost'] });

    expect(() => buildGraph([a], [resolved(firstLink(a), 'ghost.md', 'fileName')])).toThrow(
      UnknownNoteError,
    );
  });

  it('produces a graph that Graph Analysis can query: path, cycle, components and isolated notes', () => {
    const a = note('a.md', { links: ['b'] });
    const b = note('b.md', { links: ['c'] });
    const c = note('c.md', { links: ['a'] });
    const graph = buildGraph(
      [a, b, c, note('d.md')],
      [
        resolved(firstLink(a), 'b.md', 'fileName'),
        resolved(firstLink(b), 'c.md', 'fileName'),
        resolved(firstLink(c), 'a.md', 'fileName'),
      ],
    );

    const analysis = new GraphAnalysis(graph);

    expect(analysis.findShortestPath('a.md', 'c.md')).toEqual(['a.md', 'b.md', 'c.md']);
    expect(analysis.findShortestPath('c.md', 'b.md')).toEqual(['c.md', 'a.md', 'b.md']);
    expect(new Set(analysis.findCycle()?.slice(0, -1))).toEqual(new Set(['a.md', 'b.md', 'c.md']));
    expect(analysis.getIsolatedNotes()).toEqual(['d.md']);
    expect(canonicalPartition(analysis.getWeaklyConnectedComponents())).toEqual(
      canonicalPartition([['a.md', 'b.md', 'c.md'], ['d.md']]),
    );
  });
});
