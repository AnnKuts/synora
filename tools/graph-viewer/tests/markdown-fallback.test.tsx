import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  BlockNode,
  DocumentNode,
  InlineNode,
  ListItemNode,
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

function render(text: string, document: DocumentNode | null = null): string {
  override.document = document;
  return renderToStaticMarkup(<MarkdownView text={text} source="N.md" />);
}

function text(source: string, value: string, from = 0): InlineNode {
  const start = source.indexOf(value, from);
  return { type: 'text', value, span: { start, end: start + value.length } };
}

function wikiLink(source: string, raw: string, from = 0): InlineNode {
  const start = source.indexOf(raw, from);
  return {
    type: 'wikiLink',
    span: { start, end: start + raw.length },
    children: [
      {
        type: 'text',
        value: raw.slice(2, -2),
        span: { start: start + 2, end: start + raw.length - 2 },
      },
    ],
  };
}

function single(source: string, children: InlineNode[]): DocumentNode {
  const paragraph: BlockNode = {
    type: 'paragraph',
    span: { start: 0, end: source.length },
    children,
  };
  return { type: 'document', span: { start: 0, end: source.length }, children: [paragraph] };
}

describe('MarkdownView fallback for AST nodes the renderer does not handle yet (MD-A, until MD-04a/04b)', () => {
  it('renders formatting and wiki-link nodes from their raw source slice exactly like today’s text rendering', () => {
    const source = 'a *b* **c** ~~d~~ ==e== [[X|x]] f';
    const at = (fragment: string) => source.indexOf(fragment);
    const span = (fragment: string) => ({
      start: at(fragment),
      end: at(fragment) + fragment.length,
    });
    const document = single(source, [
      text(source, 'a '),
      { type: 'emphasis', span: span('*b*'), children: [text(source, 'b')] },
      text(source, ' ', at('*b*') + 3),
      { type: 'strong', span: span('**c**'), children: [text(source, 'c')] },
      text(source, ' ', at('**c**') + 5),
      { type: 'strikethrough', span: span('~~d~~'), children: [text(source, 'd')] },
      text(source, ' ', at('~~d~~') + 5),
      { type: 'highlight', span: span('==e=='), children: [text(source, 'e')] },
      text(source, ' ', at('==e==') + 5),
      { type: 'wikiLink', span: span('[[X|x]]'), children: [text(source, 'X|x')] as never },
      text(source, ' f', at('[[X|x]]')),
    ]);

    const html = render(source, document);

    expect(html).toBe(render(source));
    expect(html).toBe(
      '<div class="markdown"><p>a <em>b</em> <strong>c</strong> <s>d</s> <mark>e</mark> <span class="wiki-link unknown" title="The file changed after the graph was built; save or reopen it to resolve links">x</span> f</p></div>',
    );
  });

  it('draws image nodes through VaultImage and shows comments and hard breaks as their raw source text (known interim degradation)', () => {
    const source = 'p ![alt](i.png) %%c%%\\\nq';
    const imageStart = source.indexOf('![');
    const commentStart = source.indexOf('%%');
    const breakStart = source.indexOf('\\\n');
    const document = single(source, [
      text(source, 'p '),
      {
        type: 'image',
        destination: 'i.png',
        title: null,
        span: { start: imageStart, end: imageStart + 13 },
        children: [text(source, 'alt')],
      },
      text(source, ' ', imageStart + 13),
      { type: 'comment', value: 'c', span: { start: commentStart, end: commentStart + 5 } },
      { type: 'hardBreak', span: { start: breakStart, end: breakStart + 2 } },
      text(source, 'q'),
    ]);

    expect(render(source, document)).toBe(
      '<div class="markdown"><p>p <img class="md-image" src="/vault/i.png" alt="alt" loading="lazy"/> %%c%%\\\nq</p></div>',
    );
  });

  it('MD-01a-r.3: draws a pre-track "!" text followed by a link node as one VaultImage with its destination and alt text (legacy branch, D-085)', () => {
    const pretrack = (marker: string): [string, DocumentNode] => {
      const source = `p ${marker}[a\`c\`\nb](sub/i.png) q`;
      const linkStart = source.indexOf('[');
      const codeStart = source.indexOf('`');
      const breakStart = source.indexOf('\n');
      const linkEnd = source.indexOf(')') + 1;
      return [
        source,
        single(source, [
          text(source, `p ${marker}`),
          {
            type: 'link',
            destination: 'sub/i.png',
            title: null,
            span: { start: linkStart, end: linkEnd },
            children: [
              text(source, 'a', linkStart),
              { type: 'inlineCode', value: 'c', span: { start: codeStart, end: codeStart + 3 } },
              { type: 'softBreak', span: { start: breakStart, end: breakStart + 1 } },
              text(source, 'b', breakStart),
            ],
          },
          text(source, ' q', linkEnd),
        ]),
      ];
    };

    const [imageSource, imageTree] = pretrack('!');
    const html = render(imageSource, imageTree);
    expect(html).toBe(
      '<div class="markdown"><p>p <img class="md-image" src="/vault/sub/i.png" alt="acb" loading="lazy"/> q</p></div>',
    );
    expect(html.match(/<img /g)).toHaveLength(1);

    const [linkSource, linkTree] = pretrack('?');
    const control = render(linkSource, linkTree);
    expect(control).not.toContain('<img');
    expect(control).toContain('<p>p ?<span class="md-link" title="sub/i.png">a<code>c</code>');
  });

  it('renders a table node from its cells (D-089 replaces the raw-text fallback) and a comment block node as escaped raw text', () => {
    const source = '| <b>a</b> |\n|---|\n\n%%\nx\n%%';
    const tableEnd = source.indexOf('\n\n');
    const document: DocumentNode = {
      type: 'document',
      span: { start: 0, end: source.length },
      children: [
        {
          type: 'table',
          align: [null],
          span: { start: 0, end: tableEnd },
          delimiterSpan: { start: 13, end: 18 },
          header: {
            type: 'tableRow',
            span: { start: 0, end: 12 },
            cells: [
              {
                type: 'tableCell',
                span: { start: 2, end: 10 },
                children: [{ type: 'text', value: '<b>a</b>', span: { start: 2, end: 10 } }],
              },
            ],
          },
          rows: [],
        },
        { type: 'commentBlock', value: '\nx\n', span: { start: tableEnd + 2, end: source.length } },
      ],
    };

    expect(render(source, document)).toBe(
      '<div class="markdown"><div class="md-table"><table><thead><tr><th>&lt;b&gt;a&lt;/b&gt;</th></tr></thead><tbody></tbody></table></div><pre class="md-code">%%\nx\n%%</pre></div>',
    );
  });

  it('renders a structured callout title (MD-02a fields) exactly like the title recognized from a legacy paragraph', () => {
    const source = '> [!note]- Title [[A]]\n> body';
    const titleStart = source.indexOf('Title');
    const linkStart = source.indexOf('[[A]]');
    const bodyStart = source.indexOf('body');
    const document: DocumentNode = {
      type: 'document',
      span: { start: 0, end: source.length },
      children: [
        {
          type: 'callout',
          calloutType: 'note',
          fold: '-',
          title: [text(source, 'Title '), wikiLink(source, '[[A]]')],
          titleSpan: { start: titleStart, end: linkStart + 5 },
          span: { start: 0, end: source.length },
          children: [
            {
              type: 'paragraph',
              span: { start: bodyStart, end: source.length },
              children: [text(source, 'body')],
            },
          ],
        },
      ],
    };

    const html = render(source, document);
    expect(html).toBe(render(source));
    expect(html).toContain('<p class="md-callout-title">Title <span class="wiki-link unknown"');
    expect(html).toContain('<p>body</p>');
  });

  it('renders a structured callout without a title with the default title and keeps its body', () => {
    const source = '> [!tip]\n> body';
    const bodyStart = source.indexOf('body');
    const document: DocumentNode = {
      type: 'document',
      span: { start: 0, end: source.length },
      children: [
        {
          type: 'callout',
          calloutType: 'tip',
          fold: null,
          title: null,
          titleSpan: null,
          span: { start: 0, end: source.length },
          children: [
            {
              type: 'paragraph',
              span: { start: bodyStart, end: source.length },
              children: [text(source, 'body')],
            },
          ],
        },
      ],
    };

    const html = render(source, document);
    expect(html).toBe(render(source));
    expect(html).toBe(
      '<div class="markdown"><div class="md-callout" data-callout="tip"><p class="md-callout-title">Tip</p><p>body</p></div></div>',
    );
  });

  it('renders structured task markers (MD-02a fields) as checkboxes exactly like legacy task paragraphs', () => {
    const source = '- [x] done [[A]]\n- [ ] todo\n- plain';
    const item = (
      marker: string,
      content: string,
      task: { checked: boolean } | null,
    ): ListItemNode => {
      const start = source.indexOf(marker);
      const contentStart = source.indexOf(content);
      const children: InlineNode[] =
        content === 'done [[A]]'
          ? [text(source, 'done '), wikiLink(source, '[[A]]')]
          : [text(source, content)];
      return {
        type: 'listItem',
        task:
          task === null
            ? null
            : { checked: task.checked, span: { start: start + 2, end: start + 5 } },
        span: { start, end: contentStart + content.length },
        children: [
          {
            type: 'paragraph',
            span: { start: contentStart, end: contentStart + content.length },
            children,
          },
        ],
      };
    };
    const document: DocumentNode = {
      type: 'document',
      span: { start: 0, end: source.length },
      children: [
        {
          type: 'list',
          ordered: false,
          start: null,
          tight: true,
          span: { start: 0, end: source.length },
          children: [
            item('- [x]', 'done [[A]]', { checked: true }),
            item('- [ ]', 'todo', { checked: false }),
            item('- plain', 'plain', null),
          ],
        },
      ],
    };

    const html = render(source, document);
    expect(html).toBe(render(source));
    expect(html.match(/type="checkbox"/g)).toHaveLength(2);
    expect(html).toContain('checked=""');
    expect(html).toContain('<li><p>plain</p></li>');
  });

  it('does not treat "[ ]" text as a task when a structured item says task: null', () => {
    const source = '- [ ] literal';
    const document: DocumentNode = {
      type: 'document',
      span: { start: 0, end: source.length },
      children: [
        {
          type: 'list',
          ordered: false,
          start: null,
          tight: true,
          span: { start: 0, end: source.length },
          children: [
            {
              type: 'listItem',
              task: null,
              span: { start: 0, end: source.length },
              children: [
                {
                  type: 'paragraph',
                  span: { start: 2, end: source.length },
                  children: [text(source, '[ ] literal')],
                },
              ],
            },
          ],
        },
      ],
    };

    expect(render(source, document)).toBe(
      '<div class="markdown"><ul><li><p>[ ] literal</p></li></ul></div>',
    );
  });
});
