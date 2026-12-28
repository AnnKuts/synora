import { describe, expect, it } from 'vitest';
import { parseNote } from '../../src/knowledge/knowledge-parser.js';
import type { WikiLinkOccurrence } from '../../src/knowledge/types.js';
import type { DocumentNode, TableNode } from '../../src/markdown/ast.js';
import { parseMarkdown } from '../../src/markdown/markdown-parser.js';
import type { ParagraphNode as LegacyParagraphNode } from './legacy-markdown/ast.js';
import { parseMarkdown as legacyParseMarkdown } from './legacy-markdown/markdown-parser.js';
import { extractWikiLinks as legacyExtractWikiLinks } from './legacy-markdown/wiki-links.js';
import {
  Q3_MASKED_CHARACTERS,
  combinedModel,
  regionProblems,
  type LegacyComparison,
  legacyModelProblems,
  modelChanges,
  protectedRanges,
  reconstructionProblems,
  splitTableRow,
  tableModel,
  tablePairingProblems,
} from './support/legacy-model.js';

const PATH = 'N.md';

type Found = [target: string, raw: string, start: number, end: number];

function found(occurrences: readonly WikiLinkOccurrence[]): Found[] {
  return occurrences.map((link) => [link.target, link.raw, link.span.start, link.span.end]);
}

