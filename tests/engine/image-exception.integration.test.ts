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

interface ImageCase {
  name: string;
  content: string;
  links: string[];
  edges: string[];
  renamed: string;
}

const CASES: ImageCase[] = [
  {
    name: 'a link around a wiki link and an image keeps the wiki link in its text',
    content: '[[[T]]![](x)](x)',
    links: ['[[T]]'],
    edges: ['T.md'],
    renamed: '[[[U]]![](x)](x)',
  },
  {
    name: 'an image around a wiki link and a link keeps the wiki link in its alt',
    content: '![[[T]][](x)](x) [[V]]',
    links: ['[[T]]', '[[V]]'],
    edges: ['T.md', 'V.md'],
    renamed: '![[[U]][](x)](x) [[V]]',
  },
  {
    name: 'a link title that the outer link now owns hides its wiki link',
    content: '[a ![](y)](z "[[T]]") [[V]]',
    links: ['[[V]]'],
    edges: ['V.md'],
    renamed: '[a ![](y)](z "[[T]]") [[V]]',
  },
];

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

async function expectFreshBuildEqual(root: string, engine: SynoraEngine): Promise<void> {
  const fresh = new SynoraEngine();
  await fresh.build(root);
  expect(stateOf(engine)).toEqual(stateOf(fresh));
}

describe('D-101 item 1: update() and renameNote() for the image exception (fresh-build differential)', () => {
  for (const exception of CASES) {
    it(`${exception.name}: an update() step and a rename agree with a fresh build`, async () => {
      const root = await vaultWith({ 'T.md': 't', 'V.md': 'v', 'Index.md': '[[T]] [[V]]' });
      roots.push(root);
      const engine = new SynoraEngine();
      await engine.build(root);
      expect(edgesFrom(engine, 'Index.md')).toEqual(['T.md', 'V.md']);

      await writeFile(join(root, 'Index.md'), exception.content);
      await engine.update({ added: [], modified: ['Index.md'], deleted: [] });
      expect(linksFrom(engine, 'Index.md')).toEqual(exception.links);
      expect(edgesFrom(engine, 'Index.md')).toEqual(exception.edges);
      await expectFreshBuildEqual(root, engine);

      await engine.renameNote('T.md', 'U.md');
      expect(await readFile(join(root, 'Index.md'), 'utf8')).toBe(exception.renamed);
      expect(edgesFrom(engine, 'Index.md')).toEqual(
        exception.edges.map((edge) => (edge === 'T.md' ? 'U.md' : edge)),
      );
      await expectFreshBuildEqual(root, engine);
    });
  }
});
