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

interface ExceptionCase {
  name: string;
  content: string;
  links: string[];
  edges: string[];
  renamed: string;
}

const CASES: ExceptionCase[] = [
  {
    name: 'K1 re-pairing around a comment that hides a backtick',
    content: '%%`%% [[T]] `\n\n%%`%% ` [[T]] ` [[T|c]]',
    links: ['[[T]]', '[[T|c]]'],
    edges: ['T.md'],
    renamed: '%%`%% [[U]] `\n\n%%`%% ` [[T]] ` [[U|c]]',
  },
  {
    name: 'K2 links revealed from a legacy link title',
    content: '[a %%](u "%%[[T]]")\n\n[a](x "[[T]]\n%%\ny [[T]]\n%% ")',
    links: ['[[T]]', '[[T]]'],
    edges: ['T.md'],
    renamed: '[a %%](u "%%[[U]]")\n\n[a](x "[[U]]\n%%\ny [[T]]\n%% ")',
  },
  {
    name: 'K3a an HTML condition-7 block after a comment block',
    content: '%%\nx [[T]]\n%%\n<span>\n[[T]]\n\n[[V]]',
    links: ['[[V]]'],
    edges: ['V.md'],
    renamed: '%%\nx [[T]]\n%%\n<span>\n[[T]]\n\n[[V]]',
  },
  {
    name: 'K3b indented code after a comment block',
    content: '%%\nx [[T]]\n%%\n    [[T]]\n\n[[V]]',
    links: ['[[V]]'],
    edges: ['V.md'],
    renamed: '%%\nx [[T]]\n%%\n    [[T]]\n\n[[V]]',
  },
  {
    name: 'K3c an opener on a lazy line closes the quote',
    content: '> a `\n%%\nx [[V]]\n%%\n[[T]] `',
    links: ['[[T]]'],
    edges: ['T.md'],
    renamed: '> a `\n%%\nx [[V]]\n%%\n[[U]] `',
  },
  {
    name: 'K3d the closer-line remainder re-read as inline content',
    content: '`x\n%%\nb\n%% [[T]] ` [[T|b]] `',
    links: ['[[T]]'],
    edges: ['T.md'],
    renamed: '`x\n%%\nb\n%% [[U]] ` [[T|b]] `',
  },
  {
    name: 'K3e the remainder becomes a table header',
    content: '%%\ny [[V]] | %% a | [[T]]\n--|--\n[[T\\|d]] | e',
    links: ['[[T]]', '[[T\\|d]]'],
    edges: ['T.md'],
    renamed: '%%\ny [[V]] | %% a | [[U]]\n--|--\n[[U\\|d]] | e',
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

describe('D-096 item 2: update() and renameNote() for every comment-exception class (fresh-build differential)', () => {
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
