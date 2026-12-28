import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseNote } from '../../../src/knowledge/knowledge-parser.js';
import type { BlockNode } from '../../../src/markdown/ast.js';
import { parseMarkdown } from '../../../src/markdown/markdown-parser.js';
import {
  abbreviationBefore,
  continuation,
  continuationPrefix,
  expandableAbbreviation,
  refusal,
  slashOpensMenu,
  snippetZone,
} from '../src/snippets/context.js';
import { SNIPPETS, type Snippet, snippetByAbbreviation } from '../src/snippets/definitions.js';
import { replaceText } from '../src/snippets/insert-text.js';
import { filterSnippets, firstEnabled, menuPlacement, moveActive } from '../src/snippets/menu.js';
import { type Expansion, expandTemplate, indentExpansion } from '../src/snippets/template.js';

const snippet = (abbreviation: string): Snippet => {
  const found = snippetByAbbreviation(abbreviation);
  if (found === undefined) throw new Error(abbreviation);
  return found;
};

const stopTexts = ({ text, stops }: Expansion) =>
  stops.map((stop) => [stop.index, text.slice(stop.start, stop.end)]);

const body = (abbreviation: string) => expandTemplate(snippet(abbreviation).body).text;

const typed = (before: string, abbreviation: string, after = '') => {
  const text = before + abbreviation + after;
  const start = before.length;
  const end = start + abbreviation.length;
  const chosen = snippet(abbreviation);
  const expansion = indentExpansion(
    expandTemplate(chosen.body),
    continuation(chosen, text, start, end),
  );
  return {
    refusal: refusal(chosen, text, start, end),
    result: text.slice(0, start) + expansion.text + text.slice(end),
    stops: expansion.stops.map((stop) => ({
      ...stop,
      start: stop.start + start,
      end: stop.end + start,
    })),
  };
};

const strip = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(strip);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => key !== 'span' && !key.endsWith('Span'))
      .map(([key, inner]) => [key, strip(inner)]),
  );
};

const blocks = (text: string) => strip(parseMarkdown(text).children) as BlockNode[];

const textCell = (value: string) => ({
  type: 'tableCell',
  children: [{ type: 'text', value }],
});
const emptyCell = { type: 'tableCell', children: [] };
const snippetTable = {
  type: 'table',
  align: [null, null],
  header: { type: 'tableRow', cells: [textCell('Column'), textCell('Column')] },
  rows: [{ type: 'tableRow', cells: [emptyCell, emptyCell] }],
};
const paragraph = (value: string) => ({ type: 'paragraph', children: [{ type: 'text', value }] });
const item = (children: unknown[]) => ({ type: 'listItem', task: null, children });
const orderedList = {
  type: 'list',
  ordered: true,
  start: 1,
  tight: true,
  children: [item([paragraph('Item')]), item([paragraph('Item')])],
};
const quote = { type: 'blockQuote', children: [paragraph('Quote')] };
const fence = {
  type: 'codeBlock',
  fenced: true,
  value: 'code\n',
  info: 'language',
  language: 'language',
};
const bullet = (children: unknown[]) => ({
  type: 'list',
  ordered: false,
  start: null,
  tight: true,
  children: [item(children)],
});
const numbered = (children: unknown[]) => ({
  type: 'list',
  ordered: true,
  start: 1,
  tight: true,
  children: [item(children)],
});

