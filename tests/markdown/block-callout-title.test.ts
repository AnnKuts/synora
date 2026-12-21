import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { parseNote } from '../../src/knowledge/knowledge-parser.js';
import type { WikiLinkOccurrence } from '../../src/knowledge/types.js';
import type { DocumentNode } from '../../src/markdown/ast.js';
import { parseMarkdown } from '../../src/markdown/markdown-parser.js';
import {
  calloutPairingProblems,
  type LegacyComparison,
  legacyModelProblems,
  maskCalloutParagraphs,
  maskedTreeProblems,
  modelChanges,
  Q3_MASKED_CHARACTERS,
  q3Callouts,
  reconstructionProblems,
  segmentsOf,
  softBreakProblems,
} from '../knowledge/support/legacy-model.js';
import type {
  DocumentNode as LegacyDocumentNode,
  ParagraphNode as LegacyParagraphNode,
} from '../support/legacy-markdown/ast.js';
import { parseMarkdown as legacyParseMarkdown } from '../support/legacy-markdown/markdown-parser.js';
import { extractWikiLinks as legacyExtractWikiLinks } from '../support/legacy-markdown/wiki-links.js';
import { runs } from '../support/property.js';
import { referenceShapeOf, referenceWikiLinks, shapeOf } from './support/commonmark-reference.js';

const PATH = 'N.md';

type Found = [target: string, raw: string, start: number, end: number];

function found(occurrences: readonly WikiLinkOccurrence[]): Found[] {
  return occurrences.map((link) => [link.target, link.raw, link.span.start, link.span.end]);
}

function current(content: string): WikiLinkOccurrence[] {
  return parseNote({ fileName: PATH, relativePath: PATH, content }).wikiLinks;
}

function legacy(content: string): WikiLinkOccurrence[] {
  return legacyExtractWikiLinks(legacyParseMarkdown(content), content, 0, PATH);
}

function comparison(content: string, overrides: Partial<LegacyComparison> = {}): LegacyComparison {
  return {
    content,
    bodyStart: 0,
    current: current(content),
    currentDocument: parseMarkdown(content),
    legacy: legacy(content),
    legacyDocument: legacyParseMarkdown(content),
    ...overrides,
  };
}

function expectModelled(content: string, own: Found[], old: Found[], q3Changes: number): void {
  const compared = comparison(content);
  expect([content, found(compared.current)]).toEqual([content, own]);
  expect([content, found(compared.legacy)]).toEqual([content, old]);
  expect([content, legacyModelProblems(compared)]).toEqual([content, []]);
  expect([content, modelChanges(compared)]).toEqual([
    content,
    { comments: 0, q4Cells: 0, q3Changes, tableChanges: 0 },
  ]);
}

describe('MD-02a.9 [Q-3] fixtures: occurrences differ from the pre-track pipeline only where a hiding construct crossed the title line (D-084 item 2)', () => {
  it('a code span opened on the title line no longer hides a body link (appears)', () => {
    expectModelled('> [!note] `a\n> [[X]]` b', [['X', '[[X]]', 15, 20]], [], 1);
  });

  it('a body backtick that closed a title code span now opens a code span with a later one (disappears)', () => {
    expectModelled('> [!note] `a\n> b` [[Y]] `c', [], [['Y', '[[Y]]', 18, 23]], 1);
  });

  it('a link inside the title is unchanged: link text keeps its wiki link, the destination hides its one', () => {
    expectModelled(
      '> [!note] [see [[A]]](u)\n> b',
      [['A', '[[A]]', 15, 20]],
      [['A', '[[A]]', 15, 20]],
      0,
    );
    expectModelled('> [!note] [t]([[W]]) end\n> b', [], [], 0);
  });

  it('a link or image title opened on the title line no longer hides a body link (appears)', () => {
    expectModelled('> [!note] [t](u\n> "[[Z]]")', [['Z', '[[Z]]', 19, 24]], [], 1);
    expectModelled('> [!note] ![i](u\n> "[[G]]")', [['G', '[[G]]', 20, 25]], [], 1);
  });

  it('an HTML attribute or an HTML comment opened on the title line no longer hides a body link (appears)', () => {
    expectModelled('> [!note] <span title="\n> [[H]]">', [['H', '[[H]]', 26, 31]], [], 1);
    expectModelled('> [!note] <!-- \n> [[C]] -->', [['C', '[[C]]', 18, 23]], [], 1);
  });

  it('a lazy body line counts as body: a title code span no longer reaches it (appears)', () => {
    expectModelled('> [!note] `a\n[[L]]` b', [['L', '[[L]]', 13, 18]], [], 1);
  });

  it('unchanged: link text across the line, a trailing escape, a task item and a plain quote', () => {
    expectModelled(
      '> [!note] [a\n> [[B]] b](u)',
      [['B', '[[B]]', 15, 20]],
      [['B', '[[B]]', 15, 20]],
      0,
    );
    expectModelled('> [!note] a\\\n> [[E]]', [['E', '[[E]]', 15, 20]], [['E', '[[E]]', 15, 20]], 0);
    expectModelled('- [ ] `a\n  [[T]]`', [], [], 0);
    expectModelled('> `a\n> [[Q]]`', [], [], 0);
  });
});

