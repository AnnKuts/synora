import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { GraphAnalysis } from '../../src/graph/graph-analysis.js';
import { buildGraph } from '../../src/graph/graph-builder.js';
import type { GraphModel } from '../../src/graph/graph-model.js';
import { parseNote } from '../../src/knowledge/knowledge-parser.js';
import type { KnowledgeNote } from '../../src/knowledge/types.js';
import {
  type LinkResolution,
  LinkResolver,
  problemLinks,
} from '../../src/resolver/link-resolver.js';
import { scanMarkdownFiles } from '../../src/scanner/markdown-scanner.js';
import {
  canonicalPartition,
  type Edge,
  isClosedSimpleCycle,
  sortedEdgeKeys,
} from '../graph/support/oracles.js';

const FILES: Record<string, string> = {
  'Index.md': [
    '# Index',
    '',
    'See [[Graph Theory]], [[Graph]], [[CS/Graph]] and [[CS/Graph]] again.',
    '',
    '- [[Missing]]',
    '- [[Index]]',
    '',
    '```',
    '[[Hidden]]',
    '```',
  ].join('\n'),
  'CS/Graph.md': 'Back to [[Index]] and [[Math/Graph|maths]].',
  'Math/Graph.md': '---\ntitle: Graph Theory\naliases:\n  - Graphs\n---\nLinks to [[CS/Graph]].',
  'Broken.md':
    '---\ntitle: [bad\naliases:\n  - Broken Alias\n---\nSee [[Graphs]] and [[Broken Alias]].',
  'Notes/Lonely.md': 'No links here.',
  'Notes/readme.txt': '[[Index]]',
};

const EXPECTED_EDGES: Edge[] = [
  ['Broken.md', 'Math/Graph.md'],
  ['CS/Graph.md', 'Index.md'],
  ['CS/Graph.md', 'Math/Graph.md'],
  ['Index.md', 'Math/Graph.md'],
  ['Index.md', 'CS/Graph.md'],
  ['Index.md', 'Index.md'],
  ['Math/Graph.md', 'CS/Graph.md'],
];

let root: string;
let notes: KnowledgeNote[];
let resolutions: LinkResolution[];
let graph: GraphModel<KnowledgeNote>;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'synora-resolve-'));
  for (const [relativePath, content] of Object.entries(FILES)) {
    await mkdir(join(root, relativePath, '..'), { recursive: true });
    await writeFile(join(root, relativePath), content);
  }
});

