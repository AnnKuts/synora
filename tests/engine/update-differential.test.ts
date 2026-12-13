import { mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { KnowledgeGraph } from '../../src/engine/knowledge-graph.js';
import { SynoraEngine } from '../../src/index.js';
import { parseNote } from '../../src/knowledge/knowledge-parser.js';
import type { KnowledgeNote } from '../../src/knowledge/types.js';
import { fileName, PATHS, plan, render, scenario, type Step } from './support/change-sequences.js';
import { runs } from '../support/property.js';
import { expectConsistent } from './support/consistency.js';
import { scaled } from '../support/timeouts.js';

function parsedNotes(
  files: ReadonlyMap<string, string>,
  paths?: readonly string[],
): KnowledgeNote[] {
  return (paths ?? [...files.keys()]).map((relativePath) =>
    parseNote({
      fileName: fileName(relativePath),
      relativePath,
      content: files.get(relativePath) ?? '',
    }),
  );
}

function sorted(values: readonly string[]): string[] {
  return [...values].sort();
}

function knowledgeRecord(knowledge: KnowledgeGraph) {
  const { graph } = knowledge;
  return {
    notes: knowledge.notes(),
    links: knowledge.links().map(({ occurrence, link, tier }) => ({ occurrence, link, tier })),
    edges: sorted(
      graph.getEdges().map(({ from, to }) => `${from} -> ${to} x${graph.getEdgeSupport(from, to)}`),
    ),
    adjacency: sorted(graph.getNoteIds()).map((id) => ({
      id,
      incoming: sorted(graph.getIncoming(id)),
      outgoing: sorted(graph.getOutgoing(id)),
    })),
  };
}

function edgeSet(engine: SynoraEngine): Set<string> {
  return new Set(engine.getEdges().map(({ from, to }) => `${from}\0${to}`));
}

function expectValidPath(
  edges: ReadonlySet<string>,
  path: readonly string[],
  from: string,
  to: string,
): void {
  expect(path[0]).toBe(from);
  expect(path.at(-1)).toBe(to);
  for (let i = 0; i < path.length - 1; i++) {
    expect(edges.has(`${path[i]}\0${path[i + 1]}`)).toBe(true);
  }
}

function expectValidCycle(edges: ReadonlySet<string>, cycle: readonly string[]): void {
  expect(cycle.length).toBeGreaterThanOrEqual(2);
  expect(cycle[0]).toBe(cycle.at(-1));
  const interior = cycle.slice(0, -1);
  expect(new Set(interior).size).toBe(interior.length);
  for (let i = 0; i < cycle.length - 1; i++) {
    expect(edges.has(`${cycle[i]}\0${cycle[i + 1]}`)).toBe(true);
  }
}

function expectEquivalentPathsAndCycle(engine: SynoraEngine, fresh: SynoraEngine): void {
  const edges = edgeSet(engine);
  const engineCycle = engine.findCycle();
  const freshCycle = fresh.findCycle();
  expect(engineCycle !== null).toBe(freshCycle !== null);
  if (engineCycle !== null) {
    expectValidCycle(edges, engineCycle);
  }
  const ids = engine.getNotes().map((note) => note.id);
  for (const from of ids) {
    for (const to of ids) {
      const actual = engine.findShortestPath(from, to);
      const expected = fresh.findShortestPath(from, to);
      if (expected === null) {
        expect(actual).toBeNull();
      } else {
        expect(actual).not.toBeNull();
        expect(actual!.length).toBe(expected.length);
        expectValidPath(edges, actual!, from, to);
      }
    }
  }
}

function engineRecord(engine: SynoraEngine) {
  const notes = engine.getNotes();
  const cycle = engine.findCycle();
  return {
    notes,
    links: engine.getLinks(),
    problems: engine.getProblemLinks(),
    diagnostics: engine.getDiagnostics(),
    edges: sorted(engine.getEdges().map(({ from, to }) => `${from} -> ${to}`)),
    adjacency: notes.map(({ id }) => ({
      id,
      incoming: sorted(engine.getIncoming(id)),
      outgoing: sorted(engine.getOutgoing(id)),
      degree: engine.getDegree(id),
    })),
    isolated: engine.getIsolatedNotes(),
    components: engine.getWeaklyConnectedComponents(),
    hasCycle: cycle !== null,
  };
}

function changedPaths(step: Step): string[] {
  return [...step.added, ...step.modified];
}

describe('AC-11.6: update() equals a fresh build after every step of a generated change sequence', () => {
  it(
    'KnowledgeGraph.apply: complete notes, every link occurrence with status, target, candidates and tier, edges with support counts',
    () => {
      fc.assert(
        fc.property(scenario, ({ initial, steps }) => {
          let files = new Map(initial.map(([path, spec]) => [path, render(spec)]));
          const knowledge = new KnowledgeGraph(parsedNotes(files));
          for (const operations of steps) {
            const step = plan(files, operations);
            knowledge.apply(parsedNotes(step.files, changedPaths(step)), step.deleted);
            files = step.files;
            expectConsistent(knowledge);
            expect(knowledgeRecord(knowledge)).toEqual(
              knowledgeRecord(new KnowledgeGraph(parsedNotes(files))),
            );
          }
        }),
        runs(20261207, 400),
      );
    },
    scaled(60_000),
  );

  it(
    'SynoraEngine on real files: every public result equals a fresh build() of the folder',
    async () => {
      await fc.assert(
        fc.asyncProperty(scenario, async ({ initial, steps }) => {
          const root = await mkdtemp(join(tmpdir(), 'synora-differential-'));
          const write = async (path: string, content: string): Promise<void> => {
            await mkdir(join(root, path, '..'), { recursive: true });
            await writeFile(join(root, path), content);
          };
          try {
            let files = new Map(initial.map(([path, spec]) => [path, render(spec)]));
            for (const [path, content] of files) {
              await write(path, content);
            }
            const engine = new SynoraEngine();
            await engine.build(root);
            for (const operations of steps) {
              const step = plan(files, operations);
              const renamedTo = new Set(step.renamed.map(([, to]) => to));
              for (const [from, to] of step.renamed) {
                await mkdir(join(root, to, '..'), { recursive: true });
                await rename(join(root, from), join(root, to));
              }
              for (const path of step.deleted.filter(
                (path) => !step.renamed.some(([from]) => from === path),
              )) {
                await rm(join(root, path));
              }
              for (const path of changedPaths(step).filter((path) => !renamedTo.has(path))) {
                await write(path, step.files.get(path) ?? '');
              }
              files = step.files;

              await engine.update({
                added: step.added,
                modified: step.modified,
                deleted: step.deleted,
              });

              const fresh = new SynoraEngine();
              await fresh.build(root);
              expect(engineRecord(engine)).toEqual(engineRecord(fresh));
              expectEquivalentPathsAndCycle(engine, fresh);
            }
          } finally {
            await rm(root, { recursive: true, force: true });
          }
        }),
        runs(20261208, 30),
      );
    },
    scaled(120_000),
  );

  it('the generator reaches Unicode collisions, tier changes, renames, deletion of the only target and broken YAML', () => {
    const reached = new Set<string>();
    for (const { initial, steps } of fc.sample(scenario, { seed: 20261207, numRuns: 400 })) {
      let files = new Map(initial.map(([path, spec]) => [path, render(spec)]));
      let before = new KnowledgeGraph(parsedNotes(files));
      for (const operations of steps) {
        const step = plan(files, operations);
        files = step.files;
        const after = new KnowledgeGraph(parsedNotes(files));
        if (step.renamed.length > 0) reached.add('rename');
        const changed = new Set([...changedPaths(step), ...step.deleted]);
        const previous = new Map(
          before
            .links()
            .map((resolution) => [
              `${resolution.occurrence.source} ${resolution.occurrence.span.start}`,
              resolution,
            ]),
        );
        for (const resolution of after.links()) {
          const { link, tier } = resolution;
          if (tier !== null) reached.add(`tier ${tier}`);
          if (
            link.status === 'ambiguous' &&
            link.candidates.includes(PATHS[5]) &&
            link.candidates.includes(PATHS[6])
          ) {
            reached.add('unicode collision');
          }
          if (changed.has(link.source)) continue;
          const old = previous.get(`${link.source} ${resolution.occurrence.span.start}`);
          if (old === undefined) continue;
          if (old.tier !== null && tier !== null && old.tier !== tier) reached.add('tier change');
          if (old.link.status === 'resolved' && link.status === 'ambiguous')
            reached.add('becomes ambiguous');
          if (
            old.link.status === 'resolved' &&
            link.status === 'unresolved' &&
            step.deleted.includes(old.link.target)
          ) {
            reached.add('only target deleted');
          }
        }
        if (after.notes().some((note) => note.diagnostics.length > 0)) reached.add('broken yaml');
        for (const [path, text] of files) {
          if (text.includes('\r\n')) reached.add('crlf');
          if (/\r(?!\n)/.test(text)) reached.add('cr');
          if (text.startsWith('\uFEFF')) reached.add('bom');
          if (text.includes('```')) reached.add('code body');
          if (text.includes('> quoted')) reached.add('quote body');
          if (path.startsWith('p/q/r/')) reached.add('deep path');
        }
        before = after;
      }
    }
    expect(sorted([...reached])).toEqual([
      'becomes ambiguous',
      'bom',
      'broken yaml',
      'code body',
      'cr',
      'crlf',
      'deep path',
      'only target deleted',
      'quote body',
      'rename',
      'tier alias',
      'tier change',
      'tier fileName',
      'tier path',
      'tier title',
      'unicode collision',
    ]);
  });
});
