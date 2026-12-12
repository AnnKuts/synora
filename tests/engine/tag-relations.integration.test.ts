import { mkdir, rm, unlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import fc from 'fast-check';
import { afterEach, describe, expect, it } from 'vitest';
import { SynoraEngine, UnknownNoteError } from '../../src/index.js';
import { runs } from '../support/property.js';
import { vaultWith } from './support/vault-files.js';

const roots: string[] = [];

afterEach(async () => {
  for (const root of roots.splice(0)) {
    await rm(root, { recursive: true, force: true });
  }
});

function note(tags: readonly string[], body = ''): string {
  return tags.length === 0
    ? body
    : `---\ntags:\n${tags.map((tag) => `  - ${JSON.stringify(tag)}`).join('\n')}\n---\n${body}`;
}

async function built(
  files: Record<string, string>,
): Promise<{ root: string; engine: SynoraEngine }> {
  const root = await vaultWith(files);
  roots.push(root);
  const engine = new SynoraEngine();
  await engine.build(root);
  return { root, engine };
}

/** Everything the tag queries return, for comparing an updated engine with a fresh build. */
function tagState(engine: SynoraEngine) {
  const ids = engine.getNotes().map((n) => n.id);
  return {
    relations: [...engine.iterateTagRelations()],
    twoOrMore: [...engine.iterateTagRelations({ minSharedTags: 2 })],
    related: ids.map((id) => [id, engine.getTagRelatedNotes(id)]),
  };
}

async function expectSameAsFreshBuild(root: string, engine: SynoraEngine): Promise<void> {
  const fresh = new SynoraEngine();
  await fresh.build(root);
  expect(tagState(engine)).toEqual(tagState(fresh));
}

describe('SynoraEngine tag relations (EXT-06.1 … EXT-06.3)', () => {
  it('relates notes sharing tags, apart from wiki links, and answers per note and per pair', async () => {
    const { engine } = await built({
      'A.md': note(['graphs', 'maths'], '[[C]]'),
      'B.md': note(['maths', 'graphs', 'maths']),
      'C.md': note(['history']),
      'D.md': '---\ntags: [maths, 67]\n---\n',
    });

    expect([...engine.iterateTagRelations()]).toEqual([
      { notes: ['A.md', 'B.md'], sharedTags: ['graphs', 'maths'] },
    ]);
    expect(engine.getTagRelatedNotes('A.md')).toEqual([
      { noteId: 'B.md', sharedTags: ['graphs', 'maths'] },
    ]);
    expect(engine.getTagRelatedNotes('C.md')).toEqual([]);
    expect(engine.getTagRelatedNotes('D.md')).toEqual([]);
    expect(engine.getSharedTags('B.md', 'A.md')).toEqual(['graphs', 'maths']);
    expect(engine.getSharedTags('A.md', 'A.md')).toEqual([]);
    expect(engine.getEdges()).toEqual([{ from: 'A.md', to: 'C.md' }]);
    expect(engine.getIsolatedNotes()).toEqual(['B.md', 'D.md']);
  });

  it('rejects unknown notes and invalid thresholds', async () => {
    const { engine } = await built({ 'A.md': note(['x']) });

    expect(() => engine.getTagRelatedNotes('Missing.md')).toThrow(UnknownNoteError);
    expect(() => engine.getSharedTags('A.md', 'Missing.md')).toThrow(UnknownNoteError);
    expect(() => engine.getTagRelatedNotes('A.md', { minSharedTags: 0 })).toThrow(RangeError);
    expect(() => engine.iterateTagRelations({ minSharedTags: 1.5 })).toThrow(RangeError);
  });

  it('follows tag edits, added, deleted and renamed notes and malformed YAML, like a fresh build (EXT-06.4)', async () => {
    const { root, engine } = await built({
      'A.md': note(['x', 'y']),
      'B.md': note(['y']),
      'C.md': note(['z']),
    });

    await writeFile(join(root, 'C.md'), note(['y', 'x']));
    await engine.update({ added: [], modified: ['C.md'], deleted: [] });
    await expectSameAsFreshBuild(root, engine);
    expect(engine.getTagRelatedNotes('C.md').map((r) => r.noteId)).toEqual(['A.md', 'B.md']);

    await writeFile(join(root, 'D.md'), note(['x']));
    await unlink(join(root, 'B.md'));
    await engine.update({ added: ['D.md'], modified: [], deleted: ['B.md'] });
    await expectSameAsFreshBuild(root, engine);

    await engine.renameNote('A.md', 'sub/A2.md');
    await expectSameAsFreshBuild(root, engine);
    expect(engine.getTagRelatedNotes('sub/A2.md').map((r) => r.noteId)).toEqual(['C.md', 'D.md']);

    await writeFile(join(root, 'D.md'), '---\ntags: [x\n---\nbody');
    await engine.update({ added: [], modified: ['D.md'], deleted: [] });
    await expectSameAsFreshBuild(root, engine);
    expect(engine.getTagRelatedNotes('D.md')).toEqual([]);
  });
});

describe('tag relations after generated change sequences equal a fresh build (EXT-06.4)', () => {
  const step = fc.record({
    id: fc.constantFrom('a.md', 'b.md', 'c.md', 'd/e.md'),
    tags: fc.option(fc.array(fc.constantFrom('x', 'y', 'z', 'Y', 'перемога'), { maxLength: 3 }), {
      nil: null,
    }),
  });

  it('adds, edits and deletes notes; the incremental index matches a rebuild after every step', async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(step, { minLength: 1, maxLength: 6 }), async (steps) => {
        const { root, engine } = await built({ 'a.md': note(['x']), 'b.md': note(['x', 'y']) });
        const present = new Set(['a.md', 'b.md']);
        for (const { id, tags } of steps) {
          if (tags === null) {
            if (!present.has(id)) continue;
            await unlink(join(root, id));
            present.delete(id);
            await engine.update({ added: [], modified: [], deleted: [id] });
          } else {
            await vaultFile(root, id, note(tags));
            const added = !present.has(id);
            present.add(id);
            await engine.update({
              added: added ? [id] : [],
              modified: added ? [] : [id],
              deleted: [],
            });
          }
          await expectSameAsFreshBuild(root, engine);
        }
      }),
      runs(20261283, 25),
    );
  });
});

