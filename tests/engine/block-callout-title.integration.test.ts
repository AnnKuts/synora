import { readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { SynoraEngine } from '../../src/index.js';
import { stateOf, vaultWith } from './support/vault-files.js';

const roots: string[] = [];

afterEach(async () => {
  for (const root of roots.splice(0)) {
    await rm(root, { recursive: true, force: true });
  }
});

async function built(files: Record<string, string>) {
  const root = await vaultWith(files);
  roots.push(root);
  const engine = new SynoraEngine();
  await engine.build(root);
  return { root, engine };
}

async function expectFreshBuildEqual(root: string, engine: SynoraEngine): Promise<void> {
  const fresh = new SynoraEngine();
  await fresh.build(root);
  expect(stateOf(engine)).toEqual(stateOf(fresh));
}

function linksFrom(engine: SynoraEngine, source: string) {
  return engine
    .getLinks()
    .filter((link) => link.source === source)
    .map((link) => [link.text, link.status, link.status === 'resolved' ? link.target : null]);
}

const INDEX = '> [!note] `a\n> [[X]]` b\n\n> [!tip] `c\n> d` [[Y]] `e\n\nPlain [[X]] and [[Y]].\n';

describe('MD-02a.10: renameNote() and update() with links that appear or disappear under D-084 item 2', () => {
  it('builds the graph from the callout title boundary: the link after a title code span counts, the one in a body code span does not', async () => {
    const { engine } = await built({ 'X.md': 'x', 'Y.md': 'y', 'Index.md': INDEX });

    expect(linksFrom(engine, 'Index.md')).toEqual([
      ['[[X]]', 'resolved', 'X.md'],
      ['[[X]]', 'resolved', 'X.md'],
      ['[[Y]]', 'resolved', 'Y.md'],
    ]);
  });

  it('rewrites an appearing link in the callout body together with the plain one and is not rejected', async () => {
    const { root, engine } = await built({ 'X.md': 'x', 'Y.md': 'y', 'Index.md': INDEX });

    const result = await engine.renameNote('X.md', 'Z.md');

    expect(result.rewritten).toEqual([
      { source: 'Index.md', before: '[[X]]', after: '[[Z]]' },
      { source: 'Index.md', before: '[[X]]', after: '[[Z]]' },
    ]);
    expect(await readFile(join(root, 'Index.md'), 'utf8')).toBe(
      '> [!note] `a\n> [[Z]]` b\n\n> [!tip] `c\n> d` [[Y]] `e\n\nPlain [[Z]] and [[Y]].\n',
    );
    await expectFreshBuildEqual(root, engine);
  });

  it('leaves a disappearing link inside the body code span byte-identical and rewrites only the graph occurrence', async () => {
    const { root, engine } = await built({ 'X.md': 'x', 'Y.md': 'y', 'Index.md': INDEX });

    const result = await engine.renameNote('Y.md', 'W.md');

    expect(result.rewritten).toEqual([{ source: 'Index.md', before: '[[Y]]', after: '[[W]]' }]);
    expect(await readFile(join(root, 'Index.md'), 'utf8')).toBe(
      '> [!note] `a\n> [[X]]` b\n\n> [!tip] `c\n> d` [[Y]] `e\n\nPlain [[X]] and [[W]].\n',
    );
    await expectFreshBuildEqual(root, engine);
  });

  it('update() after adding and removing an unclosed backtick on a title line equals a fresh build at every step', async () => {
    const steps = [
      ['> [!note] t\n> [[X]]` b\n', '> [!note] t\n> b` [[Y]] `c\n'],
      ['> [!note] `t\n> [[X]]` b\n', '> [!note] `t\n> b` [[Y]] `c\n'],
      ['> [!note] t\n> [[X]]` b\n', '> [!note] t\n> b` [[Y]] `c\n'],
    ] as const;
    const { root, engine } = await built({
      'X.md': 'x',
      'Y.md': 'y',
      'A.md': steps[0][0],
      'B.md': steps[0][1],
    });

    for (const [a, b] of steps) {
      await writeFile(join(root, 'A.md'), a);
      await writeFile(join(root, 'B.md'), b);
      await engine.update({ added: [], modified: ['A.md', 'B.md'], deleted: [] });

      expect([a, linksFrom(engine, 'A.md')]).toEqual([a, [['[[X]]', 'resolved', 'X.md']]]);
      expect([b, linksFrom(engine, 'B.md')]).toEqual([b, []]);
      await expectFreshBuildEqual(root, engine);
    }
  });
});
