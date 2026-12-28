import { describe, expect, it } from 'vitest';
import type { BlockNode, DocumentNode } from '../../src/markdown/ast.js';
import { LineCursor } from '../../src/markdown/line-cursor.js';
import { parseMarkdown } from '../../src/markdown/markdown-parser.js';
import { descendants } from '../markdown/support/ast-walk.js';

interface Work {
  length: number;
  cursorCalls: number;
  indexOfScanned: number;
}

const CURSOR_METHODS = [
  'startLine',
  'charAt',
  'restFromNextNonspace',
  'findNextNonspace',
  'advanceNextNonspace',
  'advanceColumns',
  'advanceCharacters',
  'restOfLineForCode',
] as const;

function measure(source: string, check: (document: DocumentNode) => void): Work {
  const prototype = LineCursor.prototype as unknown as Record<
    string,
    (...args: unknown[]) => unknown
  >;
  const originals = CURSOR_METHODS.map((name) => [name, prototype[name]] as const);
  const stringIndexOf = String.prototype.indexOf;
  let cursorCalls = 0;
  let indexOfScanned = 0;
  for (const [name, original] of originals) {
    prototype[name] = function (this: unknown, ...args: unknown[]) {
      cursorCalls += 1;
      return (original as (...inner: unknown[]) => unknown).apply(this, args);
    };
  }
  String.prototype.indexOf = function (this: string, search: string, position?: number): number {
    const found = stringIndexOf.call(this, search, position);
    indexOfScanned += (found === -1 ? this.length : found + search.length) - (position ?? 0);
    return found;
  };
  let document: DocumentNode;
  try {
    document = parseMarkdown(source);
  } finally {
    for (const [name, original] of originals) prototype[name] = original as never;
    String.prototype.indexOf = stringIndexOf;
  }
  check(document);
  return { length: source.length, cursorCalls, indexOfScanned };
}

function count(document: DocumentNode, type: string): number {
  return descendants([document]).filter((node) => node.type === type).length;
}

const DOUBLING = 2.05;

function expectLinear(
  works: readonly Work[],
  cursorPerCharacter: number,
  scannedPerCharacter: number,
) {
  for (const work of works) {
    expect([work.length, 'cursor', work.cursorCalls <= cursorPerCharacter * work.length]).toEqual([
      work.length,
      'cursor',
      true,
    ]);
    expect([
      work.length,
      'indexOf',
      work.indexOfScanned <= scannedPerCharacter * work.length,
    ]).toEqual([work.length, 'indexOf', true]);
  }
  for (let index = 1; index < works.length; index++) {
    const [previous, next] = [works[index - 1] as Work, works[index] as Work];
    expect(next.length / previous.length).toBeGreaterThan(1.9);
    expect(next.cursorCalls / previous.cursorCalls).toBeLessThanOrEqual(DOUBLING);
    if (previous.indexOfScanned > 0) {
      expect(next.indexOfScanned / previous.indexOfScanned).toBeLessThanOrEqual(DOUBLING);
    }
  }
}