describe('Q-3 legacy model: both directions are checked per occurrence on the real pipelines', () => {
  it('fails when an appearing link is missing, or when a disappearing link is kept', () => {
    const appears = '> [!note] `a\n> [[X]]` b';
    expect(legacyModelProblems(comparison(appears, { current: [] }))).toHaveLength(1);

    const disappears = '> [!note] `a\n> b` [[Y]] `c';
    expect(legacyModelProblems(comparison(disappears, { current: legacy(disappears) }))).toEqual([
      '[[Y]]@18:23: kept although Q-3 removes it',
    ]);
  });

  it('keeps exact identity outside the callout first paragraph: a changed link after the callout fails', () => {
    const content = '> [!note] `a\n> [[X]]` b\n\n[[P]]';
    const own = current(content);
    expect(found(own)).toEqual([
      ['X', '[[X]]', 15, 20],
      ['P', '[[P]]', 25, 30],
    ]);
    expect(legacyModelProblems(comparison(content))).toEqual([]);
    const changed = [
      own[0] as WikiLinkOccurrence,
      { ...(own[1] as WikiLinkOccurrence), label: 'p' },
    ];
    expect(legacyModelProblems(comparison(content, { current: changed }))).toHaveLength(1);
  });
});

describe('Q-3 legacy model edge cases (D-084 item 3)', () => {
  it('nested containers: a callout in a quote, in a list item, and three levels deep', () => {
    expectModelled('> > [!x] `a\n> > [[X]]` b', [['X', '[[X]]', 16, 21]], [], 1);
    expectModelled('- > [!x] `a\n  > [[X]]` b', [['X', '[[X]]', 16, 21]], [], 1);
    expectModelled('> > > [!x] `a\n> > > [[X]]` b', [['X', '[[X]]', 20, 25]], [], 1);
    expectModelled('> [!a] A\n> > [!b] `b\n> > [[X]]` c', [['X', '[[X]]', 25, 30]], [], 1);
  });

  it('LF, CRLF and CR line endings', () => {
    for (const ending of ['\n', '\r\n', '\r']) {
      const content = `> [!x] \`a${ending}> [[X]]\` b${ending}> c [[Y]]`;
      const x = content.indexOf('[[X]]');
      const y = content.indexOf('[[Y]]');
      expectModelled(
        content,
        [
          ['X', '[[X]]', x, x + 5],
          ['Y', '[[Y]]', y, y + 5],
        ],
        [['Y', '[[Y]]', y, y + 5]],
        1,
      );
    }
  });

  it('tabs after ">" and lazy continuation lines', () => {
    expectModelled('>\t[!x] `a\n>\t[[X]]` b', [['X', '[[X]]', 12, 17]], [], 1);
    expectModelled('> [!x] t\nlazy `a\n[[X]]` b', [], [], 0);
  });

  it('a marker-only title: nothing can cross the line, the body keeps its own code spans', () => {
    expectModelled('> [!x]\n> `a [[X]]\n> b`', [], [], 0);
    expectModelled('> [!x]   \n> [[X]]', [['X', '[[X]]', 12, 17]], [['X', '[[X]]', 12, 17]], 0);
  });

  it('trailing spaces and a trailing "\\" on the title line', () => {
    expectModelled('> [!x] `a   \n> [[X]]` b', [['X', '[[X]]', 15, 20]], [], 1);
    expectModelled('> [!x] `a\\\n> [[X]]` b', [['X', '[[X]]', 13, 18]], [], 1);
  });

  it('a first paragraph that ends at a blank ">" line: the next paragraph is outside the model region', () => {
    expectModelled(
      '> [!x] `a\n>\n> [[X]]` b',
      [['X', '[[X]]', 14, 19]],
      [['X', '[[X]]', 14, 19]],
      0,
    );
  });
});

