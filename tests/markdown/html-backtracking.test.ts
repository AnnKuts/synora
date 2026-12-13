import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { BlockNode, InlineNode, ParagraphNode } from '../../src/markdown/ast.js';
import { parseMarkdown } from '../../src/markdown/markdown-parser.js';
import { runs } from '../support/property.js';
import { parseInChildProcess } from './support/isolated-parse.js';
import { scaled } from '../support/timeouts.js';

const PROCESS_DEADLINE = scaled(10_000);
const PER_INPUT_LIMIT = 250;

function inlineNodes(source: string): InlineNode[] {
  const [block, ...rest] = parseMarkdown(source).children;
  expect(rest).toEqual([]);
  expect(block?.type).toBe('paragraph');
  return (block as ParagraphNode).children;
}

function htmlValues(source: string): string[] {
  return inlineNodes(source).flatMap((node) => (node.type === 'htmlInline' ? [node.value] : []));
}

function blockTypes(source: string): BlockNode['type'][] {
  return parseMarkdown(source).children.map((block) => block.type);
}

const WHITESPACE = fc.constantFrom(' ', '  ', '\t', '\t\t', ' \t', '\t ', '   ');
const ATTRIBUTE_NAME = fc.constantFrom('b', 'data-x', 'x:y', '_z', 'a1');
const ATTRIBUTE_VALUE = fc.constantFrom('', '=v', '="v w"', "='v'", ' = "v"', '\t=\tv');

function unclosedTag(attributes: readonly [string, string, string][], end: string): string {
  return `<a${attributes.map(([space, name, value]) => space + name + value).join('')}${end}`;
}

const generatedTags = fc.sample(
  fc.tuple(
    fc.array(fc.tuple(WHITESPACE, ATTRIBUTE_NAME, ATTRIBUTE_VALUE), {
      minLength: 20,
      maxLength: 30,
    }),
    fc.constantFrom(' !>', '  ?>', '\t!>', ' x=">'),
    fc.constantFrom('', 'Write '),
  ),
  { ...runs(20261212, 40), numRuns: 40 },
);

const REPORTED_SHAPES = [
  ...Array.from({ length: 11 }, (_, index) => `<a${'  b'.repeat(20 + index)} !>`),
  `<a${'\t\tb'.repeat(28)} !>`,
  `<a${' \tb'.repeat(28)} !>`,
  `<a${'  b="x y"'.repeat(28)} !>`,
  `<a\n${'  b'.repeat(28)} !>`,
  `Write <b${'  word'.repeat(30)} (really).  Compare 2 > 1. [[Target]]`,
  `<a${' '.repeat(32_000)}!>`,
  `x <a${'\t'.repeat(32_000)}!>`,
];

describe('Markdown Parser — HTML tags with long attribute lists (EXT-02, syntax 3.2, AC-02.5)', () => {
  it(
    'parses unclosed tags with 20 to 30 double-spaced attributes and long whitespace runs in a separate process without hitting its deadline',
    async () => {
      const generated = generatedTags.map(
        ([attributes, end, prefix]) => prefix + unclosedTag(attributes, end),
      );
      const inputs = [...REPORTED_SHAPES, ...generated];

      const outcome = await parseInChildProcess(inputs, PROCESS_DEADLINE);

      expect(outcome.kind).toBe('finished');
      if (outcome.kind !== 'finished') return;
      expect(outcome.results.map((result) => result.input)).toEqual(inputs);
      const slow = outcome.results.filter((result) => result.milliseconds > PER_INPUT_LIMIT);
      expect(slow.map((result) => result.input.slice(0, 60))).toEqual([]);
      const prose = outcome.results.find((result) => result.input.startsWith('Write <b  word'));
      expect(prose?.wikiLinks).toEqual(['Target']);
    },
    scaled(60_000),
  );

  it('keeps an unclosed double-spaced tag as text, both inline and at the start of a line', () => {
    const inline = 'x <a  b  b !>';
    expect(htmlValues(inline)).toEqual([]);
    expect(blockTypes('<a  b  b !>')).toEqual(['paragraph']);
    expect(htmlValues(`<a${' '.repeat(40)}!>`)).toEqual([]);
  });

  it('still reads valid tags whose attributes are separated by runs of spaces and tabs', () => {
    expect(htmlValues('x <a  b="1"\tc=\'2\'  d=e   /> y')).toEqual([
      '<a  b="1"\tc=\'2\'  d=e   />',
    ]);
    expect(htmlValues('x <a b  =  "c"> y')).toEqual(['<a b  =  "c">']);
    expect(htmlValues('x </a  > y')).toEqual(['</a  >']);
  });

  it('allows one line ending inside the whitespace of a tag, never two', () => {
    expect(htmlValues('x <a\n  b\n\tc="d">')).toEqual(['<a\nb\nc="d">']);
    expect(htmlValues('x <a b\n= "c">')).toEqual(['<a b\n= "c">']);
    expect(htmlValues('x <a b=\n"c">')).toEqual(['<a b=\n"c">']);
    expect(htmlValues('x <a  \n  b>')).toEqual(['<a  \nb>']);
    expect(htmlValues('x <a\n')).toEqual([]);
  });

  it('starts an HTML block of condition 7 only for a complete tag alone on its line', () => {
    expect(blockTypes('<a  b="1"\tc  >\ntext')).toEqual(['htmlBlock']);
    expect(blockTypes('</a\t>')).toEqual(['htmlBlock']);
    expect(blockTypes('<a  b  !>\ntext')).toEqual(['paragraph']);
    expect(blockTypes(`<a${'  b'.repeat(30)}>`)).toEqual(['htmlBlock']);
  });
});
