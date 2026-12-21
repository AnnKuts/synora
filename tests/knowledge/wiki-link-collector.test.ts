import { describe, expect, it } from 'vitest';
import { extractWikiLinks } from '../../src/knowledge/wiki-links.js';
import type { WikiLinkOccurrence } from '../../src/knowledge/types.js';
import type {
  BlockNode,
  DocumentNode,
  EscapeNode,
  InlineNode,
  TableCellNode,
  TableRowNode,
  TextNode,
  WikiLinkNode,
} from '../../src/markdown/ast.js';

const SOURCE = 'N.md';

function at(source: string, fragment: string, from = 0): number {
  const start = source.indexOf(fragment, from);
  if (start === -1) throw new Error(`fixture does not contain ${fragment}`);
  return start;
}

function text(source: string, value: string, from = 0): TextNode {
  const start = at(source, value, from);
  return { type: 'text', value, span: { start, end: start + value.length } };
}

function escape(source: string, char: string, from = 0): EscapeNode {
  const start = at(source, `\\${char}`, from);
  return { type: 'escape', value: char, span: { start, end: start + 2 } };
}

function sourcePieces(source: string, start: number, end: number): (TextNode | EscapeNode)[] {
  const nodes: (TextNode | EscapeNode)[] = [];
  let textStart = start;
  for (let index = start; index < end; index++) {
    if (source[index] === '\\' && index + 1 < end) {
      if (index > textStart) {
        nodes.push({
          type: 'text',
          value: source.slice(textStart, index),
          span: { start: textStart, end: index },
        });
      }
      nodes.push({
        type: 'escape',
        value: source[index + 1] as string,
        span: { start: index, end: index + 2 },
      });
      index += 1;
      textStart = index + 1;
    }
  }
  if (end > textStart) {
    nodes.push({
      type: 'text',
      value: source.slice(textStart, end),
      span: { start: textStart, end },
    });
  }
  return nodes;
}

function wiki(source: string, raw: string, from = 0): WikiLinkNode {
  const start = at(source, raw, from);
  const end = start + raw.length;
  return {
    type: 'wikiLink',
    span: { start, end },
    children: sourcePieces(source, start + 2, end - 2),
  };
}

function paragraph(source: string, children: InlineNode[]): BlockNode {
  return { type: 'paragraph', span: { start: 0, end: source.length }, children };
}

function document(source: string, children: BlockNode[]): DocumentNode {
  return { type: 'document', span: { start: 0, end: source.length }, children };
}

function cell(
  source: string,
  content: string,
  from: number,
  children: InlineNode[],
): TableCellNode {
  const start = at(source, content, from);
  return { type: 'tableCell', span: { start, end: start + content.length }, children };
}

function row(start: number, end: number, cells: TableCellNode[]): TableRowNode {
  return { type: 'tableRow', span: { start, end }, cells };
}

interface Parts {
  target: string;
  heading?: string;
  label?: string;
  from?: number;
}

function occurrence(content: string, raw: string, parts: Parts, offset = 0): WikiLinkOccurrence {
  const start = at(content, raw, (parts.from ?? 0) + offset);
  return {
    source: SOURCE,
    raw,
    target: parts.target,
    heading: parts.heading ?? null,
    label: parts.label ?? null,
    span: { start, end: start + raw.length },
  };
}

function collect(
  source: string,
  children: BlockNode[],
  bodyStart = 0,
  prefix = '',
): WikiLinkOccurrence[] {
  return extractWikiLinks(document(source, children), prefix + source, bodyStart, SOURCE);
}

