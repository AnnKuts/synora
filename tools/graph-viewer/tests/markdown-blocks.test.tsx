import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isValidElement, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SynoraEngine } from '../../../src/index.js';
import type {
  BlockNode,
  CodeBlockNode,
  DocumentNode,
  ListNode,
} from '../../../src/markdown/ast.js';
import { parseMarkdown } from '../../../src/markdown/markdown-parser.js';
import { MarkdownView } from '../src/components/MarkdownView.js';
import { NoteService } from '../note-service.js';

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

interface Checkbox {
  checked: boolean;
  disabled: boolean;
  toggle: () => void;
}

function checkboxes(text: string): { boxes: Checkbox[]; saved: string[] } {
  const saved: string[] = [];
  const root = MarkdownView({ text, onToggleTask: (next) => saved.push(next) });
  const boxes: Checkbox[] = [];
  const pending: ReactNode[] = [root];
  while (pending.length > 0) {
    const node = pending.pop();
    if (Array.isArray(node)) {
      for (let index = node.length - 1; index >= 0; index--) pending.push(node[index]);
      continue;
    }
    if (!isValidElement(node)) continue;
    const element = node as ReactElement<{
      children?: ReactNode;
      checked?: boolean;
      disabled?: boolean;
      onChange?: () => void;
    }>;
    if (element.type === 'input') {
      boxes.push({
        checked: element.props.checked === true,
        disabled: element.props.disabled === true,
        toggle: () => element.props.onChange?.(),
      });
    }
    pending.push(element.props.children);
  }
  return { boxes, saved };
}

function markerOffsets(text: string): number[] {
  const offsets: number[] = [];
  for (let at = text.indexOf('['); at !== -1; at = text.indexOf('[', at + 1)) {
    if (text[at + 2] === ']' && ' xX'.includes(text[at + 1] ?? '-')) offsets.push(at + 1);
  }
  return offsets;
}

function differences(before: string, after: string): number[] {
  expect(after.length).toBe(before.length);
  const at: number[] = [];
  for (let index = 0; index < before.length; index++) {
    if (before.charCodeAt(index) !== after.charCodeAt(index)) at.push(index);
  }
  return at;
}

const FLIP = { ' ': 'x', x: ' ', X: ' ' };

