import { describe, expect, it } from 'vitest';
import { KnowledgeGraph } from '../../src/engine/knowledge-graph.js';
import { note } from '../resolver/fixtures.js';
import { expectConsistent } from './support/consistency.js';

function linkTable(knowledge: KnowledgeGraph): string[] {
  return knowledge.links().map(({ link }) => {
    const result =
      link.status === 'resolved'
        ? link.target
        : link.status === 'ambiguous'
          ? link.candidates.join('|')
          : '-';
    return `${link.source} ${link.text} ${link.status} ${result}`;
  });
}

function edgeTable(knowledge: KnowledgeGraph): string[] {
  return knowledge.graph
    .getEdges()
    .map(({ from, to }) => `${from}->${to} x${knowledge.graph.getEdgeSupport(from, to)}`)
    .sort();
}

describe('KnowledgeGraph.apply — file-level updates (architecture §4.5)', () => {
  it('builds the same state as before: notes, links and edges with support counts', () => {
    const knowledge = new KnowledgeGraph([
      note('A.md', { links: ['B', 'B', 'Missing'] }),
      note('B.md', { links: ['A'] }),
    ]);

    expectConsistent(knowledge);
    expect(linkTable(knowledge)).toEqual([
      'A.md [[B]] resolved B.md',
      'A.md [[B]] resolved B.md',
      'A.md [[Missing]] unresolved -',
      'B.md [[A]] resolved A.md',
    ]);
    expect(edgeTable(knowledge)).toEqual(['A.md->B.md x2', 'B.md->A.md x1']);
  });

  it('AC-11.1: adds a vertex and resolves links that were waiting for it, including unresolved ones', () => {
    const knowledge = new KnowledgeGraph([note('A.md', { links: ['Missing', 'B'] })]);

    knowledge.apply([note('Missing.md', { links: ['A'] })], []);

    expectConsistent(knowledge);
    expect(knowledge.notes().map((n) => n.relativePath)).toEqual(['A.md', 'Missing.md']);
    expect(linkTable(knowledge)).toEqual([
      'A.md [[Missing]] resolved Missing.md',
      'A.md [[B]] unresolved -',
      'Missing.md [[A]] resolved A.md',
    ]);
    expect(edgeTable(knowledge)).toEqual(['A.md->Missing.md x1', 'Missing.md->A.md x1']);
  });

  it('AC-11.2: replaces metadata and outgoing links of a modified note and keeps its incoming edges', () => {
    const knowledge = new KnowledgeGraph([
      note('A.md', { links: ['B', 'B'] }),
      note('B.md', { links: ['A'] }),
      note('C.md', { links: ['A'] }),
    ]);

    knowledge.apply([note('A.md', { title: 'Alpha', links: ['C', 'A'] })], []);

    expectConsistent(knowledge);
    expect(knowledge.notes().find((n) => n.relativePath === 'A.md')?.title).toBe('Alpha');
    expect(linkTable(knowledge)).toEqual([
      'A.md [[C]] resolved C.md',
      'A.md [[A]] resolved A.md',
      'B.md [[A]] resolved A.md',
      'C.md [[A]] resolved A.md',
    ]);
    expect(edgeTable(knowledge)).toEqual([
      'A.md->A.md x1',
      'A.md->C.md x1',
      'B.md->A.md x1',
      'C.md->A.md x1',
    ]);
  });

  it('AC-11.2: lowers the support count when a repeated link is removed and drops the edge at zero', () => {
    const knowledge = new KnowledgeGraph([note('A.md', { links: ['B', 'B'] }), note('B.md')]);

    knowledge.apply([note('A.md', { links: ['B'] })], []);
    expect(edgeTable(knowledge)).toEqual(['A.md->B.md x1']);

    knowledge.apply([note('A.md')], []);
    expectConsistent(knowledge);
    expect(edgeTable(knowledge)).toEqual([]);
  });

  it('AC-11.3: removes a deleted vertex with its edges and marks links to it unresolved', () => {
    const knowledge = new KnowledgeGraph([
      note('A.md', { links: ['B', 'B'] }),
      note('B.md', { links: ['A', 'B'] }),
    ]);

    knowledge.apply([], ['B.md']);

    expectConsistent(knowledge);
    expect(knowledge.notes().map((n) => n.relativePath)).toEqual(['A.md']);
    expect(linkTable(knowledge)).toEqual(['A.md [[B]] unresolved -', 'A.md [[B]] unresolved -']);
    expect(edgeTable(knowledge)).toEqual([]);
  });

  it('AC-11.3: turns an ambiguous link into a resolved one when one of two candidates is deleted', () => {
    const knowledge = new KnowledgeGraph([
      note('Index.md', { links: ['Graph'] }),
      note('x/Graph.md'),
      note('y/Graph.md'),
    ]);

    knowledge.apply([], ['x/Graph.md']);

    expectConsistent(knowledge);
    expect(linkTable(knowledge)).toEqual(['Index.md [[Graph]] resolved y/Graph.md']);
  });

  it('ignores a deleted path that is not a note and applies deletions before additions', () => {
    const knowledge = new KnowledgeGraph([note('A.md', { links: ['B'] }), note('B.md')]);

    knowledge.apply([note('C.md', { links: ['B'] })], ['B.md', 'Unknown.md']);

    expectConsistent(knowledge);
    expect(linkTable(knowledge)).toEqual(['A.md [[B]] unresolved -', 'C.md [[B]] unresolved -']);
  });
});
