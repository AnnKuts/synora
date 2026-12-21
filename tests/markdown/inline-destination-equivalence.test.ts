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
    trees: 'fc89141cba2c65ced35c51e4ed48253c87fc0b1b0492b3fba7bf4a04ddb04c12',
    occurrences: '43ccc2761c9b54e87b431f7a059b55fb80a1d505f28410ad87094bdd2992c88e',
    links: 'a461534cd93ea0c96e90a3ebe0b2cdf3642121c4ca7caf6531ab7551a4145f54',
    edges: '4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945',
    edgeCount: 0,
  },
  CRLF: {
    trees: 'df16d2261bc2dd97a8e6cd62466e3b02fa54827640f46680014b783f0c6a6767',
    occurrences: '924f9987b000b1c3f59cabbfdce72004a6dfada51ec0f8d44474b0e9d3b071ae',
    links: '4ccff210c88ab7d7af95a9eed7c49317c354a1e31a556aeedc8bc28740b9681d',
    edges: '4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945',
    edgeCount: 0,
  },
  CR: {
    trees: 'fc89141cba2c65ced35c51e4ed48253c87fc0b1b0492b3fba7bf4a04ddb04c12',
    occurrences: '43ccc2761c9b54e87b431f7a059b55fb80a1d505f28410ad87094bdd2992c88e',
    links: 'a461534cd93ea0c96e90a3ebe0b2cdf3642121c4ca7caf6531ab7551a4145f54',
    edges: '4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945',
    edgeCount: 0,
  },
};
const RECORDED_GENERATED: Record<string, Recorded> = {
  'legacy-property tokens (seed 20261219)': {
    trees: '24f1eb7b0d3dcc52926a90af75202dfd9f9961ee0abd27e1b5f632861cd4aa72',
    occurrences: 'daff4c13a0fe18e9fcf5608cad3e3e957836054599d5b3c4338f89eeca8bbbba',
    links: '5ce9cadc01c6a44ea7b884af83a12ca32c9d16c5f05bd3db49b323ee86d94c24',
    edges: 'b0f0ec9d3cffaa8a4c934505c7f9bc962736d14c929e2c05ee231e9adc1cef26',
    edgeCount: 1373,
  },
  'link-destination tokens (seed 20261220)': {
    trees: 'c685b9e4e4788c732cf00271f1b0d06bc2f2373b458bfb1b96be9394b7a2c493',
    occurrences: '283518bb6b64c80ceea11fab6b53041003019eb501ad8f60e83668bd2068a732',
    links: 'ead938dabddd83237470fa7de55dc16b094bb0da4e26606009af619a3787216f',
    edges: '4acb5f9137d861ea9265dc4fde54a7f3a15ff2a07b78a961671a8cfd234b5277',
    edgeCount: 776,
  },
};

describe('MD-DF01.3 / MD-DF01.5 regression oracle: trees, occurrences and graph equal the pre-change parser (recorded at e129f04)', () => {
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
