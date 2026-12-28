import { describe, expect, it } from 'vitest';
import { parseNote } from '../../src/knowledge/knowledge-parser.js';
import type { WikiLinkOccurrence } from '../../src/knowledge/types.js';
import type { SourceSpan, TableNode } from '../../src/markdown/ast.js';
import { parseMarkdown } from '../../src/markdown/markdown-parser.js';
import { descendants } from '../markdown/support/ast-walk.js';
import { allSpecExamples } from '../markdown/support/commonmark-reference.js';

const PATH = 'N.md';

type Found = [target: string, raw: string, start: number, end: number];

function links(content: string): WikiLinkOccurrence[] {
  return parseNote({ fileName: PATH, relativePath: PATH, content }).wikiLinks;
}

function found(content: string): Found[] {
  return links(content).map((link) => [link.target, link.raw, link.span.start, link.span.end]);
}

function at(content: string, raw: string, from = 0): Found {
  const start = content.indexOf(raw, from);
  if (start === -1) throw new Error(`${raw} not in ${JSON.stringify(content)}`);
  return [raw.slice(2, -2).split(/\\?\||#/)[0] as string, raw, start, start + raw.length];
}

function expectFound(content: string, expected: Found[]): void {
  expect([content, found(content)]).toEqual([content, expected]);
}

function tables(content: string): TableNode[] {
  return descendants(parseMarkdown(content).children).flatMap((node) =>
    node.type === 'table' ? [node] : [],
  );
}

function rowSpans(table: TableNode | undefined): SourceSpan[] {
  return table === undefined ? [] : [table.header, ...table.rows].map((row) => row.span);
}

const LINE_ENDINGS = { LF: '\n', CRLF: '\r\n', CR: '\r' } as const;

describe('MD-F.7 legacy oracle retirement: CommonMark spec examples (regression oracle, frozen from the pre-track pipeline, equal on every example)', () => {
  it.each(Object.entries(LINE_ENDINGS))(
    'only #559 and #590 hold wiki links with %s line endings; every other example has none',
    (_name, ending) => {
      const examples = allSpecExamples();
      expect(examples).toHaveLength(652);
      const withLinks = examples.flatMap((example) => {
        const content = example.markdown.replace(/\n/g, ending);
        const own = found(content);
        return own.length === 0 ? [] : [[example.number, own]];
      });
      const second = 10 + 2 * (ending.length - 1);
      expect(withLinks).toEqual([
        [559, [['*foo* bar', '[[*foo* bar]]', 0, 13]]],
        [
          590,
          [
            ['foo', '[[foo]]', 1, 8],
            ['foo', '[[foo]]', second, second + 7],
          ],
        ],
      ]);
    },
  );
});

describe('MD-F.7 Q-1 regressions found by the legacy model (closed comments, D-073, D-096)', () => {
  it('a comment hiding a backtick re-pairs the later code span; the link disappears in the same paragraph', () => {
    expectFound('%%`%% ` [[B]] ` [[C]]', [['C', '[[C]]', 16, 21]]);
  });

  it('a comment straddling "]" reveals a link that the pre-track parser hid in a link title', () => {
    expectFound('[a %%](u "%%[[B]]")', [['B', '[[B]]', 12, 17]]);
  });

  it('a fence or HTML block opened inside a comment block hides nothing after the closer', () => {
    expectFound('%%\n```\n%%\n[[X]]\n```', [['X', '[[X]]', 10, 15]]);
    expectFound('%%\n<div>\n%%\n[[A]]', [['A', '[[A]]', 12, 17]]);
  });

  it('block rule (b): the closer-line remainder re-reads inline content', () => {
    expectFound('`x\n%%\nb\n%% [[A]] ` [[B]] `', [['A', '[[A]]', 11, 16]]);
    expectFound('%%\n[a](x "\n%% [[X]] ")', [['X', '[[X]]', 14, 19]]);
  });

  it('block rule (a): the paragraph before an opener ends there; a link title no longer hides its link', () => {
    expectFound('[a](x "[[B]]\n%%\ny\n%% ")', [['B', '[[B]]', 7, 12]]);
  });

  it('a remainder line becomes a table header; cells and later rows follow D-090', () => {
    expectFound('%%\nx\n%% a | [[B]]\n--|--\n[[C]] | d', [
      ['B', '[[B]]', 12, 17],
      ['C', '[[C]]', 24, 29],
    ]);
  });

  it('composition with Q-3: a title comment and a comment block in the callout body', () => {
    expectFound('> [!note] t %%x%% [[T]] `\n> %%\n> y ` [[Y]]\n> %% [[R]]', [
      ['T', '[[T]]', 18, 23],
      ['R', '[[R]]', 48, 53],
    ]);
  });

  it('composition with tables: an inline comment inside a cell, a comment block ending a table', () => {
    expectFound('| [[A]] | `x %%y%% | [[B]] |\n| - | - |', [
      ['A', '[[A]]', 2, 7],
      ['B', '[[B]]', 21, 26],
    ]);
    expectFound('| a |\n| - |\n| [[A]] `\n%%\nx\n%% ` [[B]]', [
      ['A', '[[A]]', 14, 19],
      ['B', '[[B]]', 32, 37],
    ]);
  });

  it('a closer line indented four or more columns past its container prefix still gives a remainder paragraph', () => {
    expectFound('- %%\n  x\n        y %% [[R]] `\n  [[S]] `', [['R', '[[R]]', 22, 27]]);
  });

  it('fuzz counterexamples: pending raw HTML and link tails before the comment', () => {
    expectFound('<a title="[[B|b]]%%](x "%%">', [['B', '[[B|b]]', 10, 17]]);
    expectFound('<a title="%%<a title="%%[[A]]](x "> ', [['A', '[[A]]', 24, 29]]);
    expectFound('%%```%%[[```]]', [['```', '[[```]]', 7, 14]]);
    expectFound("<a title='[[B]]%%' x%%'>", [['B', '[[B]]', 10, 15]]);
    expectFound('[l](u "[[T]]%%" )%%', []);
    expectFound('[l](u%% [[T]] %%)', []);
  });

  it('drops only links overlapping a closed comment, keeps the rest, and reveals a link from code', () => {
    expectFound('a %%[[C]]%% [[D]]', [['D', '[[D]]', 12, 17]]);
    expectFound('[[A]] %% [[C]] %% [[D%%x]] %% y', [['A', '[[A]]', 0, 5]]);
    expectFound('%% ` %% [[X]] `', [['X', '[[X]]', 8, 13]]);
    expectFound('[[A]] %%x%%\n\n[[B]]', [
      ['A', '[[A]]', 0, 5],
      ['B', '[[B]]', 13, 18],
    ]);
    expectFound('a %%x%% b\n\n%%\ny\n%%', []);
  });

  it('Q-1b: an unclosed "%%" hides nothing', () => {
    expectFound('a %% [[A]]\n\nb', [['A', '[[A]]', 5, 10]]);
  });
});

describe('MD-F.7 Q-4 and D-090 table regressions found by the legacy model (D-084, D-090)', () => {
  it('Q-4: re-splits only escaped-pipe links inside table cells, drops an empty target, keeps the link outside', () => {
    const content = '| [[T\\|label]] | [[\\|x]] | [[A|b]] |\n|---|---|---|\n\n[[T\\|label]]';
    expect(
      links(content).map((link) => [link.raw, link.span.start, link.target, link.label]),
    ).toEqual([
      ['[[T\\|label]]', 2, 'T', 'label'],
      ['[[A|b]]', 27, 'A', 'b'],
      ['[[T\\|label]]', 52, 'T|label', null],
    ]);
  });

  it('T1: a code span opened in the header no longer hides a body cell link (appears)', () => {
    const content = '| `a | b |\n| - | - |\n| [[X]] ` | c |';
    expectFound(content, [at(content, '[[X]]')]);
  });

  it('a row backtick that the pre-track parser used as a closer now pairs inside its cell (disappears)', () => {
    expectFound('| `a | b |\n| - | - |\n| c ` [[X]] ` |', []);
  });

  it('T2: a splitting pipe breaks a raw HTML attribute or a link destination that hid a link (appears)', () => {
    const html = '| a | b |\n| - | - |\n| <a title="|[[X]]"> | c |';
    expectFound(html, [at(html, '[[X]]')]);
    const destination = '| a | b |\n| - | - |\n| [t](<u|[[X]]>) | c |';
    expectFound(destination, [at(destination, '[[X]]')]);
  });

  it('T3: indented code after the table hides a link the pre-track paragraph showed (disappears)', () => {
    expectFound('| a | b |\n| - | - |\n    [[X]]', []);
    expectFound('| a | b |\n| - | - |\n\t[[X]]', []);
  });

  it('T3: a lone "|" ends the table and starts a paragraph that holds a new table', () => {
    const content = '| a |\n| - |\n|\n`x [[X]] |\n| - |\n| [[Y]] `';
    expect(tables(content).map((table) => table.span)).toEqual([
      { start: 0, end: 11 },
      { start: 14, end: content.length },
    ]);
    expectFound(content, [at(content, '[[X]]'), at(content, '[[Y]]')]);
  });

  it('T3: an ordered start other than 1 and an empty list item end the table and are re-read', () => {
    const ordered = '| `a |\n| - |\n2. [[X]] `';
    expectFound(ordered, [at(ordered, '[[X]]')]);
    const empty = '| `a |\n| - |\n*\n[[X]] `';
    expectFound(empty, [at(empty, '[[X]]')]);
  });

  it('D-090 item 9a: a condition-7 line ending a table opens an HTML block that hides the next ATX heading', () => {
    expectFound('| a |\n| - |\n<span>\n# [[H]]', []);
    expectFound('p\n\n<span>\n# [[H]]', []);
  });

  it('unchanged: links in whole cells, a table without hiding constructs and a paragraph before the header', () => {
    const content = 'p [[P]]\n| [[A]] | b |\n|---|---|\n| [[B|x]] | [[C#h]] |';
    expectFound(content, [
      at(content, '[[P]]'),
      at(content, '[[A]]'),
      at(content, '[[B|x]]'),
      at(content, '[[C#h]]'),
    ]);
    const structure = 'p\n| a |\n| - |\n| b |\n\nq';
    const [table] = tables(structure);
    expect(table?.span).toEqual({ start: 2, end: 19 });
    expect(rowSpans(table)).toEqual([
      { start: 2, end: 7 },
      { start: 14, end: 19 },
    ]);
    expect(
      [table?.header, ...(table?.rows ?? [])].map((row) => row?.cells.map((cell) => cell.span)),
    ).toEqual([[{ start: 4, end: 5 }], [{ start: 16, end: 17 }]]);
    expect(
      tables('| a | b |\n| - | - |\n| c |').map((each) =>
        [each.header, ...each.rows].map((row) => row.cells.map((cell) => cell.span)),
      ),
    ).toEqual([
      [
        [
          { start: 2, end: 3 },
          { start: 6, end: 7 },
        ],
        [{ start: 22, end: 23 }],
      ],
    ]);
  });

  it('a setext heading that contains a table: "===" becomes a row and "---" a thematic break', () => {
    const eq = '| `a |\n| - |\n| [[X]] `\n===';
    expectFound(eq, [at(eq, '[[X]]')]);
    expect(rowSpans(tables(eq)[0]).at(-1)).toEqual({ start: 23, end: 26 });
    const dash = '| `a |\n| - |\n| [[X]] `\n---';
    expectFound(dash, [at(dash, '[[X]]')]);
  });

  it('property counterexample: a setext "===" underline is a row, and the paragraph after it continues the table', () => {
    const content = '| h0 |\n|-|\n===\nt [[P]]';
    expectFound(content, [at(content, '[[P]]')]);
    expect(rowSpans(tables(content)[0])).toEqual([
      { start: 0, end: 6 },
      { start: 11, end: 14 },
      { start: 15, end: 22 },
    ]);
  });

  it('property counterexample, D-090 item 9a: a "===" row chains the next line into the table, where a pipe splits raw HTML', () => {
    const content = '| h0 |\n|-|\n===\nx <a title="|[[X]]">';
    expectFound(content, [at(content, '[[X]]')]);
  });

  it('property counterexample: a backtick run inside raw HTML in a row protects nothing; the following line is a row', () => {
    const content = '| h0 |\n|-|\n| <a title="``"> | `` |  |\nt [[P]]';
    expectFound(content, [at(content, '[[P]]')]);
  });

  it('property counterexample: a tab after "> " gives two columns of indentation, so the line is a row', () => {
    const content = '> | h0 |\n> |-|\n> \t[[C]]';
    expectFound(content, [at(content, '[[C]]')]);
    expect(rowSpans(tables(content)[0])).toHaveLength(2);
  });

  it('a table in a callout body keeps the title separate; Q-4 applies in its cells', () => {
    const content = '> [!note] [[T]]\n> | [[A\\|a]] | b |\n> | - | - |\n> | `c | [[D]]` |';
    expect(links(content).map((link) => [link.target, link.label, link.span.start])).toEqual([
      ['T', null, 10],
      ['A', 'a', 20],
    ]);
  });

  it('a table interrupting the first callout body paragraph composes with a title code span', () => {
    const content = '> [!note] `t\n> | a |\n> | - |\n> | [[A]] ` |';
    expectFound(content, [at(content, '[[A]]')]);
  });

  it('nested containers: a table in a list item, in a quote in a list, and in a callout in a list', () => {
    for (const content of [
      '- | `a |\n  | - |\n  | [[X]] ` |',
      '- > | `a |\n  > | - |\n  > | [[X]] ` |',
      '- > [!tip] T\n  > | `a |\n  > | - |\n  > | [[X]] ` |',
    ]) {
      expectFound(content, [at(content, '[[X]]')]);
    }
  });

  it('a lazy line after a table in a quote, a callout and a list is re-read outside the table', () => {
    for (const content of [
      '> | `a |\n> | - |\n[[Y]] ` b',
      '> [!x] T\n> | `a |\n> | - |\n[[Y]] ` b',
      '- | `a |\n  | - |\n[[Y]] ` b',
    ]) {
      expectFound(content, [at(content, '[[Y]]')]);
    }
  });

  it('LF, CRLF and CR line endings', () => {
    for (const ending of ['\n', '\r\n', '\r']) {
      const content = ['| `a | b |', '| - | - |', '| [[X]] ` | c |', '', '[[Z]]'].join(ending);
      expectFound(content, [at(content, '[[X]]'), at(content, '[[Z]]')]);
    }
  });

  it('a blank line ends the table: the next paragraph keeps raw HTML intact', () => {
    const content = '| a |\n| - |\n\nx <a title="|[[X]]"> [[Y]]';
    expectFound(content, [at(content, '[[Y]]')]);
    expect(tables(content).map((table) => table.span)).toEqual([{ start: 0, end: 11 }]);
  });

  it.each([
    ['| h | b |\n|-|-|\n| <a title="[[x|y]]"> | b |', 3],
    ['| h | b |\n|-|-|\n| [[<a>|x]] | b |', 3],
    ['| h | b |\n|-|-|\n| <a title="`"> | x ` |', 2],
  ])(
    'D-090 item 9b %j: raw HTML protects no pipe, so the row has %i cells and no occurrence',
    (content, cells) => {
      expect(tables(content)[0]?.rows[0]?.cells).toHaveLength(cells);
      expectFound(content, []);
    },
  );

  it('D-090 item 9b: a link after the HTML in the same row is still found in its own cell', () => {
    const content = '| h | b |\n|-|-|\n| <a title="[[x|y]]"> [[Z]] | b |';
    expectFound(content, [at(content, '[[Z]]')]);
  });

  it('formatted cells keep every occurrence; a delimiter run opened in one cell never pairs across the pipe', () => {
    const content = '| **[[A]]** | ==[[B]]== |\n| - | - |\n| ~~[[C]]~~ | *x [[D]]* |';
    expectFound(
      content,
      ['[[A]]', '[[B]]', '[[C]]', '[[D]]'].map((raw) => at(content, raw)),
    );
    const crossing = '| **a | b** [[X]] |\n| - | - |\n| _[[Y]] | z_ |';
    expectFound(crossing, [at(crossing, '[[X]]'), at(crossing, '[[Y]]')]);
  });

  it('a formatted callout title and a body table with formatted cells compose (title first, then cells)', () => {
    const content =
      '> [!tip] **[[T]]** ==x==\n> | **a** | [[U\\|u]] |\n> | - | - |\n> | ~~[[V]]~~ | c |';
    const u = content.indexOf('[[U');
    expectFound(content, [
      at(content, '[[T]]'),
      ['U', '[[U\\|u]]', u, u + 8],
      at(content, '[[V]]'),
    ]);
    expect(links(content)[1]?.label).toBe('u');
  });
});

describe('MD-F.7 D-101 image regressions found by the legacy model (images no longer cancel an enclosing link)', () => {
  it.each([
    ['[[[A]]![](x)](x)', [['A', '[[A]]', 1, 6]]],
    ['[[[a*b_c~d=e%f]]![](x)](x)', [['a*b_c~d=e%f', '[[a*b_c~d=e%f]]', 1, 16]]],
    ['![[[Graph Theory]][](x)](x)', [['Graph Theory', '[[Graph Theory]]', 2, 18]]],
    [
      '[[[A]] ![i](x) [[B]]](y)',
      [
        ['A', '[[A]]', 1, 6],
        ['B', '[[B]]', 15, 20],
      ],
    ],
    ['[a ![](y)](z "[[A]]") [[B]]', [['B', '[[B]]', 22, 27]]],
    [
      '[[[A]]![](x)](x) [[B]]',
      [
        ['A', '[[A]]', 1, 6],
        ['B', '[[B]]', 17, 22],
      ],
    ],
  ] as Array<[string, Found[]]>)('%s', (content, expected) => {
    expectFound(content, expected);
  });

  it('keeps the pre-track result where the image rules change no enclosing link', () => {
    expectFound('[[A]] ![i](x) [[B]]', [
      ['A', '[[A]]', 0, 5],
      ['B', '[[B]]', 14, 19],
    ]);
    expectFound('![a [[A]]](x)', [['A', '[[A]]', 4, 9]]);
    expectFound('[[A]]![](x)', [['A', '[[A]]', 0, 5]]);
    expectFound('[[[A]][](x)](x)', []);
    expectFound('\\![[[A]]](x)', [['A', '[[A]]', 3, 8]]);
  });
});
