import fc from 'fast-check';
import type { Node } from 'commonmark';
import { describe, expect, it } from 'vitest';
import { parseNote } from '../../src/knowledge/knowledge-parser.js';
import type {
  BlockNode,
  CalloutNode,
  CodeBlockNode,
  InlineNode,
  ListItemNode,
  ListNode,
  ParagraphNode,
} from '../../src/markdown/ast.js';
import { parseMarkdown } from '../../src/markdown/markdown-parser.js';
import { runs } from '../support/property.js';
import { reach, share, shareOf } from '../support/reach.js';
import { descendants } from './support/ast-walk.js';
import {
  allSpecExamples,
  isInSupportedSubset,
  referenceDocument,
} from './support/commonmark-reference.js';
import { spanViolations } from './support/spans.js';

function blocks(source: string): BlockNode[] {
  return parseMarkdown(source).children;
}

function text(value: string, start: number): InlineNode {
  return { type: 'text', value, span: { start, end: start + value.length } };
}

function paragraph(value: string, start: number): ParagraphNode {
  return {
    type: 'paragraph',
    span: { start, end: start + value.length },
    children: [text(value, start)],
  };
}

function nodesOfType<T extends { type: string }>(source: string, type: T['type']): T[] {
  return descendants(parseMarkdown(source).children).filter(
    (node): node is never => node.type === type,
  ) as T[];
}

function referenceNodes(markdown: string, type: string): Node[] {
  const found: Node[] = [];
  const walker = referenceDocument(markdown).walker();
  for (let event = walker.next(); event !== null; event = walker.next()) {
    if (event.entering && event.node.type === type) found.push(event.node);
  }
  return found;
}

function targets(content: string): Array<[string, number, number]> {
  return parseNote({ fileName: 'N.md', relativePath: 'N.md', content }).wikiLinks.map((link) => [
    link.target,
    link.span.start,
    link.span.end,
  ]);
}

const inScopeExamples = allSpecExamples().filter((example) =>
  isInSupportedSubset(example.markdown),
);

describe('MD-02a.1: list start and tight (CommonMark 0.31.2 §5.2–5.3; reference: commonmark.js listStart, listTight)', () => {
  it('sets start to the number of the first ordered item and null for bullet lists', () => {
    const starts = ['3. a\n4. b', '0. a', '007. a', '1) a', '- a', '* a', '+ a'].map(
      (source) => (blocks(source)[0] as ListNode).start,
    );

    expect(starts).toEqual([3, 0, 7, 1, null, null, null]);
  });

  it('makes a list loose only for a blank line between items or between direct children of an item', () => {
    const tight = (source: string) => (blocks(source)[0] as ListNode).tight;

    expect(tight('- a\n- b')).toBe(true);
    expect(tight('- a\n\n- b')).toBe(false);
    expect(tight('- a\n\n  b')).toBe(false);
    expect(tight('1. a\n\n2. b')).toBe(false);
    expect(tight('- a\n  ```\n  x\n\n  y\n  ```\n- b')).toBe(true);
    expect(tight('* a\n  > b\n  >\n* c')).toBe(true);
    expect(tight('- a\n\n')).toBe(true);
  });

  it('judges a nested list on its own: blank lines below it make only the outer list loose', () => {
    const [outer] = blocks('- a\n  - b\n\n- c') as [ListNode];
    const inner = outer.children[0]?.children[1] as ListNode;

    expect([outer.tight, inner.type, inner.tight]).toEqual([false, 'list', true]);
    const [second] = blocks('- a\n  - b\n\n    c') as [ListNode];
    const nested = second.children[0]?.children[1] as ListNode;
    expect([second.tight, nested.tight]).toEqual([true, false]);
  });

  it('F-W3-1: blank lines after an indented code block that ends an item separate the items, so the list is loose (commonmark.js listTight false)', () => {
    const tight = (source: string) => (blocks(source)[0] as ListNode).tight;
    const sources = [
      '-     a\n\n-',
      '-     a\n\r\n-\t',
      '-     a\r\r-',
      '-     a\n\n\n- c',
      '1.     a\n    \n2. b',
    ];

    expect(sources.map(tight)).toEqual([false, false, false, false, false]);
    expect(sources.map((source) => referenceNodes(source, 'list')[0]?.listTight)).toEqual([
      false,
      false,
      false,
      false,
      false,
    ]);
    expect(tight('-     a\n  b\n- c')).toBe(true);
    expect(tight('-     a\n\n      b\n- c')).toBe(true);
    const [list] = blocks('-     a\n\n-') as [ListNode];
    expect(list.children[0]?.children[0]).toEqual({
      type: 'codeBlock',
      fenced: false,
      info: null,
      language: null,
      value: 'a\n',
      span: { start: 2, end: 7 },
    });
  });

  it('matches commonmark.js start and tight for every list of every in-scope spec example (independent oracle)', () => {
    let compared = 0;
    const mismatches: number[] = [];
    for (const example of inScopeExamples) {
      const own = nodesOfType<ListNode>(example.markdown, 'list').map((list) => [
        list.start,
        list.tight,
      ]);
      const reference = referenceNodes(example.markdown, 'list').map((list) => [
        list.listStart,
        list.listTight,
      ]);
      compared += reference.length;
      if (JSON.stringify(own) !== JSON.stringify(reference)) mismatches.push(example.number);
    }

    expect(mismatches).toEqual([]);
    expect(compared).toBeGreaterThan(100);
  });
});

