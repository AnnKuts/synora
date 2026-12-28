import { describe, expect, it } from 'vitest';
import type {
  BlockNode,
  CalloutNode,
  CodeBlockNode,
  DocumentNode,
  InlineNode,
  TableCellNode,
  TableNode,
} from '../../src/markdown/ast.js';
import { parseMarkdown } from '../../src/markdown/markdown-parser.js';
import { spanViolations } from './support/spans.js';

function doc(source: string, children: BlockNode[]): DocumentNode {
  return { type: 'document', span: { start: 0, end: source.length }, children };
}

function para(start: number, end: number, children: InlineNode[]): BlockNode {
  return { type: 'paragraph', span: { start, end }, children };
}

function text(source: string, start: number, end: number): InlineNode {
  return { type: 'text', value: source.slice(start, end), span: { start, end } };
}

function check(source: string, children: BlockNode[]): string[] {
  const root = doc(source, children);
  return spanViolations(source, root, root.span);
}

describe('AST invariant helper (contract «Span and containment rules»)', () => {
  it('accepts parser output and a hand-built tree using every side span and an empty and a blank cell', () => {
    const parsed = '# H\n\n- a [x](y)\n\n> b `c` <i>\n';
    expect(spanViolations(parsed, parseMarkdown(parsed), parseMarkdown(parsed).span)).toEqual([]);

    const source = '| a || \t |\n|---|---|---|\n- [x] t\n> [!note] T\nbody';
    const cells: TableCellNode[] = [
      { type: 'tableCell', span: { start: 2, end: 3 }, children: [text(source, 2, 3)] },
      { type: 'tableCell', span: { start: 5, end: 5 }, children: [] },
      { type: 'tableCell', span: { start: 6, end: 6 }, children: [] },
    ];
    const table: TableNode = {
      type: 'table',
      align: [null, null, null],
      span: { start: 0, end: 24 },
      header: { type: 'tableRow', span: { start: 0, end: 10 }, cells },
      delimiterSpan: { start: 11, end: 24 },
      rows: [],
    };
    const list: BlockNode = {
      type: 'list',
      ordered: false,
      start: null,
      tight: true,
      span: { start: 25, end: 32 },
      children: [
        {
          type: 'listItem',
          task: { checked: true, span: { start: 27, end: 30 } },
          span: { start: 25, end: 32 },
          children: [para(31, 32, [text(source, 31, 32)])],
        },
      ],
    };
    const callout: BlockNode = {
      type: 'callout',
      calloutType: 'note',
      fold: null,
      title: [text(source, 43, 44)],
      titleSpan: { start: 43, end: 44 },
      span: { start: 33, end: source.length },
      children: [para(45, source.length, [text(source, 45, source.length)])],
    };

    expect(check(source, [table, list, callout])).toEqual([]);
  });

  it('reports children out of order and overlapping siblings', () => {
    const source = 'ab';
    const first = text(source, 0, 1);
    const second = text(source, 1, 2);

    expect(check(source, [para(0, 2, [second, first])])).toEqual([
      'text@0-1: overlaps or precedes its previous sibling',
    ]);
    expect(check(source, [para(0, 2, [text(source, 0, 2), second])])).toEqual([
      'text@1-2: overlaps or precedes its previous sibling',
    ]);
  });

  it('reports a child outside its parent and a document that does not cover the input', () => {
    const source = 'abc';
    expect(check(source, [para(0, 2, [text(source, 1, 3)])])).toEqual([
      'text@1-3: outside its parent or reversed',
    ]);
    const short: DocumentNode = { type: 'document', span: { start: 0, end: 2 }, children: [] };
    expect(spanViolations(source, short, { start: 0, end: 3 })).toEqual([
      'document@0-2: document does not cover the whole input',
    ]);
  });

  it('allows zero length only for an empty document and an empty cell anchored after its "|"', () => {
    expect(check('', [])).toEqual([]);
    expect(check('a', [para(0, 1, [text('a', 0, 1), text('a', 1, 1)])])).toEqual([
      'text@1-1: zero-length span',
    ]);

    const source = '|a  |';
    const table = (cell: TableCellNode): BlockNode => ({
      type: 'table',
      align: [null],
      span: { start: 0, end: 5 },
      header: { type: 'tableRow', span: { start: 0, end: 5 }, cells: [cell] },
      delimiterSpan: { start: 0, end: 0 },
      rows: [],
    });
    const empty = (at: number): TableCellNode => ({
      type: 'tableCell',
      span: { start: at, end: at },
      children: [],
    });
    expect(check(source, [table(empty(2))]).filter((v) => v.startsWith('tableCell'))).toEqual([
      'tableCell@2-2: empty cell not anchored after its "|"',
    ]);
    expect(
      check(source, [
        table({ type: 'tableCell', span: { start: 1, end: 3 }, children: [text(source, 1, 2)] }),
      ]).filter((v) => v.startsWith('tableCell')),
    ).toEqual(['tableCell@1-3: cell content is not trimmed']);
  });

  it('reports side spans outside their node, overlapping a child or with a wrong task marker', () => {
    const source = '- [y] t';
    const item = (task: { start: number; end: number }, childStart: number): BlockNode => ({
      type: 'list',
      ordered: false,
      start: null,
      tight: true,
      span: { start: 0, end: 7 },
      children: [
        {
          type: 'listItem',
          task: { checked: false, span: task },
          span: { start: 0, end: 7 },
          children: [para(childStart, 7, [text(source, childStart, 7)])],
        },
      ],
    });

    expect(check(source, [item({ start: 2, end: 5 }, 6)])).toEqual([
      'listItem@0-7: task span is not "[ ]", "[x]" or "[X]"',
    ]);
    expect(check('- [ ] t', [item({ start: 2, end: 5 }, 4)])).toEqual([
      'listItem@0-7: task overlaps a child',
      'listItem@0-7: a child starts before the task marker ends',
      'listItem@0-7: first paragraph does not start at the first content after the task marker',
    ]);
    const callout: BlockNode = {
      type: 'callout',
      calloutType: 'n',
      fold: null,
      title: [text('abcd', 1, 2)],
      titleSpan: null,
      span: { start: 0, end: 3 },
      children: [],
    };
    expect(check('abcd', [callout])).toEqual(['callout@0-3: title without titleSpan']);
    const outside: BlockNode = { ...callout, titleSpan: { start: 2, end: 4 } };
    expect(check('abcd', [outside])).toEqual([
      'callout@0-3: titleSpan does not cover exactly the title inlines',
      'callout@0-3: titleSpan outside the node',
      'text@1-2: title inline out of order',
      'text@1-2: outside its parent or reversed',
    ]);
  });

  it('checks source-backed leaves against their slices', () => {
    const source = 'x\\* y  \n%%c%%';
    const violations = check(source, [
      para(0, source.length, [
        { type: 'text', value: 'z', span: { start: 0, end: 1 } },
        { type: 'escape', value: '+', span: { start: 1, end: 3 } },
        { type: 'hardBreak', span: { start: 4, end: 8 } },
        { type: 'comment', value: 'd', span: { start: 8, end: 13 } },
      ]),
    ]);

    expect(violations).toEqual([
      'text@0-1: value differs from its source slice',
      'escape@1-3: does not cover "\\" and its character',
      'hardBreak@4-8: does not cover spaces or "\\" plus a line ending',
      'comment@8-13: value differs from the slice between %%',
    ]);
  });

  it('reports a link inside a link and a wiki link holding anything but text and escapes', () => {
    const source = '[[a](b)](c) [[`x`]]';
    const inner: InlineNode = {
      type: 'link',
      destination: 'b',
      title: null,
      span: { start: 1, end: 7 },
      children: [text(source, 2, 3)],
    };
    const wiki = {
      type: 'wikiLink',
      span: { start: 12, end: 19 },
      children: [{ type: 'inlineCode', value: 'x', span: { start: 14, end: 17 } }],
    } as unknown as InlineNode;

    expect(
      check(source, [
        para(0, source.length, [
          {
            type: 'link',
            destination: 'c',
            title: null,
            span: { start: 0, end: 11 },
            children: [inner],
          },
          text(source, 11, 12),
          wiki,
        ]),
      ]),
    ).toEqual(['link@1-7: link inside a link', 'wikiLink@12-19: wiki link contains inlineCode']);
  });

  it('accepts escaped brackets in a wiki link but reports unescaped brackets in its text and uncovered content', () => {
    const wiki = (source: string, children: InlineNode[]): string[] =>
      check(source, [
        para(0, source.length, [
          { type: 'wikiLink', span: { start: 0, end: source.length }, children } as InlineNode,
        ]),
      ]);
    const escaped = '[[a\\]b]]';
    expect(
      wiki(escaped, [
        text(escaped, 2, 3),
        { type: 'escape', value: ']', span: { start: 3, end: 5 } },
        text(escaped, 5, 6),
      ]),
    ).toEqual([]);
    expect(wiki('[[]]', [])).toEqual([]);
    const bracket = '[[a[b]]';
    expect(wiki(bracket, [text(bracket, 2, 5)])).toEqual([
      'wikiLink@0-7: wiki link text contains an unescaped bracket',
    ]);
    const plain = '[[abc]]';
    expect(wiki(plain, [text(plain, 3, 5)])).toEqual([
      'wikiLink@0-7: wiki link children leave a gap',
    ]);
    expect(wiki(plain, [text(plain, 2, 4)])).toEqual([
      'wikiLink@0-7: wiki link children do not reach "]]"',
    ]);
  });

  it('reports MD-02a fields left undefined and inconsistent list, code and callout attributes (MD-02a.6)', () => {
    const source = '- a\n\n    b\n\n> [!n]';
    const bare = [
      {
        type: 'list',
        ordered: false,
        span: { start: 0, end: 3 },
        children: [
          {
            type: 'listItem',
            span: { start: 0, end: 3 },
            children: [para(2, 3, [text(source, 2, 3)])],
          },
        ],
      },
      { type: 'codeBlock', fenced: false, value: 'b\n', span: { start: 5, end: 10 } },
      { type: 'callout', calloutType: 'n', fold: null, span: { start: 12, end: 18 }, children: [] },
    ] as unknown as BlockNode[];
    expect(check(source, bare)).toEqual([
      'list@0-3: start is undefined',
      'list@0-3: tight is undefined',
      'listItem@0-3: task is undefined',
      'codeBlock@5-10: info is undefined',
      'codeBlock@5-10: language is undefined',
      'callout@12-18: title is undefined',
      'callout@12-18: titleSpan is undefined',
    ]);

    const fenced = '```  js x\nc\n```';
    const code = (fields: Partial<CodeBlockNode>): BlockNode => ({
      type: 'codeBlock',
      fenced: true,
      value: 'c\n',
      info: 'js x',
      language: 'js',
      span: { start: 0, end: fenced.length },
      ...fields,
    });
    expect(check(fenced, [code({})])).toEqual([]);
    expect(check(fenced, [code({ language: 'js x' })])).toEqual([
      'codeBlock@0-15: language is not the first word of the info string',
    ]);
    expect(check(fenced, [code({ info: ' js x', language: 'js' })])).toEqual([
      'codeBlock@0-15: info string is not trimmed',
      'codeBlock@0-15: language is not the first word of the info string',
    ]);
    expect(check(fenced, [code({ info: null, language: null })])).toEqual([
      'codeBlock@0-15: fenced code has a null info string',
    ]);
    expect(check(fenced, [code({ fenced: false })])).toEqual([
      'codeBlock@0-15: indented code has an info string',
    ]);

    const ordered: BlockNode = {
      type: 'list',
      ordered: true,
      start: null,
      tight: true,
      span: { start: 0, end: 4 },
      children: [
        {
          type: 'listItem',
          task: null,
          span: { start: 0, end: 4 },
          children: [para(3, 4, [text('1. a', 3, 4)])],
        },
      ],
    };
    expect(check('1. a', [ordered])).toEqual([
      'list@0-4: start must be a number exactly for ordered lists',
    ]);
    expect(check('1. a', [{ ...ordered, start: 1 }])).toEqual([]);
    expect(check('1. a', [{ ...ordered, ordered: false, start: 1 }])).toEqual([
      'list@0-4: start must be a number exactly for ordered lists',
    ]);
  });

  it('pins where a task paragraph and a callout body start (MD-02a.6)', () => {
    const task = (source: string, childStart: number): BlockNode => ({
      type: 'list',
      ordered: false,
      start: null,
      tight: true,
      span: { start: 0, end: source.length },
      children: [
        {
          type: 'listItem',
          task: { checked: false, span: { start: 2, end: 5 } },
          span: { start: 0, end: source.length },
          children: [para(childStart, source.length, [text(source, childStart, source.length)])],
        },
      ],
    });
    expect(check('- [ ] x', [task('- [ ] x', 6)])).toEqual([]);
    expect(check('- [ ] \n  x', [task('- [ ] \n  x', 9)])).toEqual([]);
    expect(check('- [ ]  x', [task('- [ ]  x', 6)])).toEqual([
      'listItem@0-8: first paragraph does not start at the first content after the task marker',
    ]);
    expect(check('- [ ] \n\n  x', [task('- [ ] \n\n  x', 10)])).toEqual([
      'listItem@0-11: first paragraph does not start at the first content after the task marker',
    ]);

    const source = '> [!n] T U\n> b';
    const callout = (fields: Partial<CalloutNode>): BlockNode => ({
      type: 'callout',
      calloutType: 'n',
      fold: null,
      title: [text(source, 7, 10)],
      titleSpan: { start: 7, end: 10 },
      span: { start: 0, end: source.length },
      children: [para(13, 14, [text(source, 13, 14)])],
      ...fields,
    });
    expect(check(source, [callout({})])).toEqual([]);
    expect(check(source, [callout({ title: null, titleSpan: null })])).toEqual([]);
    expect(check(source, [callout({ title: null })])).toEqual([
      'callout@0-14: titleSpan without title',
    ]);
    expect(check(source, [callout({ title: [text(source, 7, 8)] })])).toEqual([
      'callout@0-14: titleSpan does not cover exactly the title inlines',
    ]);
    expect(
      check(source, [
        callout({
          title: [text(source, 7, 10)],
          titleSpan: { start: 7, end: 14 },
          children: [],
        }),
      ]),
    ).toEqual([
      'callout@0-14: titleSpan does not cover exactly the title inlines',
      'callout@0-14: title is not on the [!type] line',
    ]);
    expect(
      check(source, [
        callout({
          title: [text(source, 7, 8)],
          titleSpan: { start: 7, end: 8 },
          children: [para(9, 10, [text(source, 9, 10)])],
        }),
      ]),
    ).toEqual(['callout@0-14: first child starts on the [!type] line']);
  });
});

