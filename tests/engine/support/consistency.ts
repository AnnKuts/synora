import { expect } from 'vitest';
import type { KnowledgeGraph } from '../../../src/engine/knowledge-graph.js';

function pair(from: string, to: string): string {
  return JSON.stringify([from, to]);
}

export function expectConsistent(knowledge: KnowledgeGraph): void {
  const { graph } = knowledge;
  const ids = graph.getNoteIds();
  const idSet = new Set(ids);
  const notes = knowledge.notes();
  expect(notes.map((note) => note.relativePath)).toEqual([...ids].sort());

  const edges = graph.getEdges().map(({ from, to }) => pair(from, to));
  const fromAdjacency = ids.flatMap((id) => graph.getOutgoing(id).map((to) => pair(id, to)));
  const fromIncoming = ids.flatMap((id) => graph.getIncoming(id).map((from) => pair(from, id)));
  expect(new Set(edges).size).toBe(edges.length);
  expect([...fromAdjacency].sort()).toEqual([...edges].sort());
  expect([...fromIncoming].sort()).toEqual([...edges].sort());

  const links = knowledge.links();
  const support = new Map<string, number>();
  for (const { link } of links) {
    expect(idSet.has(link.source)).toBe(true);
    if (link.status === 'resolved') {
      expect(idSet.has(link.target)).toBe(true);
      const key = pair(link.source, link.target);
      support.set(key, (support.get(key) ?? 0) + 1);
    }
    if (link.status === 'ambiguous') {
      expect(link.candidates.every((candidate) => idSet.has(candidate))).toBe(true);
    }
  }
  expect([...support.keys()].sort()).toEqual([...edges].sort());
  for (const [key, count] of support) {
    const [from = '', to = ''] = JSON.parse(key) as string[];
    expect([key, graph.getEdgeSupport(from, to)]).toEqual([key, count]);
  }

  expect(links.map(({ occurrence }) => occurrence)).toEqual(
    notes.flatMap((note) => note.wikiLinks),
  );
}
