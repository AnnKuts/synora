import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EXIT_FAILURE, EXIT_OK, EXIT_USAGE, HELP, runCli } from '../../src/cli/cli.js';
import { canonicalPartition, type Edge, isClosedSimpleCycle } from '../graph/support/oracles.js';

const VAULT: Record<string, string> = {
  'A.md': 'To [[B]] and [[Graph]] and [[Missing]].\n\n`[[NotALink]]`',
  'B.md': 'Back to [[A]].',
  'Big Note.md': 'Starts at [[A]].',
  'Self.md': 'Only [[Self]].',
  'Alone.md': 'Nothing here.',
  'x/Graph.md': '',
  'y/Graph.md': '---\ntitle: Y Graph\naliases:\n  - YG\n---\n',
};

const EDGES: Edge[] = [
  ['A.md', 'B.md'],
  ['B.md', 'A.md'],
  ['Big Note.md', 'A.md'],
  ['Self.md', 'Self.md'],
];

let parent: string;
let vault: string;
let empty: string;

async function run(...args: string[]) {
  const out: string[] = [];
  const error: string[] = [];
  const code = await runCli(args, {
    out: (line) => out.push(line),
    error: (line) => error.push(line),
  });
  return { code, out, error };
}

beforeAll(async () => {
  parent = await mkdtemp(join(tmpdir(), 'synora-cli-'));
  vault = join(parent, 'my notes');
  empty = join(parent, 'empty dir');
  await mkdir(empty, { recursive: true });
  for (const [relativePath, content] of Object.entries(VAULT)) {
    await mkdir(join(vault, relativePath, '..'), { recursive: true });
    await writeFile(join(vault, relativePath), content);
  }
});

afterAll(async () => {
  await rm(parent, { recursive: true, force: true });
});

describe('synora CLI — commands on a real vault (directory name contains a space)', () => {
  it('build prints the numbers of notes, edges, links, problem links and diagnostics', async () => {
    expect(await run('build', vault)).toEqual({
      code: EXIT_OK,
      out: ['Notes: 7', 'Edges: 4', 'Links: 6', 'Problem links: 2', 'Diagnostics: 0'],
      error: [],
    });
  });

  it('accepts a relative directory path', async () => {
    const result = await run('build', relative(process.cwd(), vault));

    expect(result.code).toBe(EXIT_OK);
    expect(result.out[0]).toBe('Notes: 7');
  });

  it('notes lists every note with title, aliases and tags', async () => {
    expect((await run('notes', vault)).out).toEqual([
      'A.md  title: A  aliases: -  tags: -',
      'Alone.md  title: Alone  aliases: -  tags: -',
      'B.md  title: B  aliases: -  tags: -',
      'Big Note.md  title: Big Note  aliases: -  tags: -',
      'Self.md  title: Self  aliases: -  tags: -',
      'x/Graph.md  title: Graph  aliases: -  tags: -',
      'y/Graph.md  title: Y Graph  aliases: YG  tags: -',
    ]);
  });

  it('edges lists one line per directed edge, including a self-loop', async () => {
    const { code, out } = await run('edges', vault);

    expect(code).toBe(EXIT_OK);
    expect([...out].sort()).toEqual(EDGES.map(([from, to]) => `${from} -> ${to}`).sort());
  });

  it('links lists every occurrence outside code with its status, target or candidates', async () => {
    expect((await run('links', vault)).out).toEqual([
      '[resolved] A.md  [[B]] -> B.md',
      '[ambiguous] A.md  [[Graph]]  candidates: x/Graph.md, y/Graph.md',
      '[unresolved] A.md  [[Missing]]',
      '[resolved] B.md  [[A]] -> A.md',
      '[resolved] Big Note.md  [[A]] -> A.md',
      '[resolved] Self.md  [[Self]] -> Self.md',
    ]);
  });

  it('problems lists only unresolved and ambiguous links, with all candidates', async () => {
    expect((await run('problems', vault)).out).toEqual([
      '[ambiguous] A.md  [[Graph]]  candidates: x/Graph.md, y/Graph.md',
      '[unresolved] A.md  [[Missing]]',
    ]);
  });

  it('path prints the shortest directed path between note ids containing spaces', async () => {
    expect(await run('path', vault, 'Big Note.md', 'B.md')).toEqual({
      code: EXIT_OK,
      out: ['Big Note.md -> A.md -> B.md'],
      error: [],
    });
  });

  it('path reports when no directed path exists', async () => {
    expect((await run('path', vault, 'A.md', 'Big Note.md')).out).toEqual([
      'No path from A.md to Big Note.md.',
    ]);
  });

  it('isolated lists notes without incoming or outgoing edges', async () => {
    expect((await run('isolated', vault)).out).toEqual(['Alone.md', 'x/Graph.md', 'y/Graph.md']);
  });

  it('components prints numbered weakly connected components', async () => {
    const { out } = await run('components', vault);

    expect(out.map((line) => line.split(': ')[0])).toEqual(['1', '2', '3', '4', '5']);
    expect(
      canonicalPartition(out.map((line) => (line.split(': ')[1] as string).split(', '))),
    ).toEqual(
      canonicalPartition([
        ['A.md', 'B.md', 'Big Note.md'],
        ['Alone.md'],
        ['Self.md'],
        ['x/Graph.md'],
        ['y/Graph.md'],
      ]),
    );
  });

  it('cycles prints a closed directed cycle of the graph', async () => {
    const { out } = await run('cycles', vault);

    expect(out).toHaveLength(1);
    expect(out[0]?.startsWith('Cycle: ')).toBe(true);
    const cycle = (out[0] as string).slice('Cycle: '.length).split(' -> ');
    expect(isClosedSimpleCycle(cycle, EDGES)).toBe(true);
  });
});

