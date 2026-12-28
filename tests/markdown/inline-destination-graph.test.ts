import { beforeEach, describe, expect, it } from 'vitest';
import { KnowledgeGraph } from '../../src/engine/knowledge-graph.js';
import { parseNote } from '../../src/knowledge/knowledge-parser.js';

const VAULT: Array<[string, string]> = [
  [
    'Hub.md',
    '# Hub\n\n[[Alpha]] and [x](y[[Beta]] [a](b "t [[Gamma|g]] ![img](<p [[Alpha#h]]> "t") [[Missing]]\n\n[[[[Beta]]](z) [y](<[[Gamma]]>) [[Alpha]](q) ![[Gamma]]',
  ],
  [
    'Alpha.md',
    '---\ntitle: First\naliases:\n  - Al\n---\n[[Hub]] [l](a(b)[[Al]]) [[Beta]] [m](n [[First]] "o") [p](q)[[Hub#Top|top]]',
  ],
  [
    'Beta.md',
    "[[[[[](](](](]([[Hub]] ![[Gamma]] [a](b [[Gamma]]\n> [[Al]] [c](<d> 'e [[Hub]]') [[Missing]]",
  ],
  ['dup/Beta.md', '[x](y)[[Beta]] [z](w(\\)[[Alpha]]) \\[[Hub]]'],
  ['Gamma.md', '[a](<[[Alpha]]>) [b]([[Beta]]) [[Gamma]] [c](d (e [[Hub]]) ![f](g "[[Alpha]]")'],
  [
    'Delta.md',
    '- [[First]](x) [y](z\n- [a](b"c [[dup/Beta]] [[Gamma]]\n\n| [[Hub]] | [q](r [[Al]] |\n|---|---|\n| [s](t) | [[Delta]] |',
  ],
];

