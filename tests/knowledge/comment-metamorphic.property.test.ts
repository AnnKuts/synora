import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { KnowledgeGraph } from '../../src/engine/knowledge-graph.js';
import { parseNote } from '../../src/knowledge/knowledge-parser.js';
import type { WikiLinkOccurrence } from '../../src/knowledge/types.js';
import { runs } from '../support/property.js';
import { reach, share } from '../support/reach.js';

const PATH = 'N.md';

function occurrences(content: string): WikiLinkOccurrence[] {
  return parseNote({ fileName: PATH, relativePath: PATH, content }).wikiLinks;
}

function edges(content: string): string[] {
  const notes = [parseNote({ fileName: PATH, relativePath: PATH, content })];
  for (const name of ['A', 'B', 'T', 'Graph Theory']) {
    notes.push(parseNote({ fileName: `${name}.md`, relativePath: `${name}.md`, content: '' }));
  }
  return new KnowledgeGraph(notes).graph
    .getEdges()
    .map((edge) => `${edge.from}->${edge.to}`)
    .sort();
}

function shifted(list: readonly WikiLinkOccurrence[], from: number, by: number) {
  return list.map((occurrence) =>
    occurrence.span.start >= from
      ? {
          ...occurrence,
          span: { start: occurrence.span.start + by, end: occurrence.span.end + by },
        }
      : occurrence,
  );
}

const safeToken = fc.constantFrom(
  'a',
  'word',
  ' ',
  '[[A]]',
  '[[B|b]]',
  '[[Graph Theory#h]]',
  '*',
  '**x**',
  '_y_',
  '~~s~~',
  '==h==',
  '\n',
  '- ',
  '> ',
  '# ',
  'é',
  '«»',
  '|',
);
const surrounding = fc.array(safeToken, { maxLength: 16 }).map((tokens) => tokens.join(''));
const target = fc.constantFrom('T', 'A', 'Graph Theory', 'B|label', 'T#h');
const form = fc.constantFrom('inline', 'block', 'quote');

interface Planted {
  withComment: string;
  without: string;
  revealed: string;
  link: string;
  linkStart: number;
  commentStart: number;
  commentLength: number;
  delimiterShift: number;
}

function plant(before: string, after: string, name: string, shape: string): Planted {
  const link = `[[${name}]]`;
  const head = `${before}\n\nx `;
  if (shape === 'inline') {
    const comment = `%% ${link} %%`;
    return {
      withComment: `${head}${comment} y\n\n${after}`,
      without: `${head} y\n\n${after}`,
      revealed: `${head} ${link}  y\n\n${after}`,
      link,
      linkStart: head.length + 1,
      commentStart: head.length,
      commentLength: comment.length,
      delimiterShift: -4,
    };
  }
  const prefix = shape === 'quote' ? '> ' : '';
  const blockHead = `${before}\n\n${prefix}`;
  const comment = `%%\n${prefix}${link}\n${prefix}%%`;
  return {
    withComment: `${blockHead}${comment}\n\n${after}`,
    without: `${blockHead}\n\n${after}`,
    revealed: `${blockHead}\n${prefix}${link}\n${prefix}\n\n${after}`,
    link,
    linkStart: blockHead.length + 1 + prefix.length,
    commentStart: blockHead.length,
    commentLength: comment.length,
    delimiterShift: -4,
  };
}

describe('MD-03.3 metamorphic: a closed comment hides exactly its wiki-like text (testing «Metamorphic»)', () => {
  it('a commented link adds no occurrence or edge; removing the delimiters adds exactly that occurrence', () => {
    const reach = { inline: 0, block: 0, quote: 0, withLinks: 0 };
    fc.assert(
      fc.property(surrounding, surrounding, target, form, (before, after, name, shape) => {
        const planted = plant(before, after, name, shape);
        reach[shape as 'inline' | 'block' | 'quote'] += 1;
        const plain = occurrences(planted.without);
        if (plain.length > 0) reach.withLinks += 1;
        const hidden = occurrences(planted.withComment);
        expect(hidden).toEqual(shifted(plain, planted.commentStart, planted.commentLength));
        expect(edges(planted.withComment)).toEqual(edges(planted.without));

        const revealed = occurrences(planted.revealed);
        const added = revealed.filter((occurrence) => occurrence.span.start === planted.linkStart);
        expect(added.map((occurrence) => occurrence.raw)).toEqual([planted.link]);
        expect(
          revealed.filter((occurrence) => occurrence.span.start !== planted.linkStart),
        ).toEqual(
          shifted(hidden, planted.commentStart + planted.commentLength, planted.delimiterShift),
        );
      }),
      runs(20261222, 400),
    );
    expect(reach.inline).toBeGreaterThan(50);
    expect(reach.block).toBeGreaterThan(50);
    expect(reach.quote).toBeGreaterThan(50);
    expect(reach.withLinks).toBeGreaterThan(100);
  });
});

describe('MD-F.3 generator reach (fc.statistics): planted comments', () => {
  it('reaches every comment form, every target and surrounding text with links', () => {
    const shares = reach(
      fc.tuple(surrounding, surrounding, target, form),
      ([before, after, name, shape]) => [
        `form: ${shape}`,
        `target: ${name}`,
        occurrences(plant(before, after, name, shape).without).length > 0
          ? 'surrounding links'
          : 'no surrounding link',
      ],
      runs(20261222, 400),
    );
    expect(share(shares, 'form: inline')).toBeGreaterThan(20);
    expect(share(shares, 'form: block')).toBeGreaterThan(20);
    expect(share(shares, 'form: quote')).toBeGreaterThan(20);
    expect(share(shares, 'target: T')).toBeGreaterThan(10);
    expect(share(shares, 'target: A')).toBeGreaterThan(10);
    expect(share(shares, 'target: Graph Theory')).toBeGreaterThan(10);
    expect(share(shares, 'target: B|label')).toBeGreaterThan(10);
    expect(share(shares, 'target: T#h')).toBeGreaterThan(10);
    expect(share(shares, 'surrounding links')).toBeGreaterThan(50);
  });
});
