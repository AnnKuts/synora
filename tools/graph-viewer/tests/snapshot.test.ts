import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { ScanError, SynoraEngine } from '../../../src/index.js';
import { loadSnapshot, synoraGraph } from '../synora-graph.js';
import { positionsKey } from '../src/layout-store.js';
import {
  createSnapshot,
  type GraphSnapshot,
  NO_TAG_RELATIONS,
  type SnapshotNote,
} from '../src/snapshot.js';

const VAULT = {
  'A.md': 'To [[B]], [[Graph]] and [[Missing]].',
  'B.md':
    '---\ntitle: Bee\naliases:\n  - B2\ntags:\n  - t1\n---\nBack to [[A]] and to itself [[B]].',
  'x/Graph.md': '',
  'y/Graph.md': '',
  'Alone.md': 'No links.',
  'C.md': 'Only points to [[A]].',
};

const roots: string[] = [];

async function directoryWith(files: Record<string, string>): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'synora-viewer-'));
  roots.push(root);
  for (const [relativePath, content] of Object.entries(files)) {
    await mkdir(join(root, relativePath, '..'), { recursive: true });
    await writeFile(join(root, relativePath), content);
  }
  return root;
}

function withSortedNeighbours(note: SnapshotNote): SnapshotNote {
  return { ...note, incoming: [...note.incoming].sort(), outgoing: [...note.outgoing].sort() };
}

function edgeKeys(snapshot: GraphSnapshot): string[] {
  return snapshot.edges.map((edge) => `${edge.source} -> ${edge.target}`).sort();
}

afterAll(async () => {
  await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true })));
});

