import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { SourceSpan } from '../../src/markdown/ast.js';
import { parseMarkdown } from '../../src/markdown/markdown-parser.js';
import { runs } from '../support/property.js';
import { parseMarkdown as legacyParseMarkdown } from './legacy-markdown/markdown-parser.js';
import { tableModel, tablePairingProblems } from './support/legacy-model.js';
import { descendants } from '../markdown/support/ast-walk.js';
import { allSpecExamples } from '../markdown/support/commonmark-reference.js';

interface CodeSpanFacts {
  span: SourceSpan;
  value: string;
}

function codeSpans(document: { children: readonly unknown[] }): CodeSpanFacts[] {
  return descendants(document.children as Parameters<typeof descendants>[0]).flatMap((node) =>
    node.type === 'inlineCode' ? [{ span: node.span, value: node.value }] : [],
  );
}

function overlapsAny(span: SourceSpan, regions: readonly SourceSpan[]): boolean {
  return regions.some((region) => span.start < region.end && region.start < span.end);
}

function outside(codes: readonly CodeSpanFacts[], regions: readonly SourceSpan[]): CodeSpanFacts[] {
  return codes.filter((code) => !overlapsAny(code.span, regions));
}

function tableRegionProblems(text: string, document: ReturnType<typeof parseMarkdown>): string[] {
  const model = tableModel(text);
  const inside = (span: SourceSpan, outer: SourceSpan) =>
    span.start >= outer.start && span.end <= outer.end;
  const cells = model.tables.flatMap((table) => table.cells.flat());
  return [
    ...model.problems,
    ...tablePairingProblems(model.tables, document),
    ...codeSpans(document).flatMap((code) =>
      (overlapsAny(code.span, model.regions) &&
        !model.regions.some((region) => inside(code.span, region))) ||
      (overlapsAny(code.span, cells) && !cells.some((cell) => inside(code.span, cell)))
        ? [`code span ${code.span.start}:${code.span.end} crosses a table region or cell`]
        : [],
    ),
  ];
}

const backtickHeavy = fc
  .array(
    fc.constantFrom(
      '`',
      '``',
      '```',
      '````',
      'a',
      ' ',
      '  ',
      '\n',
      '\r\n',
      '\n\n',
      '\\`',
      '\\',
      '[',
      ']',
      '](u)',
      '[[A]]',
      '<a>',
      '<',
      '>',
      '|',
      '*',
      '    ',
      '- ',
      '> ',
      '# ',
      'é',
      '😀',
    ),
    { maxLength: 40, size: 'max' },
  )
  .map((tokens) => tokens.join(''));

describe('inline parser on the shared module keeps the frozen pre-track code spans (legacy oracle, D-079)', () => {
  it('finds the same code spans (span and value) on all 652 CommonMark spec examples', () => {
    const examples = allSpecExamples();
    expect(examples).toHaveLength(652);
    const failures = examples.flatMap((example) =>
      JSON.stringify(codeSpans(parseMarkdown(example.markdown))) ===
      JSON.stringify(codeSpans(legacyParseMarkdown(example.markdown)))
        ? []
        : [example.number],
    );
    expect(failures).toEqual([]);
    expect(
      examples.filter((example) => codeSpans(parseMarkdown(example.markdown)).length > 0).length,
    ).toBeGreaterThanOrEqual(30);
  });

  it('finds the same code spans on generated backtick-heavy documents outside the D-090 table regions (D-101 item 3)', () => {
    let withCode = 0;
    let compared = 0;
    fc.assert(
      fc.property(backtickHeavy, (text) => {
        const document = parseMarkdown(text);
        const current = codeSpans(document);
        compared += 1;
        if (current.length > 0) withCode += 1;
        expect(tableRegionProblems(text, document)).toEqual([]);
        const { regions } = tableModel(text);
        expect(outside(current, regions)).toEqual(
          outside(codeSpans(legacyParseMarkdown(text)), regions),
        );
      }),
      runs(20261221, 1500),
    );
    expect(withCode / compared).toBeGreaterThan(0.2);
  });

  it('D-101 item 3: a pre-track code span across a table header is compared only outside the table regions; cell code spans stay inside their cell', () => {
    for (const ending of ['\n', '\r\n', '\r']) {
      const quote = 3 + 2 * ending.length;
      const text = `\`x\`${ending}${ending}> \`\`${ending}>|- ${ending}\`\``;
      const document = parseMarkdown(text);
      const { regions } = tableModel(text);
      const x = { span: { start: 0, end: 3 }, value: 'x' };

      expect(tableRegionProblems(text, document)).toEqual([]);
      expect(regions).toEqual([{ start: quote + 2, end: text.length }]);
      expect(codeSpans(legacyParseMarkdown(text))).toEqual([
        x,
        { span: { start: quote + 2, end: text.length }, value: '|- ' },
      ]);
      expect(codeSpans(document)).toEqual([x]);
      expect(outside(codeSpans(document), regions)).toEqual([x]);
    }
    const cells = '| `a|b` | `c` |\n|---|---|\n| `d` | e |';
    expect(tableRegionProblems(cells, parseMarkdown(cells))).toEqual([]);
    expect(codeSpans(parseMarkdown(cells)).map((code) => code.value)).toEqual(['a|b', 'c', 'd']);
    expect(outside(codeSpans(parseMarkdown(cells)), tableModel(cells).regions)).toEqual([]);
  });
});