beforeEach(async () => {
  notes = (await scanMarkdownFiles(root)).map(parseNote);
  resolutions = new LinkResolver(notes).resolveAll();
  graph = buildGraph(notes, resolutions);
});

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('Scanner → Knowledge Syntax Parser → Link Resolver → Graph Builder → Graph Analysis (real files)', () => {
  it('AC-03.1, AC-03.5: creates one vertex per Markdown file, keeping same-named files apart and ignoring other files', () => {
    expect(graph.getNoteIds()).toEqual([
      'Broken.md',
      'CS/Graph.md',
      'Index.md',
      'Math/Graph.md',
      'Notes/Lonely.md',
    ]);
    expect(graph.getNote('Math/Graph.md')).toMatchObject({
      title: 'Graph Theory',
      aliases: ['Graphs'],
    });
    expect(graph.getNote('Broken.md')).toMatchObject({ title: 'Broken', aliases: [] });
  });

  it('AC-04.1 … AC-04.4: resolves every occurrence with the expected status, target or candidates, and tier', () => {
    expect(resolutions.map((r) => [r.link.source, r.link.text, r.link, r.tier])).toEqual([
      [
        'Broken.md',
        '[[Graphs]]',
        { text: '[[Graphs]]', source: 'Broken.md', status: 'resolved', target: 'Math/Graph.md' },
        'alias',
      ],
      [
        'Broken.md',
        '[[Broken Alias]]',
        { text: '[[Broken Alias]]', source: 'Broken.md', status: 'unresolved' },
        null,
      ],
      [
        'CS/Graph.md',
        '[[Index]]',
        { text: '[[Index]]', source: 'CS/Graph.md', status: 'resolved', target: 'Index.md' },
        'fileName',
      ],
      [
        'CS/Graph.md',
        '[[Math/Graph|maths]]',
        {
          text: '[[Math/Graph|maths]]',
          source: 'CS/Graph.md',
          status: 'resolved',
          target: 'Math/Graph.md',
        },
        'path',
      ],
      [
        'Index.md',
        '[[Graph Theory]]',
        {
          text: '[[Graph Theory]]',
          source: 'Index.md',
          status: 'resolved',
          target: 'Math/Graph.md',
        },
        'title',
      ],
      [
        'Index.md',
        '[[Graph]]',
        {
          text: '[[Graph]]',
          source: 'Index.md',
          status: 'ambiguous',
          candidates: ['CS/Graph.md', 'Math/Graph.md'],
        },
        'fileName',
      ],
      [
        'Index.md',
        '[[CS/Graph]]',
        { text: '[[CS/Graph]]', source: 'Index.md', status: 'resolved', target: 'CS/Graph.md' },
        'path',
      ],
      [
        'Index.md',
        '[[CS/Graph]]',
        { text: '[[CS/Graph]]', source: 'Index.md', status: 'resolved', target: 'CS/Graph.md' },
        'path',
      ],
      [
        'Index.md',
        '[[Missing]]',
        { text: '[[Missing]]', source: 'Index.md', status: 'unresolved' },
        null,
      ],
      [
        'Index.md',
        '[[Index]]',
        { text: '[[Index]]', source: 'Index.md', status: 'resolved', target: 'Index.md' },
        'fileName',
      ],
      [
        'Math/Graph.md',
        '[[CS/Graph]]',
        {
          text: '[[CS/Graph]]',
          source: 'Math/Graph.md',
          status: 'resolved',
          target: 'CS/Graph.md',
        },
        'path',
      ],
    ]);
  });

  it('AC-05.1 … AC-05.6: lists only the unresolved and ambiguous occurrences, including the note with broken YAML', () => {
    expect(problemLinks(resolutions)).toEqual([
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

  it('AC-03.2, AC-03.3, AC-03.6, AC-03.7: builds one edge per resolved pair, including a self-loop and no edges for problem links', () => {
    expect(sortedEdgeKeys(graph.getEdges())).toEqual(
      sortedEdgeKeys(EXPECTED_EDGES.map(([from, to]) => ({ from, to }))),
    );
    expect(EXPECTED_EDGES.map(([from, to]) => [from, to, graph.getEdgeSupport(from, to)])).toEqual([
      ['Broken.md', 'Math/Graph.md', 1],
      ['CS/Graph.md', 'Index.md', 1],
      ['CS/Graph.md', 'Math/Graph.md', 1],
      ['Index.md', 'Math/Graph.md', 1],
      ['Index.md', 'CS/Graph.md', 2],
      ['Index.md', 'Index.md', 1],
      ['Math/Graph.md', 'CS/Graph.md', 1],
    ]);
    expect(graph.getDegree('Index.md')).toEqual({ inDegree: 2, outDegree: 3 });
  });

  it('US-06 … US-10: answers analysis queries on the built graph', () => {
    const analysis = new GraphAnalysis(graph);

    expect(analysis.getIsolatedNotes()).toEqual(['Notes/Lonely.md']);
    expect(analysis.findShortestPath('Broken.md', 'Index.md')).toEqual([
      'Broken.md',
      'Math/Graph.md',
      'CS/Graph.md',
      'Index.md',
    ]);
    expect(analysis.findShortestPath('Notes/Lonely.md', 'Index.md')).toBeNull();
    expect(canonicalPartition(analysis.getWeaklyConnectedComponents())).toEqual(
      canonicalPartition([
        ['Broken.md', 'CS/Graph.md', 'Index.md', 'Math/Graph.md'],
        ['Notes/Lonely.md'],
      ]),
    );
    const cycle = analysis.findCycle();
    expect(cycle).not.toBeNull();
    expect(isClosedSimpleCycle(cycle as string[], EXPECTED_EDGES)).toBe(true);
  });
});
