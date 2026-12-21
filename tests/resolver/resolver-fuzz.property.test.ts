import fc from 'fast-check';
import { beforeEach, describe, expect, it } from 'vitest';
import type { KnowledgeNote, WikiLinkOccurrence } from '../../src/knowledge/types.js';
import {
  type LinkResolution,
  LinkResolver,
  type LookupTier,
} from '../../src/resolver/link-resolver.js';
import { runs } from '../support/property.js';
import { ambiguous, firstLink, note, resolved, unresolved } from './fixtures.js';
import { hostileVault } from './support/hostile-vault.js';

const nfc = (value: string): string => value.normalize('NFC');
const withoutExtension = (value: string): string => value.replace(/\.md$/, '');

function specifiedResolve(
  notes: readonly KnowledgeNote[],
  occurrence: WikiLinkOccurrence,
): LinkResolution {
  const key = nfc(occurrence.target);
  const tiers: Array<[LookupTier, (candidate: KnowledgeNote) => boolean]> =
    occurrence.target.includes('/')
      ? [['path', (candidate) => nfc(withoutExtension(candidate.relativePath)) === key]]
      : [
          ['fileName', (candidate) => nfc(withoutExtension(candidate.fileName)) === key],
          ['title', (candidate) => nfc(candidate.title) === key],
          ['alias', (candidate) => candidate.aliases.some((alias) => nfc(alias) === key)],
        ];
  for (const [tier, matches] of tiers) {
    const candidates = notes
      .filter(matches)
      .map((candidate) => candidate.relativePath)
      .sort();
    const [only] = candidates;
    if (candidates.length === 1 && only !== undefined) return resolved(occurrence, only, tier);
    if (candidates.length > 1) return ambiguous(occurrence, candidates, tier);
  }
  return unresolved(occurrence);
}

describe('Link Resolver — fuzzing with hostile names (design 5.1)', () => {
  it('AC-04.1 … AC-04.5: every resolution equals the documented rules of syntax 3.4', () => {
    fc.assert(
      fc.property(hostileVault, ({ notes }) => {
        const resolver = new LinkResolver(notes);
        for (const source of notes) {
          for (const occurrence of source.wikiLinks) {
            expect(resolver.resolve(occurrence)).toEqual(specifiedResolve(notes, occurrence));
          }
        }
      }),
      runs(20261240, 500),
    );
  });
});

describe('Link Resolver — the documented "/" rule, hand-written (syntax 3.4)', () => {
  let resolver: LinkResolver;
  let index: KnowledgeNote;

  beforeEach(() => {
    const notes = [
      note('Index.md', {
        links: [
          'docs/Net',
          'TCP/IP',
          'either/or',
          'x/Net',
          '/docs/Net',
          'docs/Net.md',
          { target: 'Net', label: 'a/b' },
          { target: 'Net', heading: 'x/y' },
          { target: 'Net', heading: 'p/q', label: 'r/s' },
          'Net',
          'Protocols',
        ],
      }),
      note('docs/Net.md', { title: 'TCP/IP', aliases: ['either/or', 'Protocols'] }),
      note('Other.md', { title: 'Lib/Graphs' }),
    ];
    resolver = new LinkResolver(notes);
    index = notes[0] as KnowledgeNote;
  });

  const at = (position: number) => resolver.resolve(firstLink(index, position));

  it('a target with "/" is looked up only by its path relative to the root, without .md', () => {
    expect(at(0)).toEqual(resolved(firstLink(index, 0), 'docs/Net.md', 'path'));
    expect(at(3)).toEqual(unresolved(firstLink(index, 3)));
  });

  it('a title or an alias that contains "/" can never be reached by a link', () => {
    expect(at(1)).toEqual(unresolved(firstLink(index, 1)));
    expect(at(2)).toEqual(unresolved(firstLink(index, 2)));
  });

  it('a leading "/" or a written .md in a path target is not stripped, so the link stays unresolved', () => {
    expect(at(4)).toEqual(unresolved(firstLink(index, 4)));
    expect(at(5)).toEqual(unresolved(firstLink(index, 5)));
  });

  it('"/" in a label or a heading does not change the lookup: the name tiers still apply', () => {
    for (const position of [6, 7, 8, 9]) {
      expect(at(position)).toEqual(resolved(firstLink(index, position), 'docs/Net.md', 'fileName'));
    }
    expect(at(10)).toEqual(resolved(firstLink(index, 10), 'docs/Net.md', 'alias'));
  });
});