describe('graph viewer snapshot (data preparation with SynoraEngine)', () => {
  it('contains every note with metadata, degrees and neighbours, including isolated and same-named notes', async () => {
    const root = await directoryWith(VAULT);

    const snapshot = await loadSnapshot(root);

    expect(snapshot.vaultName).toBe(basename(root));
    expect(snapshot.notes.map(withSortedNeighbours)).toEqual([
      {
        id: 'A.md',
        title: 'A',
        path: 'A.md',
        aliases: [],
        tags: [],
        inDegree: 2,
        outDegree: 1,
        incoming: ['B.md', 'C.md'],
        outgoing: ['B.md'],
        links: [
          { text: '[[B]]', source: 'A.md', status: 'resolved', target: 'B.md' },
          {
            text: '[[Graph]]',
            source: 'A.md',
            status: 'ambiguous',
            candidates: ['x/Graph.md', 'y/Graph.md'],
          },
          { text: '[[Missing]]', source: 'A.md', status: 'unresolved' },
        ],
      },
      {
        id: 'Alone.md',
        title: 'Alone',
        path: 'Alone.md',
        aliases: [],
        tags: [],
        inDegree: 0,
        outDegree: 0,
        incoming: [],
        outgoing: [],
        links: [],
      },
      {
        id: 'B.md',
        title: 'Bee',
        path: 'B.md',
        aliases: ['B2'],
        tags: ['t1'],
        inDegree: 2,
        outDegree: 2,
        incoming: ['A.md', 'B.md'],
        outgoing: ['A.md', 'B.md'],
        links: [
          { text: '[[A]]', source: 'B.md', status: 'resolved', target: 'A.md' },
          { text: '[[B]]', source: 'B.md', status: 'resolved', target: 'B.md' },
        ],
      },
      {
        id: 'C.md',
        title: 'C',
        path: 'C.md',
        aliases: [],
        tags: [],
        inDegree: 0,
        outDegree: 1,
        incoming: [],
        outgoing: ['A.md'],
        links: [{ text: '[[A]]', source: 'C.md', status: 'resolved', target: 'A.md' }],
      },
      {
        id: 'x/Graph.md',
        title: 'Graph',
        path: 'x/Graph.md',
        aliases: [],
        tags: [],
        inDegree: 0,
        outDegree: 0,
        incoming: [],
        outgoing: [],
        links: [],
      },
      {
        id: 'y/Graph.md',
        title: 'Graph',
        path: 'y/Graph.md',
        aliases: [],
        tags: [],
        inDegree: 0,
        outDegree: 0,
        incoming: [],
        outgoing: [],
        links: [],
      },
    ]);
  });

  it('has exactly the resolved edges, keeps the self-loop and creates no edge for unresolved or ambiguous links', async () => {
    const snapshot = await loadSnapshot(await directoryWith(VAULT));

    expect(edgeKeys(snapshot)).toEqual([
      'A.md -> B.md',
      'B.md -> A.md',
      'B.md -> B.md',
      'C.md -> A.md',
    ]);
    expect(snapshot.edges.some((edge) => edge.target.endsWith('Graph.md'))).toBe(false);
  });

  it('takes nodes and edges directly from the engine', async () => {
    const engine = new SynoraEngine();
    await engine.build(await directoryWith(VAULT));

    const snapshot = createSnapshot(engine, 'vault');

    expect(snapshot.notes.map((note) => note.id)).toEqual(engine.getNotes().map((note) => note.id));
    expect(snapshot.edges).toEqual(
      engine.getEdges().map((edge) => ({ source: edge.from, target: edge.to })),
    );
  });

  it('identifies a vault by its real absolute path, so vaults with the same folder name keep separate layouts', async () => {
    const first = await directoryWith({ 'notes/A.md': 'a' });
    const second = await directoryWith({ 'notes/A.md': 'a' });
    const [one, two] = await Promise.all([
      loadSnapshot(join(first, 'notes')),
      loadSnapshot(join(second, 'notes')),
    ]);

    expect([one.vaultName, two.vaultName]).toEqual(['notes', 'notes']);
    expect(one.vaultId).toBe(await realpath(join(first, 'notes')));
    expect(two.vaultId).toBe(await realpath(join(second, 'notes')));
    expect(positionsKey('2d', one.vaultId ?? '')).not.toBe(positionsKey('2d', two.vaultId ?? ''));
    expect(positionsKey('2d', one.vaultId ?? '')).not.toBe(positionsKey('2d', 'notes'));
  });

  it('returns an empty snapshot for an empty directory', async () => {
    const root = await directoryWith({});

    expect(await loadSnapshot(root)).toEqual({
      vaultName: basename(root),
      vaultId: await realpath(root),
      notes: [],
      edges: [],
      tagRelations: NO_TAG_RELATIONS,
    });
  });

  it('rejects a missing directory with the engine ScanError', async () => {
    await expect(loadSnapshot(join(tmpdir(), 'synora-viewer-missing-dir'))).rejects.toBeInstanceOf(
      ScanError,
    );
  });

  it('prepares the repository example vault examples/notes', async () => {
    const snapshot = await loadSnapshot('examples/notes');

    expect(snapshot.vaultName).toBe('notes');
    expect(snapshot.notes.map((note) => note.id)).toEqual([
      'CS/Algorithms.md',
      'CS/Sorting.md',
      'CompletelyAlone.md',
      'Graph.md',
      'Index.md',
      'Missing note.md',
      'Sorting.md',
    ]);
    expect(edgeKeys(snapshot)).toEqual([
      'CS/Algorithms.md -> Graph.md',
      'CS/Algorithms.md -> Index.md',
      'Graph.md -> CS/Algorithms.md',
      'Index.md -> CS/Algorithms.md',
      'Index.md -> Graph.md',
    ]);
  });

  it('serves the snapshot as the virtual module virtual:synora-graph', async () => {
    const root = await directoryWith(VAULT);
    const plugin = synoraGraph(root);
    const resolveId = plugin.resolveId as (source: string) => string | null;
    const load = plugin.load as (id: string) => Promise<string | null>;

    const id = resolveId('virtual:synora-graph') as string;
    const code = (await load(id)) as string;

    expect(resolveId('react')).toBeNull();
    expect(await load('/src/main.tsx')).toBeNull();
    expect(code.startsWith('export default ')).toBe(true);
    const { vaultId, ...published } = await loadSnapshot(root);
    expect(vaultId).toBe(await realpath(root));
    expect(JSON.parse(code.slice('export default '.length).replace(/;$/, ''))).toEqual(published);
    expect(code).not.toContain(root);
  });

  it('carries the tag relations from the engine, up to the drawing limit, and says when it stopped', async () => {
    const root = await directoryWith({
      'A.md': '---\ntags: [x, y]\n---\n',
      'B.md': '---\ntags: [x]\n---\n',
      'C.md': '---\ntags: [x, y]\n---\n',
      'D.md': 'no tags',
    });
    const engine = new SynoraEngine();
    await engine.build(root);

    expect(createSnapshot(engine, 'v').tagRelations).toEqual({
      relations: [
        { notes: ['A.md', 'B.md'], sharedTags: ['x'] },
        { notes: ['A.md', 'C.md'], sharedTags: ['x', 'y'] },
        { notes: ['B.md', 'C.md'], sharedTags: ['x'] },
      ],
      truncated: false,
      limit: 3000,
    });
    expect(createSnapshot(engine, 'v', 2).tagRelations).toEqual({
      relations: [
        { notes: ['A.md', 'B.md'], sharedTags: ['x'] },
        { notes: ['A.md', 'C.md'], sharedTags: ['x', 'y'] },
      ],
      truncated: true,
      limit: 2,
    });
    expect(createSnapshot(engine, 'v', 3).tagRelations.truncated).toBe(false);
  });
});
