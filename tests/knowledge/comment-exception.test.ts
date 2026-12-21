import { describe, expect, it } from 'vitest';
import { parseNote } from '../../src/knowledge/knowledge-parser.js';
import type { WikiLinkOccurrence } from '../../src/knowledge/types.js';
import type { DocumentNode } from '../../src/markdown/ast.js';
import { parseMarkdown } from '../../src/markdown/markdown-parser.js';
import { expectWellFormedSpans } from '../markdown/support/spans.js';
import { parseMarkdown as legacyParseMarkdown } from '../support/legacy-markdown/markdown-parser.js';
import { extractWikiLinks as legacyExtractWikiLinks } from '../support/legacy-markdown/wiki-links.js';
import { legacyModelProblems } from './support/legacy-model.js';

const PATH = 'N.md';

function compact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(compact);
  if (value === null || typeof value !== 'object') return value;
  const out: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(value)) {
    const span = field as { start?: unknown; end?: unknown } | null;
    out[key] =
      /span$/i.test(key) && span !== null && typeof span === 'object' && 'start' in span
        ? `${String(span.start)}-${String(span.end)}`
        : compact(field);
  }
  return out;
}

function tree(content: string): unknown {
  const document: DocumentNode = parseMarkdown(content);
  expectWellFormedSpans(content, document, document.span);
  return compact(document.children);
}

const t = (value: string, span: string) => ({ type: 'text', value, span });
const para = (span: string, children: unknown[]) => ({ type: 'paragraph', span, children });
const wiki = (span: string, children: unknown[]) => ({ type: 'wikiLink', span, children });
const code = (value: string, span: string) => ({ type: 'inlineCode', value, span });
const comment = (value: string, span: string) => ({ type: 'comment', value, span });
const commentBlock = (value: string, span: string) => ({ type: 'commentBlock', value, span });
const indented = (value: string, span: string) => ({
  type: 'codeBlock',
  fenced: false,
  value,
  info: null,
  language: null,
  span,
});
const quote = (span: string, children: unknown[]) => ({ type: 'blockQuote', span, children });
const cell = (span: string, children: unknown[]) => ({ type: 'tableCell', span, children });

interface Expected {
  raw: string;
  start: number;
  target: string;
  label?: string;
}

function occurrence(expected: Expected): WikiLinkOccurrence {
  return {
    source: PATH,
    raw: expected.raw,
    target: expected.target,
    heading: null,
    label: expected.label ?? null,
    span: { start: expected.start, end: expected.start + expected.raw.length },
  };
}

function expectException(
  content: string,
  blocks: unknown[],
  current: Expected[],
  preTrack: Array<[raw: string, start: number]>,
): void {
  const links = parseNote({ fileName: PATH, relativePath: PATH, content }).wikiLinks;
  const legacyDocument = legacyParseMarkdown(content);
  const legacy = legacyExtractWikiLinks(legacyDocument, content, 0, PATH);
  expect([content, tree(content)]).toEqual([content, blocks]);
  expect([content, links]).toEqual([content, current.map(occurrence)]);
  expect([content, legacy.map((link) => [link.raw, link.span.start, link.span.end])]).toEqual([
    content,
    preTrack.map(([raw, start]) => [raw, start, start + raw.length]),
  ]);
  expect([
    content,
    legacyModelProblems({
      content,
      bodyStart: 0,
      current: links,
      currentDocument: parseMarkdown(content),
      legacy,
      legacyDocument,
    }),
  ]).toEqual([content, []]);
}

describe('D-096 item 2 K1: re-pairing inside the inline content that holds a closed comment (executed on 025725d and now)', () => {
  it('%%`%% ` [[B]] ` [[C]]: the comment hides a backtick, the later code span re-pairs and hides [[B]]', () => {
    expectException(
      '%%`%% ` [[B]] ` [[C]]',
      [
        para('0-21', [
          comment('`', '0-5'),
          t(' ', '5-6'),
          code('[[B]]', '6-15'),
          t(' ', '15-16'),
          wiki('16-21', [t('C', '18-19')]),
        ]),
      ],
      [{ raw: '[[C]]', start: 16, target: 'C' }],
      [
        ['[[B]]', 8],
        ['[[C]]', 16],
      ],
    );
  });

  it('%%`%% [[B]] `: the comment hides the opening backtick of a legacy code span, [[B]] appears', () => {
    expectException(
      '%%`%% [[B]] `',
      [
        para('0-13', [
          comment('`', '0-5'),
          t(' ', '5-6'),
          wiki('6-11', [t('B', '8-9')]),
          t(' `', '11-13'),
        ]),
      ],
      [{ raw: '[[B]]', start: 6, target: 'B' }],
      [],
    );
    expectException(
      '%%`%% [[B]] ` ',
      [
        para('0-13', [
          comment('`', '0-5'),
          t(' ', '5-6'),
          wiki('6-11', [t('B', '8-9')]),
          t(' `', '11-13'),
        ]),
      ],
      [{ raw: '[[B]]', start: 6, target: 'B' }],
      [],
    );
  });
});

