import { createHash } from 'node:crypto';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { readFrontmatter } from '../../src/knowledge/frontmatter.js';
import { parseNote } from '../../src/knowledge/knowledge-parser.js';
import type { KnowledgeNote } from '../../src/knowledge/types.js';
import { KnowledgeGraph } from '../../src/engine/knowledge-graph.js';
import { parseMarkdown } from '../../src/markdown/markdown-parser.js';
import {
  commentSpans,
  type LegacyComparison,
  legacyModelProblems,
} from './support/legacy-model.js';
import { parseMarkdown as legacyParseMarkdown } from './legacy-markdown/markdown-parser.js';
import { extractWikiLinks as legacyExtractWikiLinks } from './legacy-markdown/wiki-links.js';
import { PRE_COMMENT_LEGACY_PROPERTY } from '../markdown/support/pre-comment-references.js';

const LEGACY_PROPERTY_TOKENS = [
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
  'é',
  '😀',
  '«',
  '»',
  ' ',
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
];

function documents(tokens: readonly string[], seed: number, numRuns: number): string[] {
  const document = fc
    .tuple(
      fc.constantFrom('', '', '', '---\ntitle: T\n---\n', '---\n: [\n---\n'),
      fc.array(fc.constantFrom(...tokens), { maxLength: 40, size: 'max' }),
    )
    .map(([frontmatter, body]) => frontmatter + body.join(''));
  return fc.sample(document, { seed, numRuns });
}

function digest(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

const REMOVED_EDGES = [
  { document: 259, target: 'A.md', comment: 'comment' },
  { document: 314, target: 'A.md', comment: 'comment' },
  { document: 459, target: 'A.md', comment: 'commentBlock' },
  { document: 659, target: 'A.md', comment: 'comment' },
  { document: 885, target: 'Graph Theory.md', comment: 'comment' },
  { document: 979, target: 'A.md', comment: 'comment' },
  { document: 1007, target: 'A.md', comment: 'commentBlock' },
  { document: 1007, target: 'a*b_c~d=e%f.md', comment: 'commentBlock' },
] as const;

function documentDigest(content: string, index: number): string {
  const tree = parseMarkdown(content);
  const links = parseNote({
    relativePath: `gen/${index}.md`,
    fileName: `${index}.md`,
    content,
  }).wikiLinks;
  return digest([tree, links]).slice(0, 32);
}

function legacyComparison(content: string): LegacyComparison {
  const { bodyStart } = readFrontmatter(content);
  const body = content.slice(bodyStart);
  const legacyDocument = legacyParseMarkdown(body);
  return {
    content,
    bodyStart,
    current: parseNote({ relativePath: 'gen/x.md', fileName: 'x.md', content }).wikiLinks,
    currentDocument: parseMarkdown(body),
    legacy: legacyExtractWikiLinks(legacyDocument, content, bodyStart, 'gen/x.md'),
    legacyDocument,
  };
}

function sortedEdgeDigest(pairs: ReadonlyArray<readonly [string, string]>): string {
  const keyed = pairs.map((pair) => [JSON.stringify(pair), pair] as const);
  keyed.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return digest(keyed.map(([, pair]) => pair));
}

describe('MD-03-r (D-096 item 6): the legacy-property group against references computed by dev@025725d, not by the new parser', () => {
  const contents = documents(LEGACY_PROPERTY_TOKENS, 20261219, 1500);
  const percent = new Set<number>(PRE_COMMENT_LEGACY_PROPERTY.percentPairDocuments);

  it('generates exactly the documents of dev@025725d; the %% subset is the one recorded there', () => {
    expect(digest(contents)).toBe(PRE_COMMENT_LEGACY_PROPERTY.contents);
    expect(PRE_COMMENT_LEGACY_PROPERTY.documents).toHaveLength(1500);
    expect(contents.flatMap((content, index) => (content.includes('%%') ? [index] : []))).toEqual(
      PRE_COMMENT_LEGACY_PROPERTY.percentPairDocuments,
    );
    expect(percent.size).toBe(366);
  });

  it('every one of the 1,134 documents without %% keeps its dev@025725d tree and occurrences', () => {
    const differing = contents.flatMap((content, index) =>
      percent.has(index) ||
      documentDigest(content, index) === PRE_COMMENT_LEGACY_PROPERTY.documents[index]
        ? []
        : [index],
    );
    expect(contents.length - percent.size).toBe(1134);
    expect(differing).toEqual([]);
  });

  it('a %% document without a comment node keeps its dev@025725d digest; one with a comment is explained by the legacy model', () => {
    const reach = { plain: 0, commented: 0 };
    for (const index of percent) {
      const content = contents[index] as string;
      const comparison = legacyComparison(content);
      const spans = commentSpans(comparison.currentDocument);
      if (spans.inline.length + spans.blocks.length === 0) {
        reach.plain += 1;
        expect([index, documentDigest(content, index)]).toEqual([
          index,
          PRE_COMMENT_LEGACY_PROPERTY.documents[index],
        ]);
      } else {
        reach.commented += 1;
        expect([index, legacyModelProblems(comparison)]).toEqual([index, []]);
      }
    }
    expect(reach).toEqual({ plain: 323, commented: 43 });
  });

  it('the 1374 → 1366 edge change: exactly eight removed Q-1 edges, each with every pre-track occurrence inside a comment; none added', () => {
    const notes: KnowledgeNote[] = contents.map((content, index) =>
      parseNote({ relativePath: `gen/${index}.md`, fileName: `${index}.md`, content }),
    );
    for (const name of ['A', 'Graph Theory', 'Note', 'a*b_c~d=e%f', 'x']) {
      notes.push(parseNote({ relativePath: `${name}.md`, fileName: `${name}.md`, content: '' }));
    }
    const current = new KnowledgeGraph(notes).graph
      .getEdges()
      .map((edge) => [edge.from, edge.to] as const);
    const removed = REMOVED_EDGES.map(
      ({ document, target }) => [`gen/${document}.md`, target] as const,
    );
    const currentKeys = new Set(current.map((pair) => JSON.stringify(pair)));
    expect(removed.filter((pair) => currentKeys.has(JSON.stringify(pair)))).toEqual([]);
    expect(current).toHaveLength(PRE_COMMENT_LEGACY_PROPERTY.edgeCount - removed.length);
    expect(sortedEdgeDigest([...current, ...removed])).toBe(
      PRE_COMMENT_LEGACY_PROPERTY.sortedEdges,
    );
    for (const { document, target, comment } of REMOVED_EDGES) {
      const comparison = legacyComparison(contents[document] as string);
      const spans = commentSpans(comparison.currentDocument);
      const hiding = comment === 'comment' ? spans.inline : spans.blocks;
      const toTarget = comparison.legacy.filter((link) => `${link.target}.md` === target);
      expect([document, target, toTarget.length > 0]).toEqual([document, target, true]);
      for (const link of toTarget) {
        const inside = hiding.some(
          (span) =>
            span.start + comparison.bodyStart <= link.span.start &&
            link.span.end <= span.end + comparison.bodyStart,
        );
        expect([document, link.raw, link.span.start, inside]).toEqual([
          document,
          link.raw,
          link.span.start,
          true,
        ]);
      }
    }
  });
});
