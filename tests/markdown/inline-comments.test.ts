import { describe, expect, it } from 'vitest';
import type { BlockNode, DocumentNode, InlineNode } from '../../src/markdown/ast.js';
import { parseMarkdown } from '../../src/markdown/markdown-parser.js';
import { expectWellFormedSpans } from './support/spans.js';

function at(source: string, needle: string, from = 0): number {
  const start = source.indexOf(needle, from);
  if (start === -1) throw new Error(`${JSON.stringify(needle)} not in ${JSON.stringify(source)}`);
  return start;
}

function text(source: string, value: string, from = 0): InlineNode {
  const start = at(source, value, from);
  return { type: 'text', value, span: { start, end: start + value.length } };
}

function comment(source: string, raw: string, from = 0): InlineNode {
  const start = at(source, raw, from);
  return { type: 'comment', value: raw.slice(2, -2), span: { start, end: start + raw.length } };
}

function soft(source: string, from: number, ending = '\n'): InlineNode {
  const start = at(source, ending, from);
  return { type: 'softBreak', span: { start, end: start + ending.length } };
}

function parsed(source: string): DocumentNode {
  const document = parseMarkdown(source);
  expectWellFormedSpans(source, document, document.span);
  return document;
}

function paragraph(source: string): InlineNode[] {
  const [block] = parsed(source).children;
  if (block?.type !== 'paragraph') throw new Error(`no paragraph in ${JSON.stringify(source)}`);
  return block.children;
}

describe('MD-03.1 inline %% comments: exact spans and values (contract «Comments», D-073 Q-1)', () => {
  it('a closed comment in a paragraph is one comment node; its value is the slice between the delimiters', () => {
    const source = 'a %%x [[A]]%% b';
    expect(paragraph(source)).toEqual([
      text(source, 'a '),
      comment(source, '%%x [[A]]%%'),
      text(source, ' b'),
    ]);
  });

  it('crosses soft breaks and a hard-break position; the value keeps the raw line endings', () => {
    const lf = 'a %%x\ny%% b';
    expect(paragraph(lf)).toEqual([text(lf, 'a '), comment(lf, '%%x\ny%%'), text(lf, ' b')]);
    const crlf = 'a %%x  \r\ny%% b';
    expect(paragraph(crlf)).toEqual([
      text(crlf, 'a '),
      comment(crlf, '%%x  \r\ny%%'),
      text(crlf, ' b'),
    ]);
    const cr = 'a %%x\ry%%';
    expect(paragraph(cr)).toEqual([text(cr, 'a '), comment(cr, '%%x\ry%%')]);
  });

  it('inside a container the value keeps the container prefixes of the inner lines (D-095 item 7)', () => {
    const source = '> a %%x\n> y%% b';
    const [quote] = parsed(source).children;
    expect(quote).toEqual({
      type: 'blockQuote',
      span: { start: 0, end: source.length },
      children: [
        {
          type: 'paragraph',
          span: { start: 2, end: source.length },
          children: [text(source, 'a '), comment(source, '%%x\n> y%%'), text(source, ' b')],
        },
      ],
    });
  });

  it('pairs left to right: %%%% is an empty comment, %%a%%%%b%% two comments, %%a%% %%b an unmatched opener', () => {
    const empty = '%%%%';
    expect(paragraph(empty)).toEqual([comment(empty, '%%%%')]);
    const two = '%%a%%%%b%%';
    expect(paragraph(two)).toEqual([comment(two, '%%a%%'), comment(two, '%%b%%')]);
    const open = '%%a%% %%b';
    expect(paragraph(open)).toEqual([comment(open, '%%a%%'), text(open, ' %%b')]);
  });

  it('an unmatched or lone %% stays text (Q-1b): %%%, %%a, 50% and a single %', () => {
    for (const source of ['%%%', '%%a b', '50% x', 'a % b %']) {
      expect(paragraph(source)).toEqual([text(source, source)]);
    }
  });

  it('\\% is a literal escape: \\%%a%% opens nothing; inside a comment the backslash is part of the value', () => {
    const escaped = '\\%%a%%';
    expect(paragraph(escaped)).toEqual([
      { type: 'escape', value: '%', span: { start: 0, end: 2 } },
      text(escaped, '%a%%'),
    ]);
    const inside = '%%a\\%%b';
    expect(paragraph(inside)).toEqual([comment(inside, '%%a\\%%'), text(inside, 'b')]);
  });

  it('closes in a heading, an image alt and link text', () => {
    const heading = '# t %%x%%';
    expect(parsed(heading).children).toEqual([
      {
        type: 'heading',
        level: 1,
        span: { start: 0, end: heading.length },
        children: [text(heading, 't '), comment(heading, '%%x%%')],
      },
    ]);
    const link = '[a %%x%% b](u) ![c %%y%%](v)';
    expect(paragraph(link)).toEqual([
      {
        type: 'link',
        destination: 'u',
        title: null,
        span: { start: 0, end: 14 },
        children: [text(link, 'a '), comment(link, '%%x%%'), text(link, ' b')],
      },
      text(link, ' ', 14),
      {
        type: 'image',
        destination: 'v',
        title: null,
        span: { start: 15, end: link.length },
        children: [text(link, 'c '), comment(link, '%%y%%')],
      },
    ]);
  });
});