async function vaultFile(root: string, path: string, content: string): Promise<void> {
  await mkdir(dirname(join(root, path)), { recursive: true });
  await writeFile(join(root, path), content);
}

describe('wiki-link analysis is unchanged by tags (EXT-06.5)', () => {
  /** Every wiki-link query of the engine. */
  function linkState(engine: SynoraEngine) {
    const ids = engine.getNotes().map((n) => n.id);
    return {
      edges: engine.getEdges(),
      neighbours: ids.map((id) => [
        engine.getIncoming(id),
        engine.getOutgoing(id),
        engine.getDegree(id),
      ]),
      paths: ids.flatMap((from) => ids.map((to) => engine.findShortestPath(from, to))),
      isolated: engine.getIsolatedNotes(),
      weak: engine.getWeaklyConnectedComponents(),
      strong: engine.getStronglyConnectedComponents(),
      cycle: engine.findCycle(),
      cycles: [...engine.iterateElementaryCycles()],
      pageRank: engine.getPageRank(),
    };
  }

  const generated = fc
    .array(
      fc.tuple(fc.constantFrom('A', 'B', 'C', 'D', 'E'), fc.constantFrom('A', 'B', 'C', 'D', 'E')),
      {
        maxLength: 8,
      },
    )
    .chain((links) =>
      fc.tuple(
        fc.constant(links),
        fc.array(fc.constantFrom('x', 'y', 'z'), { minLength: 5, maxLength: 5 }),
      ),
    );

  it('every wiki-link query gives the same result whether the notes carry shared tags or not', async () => {
    await fc.assert(
      fc.asyncProperty(generated, async ([links, tags]) => {
        const bodies = Object.fromEntries(
          ['A', 'B', 'C', 'D', 'E'].map((name) => [
            name,
            links
              .filter(([from]) => from === name)
              .map(([, to]) => `[[${to}]]`)
              .join(' '),
          ]),
        );
        const plain = await built(
          Object.fromEntries(Object.entries(bodies).map(([n, b]) => [`${n}.md`, b])),
        );
        const tagged = await built(
          Object.fromEntries(
            Object.entries(bodies).map(([n, b], i) => [
              `${n}.md`,
              note([tags[i] ?? 'x', 'shared'], b),
            ]),
          ),
        );
        expect(linkState(tagged.engine)).toEqual(linkState(plain.engine));
        expect([...tagged.engine.iterateTagRelations()].length).toBe(10);
      }),
      runs(20261284, 25),
    );
  });
});