describe('synora CLI — empty directory', () => {
  it('reports zero counts and empty results', async () => {
    expect((await run('build', empty)).out).toEqual([
      'Notes: 0',
      'Edges: 0',
      'Links: 0',
      'Problem links: 0',
      'Diagnostics: 0',
    ]);
    expect((await run('notes', empty)).out).toEqual(['No notes.']);
    expect((await run('problems', empty)).out).toEqual(['No problem links.']);
    expect((await run('components', empty)).out).toEqual(['No components.']);
    expect((await run('cycles', empty)).out).toEqual(['No cycle found.']);
  });
});

describe('synora CLI — help and errors', () => {
  it('prints help with exit code 0 for --help and -h', async () => {
    expect(await run('--help')).toEqual({ code: EXIT_OK, out: [HELP], error: [] });
    expect((await run('-h')).code).toBe(EXIT_OK);
  });

  it('prints help with the usage exit code when no arguments are given', async () => {
    expect(await run()).toEqual({ code: EXIT_USAGE, out: [HELP], error: [] });
  });

  it.each([
    [['unknown', 'dir'], 'Error: unknown command "unknown"'],
    [['constructor', 'dir'], 'Error: unknown command "constructor"'],
    [['notes'], 'Error: "notes" needs a directory'],
    [['path', 'dir', 'A.md'], 'Error: "path" expects 2 argument(s) after the directory, got 1'],
    [['edges', 'dir', 'extra'], 'Error: "edges" expects 0 argument(s) after the directory, got 1'],
  ])('rejects %j with a usage error', async (args, message) => {
    expect(await run(...args)).toEqual({
      code: EXIT_USAGE,
      out: [],
      error: [message, 'Run "synora --help" for usage.'],
    });
  });

  it('rejects an unknown option with a usage error', async () => {
    const { code, error } = await run('notes', vault, '--wat');

    expect(code).toBe(EXIT_USAGE);
    expect(error[0]).toMatch(/^Error: .*--wat/);
  });

  it('reports a missing directory with exit code 1', async () => {
    const missing = join(parent, 'no such dir');

    expect(await run('notes', missing)).toEqual({
      code: EXIT_FAILURE,
      out: [],
      error: [`Error: cannot read directory ${missing} (not-found)`],
    });
  });

  it('reports an unknown note id with exit code 1', async () => {
    expect(await run('path', vault, 'A.md', 'Nope.md')).toEqual({
      code: EXIT_FAILURE,
      out: [],
      error: ['Error: unknown note "Nope.md"'],
    });
  });
});

describe('CLI keeps the submitted scanning contract (AC-01.1)', () => {
  it('counts notes in .git, .obsidian, .synora and .trash folders like any other folder', async () => {
    const root = await mkdtemp(join(tmpdir(), 'synora-cli-service-'));
    await mkdir(join(root, '.trash'));
    await mkdir(join(root, '.obsidian'));
    await writeFile(join(root, 'Note.md'), 'n');
    await writeFile(join(root, 'x.md'), '[[Note]]');
    await writeFile(join(root, '.trash/Note.md'), 'old');
    await writeFile(join(root, '.obsidian/app.md'), 'a');

    const notes = await run('notes', root);
    const problems = await run('problems', root);
    await rm(root, { recursive: true, force: true });

    expect(notes.code).toBe(EXIT_OK);
    expect(notes.out.map((line) => line.split(/\s/)[0])).toEqual([
      '.obsidian/app.md',
      '.trash/Note.md',
      'Note.md',
      'x.md',
    ]);
    expect(problems.out).toEqual([
      '[ambiguous] x.md  [[Note]]  candidates: .trash/Note.md, Note.md',
    ]);
  });
});
