import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { InlineNode, SourceSpan } from '../../src/markdown/ast.js';
import { scanTableRow } from '../../src/markdown/block-parser.js';
import { parseInlines } from '../../src/markdown/inline-parser.js';
import { runs } from '../support/property.js';
import { reach, share } from '../support/reach.js';

const token = fc.constantFrom(
  '`',
  '``',
  '```',
  '\\',
  '\\`',
  '\\|',
  '[[',
  ']]',
  '[',
  ']',
  '|',
  'a',
  ' ',
  'T',
  '#',
  '<a title="',
  '">',
  '<!-- ',
  ' -->',
  '<',
  '>',
);
const rowText = fc.array(token, { minLength: 1, maxLength: 24 }).map((parts) => parts.join(''));

function inlineCodeSpans(nodes: readonly InlineNode[]): SourceSpan[] {
  const spans: SourceSpan[] = [];
  const pending = [...nodes].reverse();
  for (let node = pending.pop(); node !== undefined; node = pending.pop()) {
    if (node.type === 'inlineCode') spans.push(node.span);
    if ('children' in node) {
      for (let index = node.children.length - 1; index >= 0; index--) {
        pending.push(node.children[index] as InlineNode);
      }
    }
  }
  return spans;
}

function referenceSpans(text: string): SourceSpan[] {
  return inlineCodeSpans(
    parseInlines(text, [{ start: 0, end: text.length, lineEndingEnd: text.length }]),
  );
}

function looseScanner(text: string): SourceSpan[] {
  const spans: SourceSpan[] = [];
  let position = 0;
  while (position < text.length) {
    if (text[position] === '\\') {
      position += 2;
    } else if (text[position] === '`') {
      let open = position;
      while (text[open] === '`') open += 1;
      const close = text.indexOf('`', open);
      if (close === -1) {
        position = open;
      } else {
        let end = close;
        while (text[end] === '`') end += 1;
        spans.push({ start: position, end });
        position = end;
      }
    } else {
      position += 1;
    }
  }
  return spans;
}

describe('MD-02b.6 protective scan (D-082): the code spans a row scan protects equal the inlineCode spans of parseInlines on the same row', () => {
  it('holds on rows dense in backticks, escapes, "[[", "]]" and pipes', () => {
    let withCode = 0;
    let withPipeInCode = 0;
    fc.assert(
      fc.property(rowText, (text) => {
        const scanned = scanTableRow(text, 0, text.length).codeSpans;
        const expected = referenceSpans(text);
        expect(scanned).toEqual(expected);
        if (expected.length > 0) withCode += 1;
        if (expected.some((code) => text.slice(code.start, code.end).includes('|'))) {
          withPipeInCode += 1;
        }
      }),
      runs(20261222, 5000),
    );
    expect(withCode).toBeGreaterThan(300);
    expect(withPipeInCode).toBeGreaterThan(50);
  });

  it('scans a row inside a larger source with absolute offsets', () => {
    const source = 'xx| `a|b` | [[T|l]] | \\| |yy';
    const scan = scanTableRow(source, 2, source.length - 2);
    expect(scan).toEqual({
      pipes: [2, 10, 20, 25],
      codeSpans: [{ start: 4, end: 9 }],
      wikiLinks: [{ start: 12, end: 19 }],
    });
  });

  it('sabotage: a scanner that accepts a closing run of a different length is caught by the same property', () => {
    const result = fc.check(
      fc.property(rowText, (text) => {
        expect(looseScanner(text)).toEqual(referenceSpans(text));
      }),
      runs(20261222, 3000),
    );
    expect(result.failed).toBe(true);
  });
});

describe('MD-F.3 generator reach (fc.statistics): table row texts', () => {
  it('reaches code spans, pipes inside code, wiki links and escaped pipes', () => {
    const shares = reach(
      rowText,
      (text) => {
        const scan = scanTableRow(text, 0, text.length);
        const labels = new Set<string>();
        if (scan.codeSpans.length > 0) labels.add('code span');
        if (scan.codeSpans.some((code) => text.slice(code.start, code.end).includes('|'))) {
          labels.add('pipe inside code');
        }
        if (scan.wikiLinks.length > 0) labels.add('wiki link');
        if (text.includes('\\|')) labels.add('escaped pipe');
        if (scan.pipes.length >= 2) labels.add('2+ splitting pipes');
        return labels.size === 0 ? ['none of them'] : [...labels];
      },
      runs(20261222, 5000),
    );
    expect(share(shares, 'code span')).toBeGreaterThan(4);
    expect(share(shares, 'pipe inside code')).toBeGreaterThan(1);
    expect(share(shares, 'wiki link')).toBeGreaterThan(1);
    expect(share(shares, 'escaped pipe')).toBeGreaterThan(12);
    expect(share(shares, '2+ splitting pipes')).toBeGreaterThan(1.5);
  });
});
