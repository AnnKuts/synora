import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { LinkScanner, ScanSource } from '../../src/markdown/inline-parser.js';
import { parseMarkdown } from '../../src/markdown/markdown-parser.js';
import { runs } from '../support/property.js';
import { reach, share } from '../support/reach.js';

function scanReads(source: string): number {
  const original = ScanSource.prototype.read;
  let reads = 0;
  ScanSource.prototype.read = function (this: ScanSource, position: number) {
    reads += 1;
    return original.call(this, position);
  };
  try {
    parseMarkdown(source);
  } finally {
    ScanSource.prototype.read = original;
  }
  return reads;
}

function backslashes(source: string): number {
  let count = 0;
  for (const char of source) if (char === '\\') count += 1;
  return count;
}

function bound(source: string): number {
  return 9 * source.length + 8 * backslashes(source);
}

function stringsReachableFrom(root: object): string[] {
  const found: string[] = [];
  const seen = new Set<object>();
  const pending: unknown[] = [root];
  while (pending.length > 0) {
    const value = pending.pop();
    if (typeof value === 'string') {
      found.push(value);
    } else if (typeof value === 'object' && value !== null && !seen.has(value)) {
      seen.add(value);
      if (ArrayBuffer.isView(value)) continue;
      for (const key of Reflect.ownKeys(value)) {
        pending.push((value as Record<PropertyKey, unknown>)[key]);
      }
    }
  }
  return found;
}

const SCAN_TOKENS = [
  '](',
  '(',
  ')',
  '<',
  '>',
  '"',
  "'",
  '\\',
  ' ',
  '\n',
  '\n\n',
  '[',
  '![',
  ']',
  'b',
  '\\(',
  '\\)',
  '\\<',
  '\\"',
  '[a](b',
  '[a](<b',
  '[a](b "t',
  "[a](b 't",
  '[a](b (t',
  '[a](x[b](<c)> "',
  '[a](b)',
  '[a](<b> "t")',
];

const mixedDocument = fc
  .array(fc.constantFrom(...SCAN_TOKENS), { maxLength: 400, size: 'max' })
  .map((tokens) => tokens.join(''));

const repeatedDocument = fc
  .tuple(
    fc.array(fc.constantFrom(...SCAN_TOKENS), { minLength: 1, maxLength: 4 }),
    fc.integer({ min: 50, max: 600 }),
    fc.array(fc.constantFrom(...SCAN_TOKENS), { maxLength: 4 }),
  )
  .map(([unit, times, tail]) => unit.join('').repeat(times) + tail.join(''));

describe('MD-DF01 review fix 4: the scanner exposes no character access besides the counted ScanSource.read (structural check: module-level and closure bypasses are not detected, see handoff)', () => {
  it('ScanSource exposes no character access besides read and keeps the text in a private field', () => {
    const source = new ScanSource('[a](<b> "t")');

    expect(Object.getOwnPropertyNames(ScanSource.prototype).sort()).toEqual([
      'constructor',
      'read',
    ]);
    expect(Reflect.ownKeys(source)).toEqual(['length']);
    expect(source.length).toBe(12);
    expect(stringsReachableFrom(source)).toEqual([]);
  });

  it('LinkScanner takes only a ScanSource and holds no string after scanning destinations and titles', () => {
    const scanner = new LinkScanner(new ScanSource('[a](b(c) "t") [d](<e> \'f\')'));

    expect(LinkScanner.length).toBe(1);
    expect(scanner.destination(4)).toEqual({ valueStart: 4, valueEnd: 8, end: 8 });
    expect(scanner.title(9)).toBe(12);
    expect(scanner.destination(18)).toEqual({ valueStart: 19, valueEnd: 20, end: 21 });
    expect(scanner.title(22)).toBe(25);
    expect(stringsReachableFrom(scanner)).toEqual([]);
  });
});

describe('MD-DF01 review fixes 1 and 2: link-scan reads ≤ 9·len + 8·(number of backslashes) on generated inputs', () => {
  it('stays within the bound on mixed documents of "](", parentheses, angle brackets, quotes, backslashes, spaces and line endings', () => {
    let withReads = 0;
    fc.assert(
      fc.property(mixedDocument, (source) => {
        const reads = scanReads(source);
        if (reads > 0) withReads += 1;
        expect(reads).toBeLessThanOrEqual(bound(source));
      }),
      runs(20261221, 400),
    );
    expect(withReads).toBeGreaterThan(300);
  });

  it('stays within the bound on long repetitions of short mixed units', () => {
    fc.assert(
      fc.property(repeatedDocument, (source) => {
        expect(scanReads(source)).toBeLessThanOrEqual(bound(source));
      }),
      runs(20261222, 200),
    );
  });

  it('scans a title start reached by an unbracketed and an angle destination twice, not more (repeated title start)', () => {
    const unit = '[a](x[b](<c)> "';
    const small = scanReads(`${unit}${'t'.repeat(1000)}`);
    const large = scanReads(`${unit}${'t'.repeat(8000)}`);

    expect(small).toBe(3022);
    expect(large).toBe(24022);
    expect(large).toBeLessThanOrEqual(bound(`${unit}${'t'.repeat(8000)}`));
  });
});

describe('MD-F.3 generator reach (fc.statistics): mixed and repeated link-scan documents', () => {
  it('reaches links, titles, angle destinations and long inputs', () => {
    const classify = (source: string) => {
      const labels = new Set<string>();
      for (const node of parseMarkdown(source).children.flatMap((block) =>
        'children' in block
          ? (block.children as Array<{ type: string; title?: string | null; destination?: string }>)
          : [],
      )) {
        if (node.type === 'link') labels.add(node.title === null ? 'link' : 'link with title');
      }
      if (source.includes('](<')) labels.add('angle destination');
      labels.add(source.length >= 1000 ? 'length >= 1000' : 'length < 1000');
      return [...labels];
    };
    const mixed = reach(mixedDocument, classify, runs(20261221, 400));
    const repeated = reach(repeatedDocument, classify, runs(20261222, 200));
    expect(share(mixed, 'link with title')).toBeGreaterThan(40);
    expect(share(mixed, 'angle destination')).toBeGreaterThan(40);
    expect(share(repeated, 'length >= 1000')).toBeGreaterThan(40);
    expect(share(repeated, 'link')).toBeGreaterThan(5);
  });
});
