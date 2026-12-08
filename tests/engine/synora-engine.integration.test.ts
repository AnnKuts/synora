import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type LinkInfo, ScanError, SynoraEngine, UnknownNoteError } from '../../src/index.js';
import {
  canonicalPartition,
  type Edge,
  isClosedSimpleCycle,
  sortedEdgeKeys,
} from '../graph/support/oracles.js';

const VAULT: Record<string, string> = {
  'Index.md': [
    '# Index',
    '',
    'See [[Graph Theory]], [[Graph]], [[CS/Graph]] and [[CS/Graph]] again.',
    '',
    '- [[Missing]]',
    '- [[Index]]',
    '- `[[InlineCode]]`',
    '',
    '```',
    '[[Fenced]]',
    '```',
    '',
    '    [[Indented]]',
  ].join('\n'),
  'CS/Graph.md': 'Back to [[Index]] and [[Math/Graph|maths]].',
  'Math/Graph.md':
    '---\ntitle: Graph Theory\naliases:\n  - Graphs\ntags:\n  - maths\n---\nLinks to [[CS/Graph]].',
  'Broken.md':
    '---\ntitle: [bad\naliases:\n  - Broken Alias\n---\nSee [[Graphs]] and [[Broken Alias]].',
  'Notes/Lonely.md': 'No links here.',
  'Notes/readme.txt': '[[Index]]',
};

const VAULT_EDGES: Edge[] = [
  ['Broken.md', 'Math/Graph.md'],
  ['CS/Graph.md', 'Index.md'],
  ['CS/Graph.md', 'Math/Graph.md'],
  ['Index.md', 'Math/Graph.md'],
  ['Index.md', 'CS/Graph.md'],
  ['Index.md', 'Index.md'],
  ['Math/Graph.md', 'CS/Graph.md'],
];

const VAULT_LINKS: LinkInfo[] = [
  { text: '[[Graphs]]', source: 'Broken.md', status: 'resolved', target: 'Math/Graph.md' },
  { text: '[[Broken Alias]]', source: 'Broken.md', status: 'unresolved' },
  { text: '[[Index]]', source: 'CS/Graph.md', status: 'resolved', target: 'Index.md' },
  {
    text: '[[Math/Graph|maths]]',
    source: 'CS/Graph.md',
    status: 'resolved',
    target: 'Math/Graph.md',
  },
  { text: '[[Graph Theory]]', source: 'Index.md', status: 'resolved', target: 'Math/Graph.md' },
  {
    text: '[[Graph]]',
    source: 'Index.md',
    status: 'ambiguous',
    candidates: ['CS/Graph.md', 'Math/Graph.md'],
  },
  { text: '[[CS/Graph]]', source: 'Index.md', status: 'resolved', target: 'CS/Graph.md' },
  { text: '[[CS/Graph]]', source: 'Index.md', status: 'resolved', target: 'CS/Graph.md' },
  { text: '[[Missing]]', source: 'Index.md', status: 'unresolved' },
  { text: '[[Index]]', source: 'Index.md', status: 'resolved', target: 'Index.md' },
  { text: '[[CS/Graph]]', source: 'Math/Graph.md', status: 'resolved', target: 'CS/Graph.md' },
];

const temporaryDirectories: string[] = [];

async function directoryWith(files: Record<string, string>): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'synora-engine-'));
  temporaryDirectories.push(root);
  for (const [relativePath, content] of Object.entries(files)) {
    await mkdir(join(root, relativePath, '..'), { recursive: true });
    await writeFile(join(root, relativePath), content);
  }
  return root;
}

function snapshot(engine: SynoraEngine) {
  return structuredClone({
    notes: engine.getNotes(),
    edges: sortedEdgeKeys(engine.getEdges()),
    links: engine.getLinks(),
    problems: engine.getProblemLinks(),
    diagnostics: engine.getDiagnostics(),
  });
}

let engine: SynoraEngine;
let vault: string;

beforeEach(async () => {
  vault = await directoryWith(VAULT);
  engine = new SynoraEngine();
  await engine.build(vault);
});

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((root) => rm(root, { recursive: true, force: true })),
  );
});

