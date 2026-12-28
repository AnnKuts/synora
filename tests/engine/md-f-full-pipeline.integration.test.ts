import { readFile, rm, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parseNote } from '../../src/knowledge/knowledge-parser.js';
import type { ScannedFile } from '../../src/scanner/markdown-scanner.js';
import { SynoraEngine } from '../../src/index.js';
import type { LinkInfo } from '../../src/index.js';
import { stateOf, vaultWith } from './support/vault-files.js';

const roots: string[] = [];

afterEach(async () => {
  for (const root of roots.splice(0)) {
    await rm(root, { recursive: true, force: true });
  }
});

const INDEX = [
  '---',
  'title: Home',
  'aliases: [Start]',
  'tags: [hub]',
  '---',
  '# Overview **[[T]]**',
  '',
  'Text *[[Graph]]* and ==[[T#Intro|intro]]== and ~~[[Missing]]~~ and `[[Code]]`.',
  '',
  '%%[[Hidden]]%% visible [[Dup]] and [[Index]]',
  '',
  '%%',
  '[[BlockHidden]]',
  '%%',
  '',
  '| Name | Link |',
  '|------|------|',
  '| **[[T]]** | [[T\\|label]] |',
  '| [[T#h|x]] | `[[T]]` |',
  '',
  '> [!note] See [[T]]',
  '> body [[Graph]]',
  '',
  '- [ ] task [[T]]',
  '- [x] done [[Start]]',
  '  - nested [[Graph Theory]]',
  '',
  '<div>[[Html]]</div>',
  '',
  '```',
  '[[Fenced]]',
  '```',
  '',
].join('\n');

const FILES = {
  'Index.md': INDEX,
  'T.md': 'back to [[Home]]\n',
  'Graph.md': '---\ntitle: Graph Theory\n---\nno links\n',
  'a/Dup.md': 'a\n',
  'b/Dup.md': 'b\n',
};

const resolved = (text: string, target: string, source = 'Index.md'): LinkInfo => ({
  text,
  source,
  status: 'resolved',
  target,
});
const unresolved = (text: string, source = 'Index.md'): LinkInfo => ({
  text,
  source,
  status: 'unresolved',
});
const ambiguous = (text: string, candidates: string[], source = 'Index.md'): LinkInfo => ({
  text,
  source,
  status: 'ambiguous',
  candidates,
});

function indexLinks(t: string): LinkInfo[] {
  const file = `${t}.md`;
  return [
    resolved(`[[${t}]]`, file),
    resolved('[[Graph]]', 'Graph.md'),
    resolved(`[[${t}#Intro|intro]]`, file),
    unresolved('[[Missing]]'),
    ambiguous('[[Dup]]', ['a/Dup.md', 'b/Dup.md']),
    resolved('[[Index]]', 'Index.md'),
    resolved(`[[${t}]]`, file),
    resolved(`[[${t}\\|label]]`, file),
    resolved(`[[${t}#h|x]]`, file),
    resolved(`[[${t}]]`, file),
    resolved('[[Graph]]', 'Graph.md'),
    resolved(`[[${t}]]`, file),
    resolved('[[Start]]', 'Index.md'),
    resolved('[[Graph Theory]]', 'Graph.md'),
  ];
}

function sortedEdges(engine: SynoraEngine): string[] {
  return engine
    .getEdges()
    .map(({ from, to }) => `${from} -> ${to}`)
    .sort();
}

async function expectFreshBuildEqual(root: string, engine: SynoraEngine): Promise<void> {
  const fresh = new SynoraEngine();
  await fresh.build(root);
  expect(stateOf(engine)).toEqual(stateOf(fresh));
  expect(engine.getLinks()).toEqual(fresh.getLinks());
  expect(engine.getEdges()).toEqual(fresh.getEdges());
}