function at(content: string, raw: string, from = 0): Found {
  const start = content.indexOf(raw, from);
  if (start === -1) throw new Error(`${raw} not in ${JSON.stringify(content)}`);
  return [raw.slice(2, -2).split(/\\?\||#/)[0] as string, raw, start, start + raw.length];
}

export function comparison(
  content: string,
  overrides: Partial<LegacyComparison> = {},
): LegacyComparison {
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

function expectModelled(content: string, own: Found[], old: Found[], tableChanges: number): void {
  const compared = comparison(content);
  expect([content, found(compared.current)]).toEqual([content, own]);
  expect([content, found(compared.legacy)]).toEqual([content, old]);
  expect([content, legacyModelProblems(compared)]).toEqual([content, []]);
  expect([content, modelChanges(compared).tableChanges]).toEqual([content, tableChanges]);
}

describe('MD-02b.8 D-090 legacy model fixtures: occurrences differ only where a table splits a pre-track paragraph (D-090 item 2)', () => {
  it('T1: a code span opened in the header no longer hides a body cell link (appears)', () => {
    const content = '| `a | b |\n| - | - |\n| [[X]] ` | c |';
    expectModelled(content, [at(content, '[[X]]')], [], 1);
  });

  it('disappears: a row backtick that legacy used as a closer now pairs inside its cell', () => {
    const content = '| `a | b |\n| - | - |\n| c ` [[X]] ` |';
    expectModelled(content, [], [at(content, '[[X]]')], 1);
  });

  it('T2: a splitting pipe breaks a raw HTML attribute that hid a link (appears)', () => {
    const content = '| a | b |\n| - | - |\n| <a title="|[[X]]"> | c |';
    expectModelled(content, [at(content, '[[X]]')], [], 1);
  });

  it('T2: a splitting pipe breaks a link destination that hid a link (appears)', () => {
    const content = '| a | b |\n| - | - |\n| [t](<u|[[X]]>) | c |';
    expectModelled(content, [at(content, '[[X]]')], [], 1);
  });

  it('T3: indented code after the table hides a link the legacy paragraph showed (disappears)', () => {
    const content = '| a | b |\n| - | - |\n    [[X]]';
    expectModelled(content, [], [at(content, '[[X]]')], 1);
    const tab = '| a | b |\n| - | - |\n\t[[X]]';
    expectModelled(tab, [], [at(tab, '[[X]]')], 1);
  });

  it('T3: lines after a table end are re-read as blocks: a lone "|" starts a paragraph that can hold a new table', () => {
    const content = '| a |\n| - |\n|\n`x [[X]] |\n| - |\n| [[Y]] `';
    const compared = comparison(content);
    expect(combinedModel(compared).tables.map((table) => table.span)).toEqual([
      { start: 0, end: 11 },
      { start: 14, end: content.length },
    ]);
    expectModelled(content, [at(content, '[[X]]'), at(content, '[[Y]]')], [], 2);
  });

  it('T3: an ordered start other than 1 and an empty list item end the table and are re-read', () => {
    const ordered = '| `a |\n| - |\n2. [[X]] `';
    expectModelled(ordered, [at(ordered, '[[X]]')], [], 1);
    const empty = '| `a |\n| - |\n*\n[[X]] `';
    expectModelled(empty, [at(empty, '[[X]]')], [], 1);
  });

  it('D-090 item 9a: a condition-7 line ending a table opens an HTML block that also hides the next ATX heading (allowed region: that HTML block)', () => {
    const content = '| a |\n| - |\n<span>\n# [[H]]';
    expectModelled(content, [], [at(content, '[[H]]')], 1);
  });

  it('unchanged: links in whole cells, a table without hiding constructs and a paragraph before the header', () => {
    const content = 'p [[P]]\n| [[A]] | b |\n|---|---|\n| [[B|x]] | [[C#h]] |';
    expectModelled(
      content,
      [at(content, '[[P]]'), at(content, '[[A]]'), at(content, '[[B|x]]'), at(content, '[[C#h]]')],
      [at(content, '[[P]]'), at(content, '[[A]]'), at(content, '[[B|x]]'), at(content, '[[C#h]]')],
      0,
    );
  });

  it('a setext heading that contains a table: "===" becomes a row and "---" a thematic break', () => {
    const eq = '| `a |\n| - |\n| [[X]] `\n===';
    expectModelled(eq, [at(eq, '[[X]]')], [], 1);
    expect(combinedModel(comparison(eq)).tables[0]?.rows.at(-1)).toEqual({ start: 23, end: 26 });
    const dash = '| `a |\n| - |\n| [[X]] `\n---';
    expectModelled(dash, [at(dash, '[[X]]')], [], 1);
  });
});

describe('MD-02b.8 minimized counterexamples of the table-rich property, kept as fixtures with explicit occurrences', () => {
  it('a setext "===" underline is a row, and the paragraph after it continues the table', () => {
    const content = '| h0 |\n|-|\n===\nt [[P]]';
    expectModelled(content, [at(content, '[[P]]')], [at(content, '[[P]]')], 0);
    expect(combinedModel(comparison(content)).tables[0]?.rows).toEqual([
      { start: 0, end: 6 },
      { start: 11, end: 14 },
      { start: 15, end: 22 },
    ]);
  });

  it('D-090 item 9a: a "===" row chains the next pre-track paragraph into the table, where a pipe splits raw HTML (allowed region: the chained lines)', () => {
    const content = '| h0 |\n|-|\n===\nx <a title="|[[X]]">';
    expectModelled(content, [at(content, '[[X]]')], [], 1);
  });

  it('a backtick run inside raw HTML in a row protects nothing; the following line is a row', () => {
    const content = '| h0 |\n|-|\n| <a title="``"> | `` |  |\nt [[P]]';
    expectModelled(content, [at(content, '[[P]]')], [at(content, '[[P]]')], 0);
  });

  it('a tab after "> " gives two columns of indentation: the line is a row, not indented code', () => {
    const content = '> | h0 |\n> |-|\n> \t[[C]]';
    expectModelled(content, [at(content, '[[C]]')], [at(content, '[[C]]')], 0);
    expect(combinedModel(comparison(content)).tables[0]?.rows.length).toBe(2);
  });
});

describe('MD-02b.10 D-090 composition: callouts (D-084), containers, lazy lines and line endings', () => {
  it('a table in a callout body keeps the title separate; Q-4 applies in its cells', () => {
    const content = '> [!note] [[T]]\n> | [[A\\|a]] | b |\n> | - | - |\n> | `c | [[D]]` |';
    const compared = comparison(content);
    expect(found(compared.current)).toEqual([
      ['T', '[[T]]', 10, 15],
      ['A', '[[A\\|a]]', 20, 28],
    ]);
    expect(found(compared.legacy)).toEqual([
      ['T', '[[T]]', 10, 15],
      ['A|a', '[[A\\|a]]', 20, 28],
    ]);
    expect(legacyModelProblems(compared)).toEqual([]);
    expect(modelChanges(compared)).toEqual({
      comments: 0,
      q4Cells: 1,
      q3Changes: 0,
      tableChanges: 0,
      imageChanges: 0,
    });
  });

  it('a table interrupting the first callout body paragraph composes with a title code span (title first, then cells)', () => {
    const content = '> [!note] `t\n> | a |\n> | - |\n> | [[A]] ` |';
    const compared = comparison(content);
    expect(found(compared.current)).toEqual([at(content, '[[A]]')]);
    expect(found(compared.legacy)).toEqual([]);
    expect(legacyModelProblems(compared)).toEqual([]);
    expect(modelChanges(compared)).toEqual({
      comments: 0,
      q4Cells: 0,
      q3Changes: 0,
      tableChanges: 1,
      imageChanges: 0,
    });
  });

  it('nested containers: a table in a list item, in a quote in a list, and in a callout in a list', () => {
    for (const content of [
      '- | `a |\n  | - |\n  | [[X]] ` |',
      '- > | `a |\n  > | - |\n  > | [[X]] ` |',
      '- > [!tip] T\n  > | `a |\n  > | - |\n  > | [[X]] ` |',
    ]) {
      expectModelled(content, [at(content, '[[X]]')], [], 1);
    }
  });

  it('a lazy line after a table in a quote, a callout and a list is re-read outside the table', () => {
    for (const content of [
      '> | `a |\n> | - |\n[[Y]] ` b',
      '> [!x] T\n> | `a |\n> | - |\n[[Y]] ` b',
      '- | `a |\n  | - |\n[[Y]] ` b',
    ]) {
      expectModelled(content, [at(content, '[[Y]]')], [], 1);
    }
  });

  it('LF, CRLF and CR line endings', () => {
    for (const ending of ['\n', '\r\n', '\r']) {
      const content = ['| `a | b |', '| - | - |', '| [[X]] ` | c |', '', '[[Z]]'].join(ending);
      expectModelled(
        content,
        [at(content, '[[X]]'), at(content, '[[Z]]')],
        [at(content, '[[Z]]')],
        1,
      );
    }
  });
});

describe('D-090 model building blocks are independent of the production table code', () => {
  it('splits a row by pipes outside the legacy code spans and wiki links; keeps "\\|" and empty cells', () => {
    const row = '| `x|y` | [[T|l]] | a \\| b ||';
    expect(protectedRanges(row, 0, row.length)).toEqual([
      { start: 2, end: 7 },
      { start: 10, end: 17 },
    ]);
    expect(
      splitTableRow(row, 0, row.length).map(({ start, end }) => row.slice(start, end)),
    ).toEqual(['`x|y`', '[[T|l]]', 'a \\| b', '']);
    expect(splitTableRow('|', 0, 1)).toEqual([]);
    expect(splitTableRow('a', 0, 1)).toEqual([{ start: 0, end: 1 }]);
  });

  it('takes code spans from the frozen legacy inline parse: a backtick inside raw HTML does not protect a pipe', () => {
    const row = '<a title="`"> x | y `';
    expect(protectedRanges(row, 0, row.length)).toEqual([]);
    expect(splitTableRow(row, 0, row.length)).toHaveLength(2);
  });

  it('recognizes tables per legacy paragraph and replaces their lines by inert ATX placeholders of the same length', () => {
    const body = 'p\n| a |\n| - |\n| b |\n\nq';
    const model = tableModel(body);
    expect(model.problems).toEqual([]);
    expect(model.body).toBe('p\n#    \n#    \n#    \n\nq');
    expect(model.tables).toEqual([
      {
        span: { start: 2, end: 19 },
        rows: [
          { start: 2, end: 7 },
          { start: 14, end: 19 },
        ],
        cells: [[{ start: 4, end: 5 }], [{ start: 16, end: 17 }]],
      },
    ]);
  });
});

describe('D-090 self-checks fail the test, never skip or fall back', () => {
  it('(a) masked tree: masking a character that changes the block structure is reported', () => {
    const model = tableModel('| a |\n| - |\n> b', { masked: new Set(['>', '`']) });
    expect(model.problems).toEqual([]);
    const breaking = tableModel('x\n===', { masked: new Set(['=']) });
    expect(breaking.problems).toEqual([
      '(a) the masked legacy block tree differs from the unmasked one',
    ]);
  });

  it('(b) soft breaks: without masking backticks a code span hides a line ending and is reported', () => {
    const model = tableModel('a `b\n| c ` |\n| - |', { masked: new Set(['[']) });
    expect(model.problems).toEqual([
      '(b) paragraph@0: masked unit holds more than text and soft breaks',
      '(b) paragraph@0: 1 soft breaks for 2 line endings',
    ]);
    expect(model.tables).toEqual([]);
  });

  it('(c) reconstruction: segments that do not rebuild the legacy unit are reported', () => {
    const body = 'a `b\n| c ` |\n| - |';
    const paragraph = legacyParseMarkdown(body).children[0] as LegacyParagraphNode;
    expect(
      reconstructionProblems(
        body,
        [
          { start: 0, end: 4, lineEndingEnd: 5 },
          { start: 5, end: 18, lineEndingEnd: 18 },
        ],
        paragraph,
      ),
    ).toEqual([]);
    expect(
      reconstructionProblems(
        body,
        [
          { start: 0, end: 4, lineEndingEnd: 5 },
          { start: 4, end: 18, lineEndingEnd: 18 },
        ],
        paragraph,
      ),
    ).toEqual(['(c) paragraph@0: segments do not rebuild the legacy inline content']);
  });

  it('(e) pairing: a current table missing on either side or with other cells is reported', () => {
    const content = '| a | b |\n| - | - |\n| c |';
    const own = parseMarkdown(content);
    const model = tableModel(content).tables;
    expect(tablePairingProblems(model, own)).toEqual([]);
    const withoutTable: DocumentNode = { ...own, children: [] };
    expect(tablePairingProblems(model, withoutTable)).toHaveLength(1);
    expect(tablePairingProblems([], own)).toHaveLength(1);
    const table = own.children[0] as TableNode;
    const shifted: DocumentNode = {
      ...own,
      children: [{ ...table, rows: [{ ...table.rows[0]!, cells: [] }] }],
    };
    expect(tablePairingProblems(model, shifted)).toHaveLength(1);
    expect(legacyModelProblems(comparison(content, { currentDocument: withoutTable }))[0]).toMatch(
      /^\(e\)/,
    );
  });

  it('both directions: a missing appearing link and a kept disappearing link fail', () => {
    const appears = '| `a | b |\n| - | - |\n| [[X]] ` | c |';
    expect(legacyModelProblems(comparison(appears, { current: [] }))).toHaveLength(1);
    const disappears = '| `a | b |\n| - | - |\n| c ` [[X]] ` |';
    const kept = comparison(disappears);
    expect(legacyModelProblems({ ...kept, current: kept.legacy })).toEqual([
      `[[X]]@${disappears.indexOf('[[X]]')}:${disappears.indexOf('[[X]]') + 5}: kept although D-090 removes it`,
    ]);
  });

  it('sabotage: without the termination rules the T3 fixture fails', () => {
    const content = '| a | b |\n| - | - |\n    [[X]]';
    expect(legacyModelProblems(comparison(content))).toEqual([]);
    expect(legacyModelProblems(comparison(content), { terminationRules: false })).not.toEqual([]);
  });
});

describe('MD-02b.11 D-090 item 9a allowed regions are computed by the model and every difference must lie inside one', () => {
  it('computes the condition-7 HTML block and the chained row lines as regions next to the table unit', () => {
    const html = '| a |\n| - |\n<span>\n# [[H]]';
    expect(tableModel(html).regions).toEqual([
      { start: 0, end: 18 },
      { start: 12, end: html.length },
    ]);
    const chained = '| h0 |\n|-|\n===\nx <a title="|[[X]]">';
    expect(tableModel(chained).regions).toEqual([
      { start: 0, end: 14 },
      { start: 11, end: 14 },
      { start: 15, end: chained.length },
    ]);
  });

  it('negative: the same differences are reported when the item 9a region is missing', () => {
    for (const content of [
      '| a |\n| - |\n<span>\n# [[H]]',
      '| h0 |\n|-|\n===\nx <a title="|[[X]]">',
    ]) {
      const compared = comparison(content);
      const model = combinedModel(compared);
      const [unit] = tableModel(content).regions;
      expect(
        regionProblems(compared.legacy, model.afterTables, tableModel(content).regions),
      ).toEqual([]);
      const problems = regionProblems(compared.legacy, model.afterTables, [unit!]);
      expect(problems).toHaveLength(1);
      expect(problems[0]).toMatch(
        /: D-090 difference outside every allowed region \(items 2, 9a\)$/,
      );
    }
  });

  it('negative: a blank line ends the table, so the next paragraph is no region and must stay identical', () => {
    const content = '| a |\n| - |\n\nx <a title="|[[X]]"> [[Y]]';
    expectModelled(content, [at(content, '[[Y]]')], [at(content, '[[Y]]')], 0);
    expect(tableModel(content).regions).toEqual([{ start: 0, end: 11 }]);
    const compared = comparison(content);
    const x = { ...compared.legacy[0]!, raw: '[[X]]', target: 'X', span: { start: 23, end: 28 } };
    expect(
      regionProblems(compared.legacy, [x, ...compared.legacy], tableModel(content).regions),
    ).toEqual(['[[X]]@23:28: D-090 difference outside every allowed region (items 2, 9a)']);
  });

  it('negative: without the item 9a regions legacyModelProblems reports both fixtures', () => {
    for (const content of [
      '| a |\n| - |\n<span>\n# [[H]]',
      '| h0 |\n|-|\n===\nx <a title="|[[X]]">',
    ]) {
      const problems = legacyModelProblems(comparison(content), { itemNineRegions: false });
      expect([content, problems]).toEqual([
        content,
        [expect.stringMatching(/: D-090 difference outside every allowed region \(items 2, 9a\)$/)],
      ]);
    }
  });

  it('negative: a condition-7 block that is not opened by a table termination line is no region', () => {
    const content = 'p\n\n<span>\n# [[H]]';
    expect(tableModel(content).regions).toEqual([]);
    expectModelled(content, [], [], 0);
  });
});

describe('MD-02b.12 raw HTML in a row protects neither wiki links nor backticks from the pipe split (D-090 item 9b)', () => {
  it.each([
    ['| h | b |\n|-|-|\n| <a title="[[x|y]]"> | b |', 3],
    ['| h | b |\n|-|-|\n| [[<a>|x]] | b |', 3],
    ['| h | b |\n|-|-|\n| <a title="`"> | x ` |', 2],
  ])(
    '%j: the model splits it into %i cells like the parser; occurrences modelled exactly',
    (content, cells) => {
      expect(combinedModel(comparison(content)).tables[0]?.cells[1]).toHaveLength(cells);
      expectModelled(content, [], [], 0);
    },
  );

  it('a link after the HTML in the same row is still found in its own cell', () => {
    const content = '| h | b |\n|-|-|\n| <a title="[[x|y]]"> [[Z]] | b |';
    expectModelled(content, [at(content, '[[Z]]')], [at(content, '[[Z]]')], 0);
  });
});

describe('MD-02b.13 self-check (c) fails through tableModel itself', () => {
  it('masking spaces moves a continuation line start: tableModel reports (c) and recognizes no table from the broken segments', () => {
    const body = 'a `b\n  | c ` |\n| - |';
    expect(tableModel(body).problems).toEqual([]);
    const model = tableModel(body, { masked: new Set([...Q3_MASKED_CHARACTERS, ' ']) });
    expect(model.problems).toEqual([
      '(c) paragraph@0: segments do not rebuild the legacy inline content',
    ]);
    expect(model.tables).toEqual([]);
  });
});

describe('CP2 §2.4 legacy model on the merged tree: formatting in table cells and callout titles (MD-01b × D-090 × D-084)', () => {
  it('formatted cells keep every legacy occurrence and need no model change', () => {
    const content = '| **[[A]]** | ==[[B]]== |\n| - | - |\n| ~~[[C]]~~ | *x [[D]]* |';
    const all = ['[[A]]', '[[B]]', '[[C]]', '[[D]]'].map((raw) => at(content, raw));
    expectModelled(content, all, all, 0);
  });

  it('a delimiter run opened in one cell never pairs across the pipe; occurrences stay identical', () => {
    const content = '| **a | b** [[X]] |\n| - | - |\n| _[[Y]] | z_ |';
    const all = [at(content, '[[X]]'), at(content, '[[Y]]')];
    expectModelled(content, all, all, 0);
  });

  it('a formatted callout title and a body table with formatted cells compose (title first, then cells)', () => {
    const content =
      '> [!tip] **[[T]]** ==x==\n> | **a** | [[U\\|u]] |\n> | - | - |\n> | ~~[[V]]~~ | c |';
    const compared = comparison(content);
    expect(found(compared.current)).toEqual([
      at(content, '[[T]]'),
      ['U', '[[U\\|u]]', content.indexOf('[[U'), content.indexOf('[[U') + 8],
      at(content, '[[V]]'),
    ]);
    expect(legacyModelProblems(compared)).toEqual([]);
    expect(modelChanges(compared)).toEqual({
      comments: 0,
      q4Cells: 1,
      q3Changes: 0,
      tableChanges: 0,
      imageChanges: 0,
    });
  });
});