describe('DST-S1 snippet definitions', () => {
  it('keeps the six x7 snippets byte-for-byte: bodies, places, hints', () => {
    expect(
      SNIPPETS.slice(0, 6).map(({ abbreviation, place, body }) => [abbreviation, place, body]),
    ).toEqual([
      [
        ';note',
        'empty-note',
        '---\ntitle: "${1:Note title}"\naliases: [${2}]\ntags: [${3}]\n---\n\n# ${4:Note title}\n\n$0',
      ],
      [
        ';meta',
        'document-start',
        '---\ntitle: "${1:Note title}"\naliases: [${2}]\ntags: [${3}]\n---\n$0',
      ],
      [';link', 'inline', '[[${1:Note}]]$0'],
      [';todo', 'line-start', '- [ ] ${1:Task}\n- [ ] ${2:Task}\n$0'],
      [';code', 'line-start', '```${1:language}\n${2:code}\n```\n$0'],
      [';callout', 'line-start', '> [!${1:note}] ${2:Title}\n> ${3:Text}\n$0'],
    ]);
  });

  it('gives the twelve new snippets the planned places and bodies', () => {
    expect(
      SNIPPETS.slice(6).map(({ abbreviation, place, body }) => [abbreviation, place, body]),
    ).toEqual([
      [';table', 'line-start', '| ${1:Column} | ${2:Column} |\n| --- | --- |\n| ${3} | ${4} |\n$0'],
      [';img', 'inline', '![${1:alt}](${2:image.png})$0'],
      [';url', 'inline', '[${1:text}](${2:https://example.com})$0'],
      [';alias', 'inline', '[[${1:Note}|${2:Label}]]$0'],
      [';anchor', 'inline', '[[${1:Note}#${2:Heading}]]$0'],
      [';mark', 'inline', '==${1:text}==$0'],
      [';comment', 'inline', '%%${1:comment}%%$0'],
      [';hidden', 'line-start', '%%\n${1:comment}\n%%\n$0'],
      [';quote', 'line-start', '> ${1:Quote}\n$0'],
      [';hr', 'line-start', '***\n\n$0'],
      [';ol', 'line-start', '1. ${1:Item}\n2. ${2:Item}\n$0'],
      [';h', 'line-start', '## ${1:Heading}\n$0'],
    ]);
  });

  it('marks exactly ;table, ;quote, ;code and ;ol as container-aware (D-116 Q-S2)', () => {
    expect(SNIPPETS.filter((s) => s.containers === true).map((s) => s.abbreviation)).toEqual([
      ';code',
      ';table',
      ';quote',
      ';ol',
    ]);
  });

  it('uses lowercase abbreviations only and hints at vault paths for ;img', () => {
    for (const { abbreviation } of SNIPPETS) {
      expect(abbreviation).toMatch(/^;[a-z]+$/);
    }
    expect(snippet(';img').hints?.[2]).toBe(
      'Use a path inside the vault; web images show only the alt text.',
    );
  });
});

describe('DST-S1 template expansion of the new bodies', () => {
  it('expands every new body with its stops in order and the final position last', () => {
    const expected: Record<string, [string, (string | number)[][]]> = {
      ';table': [
        '| Column | Column |\n| --- | --- |\n|  |  |\n',
        [
          [1, 'Column'],
          [2, 'Column'],
          [3, ''],
          [4, ''],
          [0, ''],
        ],
      ],
      ';img': [
        '![alt](image.png)',
        [
          [1, 'alt'],
          [2, 'image.png'],
          [0, ''],
        ],
      ],
      ';url': [
        '[text](https://example.com)',
        [
          [1, 'text'],
          [2, 'https://example.com'],
          [0, ''],
        ],
      ],
      ';alias': [
        '[[Note|Label]]',
        [
          [1, 'Note'],
          [2, 'Label'],
          [0, ''],
        ],
      ],
      ';anchor': [
        '[[Note#Heading]]',
        [
          [1, 'Note'],
          [2, 'Heading'],
          [0, ''],
        ],
      ],
      ';mark': [
        '==text==',
        [
          [1, 'text'],
          [0, ''],
        ],
      ],
      ';comment': [
        '%%comment%%',
        [
          [1, 'comment'],
          [0, ''],
        ],
      ],
      ';hidden': [
        '%%\ncomment\n%%\n',
        [
          [1, 'comment'],
          [0, ''],
        ],
      ],
      ';quote': [
        '> Quote\n',
        [
          [1, 'Quote'],
          [0, ''],
        ],
      ],
      ';hr': ['***\n\n', [[0, '']]],
      ';ol': [
        '1. Item\n2. Item\n',
        [
          [1, 'Item'],
          [2, 'Item'],
          [0, ''],
        ],
      ],
      ';h': [
        '## Heading\n',
        [
          [1, 'Heading'],
          [0, ''],
        ],
      ],
    };
    for (const [abbreviation, [text, stops]] of Object.entries(expected)) {
      const expansion = expandTemplate(snippet(abbreviation).body);
      expect(expansion.text, abbreviation).toBe(text);
      expect(stopTexts(expansion), abbreviation).toEqual(stops);
      expect(expansion.stops.at(-1)?.start, abbreviation).toBe(text.length);
    }
    const table = expandTemplate(snippet(';table').body);
    expect(table.stops.slice(2, 4).map((s) => s.start)).toEqual([36, 39]);
  });

  it('prefixes every inserted line after the first and shifts the stops with it', () => {
    const expansion = indentExpansion(expandTemplate('A ${1:one}\nB ${2:two}\n$0'), '> ');
    expect(expansion).toEqual({
      text: 'A one\n> B two\n> ',
      stops: [
        { index: 1, start: 2, end: 5 },
        { index: 2, start: 10, end: 13 },
        { index: 0, start: 16, end: 16 },
      ],
    });
    const plain = expandTemplate('x ${1:y}');
    expect(indentExpansion(plain, '')).toBe(plain);
  });
});