describe('MD-F.1 full pipeline on a real vault with every construct (public API; fresh-build differential after every step)', () => {
  it('build, an update() sequence and renameNote() keep exact notes, ordered links and edges', async () => {
    const root = await vaultWith(FILES);
    roots.push(root);
    const parsed: string[] = [];
    const engine = new SynoraEngine({
      parse: (file: ScannedFile) => {
        parsed.push(file.relativePath);
        return parseNote(file);
      },
    });

    await engine.build(root);
    expect([...parsed].sort()).toEqual(['Graph.md', 'Index.md', 'T.md', 'a/Dup.md', 'b/Dup.md']);
    expect(engine.getNotes()).toEqual([
      {
        id: 'Graph.md',
        path: 'Graph.md',
        fileName: 'Graph.md',
        title: 'Graph Theory',
        aliases: [],
        tags: [],
      },
      {
        id: 'Index.md',
        path: 'Index.md',
        fileName: 'Index.md',
        title: 'Home',
        aliases: ['Start'],
        tags: ['hub'],
      },
      { id: 'T.md', path: 'T.md', fileName: 'T.md', title: 'T', aliases: [], tags: [] },
      { id: 'a/Dup.md', path: 'a/Dup.md', fileName: 'Dup.md', title: 'Dup', aliases: [], tags: [] },
      { id: 'b/Dup.md', path: 'b/Dup.md', fileName: 'Dup.md', title: 'Dup', aliases: [], tags: [] },
    ]);
    expect(engine.getLinks()).toEqual([
      ...indexLinks('T'),
      resolved('[[Home]]', 'Index.md', 'T.md'),
    ]);
    expect(sortedEdges(engine)).toEqual([
      'Index.md -> Graph.md',
      'Index.md -> Index.md',
      'Index.md -> T.md',
      'T.md -> Index.md',
    ]);
    expect(engine.getProblemLinks()).toEqual([
      unresolved('[[Missing]]'),
      ambiguous('[[Dup]]', ['a/Dup.md', 'b/Dup.md']),
    ]);
    await expectFreshBuildEqual(root, engine);

    parsed.length = 0;
    const revealed = INDEX.replace('%%[[Hidden]]%%', '[[Hidden]]').replace(
      '| [[T#h|x]] | `[[T]]` |',
      '| [[T#h|x]] | `[[T]]` |\n| [[Hidden\\|h]] | ==[[Graph]]== |',
    );
    await writeFile(join(root, 'Index.md'), revealed);
    await writeFile(join(root, 'Missing.md'), '# Missing\n');
    await unlink(join(root, 'b/Dup.md'));
    await engine.update({ added: ['Missing.md'], modified: ['Index.md'], deleted: ['b/Dup.md'] });
    expect([...parsed].sort()).toEqual(['Index.md', 'Missing.md']);
    const afterUpdate = indexLinks('T');
    afterUpdate[3] = resolved('[[Missing]]', 'Missing.md');
    afterUpdate[4] = resolved('[[Dup]]', 'a/Dup.md');
    afterUpdate.splice(4, 0, unresolved('[[Hidden]]'));
    afterUpdate.splice(10, 0, unresolved('[[Hidden\\|h]]'), resolved('[[Graph]]', 'Graph.md'));
    expect(engine.getLinks()).toEqual([...afterUpdate, resolved('[[Home]]', 'Index.md', 'T.md')]);
    expect(engine.getNotes().map((note) => note.id)).toEqual([
      'Graph.md',
      'Index.md',
      'Missing.md',
      'T.md',
      'a/Dup.md',
    ]);
    expect(sortedEdges(engine)).toEqual([
      'Index.md -> Graph.md',
      'Index.md -> Index.md',
      'Index.md -> Missing.md',
      'Index.md -> T.md',
      'Index.md -> a/Dup.md',
      'T.md -> Index.md',
    ]);
    expect(engine.getDegree('T.md')).toEqual({ inDegree: 1, outDegree: 1 });
    await expectFreshBuildEqual(root, engine);

    parsed.length = 0;
    const result = await engine.renameNote('T.md', 'U.md');
    const renamedIndex = revealed
      .replace('# Overview **[[T]]**', '# Overview **[[U]]**')
      .replace('==[[T#Intro|intro]]==', '==[[U#Intro|intro]]==')
      .replace('| **[[T]]** | [[T\\|label]] |', '| **[[U]]** | [[U\\|label]] |')
      .replace('| [[T#h|x]] | `[[T]]` |', '| [[U#h|x]] | `[[T]]` |')
      .replace('> [!note] See [[T]]', '> [!note] See [[U]]')
      .replace('- [ ] task [[T]]', '- [ ] task [[U]]');
    expect(await readFile(join(root, 'Index.md'), 'utf8')).toBe(renamedIndex);
    expect(await readFile(join(root, 'U.md'), 'utf8')).toBe('back to [[Home]]\n');
    expect(result).toEqual({
      from: 'T.md',
      to: 'U.md',
      rewritten: [
        { source: 'Index.md', before: '[[T]]', after: '[[U]]' },
        { source: 'Index.md', before: '[[T#Intro|intro]]', after: '[[U#Intro|intro]]' },
        { source: 'Index.md', before: '[[T]]', after: '[[U]]' },
        { source: 'Index.md', before: '[[T\\|label]]', after: '[[U\\|label]]' },
        { source: 'Index.md', before: '[[T#h|x]]', after: '[[U#h|x]]' },
        { source: 'Index.md', before: '[[T]]', after: '[[U]]' },
        { source: 'Index.md', before: '[[T]]', after: '[[U]]' },
      ],
    });
    const afterRename = afterUpdate.map((link) =>
      link.status === 'resolved' && link.target === 'T.md'
        ? { ...link, text: link.text.replace('[[T', '[[U'), target: 'U.md' }
        : link,
    );
    expect(engine.getLinks()).toEqual([...afterRename, resolved('[[Home]]', 'Index.md', 'U.md')]);
    expect(sortedEdges(engine)).toEqual([
      'Index.md -> Graph.md',
      'Index.md -> Index.md',
      'Index.md -> Missing.md',
      'Index.md -> U.md',
      'Index.md -> a/Dup.md',
      'U.md -> Index.md',
    ]);
    await expectFreshBuildEqual(root, engine);

    parsed.length = 0;
    const commented = renamedIndex
      .replace('> [!note] See [[U]]', '> [!note] See %%[[U]]%% [[Missing]]')
      .replace('- [ ] task [[U]]', '- [x] task [[U]] [[U]]');
    await writeFile(join(root, 'Index.md'), commented);
    await engine.update({ added: [], modified: ['Index.md'], deleted: [] });
    expect(parsed).toEqual(['Index.md']);
    const afterComment = [...afterRename];
    afterComment.splice(12, 1, resolved('[[Missing]]', 'Missing.md'));
    afterComment.splice(15, 0, resolved('[[U]]', 'U.md'));
    expect(engine.getLinks()).toEqual([...afterComment, resolved('[[Home]]', 'Index.md', 'U.md')]);
    expect(engine.getLinks().filter((link) => link.text === '[[U]]')).toHaveLength(4);
    await expectFreshBuildEqual(root, engine);
  });
});

