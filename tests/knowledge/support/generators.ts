import fc from 'fast-check';
import { markdownToken } from '../../markdown/support/generators.js';

export const plainTarget = fc.stringMatching(/^[A-Za-zА-Яа-я0-9][A-Za-zА-Яа-я0-9 /._-]{0,10}$/);

export const plainNote = fc.array(
  fc.tuple(plainTarget, fc.constantFrom('paragraph', 'item', 'heading')),
  {
    minLength: 1,
    maxLength: 6,
    size: 'max',
  },
);

const nameCharacter = fc.oneof(
  { weight: 6, arbitrary: fc.constantFrom(...'AbcXyzЖжї019'.split('')) },
  { weight: 2, arbitrary: fc.constantFrom(' ', '\t', '-', '_', '.', '/') },
  {
    weight: 3,
    arbitrary: fc.constantFrom('\u{1F600}', '\u{1F389}', '\u{1D538}', '\u{20BB7}', 'é', '中'),
  },
);

const name = fc
  .tuple(
    fc.constantFrom('A', 'z', 'Ж', '\u{1F600}', '\u{1D538}'),
    fc.array(nameCharacter, { maxLength: 8, size: 'max' }),
  )
  .map(([first, rest]) => first + rest.join(''));

export interface GeneratedLink {
  target: string;
  heading: string | null;
  label: string | null;
  kind: 'paragraph' | 'item' | 'heading' | 'quote' | 'callout' | 'setext' | 'html';
  before: string;
}

export const generatedLink: fc.Arbitrary<GeneratedLink> = fc.record({
  target: name,
  heading: fc.option(name, { nil: null }),
  label: fc.option(name, { nil: null }),
  kind: fc.constantFrom('paragraph', 'item', 'heading', 'quote', 'callout', 'setext', 'html'),
  before: fc.array(nameCharacter, { maxLength: 4, size: 'max' }).map((chars) => chars.join('')),
});

export const linkDocument = fc.record({
  links: fc.array(generatedLink, { minLength: 1, maxLength: 8, size: 'max' }),
  lineEnding: fc.constantFrom('\n', '\r\n', '\r'),
  frontmatter: fc.boolean(),
});

export function rawOf(link: GeneratedLink): string {
  const heading = link.heading === null ? '' : `#${link.heading}`;
  const label = link.label === null ? '' : `|${link.label}`;
  return `[[${link.target}${heading}${label}]]`;
}

export function renderLink(link: GeneratedLink): string {
  if (link.kind === 'item') return `- see ${link.before}${rawOf(link)} end`;
  if (link.kind === 'heading') return `## ${link.before}${rawOf(link)} end`;
  if (link.kind === 'quote') return `> > see ${link.before}${rawOf(link)} end`;
  if (link.kind === 'callout') return `> [!note]- see ${link.before}${rawOf(link)} end\n> body`;
  if (link.kind === 'setext') return `Title ${link.before}${rawOf(link)} end\n---`;
  if (link.kind === 'html') {
    return `<!-- [[hidden]] -->\nNext <span title="[[x]]">${link.before}${rawOf(link)}</span> end`;
  }
  return `Text ${link.before}${rawOf(link)} here.`;
}

const wikiToken = fc.constantFrom(
  '[[w]]',
  '[[A|b]]',
  '[[A#h|l]]',
  '[[',
  ']]',
  '`[[c]]`',
  '``[[c]] ` x``',
  '# `[[h]]` [[H]]',
  '[x](y [[w]])',
  '[x]([[w]])',
  '[[w]](z)',
  '[x](y "[[t]]")',
  '[x [[in]] y](z)',
  '```\n[[f]]\n```',
  '> [[q]]',
  '> [!note] [[c]]\n> body [[b]]',
  '> ~~~\n> [[f]]\n> ~~~',
  '>     [[i]]',
  'T\n\n***\n    [[k]]',
  'T\n---\n    [[s]]',
  'T [[s]]\n===',
  '<!-- [[h]] -->',
  '<div>[[d]]</div>',
  '<pre>\n[[p]]\n</pre>\n[[after]]',
  'a <span>[[s]]</span> <!-- [[c]] -->',
  '<a title="[[t]]">',
  '> <!--\n> [[q]]\n> -->',
);

export const wikiMarkdown = fc
  .array(fc.oneof({ weight: 2, arbitrary: markdownToken }, { weight: 1, arbitrary: wikiToken }), {
    maxLength: 30,
    size: 'max',
  })
  .map((tokens) => tokens.join(''));

export interface RobustBlock {
  markdown: string;
  links: string[];
  kind: string;
  depth: number;
  longestLine: number;
}

const robustTarget = fc.constantFrom('A', 'Deep note', 'Ж', '\u{1F600}x', 'z/Path');
const lineEnding = fc.constantFrom('\n', '\r\n', '\r');