describe('SynoraEngine.build() and queries on a real vault', () => {
  it('AC-01.1 … AC-01.3, AC-02.1, AC-02.3, AC-03.1, AC-03.5: getNotes returns one entry per Markdown file with its metadata', () => {
    expect(engine.getNotes()).toEqual([
      {
        id: 'Broken.md',
        path: 'Broken.md',
        fileName: 'Broken.md',
        title: 'Broken',
        aliases: [],
        tags: [],
      },
      {
        id: 'CS/Graph.md',
        path: 'CS/Graph.md',
        fileName: 'Graph.md',
        title: 'Graph',
        aliases: [],
        tags: [],
      },
      {
        id: 'Index.md',
        path: 'Index.md',
        fileName: 'Index.md',
        title: 'Index',
        aliases: [],
        tags: [],
      },
      {
        id: 'Math/Graph.md',
        path: 'Math/Graph.md',
        fileName: 'Graph.md',
        title: 'Graph Theory',
        aliases: ['Graphs'],
        tags: ['maths'],
      },
      {
        id: 'Notes/Lonely.md',
        path: 'Notes/Lonely.md',
        fileName: 'Lonely.md',
        title: 'Lonely',
        aliases: [],
        tags: [],
      },
    ]);
  });

  it('AC-02.2, AC-02.6, AC-04.1 … AC-04.4: getLinks returns every occurrence outside code with its status, target or candidates', () => {
    expect(engine.getLinks()).toEqual(VAULT_LINKS);
  });

  it('AC-05.1 … AC-05.6: getProblemLinks returns only unresolved and ambiguous occurrences', () => {
    expect(engine.getProblemLinks()).toEqual([
      { text: '[[Broken Alias]]', source: 'Broken.md', status: 'unresolved' },
      {
        text: '[[Graph]]',
        source: 'Index.md',
        status: 'ambiguous',
        candidates: ['CS/Graph.md', 'Math/Graph.md'],
      },
      { text: '[[Missing]]', source: 'Index.md', status: 'unresolved' },
    ]);
  });

  it('AC-03.2, AC-03.3, AC-03.6, AC-03.7, AC-03.8: getEdges returns one edge per resolved pair, a self-loop and no edge for code or problem links', () => {
    expect(sortedEdgeKeys(engine.getEdges())).toEqual(
      sortedEdgeKeys(VAULT_EDGES.map(([from, to]) => ({ from, to }))),
    );
  });

  it('AC-06.1 … AC-06.4: reports incoming and outgoing notes and degrees counting unique edges', () => {
    expect(new Set(engine.getOutgoing('Index.md'))).toEqual(
      new Set(['Math/Graph.md', 'CS/Graph.md', 'Index.md']),
    );
    expect(new Set(engine.getIncoming('Index.md'))).toEqual(new Set(['CS/Graph.md', 'Index.md']));
    expect(engine.getDegree('Index.md')).toEqual({ inDegree: 2, outDegree: 3 });
    expect(engine.getDegree('CS/Graph.md')).toEqual({ inDegree: 2, outDegree: 2 });
    expect(engine.getIncoming('Broken.md')).toEqual([]);
    expect(engine.getDegree('Notes/Lonely.md')).toEqual({ inDegree: 0, outDegree: 0 });
  });

  it('AC-07.1 … AC-07.5: finds directed shortest paths and reports a missing path as null', () => {
    expect(engine.findShortestPath('Broken.md', 'Index.md')).toEqual([
      'Broken.md',
      'Math/Graph.md',
      'CS/Graph.md',
      'Index.md',
    ]);
    expect(engine.findShortestPath('Index.md', 'Index.md')).toEqual(['Index.md']);
    expect(engine.findShortestPath('Index.md', 'Broken.md')).toBeNull();
    expect(engine.findShortestPath('Notes/Lonely.md', 'Index.md')).toBeNull();
  });

  it('AC-08.1 … AC-08.3, AC-09.1 … AC-09.4, AC-10.1 … AC-10.4: reports isolated notes, weak components and a directed cycle', () => {
    expect(engine.getIsolatedNotes()).toEqual(['Notes/Lonely.md']);
    expect(canonicalPartition(engine.getWeaklyConnectedComponents())).toEqual(
      canonicalPartition([
        ['Broken.md', 'CS/Graph.md', 'Index.md', 'Math/Graph.md'],
        ['Notes/Lonely.md'],
      ]),
    );
    const cycle = engine.findCycle();
    expect(cycle).not.toBeNull();
    expect(isClosedSimpleCycle(cycle as string[], VAULT_EDGES)).toBe(true);
  });

  it('AC-02.4: keeps a note with malformed YAML, uses its file name as title, extracts its links and reports the error', () => {
    const diagnostics = engine.getDiagnostics();

    expect(engine.getNotes().find((note) => note.id === 'Broken.md')).toEqual({
      id: 'Broken.md',
      path: 'Broken.md',
      fileName: 'Broken.md',
      title: 'Broken',
      aliases: [],
      tags: [],
    });
    expect(engine.getLinks().filter((link) => link.source === 'Broken.md')).toEqual(
      VAULT_LINKS.slice(0, 2),
    );
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({ source: 'Broken.md', kind: 'yaml-syntax-error' });
    const span = diagnostics[0]?.span as { start: number; end: number };
    const yamlBlock = { start: 4, end: VAULT['Broken.md']?.indexOf('---', 3) as number };
    expect(yamlBlock.start).toBeLessThanOrEqual(span.start);
    expect(span.start).toBeLessThanOrEqual(span.end);
    expect(span.end).toBeLessThanOrEqual(yamlBlock.end);
  });

  it('rejects queries about a note that is not in the graph with UnknownNoteError', () => {
    expect(() => engine.getIncoming('Nope.md')).toThrow(UnknownNoteError);
    expect(() => engine.getDegree('Nope.md')).toThrow(UnknownNoteError);
    expect(() => engine.findShortestPath('Index.md', 'Nope.md')).toThrow(UnknownNoteError);
  });

  it('returns copies, so changing a returned value does not change the engine state', () => {
    const before = snapshot(engine);

    engine.getNotes()[3]?.aliases.push('Injected');
    const ambiguous = engine.getLinks()[5];
    if (ambiguous?.status === 'ambiguous') ambiguous.candidates.length = 0;
    engine.getProblemLinks().pop();
    engine.getOutgoing('Index.md').push('Ghost.md');
    const edge = engine.getEdges()[0];
    if (edge !== undefined) edge.to = 'Ghost.md';
    const diagnostic = engine.getDiagnostics()[0];
    if (diagnostic !== undefined) diagnostic.span.start = -1;

    expect(snapshot(engine)).toEqual(before);
    expect(engine.getDegree('Index.md')).toEqual({ inDegree: 2, outDegree: 3 });
  });
});

