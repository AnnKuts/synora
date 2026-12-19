import { describe, expect, it } from 'vitest';
import type {
  BlockNode,
  CodeBlockNode,
  HeadingNode,
  InlineNode,
  ListItemNode,
  ListNode,
  ParagraphNode,
} from '../../src/markdown/ast.js';
import { parseMarkdown } from '../../src/markdown/markdown-parser.js';
import { descendants } from './support/ast-walk.js';

function blocks(source: string): BlockNode[] {
  return parseMarkdown(source).children;
}

function only<T extends BlockNode>(source: string, type: T['type']): T {
  const children = blocks(source);
  expect(children.map((block) => block.type)).toEqual([type]);
  return children[0] as T;
}

function inlines(source: string): InlineNode[] {
  return only<ParagraphNode>(source, 'paragraph').children;
}

function texts(nodes: readonly InlineNode[]): string[] {
  return descendants(nodes).flatMap((node) => (node.type === 'text' ? [node.value] : []));
}

function codeValues(source: string): string[] {
  return descendants(parseMarkdown(source).children).flatMap((node) =>
    node.type === 'codeBlock' || node.type === 'inlineCode' ? [node.value] : [],
  );
}

function textValues(source: string): string[] {
  return descendants(parseMarkdown(source).children).flatMap((node) =>
    node.type === 'text' ? [node.value] : [],
  );
}

function wikiLinkSlices(source: string): string[] {
  return descendants(parseMarkdown(source).children).flatMap((node) =>
    node.type === 'wikiLink' ? [source.slice(node.span.start, node.span.end)] : [],
  );
}

describe('Markdown Parser — paragraphs', () => {
  it('joins consecutive lines into one paragraph with soft breaks and starts a new paragraph after a blank line', () => {
    const children = blocks('first line\n   second line  \n\nnext');

    expect(children.map((block) => block.type)).toEqual(['paragraph', 'paragraph']);
    expect((children[0] as ParagraphNode).children).toEqual([
      { type: 'text', value: 'first line', span: { start: 0, end: 10 } },
      { type: 'softBreak', span: { start: 10, end: 11 } },
      { type: 'text', value: 'second line', span: { start: 14, end: 25 } },
    ]);
    expect((children[1] as ParagraphNode).children).toEqual([
      { type: 'text', value: 'next', span: { start: 29, end: 33 } },
    ]);
  });

  it('returns a document without blocks for empty or whitespace-only input', () => {
    for (const source of ['', '   ', '\n\n', ' \t\r\n']) {
      const document = parseMarkdown(source);

      expect(document.children).toEqual([]);
      expect(document.span).toEqual({ start: 0, end: source.length });
    }
  });
});

describe('Markdown Parser — ATX headings', () => {
  it('AC-02.5: recognises heading levels 1 to 6 and strips the markers and closing sequence', () => {
    for (let level = 1; level <= 6; level++) {
      const heading = only<HeadingNode>(`${'#'.repeat(level)} Title ##`, 'heading');

      expect(heading.level).toBe(level);
      expect(texts(heading.children)).toEqual(['Title']);
    }
  });

  it('does not treat seven hashes, a missing space, an escaped hash or a four-space indent as a heading', () => {
    expect(blocks('####### seven').map((block) => block.type)).toEqual(['paragraph']);
    expect(blocks('#hashtag').map((block) => block.type)).toEqual(['paragraph']);
    expect(blocks('\\# escaped').map((block) => block.type)).toEqual(['paragraph']);
    expect(blocks('    # indented').map((block) => block.type)).toEqual(['codeBlock']);
  });

  it('lets a heading interrupt a paragraph and allows an empty heading', () => {
    const children = blocks('text\n## Next\n#');

    expect(children.map((block) => block.type)).toEqual(['paragraph', 'heading', 'heading']);
    expect((children[2] as HeadingNode).children).toEqual([]);
  });
});

