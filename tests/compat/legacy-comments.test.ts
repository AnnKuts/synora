import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { parseNote } from '../../src/knowledge/knowledge-parser.js';
import type { WikiLinkOccurrence } from '../../src/knowledge/types.js';
import type { BlockNode, DocumentNode } from '../../src/markdown/ast.js';
import { parseMarkdown } from '../../src/markdown/markdown-parser.js';
import { parseMarkdown as legacyParseMarkdown } from './legacy-markdown/markdown-parser.js';
import { extractWikiLinks as legacyExtractWikiLinks } from './legacy-markdown/wiki-links.js';
import { runs } from '../support/property.js';
import {
  blockPlaceholders,
  commentDifferenceProblems,
  commentSpans,
  contentStart,
  inlinePlaceholders,
  type LegacyComparison,
  legacyModelProblems,
  modelChanges,
} from './support/legacy-model.js';

const PATH = 'N.md';

type Found = [raw: string, start: number];

function found(occurrences: readonly WikiLinkOccurrence[]): Found[] {
  return occurrences.map((link) => [link.raw, link.span.start]);
}

function comparison(content: string, overrides: Partial<LegacyComparison> = {}): LegacyComparison {
  return {
    content,
    bodyStart: 0,
    current: parseNote({ fileName: PATH, relativePath: PATH, content }).wikiLinks,
    currentDocument: parseMarkdown(content),
    legacy: legacyExtractWikiLinks(legacyParseMarkdown(content), content, 0, PATH),
    legacyDocument: legacyParseMarkdown(content),
    ...overrides,
  };
}

function expectModelled(content: string, own: Found[], old: Found[]): void {
  const compared = comparison(content);
  expect([content, found(compared.current)]).toEqual([content, own]);
  expect([content, found(compared.legacy)]).toEqual([content, old]);
  expect([content, legacyModelProblems(compared)]).toEqual([content, []]);
}

describe('MD-03 legacy model fixtures: Q-1 per occurrence, explicit expected occurrences (brief scope 5)', () => {
  it('inline: a comment hiding a backtick re-pairs the later code span; the link disappears in the same paragraph', () => {
    expectModelled(
      '%%`%% ` [[B]] ` [[C]]',
      [['[[C]]', 16]],
      [
        ['[[B]]', 8],
        ['[[C]]', 16],
      ],
    );
  });

  it('inline: a comment straddling "]" reveals a link that legacy hid in a link title', () => {
    expectModelled('[a %%](u "%%[[B]]")', [['[[B]]', 12]], []);
  });

  it('block: a fence opened inside a comment block in legacy hid the following link (revealed from legacy code)', () => {
    expectModelled('%%\n```\n%%\n[[X]]\n```', [['[[X]]', 10]], []);
    expectModelled('%%\n<div>\n%%\n[[A]]', [['[[A]]', 12]], []);
  });

  it('block rule (b): the remainder re-reads inline content; links appear and disappear only there', () => {
    expectModelled('`x\n%%\nb\n%% [[A]] ` [[B]] `', [['[[A]]', 11]], [['[[B]]', 19]]);
    expectModelled('%%\n[a](x "\n%% [[X]] ")', [['[[X]]', 14]], []);
  });

  it('block rule (a): the paragraph before an opener ends there; a link title no longer hides its link', () => {
    expectModelled('[a](x "[[B]]\n%%\ny\n%% ")', [['[[B]]', 7]], []);
  });

  it('a remainder line becomes a table header; cells and later rows follow D-090', () => {
    expectModelled(
      '%%\nx\n%% a | [[B]]\n--|--\n[[C]] | d',
      [
        ['[[B]]', 12],
        ['[[C]]', 24],
      ],
      [
        ['[[B]]', 12],
        ['[[C]]', 24],
      ],
    );
  });

  it('composition with Q-3: a title comment and a comment block in the callout body', () => {
    expectModelled(
      '> [!note] t %%x%% [[T]] `\n> %%\n> y ` [[Y]]\n> %% [[R]]',
      [
        ['[[T]]', 18],
        ['[[R]]', 48],
      ],
      [
        ['[[T]]', 18],
        ['[[Y]]', 37],
        ['[[R]]', 48],
      ],
    );
  });

  it('composition with tables: an inline comment inside a cell, a comment block ending a table', () => {
    expectModelled(
      '| [[A]] | `x %%y%% | [[B]] |\n| - | - |',
      [
        ['[[A]]', 2],
        ['[[B]]', 21],
      ],
      [
        ['[[A]]', 2],
        ['[[B]]', 21],
      ],
    );
    expectModelled(
      '| a |\n| - |\n| [[A]] `\n%%\nx\n%% ` [[B]]',
      [
        ['[[A]]', 14],
        ['[[B]]', 32],
      ],
      [
        ['[[A]]', 14],
        ['[[B]]', 32],
      ],
    );
  });

  it('a closer line indented four or more columns past its container prefix still models the remainder paragraph', () => {
    expectModelled('- %%\n  x\n        y %% [[R]] `\n  [[S]] `', [['[[R]]', 22]], [['[[R]]', 22]]);
  });
});