describe('SynoraEngine build lifecycle', () => {
  it('starts empty before the first build', () => {
    const fresh = new SynoraEngine();

    expect(snapshot(fresh)).toEqual({
      notes: [],
      edges: [],
      links: [],
      problems: [],
      diagnostics: [],
    });
    expect(fresh.getIsolatedNotes()).toEqual([]);
    expect(fresh.getWeaklyConnectedComponents()).toEqual([]);
    expect(fresh.findCycle()).toBeNull();
  });

  it('AC-02.6, AC-03.1: builds the graph when one note nests a list 3,000 levels deep', async () => {
    const deep = `${'- '.repeat(3000)}see [[Target]]\n`;
    const folder = await directoryWith({ 'Deep.md': deep, 'Target.md': 'Back to [[Deep]].\n' });

    await engine.build(folder);

    expect(engine.getNotes().map((note) => note.id)).toEqual(['Deep.md', 'Target.md']);
    expect(engine.getLinks()).toEqual([
      { status: 'resolved', text: '[[Target]]', source: 'Deep.md', target: 'Target.md' },
      { status: 'resolved', text: '[[Deep]]', source: 'Target.md', target: 'Deep.md' },
    ]);
    expect(sortedEdgeKeys(engine.getEdges())).toEqual(
      sortedEdgeKeys([
        { from: 'Deep.md', to: 'Target.md' },
        { from: 'Target.md', to: 'Deep.md' },
      ]),
    );
  });

  it('AC-01.4: builds an empty graph from an empty directory', async () => {
    const empty = await directoryWith({});

    await engine.build(empty);

    expect(snapshot(engine)).toEqual({
      notes: [],
      edges: [],
      links: [],
      problems: [],
      diagnostics: [],
    });
    expect(engine.findCycle()).toBeNull();
  });

  it('gives identical results when the same directory is built again, without accumulating state', async () => {
    const first = snapshot(engine);

    await engine.build(vault);

    expect(snapshot(engine)).toEqual(first);
  });

  it('replaces the previous graph when a different directory is built', async () => {
    const other = await directoryWith({ 'A.md': 'Go to [[B]].', 'B.md': 'Nothing.' });

    await engine.build(other);

    expect(engine.getNotes().map((note) => note.id)).toEqual(['A.md', 'B.md']);
    expect(engine.getEdges()).toEqual([{ from: 'A.md', to: 'B.md' }]);
    expect(engine.getLinks()).toEqual([
      { text: '[[B]]', source: 'A.md', status: 'resolved', target: 'B.md' },
    ]);
    expect(engine.getDiagnostics()).toEqual([]);
    expect(() => engine.getDegree('Index.md')).toThrow(UnknownNoteError);
  });

  it('AC-01.4: keeps the last successful graph when a rebuild fails because the directory is missing', async () => {
    const before = snapshot(engine);
    const missing = join(vault, 'does-not-exist');

    await expect(engine.build(missing)).rejects.toMatchObject({
      name: 'ScanError',
      reason: 'not-found',
      path: missing,
    });
    await expect(engine.build(missing)).rejects.toBeInstanceOf(ScanError);

    expect(snapshot(engine)).toEqual(before);
  });
});