describe('wiki-link collector — wikiLink nodes split by the knowledge splitter (D-074 Q-2)', () => {
  it('splits target, heading and label of a wikiLink node and adds bodyStart to its span', () => {
    const body = 'See [[Graph#Intro|graph]] now';
    const prefix = '---\nx: 1\n---\n';
    const found = collect(
      body,
      [
        paragraph(body, [
          text(body, 'See '),
          wiki(body, '[[Graph#Intro|graph]]'),
          text(body, ' now'),
        ]),
      ],
      prefix.length,
      prefix,
    );

    expect(found).toEqual([
      occurrence(prefix + body, '[[Graph#Intro|graph]]', {
        target: 'Graph',
        heading: 'Intro',
        label: 'graph',
      }),
    ]);
  });

  it('keeps an escaped "|" in the target outside tables and drops a node with an empty target', () => {
    const body = '[[A\\|B]] [[#h]] [[|x]] [[\\|x]]';
    const found = collect(body, [
      paragraph(body, [
        wiki(body, '[[A\\|B]]'),
        text(body, ' ', 8),
        wiki(body, '[[#h]]'),
        text(body, ' ', 15),
        wiki(body, '[[|x]]'),
        text(body, ' ', 22),
        wiki(body, '[[\\|x]]'),
      ]),
    ]);

    expect(found).toEqual([
      occurrence(body, '[[A\\|B]]', { target: 'A|B' }),
      occurrence(body, '[[\\|x]]', { target: '|x' }),
    ]);
  });

  it('keeps every occurrence of a repeated node in order', () => {
    const body = '[[A]] [[A]]';
    const found = collect(body, [
      paragraph(body, [wiki(body, '[[A]]'), text(body, ' '), wiki(body, '[[A]]', 6)]),
    ]);

    expect(found).toEqual([
      occurrence(body, '[[A]]', { target: 'A' }),
      occurrence(body, '[[A]]', { target: 'A', from: 6 }),
    ]);
  });
});

describe('wiki-link collector — Q-4 label separator in table cells (D-073, D-079)', () => {
  function table(body: string, cells: TableCellNode[]): BlockNode {
    return {
      type: 'table',
      align: [null],
      span: { start: 0, end: body.length },
      delimiterSpan: { start: at(body, '|---|'), end: at(body, '|---|') + 5 },
      header: row(0, at(body, '\n'), [cells[0] as TableCellNode]),
      rows: cells.slice(1).map((one) => row(one.span.start - 2, one.span.end + 2, [one])),
    };
  }

  it('treats an escaped "|" in a wikiLink node inside a cell as the label separator', () => {
    const body =
      '| h |\n|---|\n| [[Graph\\|graph]] |\n| [[A\\|B|C]] |\n| [[A#h\\|l]] |\n| [[\\|x]] |';
    const contents = ['h', '[[Graph\\|graph]]', '[[A\\|B|C]]', '[[A#h\\|l]]', '[[\\|x]]'];
    const cells = contents.map((content) =>
      cell(body, content, 0, content === 'h' ? [text(body, 'h')] : [wiki(body, content)]),
    );

    expect(collect(body, [table(body, cells)])).toEqual([
      occurrence(body, '[[Graph\\|graph]]', { target: 'Graph', label: 'graph' }),
      occurrence(body, '[[A\\|B|C]]', { target: 'A', label: 'B|C' }),
      occurrence(body, '[[A#h\\|l]]', { target: 'A', heading: 'h', label: 'l' }),
    ]);
  });

  it('keeps the existing grammar for the same links outside a table', () => {
    const body = '[[Graph\\|graph]] [[A\\|B|C]] [[A#h\\|l]]';
    const found = collect(body, [
      paragraph(body, [
        wiki(body, '[[Graph\\|graph]]'),
        text(body, ' ', 16),
        wiki(body, '[[A\\|B|C]]'),
        text(body, ' ', 27),
        wiki(body, '[[A#h\\|l]]'),
      ]),
    ]);

    expect(found).toEqual([
      occurrence(body, '[[Graph\\|graph]]', { target: 'Graph|graph' }),
      occurrence(body, '[[A\\|B|C]]', { target: 'A|B', label: 'C' }),
      occurrence(body, '[[A#h\\|l]]', { target: 'A', heading: 'h|l' }),
    ]);
  });

  it('applies the cell rule to wikiLink nodes nested in formatting inside a cell and ignores wiki-like text runs in a cell', () => {
    const body = '| h |\n|---|\n| [[R\\|run]] |\n| [[T\\|label]] |\n| **[[U\\|v]]** |';
    const first = at(body, '[[R');
    const runCell = cell(body, '[[R\\|run]]', 0, [
      { type: 'text', value: '[[R', span: { start: first, end: first + 3 } },
      escape(body, '|', first),
      text(body, 'run]]', first),
    ]);
    const nodeCell = cell(body, '[[T\\|label]]', 0, [wiki(body, '[[T\\|label]]')]);
    const strongCell = cell(body, '**[[U\\|v]]**', 0, [
      {
        type: 'strong',
        span: { start: at(body, '**[[U'), end: at(body, '**[[U') + 12 },
        children: [wiki(body, '[[U\\|v]]')],
      },
    ]);

    expect(
      collect(body, [
        table(body, [cell(body, 'h', 0, [text(body, 'h')]), runCell, nodeCell, strongCell]),
      ]),
    ).toEqual([
      occurrence(body, '[[T\\|label]]', { target: 'T', label: 'label' }),
      occurrence(body, '[[U\\|v]]', { target: 'U', label: 'v' }),
    ]);
  });
});

