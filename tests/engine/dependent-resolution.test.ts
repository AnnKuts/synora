import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';
import { KnowledgeGraph } from '../../src/engine/knowledge-graph.js';
import { LinkResolver } from '../../src/resolver/link-resolver.js';
import { note } from '../resolver/fixtures.js';
import { expectConsistent } from './support/consistency.js';

let resolveSpy: MockInstance<LinkResolver['resolve']>;

function resolved(): string[] {
  return resolveSpy.mock.calls.map(([occurrence]) => `${occurrence.source} ${occurrence.raw}`);
}

function linksOf(knowledge: KnowledgeGraph, source: string): string[] {
  return knowledge
    .links()
    .filter(({ link }) => link.source === source)
    .map(({ link, tier }) => {
      const result =
        link.status === 'resolved'
          ? link.target
          : link.status === 'ambiguous'
            ? link.candidates.join('|')
            : '-';
      return `${link.text} ${link.status} ${result} ${tier ?? '-'}`;
    });
}

function vault(): KnowledgeGraph {
  return new KnowledgeGraph([
    note('Index.md', { links: ['Algorithms', 'Sea', 'Ocean'] }),
    note('Algorithms.md', { links: ['Index'] }),
    note('C.md', { title: 'Sea' }),
    note('Other.md', { links: ['Index', 'C'] }),
    note('Unrelated.md', { links: ['Other', 'Missing'] }),
  ]);
}

beforeEach(() => {
  resolveSpy = vi.spyOn(LinkResolver.prototype, 'resolve');
});

afterEach(() => {
  vi.restoreAllMocks();
});

function afterBuild(): KnowledgeGraph {
  const knowledge = vault();
  resolveSpy.mockClear();
  return knowledge;
}

describe('KnowledgeGraph.apply — locality of re-resolution (AC-11.8)', () => {
  it('a body-only edit re-resolves only the edited note’s own links', () => {
    const knowledge = afterBuild();

    knowledge.apply([note('Algorithms.md', { links: ['Index', 'Other'] })], []);

    expect(resolved()).toEqual(['Algorithms.md [[Index]]', 'Algorithms.md [[Other]]']);
    expectConsistent(knowledge);
  });

  it('a title change re-resolves only links whose key is the old or the new title', () => {
    const knowledge = afterBuild();

    knowledge.apply([note('C.md', { title: 'Ocean' })], []);

    expect(resolved().sort()).toEqual(['Index.md [[Ocean]]', 'Index.md [[Sea]]']);
    expect(linksOf(knowledge, 'Index.md')).toEqual([
      '[[Algorithms]] resolved Algorithms.md fileName',
      '[[Sea]] unresolved - -',
      '[[Ocean]] resolved C.md title',
    ]);
    expectConsistent(knowledge);
  });

  it('resolves each link of the changed notes exactly once, even when it points to a name changed in the same update', () => {
    const knowledge = afterBuild();

    knowledge.apply(
      [
        note('B.md', { links: ['D', 'D'] }),
        note('D.md', { links: ['B'] }),
        note('C.md', { title: 'Coast', links: ['Coast'] }),
      ],
      [],
    );

    expect(resolved().sort()).toEqual([
      'B.md [[D]]',
      'B.md [[D]]',
      'C.md [[Coast]]',
      'D.md [[B]]',
      'Index.md [[Sea]]',
    ]);
    expect(linksOf(knowledge, 'C.md')).toEqual(['[[Coast]] resolved C.md title']);
    expectConsistent(knowledge);
  });

  it('an empty update resolves nothing and changes nothing', () => {
    const knowledge = afterBuild();
    const before = knowledge.links();

    knowledge.apply([], []);

    expect(resolved()).toEqual([]);
    expect(knowledge.links()).toEqual(before);
  });
});