describe('DST-S1 no-snippet zones', () => {
  it('finds code, frontmatter and comment zones and nothing in ordinary text', () => {
    const frontmatter = '---\ntitle: a\n---\nBody';
    expect(snippetZone(frontmatter, 0)).toBeNull();
    expect(snippetZone(frontmatter, 4)).toBe('frontmatter');
    expect(snippetZone(frontmatter, 15)).toBe('frontmatter');
    expect(snippetZone(frontmatter, 17)).toBeNull();
    expect(snippetZone('---\ntitle: a\n', 13)).toBeNull();
    expect(snippetZone('---\n```\n---\nx', 12)).toBeNull();

    const block = 'a\n%%\nhidden\n%%\nafter';
    expect(snippetZone(block, 5)).toBe('comment');
    expect(snippetZone(block, 4)).toBe('comment');
    expect(snippetZone(block, 2)).toBeNull();
    expect(snippetZone(block, 15)).toBeNull();
    expect(snippetZone('%%\nunclosed', 3)).toBeNull();
    expect(snippetZone('%%\nx %% tail', 11)).toBeNull();
    expect(snippetZone('%%\nx %% tail', 4)).toBe('comment');

    expect(snippetZone('a %%x y%% b', 5)).toBe('comment');
    expect(snippetZone('a %%x y%% b', 10)).toBeNull();
    expect(snippetZone('a %%x', 5)).toBeNull();

    expect(snippetZone('```\n%%\n```\nx', 11)).toBeNull();
    expect(snippetZone('%%\n```\n%%\nx', 10)).toBeNull();
    expect(snippetZone('```\nx', 4)).toBe('code');
    expect(snippetZone('a `b', 4)).toBe('code');
  });

  it('refuses snippets inside closed frontmatter and comments; an unterminated block is body text', () => {
    expect(refusal(snippet(';link'), '---\na: ;link\n---\n', 7, 12)).toBe(
      'Snippets are not inserted inside frontmatter.',
    );
    expect(refusal(snippet(';hidden'), '%%\n;hidden\n%%', 3, 10)).toBe(
      'Snippets are not inserted inside comments.',
    );
    expect(refusal(snippet(';mark'), 'a %%b ;mark%%', 6, 11)).toBe(
      'Snippets are not inserted inside comments.',
    );
    expect(refusal(snippet(';link'), '---\na: 1\n---\n;link', 13, 18)).toBeNull();
    expect(slashOpensMenu('---\na: /', 8)).toBe(true);
    expect(slashOpensMenu('---\na: /\n---\n', 8)).toBe(false);
    expect(slashOpensMenu('%%\n/\n%%', 4)).toBe(false);
    expect(slashOpensMenu('%%\nx\n%%\n/', 9)).toBe(true);
  });

  it('refuses the new line snippets mid-line and accepts the inline ones anywhere', () => {
    for (const abbreviation of [';table', ';hidden', ';quote', ';hr', ';ol', ';h']) {
      expect(typed('text ', abbreviation).refusal, abbreviation).toBe(
        'Only at the start of a line.',
      );
      expect(typed('text\n', abbreviation).refusal, abbreviation).toBeNull();
    }
    for (const abbreviation of [';img', ';url', ';alias', ';anchor', ';mark', ';comment']) {
      expect(typed('text ', abbreviation).refusal, abbreviation).toBeNull();
      expect(typed('```\n', abbreviation).refusal, abbreviation).toBe(
        'Snippets are not inserted inside code.',
      );
    }
  });
});

