import { rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { GraphAnalysis } from '../../src/graph/graph-analysis.js';
import { GraphModel } from '../../src/graph/graph-model.js';
import { SynoraEngine } from '../../src/index.js';
import { vaultWith } from '../engine/support/vault-files.js';

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

function analysisOf(ids: readonly string[], edges: readonly [string, string][]): GraphAnalysis {
  const graph = new GraphModel<null>();
  for (const id of ids) graph.addNote(id, null);
  for (const [from, to] of edges) graph.addEdge(from, to);
  return new GraphAnalysis(graph);
}

describe('isolated notes and weak components in NoteId order (AC-09.*, AC-10.*; D-050; early final Bug 6)', () => {
  it('returns isolated notes in UTF-16 order whatever the insertion order', () => {
    const analysis = analysisOf(['Ａ.md', 'b.md', '\u{1F600}.md', 'B.md', 'a.md'], []);

    expect(analysis.getIsolatedNotes()).toEqual(['B.md', 'a.md', 'b.md', '\u{1F600}.md', 'Ａ.md']);
  });

  it('sorts the members of each component and orders components by their smallest id', () => {
    const analysis = analysisOf(
      ['z.md', 'm.md', 'y.md', 'c.md', 'b.md', 'k.md'],
      [
        ['z.md', 'c.md'],
        ['m.md', 'y.md'],
        ['b.md', 'm.md'],
      ],
    );

    expect(analysis.getWeaklyConnectedComponents()).toEqual([
      ['b.md', 'm.md', 'y.md'],
      ['c.md', 'z.md'],
      ['k.md'],
    ]);
  });

  it('keeps the order after a note is removed and added again', () => {
    const graph = new GraphModel<null>();
    for (const id of ['a.md', 'b.md', 'c.md']) graph.addNote(id, null);
    graph.removeNote('a.md');
    graph.addNote('a.md', null);
    const analysis = new GraphAnalysis(graph);

    expect(analysis.getIsolatedNotes()).toEqual(['a.md', 'b.md', 'c.md']);
    expect(analysis.getWeaklyConnectedComponents()).toEqual([['a.md'], ['b.md'], ['c.md']]);
  });

  it('gives the same order after update() as a fresh build (H6)', async () => {
    const root = await vaultWith({ 'B.md': 'b', 'K.md': 'k' });
    roots.push(root);
    const engine = new SynoraEngine();
    await engine.build(root);
    await writeFile(join(root, 'A.md'), 'a');

    await engine.update({ added: ['A.md'], modified: [], deleted: [] });

    expect(engine.getIsolatedNotes()).toEqual(['A.md', 'B.md', 'K.md']);
    expect(engine.getWeaklyConnectedComponents()).toEqual([['A.md'], ['B.md'], ['K.md']]);
  });

  it('gives the same order after a linked note is deleted and written again', async () => {
    const root = await vaultWith({ 'A.md': '[[C]]', 'B.md': 'b', 'C.md': 'c' });
    roots.push(root);
    const engine = new SynoraEngine();
    await engine.build(root);
    await rm(join(root, 'A.md'));
    await engine.update({ added: [], modified: [], deleted: ['A.md'] });
    await writeFile(join(root, 'A.md'), '[[C]]');

    await engine.update({ added: ['A.md'], modified: [], deleted: [] });

    const fresh = new SynoraEngine();
    await fresh.build(root);
    expect(engine.getIsolatedNotes()).toEqual(['B.md']);
    expect(engine.getWeaklyConnectedComponents()).toEqual([['A.md', 'C.md'], ['B.md']]);
    expect(engine.getWeaklyConnectedComponents()).toEqual(fresh.getWeaklyConnectedComponents());
  });
});