describe('MD-02a.2: fenced code info string and language (CommonMark 0.31.2 §4.5; reference: commonmark.js info)', () => {
  const code = (source: string) => {
    const block = blocks(source)[0] as CodeBlockNode;
    return [block.info, block.language];
  };

  it('trims the info string, decodes backslash escapes and takes the first word as the language', () => {
    expect(code('~~~~    ruby startline=3 $%@#$\nx\n~~~~')).toEqual([
      'ruby startline=3 $%@#$',
      'ruby',
    ]);
    expect(code('``` foo\\+bar\nfoo\n```')).toEqual(['foo+bar', 'foo+bar']);
    expect(code('```js\tx  \nc\n```')).toEqual(['js\tx', 'js']);
    expect(code('~~~ aa ``` ~~~\nfoo\n~~~')).toEqual(['aa ``` ~~~', 'aa']);
    expect(code('``` a\\ b\nc\n```')).toEqual(['a\\ b', 'a\\']);
    expect(code('~~~\\`x\nc\n~~~')).toEqual(['`x', '`x']);
    expect(blocks('```\\`x\nc').map((block) => block.type)).toEqual(['paragraph']);
  });

  it('gives an empty info string and no language for a bare fence, and null for indented code', () => {
    expect(code('```\nx\n```')).toEqual(['', null]);
    expect(code('```   \nx\n```')).toEqual(['', null]);
    expect(code('    x')).toEqual([null, null]);
  });

  it('keeps entity references in the info string literally, unlike commonmark.js (accepted difference: entities are outside the supported subset)', () => {
    const source = '``` f&ouml;&ouml;\nfoo\n```';

    expect(code(source)).toEqual(['f&ouml;&ouml;', 'f&ouml;&ouml;']);
    expect(referenceNodes(source, 'code_block').map((node) => node.info)).toEqual(['föö']);
  });

  it('matches commonmark.js info for every code block of every in-scope spec example (independent oracle)', () => {
    let fenced = 0;
    const mismatches: number[] = [];
    for (const example of inScopeExamples) {
      const own = nodesOfType<CodeBlockNode>(example.markdown, 'codeBlock').map(
        (block) => block.info,
      );
      const reference = referenceNodes(example.markdown, 'code_block').map((node) => node.info);
      fenced += reference.filter((info) => info !== null).length;
      if (JSON.stringify(own) !== JSON.stringify(reference)) mismatches.push(example.number);
    }

    expect(mismatches).toEqual([]);
    expect(fenced).toBeGreaterThan(20);
  });
});