describe('MD-F.6 sabotage gap "rename rewrites the label": renameNote() rewrites only the target when the heading and the label repeat the target name', () => {
  it('keeps "#T section", "about T" and a cell label "T" byte-identical', async () => {
    const index = [
      '[[T#T section|about T]] and [[T|T]] and [[T#T]]',
      '',
      '| a |',
      '|---|',
      '| [[T\\|T]] |',
      '',
    ].join('\n');
    const root = await vaultWith({ 'T.md': '# T section\n', 'Index.md': index });
    roots.push(root);
    const engine = new SynoraEngine();
    await engine.build(root);

    const result = await engine.renameNote('T.md', 'U.md');

    expect(await readFile(join(root, 'Index.md'), 'utf8')).toBe(
      [
        '[[U#T section|about T]] and [[U|T]] and [[U#T]]',
        '',
        '| a |',
        '|---|',
        '| [[U\\|T]] |',
        '',
      ].join('\n'),
    );
    expect(result.rewritten.map(({ before, after }) => [before, after])).toEqual([
      ['[[T#T section|about T]]', '[[U#T section|about T]]'],
      ['[[T|T]]', '[[U|T]]'],
      ['[[T#T]]', '[[U#T]]'],
      ['[[T\\|T]]', '[[U\\|T]]'],
    ]);
    await expectFreshBuildEqual(root, engine);
  });
});
