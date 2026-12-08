import { describe, expect, it } from 'vitest';
import { DuplicateNoteError } from '../../src/graph/errors.js';
import { LinkResolver, problemLinks } from '../../src/resolver/link-resolver.js';
import { ambiguous, firstLink, note, resolved, unresolved } from './fixtures.js';

function resolveOnly(...notes: ReturnType<typeof note>[]) {
  const source = notes[0] as ReturnType<typeof note>;
  return new LinkResolver(notes).resolve(firstLink(source));
}

describe('Link Resolver — path-qualified targets (syntax §3.4)', () => {
  it('AC-04.1, AC-04.2: resolves a target containing "/" by the root-relative path without .md', () => {
    const index = note('Index.md', { links: ['CS/Algorithms'] });

    const result = resolveOnly(index, note('CS/Algorithms.md'), note('Math/Algorithms.md'));

    expect(result).toEqual(resolved(firstLink(index), 'CS/Algorithms.md', 'path'));
  });

  it('AC-04.3: does not fall back to file name, title or aliases when the path lookup fails', () => {
    const index = note('Index.md', { links: ['Lib/Graphs'] });

    const result = resolveOnly(
      index,
      note('Graphs.md', { title: 'Lib/Graphs', aliases: ['Lib/Graphs'] }),
    );

    expect(result).toEqual(unresolved(firstLink(index)));
  });

  it('does not strip a .md extension written in a path target', () => {
    const index = note('Index.md', { links: ['CS/Algorithms.md'] });

    expect(resolveOnly(index, note('CS/Algorithms.md'))).toEqual(unresolved(firstLink(index)));
  });
});

describe('Link Resolver — name tiers: file name > title > aliases (syntax §3.4)', () => {
  it('AC-04.1, AC-04.2: resolves a bare name by the file name without .md, in any folder', () => {
    const index = note('Index.md', { links: ['Algorithms'] });

    expect(resolveOnly(index, note('deep/cs/Algorithms.md'))).toEqual(
      resolved(firstLink(index), 'deep/cs/Algorithms.md', 'fileName'),
    );
  });

  it('AC-04.1: resolves a bare name by the YAML title when no file name matches', () => {
    const index = note('Index.md', { links: ['Graph Theory'] });

    expect(resolveOnly(index, note('notes/g1.md', { title: 'Graph Theory' }))).toEqual(
      resolved(firstLink(index), 'notes/g1.md', 'title'),
    );
  });

  it('AC-04.1: resolves a bare name by an alias when neither file names nor titles match', () => {
    const index = note('Index.md', { links: ['Теорія графів'] });

    expect(
      resolveOnly(
        index,
        note('notes/g1.md', { title: 'Graph Theory', aliases: ['Graphs', 'Теорія графів'] }),
      ),
    ).toEqual(resolved(firstLink(index), 'notes/g1.md', 'alias'));
  });

  it('prefers a file-name match over a different note whose title matches', () => {
    const index = note('Index.md', { links: ['Graph'] });

    expect(
      resolveOnly(
        index,
        note('other.md', { title: 'Graph' }),
        note('x/Graph.md', { title: 'Something else' }),
      ),
    ).toEqual(resolved(firstLink(index), 'x/Graph.md', 'fileName'));
  });

  it('prefers a title match over a different note whose alias matches', () => {
    const index = note('Index.md', { links: ['Graphs'] });

    expect(
      resolveOnly(index, note('b.md', { aliases: ['Graphs'] }), note('a.md', { title: 'Graphs' })),
    ).toEqual(resolved(firstLink(index), 'a.md', 'title'));
  });

  it('lets one file-name match win over two title matches and three alias matches', () => {
    const index = note('Index.md', { links: ['Graph'] });

    const result = resolveOnly(
      index,
      note('t1.md', { title: 'Graph' }),
      note('t2.md', { title: 'Graph' }),
      note('a1.md', { aliases: ['Graph'] }),
      note('a2.md', { aliases: ['Graph'] }),
      note('a3.md', { aliases: ['Graph'] }),
      note('only/Graph.md', { title: 'Unrelated' }),
    );

    expect(result).toEqual(resolved(firstLink(index), 'only/Graph.md', 'fileName'));
  });

  it('AC-04.3: marks a name without any candidate as unresolved', () => {
    const index = note('Index.md', { links: ['Missing'] });

    expect(resolveOnly(index, note('Other.md', { title: 'Other', aliases: ['O'] }))).toEqual(
      unresolved(firstLink(index)),
    );
  });

  it('matches case-sensitively', () => {
    const upper = note('Index.md', { links: ['Graph'] });
    const lower = note('Index.md', { links: ['graph'] });

    expect(resolveOnly(upper, note('graph.md'))).toEqual(unresolved(firstLink(upper)));
    expect(resolveOnly(lower, note('graph.md'))).toEqual(
      resolved(firstLink(lower), 'graph.md', 'fileName'),
    );
  });

  it('AC-04.1: resolves [[Note#Heading|Label]] by "Note" only and keeps the original text', () => {
    const index = note('Index.md', {
      links: [{ target: 'Graph', heading: 'Intro', label: 'the graph' }],
    });

    const result = resolveOnly(index, note('Graph.md'));

    expect(result).toEqual(resolved(firstLink(index), 'Graph.md', 'fileName'));
    expect(result.link.text).toBe('[[Graph#Intro|the graph]]');
  });
});