describe('SynoraEngine — Unicode names (syntax §3.5)', () => {
  const composed = 'Caf\u00E9';
  const decomposed = 'Cafe\u0301';

  it('AC-04.5, AC-12.3 … AC-12.6: resolves canonically equivalent names on real files and keeps the originals', async () => {
    const folder = await directoryWith({
      [`${composed}.md`]: '# Café\n',
      'Index.md': `[[${decomposed}]] [[cafe\u0301]] [[R\u00E9]]\n`,
      'a/R\u00E9.md': '',
      'b/Re\u0301.md': '',
    });

    await engine.build(folder);

    expect(engine.getNotes().map((note) => [note.id, note.title])).toEqual([
      ['Caf\u00E9.md', composed],
      ['Index.md', 'Index'],
      ['a/R\u00E9.md', 'R\u00E9'],
      ['b/Re\u0301.md', 'Re\u0301'],
    ]);
    expect(engine.getLinks()).toEqual([
      {
        status: 'resolved',
        text: `[[${decomposed}]]`,
        source: 'Index.md',
        target: `${composed}.md`,
      },
      { status: 'unresolved', text: '[[cafe\u0301]]', source: 'Index.md' },
      {
        status: 'ambiguous',
        text: '[[R\u00E9]]',
        source: 'Index.md',
        candidates: ['a/R\u00E9.md', 'b/Re\u0301.md'],
      },
    ]);
    expect(engine.getEdges()).toEqual([{ from: 'Index.md', to: `${composed}.md` }]);
  });
});

const runsAsRoot = typeof process.getuid === 'function' && process.getuid() === 0;

