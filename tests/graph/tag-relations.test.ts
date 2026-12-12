import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { minSharedTags, TagIndex, type TagRelation } from '../../src/graph/tag-relations.js';
import { runs } from '../support/property.js';

type Vault = Array<{ id: string; tags: string[] }>;

function indexOf(vault: Vault): TagIndex {
  const index = new TagIndex();
  for (const { id, tags } of vault) {
    index.set(id, tags);
  }
  return index;
}

/** Independent oracle: every unordered pair compared directly, O(n² · t). */
function pairwise(vault: Vault, minShared: number): TagRelation[] {
  const relations: TagRelation[] = [];
  const sorted = [...vault].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (let i = 0; i < sorted.length; i++) {
    for (let j = i + 1; j < sorted.length; j++) {
      const a = sorted[i] as Vault[number];
      const b = sorted[j] as Vault[number];
      const shared: string[] = [];
      for (const tag of a.tags) {
        if (b.tags.includes(tag) && !shared.includes(tag)) {
          shared.push(tag);
        }
      }
      shared.sort((x, y) => (x < y ? -1 : x > y ? 1 : 0));
      if (shared.length >= minShared) {
        relations.push({ notes: [a.id, b.id], sharedTags: shared });
      }
    }
  }
  return relations;
}

const TAGS = ['maths', 'Maths', 'graphs', 'перемога', 'é', 'é', '67', 'a b'];

const vaults = fc
  .uniqueArray(fc.constantFrom('a.md', 'b.md', 'c.md', 'd/e.md', 'f.md', 'g.md', 'h.md'), {
    maxLength: 7,
  })
  .chain((ids) =>
    fc.tuple(
      ...ids.map((id) =>
        fc.record({
          id: fc.constant(id),
          tags: fc.array(fc.constantFrom(...TAGS), { maxLength: 5 }),
        }),
      ),
    ),
  )
  .map((notes) => notes as Vault);

describe('tag relations: rules (EXT-06.1, EXT-06.2)', () => {
  const index = indexOf([
    { id: 'A.md', tags: ['maths', 'graphs', 'maths'] },
    { id: 'B.md', tags: ['graphs', 'maths'] },
    { id: 'C.md', tags: ['graphs'] },
    { id: 'D.md', tags: ['history'] },
    { id: 'E.md', tags: [] },
    { id: 'F.md', tags: ['Maths', 'métier'] },
    { id: 'G.md', tags: ['métier'] },
  ]);

  it('relates distinct notes sharing a tag, once per pair, with the sorted shared tags', () => {
    expect([...index.relations(1)]).toEqual([
      { notes: ['A.md', 'B.md'], sharedTags: ['graphs', 'maths'] },
      { notes: ['A.md', 'C.md'], sharedTags: ['graphs'] },
      { notes: ['B.md', 'C.md'], sharedTags: ['graphs'] },
    ]);
  });

  it('compares tags as stored: no case folding and no Unicode normalisation, like the tag filter', () => {
    expect(index.related('F.md', 1)).toEqual([]);
    expect(index.shared('A.md', 'F.md')).toEqual([]);
    expect(index.shared('F.md', 'G.md')).toEqual([]);
  });

  it('applies a minimum number of shared tags', () => {
    expect([...index.relations(2)]).toEqual([
      { notes: ['A.md', 'B.md'], sharedTags: ['graphs', 'maths'] },
    ]);
    expect([...index.relations(3)]).toEqual([]);
    expect(index.related('A.md', 2)).toEqual([{ noteId: 'B.md', sharedTags: ['graphs', 'maths'] }]);
  });

  it('gives notes without tags, unknown notes and a note with itself nothing', () => {
    expect(index.related('E.md', 1)).toEqual([]);
    expect(index.related('missing.md', 1)).toEqual([]);
    expect(index.shared('A.md', 'E.md')).toEqual([]);
    expect(index.related('A.md', 1).some((r) => r.noteId === 'A.md')).toBe(false);
  });

  it('checks the minimum: an integer of at least 1, default 1', () => {
    expect(minSharedTags()).toBe(1);
    expect(minSharedTags({ minSharedTags: 3 })).toBe(3);
    for (const value of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => minSharedTags({ minSharedTags: value })).toThrow(RangeError);
    }
  });

  it('yields relations lazily: the first one is available without enumerating the rest', () => {
    const generator = index.relations(1);
    expect(generator.next().value).toEqual({
      notes: ['A.md', 'B.md'],
      sharedTags: ['graphs', 'maths'],
    });
  });
});