describe('DST-S1 container-aware line snippets (D-116 Q-S2)', () => {
  it('derives the continuation prefix of quote and list markers', () => {
    expect(continuationPrefix('> ')).toBe('> ');
    expect(continuationPrefix('>')).toBe('>');
    expect(continuationPrefix('- ')).toBe('  ');
    expect(continuationPrefix('* ')).toBe('  ');
    expect(continuationPrefix('1. ')).toBe('   ');
    expect(continuationPrefix('10) ')).toBe('    ');
    expect(continuationPrefix('> - ')).toBe('>   ');
    expect(continuationPrefix('  - ')).toBe('    ');
    expect(continuationPrefix('> > ')).toBe('> > ');
    expect(continuationPrefix('-    ')).toBe('     ');
    expect(continuationPrefix('-     ')).toBeNull();
    expect(continuationPrefix('- [ ] ')).toBeNull();
    expect(continuationPrefix('a ')).toBeNull();
    expect(continuationPrefix('  ')).toBeNull();
    expect(continuationPrefix('')).toBeNull();
  });

  it('accepts only ;table, ;quote, ;code and ;ol after a container marker', () => {
    for (const prefix of ['> ', '- ', '1. ', '> - ']) {
      for (const abbreviation of [';table', ';quote', ';code', ';ol']) {
        expect(typed(prefix, abbreviation).refusal, prefix + abbreviation).toBeNull();
      }
      for (const abbreviation of [';todo', ';callout', ';hidden', ';hr', ';h']) {
        expect(typed(prefix, abbreviation).refusal, prefix + abbreviation).toBe(
          'Only at the start of a line.',
        );
      }
    }
    expect(typed('- [ ] ', ';table').refusal).toBe('Only at the start of a line.');
    expect(typed('text ', ';code').refusal).toBe('Only at the start of a line.');
    expect(continuation(snippet(';todo'), '> ;todo', 2, 7)).toBe('');
    expect(continuation(snippet(';code'), ';code', 0, 5)).toBe('');
  });

  it('keeps every inserted line inside the blockquote and checks the AST', () => {
    const table = typed('> ', ';table');
    expect(table.result).toBe('> | Column | Column |\n> | --- | --- |\n> |  |  |\n> ');
    expect(blocks(table.result)).toEqual([{ type: 'blockQuote', children: [snippetTable] }]);
    expect(
      table.stops.map((stop) => [stop.index, table.result.slice(stop.start, stop.end)]),
    ).toEqual([
      [1, 'Column'],
      [2, 'Column'],
      [3, ''],
      [4, ''],
      [0, ''],
    ]);
    expect(table.stops.at(-1)?.start).toBe(table.result.length);

    expect(typed('> ', ';quote').result).toBe('> > Quote\n> ');
    expect(blocks(typed('> ', ';quote').result)).toEqual([
      { type: 'blockQuote', children: [quote] },
    ]);
    expect(typed('> ', ';code').result).toBe('> ```language\n> code\n> ```\n> ');
    expect(blocks(typed('> ', ';code').result)).toEqual([
      { type: 'blockQuote', children: [fence] },
    ]);
    expect(typed('> ', ';ol').result).toBe('> 1. Item\n> 2. Item\n> ');
    expect(blocks(typed('> ', ';ol').result)).toEqual([
      { type: 'blockQuote', children: [orderedList] },
    ]);
  });

  it('indents every inserted line to the list item content and checks the AST', () => {
    expect(typed('- ', ';table').result).toBe(
      '- | Column | Column |\n  | --- | --- |\n  |  |  |\n  ',
    );
    expect(blocks(typed('- ', ';table').result)).toEqual([bullet([snippetTable])]);
    expect(typed('- ', ';code').result).toBe('- ```language\n  code\n  ```\n  ');
    expect(blocks(typed('- ', ';code').result)).toEqual([bullet([fence])]);
    expect(blocks(typed('- ', ';quote').result)).toEqual([bullet([quote])]);
    expect(blocks(typed('- ', ';ol').result)).toEqual([bullet([orderedList])]);

    expect(typed('1. ', ';code').result).toBe('1. ```language\n   code\n   ```\n   ');
    expect(blocks(typed('1. ', ';code').result)).toEqual([numbered([fence])]);
    expect(blocks(typed('1. ', ';table').result)).toEqual([numbered([snippetTable])]);
    expect(blocks(typed('1. ', ';quote').result)).toEqual([numbered([quote])]);
    expect(blocks(typed('1. ', ';ol').result)).toEqual([numbered([orderedList])]);
  });

  it('handles a list inside a blockquote and a nested list item', () => {
    expect(typed('> - ', ';table').result).toBe(
      '> - | Column | Column |\n>   | --- | --- |\n>   |  |  |\n>   ',
    );
    expect(blocks(typed('> - ', ';table').result)).toEqual([
      { type: 'blockQuote', children: [bullet([snippetTable])] },
    ]);
    expect(blocks(typed('> - ', ';code').result)).toEqual([
      { type: 'blockQuote', children: [bullet([fence])] },
    ]);
    const nested = typed('- a\n  - ', ';code');
    expect(nested.result).toBe('- a\n  - ```language\n    code\n    ```\n    ');
    expect(blocks(nested.result)).toEqual([
      bullet([{ type: 'paragraph', children: [{ type: 'text', value: 'a' }] }, bullet([fence])]),
    ]);
  });

  it('leaves the existing line-start expansion unchanged', () => {
    expect(typed('a\n', ';code').result).toBe('a\n```language\ncode\n```\n');
    expect(typed('', ';table').result).toBe(body(';table'));
  });
});