const RECORDED_OCCURRENCES = [
  [
    {
      source: 'Hub.md',
      raw: '[[Alpha]]',
      target: 'Alpha',
      heading: null,
      label: null,
      span: { start: 7, end: 16 },
    },
    {
      source: 'Hub.md',
      raw: '[[Beta]]',
      target: 'Beta',
      heading: null,
      label: null,
      span: { start: 26, end: 34 },
    },
    {
      source: 'Hub.md',
      raw: '[[Gamma|g]]',
      target: 'Gamma',
      heading: null,
      label: 'g',
      span: { start: 44, end: 55 },
    },
    {
      source: 'Hub.md',
      raw: '[[Missing]]',
      target: 'Missing',
      heading: null,
      label: null,
      span: { start: 84, end: 95 },
    },
    {
      source: 'Hub.md',
      raw: '[[Beta]]',
      target: 'Beta',
      heading: null,
      label: null,
      span: { start: 99, end: 107 },
    },
    {
      source: 'Hub.md',
      raw: '[[Gamma]]',
      target: 'Gamma',
      heading: null,
      label: null,
      span: { start: 143, end: 152 },
    },
  ],
  [
    {
      source: 'Alpha.md',
      raw: '[[Hub]]',
      target: 'Hub',
      heading: null,
      label: null,
      span: { start: 37, end: 44 },
    },
    {
      source: 'Alpha.md',
      raw: '[[Beta]]',
      target: 'Beta',
      heading: null,
      label: null,
      span: { start: 61, end: 69 },
    },
    {
      source: 'Alpha.md',
      raw: '[[First]]',
      target: 'First',
      heading: null,
      label: null,
      span: { start: 76, end: 85 },
    },
    {
      source: 'Alpha.md',
      raw: '[[Hub#Top|top]]',
      target: 'Hub',
      heading: 'Top',
      label: 'top',
      span: { start: 97, end: 112 },
    },
  ],
  [
    {
      source: 'Beta.md',
      raw: '[[Hub]]',
      target: 'Hub',
      heading: null,
      label: null,
      span: { start: 15, end: 22 },
    },
    {
      source: 'Beta.md',
      raw: '[[Gamma]]',
      target: 'Gamma',
      heading: null,
      label: null,
      span: { start: 24, end: 33 },
    },
    {
      source: 'Beta.md',
      raw: '[[Gamma]]',
      target: 'Gamma',
      heading: null,
      label: null,
      span: { start: 40, end: 49 },
    },
    {
      source: 'Beta.md',
      raw: '[[Al]]',
      target: 'Al',
      heading: null,
      label: null,
      span: { start: 52, end: 58 },
    },
    {
      source: 'Beta.md',
      raw: '[[Missing]]',
      target: 'Missing',
      heading: null,
      label: null,
      span: { start: 80, end: 91 },
    },
  ],
  [
    {
      source: 'dup/Beta.md',
      raw: '[[Beta]]',
      target: 'Beta',
      heading: null,
      label: null,
      span: { start: 6, end: 14 },
    },
    {
      source: 'dup/Beta.md',
      raw: '[[Alpha]]',
      target: 'Alpha',
      heading: null,
      label: null,
      span: { start: 23, end: 32 },
    },
  ],
  [
    {
      source: 'Gamma.md',
      raw: '[[Gamma]]',
      target: 'Gamma',
      heading: null,
      label: null,
      span: { start: 31, end: 40 },
    },
    {
      source: 'Gamma.md',
      raw: '[[Hub]]',
      target: 'Hub',
      heading: null,
      label: null,
      span: { start: 50, end: 57 },
    },
  ],
  [
    {
      source: 'Delta.md',
      raw: '[[dup/Beta]]',
      target: 'dup/Beta',
      heading: null,
      label: null,
      span: { start: 31, end: 43 },
    },
    {
      source: 'Delta.md',
      raw: '[[Gamma]]',
      target: 'Gamma',
      heading: null,
      label: null,
      span: { start: 44, end: 53 },
    },
    {
      source: 'Delta.md',
      raw: '[[Hub]]',
      target: 'Hub',
      heading: null,
      label: null,
      span: { start: 57, end: 64 },
    },
    {
      source: 'Delta.md',
      raw: '[[Al]]',
      target: 'Al',
      heading: null,
      label: null,
      span: { start: 73, end: 79 },
    },
    {
      source: 'Delta.md',
      raw: '[[Delta]]',
      target: 'Delta',
      heading: null,
      label: null,
      span: { start: 103, end: 112 },
    },
  ],
];

