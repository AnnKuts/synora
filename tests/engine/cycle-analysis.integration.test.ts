import { rm, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { SynoraEngine } from '../../src/index.js';
import { vaultWith } from './support/vault-files.js';

const roots: string[] = [];

afterEach(async () => {
  for (const root of roots.splice(0)) {
    await rm(root, { recursive: true, force: true });
  }
});

function cycleStructure(engine: SynoraEngine) {
  return {
    strong: engine.getStronglyConnectedComponents(),
    cycles: [...engine.iterateElementaryCycles()],
    weak: engine.getWeaklyConnectedComponents(),
    cycle: engine.findCycle(),
  };
}

async function expectRebuildEqual(root: string, engine: SynoraEngine): Promise<void> {
  const fresh = new SynoraEngine();
  await fresh.build(root);
  expect(cycleStructure(engine)).toEqual(cycleStructure(fresh));
}

describe('SynoraEngine — strongly connected components and elementary cycles (extension x4)', () => {
  it('reports components and cycles of a real vault after build() and keeps them equal to a fresh build after update()', async () => {
    const root = await vaultWith({
      'A.md': '[[B]] [[A]]',
      'B.md': '[[C]]',
      'C.md': '[[A]] [[D]]',
      'D.md': '[[E]]',
      'E.md': '[[D]]',
      'F.md': '',
    });
    roots.push(root);
    const engine = new SynoraEngine();
    await engine.build(root);

    expect(cycleStructure(engine)).toEqual({
      strong: [['A.md', 'B.md', 'C.md'], ['D.md', 'E.md'], ['F.md']],
      cycles: [
        ['A.md', 'A.md'],
        ['A.md', 'B.md', 'C.md', 'A.md'],
        ['D.md', 'E.md', 'D.md'],
      ],
      weak: [['A.md', 'B.md', 'C.md', 'D.md', 'E.md'], ['F.md']],
      cycle: ['A.md', 'B.md', 'C.md', 'A.md'],
    });

    await writeFile(join(root, 'B.md'), '[[F]]');
    await writeFile(join(root, 'F.md'), '[[C]] [[B]]');
    await unlink(join(root, 'E.md'));
    await writeFile(join(root, 'G.md'), '[[G]]');
    await engine.update({ added: ['G.md'], modified: ['B.md', 'F.md'], deleted: ['E.md'] });

    expect(engine.getStronglyConnectedComponents()).toEqual([
      ['A.md', 'B.md', 'C.md', 'F.md'],
      ['D.md'],
      ['G.md'],
    ]);
    expect([...engine.iterateElementaryCycles()]).toEqual([
      ['A.md', 'A.md'],
      ['A.md', 'B.md', 'F.md', 'C.md', 'A.md'],
      ['B.md', 'F.md', 'B.md'],
      ['G.md', 'G.md'],
    ]);
    await expectRebuildEqual(root, engine);
  });
});