describe('DST-S1 ;h and ;hr do not interfere (D-116 Q-S4)', () => {
  it('expands the whole letter run before the caret, at the line end and before text', () => {
    expect(expandableAbbreviation(';h', 2)?.abbreviation).toBe(';h');
    expect(expandableAbbreviation(';hr', 3)?.abbreviation).toBe(';hr');
    expect(expandableAbbreviation(';h more', 2)?.abbreviation).toBe(';h');
    expect(expandableAbbreviation(';hr more', 3)?.abbreviation).toBe(';hr');
    expect(expandableAbbreviation('a\n;hidden', 9)?.abbreviation).toBe(';hidden');
  });

  it('never expands ;h while the caret is inside ;hr or ;hidden', () => {
    expect(abbreviationBefore(';hr', 2)?.abbreviation).toBe(';h');
    expect(expandableAbbreviation(';hr', 2)).toBeNull();
    expect(expandableAbbreviation(';hr more', 2)).toBeNull();
    expect(expandableAbbreviation(';hidden', 2)).toBeNull();
    expect(expandableAbbreviation(';h1', 2)?.abbreviation).toBe(';h');
  });

  it('gives each its own body: ;h a heading, ;hr a thematic break', () => {
    expect(blocks(typed('', ';h').result)).toEqual([
      { type: 'heading', level: 2, children: [{ type: 'text', value: 'Heading' }] },
    ]);
    expect(blocks(typed('', ';hr').result)).toEqual([{ type: 'thematicBreak' }]);
    expect(typed('', ';h', ' more').result).toBe('## Heading\n more');
    expect(typed('', ';hr', ' more').result).toBe('***\n\n more');
  });
});

describe('DST-S1 expanded snippets against the engine parser', () => {
  const note = (content: string) => parseNote({ relativePath: 'N.md', fileName: 'N.md', content });

  it(';table gives a table with two columns, an alignment row and an empty body row', () => {
    expect(blocks(body(';table'))).toEqual([snippetTable]);
    const aligned = body(';table').replace('| --- | --- |', '| :--- | ---: |');
    expect(parseMarkdown(aligned).children[0]).toMatchObject({
      type: 'table',
      align: ['left', 'right'],
    });
  });

  it(';img and ;url give an image and a link with their destinations', () => {
    expect(blocks(`See ${body(';img')}`)).toEqual([
      {
        type: 'paragraph',
        children: [
          { type: 'text', value: 'See ' },
          {
            type: 'image',
            destination: 'image.png',
            title: null,
            children: [{ type: 'text', value: 'alt' }],
          },
        ],
      },
    ]);
    expect(blocks(`See ${body(';url')}`)).toEqual([
      {
        type: 'paragraph',
        children: [
          { type: 'text', value: 'See ' },
          {
            type: 'link',
            destination: 'https://example.com',
            title: null,
            children: [{ type: 'text', value: 'text' }],
          },
        ],
      },
    ]);
  });

  it(';alias and ;anchor give one wiki link each with the label and the heading', () => {
    expect(note(`See ${body(';alias')}`).wikiLinks).toMatchObject([
      { raw: '[[Note|Label]]', target: 'Note', heading: null, label: 'Label' },
    ]);
    expect(note(`See ${body(';anchor')}`).wikiLinks).toMatchObject([
      { raw: '[[Note#Heading]]', target: 'Note', heading: 'Heading', label: null },
    ]);
  });

  it(';mark gives a highlight', () => {
    expect(blocks(`a ${body(';mark')}`)).toEqual([
      {
        type: 'paragraph',
        children: [
          { type: 'text', value: 'a ' },
          { type: 'highlight', children: [{ type: 'text', value: 'text' }] },
        ],
      },
    ]);
  });

  it(';comment and ;hidden hide their content, including wiki links', () => {
    expect(blocks(`a ${body(';comment')}`)).toEqual([
      {
        type: 'paragraph',
        children: [
          { type: 'text', value: 'a ' },
          { type: 'comment', value: 'comment' },
        ],
      },
    ]);
    expect(blocks(`a\n\n${body(';hidden')}`)).toEqual([
      paragraph('a'),
      { type: 'commentBlock', value: '\ncomment\n' },
    ]);
    const filled = `a ${body(';comment').replace('comment', '[[X]]')}\n\n${body(';hidden').replace('comment', '[[Y]]')}`;
    expect(note(filled).wikiLinks).toEqual([]);
  });

  it(';quote gives a blockquote, ;h a level-2 heading', () => {
    expect(blocks(body(';quote'))).toEqual([quote]);
    expect(blocks(`para\n${body(';h')}`)).toEqual([
      paragraph('para'),
      { type: 'heading', level: 2, children: [{ type: 'text', value: 'Heading' }] },
    ]);
  });

  it(';hr under a paragraph is a thematic break and never a Setext heading', () => {
    expect(blocks(`para\n${body(';hr')}`)).toEqual([paragraph('para'), { type: 'thematicBreak' }]);
    expect(blocks(body(';hr'))).toEqual([{ type: 'thematicBreak' }]);
  });

  it(';ol gives an ordered list starting at 1 that interrupts a paragraph', () => {
    expect(blocks(`para\n${body(';ol')}`)).toEqual([paragraph('para'), orderedList]);
  });
});