describe('tag relations: properties against a pairwise oracle (EXT-06.1 … EXT-06.3)', () => {
  it('equals the oracle for every threshold; related and shared agree with the relations', () => {
    fc.assert(
      fc.property(vaults, fc.integer({ min: 1, max: 3 }), (vault, m) => {
        const index = indexOf(vault);
        const relations = [...index.relations(m)];
        expect(relations).toEqual(pairwise(vault, m));
        for (const { id } of vault) {
          const expected = relations
            .filter(({ notes }) => notes.includes(id))
            .map(({ notes, sharedTags }) => ({
              noteId: notes[0] === id ? notes[1] : notes[0],
              sharedTags,
            }))
            .sort((a, b) => (a.noteId < b.noteId ? -1 : a.noteId > b.noteId ? 1 : 0));
          expect(index.related(id, m)).toEqual(expected);
        }
        for (const { notes, sharedTags } of relations) {
          expect(index.shared(notes[0], notes[1])).toEqual(sharedTags);
          expect(index.shared(notes[1], notes[0])).toEqual(sharedTags);
        }
      }),
      runs(20261280, 300),
    );
  });

  it('does not depend on note order or on repeated tags', () => {
    fc.assert(
      fc.property(vaults, (vault) => {
        const reversed = [...vault].reverse();
        const repeated = vault.map(({ id, tags }) => ({ id, tags: [...tags, ...tags] }));
        const expected = [...indexOf(vault).relations(1)];
        expect([...indexOf(reversed).relations(1)]).toEqual(expected);
        expect([...indexOf(repeated).relations(1)]).toEqual(expected);
      }),
      runs(20261281, 200),
    );
  });

  it('reaches interesting vaults: shared groups, notes without tags, several shared tags', () => {
    const samples = fc.sample(vaults, { seed: 20261280, numRuns: 300 });
    const reached = (predicate: (vault: Vault) => boolean) => samples.filter(predicate).length;

    expect(reached((v) => [...indexOf(v).relations(1)].length >= 3)).toBeGreaterThan(30);
    expect(reached((v) => v.some(({ tags }) => tags.length === 0))).toBeGreaterThan(30);
    expect(reached((v) => [...indexOf(v).relations(2)].length > 0)).toBeGreaterThan(30);
  });
});

describe('tag index: incremental maintenance equals a fresh index', () => {
  const operations = fc.array(
    fc.oneof(
      fc.record({
        kind: fc.constant('set' as const),
        id: fc.constantFrom('a.md', 'b.md', 'c.md', 'd.md'),
        tags: fc.array(fc.constantFrom(...TAGS), { maxLength: 4 }),
      }),
      fc.record({
        kind: fc.constant('remove' as const),
        id: fc.constantFrom('a.md', 'b.md', 'c.md', 'd.md'),
      }),
    ),
    { maxLength: 25 },
  );

  it('after any sequence of set and remove, every query equals an index built from the final notes', () => {
    fc.assert(
      fc.property(operations, (steps) => {
        const live = new TagIndex();
        const final = new Map<string, string[]>();
        for (const step of steps) {
          if (step.kind === 'set') {
            live.set(step.id, step.tags);
            final.set(step.id, step.tags);
          } else {
            live.remove(step.id);
            final.delete(step.id);
          }
          const fresh = indexOf([...final].map(([id, tags]) => ({ id, tags })));
          expect([...live.relations(1)]).toEqual([...fresh.relations(1)]);
          for (const id of ['a.md', 'b.md', 'c.md', 'd.md']) {
            expect(live.related(id, 1)).toEqual(fresh.related(id, 1));
          }
        }
      }),
      runs(20261282, 200),
    );
  });

  it('a note that loses all its tags leaves no trace', () => {
    const index = indexOf([
      { id: 'a.md', tags: ['x'] },
      { id: 'b.md', tags: ['x'] },
    ]);
    index.set('a.md', []);

    expect([...index.relations(1)]).toEqual([]);
    expect(index.related('b.md', 1)).toEqual([]);
    index.set('a.md', ['x']);
    expect([...index.relations(1)]).toEqual([{ notes: ['a.md', 'b.md'], sharedTags: ['x'] }]);
  });
});

describe('tag relations: a large shared group (performance)', () => {
  it('2,000 notes with one common tag: index, per-note query and the first relations stay fast', () => {
    const n = 2000;
    const vault = Array.from({ length: n }, (_, i) => ({
      id: `n${String(i).padStart(4, '0')}.md`,
      tags: ['common', `own-${i}`],
    }));
    const started = performance.now();
    const index = indexOf(vault);
    const built = performance.now();
    const related = index.related('n0000.md', 1);
    const queried = performance.now();
    const generator = index.relations(1);
    const first = Array.from({ length: 3000 }, () => generator.next().value);
    const firstBatch = performance.now();

    expect(related).toHaveLength(n - 1);
    expect(first.at(-1)).toEqual({ notes: ['n0001.md', 'n1002.md'], sharedTags: ['common'] });
    console.info(
      `tag relations, ${n} notes sharing one tag (${(n * (n - 1)) / 2} relations): index ${(built - started).toFixed(1)} ms, ` +
        `related() ${(queried - built).toFixed(1)} ms, first 3,000 relations ${(firstBatch - queried).toFixed(1)} ms`,
    );
    expect(firstBatch - started).toBeLessThan(5000);
  });
});