describe('MD-03 legacy model internals: placeholders and self-checks', () => {
  it('block placeholders: opener → "#", inner lines blank, closer chunk → letters before a remainder (spaces in the trim body)', () => {
    const body = '%%\nx\n%% a';
    expect(blockPlaceholders(body, [{ start: 0, end: 7 }])).toEqual({
      body: '# \n \naa a',
      trim: '# \n \n   a',
      problems: [],
    });
    const quoted = '> %%\n> x\n> %%';
    expect(blockPlaceholders(quoted, [{ start: 2, end: 13 }])).toEqual({
      body: '> # \n>  \n>   ',
      trim: '> # \n>  \n>   ',
      problems: [],
    });
  });

  it('block placeholders: the closer chunk moves left into the indentation until a paragraph starts in the opener container', () => {
    const body = '- %%\n  x\n        y %% [[R]]';
    expect(blockPlaceholders(body, [{ start: 2, end: 21 }]).body).toBe(
      '- # \n   \n     aaaaaaa [[R]]',
    );
  });

  it('inline placeholders: a kill sequence across the content parts of the lines, prefixes kept', () => {
    const quoted = '> a %%xy\n> bcde%% c';
    expect(inlinePlaceholders(quoted, [{ start: 4, end: 17 }])).toEqual({
      body: '> a <(\x01"\n> <\'<(aa c',
      problems: [],
    });
    expect(inlinePlaceholders('%%%%', [{ start: 0, end: 4 }])).toEqual({
      body: '<(\x01"',
      problems: [],
    });
  });

  it('inline placeholders: pending raw HTML and link tails before the comment still fail (fuzz counterexamples)', () => {
    for (const content of [
      '<a title="[[B|b]]%%](x "%%">',
      '<a title="%%<a title="%%[[A]]](x "> ',
      '%%```%%[[```]]',
      "<a title='[[B]]%%' x%%'>",
      '[l](u "[[T]]%%" )%%',
      '[l](u%% [[T]] %%)',
    ]) {
      expect([content, legacyModelProblems(comparison(content))]).toEqual([content, []]);
    }
  });

  it('contentStart skips at most the given number of quote markers and the blanks around them', () => {
    expect(contentStart('  > >  x', 0, 1)).toBe(4);
    expect(contentStart('  > >  x', 0, 2)).toBe(7);
    expect(contentStart('  > >  x', 0, 3)).toBe(7);
  });

  it('self-checks fail on a comment span that is not a comment', () => {
    expect(blockPlaceholders('a %%\nb\n%%', [{ start: 2, end: 9 }]).problems).toEqual([
      '(f) commentBlock@2: the opener placeholder is not a heading',
    ]);
    expect(inlinePlaceholders('`a %%x%% b`', [{ start: 3, end: 8 }]).problems).toEqual([
      '(g) comment@3: every placeholder lets a legacy construct cross it',
    ]);
  });

  it('commentDifferenceProblems flags a link that disappears outside every comment region or appears unhidden', () => {
    const content = '[[A]] %%x%%\n\n[[B]]';
    const input = comparison(content);
    const spans = commentSpans(input.currentDocument);
    expect(commentDifferenceProblems(input, input.legacy, spans)).toEqual([]);
    expect(commentDifferenceProblems(input, input.legacy.slice(0, 1), spans)).toEqual([
      '[[B]]@13:18: disappears outside every comment region (Q-1)',
    ]);
    const extra = { ...(input.legacy[1] as WikiLinkOccurrence), span: { start: 14, end: 19 } };
    expect(commentDifferenceProblems(input, [...input.legacy, extra], spans)).toEqual([
      '[[B]]@14:19: new occurrence not explained by Q-1',
    ]);
  });

  it('without the comment rules the model rejects comment-induced disappearances (the rules are load-bearing)', () => {
    for (const content of [
      '%%`%% ` [[B]] ` [[C]]',
      '`x\n%%\nb\n%% [[A]] ` [[B]] `',
      '[a %%](u "%%[[B]]")',
      '[a](x "[[B]]\n%%\ny\n%% ")',
    ]) {
      expect([
        content,
        legacyModelProblems(comparison(content), { commentRules: false }),
      ]).not.toEqual([content, []]);
    }
  });

  it('a current document that keeps a link inside a comment, or loses one outside, fails the model', () => {
    const content = 'a %%[[C]]%% [[D]]';
    const input = comparison(content);
    expect(legacyModelProblems(input)).toEqual([]);
    const legacyLinks = input.legacy;
    expect(legacyModelProblems({ ...input, current: legacyLinks })).toEqual([
      '[[C]]@4:9: kept although Q-1/Q-4 removes it',
    ]);
    expect(legacyModelProblems({ ...input, current: [] })).toHaveLength(1);
    const noComment: DocumentNode = { ...input.currentDocument, children: [] as BlockNode[] };
    expect(legacyModelProblems({ ...input, currentDocument: noComment })).not.toEqual([]);
  });

  it('modelChanges counts inline and block comments', () => {
    expect(modelChanges(comparison('a %%x%% b\n\n%%\ny\n%%'))).toEqual({
      comments: 2,
      q4Cells: 0,
      q3Changes: 0,
      tableChanges: 0,
      imageChanges: 0,
    });
  });
});