describe('inlineCode value rule (D-090 item 1, GFM example 200)', () => {
  it('decodes "\\|" only inside a table cell and reports a value that does not follow that rule', () => {
    const inCell = '| `x\\|y` |\n|-|';
    const cellDocument = parseMarkdown(inCell);
    expect(spanViolations(inCell, cellDocument, cellDocument.span)).toEqual([]);
    const tableNode = cellDocument.children[0] as TableNode;
    const firstCell = tableNode.header.cells[0] as TableCellNode;
    const kept: TableNode = {
      ...tableNode,
      header: {
        ...tableNode.header,
        cells: [
          {
            ...firstCell,
            children: [{ type: 'inlineCode', value: 'x\\|y', span: { start: 2, end: 8 } }],
          },
        ],
      },
    };
    expect(check(inCell, [kept])).toEqual([
      'inlineCode@2-8: value differs from its slice with "\\|" decoded (GFM table cell)',
    ]);

    const outside = '`x\\|y`';
    expect(
      check(outside, [
        para(0, 6, [{ type: 'inlineCode', value: 'x\\|y', span: { start: 0, end: 6 } }]),
      ]),
    ).toEqual([]);
    expect(
      check(outside, [
        para(0, 6, [{ type: 'inlineCode', value: 'x|y', span: { start: 0, end: 6 } }]),
      ]),
    ).toEqual(['inlineCode@0-6: value differs from its slice']);
  });
});