describe('Markdown Parser — lists', () => {
  it('AC-02.5: groups items with the same bullet into one list and starts a new list when the bullet changes', () => {
    const children = blocks('- a\n- b\n* c\n+ d');

    expect(children.map((block) => block.type)).toEqual(['list', 'list', 'list']);
    expect(children.map((block) => (block as ListNode).children.length)).toEqual([2, 1, 1]);
    expect(children.every((block) => (block as ListNode).ordered === false)).toBe(true);
  });

  it('AC-02.5: recognises ordered lists with "." and ")" delimiters as separate lists', () => {
    const children = blocks('1. one\n2. two\n3) three');

    expect(children.map((block) => [block.type, (block as ListNode).ordered])).toEqual([
      ['list', true],
      ['list', true],
    ]);
    expect(textValues('1. one\n2. two\n3) three')).toEqual(['one', 'two', 'three']);
  });

  it('lets only an ordered list starting at 1 interrupt a paragraph', () => {
    expect(blocks('text\n2. not a list').map((block) => block.type)).toEqual(['paragraph']);
    expect(blocks('text\n1. a list').map((block) => block.type)).toEqual(['paragraph', 'list']);
  });

  it('nests a list indented to the content of the parent item and keeps a less indented marker as a sibling', () => {
    const list = only<ListNode>('- parent\n  - child\n - sibling', 'list');

    expect(list.children).toHaveLength(2);
    const [parent, sibling] = list.children as [ListItemNode, ListItemNode];
    expect(parent.children.map((block) => block.type)).toEqual(['paragraph', 'list']);
    expect(texts((parent.children[0] as ParagraphNode).children)).toEqual(['parent']);
    const nested = parent.children[1] as ListNode;
    expect(
      texts(((nested.children[0] as ListItemNode).children[0] as ParagraphNode).children),
    ).toEqual(['child']);
    expect(texts((sibling.children[0] as ParagraphNode).children)).toEqual(['sibling']);
  });

  it('continues an item paragraph with an unindented lazy line', () => {
    const item = only<ListNode>('- first\nlazy', 'list').children[0] as ListItemNode;

    expect(item.children.map((block) => block.type)).toEqual(['paragraph']);
    expect(texts((item.children[0] as ParagraphNode).children)).toEqual(['first', 'lazy']);
  });

  it('keeps an indented code block inside an item and ends an unclosed fence together with its item', () => {
    const children = blocks('- item\n\n      code\n- ```\n  fenced\nafter');

    expect(children.map((block) => block.type)).toEqual(['list', 'paragraph']);
    const [first, second] = (children[0] as ListNode).children as [ListItemNode, ListItemNode];
    expect(first.children.map((block) => block.type)).toEqual(['paragraph', 'codeBlock']);
    expect((first.children[1] as CodeBlockNode).value).toBe('code\n');
    expect(second.children).toEqual([
      expect.objectContaining({ type: 'codeBlock', fenced: true, value: 'fenced\n' }),
    ]);
  });
});

describe('Markdown Parser — fenced code blocks', () => {
  it('AC-02.5: reads backtick and tilde fences, dropping the info string', () => {
    const children = blocks('```ts\nconst a = 1;\n```\n~~~\nplain\n~~~');

    expect(children).toEqual([
      expect.objectContaining({ type: 'codeBlock', fenced: true, value: 'const a = 1;\n' }),
      expect.objectContaining({ type: 'codeBlock', fenced: true, value: 'plain\n' }),
    ]);
  });

  it('closes a fence only with the same character and at least the opening length', () => {
    const children = blocks('````\na\n~~~~\n```\n`````\nafter');

    expect(children.map((block) => block.type)).toEqual(['codeBlock', 'paragraph']);
    expect((children[0] as CodeBlockNode).value).toBe('a\n~~~~\n```\n');
  });

  it('extends an unclosed fence to the end of the document', () => {
    const code = only<CodeBlockNode>('```\nline 1\n\n# not a heading', 'codeBlock');

    expect(code.value).toBe('line 1\n\n# not a heading\n');
    expect(code.span).toEqual({ start: 0, end: 27 });
  });

  it('does not open a backtick fence whose info string contains a backtick', () => {
    expect(inlines('``` a`b` c')).toEqual([
      { type: 'text', value: '``` a', span: { start: 0, end: 5 } },
      { type: 'inlineCode', value: 'b', span: { start: 5, end: 8 } },
      { type: 'text', value: ' c', span: { start: 8, end: 10 } },
    ]);
  });

  it('removes up to the opening fence indentation from content lines', () => {
    expect(only<CodeBlockNode>('  ```\n    four\n  two\nnone\n  ```', 'codeBlock').value).toBe(
      '  four\ntwo\nnone\n',
    );
  });
});