describe('MD-02a.3: task list items (GFM «Task list items»)', () => {
  function taskList(source: string, checked: boolean, ordered = false): ListNode {
    const marker = ordered ? 3 : 2;
    return {
      type: 'list',
      ordered,
      start: ordered ? 1 : null,
      tight: true,
      span: { start: 0, end: source.length },
      children: [
        {
          type: 'listItem',
          task: { checked, span: { start: marker, end: marker + 3 } },
          span: { start: 0, end: source.length },
          children: [paragraph(source.slice(marker + 4), marker + 4)],
        },
      ],
    };
  }

  it('reads "[ ]", "[x]" and "[X]" plus a space or tab at the start of a bullet or ordered item', () => {
    expect(blocks('- [ ] a')).toEqual([taskList('- [ ] a', false)]);
    expect(blocks('- [x] a')).toEqual([taskList('- [x] a', true)]);
    expect(blocks('- [X] a')).toEqual([taskList('- [X] a', true)]);
    expect(blocks('- [ ]\ta')).toEqual([taskList('- [ ]\ta', false)]);
    expect(blocks('1. [x] a')).toEqual([taskList('1. [x] a', true, true)]);
  });

  it('is no task without whitespace after the marker, with other text before it, or with another character inside', () => {
    for (const [source, paragraphText, start] of [
      ['- [ ]a', '[ ]a', 2],
      ['- a [ ] b', 'a [ ] b', 2],
      ['- [y] a', '[y] a', 2],
      ['- [  ] a', '[  ] a', 2],
      ['- \\[ ] a', '\\[ ] a', 2],
    ] as const) {
      const [list] = blocks(source) as [ListNode];
      const item = list.children[0] as ListItemNode;

      expect([source, item.task, item.children[0]?.span]).toEqual([
        source,
        null,
        { start, end: start + paragraphText.length },
      ]);
    }
    expect(blocks('[ ] a')).toEqual([paragraph('[ ] a', 0)]);
  });

  it('keeps the whole item text as one paragraph with one text node when the marker is not a task marker (exact trees)', () => {
    for (const source of ['- [ ]a', '- a [ ] b', '- [y] a', '- [  ] a']) {
      expect([source, blocks(source)]).toEqual([
        source,
        [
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
                children: [paragraph(source.slice(2), 2)],
              },
            ],
          },
        ],
      ]);
    }
  });

  it('[proposed] keeps an item that holds only the marker as text, and starts the paragraph on the next line when the marker line has nothing else', () => {
    for (const source of ['- [ ]', '- [ ] ', '- [x]\t']) {
      const [list] = blocks(source) as [ListNode];
      expect([source, list.children[0]?.task, list.children[0]?.children]).toEqual([
        source,
        null,
        [paragraph('[ ]'.replace(' ', source[3] as string), 2)],
      ]);
    }
    expect(blocks('- [ ] \n  x')).toEqual([
      {
        type: 'list',
        ordered: false,
        start: null,
        tight: true,
        span: { start: 0, end: 10 },
        children: [
          {
            type: 'listItem',
            task: { checked: false, span: { start: 2, end: 5 } },
            span: { start: 0, end: 10 },
            children: [paragraph('x', 9)],
          },
        ],
      },
    ]);
  });

  it('reads nested task items, task items inside a quote and inside a callout', () => {
    const [outer] = blocks('- [ ] a\n  - [x] b') as [ListNode];
    expect(outer).toEqual({
      type: 'list',
      ordered: false,
      start: null,
      tight: true,
      span: { start: 0, end: 17 },
      children: [
        {
          type: 'listItem',
          task: { checked: false, span: { start: 2, end: 5 } },
          span: { start: 0, end: 17 },
          children: [
            paragraph('a', 6),
            {
              type: 'list',
              ordered: false,
              start: null,
              tight: true,
              span: { start: 10, end: 17 },
              children: [
                {
                  type: 'listItem',
                  task: { checked: true, span: { start: 12, end: 15 } },
                  span: { start: 10, end: 17 },
                  children: [paragraph('b', 16)],
                },
              ],
            },
          ],
        },
      ],
    });

    const quoteItem = {
      type: 'list',
      ordered: false,
      start: null,
      tight: true,
      span: { start: 2, end: 9 },
      children: [
        {
          type: 'listItem',
          task: { checked: false, span: { start: 4, end: 7 } },
          span: { start: 2, end: 9 },
          children: [paragraph('a', 8)],
        },
      ],
    };
    expect(blocks('> - [ ] a')).toEqual([
      { type: 'blockQuote', span: { start: 0, end: 9 }, children: [quoteItem] },
    ]);

    const [callout] = blocks('> [!todo]\n> - [ ] a') as [CalloutNode];
    expect(callout).toEqual({
      type: 'callout',
      calloutType: 'todo',
      fold: null,
      title: null,
      titleSpan: null,
      span: { start: 0, end: 19 },
      children: [
        {
          ...quoteItem,
          span: { start: 12, end: 19 },
          children: [
            {
              type: 'listItem',
              task: { checked: false, span: { start: 14, end: 17 } },
              span: { start: 12, end: 19 },
              children: [paragraph('a', 18)],
            },
          ],
        },
      ],
    });
  });

  it('keeps a wiki link right after the marker in the paragraph and as an occurrence with its original span', () => {
    const source = '- [x] [[A]] and [[B|b]]';
    const [list] = blocks(source) as [ListNode];
    const item = list.children[0] as ListItemNode;

    expect(item.task).toEqual({ checked: true, span: { start: 2, end: 5 } });
    expect(item.children.map((child) => [child.type, child.span])).toEqual([
      ['paragraph', { start: 6, end: 23 }],
    ]);
    expect(targets(source)).toEqual([
      ['A', 6, 11],
      ['B', 16, 23],
    ]);
    expect(list).toEqual({
      type: 'list',
      ordered: false,
      start: null,
      tight: true,
      span: { start: 0, end: 23 },
      children: [
        {
          type: 'listItem',
          task: { checked: true, span: { start: 2, end: 5 } },
          span: { start: 0, end: 23 },
          children: [
            {
              type: 'paragraph',
              span: { start: 6, end: 23 },
              children: [
                {
                  type: 'wikiLink',
                  span: { start: 6, end: 11 },
                  children: [text('A', 8)],
                },
                text(' and ', 11),
                {
                  type: 'wikiLink',
                  span: { start: 16, end: 23 },
                  children: [text('B|b', 18)],
                },
              ],
            },
          ],
        },
      ],
    });
  });

  const taskContent = fc
    .array(fc.constantFrom('a', ' ', '\t', '[', ']', '[[A]]', '`', 'x', '\n  b', '\n\n  c'), {
      maxLength: 8,
    })
    .map((parts) => parts.join(''));
  const taskPrefix = fc.constantFrom('- ', '1. ', '> - ', '* a\n* ', '- a\n  - ', '> [!n]\n> - ');
  it('toggling the character at task.span.start + 1 between " ", "x" and "X" flips only checked (property)', () => {
    const normalized = (source: string) =>
      JSON.stringify(parseMarkdown(source), (key, value: unknown) =>
        key === 'checked' ? 'toggled' : value,
      );

    fc.assert(
      fc.property(taskPrefix, fc.constantFrom(' ', 'x', 'X'), taskContent, (start, mark, rest) => {
        const source = `${start}[${mark}] ${rest}`;
        const tasks = nodesOfType<ListItemNode>(source, 'listItem').filter(
          (item) => item.task !== null && item.task !== undefined,
        );
        fc.pre(tasks.length === 1);
        const task = tasks[0]?.task as NonNullable<ListItemNode['task']>;
        expect(source.slice(task.span.start, task.span.end)).toBe(`[${mark}]`);
        expect(spanViolations(source, parseMarkdown(source), parseMarkdown(source).span)).toEqual(
          [],
        );

        for (const other of [' ', 'x', 'X']) {
          const toggled = `${source.slice(0, task.span.start + 1)}${other}${source.slice(task.span.start + 2)}`;
          const toggledTask = nodesOfType<ListItemNode>(toggled, 'listItem').find(
            (item) => item.task !== null,
          )?.task;

          expect(normalized(toggled)).toBe(normalized(source));
          expect(toggledTask).toEqual({ checked: other !== ' ', span: task.span });
        }
      }),
      runs(20261220, 400),
    );
  });

  it('MD-F.3 reach (fc.statistics): the fc.pre filter of the task property keeps most inputs', () => {
    const shares = reach(
      fc.tuple(taskPrefix, fc.constantFrom(' ', 'x', 'X'), taskContent),
      ([start, mark, rest]) => {
        const source = `${start}[${mark}] ${rest}`;
        const tasks = nodesOfType<ListItemNode>(source, 'listItem').filter(
          (item) => item.task !== null && item.task !== undefined,
        );
        return [
          `tasks: ${Math.min(tasks.length, 2)}${tasks.length >= 2 ? '+' : ''}`,
          `prefix: ${start.replace(/\n/g, '\\n')}`,
        ];
      },
      runs(20261220, 400),
    );
    expect(share(shares, 'tasks: 1')).toBeGreaterThan(60);
    expect(shareOf(shares, 'prefix: ')).toBeGreaterThan(99);
  });
});