describe('Link Resolver — "/" only in the label or the heading (syntax §3.4)', () => {
  it('resolves by name when only the label or the heading contains "/"', () => {
    const index = note('Index.md', {
      links: [
        { target: 'Algorithms', label: 'either/or' },
        { target: 'Algorithms', heading: 'A/B' },
        { target: 'Algorithms', heading: 'x/y', label: 'p/q' },
      ],
    });
    const resolver = new LinkResolver([index, note('CS/Algorithms.md')]);

    expect(index.wikiLinks.map((occurrence) => resolver.resolve(occurrence))).toEqual(
      index.wikiLinks.map((occurrence) => resolved(occurrence, 'CS/Algorithms.md', 'fileName')),
    );
  });
});

describe('Link Resolver — ambiguity (AC-04.4, AC-05.3)', () => {
  it('marks two files with the same stem as ambiguous with both candidates', () => {
    const index = note('Index.md', { links: ['Graph'] });

    expect(resolveOnly(index, note('Math/Graph.md'), note('CS/Graph.md'))).toEqual(
      ambiguous(firstLink(index), ['CS/Graph.md', 'Math/Graph.md'], 'fileName'),
    );
  });

  it('marks two matching titles as ambiguous when no file name matches', () => {
    const index = note('Index.md', { links: ['Graph Theory'] });

    expect(
      resolveOnly(
        index,
        note('b.md', { title: 'Graph Theory' }),
        note('a.md', { title: 'Graph Theory' }),
      ),
    ).toEqual(ambiguous(firstLink(index), ['a.md', 'b.md'], 'title'));
  });

  it('marks aliases of several notes as ambiguous when no file name or title matches', () => {
    const index = note('Index.md', { links: ['G'] });

    expect(
      resolveOnly(
        index,
        note('c.md', { aliases: ['G'] }),
        note('a.md', { aliases: ['X', 'G'] }),
        note('b.md', { aliases: ['G'] }),
      ),
    ).toEqual(ambiguous(firstLink(index), ['a.md', 'b.md', 'c.md'], 'alias'));
  });

  it('returns only the candidates of the winning tier, even when a lower tier has a single match', () => {
    const index = note('Index.md', { links: ['Graph'] });

    const result = resolveOnly(
      index,
      note('x/Graph.md'),
      note('y/Graph.md'),
      note('titled.md', { title: 'Graph' }),
      note('aliased.md', { aliases: ['Graph'] }),
    );

    expect(result).toEqual(ambiguous(firstLink(index), ['x/Graph.md', 'y/Graph.md'], 'fileName'));
  });

  it('counts a note with a repeated alias once: one note resolves, two notes give two candidates', () => {
    const single = note('Index.md', { links: ['G'] });
    const double = note('Index.md', { links: ['G'] });

    expect(resolveOnly(single, note('a.md', { aliases: ['G', 'G'] }))).toEqual(
      resolved(firstLink(single), 'a.md', 'alias'),
    );
    expect(
      resolveOnly(double, note('a.md', { aliases: ['G', 'G'] }), note('b.md', { aliases: ['G'] })),
    ).toEqual(ambiguous(firstLink(double), ['a.md', 'b.md'], 'alias'));
  });
});

describe('Link Resolver — occurrences and problem links (AC-05.1 … AC-05.6)', () => {
  it('resolves every occurrence once, keeps the occurrence objects and orders notes by path regardless of input order', () => {
    const b = note('b.md', { links: ['a', 'a'] });
    const a = note('a.md', { links: ['Missing', 'b'] });

    const results = new LinkResolver([b, a]).resolveAll();

    expect(results).toEqual([
      unresolved(firstLink(a, 0)),
      resolved(firstLink(a, 1), 'b.md', 'fileName'),
      resolved(firstLink(b, 0), 'a.md', 'fileName'),
      resolved(firstLink(b, 1), 'a.md', 'fileName'),
    ]);
    expect(results[2]?.occurrence).toBe(firstLink(b, 0));
    expect(results[3]?.occurrence).toBe(firstLink(b, 1));
  });

  it('AC-05.1 … AC-05.3, AC-05.6: lists unresolved and ambiguous occurrences separately, with text, source and candidates', () => {
    const index = note('Index.md', { links: ['Missing', 'Graph', 'Missing', 'Index'] });
    const resolutions = new LinkResolver([
      index,
      note('CS/Graph.md'),
      note('Math/Graph.md'),
    ]).resolveAll();

    expect(problemLinks(resolutions)).toEqual([
      { text: '[[Missing]]', source: 'Index.md', status: 'unresolved' },
      {
        text: '[[Graph]]',
        source: 'Index.md',
        status: 'ambiguous',
        candidates: ['CS/Graph.md', 'Math/Graph.md'],
      },
      { text: '[[Missing]]', source: 'Index.md', status: 'unresolved' },
    ]);
  });

  it('AC-05.4, AC-05.5: returns an empty list when every link is resolved', () => {
    const resolutions = new LinkResolver([
      note('a.md', { links: ['b'] }),
      note('b.md', { links: ['a'] }),
    ]).resolveAll();

    expect(problemLinks(resolutions)).toEqual([]);
  });

  it('rejects two notes with the same path instead of silently merging them', () => {
    expect(() => new LinkResolver([note('a.md'), note('a.md')])).toThrow(DuplicateNoteError);
  });

  it('does not modify the notes or occurrences it receives', () => {
    const notes = [
      note('b.md', { links: ['a', 'X'], aliases: ['B'] }),
      note('a.md', { title: 'A' }),
    ];
    const snapshot = structuredClone(notes);

    new LinkResolver(notes).resolveAll();

    expect(notes).toEqual(snapshot);
    expect(notes.map((n) => n.relativePath)).toEqual(['b.md', 'a.md']);
  });
});

