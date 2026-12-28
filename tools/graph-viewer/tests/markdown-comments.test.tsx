import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LinkInfo } from '../../../src/index.js';
import type {
  BlockNode,
  DocumentNode,
  InlineNode,
  ListItemNode,
  SourceSpan,
  TableRowNode,
} from '../../../src/markdown/ast.js';
import { MarkdownView } from '../src/components/MarkdownView.js';

const override = vi.hoisted(() => ({ document: null as DocumentNode | null }));

vi.mock('../../../src/markdown/markdown-parser.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../src/markdown/markdown-parser.js')>();
  return {
    parseMarkdown: (text: string) => override.document ?? actual.parseMarkdown(text),
  };
});

afterEach(() => {
  override.document = null;
});

function render(source: string, children: BlockNode[], links?: LinkInfo[]): string {
  override.document = { type: 'document', span: { start: 0, end: source.length }, children };
  return renderToStaticMarkup(<MarkdownView text={source} source="N.md" links={links} />);
}

class Tree {
  private cursor = 0;

  constructor(readonly source: string) {}

  span(fragment: string): SourceSpan {
    const start = this.source.indexOf(fragment, this.cursor);
    if (start === -1) throw new Error(`fragment not found: ${fragment}`);
    this.cursor = start + fragment.length;
    return { start, end: this.cursor };
  }

  text(value: string): InlineNode {
    return { type: 'text', value, span: this.span(value) };
  }

  comment(raw: string): InlineNode {
    return { type: 'comment', value: raw.slice(2, -2), span: this.span(raw) };
  }

  softBreak(): InlineNode {
    return { type: 'softBreak', span: this.span('\n') };
  }

  hardBreak(): InlineNode {
    return { type: 'hardBreak', span: this.span('\\\n') };
  }

  wikiLink(raw: string): InlineNode {
    const span = this.span(raw);
    return {
      type: 'wikiLink',
      span,
      children: [
        {
          type: 'text',
          value: raw.slice(2, -2),
          span: { start: span.start + 2, end: span.end - 2 },
        },
      ],
    };
  }

  commentBlock(raw: string): BlockNode {
    return { type: 'commentBlock', value: raw.slice(2, -2), span: this.span(raw) };
  }
}

function cover(children: readonly { span: SourceSpan }[]): SourceSpan {
  return { start: children[0]?.span.start ?? 0, end: children.at(-1)?.span.end ?? 0 };
}

function paragraph(children: InlineNode[]): BlockNode {
  return { type: 'paragraph', span: cover(children), children };
}

function item(children: BlockNode[]): ListItemNode {
  return { type: 'listItem', task: null, span: cover(children), children };
}

function row(cells: InlineNode[][]): TableRowNode {
  return {
    type: 'tableRow',
    span: cover(cells.flat()),
    cells: cells.map((children) => ({ type: 'tableCell', span: cover(children), children })),
  };
}

const resolved = (raw: string, target: string): LinkInfo => ({
  text: raw,
  source: 'N.md',
  status: 'resolved',
  target,
});

const BUTTON_A = '<button type="button" class="wiki-link" title="A.md">A</button>';