describe('Markdown Parser — indented code blocks', () => {
  it('AC-02.5: reads lines indented by four spaces or a tab, keeps inner blank lines and drops trailing ones', () => {
    const code = only<CodeBlockNode>('    one\n\n\ttwo\n\n\n', 'codeBlock');

    expect(code.fenced).toBe(false);
    expect(code.value).toBe('one\n\ntwo\n');
    expect(code.span).toEqual({ start: 0, end: 13 });
  });

  it('treats an indented line after paragraph text as a continuation, not as code', () => {
    expect(inlines('text\n    still text').map((node) => node.type)).toEqual([
      'text',
      'softBreak',
      'text',
    ]);
    expect(textValues('text\n    still text')).toEqual(['text', 'still text']);
  });
});

describe('Markdown Parser — inline code', () => {
  it('AC-02.5: matches backtick runs of equal length and strips one surrounding space', () => {
    expect(inlines('`a` and `` b`c `` and ` `` `')).toEqual([
      { type: 'inlineCode', value: 'a', span: { start: 0, end: 3 } },
      { type: 'text', value: ' and ', span: { start: 3, end: 8 } },
      { type: 'inlineCode', value: 'b`c', span: { start: 8, end: 17 } },
      { type: 'text', value: ' and ', span: { start: 17, end: 22 } },
      { type: 'inlineCode', value: '``', span: { start: 22, end: 28 } },
    ]);
  });

  it('keeps an unmatched backtick run as text and converts line endings inside a code span to spaces', () => {
    expect(inlines('``not closed`')).toEqual([
      { type: 'text', value: '``not closed`', span: { start: 0, end: 13 } },
    ]);
    expect(inlines('`a\nb`')).toEqual([
      { type: 'inlineCode', value: 'a b', span: { start: 0, end: 5 } },
    ]);
  });
});

describe('Markdown Parser — escapes', () => {
  it('turns a backslash before ASCII punctuation into an escape that does not start a construct', () => {
    expect(inlines('\\`not code\\` \\[x](y)')).toEqual([
      { type: 'escape', value: '`', span: { start: 0, end: 2 } },
      { type: 'text', value: 'not code', span: { start: 2, end: 10 } },
      { type: 'escape', value: '`', span: { start: 10, end: 12 } },
      { type: 'text', value: ' ', span: { start: 12, end: 13 } },
      { type: 'escape', value: '[', span: { start: 13, end: 15 } },
      { type: 'text', value: 'x](y)', span: { start: 15, end: 20 } },
    ]);
  });

  it('keeps a backslash before a letter and does not interpret escapes inside code', () => {
    expect(inlines('\\a `\\*`')).toEqual([
      { type: 'text', value: '\\a ', span: { start: 0, end: 3 } },
      { type: 'inlineCode', value: '\\*', span: { start: 3, end: 7 } },
    ]);
  });
});

