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

async function step(root: string, engine: SynoraEngine, path: string, content: string) {
  await writeFile(join(root, path), content);
  await engine.update({ added: [], modified: [path], deleted: [] });
  await expectFreshBuildEqual(root, engine);
}

function edgesFrom(engine: SynoraEngine, from: string): string[] {
  return engine
    .getEdges()
    .filter((edge) => edge.from === from)
    .map((edge) => edge.to)
    .sort();
}

function linksFrom(engine: SynoraEngine, source: string): string[] {
  return engine
    .getLinks()
    .filter((link) => link.source === source)
    .map((link) => link.text);
}

describe('MD-03.4: update() and renameNote() with %% comments (D-073 Q-1, Q-1b; fresh-build differential after every step)', () => {
  it('commenting out and uncommenting an inline link removes and restores its edge', async () => {
    const { root, engine } = await built({
      'A.md': 'see [[B]] and [[C]]',
      'B.md': 'b',
      'C.md': 'c',
    });
    expect(edgesFrom(engine, 'A.md')).toEqual(['B.md', 'C.md']);

    await step(root, engine, 'A.md', 'see %%[[B]]%% and [[C]]');
    expect(edgesFrom(engine, 'A.md')).toEqual(['C.md']);
    expect(linksFrom(engine, 'A.md')).toEqual(['[[C]]']);

    await step(root, engine, 'A.md', 'see [[B]] and [[C]]');
    expect(edgesFrom(engine, 'A.md')).toEqual(['B.md', 'C.md']);
  });

  it('adding and removing the closer of a block comment hides and reveals every link inside it', async () => {
    const { root, engine } = await built({
      'A.md': '%%\n[[B]]\n[[C]]\n',
      'B.md': 'b',
      'C.md': 'c',
    });
    expect(edgesFrom(engine, 'A.md')).toEqual(['B.md', 'C.md']);
    expect(linksFrom(engine, 'A.md')).toEqual(['[[B]]', '[[C]]']);

    await step(root, engine, 'A.md', '%%\n[[B]]\n[[C]]\n%%\n');
    expect(edgesFrom(engine, 'A.md')).toEqual([]);
    expect(linksFrom(engine, 'A.md')).toEqual([]);

    await step(root, engine, 'A.md', '%%\n[[B]]\n%% [[C]]\n');
    expect(edgesFrom(engine, 'A.md')).toEqual(['C.md']);

    await step(root, engine, 'A.md', '%%\n[[B]]\n[[C]]\n');
    expect(edgesFrom(engine, 'A.md')).toEqual(['B.md', 'C.md']);
  });

  it('a comment in another note does not affect the edges of notes that are not reparsed', async () => {
    const { root, engine } = await built({
      'A.md': '[[B]]',
      'B.md': 'b',
      'C.md': '[[B]] %%[[A]]%%',
    });
    expect(edgesFrom(engine, 'C.md')).toEqual(['B.md']);
    await step(root, engine, 'C.md', '[[B]] [[A]]');
    expect(edgesFrom(engine, 'C.md')).toEqual(['A.md', 'B.md']);
    expect(edgesFrom(engine, 'A.md')).toEqual(['B.md']);
  });

  it('renameNote rewrites links outside comments and leaves every comment byte identical', async () => {
    const content =
      'out [[T]] %%in [[T]] %% end\n\n> %%\n> [[T|x]]\n> %% after [[T]]\n\n| a | %%[[T]]%% |\n| - | - |\n';
    const { root, engine } = await built({ 'T.md': 't', 'Index.md': content });
    expect(linksFrom(engine, 'Index.md')).toEqual(['[[T]]', '[[T]]']);

    const result = await engine.renameNote('T.md', 'U.md');
    expect(result.rewritten).toEqual([
      { source: 'Index.md', before: '[[T]]', after: '[[U]]' },
      { source: 'Index.md', before: '[[T]]', after: '[[U]]' },
    ]);
    expect(await readFile(join(root, 'Index.md'), 'utf8')).toBe(
      'out [[U]] %%in [[T]] %% end\n\n> %%\n> [[T|x]]\n> %% after [[U]]\n\n| a | %%[[T]]%% |\n| - | - |\n',
    );
    expect(edgesFrom(engine, 'Index.md')).toEqual(['U.md']);
    await expectFreshBuildEqual(root, engine);
  });

  it('an unclosed %% stays text: its links keep their edges and are renamed (Q-1b)', async () => {
    const { root, engine } = await built({ 'T.md': 't', 'Index.md': 'a %% [[T]]\n\n%%\n[[T]]\n' });
    expect(linksFrom(engine, 'Index.md')).toEqual(['[[T]]', '[[T]]']);
    await engine.renameNote('T.md', 'U.md');
    expect(await readFile(join(root, 'Index.md'), 'utf8')).toBe('a %% [[U]]\n\n%%\n[[U]]\n');
    await expectFreshBuildEqual(root, engine);
  });
});