describe('MD-04a.7 comments are hidden in the preview (D-095)', () => {
  it('hides a top-level inline comment and keeps the status of the wiki link next to it', () => {
    const source = 'a %%c [[B]]%% b [[A]]';
    const t = new Tree(source);
    const html = render(
      source,
      [paragraph([t.text('a '), t.comment('%%c [[B]]%%'), t.text(' b '), t.wikiLink('[[A]]')])],
      [resolved('[[A]]', 'A.md')],
    );
    expect(html).toBe(`<div class="markdown"><p>a  b ${BUTTON_A}</p></div>`);
  });

  it('hides an inline comment inside formatting', () => {
    const source = '**x %%c%% y** %%d%%[[A]]';
    const t = new Tree(source);
    const strongSpan = { start: 0, end: source.indexOf('** ') + 2 };
    const children = [t.text('x '), t.comment('%%c%%'), t.text(' y')];
    t.span('**');
    const after = [t.text(' '), t.comment('%%d%%'), t.wikiLink('[[A]]')];
    const html = render(
      source,
      [paragraph([{ type: 'strong', span: strongSpan, children }, ...after])],
      [resolved('[[A]]', 'A.md')],
    );
    expect(html).toBe(`<div class="markdown"><p><strong>x  y</strong> ${BUTTON_A}</p></div>`);
  });

  it('leaves a comment out of image alt text', () => {
    const source = '![a %%c%% b](p.png)';
    const t = new Tree(source);
    const children = [t.text('a '), t.comment('%%c%%'), t.text(' b')];
    const image: InlineNode = {
      type: 'image',
      destination: 'p.png',
      title: null,
      span: { start: 0, end: source.length },
      children,
    };
    expect(render(source, [paragraph([image])])).toBe(
      '<div class="markdown"><p><img class="md-image" src="/vault/p.png" alt="a  b" loading="lazy"/></p></div>',
    );
  });

  it('keeps a table cell element with its remaining content, empty for a comment-only cell', () => {
    const source = '| a %%c%% | %%d%% |\n|---|---|\n| %%e%% [[A]] | f |';
    const t = new Tree(source);
    const header = row([[t.text('a '), t.comment('%%c%%')], [t.comment('%%d%%')]]);
    const delimiterSpan = t.span('|---|---|');
    const body = row([[t.comment('%%e%%'), t.text(' '), t.wikiLink('[[A]]')], [t.text('f')]]);
    const html = render(
      source,
      [
        {
          type: 'table',
          align: [null, null],
          delimiterSpan,
          header,
          rows: [body],
          span: { start: 0, end: source.length },
        },
      ],
      [resolved('[[A]]', 'A.md')],
    );
    expect(html).toBe(
      '<div class="markdown"><div class="md-table"><table><thead><tr><th>a </th><th></th></tr></thead>' +
        `<tbody><tr><td> ${BUTTON_A}</td><td>f</td></tr></tbody></table></div></div>`,
    );
  });

  it('hides a comment in a callout title and uses the type title when only comments and whitespace remain', () => {
    const titled = '> [!note] T %%c%%\n> body';
    const t = new Tree(titled);
    t.span('[!note] ');
    const title = [t.text('T '), t.comment('%%c%%')];
    const body = paragraph([t.text('body')]);
    expect(
      render(titled, [
        {
          type: 'callout',
          calloutType: 'note',
          fold: null,
          title,
          titleSpan: cover(title),
          span: { start: 0, end: titled.length },
          children: [body],
        },
      ]),
    ).toBe(
      '<div class="markdown"><div class="md-callout" data-callout="note"><p class="md-callout-title">T </p><p>body</p></div></div>',
    );

    const hidden = '> [!tip] %%c%% \t%%d%%\n> body';
    const h = new Tree(hidden);
    h.span('[!tip] ');
    const only = [h.comment('%%c%%'), h.text(' \t'), h.comment('%%d%%')];
    const rest = paragraph([h.text('body')]);
    expect(
      render(hidden, [
        {
          type: 'callout',
          calloutType: 'tip',
          fold: '+',
          title: only,
          titleSpan: cover(only),
          span: { start: 0, end: hidden.length },
          children: [rest],
        },
      ]),
    ).toBe(
      '<div class="markdown"><div class="md-callout" data-callout="tip"><p class="md-callout-title">Tip</p><p>body</p></div></div>',
    );
  });

  it('renders no element for a paragraph of only comments, whitespace and soft or hard breaks', () => {
    const source = 'a\n\n%%x%% %%y%%\n%%z%%\\\n%%w%%\n\nb';
    const t = new Tree(source);
    const first = paragraph([t.text('a')]);
    const hiddenParagraph = paragraph([
      t.comment('%%x%%'),
      t.text(' '),
      t.comment('%%y%%'),
      t.softBreak(),
      t.comment('%%z%%'),
      t.hardBreak(),
      t.comment('%%w%%'),
    ]);
    const last = paragraph([t.text('b')]);
    expect(render(source, [first, hiddenParagraph, last])).toBe(
      '<div class="markdown"><p>a</p><p>b</p></div>',
    );
  });

  it('keeps a heading element with its remaining content, empty for a comment-only heading', () => {
    const source = '# %%c%%\n## t %%d%%';
    const t = new Tree(source);
    const empty = [t.comment('%%c%%')];
    const kept = [t.text('t '), t.comment('%%d%%')];
    expect(
      render(source, [
        { type: 'heading', level: 1, span: { start: 0, end: 7 }, children: empty },
        { type: 'heading', level: 2, span: { start: 8, end: source.length }, children: kept },
      ]),
    ).toBe('<div class="markdown"><h1></h1><h2>t </h2></div>');
  });

  it('hides a top-level comment block', () => {
    const source = 'a\n\n%%\nx [[A]]\n%%\n\nb [[A]]';
    const t = new Tree(source);
    const first = paragraph([t.text('a')]);
    const block = t.commentBlock('%%\nx [[A]]\n%%');
    const last = paragraph([t.text('b '), t.wikiLink('[[A]]')]);
    expect(render(source, [first, block, last], [resolved('[[A]]', 'A.md')])).toBe(
      `<div class="markdown"><p>a</p><p>b ${BUTTON_A}</p></div>`,
    );
  });

  it('renders an empty list item for a list item of only comment blocks', () => {
    const source = '- %%\n  x\n  %%\n  %%y%%\n- z';
    const t = new Tree(source);
    const first = item([t.commentBlock('%%\n  x\n  %%'), t.commentBlock('%%y%%')]);
    const second = item([paragraph([t.text('z')])]);
    expect(
      render(source, [
        {
          type: 'list',
          ordered: false,
          start: null,
          tight: true,
          span: { start: 0, end: source.length },
          children: [first, second],
        },
      ]),
    ).toBe('<div class="markdown"><ul><li></li><li><p>z</p></li></ul></div>');
  });

  it('hides a comment block in a quote and in a callout body', () => {
    const quoted = '> %%\n> x\n> %%\n> q\n\n> %%y%%';
    const t = new Tree(quoted);
    const firstQuote: BlockNode = {
      type: 'blockQuote',
      span: { start: 0, end: quoted.indexOf('\n\n') },
      children: [t.commentBlock('%%\n> x\n> %%'), paragraph([t.text('q')])],
    };
    const secondQuote: BlockNode = {
      type: 'blockQuote',
      span: { start: quoted.lastIndexOf('>'), end: quoted.length },
      children: [t.commentBlock('%%y%%')],
    };
    expect(render(quoted, [firstQuote, secondQuote])).toBe(
      '<div class="markdown"><blockquote><p>q</p></blockquote><blockquote></blockquote></div>',
    );

    const callout = '> [!note] T\n> %%\n> x\n> %%';
    const c = new Tree(callout);
    c.span('[!note] ');
    const title = [c.text('T')];
    expect(
      render(callout, [
        {
          type: 'callout',
          calloutType: 'note',
          fold: null,
          title,
          titleSpan: cover(title),
          span: { start: 0, end: callout.length },
          children: [c.commentBlock('%%\n> x\n> %%')],
        },
      ]),
    ).toBe(
      '<div class="markdown"><div class="md-callout" data-callout="note"><p class="md-callout-title">T</p></div></div>',
    );
  });
});

