import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { readFrontmatter } from '../../src/knowledge/frontmatter.js';
import { parseNote } from '../../src/knowledge/knowledge-parser.js';
import type { WikiLinkOccurrence } from '../../src/knowledge/types.js';
import type { BlockNode, DocumentNode, InlineNode } from '../../src/markdown/ast.js';
import type { DocumentNode as LegacyDocumentNode } from '../support/legacy-markdown/ast.js';
import { parseMarkdown } from '../../src/markdown/markdown-parser.js';
import { allSpecExamples } from '../markdown/support/commonmark-reference.js';
import { runs } from '../support/property.js';
import { parseMarkdown as legacyParseMarkdown } from '../support/legacy-markdown/markdown-parser.js';
import { extractWikiLinks as legacyExtractWikiLinks } from '../support/legacy-markdown/wiki-links.js';
import {
  type LegacyComparison,
  legacyModelProblems,
  modelChanges,
  splitInTableCell,
} from './support/legacy-model.js';

const PATH = 'dir/N.md';

function current(content: string): WikiLinkOccurrence[] {
  return parseNote({ fileName: 'N.md', relativePath: PATH, content }).wikiLinks;
}

function legacy(content: string): WikiLinkOccurrence[] {
  const { bodyStart } = readFrontmatter(content);
  return legacyExtractWikiLinks(
    legacyParseMarkdown(content.slice(bodyStart)),
    content,
    bodyStart,
    PATH,
  );
}

function comparison(content: string): LegacyComparison {
  const { bodyStart } = readFrontmatter(content);
  const body = content.slice(bodyStart);
  return {
    content,
    bodyStart,
    current: current(content),
    currentDocument: parseMarkdown(body),
    legacy: legacy(content),
    legacyDocument: legacyParseMarkdown(body),
  };
}

const wikiToken = fc.constantFrom(
  '[[',
  ']]',
  '[[A]]',
  '[[Graph Theory]]',
  '[[A|b]]',
  '[[A#h]]',
  '[[A#h|l]]',
  '[[a*b_c~d=e%f]]',
  '[[A\\|B]]',
  '[',
  ']',
  '|',
  '\\|',
  '#',
  '\\[',
  '\\]',
  '\\',
  '*',
  '**',
  '_',
  '__',
  '~',
  '~~',
  '=',
  '==',
  '%',
  '%%',
  '`',
  '``',
  '!',
  '![',
  '](x)',
  '(',
  ')',
  '<i>',
  '</i>',
  '<!-- ',
  ' -->',
  ' ',
  '  ',
  '\t',
  '\n',
  '\n\n',
  '\r\n',
  '\r',
  '  \n',
  '\\\n',
  'a',
  'Note',
  'é',
  'é',
  '😀',
  '«',
  '»',
  ' ',
  '# ',
  '- ',
  '1. ',
  '  - ',
  '- [ ] ',
  '- [x] ',
  '> ',
  '> [!note] ',
  '> [!tip]- ',
  '| ',
  ' | ',
  ' |',
  '|---|---|',
  '```',
  '    ',
  '---',
  '<div>',
  '&amp;',
);

const document = fc
  .tuple(
    fc.constantFrom('', '', '', '---\ntitle: T\n---\n', '---\n: [\n---\n'),
    fc.array(wikiToken, { maxLength: 40, size: 'max' }),
  )
  .map(([frontmatter, tokens]) => frontmatter + tokens.join(''));

const LINE_ENDINGS = { LF: '\n', CRLF: '\r\n', CR: '\r' } as const;