describe('Markdown Parser — links', () => {
  it('AC-02.5: recognises [text](url) with its text, destination and span', () => {
    expect(inlines('see [the docs](https://example.org/a) now')).toEqual([
      { type: 'text', value: 'see ', span: { start: 0, end: 4 } },
      {
        type: 'link',
        destination: 'https://example.org/a',
        title: null,
        span: { start: 4, end: 37 },
        children: [{ type: 'text', value: 'the docs', span: { start: 5, end: 13 } }],
      },
      { type: 'text', value: ' now', span: { start: 37, end: 41 } },
    ]);
  });

  it('accepts an angle-bracket destination, ignores a title and unescapes the destination', () => {
    const links = inlines('[a](<b c> "title") [d](e\\)f)').filter((node) => node.type === 'link');

    expect(links.map((node) => node.type === 'link' && node.destination)).toEqual(['b c', 'e)f']);
    expect(links.map((node) => node.type === 'link' && texts(node.children))).toEqual([
      ['a'],
      ['d'],
    ]);
  });

  it('keeps inline code and balanced brackets inside link text', () => {
    const [link] = inlines('[a `]` [b]](u)');

    expect(link).toMatchObject({ type: 'link', destination: 'u' });
    expect(link?.type === 'link' && link.children.map((node) => node.type)).toEqual([
      'text',
      'inlineCode',
      'text',
    ]);
  });

  it('leaves brackets as text when no valid destination follows (raw HTML such as <c> stays HTML)', () => {
    for (const source of [
      '[a] (b)',
      '[a](b c)',
      '[a](',
      '[a]',
      '[a](<b<c>)',
      '[a](b (t(x)))',
      '[a](b "t)',
    ]) {
      const nodes = inlines(source);
      expect(nodes.every((node) => node.type === 'text' || node.type === 'htmlInline')).toBe(true);
      expect(nodes.map((node) => ('value' in node ? node.value : '')).join('')).toBe(source);
    }
  });
});

describe('Markdown Parser — whitespace in inline links (CommonMark 0.31.2 §6.3: spaces, tabs, up to one line ending)', () => {
  it('accepts tabs before the destination and between the destination and the title', () => {
    const source = '[x](\turl\t"title" )';

    const nodes = inlines(source);

    expect(nodes).toEqual([
      {
        type: 'link',
        destination: 'url',
        title: 'title',
        span: { start: 0, end: source.length },
        children: [{ type: 'text', value: 'x', span: { start: 1, end: 2 } }],
      },
    ]);
  });

  it('accepts one line ending with indentation around the destination', () => {
    const source = '[x](\n  url\n)';

    const nodes = inlines(source);

    expect(nodes).toEqual([
      {
        type: 'link',
        destination: 'url',
        title: null,
        span: { start: 0, end: 12 },
        children: [{ type: 'text', value: 'x', span: { start: 1, end: 2 } }],
      },
    ]);
  });

  it('does not form a link across a blank line', () => {
    const children = blocks('[x](\n\nurl)');

    expect(children.map((block) => block.type)).toEqual(['paragraph', 'paragraph']);
    expect(textValues('[x](\n\nurl)')).toEqual(['[x](', 'url)']);
  });

  it('rejects spaces and tabs inside an unbracketed destination but keeps them inside <...>', () => {
    const plainSpace = inlines('[x](u rl)');
    const plainTab = inlines('[x](u\trl)');
    const bracketed = inlines('[x](<u\trl>)');

    expect(plainSpace.every((node) => node.type === 'text')).toBe(true);
    expect(plainTab.every((node) => node.type === 'text')).toBe(true);
    expect(bracketed).toMatchObject([{ type: 'link', destination: 'u\trl' }]);
  });
});

describe('Markdown Parser — text and code contexts for wiki-like text (AC-02.6, parser aspect)', () => {
  it('reproduces the architecture §4.2 example: wiki links as wikiLink nodes around text, [[Not a link]] only in inline code', () => {
    const source =
      "# Algorithms\n\nПов'язана тема: [[Graph Theory]].\n\n`[[Not a link]]`\n\n- Дивіться також [[Sorting]]";

    expect(parseMarkdown(source).children.map((block) => block.type)).toEqual([
      'heading',
      'paragraph',
      'paragraph',
      'list',
    ]);
    expect(textValues(source)).toEqual([
      'Algorithms',
      "Пов'язана тема: ",
      'Graph Theory',
      '.',
      'Дивіться також ',
      'Sorting',
    ]);
    expect(wikiLinkSlices(source)).toEqual(['[[Graph Theory]]', '[[Sorting]]']);
    expect(codeValues(source)).toEqual(['[[Not a link]]']);
  });

  it('makes wikiLink nodes in headings and link text, and keeps wiki-like text in fenced and indented code as code', () => {
    const source =
      '## [[In Heading]]\n\n[[[In Link]]](u)\n\n```\n[[In Fence]]\n```\n\n    [[In Indented]]';

    expect(textValues(source)).toEqual(['In Heading', 'In Link']);
    expect(wikiLinkSlices(source)).toEqual(['[[In Heading]]', '[[In Link]]']);
    expect(codeValues(source)).toEqual(['[[In Fence]]\n', '[[In Indented]]\n']);
  });

  it('keeps a wiki-like construct across a line break in separate text nodes split by a soft break', () => {
    expect(inlines('[[Graph\nTheory]]').map((node) => node.type)).toEqual([
      'text',
      'softBreak',
      'text',
    ]);
  });
});

