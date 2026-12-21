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

const RECORDED_NESTED_CHUNKS: readonly string[] = [
  '51e4a54a77d3ce3347a41a0323f4c0e58a5310698f6b1a78994610542d7a46b9',
  'a02cff48a17e4b6a7994eb79650d0f539ecb4f387604a773dfa51d643fc4d84a',
  '76e11222cc7ca46ed7cb6c32a189de7afe681947a39f66e1dc7010973dd2ef45',
  '83aa15590db5e90b7c968970a236bf9acddae803a59d073141db95cacfbc761f',
  'f39e0427bab4ef6a143b849839afe3b4245f1271ed42f9fab686ec74e715d231',
  '04c016c1d5fb4142c0bfe2d756ba6ced50fac66e3372f43b53de415642dab1b7',
  '4cab917229643953e531298092b2d0e8d61759effdf5f063a7cec1a20cd36fdb',
  'aa6824dc1cdfcbb6910c36f306cc47810d5dae74ac39c2057010799c7c5e7b36',
  '97ce7cae731805b770b7843cb4f1294aa7a7c28f89fb6fc99a8b97a7c7b36cc3',
  'b2bc0a424f0d85cf3ae94169344f8e379b7a55401ca7f7ca4f7f450589a79873',
  '5fb90bad1e6676d9dbb0d60822fdcdaac74282fff3579ad7c1a09994b4aaf7ae',
  'e56cf046b3dcc86e5bd8487e95cbe37019a2f1219471740dbd0cc4b386d27d1f',
  '17cc4ae65c747bc06a62834b734cd7dfb34a03502de75578bbe4b6210efaab1d',
  '6a7826b365d6c5308ad695491beefb6abc7b3322a95083dac422cf403abd4067',
  '5d19321161c426d887a0a849b2fac58ef94ce0c5376317192bbad8d9a638de06',
  'c5e67786633361cf7ab5dadb520767b2594fe9cc58103afb24834f3a7fa3cb2d',
  'f8b85cac53c8d3ee85082791176b51418da3e21bd60e2a1b8e7eed144a887a49',
  '7956b48ab9b9ed23f2958ded916a8997d0a74d8c2a3e472d7dbde19be86df0c0',
  '0a2593d458aee15fffcb16baadb903e26090a16778373e2890e3789b42520ca0',
  'cf008f31371d336291748d99a9690491cb7322e9709150a5053049477231cd61',
  '7ad03305fa52ee2480501999f967dd548ff6566503db717572b07c3bf9043e19',
  '0e83f24b095d6cfb565dc116f29208afbb6299fcead753acfb0e386cfd88f49e',
  'd484fcf52519668a865cb5ebe71a935ee21ebaf849e7346ff7110405da83bb52',
  '49606b39b036e782120ddc7e6d8b5310bd8fea1fbd663aa0b6cca8992c68ea04',
  'bc8b8998bb715b9add07bf78a2c46749262373d4eab6fa5f5f0a1dec0fc5d1df',
  'fc01f4e552165eda7202c0dfc278040458e20952ad88f8b486db58d6003f25ee',
  '64b64dd21352b61e8a66461e54e8657ceb4139de322ede0c21a5cffa2a0e5c55',
  '1a5ac73c0e65a65238df1a5504e9f5b1ce8f4818742160e476a41af4f23dda41',
  '56fc1773be16fccd607d58f816882262ed5b095b92d71b4984f8c4f43f0c5f18',
  '1ea97c288a004da3e50d9fb9f88bc2075cd2f740946ce7d02aff9b7c79978c5d',
  'e7b691d8ee444305df3d55a1e88f098d3103f89241c9698c32a9e0b59991f48e',
  '7a030327060842f872b89550eedb64e9d3d6b5d190c9f87f56f88451e633bd69',
  '7bafa43fd602f4905220e3692fd43d7a079ce95659c01b22638b16e852225768',
  'cc2e9e9349b8ccee1b85551ca7cd48e99e425cace0efeee8d380e8b0ba820d0d',
  '845aea3ae1a7f14522ed83d29d63c9737dfa900d4155d076bebfd4e293eb604b',
  'a9abceae4b4fba8760e04494b5d87247797451e4154e6733ebc97e23370be7ec',
  '8c4dd3285f1db172a104a1dda12f6e15a3cd12a58f43873db0d511e63093a8df',
  '459cb6059da36b7d2670ed1ce49a10691ad705671ee18495c990bb0335e36c40',
  '318bda758b0ea4bbc276f6fe8611a8e0c686e3ab9aa36ba62819e08858a10031',
  '8355bf186acdcfb0c0dba6c1b185936135c106d04b17d8f90cc4f47bdc96392b',
  '9cb75e9fd877399032454e887408eac5d63fc6b365facc9a1259d0274a1950e3',
  'a36b753c36fc644353a827ca2de35457493260a4a75f5fcf0c53c763ca0f2745',
  'b649b3495eb5108d4704f73b477399aefc726a2b7a976e4b1921aa0079abdff9',
  'd1c33f8be84b86fd47c260e9b3606b3d6bff31662bc4135c9af3fa6987a19cc9',
  '74b288e1076b06aae2d4b75ed9bc5149031bb035db1cdba0cc58b14c5ffa1323',
  '8b4c97471fb06106e87fe45695ed3054b2c8d45b5121c14c7844bf64deb9adfa',
  '95cdc4803e936d85ef57bcc6c361f239ddf840328cd35ba4ffd7a5542c1297ba',
  '67b47bdb10df4446630747d5eed8a149d22f1480264f7e4a38351d12098567a1',
  '60a7f520537654e0b83c39c2d5655ea5e856510ef5315d0502704205b1c24494',
  '2457377dc5307f8d483734c32c04bac3d045aa9d7415c2c90fb65a77e323246d',
];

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

  it('names the documents of every 30-document chunk whose trees or occurrences differ (diagnostics for the digest above)', () => {
    const documents = samples.map((pieceList) => pieceList.map((piece) => piece.text).join(' '));
    const differing: Array<{ chunk: number; documents: string[] }> = [];
    for (let chunk = 0; chunk * 30 < documents.length; chunk++) {
      const part = documents.slice(chunk * 30, chunk * 30 + 30);
      const actual = digest(
        part.map((content) => [
          parseMarkdown(content),
          parseNote({ relativePath: 'nested/x.md', fileName: 'x.md', content }).wikiLinks,
        ]),
      );
      if (actual !== RECORDED_NESTED_CHUNKS[chunk]) differing.push({ chunk, documents: part });
    }
    expect(RECORDED_NESTED_CHUNKS).toHaveLength(50);
    expect(differing).toEqual([]);
  });
});