describe('legacy oracle (D-079, regression oracle): occurrences equal the frozen pre-track pipeline, modelled per occurrence for Q-1/Q-4', () => {
  it.each(Object.entries(LINE_ENDINGS))(
    'on all 652 CommonMark spec examples with %s line endings',
    (_name, ending) => {
      const examples = allSpecExamples();
      expect(examples).toHaveLength(652);
      const failures: string[] = [];
      let modelled = 0;
      let withLinks = 0;
      for (const example of examples) {
        const content = example.markdown.replace(/\n/g, ending);
        const compared = comparison(content);
        const changes = modelChanges(compared);
        if (changes.comments + changes.q4Cells > 0) modelled += 1;
        if (compared.legacy.length > 0) withLinks += 1;
        for (const problem of legacyModelProblems(compared)) {
          failures.push(`#${example.number}: ${problem}`);
        }
        if (
          JSON.stringify(compared.current) !== JSON.stringify(compared.legacy) &&
          changes.comments + changes.q4Cells + changes.q3Changes + changes.tableChanges === 0
        ) {
          failures.push(`#${example.number}: differs from legacy without a Q-1/Q-4 construct`);
        }
      }

      expect(failures).toEqual([]);
      expect(modelled).toBe(0);
      expect(withLinks).toBeGreaterThan(0);
    },
  );

  it('on generated documents dense in wiki links, formatting, tables, comments and escapes', () => {
    let compared = 0;
    let withLinks = 0;
    let modelled = 0;
    fc.assert(
      fc.property(document, (content) => {
        const input = comparison(content);
        const changes = modelChanges(input);
        compared += 1;
        if (changes.comments + changes.q4Cells > 0) modelled += 1;
        if (input.legacy.length > 0) withLinks += 1;
        expect(legacyModelProblems(input)).toEqual([]);
        if (changes.comments + changes.q4Cells + changes.q3Changes + changes.tableChanges === 0)
          expect(input.current).toEqual(input.legacy);
      }),
      runs(20261219, 1500),
    );

    expect(modelled).toBeGreaterThan(0);
    expect(withLinks / compared).toBeGreaterThan(0.5);
  });
});