describe('Q-3 masking self-checks (a)–(d) fail loudly on corrupted inputs', () => {
  const body = '> [!x] `a\n> b [[X]]` c\n\n> [!y] d';
  const legacyDocument = legacyParseMarkdown(body);
  const callouts = q3Callouts(legacyDocument);
  const masked = legacyParseMarkdown(maskCalloutParagraphs(body, callouts));
  const maskedParagraph = q3Callouts(masked)[0]?.paragraph as LegacyParagraphNode;
  const paragraph = callouts[0]?.paragraph as LegacyParagraphNode;

  it('passes on the uncorrupted input and masks only the listed characters after the marker', () => {
    expect(callouts.map(({ callout }) => callout.span.start)).toEqual([0, 24]);
    expect(maskCalloutParagraphs(body, callouts)).toBe('> [!x] aa\n> b aaXaaa c\n\n> [!y] d');
    expect([...Q3_MASKED_CHARACTERS].sort()).toEqual(['!', '<', '[', '\\', ']', '`']);
    expect(maskedTreeProblems(legacyDocument, masked)).toEqual([]);
    expect(softBreakProblems(body, maskedParagraph)).toEqual([]);
    expect(segmentsOf(maskedParagraph)).toEqual([
      { start: 2, end: 9, lineEndingEnd: 10 },
      { start: 12, end: 22, lineEndingEnd: 22 },
    ]);
    expect(reconstructionProblems(body, segmentsOf(maskedParagraph), paragraph)).toEqual([]);
    expect(calloutPairingProblems(parseMarkdown(body), legacyDocument)).toEqual([]);
  });

  it('(a) reports a masked block tree that differs from the unmasked one', () => {
    const corrupted = legacyParseMarkdown('> [!x] `a\n\n> b [[X]]` c\n\n> [!y] d');
    expect(maskedTreeProblems(legacyDocument, corrupted)).toEqual([
      '(a) the masked legacy block tree differs from the unmasked one',
    ]);
  });

  it('(b) reports a missing soft break and an inline node left after masking', () => {
    const withoutBreak: LegacyParagraphNode = {
      ...maskedParagraph,
      children: maskedParagraph.children.filter((child) => child.type !== 'softBreak'),
    };
    expect(softBreakProblems(body, withoutBreak)).toEqual([
      '(b) paragraph@2: 0 soft breaks for 1 line endings',
    ]);
    expect(softBreakProblems(body, paragraph)).toEqual([
      '(b) paragraph@2: masked paragraph holds more than text and soft breaks',
      '(b) paragraph@2: 0 soft breaks for 1 line endings',
    ]);
  });

  it('(c) reports segments that do not rebuild the legacy inline content, e.g. when ">" is masked too', () => {
    const shifted = segmentsOf(maskedParagraph).map((segment, index) =>
      index === 1 ? { ...segment, start: segment.start - 2 } : segment,
    );
    expect(reconstructionProblems(body, shifted, paragraph)).toEqual([
      '(c) paragraph@2: segments do not rebuild the legacy inline content',
    ]);
    const lazyBody = '> [!x] `a\n> b [[X]]` c';
    const lazyCallouts = q3Callouts(legacyParseMarkdown(lazyBody));
    const overMasked = legacyParseMarkdown(
      maskCalloutParagraphs(lazyBody, lazyCallouts, new Set([...Q3_MASKED_CHARACTERS, '>'])),
    );
    const overMaskedParagraph = q3Callouts(overMasked)[0]?.paragraph as LegacyParagraphNode;
    expect([
      ...maskedTreeProblems(legacyParseMarkdown(lazyBody), overMasked),
      ...reconstructionProblems(
        lazyBody,
        segmentsOf(overMaskedParagraph),
        lazyCallouts[0]?.paragraph as LegacyParagraphNode,
      ),
    ]).not.toEqual([]);
  });

  it('(d) reports a callout missing on either side and a title span the model does not derive', () => {
    const asQuote: LegacyDocumentNode = {
      ...legacyDocument,
      children: legacyDocument.children.map((block) =>
        block.type === 'callout' && block.span.start === 24
          ? { type: 'blockQuote', span: block.span, children: block.children }
          : block,
      ),
    };
    expect(calloutPairingProblems(parseMarkdown(body), asQuote)).toEqual([
      '(d) callouts differ: current [[0,"x",null],[24,"y",null]], legacy [[0,"x",null]]',
    ]);
    const own = parseMarkdown(body);
    const withoutCallout: DocumentNode = { ...own, children: own.children.slice(0, 1) };
    expect(calloutPairingProblems(withoutCallout, legacyDocument)).toHaveLength(1);

    const shiftedTitle: DocumentNode = {
      ...own,
      children: own.children.map((block) =>
        block.type === 'callout' && block.span.start === 0
          ? { ...block, titleSpan: { start: 7, end: 8 } }
          : block,
      ),
    };
    expect(legacyModelProblems(comparison(body, { currentDocument: shiftedTitle }))).toEqual([
      '(d) callout@0: titleSpan {"start":7,"end":8}, model {"start":7,"end":9}',
    ]);
  });
});