describe('MD-04b.2 a checkbox toggles exactly one code unit at task.span.start + 1', () => {
  const containers: [string, string][] = [
    ['bullet', '- [ ] one\n- [x] two\n* [X] three\n+ [ ] four'],
    ['ordered', '1. [ ] one\n2) [x] two\n10. [X] ten'],
    ['nested', '- [ ] outer\n  - [x] inner\n    1. [ ] deeper\n- [ ] after'],
    ['quoted', '> - [ ] quoted\n> - [x] also\n>\n> > - [X] nested quote'],
    ['callout', '> [!todo] Tasks [ ] title\n> - [ ] in callout\n> - [x] done\n> 1. [ ] ordered'],
    ['list in callout in list', '- [ ] top\n  > [!note]\n  > - [x] inside'],
  ];
  const endings: [string, string][] = [
    ['LF', '\n'],
    ['CRLF', '\r\n'],
    ['CR', '\r'],
  ];

  for (const [container, lf] of containers) {
    for (const [name, ending] of endings) {
      it(`${container} items with ${name} line endings`, () => {
        const text = `${lf.replaceAll('\n', ending)}${ending}trailing [x]`;
        const expected = markerOffsets(text).slice(0, -1);
        const ignored = container === 'callout' ? 1 : 0;
        const tasks = expected.slice(ignored);
        const { boxes, saved } = checkboxes(text);
        expect(boxes).toHaveLength(tasks.length);
        boxes.forEach((box, index) => {
          expect(box.disabled).toBe(false);
          box.toggle();
          const offset = tasks[index] ?? -1;
          expect(differences(text, saved[index] ?? '')).toEqual([offset]);
          expect(saved[index]?.[offset]).toBe(FLIP[text[offset] as keyof typeof FLIP]);
        });
      });
    }
  }

  it('keeps other tasks, trailing text and literal brackets on the same and adjacent lines', () => {
    const text = '- [ ] a [x] b [ ]\n- [x] c\n\tmore [ ] text\n- [ ] d [X]';
    const tasks = [3, 21, 44];
    const { boxes, saved } = checkboxes(text);
    expect(boxes.map((box) => box.checked)).toEqual([false, true, false]);
    boxes.forEach((box, index) => {
      box.toggle();
      const offset = tasks[index] ?? -1;
      expect(differences(text, saved[index] ?? '')).toEqual([offset]);
      expect(saved[index]?.[offset]).toBe(FLIP[text[offset] as keyof typeof FLIP]);
    });
    expect(saved).toEqual([
      '- [x] a [x] b [ ]\n- [x] c\n\tmore [ ] text\n- [ ] d [X]',
      '- [ ] a [x] b [ ]\n- [ ] c\n\tmore [ ] text\n- [ ] d [X]',
      '- [ ] a [x] b [ ]\n- [x] c\n\tmore [ ] text\n- [x] d [X]',
    ]);
  });

  it('ignores bracket text that is not a task: plain items, paragraphs, code and empty items', () => {
    const text = '- [y] no\n- plain [ ]\n\n[ ] paragraph\n\n```\n- [ ] code\n```\n\n- [x] yes';
    const { boxes, saved } = checkboxes(text);
    expect(boxes).toHaveLength(1);
    boxes[0]?.toggle();
    expect(differences(text, saved[0] ?? '')).toEqual([text.lastIndexOf('[x]') + 1]);
  });

  it('renders items the parser reads with task: null without a checkbox and with their bracket text', () => {
    const cases: [string, string][] = [
      ['- [ ]', '<ul><li><p>[ ]</p></li></ul>'],
      ['- [ ]x', '<ul><li><p>[ ]x</p></li></ul>'],
      ['- [ ]  ', '<ul><li><p>[ ]</p></li></ul>'],
      ['1. [x]', '<ol><li><p>[x]</p></li></ol>'],
      ['- [x]text', '<ul><li><p>[x]text</p></li></ul>'],
    ];
    for (const [text, html] of cases) {
      const list = firstBlock(text, 'list') as ListNode;
      expect(list.children.map((item) => item.task)).toEqual([null]);
      expect(
        renderToStaticMarkup(<MarkdownView text={text} onToggleTask={() => undefined} />),
      ).toBe(`<div class="markdown">${html}</div>`);
    }
  });

  it('disables the checkbox of a hand-built task whose span is not exactly a task marker', () => {
    const source = '- [ ] a';
    const item = (span: { start: number; end: number }): DocumentNode => ({
      type: 'document',
      span: { start: 0, end: 7 },
      children: [
        {
          type: 'list',
          ordered: false,
          start: null,
          tight: true,
          span: { start: 0, end: 7 },
          children: [
            {
              type: 'listItem',
              task: { checked: false, span },
              span: { start: 0, end: 7 },
              children: [
                {
                  type: 'paragraph',
                  span: { start: 6, end: 7 },
                  children: [{ type: 'text', value: 'a', span: { start: 6, end: 7 } }],
                },
              ],
            },
          ],
        },
      ],
    });
    const render = () =>
      renderToStaticMarkup(<MarkdownView text={source} onToggleTask={() => undefined} />);
    override.document = item({ start: 2, end: 5 });
    expect(render()).not.toContain('disabled');
    for (const span of [
      { start: 1, end: 4 },
      { start: 2, end: 6 },
      { start: 3, end: 6 },
    ]) {
      override.document = item(span);
      expect(render()).toContain('disabled=""');
    }
  });

  it('disables every checkbox without a toggle handler', () => {
    const html = renderToStaticMarkup(<MarkdownView text={'- [ ] a\n> - [x] b'} />);
    expect(html.match(/type="checkbox"/g)).toHaveLength(2);
    expect(html.match(/disabled=""/g)).toHaveLength(2);
  });
});

function firstBlock<T extends BlockNode['type']>(
  text: string,
  type: T,
): Extract<BlockNode, { type: T }> {
  const pending: BlockNode[] = [...parseMarkdown(text).children].reverse();
  for (let block = pending.pop(); block !== undefined; block = pending.pop()) {
    if (block.type === type) return block as Extract<BlockNode, { type: T }>;
    if (block.type === 'blockQuote' || block.type === 'callout') {
      pending.push(...[...block.children].reverse());
    }
  }
  throw new Error(`no ${type} node`);
}

describe('MD-04b.5 ordered list start and code language come from the AST', () => {
  it('writes <ol start> only when the list does not start at 1', () => {
    expect((firstBlock('3. a\n4. b', 'list') as ListNode).start).toBe(3);
    expect(renderToStaticMarkup(<MarkdownView text={'3. a\n4. b'} />)).toBe(
      '<div class="markdown"><ol start="3"><li><p>a</p></li><li><p>b</p></li></ol></div>',
    );
    expect(renderToStaticMarkup(<MarkdownView text={'0) zero'} />)).toBe(
      '<div class="markdown"><ol start="0"><li><p>zero</p></li></ol></div>',
    );
    expect(renderToStaticMarkup(<MarkdownView text={'1. one\n\n- bullet'} />)).toBe(
      '<div class="markdown"><ol><li><p>one</p></li></ol><ul><li><p>bullet</p></li></ul></div>',
    );
    expect(renderToStaticMarkup(<MarkdownView text={'> 007. [ ] q'} />)).toContain(
      '<blockquote><ol start="7"><li class="task-item">',
    );
  });

  it('labels a fenced block with node.language, decoded and taken from the first word of the info', () => {
    const cases: [string, string][] = [
      ['```ts\nx\n```', 'ts'],
      ['a\n\n  ~~~ python\nx\n  ~~~', 'python'],
      ['````js title="a"\nx\n````', 'js'],
      ['```c\\+\\+ extra\nx\n```', 'c++'],
      ['```\nx\n```', 'Plain text'],
      ['> ```rust\n> x\n> ```', 'rust'],
    ];
    for (const [text, label] of cases) {
      const node = firstBlock(text, 'codeBlock') as CodeBlockNode;
      expect(node.language ?? 'Plain text').toBe(label);
      expect(renderToStaticMarkup(<MarkdownView text={text} />)).toContain(
        `<span class="md-code-language">${label}</span>`,
      );
    }
  });
});