describe('MD-02a.4: callout titles (D-073 Q-3 as amended by D-084)', () => {
  it('takes the rest of the [!type] line as title inlines; formatting syntax stays inline structure of the title', () => {
    const source = '> [!tip] `c` <b>x</b> \\* end';
    const [callout] = blocks(source) as [CalloutNode];

    expect(callout).toEqual({
      type: 'callout',
      calloutType: 'tip',
      fold: null,
      title: [
        { type: 'inlineCode', value: 'c', span: { start: 9, end: 12 } },
        text(' ', 12),
        { type: 'htmlInline', value: '<b>', span: { start: 13, end: 16 } },
        text('x', 16),
        { type: 'htmlInline', value: '</b>', span: { start: 17, end: 21 } },
        text(' ', 21),
        { type: 'escape', value: '*', span: { start: 22, end: 24 } },
        text(' end', 24),
      ],
      titleSpan: { start: 9, end: 28 },
      span: { start: 0, end: 28 },
      children: [],
    });
  });

  it('still finds wiki links of the title and the body with their original spans; the title covers only its line', () => {
    const source = '> [!tip] See [[A]] and [[B|b]]\n> body [[C]]';
    const [callout] = blocks(source) as [CalloutNode];

    expect(callout.titleSpan).toEqual({ start: 9, end: 30 });
    expect(source.slice(9, 30)).toBe('See [[A]] and [[B|b]]');
    expect(callout.children.map((child) => [child.type, child.span])).toEqual([
      ['paragraph', { start: 33, end: 43 }],
    ]);
    expect(targets(source)).toEqual([
      ['A', 13, 18],
      ['B', 23, 30],
      ['C', 38, 43],
    ]);
  });

  it('has title null and titleSpan null for a marker without title text; the body starts on the next line', () => {
    expect(blocks('> [!note]\n> body')).toEqual([
      {
        type: 'callout',
        calloutType: 'note',
        fold: null,
        title: null,
        titleSpan: null,
        span: { start: 0, end: 16 },
        children: [paragraph('body', 12)],
      },
    ]);
    for (const source of ['> [!note]', '> [!note]   ', '> [!note]\t']) {
      expect([source, blocks(source)]).toEqual([
        source,
        [
          {
            type: 'callout',
            calloutType: 'note',
            fold: null,
            title: null,
            titleSpan: null,
            span: { start: 0, end: 9 },
            children: [],
          },
        ],
      ]);
    }
  });

  it('reads the fold signs before the title', () => {
    for (const fold of ['+', '-'] as const) {
      expect(blocks(`> [!faq]${fold} Why`)).toEqual([
        {
          type: 'callout',
          calloutType: 'faq',
          fold,
          title: [text('Why', 10)],
          titleSpan: { start: 10, end: 13 },
          span: { start: 0, end: 13 },
          children: [],
        },
      ]);
    }
  });

  it('continues the body lazily after the title line', () => {
    for (const [source, title, titleSpan] of [
      ['> [!note] T\nlazy', [text('T', 10)], { start: 10, end: 11 }],
      ['> [!note]\nlazy', null, null],
    ] as const) {
      const start = source.indexOf('lazy');
      expect([source, blocks(source)]).toEqual([
        source,
        [
          {
            type: 'callout',
            calloutType: 'note',
            fold: null,
            title,
            titleSpan,
            span: { start: 0, end: start + 4 },
            children: [paragraph('lazy', start)],
          },
        ],
      ]);
    }
  });

  it('nests callouts, each with its own title, and lets a list follow the marker line', () => {
    expect(blocks('> [!a] A\n> > [!b] B\n> > body')).toEqual([
      {
        type: 'callout',
        calloutType: 'a',
        fold: null,
        title: [text('A', 7)],
        titleSpan: { start: 7, end: 8 },
        span: { start: 0, end: 28 },
        children: [
          {
            type: 'callout',
            calloutType: 'b',
            fold: null,
            title: [text('B', 18)],
            titleSpan: { start: 18, end: 19 },
            span: { start: 11, end: 28 },
            children: [paragraph('body', 24)],
          },
        ],
      },
    ]);
    const [callout] = blocks('> [!note]\n> - x') as [CalloutNode];
    expect([callout.title, callout.children.map((child) => [child.type, child.span])]).toEqual([
      null,
      [['list', { start: 12, end: 15 }]],
    ]);
  });
});

describe('MD-02a.7: trailing blank lines of indented code (C2, MD-A survivor #836)', () => {
  it('drops trailing lines that hold only spaces even when they keep four or more columns of indentation', () => {
    for (const source of ['    code\n      ', '    code\n      \n', '    code\n        \n    ']) {
      expect([source, blocks(source)]).toEqual([
        source,
        [
          {
            type: 'codeBlock',
            fenced: false,
            value: 'code\n',
            info: null,
            language: null,
            span: { start: 0, end: 8 },
          },
        ],
      ]);
    }
  });
});