describe('Q-3 in the commonmark.js reference (D-084 item 4): title line and body parsed separately', () => {
  it('gives the callout a title node and lets a title code span not reach the body, like the parser', () => {
    const source = '> [!note] `a\n> [[X]]` b';
    const shape = {
      type: 'document',
      children: [
        {
          type: 'callout',
          children: [
            { type: 'callout_title', children: [{ type: 'text', value: '`a' }] },
            { type: 'paragraph', children: [{ type: 'text', value: '[[X]]` b' }] },
          ],
        },
      ],
    };

    expect(referenceShapeOf(source)).toEqual(shape);
    expect(shapeOf(parseMarkdown(source))).toEqual(shape);
    expect(referenceWikiLinks(source).map((link) => link.target)).toEqual(['X']);
    expect(referenceWikiLinks('> [!note] `a\n> b` [[Y]] `c')).toEqual([]);
  });

  it('drops the body paragraph for a marker-only callout and keeps plain quotes and non-first paragraphs untouched', () => {
    expect(referenceShapeOf('> [!note]')).toEqual({
      type: 'document',
      children: [{ type: 'callout', children: [{ type: 'callout_title', children: [] }] }],
    });
    expect(referenceShapeOf('> `a\n> [[X]]`')).toEqual(shapeOf(parseMarkdown('> `a\n> [[X]]`')));
    expect(JSON.stringify(referenceShapeOf('> a\n>\n> [!note] b'))).not.toContain('callout');
    expect(JSON.stringify(referenceShapeOf('>\n> [!note] b'))).not.toContain('callout');
  });
});

describe('Q-3 legacy model on generated callout documents (property)', () => {
  it('explains every occurrence per occurrence, and the generated set hits both directions', () => {
    const inline = fc.constantFrom(
      '`',
      '``',
      '[[A]]',
      '[[B|b]]',
      '<span title="',
      '">',
      '<!-- ',
      ' -->',
      '[t](u ',
      '"',
      ')',
      '\\',
      'x',
      ' ',
    );
    const line = fc.constantFrom('\n> ', '\n', '\r\n> ', '\r', '\n>\n> ', '\n> > ', '\n- ');
    const prefix = fc.constantFrom(
      '> [!note] ',
      '> [!tip]- ',
      '> > [!x] ',
      '- > [!y] ',
      '>\t[!z] ',
    );
    const text = fc.array(inline, { maxLength: 6 }).map((parts) => parts.join(''));
    const document = fc
      .tuple(prefix, text, fc.array(fc.tuple(line, text), { minLength: 1, maxLength: 3 }))
      .map(
        ([start, title, rest]) =>
          start + title + rest.map(([ending, body]) => ending + body).join(''),
      );
    let appeared = 0;
    let disappeared = 0;
    fc.assert(
      fc.property(document, (content) => {
        const compared = comparison(content);
        expect(legacyModelProblems(compared)).toEqual([]);
        const own = new Set(compared.current.map((link) => JSON.stringify(link.span)));
        const old = new Set(compared.legacy.map((link) => JSON.stringify(link.span)));
        if ([...own].some((span) => !old.has(span))) appeared += 1;
        if ([...old].some((span) => !own.has(span))) disappeared += 1;
      }),
      runs(20261221, 1500),
    );

    expect(appeared).toBeGreaterThan(20);
    expect(disappeared).toBeGreaterThan(0);
  });
});
