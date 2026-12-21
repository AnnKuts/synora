import { readFile, rm } from 'node:fs/promises';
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

describe('CP2 §2.5 renameNote on the merged tree rewrites only the target of cell links inside formatting', () => {
  it('rewrites [[T]] inside strong, [[T\\|label]] and [[T#h|x]] in cells and keeps every other byte', async () => {
    const index =
      '| a | b |\n|---|---|\n| **[[T]]** | [[T\\|label]] |\n| ==[[T#h|x]]== | `[[T]]` |\n\n*see [[T]]*\n';
    const root = await vaultWith({ 'T.md': 't\n', 'Index.md': index });
    roots.push(root);
    const engine = new SynoraEngine();
    await engine.build(root);

    await engine.renameNote('T.md', 'U.md');

    expect(await readFile(join(root, 'Index.md'), 'utf8')).toBe(
      '| a | b |\n|---|---|\n| **[[U]]** | [[U\\|label]] |\n| ==[[U#h|x]]== | `[[T]]` |\n\n*see [[U]]*\n',
    );
    expect(await readFile(join(root, 'U.md'), 'utf8')).toBe('t\n');
  });
});