describe('wiki-link collector — visits every contract node (contract «Wiki-link collection»)', () => {
  it('visits table header and body cells row by row and cell by cell, excess cells included', () => {
    const body = '| [[H1]] | [[H2]] |\n|---|---|\n| [[A]] | [[B]] | [[X]] |\n| [[C]] |';
    const header = row(0, 19, [
      cell(body, '[[H1]]', 0, [wiki(body, '[[H1]]')]),
      cell(body, '[[H2]]', 0, [wiki(body, '[[H2]]')]),
    ]);
    const firstRow = row(at(body, '| [[A]]'), at(body, '\n| [[C]]'), [
      cell(body, '[[A]]', 0, [wiki(body, '[[A]]')]),
      cell(body, '[[B]]', 0, [wiki(body, '[[B]]')]),
      cell(body, '[[X]]', 0, [wiki(body, '[[X]]')]),
    ]);
    const secondRow = row(at(body, '| [[C]]'), body.length, [
      cell(body, '[[C]]', 0, [wiki(body, '[[C]]')]),
    ]);
    const table: BlockNode = {
      type: 'table',
      align: [null, null],
      span: { start: 0, end: body.length },
      delimiterSpan: { start: 20, end: 29 },
      header,
      rows: [firstRow, secondRow],
    };

    expect(collect(body, [table]).map((link) => link.target)).toEqual([
      'H1',
      'H2',
      'A',
      'B',
      'X',
      'C',
    ]);
  });

  it('keeps collecting blocks after a table: every occurrence before, inside and after it, in document order', () => {
    const body = '[[P]]\n\n| [[H]] |\n|---|\n| [[R]] |\n\n[[After]] [[After]]\n\n> [[Q]]';
    const before = paragraph(body, [wiki(body, '[[P]]')]);
    const tableStart = at(body, '| [[H]]');
    const tableEnd = at(body, '\n\n[[After]]');
    const table: BlockNode = {
      type: 'table',
      align: [null],
      span: { start: tableStart, end: tableEnd },
      delimiterSpan: { start: at(body, '|---|'), end: at(body, '|---|') + 5 },
      header: row(tableStart, at(body, '\n|---|'), [cell(body, '[[H]]', 0, [wiki(body, '[[H]]')])]),
      rows: [row(at(body, '| [[R]]'), tableEnd, [cell(body, '[[R]]', 0, [wiki(body, '[[R]]')])])],
    };
    const afterStart = at(body, '[[After]]');
    const after: BlockNode = {
      type: 'paragraph',
      span: { start: afterStart, end: afterStart + 19 },
      children: [
        wiki(body, '[[After]]'),
        text(body, ' ', afterStart + 9),
        wiki(body, '[[After]]', afterStart + 9),
      ],
    };
    const quote: BlockNode = {
      type: 'blockQuote',
      span: { start: at(body, '> [[Q]]'), end: body.length },
      children: [paragraph(body, [wiki(body, '[[Q]]')])],
    };

    expect(collect(body, [before, table, after, quote])).toEqual([
      occurrence(body, '[[P]]', { target: 'P' }),
      occurrence(body, '[[H]]', { target: 'H' }),
      occurrence(body, '[[R]]', { target: 'R' }),
      occurrence(body, '[[After]]', { target: 'After' }),
      occurrence(body, '[[After]]', { target: 'After', from: afterStart + 9 }),
      occurrence(body, '[[Q]]', { target: 'Q' }),
    ]);
  });

  it('keeps the existing grammar in a callout title outside tables: [[A\\|B]] has target "A|B" and no label', () => {
    const body = '> [!note] [[A\\|B]]\n> body';
    const title = wiki(body, '[[A\\|B]]');
    const callout: BlockNode = {
      type: 'callout',
      calloutType: 'note',
      fold: null,
      title: [title],
      titleSpan: title.span,
      span: { start: 0, end: body.length },
      children: [
        {
          type: 'paragraph',
          span: { start: at(body, 'body'), end: body.length },
          children: [text(body, 'body')],
        },
      ],
    };

    expect(collect(body, [callout])).toEqual([occurrence(body, '[[A\\|B]]', { target: 'A|B' })]);
  });

  it('visits a callout title before its body and accepts a callout without a title', () => {
    const body = '> [!note] [[T]]\n> [[B]]\n\n> [!tip]\n> [[C]]';
    const titled: BlockNode = {
      type: 'callout',
      calloutType: 'note',
      fold: null,
      title: [wiki(body, '[[T]]')],
      titleSpan: { start: at(body, '[[T]]'), end: at(body, '[[T]]') + 5 },
      span: { start: 0, end: 23 },
      children: [
        { type: 'paragraph', span: { start: 18, end: 23 }, children: [wiki(body, '[[B]]')] },
      ],
    };
    const untitled: BlockNode = {
      type: 'callout',
      calloutType: 'tip',
      fold: null,
      title: null,
      titleSpan: null,
      span: { start: 25, end: body.length },
      children: [
        { type: 'paragraph', span: { start: 36, end: 41 }, children: [wiki(body, '[[C]]')] },
      ],
    };

    expect(collect(body, [titled, untitled]).map((link) => link.target)).toEqual(['T', 'B', 'C']);
  });

  it('visits image alt, link text and nested formatting children', () => {
    const body = '![[[I]]](i.png) [[[L]]](u) ==~~*[[F]]*~~== __[[S]]__';
    const image: InlineNode = {
      type: 'image',
      destination: 'i.png',
      title: null,
      span: { start: 0, end: 15 },
      children: [wiki(body, '[[I]]')],
    };
    const link: InlineNode = {
      type: 'link',
      destination: 'u',
      title: null,
      span: { start: 16, end: 26 },
      children: [wiki(body, '[[L]]')],
    };
    const fStart = at(body, '==');
    const nested: InlineNode = {
      type: 'highlight',
      span: { start: fStart, end: fStart + 15 },
      children: [
        {
          type: 'strikethrough',
          span: { start: fStart + 2, end: fStart + 13 },
          children: [
            {
              type: 'emphasis',
              span: { start: fStart + 4, end: fStart + 11 },
              children: [wiki(body, '[[F]]')],
            },
          ],
        },
      ],
    };
    const strong: InlineNode = {
      type: 'strong',
      span: { start: at(body, '__'), end: body.length },
      children: [wiki(body, '[[S]]')],
    };

    expect(
      collect(body, [
        paragraph(body, [
          image,
          text(body, ' ', 15),
          link,
          text(body, ' ', 26),
          nested,
          text(body, ' ', fStart + 15),
          strong,
        ]),
      ]),
    ).toEqual([
      occurrence(body, '[[I]]', { target: 'I' }),
      occurrence(body, '[[L]]', { target: 'L' }),
      occurrence(body, '[[F]]', { target: 'F' }),
      occurrence(body, '[[S]]', { target: 'S' }),
    ]);
  });

  it('takes wiki links only from wikiLink nodes: wiki-like text and escape runs yield no occurrence anywhere (D-074 Q-2)', () => {
    const body = '# [[H]]\n\n[[P\\|x]] ![[[I]]](i) [[[L]]](u) *[[E]]*\n\n| [[C]] |\n|---|';
    const imageStart = at(body, '![');
    const linkStart = at(body, '[[[L');
    const emphasisStart = at(body, '*[[E');
    const pStart = at(body, '[[P');
    const heading: BlockNode = {
      type: 'heading',
      level: 1,
      span: { start: 0, end: 7 },
      children: [text(body, '[[H]]')],
    };
    const paragraphNode: BlockNode = {
      type: 'paragraph',
      span: { start: pStart, end: emphasisStart + 7 },
      children: [
        { type: 'text', value: '[[P', span: { start: pStart, end: pStart + 3 } },
        escape(body, '|', pStart),
        text(body, 'x]] ', pStart),
        {
          type: 'image',
          destination: 'i',
          title: null,
          span: { start: imageStart, end: imageStart + 11 },
          children: [text(body, '[[I]]')],
        },
        text(body, ' ', imageStart + 11),
        {
          type: 'link',
          destination: 'u',
          title: null,
          span: { start: linkStart, end: linkStart + 10 },
          children: [text(body, '[[L]]')],
        },
        text(body, ' ', linkStart + 10),
        {
          type: 'emphasis',
          span: { start: emphasisStart, end: emphasisStart + 7 },
          children: [text(body, '[[E]]')],
        },
      ],
    };
    const tableStart = at(body, '| [[C]]');
    const tableNode: BlockNode = {
      type: 'table',
      align: [null],
      span: { start: tableStart, end: body.length },
      delimiterSpan: { start: at(body, '|---|'), end: body.length },
      header: row(tableStart, at(body, '\n|---|'), [cell(body, '[[C]]', 0, [text(body, '[[C]]')])]),
      rows: [],
    };

    expect(collect(body, [heading, paragraphNode, tableNode])).toEqual([]);
  });

  it('never joins a text run across a formatting, wikiLink, hard break or comment boundary', () => {
    const body = '[[A *B]]* [[C  \nD]] [[E%%x%%F]]';
    const strongStart = at(body, '*B');
    const found = collect(body, [
      paragraph(body, [
        text(body, '[[A '),
        {
          type: 'emphasis',
          span: { start: strongStart, end: strongStart + 6 },
          children: [text(body, 'B]]')],
        },
        text(body, ' [[C'),
        { type: 'hardBreak', span: { start: at(body, '  \n'), end: at(body, '  \n') + 3 } },
        text(body, 'D]] [[E'),
        {
          type: 'comment',
          value: 'x',
          span: { start: at(body, '%%x%%'), end: at(body, '%%x%%') + 5 },
        },
        text(body, 'F]]'),
      ]),
    ]);

    expect(found).toEqual([]);
  });

  it('skips comments, comment blocks, code and HTML, including wiki-like text in their values', () => {
    const body =
      '%% [[A]] %%\n\n`[[B]]` <a title="[[C]]"> %%[[D]]%%\n\n```\n[[E]]\n```\n\n<div>[[F]]</div>';
    const found = collect(body, [
      { type: 'commentBlock', value: ' [[A]] ', span: { start: 0, end: 11 } },
      {
        type: 'paragraph',
        span: { start: 13, end: 49 },
        children: [
          { type: 'inlineCode', value: '[[B]]', span: { start: 13, end: 20 } },
          text(body, ' ', 20),
          { type: 'htmlInline', value: '<a title="[[C]]">', span: { start: 21, end: 38 } },
          text(body, ' ', 38),
          { type: 'comment', value: '[[D]]', span: { start: 39, end: 48 } },
        ],
      },
      {
        type: 'codeBlock',
        fenced: true,
        value: '[[E]]\n',
        info: '',
        language: null,
        span: { start: 50, end: 63 },
      },
      { type: 'htmlBlock', value: '<div>[[F]]</div>', span: { start: 65, end: body.length } },
      { type: 'thematicBreak', span: { start: 0, end: 1 } },
    ]);

    expect(found).toEqual([]);
  });

  it('visits headings, quotes, nested lists and task items in document order', () => {
    const body = '# [[H]]\n> [[Q]]\n- [ ] [[T]]\n  - [[N]]';
    const item = (start: number, end: number, children: BlockNode[], task: boolean) => ({
      type: 'listItem' as const,
      task: task ? { checked: false, span: { start: start + 2, end: start + 5 } } : null,
      span: { start, end },
      children,
    });
    const nested: BlockNode = {
      type: 'list',
      ordered: false,
      start: null,
      tight: true,
      span: { start: at(body, '  - ') + 2, end: body.length },
      children: [
        item(at(body, '- [[N]]'), body.length, [paragraph(body, [wiki(body, '[[N]]')])], false),
      ],
    };
    const found = collect(body, [
      { type: 'heading', level: 1, span: { start: 0, end: 7 }, children: [wiki(body, '[[H]]')] },
      {
        type: 'blockQuote',
        span: { start: 8, end: 15 },
        children: [paragraph(body, [wiki(body, '[[Q]]')])],
      },
      {
        type: 'list',
        ordered: false,
        start: null,
        tight: true,
        span: { start: 16, end: body.length },
        children: [item(16, body.length, [paragraph(body, [wiki(body, '[[T]]')]), nested], true)],
      },
    ]);

    expect(found.map((link) => link.target)).toEqual(['H', 'Q', 'T', 'N']);
  });

  it('walks 20,000 nested formatting nodes and quotes without recursion', () => {
    const depth = 20_000;
    const body = `${'*'.repeat(depth)}[[Deep]]${'*'.repeat(depth)}`;
    let inline: InlineNode = wiki(body, '[[Deep]]');
    for (let level = depth - 1; level >= 0; level--) {
      inline = {
        type: 'emphasis',
        span: { start: level, end: body.length - level },
        children: [inline],
      };
    }
    let block: BlockNode = paragraph(body, [inline]);
    for (let level = 0; level < depth; level++) {
      block = { type: 'blockQuote', span: { start: 0, end: body.length }, children: [block] };
    }

    expect(collect(body, [block])).toEqual([occurrence(body, '[[Deep]]', { target: 'Deep' })]);
  });
});