describe('Markdown Parser — source spans', () => {
  it('reports exact spans for blocks and inlines with CRLF line endings and container indentation', () => {
    const source = '# T\r\n\r\n- a [[x]]\r\n  `c`\r\n';

    const [heading, list] = parseMarkdown(source).children as [HeadingNode, ListNode];
    const item = list.children[0] as ListItemNode;
    const paragraph = item.children[0] as ParagraphNode;

    expect(heading.span).toEqual({ start: 0, end: 3 });
    expect(heading.children).toEqual([{ type: 'text', value: 'T', span: { start: 2, end: 3 } }]);
    expect(list.span).toEqual({ start: 7, end: 23 });
    expect(item.span).toEqual({ start: 7, end: 23 });
    expect(paragraph.span).toEqual({ start: 9, end: 23 });
    expect(paragraph.children).toEqual([
      { type: 'text', value: 'a ', span: { start: 9, end: 11 } },
      {
        type: 'wikiLink',
        span: { start: 11, end: 16 },
        children: [{ type: 'text', value: 'x', span: { start: 13, end: 14 } }],
      },
      { type: 'softBreak', span: { start: 16, end: 18 } },
      { type: 'inlineCode', value: 'c', span: { start: 20, end: 23 } },
    ]);
  });

  it('treats a lone CR as a line ending: soft break, blank line, heading and list item', () => {
    const source = 'Line one\rLine two\r\r# Head\r- item';

    expect(blocks(source)).toEqual([
      {
        type: 'paragraph',
        span: { start: 0, end: 17 },
        children: [
          { type: 'text', value: 'Line one', span: { start: 0, end: 8 } },
          { type: 'softBreak', span: { start: 8, end: 9 } },
          { type: 'text', value: 'Line two', span: { start: 9, end: 17 } },
        ],
      },
      {
        type: 'heading',
        level: 1,
        span: { start: 19, end: 25 },
        children: [{ type: 'text', value: 'Head', span: { start: 21, end: 25 } }],
      },
      {
        type: 'list',
        ordered: false,
        span: { start: 26, end: 32 },
        children: [
          {
            type: 'listItem',
            span: { start: 26, end: 32 },
            children: [
              {
                type: 'paragraph',
                span: { start: 28, end: 32 },
                children: [{ type: 'text', value: 'item', span: { start: 28, end: 32 } }],
              },
            ],
          },
        ],
      },
    ]);
  });

  it('measures spans in UTF-16 code units of the input string', () => {
    const source = 'é 😀 [[Café]]';

    expect(inlines(source)).toEqual([
      { type: 'text', value: 'é 😀 ', span: { start: 0, end: 5 } },
      {
        type: 'wikiLink',
        span: { start: 5, end: 13 },
        children: [{ type: 'text', value: 'Café', span: { start: 7, end: 11 } }],
      },
    ]);
    expect(source.length).toBe(13);
  });
});

describe('Markdown Parser — deep nesting', () => {
  it('AC-02.5: parses a list nested 3,000 levels on one line into 3,000 nested lists without overflowing the stack', () => {
    const depth = 3000;
    const source = `${'- '.repeat(depth)}see [[Deep]]\n`;
    const lineEnd = source.length - 1;

    const document = parseMarkdown(source);

    expect(document.span).toEqual({ start: 0, end: source.length });
    let level: BlockNode[] = document.children;
    for (let index = 0; index < depth; index++) {
      expect(level.map((block) => block.type)).toEqual(['list']);
      const list = level[0] as ListNode;
      expect([list.ordered, list.span, list.children.length]).toEqual([
        false,
        { start: 2 * index, end: lineEnd },
        1,
      ]);
      const item = list.children[0] as ListItemNode;
      expect([item.type, item.span]).toEqual(['listItem', { start: 2 * index, end: lineEnd }]);
      level = item.children;
    }
    const span = { start: 2 * depth, end: lineEnd };
    expect(level).toEqual([{ type: 'paragraph', span, children: seeDeep(2 * depth) }]);
  });
});

