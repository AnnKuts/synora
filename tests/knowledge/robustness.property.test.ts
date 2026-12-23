import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { parseNote } from '../../src/knowledge/knowledge-parser.js';
import { extractWikiLinks } from '../../src/knowledge/wiki-links.js';
import { parseMarkdown } from '../../src/markdown/markdown-parser.js';
import {
  ACCEPTED_DIFFERENCES,
  ACCEPTED_WIKI_LINK_DIFFERENCES,
  acceptedDifference,
  maskWikiLinkEmphasis,
  referenceWikiLinks,
  wikiLinkRanges,
} from '../markdown/support/commonmark-reference.js';
import { runs } from '../support/property.js';
import { reach, share, shareOf } from '../support/reach.js';
import { robustDocument, wikiMarkdown } from './support/generators.js';
import { scaled } from '../support/timeouts.js';

function ownWikiLinks(markdown: string) {
  return extractWikiLinks(parseMarkdown(markdown), markdown, 0, 'N.md').map(
    ({ target, heading, label }) => ({ target, heading, label }),
  );
}

describe('Parser robustness on deep and long documents (design 5.1)', () => {
  it(
    'parses every generated document into a tree and finds every planted link outside code',
    () => {
      fc.assert(
        fc.property(robustDocument, ({ blocks, markdown }) => {
          const document = parseMarkdown(markdown);

          expect(document.span).toEqual({ start: 0, end: markdown.length });
          expect(document.children.length).toBeGreaterThan(0);
          const found = parseNote({
            fileName: 'N.md',
            relativePath: 'N.md',
            content: markdown,
          }).wikiLinks;
          expect(found.map((link) => link.target)).toEqual(blocks.flatMap((block) => block.links));
          for (const link of found) {
            expect(markdown.slice(link.span.start, link.span.end)).toBe(link.raw);
          }
        }),
        runs(20261230, 40),
      );
    },
    scaled(120_000),
  );
});

describe('PP1: wiki links agree with the commonmark.js tree (design 5.2)', () => {
  it('every accepted difference has a name and a reason', () => {
    for (const difference of [...ACCEPTED_DIFFERENCES, ...ACCEPTED_WIKI_LINK_DIFFERENCES]) {
      expect(difference.name).not.toBe('');
      expect(difference.reason.length).toBeGreaterThan(20);
    }
  });

  it('finds the same wiki links as the text of the commonmark.js tree outside code, unless an accepted difference applies', () => {
    fc.assert(
      fc.property(wikiMarkdown, (markdown) => {
        const skipped =
          acceptedDifference(markdown) ??
          acceptedDifference(markdown, ACCEPTED_WIKI_LINK_DIFFERENCES);
        fc.pre(skipped === null);

        expect(ownWikiLinks(markdown)).toEqual(referenceWikiLinks(markdown));
      }),
      runs(20261231, 3000),
    );
  });

  it('pins the reference on fixed documents with wiki links next to code, headings, lists and Markdown links', () => {
    const cases: Array<[string, string[]]> = [
      ['Text [[A]] and `[[B]]` and ``[[C]] ` x``', ['A']],
      ['# Head `[[B]]` [[H]]', ['H']],
      ['- item [[A]]\n  - nested [[B]]', ['A', 'B']],
      ['```\n[[F]]\n```\nafter [[G]]', ['G']],
      ['    [[I]]\n\npara [[P]]', ['P']],
      ['[x](y [[w]]) and [x [[in]] y](z) and [x](y "[[t]]")', ['w', 'in']],
      ['[[a]](z) [[b|L]] [[c#h|l]]', ['b', 'c']],
      ['[[* * *]]>* * *', ['* * *']],
      ['[[*]]>* * *', ['*']],
      ['*a [[B]] c*', ['B']],
      ['**[[*x_]]** _[[y]]_', ['*x_', 'y']],
    ];
    for (const [markdown, targets] of cases) {
      expect([markdown, referenceWikiLinks(markdown).map((link) => link.target)]).toEqual([
        markdown,
        targets,
      ]);
      expect([markdown, ownWikiLinks(markdown).map((link) => link.target)]).toEqual([
        markdown,
        targets,
      ]);
    }
  });

  it('D-101 item 2: masks "*" and "_" only inside valid wiki-link ranges of one line, same length, escaped ones kept', () => {
    const source = '*a [[b*c_d]] e* [[x\\*]] [[*\n*]] [[]] [[[q_]]] `[[r*]]`';
    const masked = maskWikiLinkEmphasis(source);

    expect(masked).toHaveLength(source.length);
    expect(masked).toBe('*a [[b\uE000c\uE001d]] e* [[x\\*]] [[*\n*]] [[]] [[[q_]]] `[[r\uE000]]`');
    expect(wikiLinkRanges(source)).toEqual([
      [3, 12],
      [16, 23],
      [47, 53],
    ]);
    expect(() => maskWikiLinkEmphasis('a\uE000')).toThrow();
  });
});

describe('MD-F.3 generator reach (fc.statistics): PP1 documents and the accepted-difference filter', () => {
  it('compares most generated documents; the fc.pre filter rejects a bounded share', () => {
    const shares = reach(
      wikiMarkdown,
      (markdown) => {
        const skipped =
          acceptedDifference(markdown) ??
          acceptedDifference(markdown, ACCEPTED_WIKI_LINK_DIFFERENCES);
        if (skipped !== null) return `skipped: ${skipped}`;
        return ownWikiLinks(markdown).length > 0 ? 'compared, with links' : 'compared, no link';
      },
      runs(20261231, 3000),
    );
    expect(shareOf(shares, 'skipped')).toBeLessThan(20);
    expect(share(shares, 'compared, with links')).toBeGreaterThan(40);
    expect(shareOf(shares, 'compared')).toBeGreaterThan(80);
  });
});