const RECORDED_LINKS = [
  {
    occurrence: {
      source: 'Alpha.md',
      raw: '[[Hub]]',
      target: 'Hub',
      heading: null,
      label: null,
      span: { start: 37, end: 44 },
    },
    link: { text: '[[Hub]]', source: 'Alpha.md', status: 'resolved', target: 'Hub.md' },
    tier: 'fileName',
  },
  {
    occurrence: {
      source: 'Alpha.md',
      raw: '[[Beta]]',
      target: 'Beta',
      heading: null,
      label: null,
      span: { start: 61, end: 69 },
    },
    link: {
      text: '[[Beta]]',
      source: 'Alpha.md',
      status: 'ambiguous',
      candidates: ['Beta.md', 'dup/Beta.md'],
    },
    tier: 'fileName',
  },
  {
    occurrence: {
      source: 'Alpha.md',
      raw: '[[First]]',
      target: 'First',
      heading: null,
      label: null,
      span: { start: 76, end: 85 },
    },
    link: { text: '[[First]]', source: 'Alpha.md', status: 'resolved', target: 'Alpha.md' },
    tier: 'title',
  },
  {
    occurrence: {
      source: 'Alpha.md',
      raw: '[[Hub#Top|top]]',
      target: 'Hub',
      heading: 'Top',
      label: 'top',
      span: { start: 97, end: 112 },
    },
    link: { text: '[[Hub#Top|top]]', source: 'Alpha.md', status: 'resolved', target: 'Hub.md' },
    tier: 'fileName',
  },
  {
    occurrence: {
      source: 'Beta.md',
      raw: '[[Hub]]',
      target: 'Hub',
      heading: null,
      label: null,
      span: { start: 15, end: 22 },
    },
    link: { text: '[[Hub]]', source: 'Beta.md', status: 'resolved', target: 'Hub.md' },
    tier: 'fileName',
  },
  {
    occurrence: {
      source: 'Beta.md',
      raw: '[[Gamma]]',
      target: 'Gamma',
      heading: null,
      label: null,
      span: { start: 24, end: 33 },
    },
    link: { text: '[[Gamma]]', source: 'Beta.md', status: 'resolved', target: 'Gamma.md' },
    tier: 'fileName',
  },
  {
    occurrence: {
      source: 'Beta.md',
      raw: '[[Gamma]]',
      target: 'Gamma',
      heading: null,
      label: null,
      span: { start: 40, end: 49 },
    },
    link: { text: '[[Gamma]]', source: 'Beta.md', status: 'resolved', target: 'Gamma.md' },
    tier: 'fileName',
  },
  {
    occurrence: {
      source: 'Beta.md',
      raw: '[[Al]]',
      target: 'Al',
      heading: null,
      label: null,
      span: { start: 52, end: 58 },
    },
    link: { text: '[[Al]]', source: 'Beta.md', status: 'resolved', target: 'Alpha.md' },
    tier: 'alias',
  },
  {
    occurrence: {
      source: 'Beta.md',
      raw: '[[Missing]]',
      target: 'Missing',
      heading: null,
      label: null,
      span: { start: 80, end: 91 },
    },
    link: { text: '[[Missing]]', source: 'Beta.md', status: 'unresolved' },
    tier: null,
  },
  {
    occurrence: {
      source: 'Delta.md',
      raw: '[[dup/Beta]]',
      target: 'dup/Beta',
      heading: null,
      label: null,
      span: { start: 31, end: 43 },
    },
    link: { text: '[[dup/Beta]]', source: 'Delta.md', status: 'resolved', target: 'dup/Beta.md' },
    tier: 'path',
  },
  {
    occurrence: {
      source: 'Delta.md',
      raw: '[[Gamma]]',
      target: 'Gamma',
      heading: null,
      label: null,
      span: { start: 44, end: 53 },
    },
    link: { text: '[[Gamma]]', source: 'Delta.md', status: 'resolved', target: 'Gamma.md' },
    tier: 'fileName',
  },
  {
    occurrence: {
      source: 'Delta.md',
      raw: '[[Hub]]',
      target: 'Hub',
      heading: null,
      label: null,
      span: { start: 57, end: 64 },
    },
    link: { text: '[[Hub]]', source: 'Delta.md', status: 'resolved', target: 'Hub.md' },
    tier: 'fileName',
  },
  {
    occurrence: {
      source: 'Delta.md',
      raw: '[[Al]]',
      target: 'Al',
      heading: null,
      label: null,
      span: { start: 73, end: 79 },
    },
    link: { text: '[[Al]]', source: 'Delta.md', status: 'resolved', target: 'Alpha.md' },
    tier: 'alias',
  },
  {
    occurrence: {
      source: 'Delta.md',
      raw: '[[Delta]]',
      target: 'Delta',
      heading: null,
      label: null,
      span: { start: 103, end: 112 },
    },
    link: { text: '[[Delta]]', source: 'Delta.md', status: 'resolved', target: 'Delta.md' },
    tier: 'fileName',
  },
  {
    occurrence: {
      source: 'Gamma.md',
      raw: '[[Gamma]]',
      target: 'Gamma',
      heading: null,
      label: null,
      span: { start: 31, end: 40 },
    },
    link: { text: '[[Gamma]]', source: 'Gamma.md', status: 'resolved', target: 'Gamma.md' },
    tier: 'fileName',
  },
  {
    occurrence: {
      source: 'Gamma.md',
      raw: '[[Hub]]',
      target: 'Hub',
      heading: null,
      label: null,
      span: { start: 50, end: 57 },
    },
    link: { text: '[[Hub]]', source: 'Gamma.md', status: 'resolved', target: 'Hub.md' },
    tier: 'fileName',
  },
  {
    occurrence: {
      source: 'Hub.md',
      raw: '[[Alpha]]',
      target: 'Alpha',
      heading: null,
      label: null,
      span: { start: 7, end: 16 },
    },
    link: { text: '[[Alpha]]', source: 'Hub.md', status: 'resolved', target: 'Alpha.md' },
    tier: 'fileName',
  },
  {
    occurrence: {
      source: 'Hub.md',
      raw: '[[Beta]]',
      target: 'Beta',
      heading: null,
      label: null,
      span: { start: 26, end: 34 },
    },
    link: {
      text: '[[Beta]]',
      source: 'Hub.md',
      status: 'ambiguous',
      candidates: ['Beta.md', 'dup/Beta.md'],
    },
    tier: 'fileName',
  },
  {
    occurrence: {
      source: 'Hub.md',
      raw: '[[Gamma|g]]',
      target: 'Gamma',
      heading: null,
      label: 'g',
      span: { start: 44, end: 55 },
    },
    link: { text: '[[Gamma|g]]', source: 'Hub.md', status: 'resolved', target: 'Gamma.md' },
    tier: 'fileName',
  },
  {
    occurrence: {
      source: 'Hub.md',
      raw: '[[Missing]]',
      target: 'Missing',
      heading: null,
      label: null,
      span: { start: 84, end: 95 },
    },
    link: { text: '[[Missing]]', source: 'Hub.md', status: 'unresolved' },
    tier: null,
  },
  {
    occurrence: {
      source: 'Hub.md',
      raw: '[[Beta]]',
      target: 'Beta',
      heading: null,
      label: null,
      span: { start: 99, end: 107 },
    },
    link: {
      text: '[[Beta]]',
      source: 'Hub.md',
      status: 'ambiguous',
      candidates: ['Beta.md', 'dup/Beta.md'],
    },
    tier: 'fileName',
  },
  {
    occurrence: {
      source: 'Hub.md',
      raw: '[[Gamma]]',
      target: 'Gamma',
      heading: null,
      label: null,
      span: { start: 143, end: 152 },
    },
    link: { text: '[[Gamma]]', source: 'Hub.md', status: 'resolved', target: 'Gamma.md' },
    tier: 'fileName',
  },
  {
    occurrence: {
      source: 'dup/Beta.md',
      raw: '[[Beta]]',
      target: 'Beta',
      heading: null,
      label: null,
      span: { start: 6, end: 14 },
    },
    link: {
      text: '[[Beta]]',
      source: 'dup/Beta.md',
      status: 'ambiguous',
      candidates: ['Beta.md', 'dup/Beta.md'],
    },
    tier: 'fileName',
  },
  {
    occurrence: {
      source: 'dup/Beta.md',
      raw: '[[Alpha]]',
      target: 'Alpha',
      heading: null,
      label: null,
      span: { start: 23, end: 32 },
    },
    link: { text: '[[Alpha]]', source: 'dup/Beta.md', status: 'resolved', target: 'Alpha.md' },
    tier: 'fileName',
  },
];