describe('MD-03.2 inline interactions: first opener wins among escape, code span, comment and raw HTML (contract «Precedence» 2–3)', () => {
  it('a code span opened first hides %%; a comment opened first hides backticks', () => {
    const code = '`a %%b` c%%';
    expect(paragraph(code)).toEqual([
      { type: 'inlineCode', value: 'a %%b', span: { start: 0, end: 7 } },
      text(code, ' c%%'),
    ]);
    const hidden = '%% `a %% b`';
    expect(paragraph(hidden)).toEqual([comment(hidden, '%% `a %%'), text(hidden, ' b`')]);
  });

  it('alternating %% and backticks pair by the first opener', () => {
    const source = '%%`%% ` [[B]] ` x';
    expect(paragraph(source)).toEqual([
      comment(source, '%%`%%'),
      text(source, ' '),
      { type: 'inlineCode', value: '[[B]]', span: { start: 6, end: 15 } },
      text(source, ' x'),
    ]);
  });

  it('raw HTML opened first hides %%; a comment opened first hides an HTML opener', () => {
    const html = '<a title="%%">x%%';
    expect(paragraph(html)).toEqual([
      { type: 'htmlInline', value: '<a title="%%">', span: { start: 0, end: 14 } },
      text(html, 'x%%'),
    ]);
    const hidden = '%%<a title="%%">';
    expect(paragraph(hidden)).toEqual([comment(hidden, '%%<a title="%%'), text(hidden, '">')]);
  });

  it('wiki links: a comment opener inside [[…]] wins over the run; wiki-like text inside a comment is hidden', () => {
    const inner = '[[A%%x%%B]] [[C %% D]]';
    expect(paragraph(inner)).toEqual([
      text(inner, '[[A'),
      comment(inner, '%%x%%'),
      text(inner, 'B]] '),
      {
        type: 'wikiLink',
        span: { start: 12, end: inner.length },
        children: [{ type: 'text', value: 'C %% D', span: { start: 14, end: 20 } }],
      },
    ]);
    const plain = '[[A]]%%[[B]]%%[[C]]';
    expect(paragraph(plain)).toEqual([
      {
        type: 'wikiLink',
        span: { start: 0, end: 5 },
        children: [{ type: 'text', value: 'A', span: { start: 2, end: 3 } }],
      },
      comment(plain, '%%[[B]]%%'),
      {
        type: 'wikiLink',
        span: { start: 14, end: 19 },
        children: [{ type: 'text', value: 'C', span: { start: 16, end: 17 } }],
      },
    ]);
    const hidden = '%%[[A%%]]';
    expect(paragraph(hidden)).toEqual([comment(hidden, '%%[[A%%'), text(hidden, ']]')]);
    const unclosed = '[[A %% B]]';
    expect(paragraph(unclosed)).toEqual([
      {
        type: 'wikiLink',
        span: { start: 0, end: 10 },
        children: [{ type: 'text', value: 'A %% B', span: { start: 2, end: 8 } }],
      },
    ]);
  });

  it('formatting never pairs across a comment but may enclose it', () => {
    const across = '*a %%b*%% c';
    expect(paragraph(across)).toEqual([
      text(across, '*a '),
      comment(across, '%%b*%%'),
      text(across, ' c'),
    ]);
    const enclosing = '**a %%x%% b**';
    expect(paragraph(enclosing)).toEqual([
      {
        type: 'strong',
        span: { start: 0, end: enclosing.length },
        children: [text(enclosing, 'a '), comment(enclosing, '%%x%%'), text(enclosing, ' b')],
      },
    ]);
  });

  it('a comment hiding ] or ( prevents a link; a link destination parsed first is not a comment', () => {
    const hidesBracket = '[a %%](u)%%';
    expect(paragraph(hidesBracket)).toEqual([
      text(hidesBracket, '[a '),
      comment(hidesBracket, '%%](u)%%'),
    ]);
    const destination = '[a](%%x%%)';
    expect(paragraph(destination)).toEqual([
      {
        type: 'link',
        destination: '%%x%%',
        title: null,
        span: { start: 0, end: destination.length },
        children: [text(destination, 'a')],
      },
    ]);
  });

  it('pairs only inside one table cell; a %% pair split by a cell pipe stays text', () => {
    const source = '| %%a%% | b %% |\n| - | - |\n| %%c | d%% |';
    const [table] = parsed(source).children as [BlockNode];
    if (table.type !== 'table') throw new Error('expected a table');
    expect(table.header.cells.map((cell) => cell.children)).toEqual([
      [comment(source, '%%a%%')],
      [text(source, 'b %%')],
    ]);
    expect(table.rows[0]?.cells.map((cell) => cell.children)).toEqual([
      [text(source, '%%c')],
      [text(source, 'd%%')],
    ]);
  });

  it('a %% on a callout title line pairs only within the title (D-084); one opened there is not closed in the body', () => {
    const closed = '> [!note] %%t%% x';
    const [callout] = parsed(closed).children;
    expect(callout).toEqual({
      type: 'callout',
      calloutType: 'note',
      fold: null,
      title: [comment(closed, '%%t%%'), text(closed, ' x')],
      titleSpan: { start: 10, end: closed.length },
      span: { start: 0, end: closed.length },
      children: [],
    });
    const open = '> [!note] %%t\n> u%%';
    const [second] = parsed(open).children;
    expect(second).toEqual({
      type: 'callout',
      calloutType: 'note',
      fold: null,
      title: [text(open, '%%t')],
      titleSpan: { start: 10, end: 13 },
      span: { start: 0, end: open.length },
      children: [
        {
          type: 'paragraph',
          span: { start: 16, end: open.length },
          children: [text(open, 'u%%')],
        },
      ],
    });
  });

  it('a lazy continuation line is part of the inline content, so an inline comment may close there', () => {
    const source = '> a %%x\ny%% b';
    const [quote] = parsed(source).children;
    expect(quote).toEqual({
      type: 'blockQuote',
      span: { start: 0, end: source.length },
      children: [
        {
          type: 'paragraph',
          span: { start: 2, end: source.length },
          children: [text(source, 'a '), comment(source, '%%x\ny%%'), text(source, ' b')],
        },
      ],
    });
  });

  it('soft breaks around a comment stay soft breaks', () => {
    const source = 'a\n%%x%%\nb';
    expect(paragraph(source)).toEqual([
      text(source, 'a'),
      soft(source, 0),
      comment(source, '%%x%%'),
      soft(source, 5),
      text(source, 'b', 7),
    ]);
  });
});