describe('DST-S1 menu helpers', () => {
  it('ranks abbreviation-prefix matches first and keeps the definition order otherwise', () => {
    expect(filterSnippets(SNIPPETS, 'h').map((s) => s.abbreviation)).toEqual([
      ';hidden',
      ';hr',
      ';h',
      ';note',
      ';meta',
      ';link',
      ';todo',
      ';table',
      ';img',
      ';alias',
      ';anchor',
      ';mark',
      ';comment',
      ';ol',
    ]);
  });

  it('puts ;code and ;comment before label matches for "co"', () => {
    expect(filterSnippets(SNIPPETS, 'co').map((s) => s.id)).toEqual(['code', 'comment', 'hidden']);
    expect(filterSnippets(SNIPPETS, '/hr').map((s) => s.id)).toEqual(['hr']);
  });

  it('starts on the first enabled entry and moves only between enabled entries', () => {
    const disabled = [true, false, true, false, false, true];
    expect(firstEnabled(disabled)).toBe(1);
    expect(firstEnabled([true, true])).toBe(0);
    expect(moveActive(disabled, 1, 'ArrowDown')).toBe(3);
    expect(moveActive(disabled, 4, 'ArrowDown')).toBe(1);
    expect(moveActive(disabled, 1, 'ArrowUp')).toBe(4);
    expect(moveActive(disabled, 3, 'ArrowUp')).toBe(1);
    expect(moveActive(disabled, 4, 'Home')).toBe(1);
    expect(moveActive(disabled, 1, 'End')).toBe(4);
    expect(moveActive([true, true, true], 1, 'ArrowDown')).toBe(1);
    expect(moveActive([], 0, 'End')).toBe(0);
  });

  it('pages by five entries and lands on the nearest enabled one', () => {
    const disabled = Array.from({ length: 18 }, (_, index) => index === 6 || index === 17);
    expect(moveActive(disabled, 1, 'PageDown')).toBe(5);
    expect(moveActive(disabled, 0, 'PageDown')).toBe(5);
    expect(moveActive(disabled, 14, 'PageDown')).toBe(16);
    expect(moveActive(disabled, 11, 'PageUp')).toBe(7);
    expect(moveActive(disabled, 3, 'PageUp')).toBe(0);
    expect(moveActive([true, false, false], 2, 'PageUp')).toBe(1);
  });

  const menu = { width: 320, height: 320 };

  it('opens below the caret line when there is room', () => {
    expect(
      menuPlacement({
        caret: { top: 40, left: 30, lineHeight: 20 },
        viewport: { width: 600, height: 500 },
        menu,
        gap: 4,
      }),
    ).toEqual({ top: 44, left: 30, maxWidth: 600, maxHeight: 456 });
  });

  it('flips above the caret line near the bottom and stays inside the editor', () => {
    const placed = menuPlacement({
      caret: { top: 480, left: 30, lineHeight: 20 },
      viewport: { width: 600, height: 500 },
      menu,
      gap: 4,
    });
    expect(placed).toEqual({ bottom: 44, left: 30, maxWidth: 600, maxHeight: 456 });
    const height = Math.min(menu.height, placed.maxHeight ?? 0);
    const top = 500 - (placed.bottom ?? 0) - height;
    expect(top).toBeGreaterThanOrEqual(0);
    expect(top + height).toBeLessThanOrEqual(460);
  });

  it('caps the height to the larger side when neither side fits the menu', () => {
    expect(
      menuPlacement({
        caret: { top: 150, left: 0, lineHeight: 20 },
        viewport: { width: 600, height: 200 },
        menu,
        gap: 4,
      }),
    ).toEqual({ bottom: 74, left: 0, maxWidth: 600, maxHeight: 126 });
    expect(
      menuPlacement({
        caret: { top: 60, left: 0, lineHeight: 20 },
        viewport: { width: 600, height: 200 },
        menu,
        gap: 4,
      }),
    ).toEqual({ top: 64, left: 0, maxWidth: 600, maxHeight: 136 });
  });

  it('clamps the left edge and the width in a narrow editor', () => {
    expect(
      menuPlacement({
        caret: { top: 40, left: 500, lineHeight: 20 },
        viewport: { width: 600, height: 500 },
        menu,
        gap: 4,
      }).left,
    ).toBe(280);
    expect(
      menuPlacement({
        caret: { top: 40, left: 200, lineHeight: 20 },
        viewport: { width: 250, height: 500 },
        menu,
        gap: 4,
      }),
    ).toEqual({ top: 44, left: 0, maxWidth: 250, maxHeight: 456 });
  });

  it('keeps a caret scrolled out of view inside the editor', () => {
    expect(
      menuPlacement({
        caret: { top: -100, left: -5, lineHeight: 20 },
        viewport: { width: 600, height: 500 },
        menu,
        gap: 4,
      }),
    ).toEqual({ top: 24, left: 0, maxWidth: 600, maxHeight: 476 });
    expect(
      menuPlacement({
        caret: { top: 900, left: 0, lineHeight: 20 },
        viewport: { width: 600, height: 500 },
        menu,
        gap: 4,
      }),
    ).toEqual({ bottom: 24, left: 0, maxWidth: 600, maxHeight: 476 });
  });
});