describe('legacy oracle model of the deliberate changes (Q-1, Q-4): checked per occurrence, never per document', () => {
  const span = (start: number, end: number) => ({ start, end });
  const doc = (children: BlockNode[], end = 200): DocumentNode => ({
    type: 'document',
    span: span(0, end),
    children,
  });
  const para = (children: InlineNode[]): BlockNode => ({
    type: 'paragraph',
    span: span(0, 200),
    children,
  });
  const legacyDoc = (children: LegacyDocumentNode['children'] = []): LegacyDocumentNode => ({
    type: 'document',
    span: span(0, 200),
    children,
  });
  const occurrence = (
    content: string,
    raw: string,
    parts: Partial<WikiLinkOccurrence> = {},
    from = 0,
  ): WikiLinkOccurrence => {
    const start = content.indexOf(raw, from);
    return {
      source: PATH,
      raw,
      target: raw.slice(2, -2),
      heading: null,
      label: null,
      span: span(start, start + raw.length),
      ...parts,
    };
  };
  const comment = (content: string, raw: string): InlineNode => {
    const start = content.indexOf(raw);
    return { type: 'comment', value: raw.slice(2, -2), span: span(start, start + raw.length) };
  };
  const check = (
    content: string,
    currentDocument: DocumentNode,
    currentLinks: WikiLinkOccurrence[],
    legacyLinks: WikiLinkOccurrence[],
    legacyDocument = legacyDoc(),
  ) =>
    legacyModelProblems({
      content,
      bodyStart: 0,
      current: currentLinks,
      currentDocument,
      legacy: legacyLinks,
      legacyDocument,
    });

  it('requires identity when the document has no Q-1/Q-4 construct: lost, changed, reordered and new links fail', () => {
    const content = '[[A]] [[B]]';
    const a = occurrence(content, '[[A]]');
    const b = occurrence(content, '[[B]]');
    const document = doc([para([])]);

    expect(check(content, document, [a, b], [a, b])).toEqual([]);
    expect(check(content, document, [a], [a, b])).toHaveLength(1);
    expect(check(content, document, [a, { ...b, label: 'x' }], [a, b])).toHaveLength(1);
    expect(check(content, document, [b, a], [a, b])).toHaveLength(1);
    expect(check(content, document, [a, b], [a])).toEqual([
      '[[B]]@6:11: new occurrence not explained by Q-1',
    ]);
  });

  it('Q-1: drops only links overlapping a closed comment and still checks every other link of the note', () => {
    const content = '[[A]] %% [[C]] %% [[D%%x]] %% y';
    const a = occurrence(content, '[[A]]');
    const c = occurrence(content, '[[C]]');
    const d = occurrence(content, '[[D%%x]]');
    const document = doc([para([comment(content, '%% [[C]] %%'), comment(content, '%%x]] %%')])]);

    expect(check(content, document, [a], [a, c, d])).toEqual([]);
    expect(check(content, document, [], [a, c, d])).toHaveLength(1);
    expect(check(content, document, [a, c], [a, c, d])).toEqual([
      '[[C]]@9:14: kept although Q-1/Q-4 removes it',
    ]);
  });

  it('Q-1: accepts a link revealed by a comment only where legacy hid it in code or HTML', () => {
    const content = '%% ` %% [[X]] `';
    const x = occurrence(content, '[[X]]');
    const document = doc([para([comment(content, '%% ` %%')])]);
    const hiddenInCode = legacyDoc([
      {
        type: 'paragraph',
        span: span(0, 15),
        children: [
          { type: 'text', value: '%% ', span: span(0, 3) },
          { type: 'inlineCode', value: ' %% [[X]] ', span: span(3, 15) },
        ],
      },
    ]);

    expect(check(content, document, [x], [], hiddenInCode)).toEqual([]);
    expect(check(content, document, [x], [], legacyDoc())).toEqual([
      '[[X]]@8:13: new occurrence not explained by Q-1',
    ]);
    expect(check(content, doc([para([])]), [x], [], hiddenInCode)).toEqual([
      '[[X]]@8:13: new occurrence not explained by Q-1',
    ]);
  });

  it('Q-4: re-splits only escaped-pipe links inside table cells and drops an empty target', () => {
    const content = '| [[T\\|label]] | [[\\|x]] | [[A|b]] |\n|---|---|---|\n\n[[T\\|label]]';
    const cellOf = (raw: string) => {
      const start = content.indexOf(raw);
      return { type: 'tableCell' as const, span: span(start, start + raw.length), children: [] };
    };
    const table: BlockNode = {
      type: 'table',
      align: [null, null, null],
      span: span(0, content.indexOf('\n\n')),
      delimiterSpan: span(content.indexOf('|---'), content.indexOf('\n\n')),
      header: {
        type: 'tableRow',
        span: span(0, content.indexOf('\n')),
        cells: [cellOf('[[T\\|label]]'), cellOf('[[\\|x]]'), cellOf('[[A|b]]')],
      },
      rows: [],
    };
    const legacyLinks = [
      occurrence(content, '[[T\\|label]]', { target: 'T|label' }),
      occurrence(content, '[[\\|x]]', { target: '|x' }),
      occurrence(content, '[[A|b]]', { target: 'A', label: 'b' }),
      occurrence(content, '[[T\\|label]]', { target: 'T|label' }, 20),
    ];
    const expected = [
      { ...(legacyLinks[0] as WikiLinkOccurrence), target: 'T', label: 'label' },
      legacyLinks[2] as WikiLinkOccurrence,
      legacyLinks[3] as WikiLinkOccurrence,
    ];

    expect(check(content, doc([table]), expected, legacyLinks)).toEqual([]);
    expect(check(content, doc([table]), legacyLinks, legacyLinks)).not.toEqual([]);
  });

  it('splits a cell link independently of production: first "|" escaped or not, then the first unescaped "#"', () => {
    expect(splitInTableCell('[[T\\|label]]')).toEqual({
      target: 'T',
      heading: null,
      label: 'label',
    });
    expect(splitInTableCell('[[A#h\\|l|m]]')).toEqual({ target: 'A', heading: 'h', label: 'l|m' });
    expect(splitInTableCell('[[A\\#h\\|l]]')).toEqual({ target: 'A#h', heading: null, label: 'l' });
    expect(splitInTableCell('[[\\|x]]')).toBeNull();
  });

  it('keeps an unclosed "%%" (Q-1b) identical to legacy on the real pipelines', () => {
    const content = 'a %% [[A]]\n\nb';
    const input = comparison(content);
    expect(modelChanges(input)).toEqual({ comments: 0, q4Cells: 0, q3Changes: 0, tableChanges: 0 });
    expect(input.current).toEqual(input.legacy);
    expect(input.current.map((link) => link.target)).toEqual(['A']);
  });
});