function text(value: string, start: number): InlineNode {
  return { type: 'text', value, span: { start, end: start + value.length } };
}

function wikiLink(raw: string, start: number): InlineNode {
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

function seeDeep(start: number): InlineNode[] {
  return [text('see ', start), wikiLink('[[Deep]]', start + 4)];
}

function paragraph(value: string, start: number): ParagraphNode {
  return {
    type: 'paragraph',
    span: { start, end: start + value.length },
    children: [text(value, start)],
  };
}

describe('Markdown Parser — block quotes and callouts (EXT-01, CommonMark 0.31.2 §5.1)', () => {
  it('parses a block quote as a container whose lines may omit the space after ">"', () => {
    expect(blocks('> one\n>two\n\nafter')).toEqual([
      {
        type: 'blockQuote',
        span: { start: 0, end: 10 },
        children: [
          {
            type: 'paragraph',
            span: { start: 2, end: 10 },
            children: [
              text('one', 2),
              { type: 'softBreak', span: { start: 5, end: 6 } },
              text('two', 7),
            ],
          },
        ],
      },
      paragraph('after', 12),
    ]);
  });

  it('continues the paragraph of a quote on a lazy line, but not a list or a fence', () => {
    expect(blocks('> quoted\nlazy').map((block) => block.type)).toEqual(['blockQuote']);
    expect(textValues('> quoted\nlazy')).toEqual(['quoted', 'lazy']);
    expect(blocks('> quoted\n- item').map((block) => block.type)).toEqual(['blockQuote', 'list']);
    expect(blocks('> ~~~\ncode').map((block) => block.type)).toEqual(['blockQuote', 'paragraph']);
  });

  it('ends a quote at a blank line, nests headings, quotes and lists in it, and keeps fenced and indented code inside quotes', () => {
    expect(blocks('> a\n\n> b').map((block) => block.type)).toEqual(['blockQuote', 'blockQuote']);
    const [outer] = blocks('> # H\n> > inner\n> - item\n>     code') as [BlockNode];

    expect(outer.type).toBe('blockQuote');
    expect('children' in outer && outer.children.map((block) => block.type)).toEqual([
      'heading',
      'blockQuote',
      'list',
    ]);
    expect(codeValues('> # H\n> > inner\n> - item\n>     code')).toEqual([]);
    expect(codeValues('> ~~~\n> [[x]]\n> ~~~\n>     [[y]]')).toEqual(['[[x]]\n', '[[y]]\n']);
  });

  it('reads an Obsidian callout as a callout node with its type and fold marker; the marker stays in the first paragraph', () => {
    const source = '> [!warning]- Careful [[A]]\n> body';

    expect(blocks(source)).toEqual([
      {
        type: 'callout',
        calloutType: 'warning',
        fold: '-',
        span: { start: 0, end: 34 },
        children: [
          {
            type: 'paragraph',
            span: { start: 2, end: 34 },
            children: [
              text('[!warning]- Careful ', 2),
              wikiLink('[[A]]', 22),
              { type: 'softBreak', span: { start: 27, end: 28 } },
              text('body', 30),
            ],
          },
        ],
      },
    ]);
    expect(only('> [!note]', 'callout')).toMatchObject({ calloutType: 'note', fold: null });
    expect(only('>> [!tip]+', 'blockQuote')).toMatchObject({
      children: [{ type: 'callout', calloutType: 'tip', fold: '+' }],
    });
  });

  it('does not read a callout marker that is escaped, not on the first line, or followed by other text', () => {
    for (const source of [
      '> \\[!note]',
      '>\n> [!note]',
      '> [!note]x',
      '> [!no te]',
      '> text [!note]',
    ]) {
      expect([source, blocks(source)[0]?.type]).toEqual([source, 'blockQuote']);
    }
  });
});

describe('Markdown Parser — thematic breaks and setext headings (EXT-01, CommonMark 0.31.2 §4.1, §4.3)', () => {
  it('reads three or more "*", "-" or "_", optionally spaced, as a thematic break that ends a paragraph', () => {
    expect(blocks('Text\n***\n- - -\n _ _ _ \n**')).toEqual([
      paragraph('Text', 0),
      { type: 'thematicBreak', span: { start: 5, end: 8 } },
      { type: 'thematicBreak', span: { start: 9, end: 14 } },
      { type: 'thematicBreak', span: { start: 16, end: 21 } },
      paragraph('**', 23),
    ]);
  });

  it('prefers a thematic break over a list item and keeps a four-space indent as code', () => {
    expect(blocks('* * *').map((block) => block.type)).toEqual(['thematicBreak']);
    expect(blocks('- a\n---').map((block) => block.type)).toEqual(['list', 'thematicBreak']);
    expect(blocks('    ***').map((block) => block.type)).toEqual(['codeBlock']);
  });

  it('turns a paragraph followed by "=" or "-" underlines into a level 1 or 2 heading over all its lines', () => {
    expect(blocks('Title [[A]]\n===\n\nTwo\nlines  \n--- ')).toEqual([
      {
        type: 'heading',
        level: 1,
        span: { start: 0, end: 15 },
        children: [text('Title ', 0), wikiLink('[[A]]', 6)],
      },
      {
        type: 'heading',
        level: 2,
        span: { start: 17, end: 32 },
        children: [
          text('Two', 17),
          { type: 'softBreak', span: { start: 20, end: 21 } },
          text('lines', 21),
        ],
      },
    ]);
  });

  it('does not make a setext heading from a lazy quote line, an indented underline or an underline without a paragraph', () => {
    expect(blocks('> Text\n===').map((block) => block.type)).toEqual(['blockQuote']);
    expect(blocks('Text\n    ===').map((block) => block.type)).toEqual(['paragraph']);
    expect(blocks('===').map((block) => block.type)).toEqual(['paragraph']);
    expect(blocks('> Text\n---').map((block) => block.type)).toEqual([
      'blockQuote',
      'thematicBreak',
    ]);
  });

  it('a thematic break or a setext underline ends a paragraph, so the next indented line is code', () => {
    expect(codeValues('Text\n\n***\n    [[InCode]]')).toEqual(['[[InCode]]\n']);
    expect(codeValues('Title\n---\n    [[InCode]]')).toEqual(['[[InCode]]\n']);
  });
});

describe('Markdown Parser — deep block quotes', () => {
  it('parses block quotes nested 10,000 levels on one line without overflowing the stack', () => {
    const depth = 10_000;
    const source = `${'> '.repeat(depth)}see [[Deep]]`;

    let level: BlockNode[] = parseMarkdown(source).children;
    for (let index = 0; index < depth; index++) {
      const [quote] = level;
      expect([level.length, quote?.type, quote?.span]).toEqual([
        1,
        'blockQuote',
        { start: 2 * index, end: source.length },
      ]);
      level = quote !== undefined && 'children' in quote ? (quote.children as BlockNode[]) : [];
    }
    expect(level).toEqual([
      {
        type: 'paragraph',
        span: { start: 2 * depth, end: source.length },
        children: seeDeep(2 * depth),
      },
    ]);
  });
});

describe('Markdown Parser — HTML blocks (EXT-02, CommonMark 0.31.2 §4.6)', () => {
  it('starts a block for each of the seven start conditions and keeps its lines, indentation included, as the value', () => {
    const cases: Array<[string, string]> = [
      ['<pre class="x">\n  code\n</pre>', 'condition 1'],
      ['<!-- a\n\nb -->', 'condition 2'],
      ['<?php\n\necho 1; ?>', 'condition 3'],
      ['<!DOCTYPE html>', 'condition 4'],
      ['<![CDATA[\n\nx]]>', 'condition 5'],
      ['  <DIV class="a">\n*b*', 'condition 6'],
      ['<custom-tag a="1" />', 'condition 7'],
    ];
    for (const [source, condition] of cases) {
      expect([condition, blocks(source)]).toEqual([
        condition,
        [{ type: 'htmlBlock', value: source, span: { start: 0, end: source.length } }],
      ]);
    }
  });

  it('ends conditions 1-5 at the line containing their end marker and conditions 6-7 at a blank line', () => {
    expect(blocks('<!-- c -->\nafter').map((block) => block.type)).toEqual([
      'htmlBlock',
      'paragraph',
    ]);
    expect(blocks('<script>\n\nx\n</SCRIPT> tail\nafter').map((block) => block.type)).toEqual([
      'htmlBlock',
      'paragraph',
    ]);
    expect(blocks('<div>\nstill html\n\nafter').map((block) => block.type)).toEqual([
      'htmlBlock',
      'paragraph',
    ]);
    expect(blocks('<!--\nnever closed\n\n# not a heading')).toEqual([
      {
        type: 'htmlBlock',
        value: '<!--\nnever closed\n\n# not a heading',
        span: { start: 0, end: 34 },
      },
    ]);
  });

  it('lets conditions 1-6 interrupt a paragraph but not condition 7, and keeps four-space indentation as code', () => {
    expect(blocks('Text\n<div>').map((block) => block.type)).toEqual(['paragraph', 'htmlBlock']);
    expect(blocks('Text\n<custom>').map((block) => block.type)).toEqual(['paragraph']);
    expect(blocks('    <div>').map((block) => block.type)).toEqual(['codeBlock']);
  });

  it('does not start a block for a self-closing <pre/> (condition 7 excludes the name; commonmark.js differs)', () => {
    expect(inlines('<pre/>')).toEqual([
      { type: 'htmlInline', value: '<pre/>', span: { start: 0, end: 6 } },
    ]);
  });

  it('places HTML blocks inside block quotes and list items with spans in the whole source', () => {
    expect(blocks('> <!--\n> x\n> -->\n> after')).toEqual([
      {
        type: 'blockQuote',
        span: { start: 0, end: 24 },
        children: [
          { type: 'htmlBlock', value: '<!--\nx\n-->', span: { start: 2, end: 16 } },
          paragraph('after', 19),
        ],
      },
    ]);
    const [list] = blocks('- <div>\n  x\n\n  after') as [ListNode];
    expect(list.children[0]?.children.map((block) => block.type)).toEqual([
      'htmlBlock',
      'paragraph',
    ]);
  });
});

describe('Markdown Parser — raw inline HTML (EXT-02, CommonMark 0.31.2 §6.6)', () => {
  it('reads open and closing tags, comments, processing instructions, declarations and CDATA as HTML nodes', () => {
    const source = 'a <b c="d" e=f g /></b> <!-- x --> <?p?> <!X y> <![CDATA[z]]> h';

    expect(inlines(source).filter((node) => node.type === 'htmlInline')).toEqual(
      ['<b c="d" e=f g />', '</b>', '<!-- x -->', '<?p?>', '<!X y>', '<![CDATA[z]]>'].map(
        (value) => {
          const start = source.indexOf(value);
          return { type: 'htmlInline', value, span: { start, end: start + value.length } };
        },
      ),
    );
  });

  it('lets a tag span a line break and keeps malformed tags, autolinks and escaped "<" as text', () => {
    expect(inlines('x <a\nhref="y">').map((node) => node.type)).toEqual(['text', 'htmlInline']);
    for (const source of ['<a b=">', '<1a>', '< a>', '<http://x.y>', '\\<b>', '<a b="c"d>']) {
      expect([source, inlines(source).some((node) => node.type === 'htmlInline')]).toEqual([
        source,
        false,
      ]);
    }
  });

  it('gives a code span that starts first precedence over a tag, and a tag that starts first precedence over a code span', () => {
    expect(inlines('`<a>`').map((node) => node.type)).toEqual(['inlineCode']);
    expect(inlines('<a href="`">`').map((node) => node.type)).toEqual(['htmlInline', 'text']);
  });
});