describe('D-096 item 2 K2: links revealed from a legacy link destination or title hidden behind a comment delimiter', () => {
  it('[a %%](u "%%[[B]]"): the comment hides "](u \\"", the legacy link title no longer hides [[B]]', () => {
    expectException(
      '[a %%](u "%%[[B]]")',
      [
        para('0-19', [
          t('[a ', '0-3'),
          comment('](u "', '3-12'),
          wiki('12-17', [t('B', '14-15')]),
          t('")', '17-19'),
        ]),
      ],
      [{ raw: '[[B]]', start: 12, target: 'B' }],
      [],
    );
  });

  it('[a](x "[[B]]\\n%%\\ny\\n%% "): the comment block ends the paragraph inside the legacy link title', () => {
    expectException(
      '[a](x "[[B]]\n%%\ny\n%% ")',
      [
        para('0-12', [t('[a](x "', '0-7'), wiki('7-12', [t('B', '9-10')])]),
        commentBlock('\ny\n', '13-20'),
        para('21-23', [t('")', '21-23')]),
      ],
      [{ raw: '[[B]]', start: 7, target: 'B' }],
      [],
    );
  });
});

describe('D-096 item 2 K3: block structure after a closed comment block (D-095 item 4)', () => {
  it('K3a: an HTML condition-7 block starts after the comment block and hides [[A]]', () => {
    expectException(
      '%%\nx\n%%\n<span>\n[[A]]',
      [commentBlock('\nx\n', '0-7'), { type: 'htmlBlock', value: '<span>\n[[A]]', span: '8-20' }],
      [],
      [['[[A]]', 15]],
    );
  });

  it('K3b: indented code starts after the comment block and hides [[A]]', () => {
    expectException(
      '%%\nx\n%%\n    [[A]]',
      [commentBlock('\nx\n', '0-7'), indented('[[A]]\n', '8-17')],
      [],
      [['[[A]]', 12]],
    );
  });

  it('K3c: an opener on a lazy line closes the quote; occurrences unchanged, the tree changes', () => {
    expectException(
      '> a\n%%\nx\n%%\n[[A]]',
      [
        quote('0-3', [para('2-3', [t('a', '2-3')])]),
        commentBlock('\nx\n', '4-11'),
        para('12-17', [wiki('12-17', [t('A', '14-15')])]),
      ],
      [{ raw: '[[A]]', start: 12, target: 'A' }],
      [['[[A]]', 12]],
    );
  });

  it('K3c with an indented following line: indented code after the closed quote hides [[A]]', () => {
    expectException(
      '> a\n%%\nx\n%%\n    [[A]]',
      [
        quote('0-3', [para('2-3', [t('a', '2-3')])]),
        commentBlock('\nx\n', '4-11'),
        indented('[[A]]\n', '12-21'),
      ],
      [],
      [['[[A]]', 16]],
    );
  });

  it('K3c with a lazy code span: the quote closes, the legacy code span no longer hides [[A]]', () => {
    expectException(
      '> a `\n%%\nx\n%%\n[[A]] `',
      [
        quote('0-5', [para('2-5', [t('a `', '2-5')])]),
        commentBlock('\nx\n', '6-13'),
        para('14-21', [wiki('14-19', [t('A', '16-17')]), t(' `', '19-21')]),
      ],
      [{ raw: '[[A]]', start: 14, target: 'A' }],
      [],
    );
  });

  it('K3d: the closer-line remainder is re-read as inline content; [[A]] appears, [[B]] disappears', () => {
    expectException(
      '`x\n%%\nb\n%% [[A]] ` [[B]] `',
      [
        para('0-2', [t('`x', '0-2')]),
        commentBlock('\nb\n', '3-10'),
        para('11-26', [wiki('11-16', [t('A', '13-14')]), t(' ', '16-17'), code('[[B]]', '17-26')]),
      ],
      [{ raw: '[[A]]', start: 11, target: 'A' }],
      [['[[B]]', 19]],
    );
  });

  it('K3e: the remainder becomes a table header; the row cell splits [[C\\|d]] by Q-4', () => {
    const content = '%%\ny | %% a | [[B]]\n--|--\n[[C\\|d]] | e';
    expectException(
      content,
      [
        commentBlock('\ny | ', '0-9'),
        {
          type: 'table',
          align: [null, null],
          delimiterSpan: '20-25',
          header: {
            type: 'tableRow',
            span: '10-19',
            cells: [
              cell('10-11', [t('a', '10-11')]),
              cell('14-19', [wiki('14-19', [t('B', '16-17')])]),
            ],
          },
          rows: [
            {
              type: 'tableRow',
              span: '26-38',
              cells: [
                cell('26-34', [
                  wiki('26-34', [
                    t('C', '28-29'),
                    { type: 'escape', value: '|', span: '29-31' },
                    t('d', '31-32'),
                  ]),
                ]),
                cell('37-38', [t('e', '37-38')]),
              ],
            },
          ],
          span: '10-38',
        },
      ],
      [
        { raw: '[[B]]', start: 14, target: 'B' },
        { raw: '[[C\\|d]]', start: 26, target: 'C', label: 'd' },
      ],
      [
        ['[[B]]', 14],
        ['[[C\\|d]]', 26],
      ],
    );
  });
});

describe('D-096 item 3: a comment opener wins over a wiki-link range (Q-1 itself, not an exception class)', () => {
  it('[[A%%x%%B]] yields no wikiLink and no occurrence', () => {
    expectException(
      '[[A%%x%%B]]',
      [para('0-11', [t('[[A', '0-3'), comment('x', '3-8'), t('B]]', '8-11')])],
      [],
      [['[[A%%x%%B]]', 0]],
    );
  });

  it('[[A %% B]] c %% hides the link inside the comment', () => {
    expectException(
      '[[A %% B]] c %%',
      [para('0-15', [t('[[A ', '0-4'), comment(' B]] c ', '4-15')])],
      [],
      [['[[A %% B]]', 0]],
    );
  });
});
