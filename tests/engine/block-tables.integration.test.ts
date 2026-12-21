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

async function step(root: string, engine: SynoraEngine, path: string, content: string) {
  await writeFile(join(root, path), content);
  await engine.update({ added: [], modified: [path], deleted: [] });
  await expectFreshBuildEqual(root, engine);
}

describe('MD-02b.4: build(), update() and renameNote() on a vault with tables', () => {
  it('builds cell links, edits a cell, adds an excess cell, then renames [[T\\|label]] rewriting only T', async () => {
    const table = '| Note | Link |\n|---|---|\n| one | [[T\\|label]] |\n';
    const { root, engine } = await built({
      'T.md': 't',
      'A.md': 'a',
      'B.md': 'b',
      'Index.md': table,
    });

    expect(linksFrom(engine, 'Index.md')).toEqual([['[[T\\|label]]', 'resolved', 'T.md']]);
    await expectFreshBuildEqual(root, engine);

    const edited = '| Note | Link |\n|---|---|\n| [[A]] | [[T\\|label]] |\n';
    await step(root, engine, 'Index.md', edited);
    expect(linksFrom(engine, 'Index.md')).toEqual([
      ['[[A]]', 'resolved', 'A.md'],
      ['[[T\\|label]]', 'resolved', 'T.md'],
    ]);

    const excess = '| Note | Link |\n|---|---|\n| [[A]] | [[T\\|label]] | [[B]] |\n';
    await step(root, engine, 'Index.md', excess);
    expect(linksFrom(engine, 'Index.md')).toEqual([
      ['[[A]]', 'resolved', 'A.md'],
      ['[[T\\|label]]', 'resolved', 'T.md'],
      ['[[B]]', 'resolved', 'B.md'],
    ]);

    const result = await engine.renameNote('T.md', 'U.md');
    expect(result.rewritten).toEqual([
      { source: 'Index.md', before: '[[T\\|label]]', after: '[[U\\|label]]' },
    ]);
    expect(await readFile(join(root, 'Index.md'), 'utf8')).toBe(
      '| Note | Link |\n|---|---|\n| [[A]] | [[U\\|label]] | [[B]] |\n',
    );
    expect(linksFrom(engine, 'Index.md')).toEqual([
      ['[[A]]', 'resolved', 'A.md'],
      ['[[U\\|label]]', 'resolved', 'U.md'],
      ['[[B]]', 'resolved', 'B.md'],
    ]);
    await expectFreshBuildEqual(root, engine);
  });
});

const INDEX =
  '| `a | b |\n| - | - |\n| [[X]] ` | c |\n\n| `a | b |\n| - | - |\n| c ` [[Y]] ` |\n\n| a | b |\n| - | - |\n    [[Z]]\n\nPlain [[X]] [[Y]] [[Z]].\n';

describe('MD-02b.10: renameNote() and update() with links that appear or disappear under D-090 item 2', () => {
  it('builds from the table structure: T1 link appears, a cell code span hides one, indented code after a table hides one', async () => {
    const { engine } = await built({ 'X.md': 'x', 'Y.md': 'y', 'Z.md': 'z', 'Index.md': INDEX });

    expect(linksFrom(engine, 'Index.md')).toEqual([
      ['[[X]]', 'resolved', 'X.md'],
      ['[[X]]', 'resolved', 'X.md'],
      ['[[Y]]', 'resolved', 'Y.md'],
      ['[[Z]]', 'resolved', 'Z.md'],
    ]);
  });

  it('rewrites an appearing cell link together with the plain one', async () => {
    const { root, engine } = await built({
      'X.md': 'x',
      'Y.md': 'y',
      'Z.md': 'z',
      'Index.md': INDEX,
    });

    const result = await engine.renameNote('X.md', 'W.md');

    expect(result.rewritten).toEqual([
      { source: 'Index.md', before: '[[X]]', after: '[[W]]' },
      { source: 'Index.md', before: '[[X]]', after: '[[W]]' },
    ]);
    expect(await readFile(join(root, 'Index.md'), 'utf8')).toBe(
      INDEX.replace('[[X]] `', '[[W]] `').replace('Plain [[X]]', 'Plain [[W]]'),
    );
    await expectFreshBuildEqual(root, engine);
  });

  it('leaves disappearing links (cell code span, indented code after a table) byte-identical', async () => {
    const { root, engine } = await built({
      'X.md': 'x',
      'Y.md': 'y',
      'Z.md': 'z',
      'Index.md': INDEX,
    });

    expect((await engine.renameNote('Y.md', 'V.md')).rewritten).toEqual([
      { source: 'Index.md', before: '[[Y]]', after: '[[V]]' },
    ]);
    expect((await engine.renameNote('Z.md', 'R.md')).rewritten).toEqual([
      { source: 'Index.md', before: '[[Z]]', after: '[[R]]' },
    ]);
    expect(await readFile(join(root, 'Index.md'), 'utf8')).toBe(
      INDEX.replace('Plain [[X]] [[Y]] [[Z]]', 'Plain [[X]] [[V]] [[R]]'),
    );
    await expectFreshBuildEqual(root, engine);
  });

  it('update() adding and removing a delimiter row, a row backtick and a termination line equals a fresh build', async () => {
    const steps: Array<[string, string[]]> = [
      ['| `a | b |\n| [[X]] ` | c |\n', []],
      ['| `a | b |\n| - | - |\n| [[X]] ` | c |\n', ['[[X]]']],
      ['| a | b |\n| - | - |\n| c ` [[X]] ` |\n', []],
      ['| a | b |\n| - | - |\n| c [[X]] ` |\n', ['[[X]]']],
      ['| a | b |\n| - | - |\n    [[X]]\n', []],
      ['| a | b |\n| - | - |\n[[X]]\n', ['[[X]]']],
      ['| a | b |\n| - | - |\n|\n`x\n[[X]]`\n', []],
      ['| a | b |\n| - | - |\n`x\n[[X]]`\n', ['[[X]]']],
    ];
    const { root, engine } = await built({ 'X.md': 'x', 'A.md': '' });

    for (const [content, expected] of steps) {
      await step(root, engine, 'A.md', content);
      expect([content, linksFrom(engine, 'A.md')]).toEqual([
        content,
        expected.map((raw) => [raw, 'resolved', 'X.md']),
      ]);
    }
  });
});
