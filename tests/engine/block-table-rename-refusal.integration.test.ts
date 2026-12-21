import { readdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { SynoraEngine } from '../../src/index.js';
import { RenameError } from '../../src/rename/errors.js';
import { stateOf, vaultWith } from './support/vault-files.js';

const roots: string[] = [];

afterEach(async () => {
  for (const root of roots.splice(0)) {
    await rm(root, { recursive: true, force: true });
  }
});

async function snapshot(root: string): Promise<Record<string, string>> {
  const files: Record<string, string> = {};
  for (const name of (await readdir(root)).sort()) {
    files[name] = await readFile(join(root, name), 'utf8');
  }
  return files;
}

describe('MD-02b.14 a refused cell rename leaves every file byte-identical (no partial writes)', () => {
  it.each([
    ['labelled', '| a | b |\n|---|---|\n| [[T\\|label]] | x |\n\nPlain [[T]].\n', '[[T\\|label]]'],
    ['unlabelled', '| a | b |\n|---|---|\n| [[T]] | x |\n\nPlain [[T]].\n', '[[T]]'],
  ])(
    '%s cell link: renaming T.md to P|Q.md is refused as unrepresentable',
    async (_name, index, cellRaw) => {
      const root = await vaultWith({
        'T.md': 't\r\n',
        'Index.md': index,
        'Other.md': 'see [[T]]\n',
      });
      roots.push(root);
      const engine = new SynoraEngine();
      await engine.build(root);
      const before = await snapshot(root);
      const state = stateOf(engine);

      let caught: unknown;
      try {
        await engine.renameNote('T.md', 'P|Q.md');
      } catch (error) {
        caught = error;
      }

      expect(caught).toBeInstanceOf(RenameError);
      expect((caught as RenameError).reason).toBe('unrepresentable');
      const details = (caught as RenameError).details;
      expect(details).toHaveLength(1);
      expect(details[0]?.startsWith(`Index.md: ${cellRaw} -> `)).toBe(true);
      expect(await snapshot(root)).toEqual(before);
      expect(Object.keys(before)).toEqual(['Index.md', 'Other.md', 'T.md']);
      expect(stateOf(engine)).toEqual(state);
    },
  );
});
