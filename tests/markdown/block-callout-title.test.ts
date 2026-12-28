import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { parseNote } from '../../src/knowledge/knowledge-parser.js';
import type { WikiLinkOccurrence } from '../../src/knowledge/types.js';
import { parseMarkdown } from '../../src/markdown/markdown-parser.js';
import { runs } from '../support/property.js';
import { reach, share, shareOf } from '../support/reach.js';
import {
  ACCEPTED_WIKI_LINK_DIFFERENCES,
  acceptedDifference,
  referenceShapeOf,
  referenceWikiLinks,
  shapeOf,
} from './support/commonmark-reference.js';

const PATH = 'N.md';

type Found = [target: string, raw: string, start: number, end: number];

function found(occurrences: readonly WikiLinkOccurrence[]): Found[] {
  return occurrences.map((link) => [link.target, link.raw, link.span.start, link.span.end]);
}

function current(content: string): WikiLinkOccurrence[] {
  return parseNote({ fileName: PATH, relativePath: PATH, content }).wikiLinks;
}

function expectModelled(content: string, own: Found[]): void {
  expect([content, found(current(content))]).toEqual([content, own]);
}

describe('MD-02a.9 [Q-3] fixtures: occurrences differ from the pre-track pipeline only where a hiding construct crossed the title line (D-084 item 2; pre-track expectations retired with the legacy oracle in MD-F)', () => {
  it('a code span opened on the title line no longer hides a body link (appears)', () => {
    expectModelled('> [!note] `a\n> [[X]]` b', [['X', '[[X]]', 15, 20]]);
  });

  it('a body backtick that closed a title code span now opens a code span with a later one (disappears)', () => {
    expectModelled('> [!note] `a\n> b` [[Y]] `c', []);
  });

  it('a link inside the title is unchanged: link text keeps its wiki link, the destination hides its one', () => {
    expectModelled('> [!note] [see [[A]]](u)\n> b', [['A', '[[A]]', 15, 20]]);
    expectModelled('> [!note] [t]([[W]]) end\n> b', []);
  });

  it('a link or image title opened on the title line no longer hides a body link (appears)', () => {
    expectModelled('> [!note] [t](u\n> "[[Z]]")', [['Z', '[[Z]]', 19, 24]]);
    expectModelled('> [!note] ![i](u\n> "[[G]]")', [['G', '[[G]]', 20, 25]]);
  });

  it('an HTML attribute or an HTML comment opened on the title line no longer hides a body link (appears)', () => {
    expectModelled('> [!note] <span title="\n> [[H]]">', [['H', '[[H]]', 26, 31]]);
    expectModelled('> [!note] <!-- \n> [[C]] -->', [['C', '[[C]]', 18, 23]]);
  });

  it('a lazy body line counts as body: a title code span no longer reaches it (appears)', () => {
    expectModelled('> [!note] `a\n[[L]]` b', [['L', '[[L]]', 13, 18]]);
  });

  it('unchanged: link text across the line, a trailing escape, a task item and a plain quote', () => {
    expectModelled('> [!note] [a\n> [[B]] b](u)', [['B', '[[B]]', 15, 20]]);
    expectModelled('> [!note] a\\\n> [[E]]', [['E', '[[E]]', 15, 20]]);
    expectModelled('- [ ] `a\n  [[T]]`', []);
    expectModelled('> `a\n> [[Q]]`', []);
  });
});

describe('Q-3: exact occurrences outside the callout first paragraph', () => {
  it('a link after the callout keeps its own occurrence next to the revealed body link', () => {
    expect(found(current('> [!note] `a\n> [[X]]` b\n\n[[P]]'))).toEqual([
      ['X', '[[X]]', 15, 20],
      ['P', '[[P]]', 25, 30],
    ]);
  });
});

describe('Q-3 edge cases (D-084 item 3)', () => {
  it('nested containers: a callout in a quote, in a list item, and three levels deep', () => {
    expectModelled('> > [!x] `a\n> > [[X]]` b', [['X', '[[X]]', 16, 21]]);
    expectModelled('- > [!x] `a\n  > [[X]]` b', [['X', '[[X]]', 16, 21]]);
    expectModelled('> > > [!x] `a\n> > > [[X]]` b', [['X', '[[X]]', 20, 25]]);
    expectModelled('> [!a] A\n> > [!b] `b\n> > [[X]]` c', [['X', '[[X]]', 25, 30]]);
  });

  it('LF, CRLF and CR line endings', () => {
    for (const ending of ['\n', '\r\n', '\r']) {
      const content = `> [!x] \`a${ending}> [[X]]\` b${ending}> c [[Y]]`;
      const x = content.indexOf('[[X]]');
      const y = content.indexOf('[[Y]]');
      expectModelled(content, [
        ['X', '[[X]]', x, x + 5],
        ['Y', '[[Y]]', y, y + 5],
      ]);
    }
  });

  it('tabs after ">" and lazy continuation lines', () => {
    expectModelled('>\t[!x] `a\n>\t[[X]]` b', [['X', '[[X]]', 12, 17]]);
    expectModelled('> [!x] t\nlazy `a\n[[X]]` b', []);
  });

  it('a marker-only title: nothing can cross the line, the body keeps its own code spans', () => {
    expectModelled('> [!x]\n> `a [[X]]\n> b`', []);
    expectModelled('> [!x]   \n> [[X]]', [['X', '[[X]]', 12, 17]]);
  });

  it('trailing spaces and a trailing "\\" on the title line', () => {
    expectModelled('> [!x] `a   \n> [[X]]` b', [['X', '[[X]]', 15, 20]]);
    expectModelled('> [!x] `a\\\n> [[X]]` b', [['X', '[[X]]', 13, 18]]);
  });

  it('a first paragraph that ends at a blank ">" line: the next paragraph is outside the model region', () => {
    expectModelled('> [!x] `a\n>\n> [[X]]` b', [['X', '[[X]]', 14, 19]]);
  });
});

