import { rm, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { KnowledgeGraph } from '../../src/engine/knowledge-graph.js';
import { RenameError, SynoraEngine } from '../../src/index.js';
import { note } from '../resolver/fixtures.js';
import { expectConsistent } from './support/consistency.js';
import { filesOf, stateOf, vaultWith } from './support/vault-files.js';

const roots: string[] = [];

afterEach(async () => {
  for (const root of roots.splice(0)) {
    await rm(root, { recursive: true, force: true });
  }
});

function order(knowledge: KnowledgeGraph) {
  return {
    ids: knowledge.graph.getNoteIds(),
    edges: knowledge.graph.getEdges(),
    incoming: knowledge.graph.getIncoming('C.md'),
    outgoing: knowledge.graph.getOutgoing('A.md'),
  };
}

describe('MD-F-r P1: KnowledgeGraph.apply() applies the changed notes in note-id order (architecture §4.5)', () => {
  it('gives the same vertex, edge and neighbour order whatever order the caller passes the changed notes in', () => {
    const changed = () => [
      note('B.md', { links: ['C', 'A'] }),
      note('A.md', { links: ['C', 'B'] }),
      note('D.md', { links: ['C'] }),
    ];
    const sorted = new KnowledgeGraph([note('C.md')]);
    sorted.apply(
      [...changed()].sort((a, b) => (a.relativePath < b.relativePath ? -1 : 1)),
      [],
    );
    const reversed = new KnowledgeGraph([note('C.md')]);
    reversed.apply(changed(), []);

    expectConsistent(reversed);
    expect(order(sorted)).toEqual({
      ids: ['C.md', 'A.md', 'B.md', 'D.md'],
      edges: [
        { from: 'A.md', to: 'C.md' },
        { from: 'A.md', to: 'B.md' },
        { from: 'B.md', to: 'C.md' },
        { from: 'B.md', to: 'A.md' },
        { from: 'D.md', to: 'C.md' },
      ],
      incoming: ['A.md', 'B.md', 'D.md'],
      outgoing: ['C.md', 'B.md'],
    });
    expect(order(reversed)).toEqual(order(sorted));
  });
});

describe('MD-F-r P1: renameNote() refuses a destination that is indexed even when its file is gone (api.md, destination-exists)', () => {
  it('rejects with destination-exists and leaves files and graph intact when the index is stale', async () => {
    const root = await vaultWith({ 'A.md': '[[B]]', 'B.md': 'b', 'C.md': '[[A]]' });
    roots.push(root);
    const engine = new SynoraEngine();
    await engine.build(root);
    await unlink(join(root, 'B.md'));
    const bytes = await filesOf(root);
    const state = stateOf(engine);

    const error: unknown = await engine
      .renameNote('A.md', 'B.md')
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(RenameError);
    expect([(error as RenameError).reason, (error as RenameError).details]).toEqual([
      'destination-exists',
      ['B.md'],
    ]);
    expect(await filesOf(root)).toEqual(bytes);
    expect(stateOf(engine)).toEqual(state);
  });
});
