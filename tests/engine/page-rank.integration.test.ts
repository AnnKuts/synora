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

describe('SynoraEngine.getPageRank() (extension x5)', () => {
  it('ranks the notes of a real vault, sums to 1 and equals a fresh build after update()', async () => {
    const root = await vaultWith({
      'A.md': '[[B]]',
      'B.md': '[[C]]',
      'C.md': '[[A]] [[B]]',
      'D.md': '',
    });
    roots.push(root);
    const engine = new SynoraEngine();
    await engine.build(root);

    const before = engine.getPageRank();
    expect(before.converged).toBe(true);
    expect(before.ranks.map((rank) => rank.noteId)).toEqual(['A.md', 'B.md', 'C.md', 'D.md']);
    expect(before.ranks.reduce((sum, rank) => sum + rank.rank, 0)).toBeCloseTo(1, 12);

    await writeFile(join(root, 'D.md'), '[[A]]');
    await unlink(join(root, 'C.md'));
    await engine.update({ added: [], modified: ['D.md'], deleted: ['C.md'] });

    const fresh = new SynoraEngine();
    await fresh.build(root);
    expect(engine.getPageRank()).toEqual(fresh.getPageRank());
    expect(engine.getPageRank().ranks.map((rank) => rank.noteId)).toEqual(['A.md', 'B.md', 'D.md']);
  });
});