describe('MD-04a-r review fixes: empty paragraph and nested comments (D-096 item 7)', () => {
  it('MD-04a-r.1 renders no element for a hand-built empty paragraph', () => {
    const source = 'a\n\nb';
    const t = new Tree(source);
    const first = paragraph([t.text('a')]);
    const last = paragraph([t.text('b')]);
    expect(render(source, [first, paragraph([]), last])).toBe(
      '<div class="markdown"><p>a</p><p>b</p></div>',
    );
    expect(render(source, [paragraph([])])).toBe('<div class="markdown"></div>');
  });

  it('MD-04a-r.2 hides a comment inside a Markdown link label and keeps the wiki link status', () => {
    const source = '[a %%c%% b [[A]]](u)';
    const t = new Tree(source);
    t.span('[');
    const label = [t.text('a '), t.comment('%%c%%'), t.text(' b '), t.wikiLink('[[A]]')];
    const link: InlineNode = {
      type: 'link',
      destination: 'u',
      title: null,
      span: { start: 0, end: source.length },
      children: label,
    };
    expect(render(source, [paragraph([link])], [resolved('[[A]]', 'A.md')])).toBe(
      `<div class="markdown"><p><span class="md-link" title="u">a  b ${BUTTON_A}</span></p></div>`,
    );
  });

  it('MD-04a-r.2 (MD-04b.1: no paragraph-table path) renders a table-shaped paragraph from its nodes and hides a comment that spans a pipe', () => {
    const source = '| a %%c | d%% e |\n|---|---|\n| [[A]] | g |';
    const t = new Tree(source);
    t.span('| ');
    const nodes: InlineNode[] = [t.text('a '), t.comment('%%c | d%%'), t.text(' e'), t.softBreak()];
    t.span('|---|---|');
    nodes.push(t.softBreak(), t.wikiLink('[[A]]'), t.text('g'));
    const html = render(source, [paragraph(nodes)], [resolved('[[A]]', 'A.md')]);
    expect(html).toBe(
      '<div class="markdown"><p>a  e<br class="md-soft-break"/><br class="md-soft-break"/>' +
        `${BUTTON_A}g</p></div>`,
    );
  });

  it('MD-04a-r.2 (MD-04b.1) the parser splits the cells first, so %% around a pipe stays text in two cells', () => {
    const source = '| a %%c | d%% e |\n|---|---|\n| [[A]] | g |';
    override.document = null;
    expect(
      renderToStaticMarkup(
        <MarkdownView text={source} source="N.md" links={[resolved('[[A]]', 'A.md')]} />,
      ),
    ).toBe(
      '<div class="markdown"><div class="md-table"><table><thead><tr><th>a %%c</th><th>d%% e</th></tr></thead>' +
        `<tbody><tr><td>${BUTTON_A}</td><td>g</td></tr></tbody></table></div></div>`,
    );
  });

  it('MD-04a-r.2 binds a wikiLink node only to the occurrence with exactly its span', () => {
    const source = '[[A]]x';
    const matching: InlineNode = new Tree(source).wikiLink('[[A]]');
    const longer: InlineNode = {
      type: 'wikiLink',
      span: { start: 0, end: source.length },
      children: [{ type: 'text', value: '#', span: { start: 2, end: 3 } }],
    };
    expect(render(source, [paragraph([matching])], [resolved('[[A]]', 'A.md')])).toBe(
      `<div class="markdown"><p>${BUTTON_A}</p></div>`,
    );
    expect(render(source, [paragraph([matching, longer])], [resolved('[[A]]', 'A.md')])).toBe(
      `<div class="markdown"><p>${BUTTON_A}[[A]]x</p></div>`,
    );
  });

  it('MD-04a-r.2 hides a comment in a heading inside a block quote', () => {
    const source = '> # h %%c%% [[A]]';
    const t = new Tree(source);
    t.span('# ');
    const children = [t.text('h '), t.comment('%%c%%'), t.text(' '), t.wikiLink('[[A]]')];
    const heading: BlockNode = {
      type: 'heading',
      level: 1,
      span: { start: 2, end: source.length },
      children,
    };
    expect(
      render(
        source,
        [{ type: 'blockQuote', span: { start: 0, end: source.length }, children: [heading] }],
        [resolved('[[A]]', 'A.md')],
      ),
    ).toBe(`<div class="markdown"><blockquote><h1>h  ${BUTTON_A}</h1></blockquote></div>`);
  });

  it('MD-04a-r.2 hides a comment in a heading inside a list item', () => {
    const source = '- ## h %%c%% [[A]]';
    const t = new Tree(source);
    t.span('## ');
    const children = [t.text('h '), t.comment('%%c%%'), t.text(' '), t.wikiLink('[[A]]')];
    const heading: BlockNode = {
      type: 'heading',
      level: 2,
      span: { start: 2, end: source.length },
      children,
    };
    expect(
      render(
        source,
        [
          {
            type: 'list',
            ordered: false,
            start: null,
            tight: true,
            span: { start: 0, end: source.length },
            children: [item([heading])],
          },
        ],
        [resolved('[[A]]', 'A.md')],
      ),
    ).toBe(`<div class="markdown"><ul><li><h2>h  ${BUTTON_A}</h2></li></ul></div>`);
  });
});

describe('MD-04a.5 renderer depth fallback for hand-built inline nesting', () => {
  it('renders 10,000 nested link nodes as 64 links and then the literal source text', () => {
    const depth = 10_000;
    const source = `${'['.repeat(depth)}x${'](u)'.repeat(depth)}`;
    let inner: InlineNode = { type: 'text', value: 'x', span: { start: depth, end: depth + 1 } };
    for (let level = depth - 1; level >= 0; level--) {
      inner = {
        type: 'link',
        destination: 'u',
        title: null,
        span: { start: level, end: source.length - 4 * level },
        children: [inner],
      };
    }
    const html = render(source, [paragraph([inner])]);
    const open = '<span class="md-link" title="u">';
    expect(html).toBe(
      `<div class="markdown"><p>${open.repeat(64)}${source.slice(64, source.length - 256)}${'</span>'.repeat(64)}</p></div>`,
    );
  });
});
