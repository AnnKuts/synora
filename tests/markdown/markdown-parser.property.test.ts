import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { parseMarkdown } from '../../src/markdown/markdown-parser.js';
import { runs } from '../support/property.js';
import { scaled } from '../support/timeouts.js';
import { isInSupportedSubset, referenceShapeOf, shapeOf } from './support/commonmark-reference.js';
import { anyText, lineEndingTokens, markdownLike } from './support/generators.js';
import { expectWellFormedSpans } from './support/spans.js';

describe('Markdown Parser — properties', () => {
  it(
    'produces a tree of ordered, nested spans for any input, with text and escapes equal to their source slices',
    () => {
      fc.assert(
        fc.property(anyText, (source) => {
          const document = parseMarkdown(source);

          expect(document.span).toEqual({ start: 0, end: source.length });
          expectWellFormedSpans(source, document, document.span);
        }),
        runs(20261201, 2000),
      );
    },
    scaled(60_000),
  );

  it(
    'AC-02.5: generated documents in the supported subset have the same structure as commonmark.js 0.31.2',
    () => {
      fc.assert(
        fc.property(markdownLike, (source) => {
          fc.pre(isInSupportedSubset(source));

          expect(shapeOf(parseMarkdown(source))).toEqual(referenceShapeOf(source));
        }),
        runs(20261202, 3000),
      );
    },
    scaled(60_000),
  );

  it(
    'line ending style (LF, CRLF, CR) does not change the document structure',
    () => {
      fc.assert(
        fc.property(lineEndingTokens, (tokens) => {
          const lf = tokens.join('');

          const structure = shapeOf(parseMarkdown(lf));

          expect(shapeOf(parseMarkdown(lf.replace(/\n/g, '\r\n')))).toEqual(structure);
          expect(shapeOf(parseMarkdown(lf.replace(/\n/g, '\r')))).toEqual(structure);
        }),
        runs(20261203, 1000),
      );
    },
    scaled(60_000),
  );
});