const deepSingleLine = fc
  .tuple(fc.integer({ min: 100, max: 12_000 }), robustTarget)
  .map(([depth, target]): RobustBlock => {
    const markdown = `${'- '.repeat(depth)}see [[${target}]]`;
    return {
      markdown,
      links: [target],
      kind: 'deep list (one line)',
      depth,
      longestLine: markdown.length,
    };
  });

const deepQuote = fc
  .tuple(fc.integer({ min: 100, max: 12_000 }), robustTarget, fc.boolean())
  .map(([depth, target, callout]): RobustBlock => {
    const markdown = `${'> '.repeat(depth)}${callout ? '[!note] ' : ''}see [[${target}]]`;
    return {
      markdown,
      links: [target],
      kind: callout ? 'deep callout' : 'deep block quote',
      depth,
      longestLine: markdown.length,
    };
  });

const deepMultiLine = fc
  .tuple(fc.integer({ min: 20, max: 120 }), robustTarget, lineEnding)
  .map(([depth, target, ending]): RobustBlock => {
    const lines = Array.from(
      { length: depth },
      (_, level) => `${'  '.repeat(level)}- [[${target}]]`,
    );
    return {
      markdown: lines.join(ending),
      links: lines.map(() => target),
      kind: 'deep list (one level per line)',
      depth,
      longestLine: lines.at(-1)?.length ?? 0,
    };
  });

const longParagraph = fc
  .tuple(fc.integer({ min: 500, max: 5_000 }), fc.integer({ min: 7, max: 97 }), robustTarget)
  .map(([words, every, target]): RobustBlock => {
    const parts = Array.from({ length: words }, (_, index) =>
      index % every === 0 ? `[[${target}]]` : `word${index}`,
    );
    const markdown = parts.join(' ');
    return {
      markdown,
      links: parts.filter((part) => part.startsWith('[[')).map(() => target),
      kind: 'long paragraph',
      depth: 0,
      longestLine: markdown.length,
    };
  });

const shortBlock = fc
  .tuple(
    fc.constantFrom(
      'heading',
      'item',
      'paragraph',
      'fence',
      'indented',
      'inline code',
      'quote',
      'callout',
      'quoted fence',
      'quoted indented code',
      'break then indented',
      'setext then indented',
      'html comment',
      'html block then link',
      'inline html',
      'quoted html',
    ),
    robustTarget,
    lineEnding,
  )
  .map(([kind, target, ending]): RobustBlock => {
    const block = (markdown: string, links: string[]): RobustBlock => ({
      markdown,
      links,
      kind,
      depth: 0,
      longestLine: Math.max(...markdown.split(/\r\n|\n|\r/).map((line) => line.length)),
    });
    switch (kind) {
      case 'heading':
        return block(`## Title [[${target}]]`, [target]);
      case 'item':
        return block(`1. first [[${target}]]${ending}2. second`, [target]);
      case 'fence':
        return block(['```', `[[${target}]]`, '```'].join(ending), []);
      case 'indented':
        return block(`End.${ending}${ending}    [[${target}]]`, []);
      case 'inline code':
        return block(`Code \`[[${target}]]\` and [[${target}]]`, [target]);
      case 'quote':
        return block(`> Quote [[${target}]]${ending}lazy [[${target}]]`, [target, target]);
      case 'callout':
        return block(`> [!tip]+ Title [[${target}]]${ending}> body [[${target}]]`, [
          target,
          target,
        ]);
      case 'quoted fence':
        return block(['> [!note]', '> ~~~', `> [[${target}]]`, '> ~~~'].join(ending), []);
      case 'quoted indented code':
        return block(`>     [[${target}]]`, []);
      case 'break then indented':
        return block(`End.${ending}${ending}***${ending}    [[${target}]]`, []);
      case 'setext then indented':
        return block(`Title [[${target}]]${ending}---${ending}    [[${target}]]`, [target]);
      case 'html comment':
        return block(['<!--', `[[${target}]]`, '-->'].join(ending), []);
      case 'html block then link':
        return block(['<pre>', `[[${target}]]`, '</pre>', `After [[${target}]]`].join(ending), [
          target,
        ]);
      case 'inline html':
        return block(`Text <span>[[${target}]]</span> <!-- [[${target}]] -->`, [target]);
      case 'quoted html':
        return block(['> <div>', `> [[${target}]]`, '>', `> after [[${target}]]`].join(ending), [
          target,
        ]);
      default:
        return block(`Text [[${target}]] and more.`, [target]);
    }
  });

export const robustDocument = fc
  .array(
    fc.tuple(
      fc.oneof(
        { weight: 1, arbitrary: deepSingleLine },
        { weight: 1, arbitrary: deepMultiLine },
        { weight: 1, arbitrary: deepQuote },
        { weight: 1, arbitrary: longParagraph },
        { weight: 4, arbitrary: shortBlock },
      ),
      lineEnding,
    ),
    { minLength: 1, maxLength: 12, size: 'max' },
  )
  .map((blocks) => ({
    blocks: blocks.map(([block]) => block),
    markdown: blocks
      .map(([block, ending], index) => (index === 0 ? '' : `${ending}${ending}`) + block.markdown)
      .join(''),
  }));
