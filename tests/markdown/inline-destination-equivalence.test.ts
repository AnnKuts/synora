import { createHash } from 'node:crypto';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { parseNote } from '../../src/knowledge/knowledge-parser.js';
import type { KnowledgeNote } from '../../src/knowledge/types.js';
import { KnowledgeGraph } from '../../src/engine/knowledge-graph.js';
import { parseMarkdown } from '../../src/markdown/markdown-parser.js';
import { allSpecExamples } from './support/commonmark-reference.js';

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

const DESTINATION_TOKENS = [
  '[',
  ']',
  '![',
  '](',
  '(',
  ')',
  '<',
  '>',
  '"',
  "'",
  '\\(',
  '\\)',
  '\\<',
  '\\>',
  '\\"',
  "\\'",
  '\\\\',
  '\\',
  ' ',
  '\t',
  '\n',
  '\x7f',
  '\x01',
  'b',
  'x y',
  ' "t"',
  " 't'",
  ' (t)',
  '[[A]]',
  '[[A|b]]',
  '*',
  '_',
  '`',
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

function results(contents: readonly string[], folder: string) {
  const notes: KnowledgeNote[] = contents.map((content, index) =>
    parseNote({ relativePath: `${folder}/${index}.md`, fileName: `${index}.md`, content }),
  );
  for (const name of ['A', 'Graph Theory', 'Note', 'a*b_c~d=e%f', 'x']) {
    notes.push(parseNote({ relativePath: `${name}.md`, fileName: `${name}.md`, content: '' }));
  }
  const graph = new KnowledgeGraph(notes);
  return {
    trees: digest(contents.map((content) => parseMarkdown(content))),
    occurrences: digest(notes.map((note) => note.wikiLinks)),
    links: digest(graph.links()),
    edges: digest(graph.graph.getEdges()),
    edgeCount: graph.graph.getEdges().length,
  };
}

interface Recorded {
  trees: string;
  occurrences: string;
  links: string;
  edges: string;
  edgeCount: number;
}

const LINE_ENDINGS = { LF: '\n', CRLF: '\r\n', CR: '\r' } as const;

const RECORDED_SPEC: Record<string, Recorded> = {
  LF: {
    trees: '39333055a52ee897a0480d26d4a1d0684a48954c0533e0948b4cb45a1fb14c22',
    occurrences: '43ccc2761c9b54e87b431f7a059b55fb80a1d505f28410ad87094bdd2992c88e',
    links: 'a461534cd93ea0c96e90a3ebe0b2cdf3642121c4ca7caf6531ab7551a4145f54',
    edges: '4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945',
    edgeCount: 0,
  },
  CRLF: {
    trees: 'b89614d6deca6edf72000214e1b9c05bc28bfc272e32dd166f69fbb4afb5b915',
    occurrences: '924f9987b000b1c3f59cabbfdce72004a6dfada51ec0f8d44474b0e9d3b071ae',
    links: '4ccff210c88ab7d7af95a9eed7c49317c354a1e31a556aeedc8bc28740b9681d',
    edges: '4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945',
    edgeCount: 0,
  },
  CR: {
    trees: '39333055a52ee897a0480d26d4a1d0684a48954c0533e0948b4cb45a1fb14c22',
    occurrences: '43ccc2761c9b54e87b431f7a059b55fb80a1d505f28410ad87094bdd2992c88e',
    links: 'a461534cd93ea0c96e90a3ebe0b2cdf3642121c4ca7caf6531ab7551a4145f54',
    edges: '4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945',
    edgeCount: 0,
  },
};
const RECORDED_GENERATED: Record<string, Recorded> = {
  'legacy-property tokens (seed 20261219)': {
    trees: '0ed7868a6a62028eb292c702f09062ca776cb1ca66348b3f542ba19f2bbd8a52',
    occurrences: '18d50989e0e944d14bd5dae8b17040c9b3befb7df25076ab7833c2d5b39f8191',
    links: '828e3448cebbc1a6e593dd2323886ee68df06a431aee4805d1e8d5e00573af5b',
    edges: '8dc3b0497fc2ff2eb03bc56192ec4f87313728a66d2898432ef16ef724188208',
    edgeCount: 1374,
  },
  'link-destination tokens (seed 20261220)': {
    trees: '9d4f70ac2f68753bbf66da771d0bddcb0ba8b924df960bb570505f12bacd9d6a',
    occurrences: '283518bb6b64c80ceea11fab6b53041003019eb501ad8f60e83668bd2068a732',
    links: 'ead938dabddd83237470fa7de55dc16b094bb0da4e26606009af619a3787216f',
    edges: '4acb5f9137d861ea9265dc4fde54a7f3a15ff2a07b78a961671a8cfd234b5277',
    edgeCount: 776,
  },
};

describe('MD-DF01.3 / MD-DF01.5 regression oracle: trees, occurrences and graph equal the pre-change parser (recorded with the e129f04 inline parser on the CP2 merge tree)', () => {
  it.each(Object.entries(LINE_ENDINGS))(
    'keeps trees, occurrences, resolutions and edges of all 652 CommonMark examples with %s line endings',
    (name, ending) => {
      const examples = allSpecExamples();
      expect(examples).toHaveLength(652);
      const actual = results(
        examples.map((example) => example.markdown.replace(/\n/g, ending)),
        'spec',
      );
      expect(actual).toEqual(RECORDED_SPEC[name]);
    },
  );

  it.each([
    ['legacy-property tokens (seed 20261219)', LEGACY_PROPERTY_TOKENS, 20261219],
    ['link-destination tokens (seed 20261220)', DESTINATION_TOKENS, 20261220],
  ] as const)(
    'keeps trees, occurrences, resolutions and edges of 1,500 generated documents from %s',
    (name, tokens, seed) => {
      const actual = results(documents(tokens, seed, 1500), 'gen');
      expect(actual).toEqual(RECORDED_GENERATED[name]);
    },
  );
});

const NESTED_TAILS = ['', ' "t"', '[[A]]', ' x', ')', '[[Note|n]]', '(', ' <b>'];

interface NestedPiece {
  depth: number;
  closeOffset: number;
  text: string;
}

const nestedPiece = fc
  .tuple(
    fc.integer({ min: 4, max: 12 }),
    fc.integer({ min: -1, max: 1 }),
    fc.constantFrom('', '!'),
    fc.constantFrom(...NESTED_TAILS),
  )
  .map(([depth, closeOffset, bang, tail]): NestedPiece => ({
    depth,
    closeOffset,
    text: `${bang}[a](${'b('.repeat(depth)}c${')'.repeat(depth + 1 + closeOffset)}${tail}`,
  }));

function nestedSamples(seed: number, numRuns: number): NestedPiece[][] {
  return fc.sample(fc.array(nestedPiece, { minLength: 1, maxLength: 6, size: 'max' }), {
    seed,
    numRuns,
  });
}

const RECORDED_NESTED: Recorded = {
  trees: 'e1323b75c2b151d632b8c9e5c46b36a700be6f3907798667dfa0eb8195f19e33',
  occurrences: '3b3165846c3e84dfd21e17b75fad604a71c10583847d326cf93538953434ca52',
  links: '5819d99c8f81be1e264e12b4b5ce5a411562b5684ac5f44b38c784eab91d9de3',
  edges: '48a5c9f144c1ed09e9bc0c5787c857a7aecc782248d951d2413860d45947ed74',
  edgeCount: 1046,
};

describe('CP2 §2.7(b) destinations nested deeper than 3 parentheses equal the pre-change parser (recorded with the e129f04 inline parser on the CP2 merge tree)', () => {
  const samples = nestedSamples(20261223, 1500);
  const pieces = samples.flat();

  it('reaches depths 4–12 with balanced, one-short and one-extra closing runs', () => {
    const depths = new Set(pieces.map((piece) => piece.depth));
    expect([...depths].sort((a, b) => a - b)).toEqual([4, 5, 6, 7, 8, 9, 10, 11, 12]);
    for (const offset of [-1, 0, 1]) {
      const share = pieces.filter((piece) => piece.closeOffset === offset).length / pieces.length;
      expect([offset, share > 0.25]).toEqual([offset, true]);
    }
    expect(pieces.every((piece) => piece.depth > 3)).toBe(true);
  });

  it('keeps trees, occurrences, resolutions and edges of 1,500 documents', () => {
    const actual = results(
      samples.map((pieceList) => pieceList.map((piece) => piece.text).join(' ')),
      'nested',
    );
    expect(actual).toEqual(RECORDED_NESTED);
  });
});
