import { readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { SynoraEngine } from '../../src/index.js';
import { RenameError } from '../../src/rename/errors.js';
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

describe('CP2 §2.5 a refused rename of a formatted cell link keeps every file and reports the occurrence', () => {
  it('renaming T.md to P|Q.md is refused as unrepresentable for **[[T]]** in a cell; no file changes', async () => {
    const index = '| a | b |\n|---|---|\n| **[[T]]** | x |\n';
    const root = await vaultWith({ 'T.md': 't\n', 'Index.md': index });
    roots.push(root);
    const engine = new SynoraEngine();
    await engine.build(root);

    const caught = await engine.renameNote('T.md', 'P|Q.md').catch((error: unknown) => error);

    expect(caught).toBeInstanceOf(RenameError);
    const details = (caught as RenameError).details;
    expect(details).toHaveLength(1);
    expect(details[0]?.startsWith('Index.md: [[T]] -> ')).toBe(true);
    expect(await readFile(join(root, 'Index.md'), 'utf8')).toBe(index);
    expect(await readFile(join(root, 'T.md'), 'utf8')).toBe('t\n');
  });
});