describe('KnowledgeGraph.apply — tier changes (AC-11.4)', () => {
  it('moves a link from the title tier to the file-name tier when a note with that file name appears', () => {
    const knowledge = afterBuild();

    knowledge.apply([note('Sea.md')], []);

    expect(resolved().sort()).toEqual(['Index.md [[Sea]]']);
    expect(linksOf(knowledge, 'Index.md')[1]).toBe('[[Sea]] resolved Sea.md fileName');
    expect(knowledge.graph.getIncoming('C.md')).toEqual(['Other.md']);
    expectConsistent(knowledge);
  });

  it('resolves through a new alias, then moves to the title tier when another note takes that title', () => {
    const knowledge = afterBuild();

    knowledge.apply([note('C.md', { title: 'Sea', aliases: ['Ocean'] })], []);
    expect(linksOf(knowledge, 'Index.md')[2]).toBe('[[Ocean]] resolved C.md alias');

    knowledge.apply([note('D.md', { title: 'Ocean' })], []);
    expect(linksOf(knowledge, 'Index.md')[2]).toBe('[[Ocean]] resolved D.md title');
    expectConsistent(knowledge);
  });

  it('turns an ambiguous title match into a resolved one when one note moves that name to its aliases', () => {
    const knowledge = afterBuild();
    knowledge.apply([note('D.md', { title: 'Sea' })], []);
    expect(linksOf(knowledge, 'Index.md')[1]).toBe('[[Sea]] ambiguous C.md|D.md title');
    resolveSpy.mockClear();

    knowledge.apply([note('C.md', { title: 'Coast', aliases: ['Sea'] })], []);

    expect(resolved()).toEqual(['Index.md [[Sea]]']);
    expect(linksOf(knowledge, 'Index.md')[1]).toBe('[[Sea]] resolved D.md title');
    expectConsistent(knowledge);
  });

  it('makes a resolved link ambiguous when a note with the same file name is added in another folder', () => {
    const knowledge = afterBuild();

    knowledge.apply([note('x/Algorithms.md')], []);

    expect(resolved()).toEqual(['Index.md [[Algorithms]]']);
    expect(linksOf(knowledge, 'Index.md')[0]).toBe(
      '[[Algorithms]] ambiguous Algorithms.md|x/Algorithms.md fileName',
    );
    expect(knowledge.graph.hasEdge('Index.md', 'Algorithms.md')).toBe(false);
    expectConsistent(knowledge);
  });

  it('keeps one support per repeated link when the only candidate is deleted and added again', () => {
    const knowledge = new KnowledgeGraph([
      note('Index.md', { links: ['Target', 'Target'] }),
      note('Target.md'),
    ]);

    knowledge.apply([], ['Target.md']);
    expect(linksOf(knowledge, 'Index.md')).toEqual([
      '[[Target]] unresolved - -',
      '[[Target]] unresolved - -',
    ]);
    expect(knowledge.graph.getEdgeSupport('Index.md', 'Target.md')).toBe(0);

    knowledge.apply([note('Target.md')], []);
    expect(knowledge.graph.getEdgeSupport('Index.md', 'Target.md')).toBe(2);
    expectConsistent(knowledge);
  });
});

describe('KnowledgeGraph.apply — rename as deletion plus addition (AC-11.7)', () => {
  it('moves the note to the new path; links by the old file name become unresolved', () => {
    const knowledge = afterBuild();

    knowledge.apply([note('Algorithms 2.md', { links: ['Index'] })], ['Algorithms.md']);

    expect(knowledge.notes().map((n) => n.relativePath)).toEqual([
      'Algorithms 2.md',
      'C.md',
      'Index.md',
      'Other.md',
      'Unrelated.md',
    ]);
    expect(resolved().sort()).toEqual(['Algorithms 2.md [[Index]]', 'Index.md [[Algorithms]]']);
    expect(linksOf(knowledge, 'Index.md')[0]).toBe('[[Algorithms]] unresolved - -');
    expect(knowledge.graph.getIncoming('Index.md').sort()).toEqual(['Algorithms 2.md', 'Other.md']);
    expectConsistent(knowledge);
  });

  it('keeps links resolved through the title when the renamed file keeps its frontmatter title', () => {
    const knowledge = afterBuild();

    knowledge.apply([note('Archive/Old sea.md', { title: 'Sea' })], ['C.md']);

    expect(linksOf(knowledge, 'Index.md')[1]).toBe('[[Sea]] resolved Archive/Old sea.md title');
    expect(linksOf(knowledge, 'Other.md')[1]).toBe('[[C]] unresolved - -');
    expectConsistent(knowledge);
  });
});