const RECORDED_EDGES = [
  { from: 'Alpha.md', to: 'Hub.md' },
  { from: 'Alpha.md', to: 'Alpha.md' },
  { from: 'Beta.md', to: 'Hub.md' },
  { from: 'Beta.md', to: 'Gamma.md' },
  { from: 'Beta.md', to: 'Alpha.md' },
  { from: 'Delta.md', to: 'dup/Beta.md' },
  { from: 'Delta.md', to: 'Gamma.md' },
  { from: 'Delta.md', to: 'Hub.md' },
  { from: 'Delta.md', to: 'Alpha.md' },
  { from: 'Delta.md', to: 'Delta.md' },
  { from: 'Gamma.md', to: 'Gamma.md' },
  { from: 'Gamma.md', to: 'Hub.md' },
  { from: 'Hub.md', to: 'Alpha.md' },
  { from: 'Hub.md', to: 'Gamma.md' },
  { from: 'dup/Beta.md', to: 'Alpha.md' },
];

function vault() {
  const notes = VAULT.map(([path, content]) =>
    parseNote({ relativePath: path, fileName: path.split('/').pop() as string, content }),
  );
  return { notes, graph: new KnowledgeGraph(notes) };
}

describe('MD-DF01 review fix 5: occurrences, resolutions and edges of a vault with "](" -heavy text equal the pre-change parser (recorded at e129f04)', () => {
  it('keeps every wiki-link occurrence next to links, images, titles and unclosed destinations', () => {
    expect(vault().notes.map((note) => note.wikiLinks)).toEqual(RECORDED_OCCURRENCES);
  });

  it('keeps every resolution, including ambiguous, unresolved, alias, title and heading links', () => {
    const links = vault().graph.links();
    expect(links).toEqual(RECORDED_LINKS);
    expect(links.map((entry) => entry.link.status).sort()).toEqual([
      ...Array<string>(4).fill('ambiguous'),
      ...Array<string>(18).fill('resolved'),
      ...Array<string>(2).fill('unresolved'),
    ]);
  });

  it('keeps one edge per resolved source and target pair, self-loops included', () => {
    const edges = vault().graph.graph.getEdges();
    expect(edges).toEqual(RECORDED_EDGES);
    expect(edges).toHaveLength(15);
  });
});