describe('Link Resolver — Unicode normalisation of keys (syntax §3.5)', () => {
  const composed = 'Caf\u00E9';
  const decomposed = 'Cafe\u0301';

  it('AC-04.5, AC-12.3: matches a file name written with other code points of the same characters', () => {
    const index = note('Index.md', { links: [decomposed] });

    expect(resolveOnly(index, note(`${composed}.md`))).toEqual(
      resolved(firstLink(index), `${composed}.md`, 'fileName'),
    );
  });

  it('AC-12.3: normalises relative paths, titles and aliases as well as link targets', () => {
    const index = note('Index.md', {
      links: [`CS/${decomposed}`, `Title ${composed}`, `Alias ${decomposed}`],
    });
    const notes = [
      index,
      note(`CS/${composed}.md`),
      note('Titled.md', { title: `Title ${decomposed}` }),
      note('Aliased.md', { aliases: [`Alias ${composed}`] }),
    ];
    const resolver = new LinkResolver(notes);

    expect(index.wikiLinks.map((occurrence) => resolver.resolve(occurrence))).toEqual([
      resolved(firstLink(index, 0), `CS/${composed}.md`, 'path'),
      resolved(firstLink(index, 1), 'Titled.md', 'title'),
      resolved(firstLink(index, 2), 'Aliased.md', 'alias'),
    ]);
  });

  it('AC-04.2: keeps the tier order after normalisation', () => {
    const index = note('Index.md', { links: [composed] });
    const notes = [index, note(`${decomposed}.md`), note('Titled.md', { title: composed })];

    expect(new LinkResolver(notes).resolve(firstLink(index))).toEqual(
      resolved(firstLink(index), `${decomposed}.md`, 'fileName'),
    );
  });

  it('AC-12.4: still distinguishes names that differ only in case', () => {
    const index = note('Index.md', { links: ['cafe\u0301'] });

    expect(resolveOnly(index, note(`${composed}.md`))).toEqual(unresolved(firstLink(index)));
  });

  it('AC-12.5: reports notes whose names collide after normalisation as ambiguous, with both original ids', () => {
    const index = note('Index.md', { links: [composed, `CS/${composed}`] });
    const notes = [
      index,
      note(`a/${composed}.md`),
      note(`b/${decomposed}.md`),
      note(`CS/${composed}.md`),
      note(`CS/${decomposed}.md`),
    ];
    const resolver = new LinkResolver(notes);

    expect(index.wikiLinks.map((occurrence) => resolver.resolve(occurrence))).toEqual([
      ambiguous(
        firstLink(index, 0),
        [`CS/${decomposed}.md`, `CS/${composed}.md`, `a/${composed}.md`, `b/${decomposed}.md`],
        'fileName',
      ),
      ambiguous(firstLink(index, 1), [`CS/${decomposed}.md`, `CS/${composed}.md`], 'path'),
    ]);
  });

  it('AC-12.6: keeps the original names, metadata and link text unchanged', () => {
    const index = note('Index.md', { links: [decomposed] });
    const target = note(`${composed}.md`, { title: decomposed, aliases: [composed] });
    const snapshot = structuredClone([index, target]);

    const [result] = new LinkResolver([index, target]).resolveAll();

    expect([index, target]).toEqual(snapshot);
    expect(result?.link).toEqual({
      text: `[[${decomposed}]]`,
      source: 'Index.md',
      status: 'resolved',
      target: `${composed}.md`,
    });
  });

  it('applies an injected key normaliser to indexed keys and to link targets alike', () => {
    const index = note('Index.md', { links: ['CAFE'] });
    const upperCase = (key: string): string => key.toUpperCase();

    const result = new LinkResolver([index, note('cafe.md')], upperCase).resolve(firstLink(index));

    expect(result).toEqual(resolved(firstLink(index), 'cafe.md', 'fileName'));
  });
});