describe('Q-3 in the commonmark.js reference (D-084 item 4): title line and body parsed separately', () => {
  it('gives the callout a title node and lets a title code span not reach the body, like the parser', () => {
    const source = '> [!note] `a\n> [[X]]` b';
    const shape = {
      type: 'document',
      children: [
        {
          type: 'callout',
          children: [
            { type: 'callout_title', children: [{ type: 'text', value: '`a' }] },
            { type: 'paragraph', children: [{ type: 'text', value: '[[X]]` b' }] },
          ],
        },
      ],
    };

    expect(referenceShapeOf(source)).toEqual(shape);
    expect(shapeOf(parseMarkdown(source))).toEqual(shape);
    expect(referenceWikiLinks(source).map((link) => link.target)).toEqual(['X']);
    expect(referenceWikiLinks('> [!note] `a\n> b` [[Y]] `c')).toEqual([]);
  });

  it('drops the body paragraph for a marker-only callout and keeps plain quotes and non-first paragraphs untouched', () => {
    expect(referenceShapeOf('> [!note]')).toEqual({
      type: 'document',
      children: [{ type: 'callout', children: [{ type: 'callout_title', children: [] }] }],
    });
    expect(referenceShapeOf('> `a\n> [[X]]`')).toEqual(shapeOf(parseMarkdown('> `a\n> [[X]]`')));
    expect(JSON.stringify(referenceShapeOf('> a\n>\n> [!note] b'))).not.toContain('callout');
    expect(JSON.stringify(referenceShapeOf('>\n> [!note] b'))).not.toContain('callout');
  });
});

describe('Q-3 on generated callout documents against the commonmark.js reference with separate title parsing (independent oracle, D-084 item 4; replaces the legacy-model property in MD-F)', () => {
  const inline = fc.constantFrom(
    '`',
    '``',
    '[[A]]',
    '[[B|b]]',
    '<span title="',
    '">',
    '<!-- ',
    ' -->',
    '[t](u ',
    '"',
    ')',
    '\\',
    'x',
    ' ',
  );
  const line = fc.constantFrom('\n> ', '\n', '\r\n> ', '\r', '\n>\n> ', '\n> > ', '\n- ');
  const prefix = fc.constantFrom('> [!note] ', '> [!tip]- ', '> > [!x] ', '- > [!y] ', '>\t[!z] ');
  const text = fc.array(inline, { maxLength: 6 }).map((parts) => parts.join(''));
  const document = fc
    .tuple(prefix, text, fc.array(fc.tuple(line, text), { minLength: 1, maxLength: 3 }))
    .map(
      ([start, title, rest]) =>
        start + title + rest.map(([ending, body]) => ending + body).join(''),
    );
  it('finds the same wiki links as the reference, and the generated set reaches title-crossing constructs', () => {
    let withLinks = 0;
    let crossing = 0;
    let escaped = 0;
    const config = runs(20261221, 1500);
    fc.assert(
      fc.property(document, (content) => {
        if (acceptedDifference(content, ACCEPTED_WIKI_LINK_DIFFERENCES) !== null) {
          escaped += 1;
          return;
        }
        const own = current(content).map(({ target, heading, label }) => ({
          target,
          heading,
          label,
        }));
        expect([content, own]).toEqual([content, referenceWikiLinks(content)]);
        if (own.length > 0) withLinks += 1;
        if (/^[^\n\r]*(`|<|\[t\]\(u)/.test(content)) crossing += 1;
      }),
      config,
    );

    expect(escaped).toBeLessThan(0.2 * config.numRuns);
    expect(withLinks).toBeGreaterThan(0.33 * config.numRuns);
    expect(crossing).toBeGreaterThan(0.33 * config.numRuns);
  });

  it('MD-F.3 reach (fc.statistics): containers, line kinds, accepted escapes and links', () => {
    const shares = reach(
      document,
      (content) => [
        `prefix: ${content.slice(0, content.indexOf(']') + 1).replace(/\t/g, '\\t')}`,
        acceptedDifference(content, ACCEPTED_WIKI_LINK_DIFFERENCES) === null
          ? current(content).length > 0
            ? 'compared, with links'
            : 'compared, no link'
          : 'skipped: escaped wiki-link delimiter',
        /^[^\n\r]*(`|<|\[t\]\(u)/.test(content)
          ? 'title line opens a crossing construct'
          : 'plain title line',
      ],
      runs(20261221, 1500),
    );
    expect(share(shares, 'title line opens a crossing construct')).toBeGreaterThan(40);
    expect(share(shares, 'compared, with links')).toBeGreaterThan(40);
    expect(shareOf(shares, 'skipped')).toBeLessThan(20);
    expect(share(shares, 'prefix: > > [!x]')).toBeGreaterThan(10);
    expect(share(shares, 'prefix: - > [!y]')).toBeGreaterThan(10);
    expect(share(shares, 'prefix: > [!tip]')).toBeGreaterThan(10);
    expect(share(shares, 'prefix: > [!note]')).toBeGreaterThan(10);
    expect(share(shares, 'prefix: >\\t[!z]')).toBeGreaterThan(10);
  });
});