describe('MD-03.5 comment work counts (LineCursor calls and indexOf-scanned characters; not wall-clock) at four sizes', () => {
  it('100,000 inline %% pairs in one paragraph: each closer search scans only up to its closer', () => {
    const works = [12_500, 25_000, 50_000, 100_000].map((pairs) => {
      const work = measure('%%a%% '.repeat(pairs), (document) => {
        expect(count(document, 'comment')).toBe(pairs);
      });
      return work;
    });
    expectLinear(works, 1, 1);
  });

  it('50,000 unmatched %% in separate list items: one failing lookahead line per opener, inline text', () => {
    const works = [6_250, 12_500, 25_000, 50_000].map((items) => {
      const work = measure('- %%\n'.repeat(items), (document) => {
        const [list] = document.children as [BlockNode];
        expect(list.type === 'list' ? list.children.length : 0).toBe(items);
        expect(count(document, 'comment') + count(document, 'commentBlock')).toBe(0);
      });
      return work;
    });
    expectLinear(works, 40, 0);
  });

  it('an unclosed %% at the top of a 10 MB note: the block lookahead scans the note once', () => {
    const line = 'plain text line [[A]]\n\n';
    const works = [1.25, 2.5, 5, 10].map((megabytes) => {
      const source = `%%\n\n${line.repeat(Math.ceil((megabytes * 1024 * 1024) / line.length))}`;
      const work = measure(source, (document) => {
        expect(count(document, 'comment') + count(document, 'commentBlock')).toBe(0);
        expect(document.children[0]).toEqual({
          type: 'paragraph',
          span: { start: 0, end: 2 },
          children: [{ type: 'text', value: '%%', span: { start: 0, end: 2 } }],
        });
      });
      return work;
    });
    expect(works[3]?.length).toBeGreaterThan(10 * 1024 * 1024);
    expectLinear(works, 8, 0);
  }, 120_000);

  it('an unclosed %% at the top of one long paragraph: the inline closer search scans it once', () => {
    const works = [25_000, 50_000, 100_000, 200_000].map((lines) => {
      const work = measure(`%% ${'text [[A]]\n'.repeat(lines)}`, (document) => {
        expect(count(document, 'comment')).toBe(0);
      });
      return work;
    });
    expectLinear(works, 12, 1.1);
  }, 120_000);

  it('alternating %% and backticks: comments and code spans pair by first opener in linear work', () => {
    const works = [25_000, 50_000, 100_000, 200_000].map((units) => {
      const work = measure(`\`${'%%`'.repeat(units)}`, (document) => {
        expect(count(document, 'comment') + count(document, 'inlineCode')).toBeGreaterThan(
          units / 2,
        );
      });
      return work;
    });
    expectLinear(works, 1, 2);
  });

  it('N failing comment-block openers in one quote with the closer outside it', () => {
    const works = [2_500, 5_000, 10_000, 20_000].map((openers) => {
      const work = measure(`${'> %%\n> a\nlazy\n'.repeat(openers)}\n%%\n`, (document) => {
        const [quote] = document.children as [BlockNode];
        expect(quote.type).toBe('blockQuote');
        expect(document.children).toHaveLength(2);
        expect(count(document, 'commentBlock')).toBe(0);
      });
      return work;
    });
    expectLinear(works, 40, 1);
  });

  it('N failing comment-block openers with no closer at all, in one list and in one lazy quote', () => {
    const list = [2_500, 5_000, 10_000, 20_000].map((openers) => {
      const work = measure('- %%\n  a\n'.repeat(openers), (document) => {
        expect(count(document, 'commentBlock')).toBe(0);
        expect(count(document, 'listItem')).toBe(openers);
      });
      return work;
    });
    expectLinear(list, 40, 1);
    const quote = [2_500, 5_000, 10_000, 20_000].map((openers) => {
      const work = measure('> %%\nlazy\n'.repeat(openers), (document) => {
        expect(document.children.map((block) => block.type)).toEqual(['blockQuote']);
        expect(count(document, 'commentBlock')).toBe(0);
        expect(count(document, 'comment')).toBe(openers / 2);
      });
      return work;
    });
    expectLinear(quote, 40, 1);
  });

  it('MD-03-r closed comment blocks without a closer cache: a long block at the top level, inside > and a sequence of blocks', () => {
    const sizes = [5_000, 10_000, 20_000, 40_000];
    const top = sizes.map((lines) =>
      measure(`%%\n${'x\n'.repeat(lines)}%%`, (document) => {
        expect(document.children.map((block) => block.type)).toEqual(['commentBlock']);
        expect(document.children[0]?.span).toEqual({ start: 0, end: 5 + 2 * lines });
      }),
    );
    expectLinear(top, 40, 1);
    const quoted = sizes.map((lines) =>
      measure(`> %%\n${'> x\n'.repeat(lines)}> %%`, (document) => {
        const [quote] = document.children as [BlockNode];
        expect(quote.type === 'blockQuote' ? quote.children.map((b) => b.type) : []).toEqual([
          'commentBlock',
        ]);
        expect(count(document, 'commentBlock')).toBe(1);
      }),
    );
    expectLinear(quoted, 40, 1);
    const sequence = sizes.map((blocks) =>
      measure('%%\nx\n%%\n'.repeat(blocks), (document) => {
        expect(document.children).toHaveLength(blocks);
        expect(count(document, 'commentBlock')).toBe(blocks);
      }),
    );
    expectLinear(sequence, 40, 1);
  });
});