describe('MD-04b.1 no presentation-layer parsing in the viewer sources', () => {
  const root = join(import.meta.dirname, '..', 'src');

  function sources(directory: string): string[] {
    return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) return sources(path);
      return /\.(ts|tsx)$/.test(entry.name) ? [path] : [];
    });
  }

  it('has no table layout, task marker, callout line or fence language re-parse', () => {
    const files = sources(root);
    expect(files.length).toBeGreaterThan(10);
    for (const name of [
      'tableLayout',
      'TASK_MARKER',
      'CALLOUT_LINE',
      'fenceLanguage',
      'OPENING_FENCE',
    ]) {
      expect(files.filter((file) => readFileSync(file, 'utf8').includes(name))).toEqual([]);
    }
    expect(files.map((file) => file.slice(root.length + 1))).not.toContain(
      join('editor', 'table.ts'),
    );
  });
});

describe('MD-04b.3 raw Markdown stays byte-identical through save and renameNote', () => {
  const roots: string[] = [];
  afterEach(async () => {
    for (const root of roots.splice(0)) {
      await rm(root, { recursive: true, force: true });
    }
  });

  const BLOCKS = [
    '﻿---',
    'tags: [x]',
    '---',
    '| a | b |',
    '|:-|-:|',
    '| [[T]] | `p\\|q` | extra |',
    '',
    '3. [ ] task [[T]]',
    '   - [X] nested',
    '',
    '> [!todo] Title %%hidden [[T]]%%',
    '> - [x] in callout',
    '',
    '```c\\+\\+ info',
    '[[T]]',
    '```',
    '%%',
    'block [[T]]',
    '%%',
    '<div>raw</div>',
    '',
  ].join('\r\n');

  it('saves an unchanged block-rich CRLF note byte for byte and a toggle changes one byte', async () => {
    const root = await mkdtemp(join(tmpdir(), 'synora-blocks-'));
    roots.push(root);
    await writeFile(join(root, 'T.md'), 't');
    await writeFile(join(root, 'N.md'), BLOCKS);
    const engine = new SynoraEngine();
    await engine.build(root);
    const service = new NoteService(engine, root, 'vault');
    const opened = await service.read('N.md');
    if (!opened.ok) throw new Error(opened.message);

    const unchanged = await service.save('N.md', opened.note.content, opened.note.baseline);
    if (!unchanged.ok) throw new Error('save failed');
    expect(await readFile(join(root, 'N.md'), 'utf8')).toBe(BLOCKS);

    const head = unchanged.note.content.slice(0, unchanged.note.bodyStart);
    const body = unchanged.note.content.slice(unchanged.note.bodyStart);
    const { boxes, saved } = checkboxes(body);
    expect(boxes).toHaveLength(3);
    boxes[1]?.toggle();
    const toggled = await service.save('N.md', head + (saved[0] ?? ''), unchanged.note.baseline);
    expect(toggled.ok).toBe(true);
    const disk = await readFile(join(root, 'N.md'), 'utf8');
    expect(differences(BLOCKS, disk)).toEqual([BLOCKS.indexOf('[X]') + 1]);
    expect(disk).toBe(BLOCKS.replace('[X]', '[ ]'));
  });

  it('renameNote moves the note unchanged and rewrites only visible link targets elsewhere', async () => {
    const root = await mkdtemp(join(tmpdir(), 'synora-blocks-'));
    roots.push(root);
    const target = BLOCKS.replaceAll('[[T]]', '[[N]]');
    await writeFile(join(root, 'T.md'), target);
    await writeFile(join(root, 'N.md'), BLOCKS);
    const engine = new SynoraEngine();
    await engine.build(root);
    await engine.renameNote('T.md', 'U.md');

    expect(await readFile(join(root, 'U.md'), 'utf8')).toBe(target);
    expect(await readFile(join(root, 'N.md'), 'utf8')).toBe(
      BLOCKS.replace('| [[T]] |', '| [[U]] |').replace('task [[T]]', 'task [[U]]'),
    );
  });
});