describe('DST-S1 undoable insertion and its fallback', () => {
  const fakeTextarea = (value: string) => {
    const events: string[] = [];
    const element = {
      value,
      selection: [0, 0],
      focus: () => events.push('focus'),
      setSelectionRange(start: number, end: number) {
        this.selection = [start, end];
      },
      setRangeText(text: string, start: number, end: number) {
        this.value = this.value.slice(0, start) + text + this.value.slice(end);
      },
      dispatchEvent: (event: Event) => events.push(event.type),
    };
    return { element, events, textarea: element as unknown as HTMLTextAreaElement };
  };

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('inserts through execCommand insertText so one undo step restores the text', () => {
    const { element, events, textarea } = fakeTextarea('a /b');
    const execCommand = vi.fn((command: string, _ui: boolean, text: string) => {
      const [start, end] = element.selection as [number, number];
      element.value = element.value.slice(0, start) + text + element.value.slice(end);
      return command === 'insertText';
    });
    vi.stubGlobal('document', { execCommand });
    expect(replaceText(textarea, 2, 3, '==text==')).toBe('undoable');
    expect(execCommand).toHaveBeenCalledWith('insertText', false, '==text==');
    expect(element.value).toBe('a ==text==b');
    expect(events).toEqual(['focus']);
  });

  it('falls back to setRangeText without undo history when execCommand is unavailable', () => {
    const { element, events, textarea } = fakeTextarea('a /b');
    vi.stubGlobal('document', {});
    expect(replaceText(textarea, 2, 3, '==text==')).toBe('fallback');
    expect(element.value).toBe('a ==text==b');
    expect(events).toEqual(['focus', 'input']);
  });

  it('also falls back when execCommand reports success but leaves the text unchanged', () => {
    const { element, textarea } = fakeTextarea('a /b');
    vi.stubGlobal('document', { execCommand: () => true });
    expect(replaceText(textarea, 2, 3, 'X')).toBe('fallback');
    expect(element.value).toBe('a Xb');
  });
});