describe('SynoraEngine.build() — negative scenarios (AC-01.4, syntax §3.4)', () => {
  it('resolves by name when only the label or the heading contains "/"', async () => {
    const folder = await directoryWith({
      'CS/Algorithms.md': '',
      'Index.md': '[[Algorithms|either/or]] [[Algorithms#A/B]]\n',
    });

    await engine.build(folder);

    expect(engine.getLinks()).toEqual([
      {
        status: 'resolved',
        text: '[[Algorithms|either/or]]',
        source: 'Index.md',
        target: 'CS/Algorithms.md',
      },
      {
        status: 'resolved',
        text: '[[Algorithms#A/B]]',
        source: 'Index.md',
        target: 'CS/Algorithms.md',
      },
    ]);
  });

  it('applies the documented "/" rule to targets, titles, aliases, labels and headings on real files', async () => {
    const folder = await directoryWith({
      'docs/Net.md': '---\ntitle: TCP/IP\naliases: [either/or, Protocols]\n---\n',
      'Index.md':
        '[[docs/Net]] [[TCP/IP]] [[either/or]] [[x/Net]] [[Net|a/b]] [[Net#x/y]] [[Protocols]]\n',
    });

    await engine.build(folder);

    expect(
      engine
        .getLinks()
        .map((link) => [link.text, link.status, link.status === 'resolved' ? link.target : null]),
    ).toEqual([
      ['[[docs/Net]]', 'resolved', 'docs/Net.md'],
      ['[[TCP/IP]]', 'unresolved', null],
      ['[[either/or]]', 'unresolved', null],
      ['[[x/Net]]', 'unresolved', null],
      ['[[Net|a/b]]', 'resolved', 'docs/Net.md'],
      ['[[Net#x/y]]', 'resolved', 'docs/Net.md'],
      ['[[Protocols]]', 'resolved', 'docs/Net.md'],
    ]);
  });

  it('AC-02.6, AC-03.2: links in quote and callout text become edges; links in code inside quotes, after a thematic break or after a setext heading do not', async () => {
    const folder = await directoryWith({
      'A.md': '',
      'B.md': '',
      'C.md': '',
      'Code.md': '',
      'Index.md': [
        '> Quote [[A]]',
        '',
        '> [!note] Callout [[B]]',
        '> ~~~',
        '> [[Code]]',
        '> ~~~',
        '',
        'Setext [[C]]',
        '---',
        '    [[Code]]',
        '',
        '***',
        '    [[Code]]',
        '',
        '>     [[Code]]',
      ].join('\n'),
    });

    await engine.build(folder);

    expect(engine.getLinks().map((link) => link.text)).toEqual(['[[A]]', '[[B]]', '[[C]]']);
    expect(engine.getOutgoing('Index.md')).toEqual(['A.md', 'B.md', 'C.md']);
    expect(engine.getIncoming('Code.md')).toEqual([]);
  });

  it('AC-02.6, AC-03.2: links in HTML blocks, comments and tag attributes create no edge; links after a block and between inline tags do', async () => {
    const folder = await directoryWith({
      'A.md': '',
      'B.md': '',
      'C.md': '',
      'Hidden.md': '',
      'Index.md': [
        '<!-- [[Hidden]] -->',
        '[[A]]',
        '',
        '<div>',
        '[[Hidden]]',
        '</div>',
        '',
        '> <pre>',
        '> [[Hidden]]',
        '> </pre>',
        '> [[B]]',
        '',
        'Text <span title="[[Hidden]]">[[C]]</span> <!-- [[Hidden]] -->',
      ].join('\n'),
    });

    await engine.build(folder);

    expect(engine.getLinks().map((link) => link.text)).toEqual(['[[A]]', '[[B]]', '[[C]]']);
    expect(engine.getOutgoing('Index.md')).toEqual(['A.md', 'B.md', 'C.md']);
    expect(engine.getIncoming('Hidden.md')).toEqual([]);
  });

  async function expectRejectedRebuild(path: string, reason: string): Promise<void> {
    const before = snapshot(engine);

    const result = engine.build(path);

    await expect(result).rejects.toBeInstanceOf(ScanError);
    await expect(result).rejects.toMatchObject({ reason });
    expect(snapshot(engine)).toEqual(before);
  }

  it('AC-01.4: rejects a file instead of a folder with not-a-directory and keeps the previous graph', async () => {
    const folder = await directoryWith({ 'note.md': 'Text.\n' });

    await expectRejectedRebuild(join(folder, 'note.md'), 'not-a-directory');
  });

  it.skipIf(runsAsRoot)(
    'AC-01.4: rejects an unreadable folder, an unreadable nested folder and an unreadable file and keeps the previous graph',
    async () => {
      const folder = await directoryWith({
        'Top.md': '',
        'nested/Inner.md': '',
        'file/Locked.md': '',
      });
      const cases: Array<[string, string]> = [
        [folder, folder],
        [join(folder, 'nested'), folder],
        [join(folder, 'file', 'Locked.md'), folder],
      ];
      for (const [locked, root] of cases) {
        await chmod(locked, 0o000);
        try {
          await expectRejectedRebuild(root, 'unreadable');
        } finally {
          await chmod(locked, locked.endsWith('.md') ? 0o644 : 0o755);
        }
      }
    },
  );
});