describe('CP2 §2.7(a) a wiki link right after a link or image whose destination contains "(" keeps its occurrence and edge', () => {
  const content = '[a](b(c))[[X]] [d](e(f) "t")[[X#h]] ![i](p(q))[[Y|y]]\n[g](<h(i>)[[X]]';
  let notes: ReturnType<typeof parseNote>[] = [];

  beforeEach(() => {
    notes = [
      parseNote({ relativePath: 'N.md', fileName: 'N.md', content }),
      parseNote({ relativePath: 'X.md', fileName: 'X.md', content: '' }),
      parseNote({ relativePath: 'Y.md', fileName: 'Y.md', content: '' }),
    ];
  });

  it('keeps all four occurrences with their spans', () => {
    expect(notes[0]?.wikiLinks).toEqual([
      {
        source: 'N.md',
        raw: '[[X]]',
        target: 'X',
        heading: null,
        label: null,
        span: { start: 9, end: 14 },
      },
      {
        source: 'N.md',
        raw: '[[X#h]]',
        target: 'X',
        heading: 'h',
        label: null,
        span: { start: 28, end: 35 },
      },
      {
        source: 'N.md',
        raw: '[[Y|y]]',
        target: 'Y',
        heading: null,
        label: 'y',
        span: { start: 46, end: 53 },
      },
      {
        source: 'N.md',
        raw: '[[X]]',
        target: 'X',
        heading: null,
        label: null,
        span: { start: 64, end: 69 },
      },
    ]);
  });

  it('resolves them and keeps one edge per resolved source and target pair', () => {
    const graph = new KnowledgeGraph(notes);
    expect(
      graph
        .links()
        .map(({ link }) => [
          link.text,
          link.status,
          link.status === 'resolved' ? link.target : null,
        ]),
    ).toEqual([
      ['[[X]]', 'resolved', 'X.md'],
      ['[[X#h]]', 'resolved', 'X.md'],
      ['[[Y|y]]', 'resolved', 'Y.md'],
      ['[[X]]', 'resolved', 'X.md'],
    ]);
    expect(graph.graph.getEdges()).toEqual([
      { from: 'N.md', to: 'X.md' },
      { from: 'N.md', to: 'Y.md' },
    ]);
  });
});