describe('DST-S1 CP-S fix round', () => {
  it('expands a defined abbreviation followed by letters unless the caret is inside a longer one', () => {
    expect(expandableAbbreviation(';todos', 5)?.abbreviation).toBe(';todo');
    expect(expandableAbbreviation(';codex', 5)?.abbreviation).toBe(';code');
    expect(expandableAbbreviation(';hello', 2)?.abbreviation).toBe(';h');
    expect(expandableAbbreviation(';hr', 2)).toBeNull();
    expect(expandableAbbreviation(';hidden', 2)).toBeNull();
    expect(expandableAbbreviation(';hi', 2)?.abbreviation).toBe(';h');
    for (const abbreviation of [';note', ';meta', ';link', ';todo', ';code', ';callout']) {
      const end = abbreviation.length;
      expect(expandableAbbreviation(abbreviation, end)?.abbreviation).toBe(abbreviation);
      expect(expandableAbbreviation(`${abbreviation}xyz`, end)?.abbreviation).toBe(abbreviation);
      expect(expandableAbbreviation(`${abbreviation} more`, end)?.abbreviation).toBe(abbreviation);
    }
    expect(expandableAbbreviation(';hr', 2, [snippet(';h')])?.abbreviation).toBe(';h');
  });

  it('finds comment blocks inside block quotes and list items', () => {
    expect(snippetZone('> %%\n> x\n> %%', 7)).toBe('comment');
    expect(snippetZone('> %%\n> x\n> %%\nafter', 18)).toBeNull();
    expect(snippetZone('- %%\n  x\n  %%', 8)).toBe('comment');
    expect(snippetZone('> %%\n> x\n\n> %%', 7)).toBeNull();
    expect(snippetZone('> %%\n> x\n> %%', 4)).toBe('comment');
  });

  it('opens no block for an inline comment line and closes a block on the first following %%', () => {
    expect(snippetZone('%%x%%\na\n%%\nb', 7)).toBeNull();
    expect(snippetZone('p %%x%%\n%%\na\n%%\nb', 12)).toBe('comment');
    expect(snippetZone('p %%x%%\n%%\na\n%%\nb', 17)).toBeNull();
    expect(snippetZone('%%\na\n%%x%%\nb', 4)).toBe('comment');
    expect(snippetZone('%%\na\n%%x%%\nb', 11)).toBeNull();
    expect(snippetZone('```\n%%\n```\n%%\nb\n%%', 15)).toBe('comment');
    expect(snippetZone('```\n%%\n```\nx', 11)).toBeNull();
  });

  it('agrees with the parser on comment positions', () => {
    const samples = [
      '> %%\n> x\n> %%',
      '- %%\n  x\n  %%',
      '- %%\n\n  %%\nafter',
      '> %%\n> x\n\n> %%',
      '%%\na\n%%x%%\nb',
      '```\n%%\n```\n%%\nb\n%%',
      '%%\n```\n%%\nx',
      '%%x%%\na\n%%\nb',
      '- a\n  - %%\n    x\n    %%\n- b',
      '1. %%\n   x\n   %%',
      '> - %%\n>   x\n>   %%',
      '  %%\n  x\n  %%',
      'a\n%%\nhidden\n%%\nafter',
    ];
    for (const text of samples) {
      const spans: { start: number; end: number }[] = [];
      const stack: unknown[] = [...parseMarkdown(text).children];
      while (stack.length > 0) {
        const node = stack.pop() as {
          type: string;
          span: { start: number; end: number };
          children?: unknown[];
        };
        if (node.type === 'commentBlock' || node.type === 'comment') spans.push(node.span);
        stack.push(...(node.children ?? []));
      }
      for (let position = 0; position <= text.length; position++) {
        if (text.slice(position - 1, position + 1) === '%%') continue;
        const inside = spans.some(({ start, end }) => position >= start + 2 && position <= end - 2);
        expect([text, position, snippetZone(text, position) === 'comment']).toEqual([
          text,
          position,
          inside,
        ]);
      }
    }
  });

  it('accepts lone carriage returns in frontmatter', () => {
    expect(snippetZone('---\rtitle: a\r---\rBody', 6)).toBe('frontmatter');
    expect(snippetZone('---\rtitle: a\r---\rBody', 18)).toBeNull();
    expect(snippetZone('---\r\ntitle: a\r\n---\r\nBody', 8)).toBe('frontmatter');
    expect(snippetZone('---\r\ntitle: a\r\n---\r\nBody', 22)).toBeNull();
  });

  it('pages down past the target when only the current entry lies before it', () => {
    const disabled = [false, true, true, true, true, true, false, true];
    expect(moveActive(disabled, 0, 'PageDown')).toBe(6);
    expect(moveActive([false, true, true, true, true, true, true], 0, 'PageDown')).toBe(0);
    expect(
      moveActive([true, false, true, true, true, true, true, true, false], 1, 'PageDown'),
    ).toBe(8);
  });
});