const commentToken = fc.constantFrom(
  '%%',
  '%%',
  '%%\n',
  '\n%%',
  '\n%% ',
  '[[A]]',
  '[[B|b]]',
  '[[',
  ']]',
  '`',
  '``',
  '<i>',
  '<a title="',
  '">',
  '](x "',
  '")',
  '[',
  ']',
  '\\%',
  '\\',
  '*',
  ' ',
  '  ',
  '\t',
  '\n',
  '\n\n',
  '\r\n',
  '\r',
  'a',
  '# ',
  '- ',
  '1. ',
  '  ',
  '    ',
  '> ',
  '> [!note] ',
  '| ',
  ' | ',
  '|---|---|',
  '\n|-|-|\n',
  '```',
  '<div>',
  '===',
);

const commentDocument = fc
  .array(commentToken, { maxLength: 36, size: 'max' })
  .map((tokens) => tokens.join(''));

describe('MD-03 legacy oracle on comment-dense generated documents (regression oracle, D-079 per occurrence)', () => {
  it('every occurrence is modelled: inline and block comments in containers, cells, callouts, with code, HTML and link titles', () => {
    const reach = { inline: 0, blocks: 0, changed: 0, total: 0 };
    fc.assert(
      fc.property(commentDocument, (content) => {
        const input = comparison(content);
        const spans = commentSpans(input.currentDocument);
        reach.total += 1;
        if (spans.inline.length > 0) reach.inline += 1;
        if (spans.blocks.length > 0) reach.blocks += 1;
        if (JSON.stringify(input.current) !== JSON.stringify(input.legacy)) reach.changed += 1;
        expect([content, legacyModelProblems(input)]).toEqual([content, []]);
      }),
      runs(20261221, 1200),
    );
    expect(reach.inline / reach.total).toBeGreaterThan(0.2);
    expect(reach.blocks / reach.total).toBeGreaterThan(0.2);
    expect(reach.changed).toBeGreaterThan(50);
  });
});
