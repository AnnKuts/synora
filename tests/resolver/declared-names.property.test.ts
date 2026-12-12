import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { stringify } from 'yaml';
import { KnowledgeGraph } from '../../src/engine/knowledge-graph.js';
import { parseNote } from '../../src/knowledge/knowledge-parser.js';
import { runs } from '../support/property.js';

const NAME_PIECES = [
  'a',
  'B',
  'Note',
  '\u0436',
  '\u00E9',
  'e\u0301',
  ' ',
  '#',
  '|',
  '[',
  ']',
  '`',
  '-',
  '.md',
  '.',
  '1',
];
const SLASH_PIECES = [...NAME_PIECES, '/'];
const FOLDERS = ['', 'f/', 'g/h/'];

const nameOf = (pieces: readonly string[]) =>
  fc
    .array(fc.constantFrom(...pieces), { minLength: 1, maxLength: 4, size: 'max' })
    .map((parts) => parts.join(''))
    .filter((name) => name.trim() !== '');

const stem = nameOf(NAME_PIECES).filter((name) => !name.endsWith('.') && !name.startsWith('.'));

interface Declared {
  path: string;
  title: string | null;
  aliases: string[];
}

const folder = fc
  .uniqueArray(
    fc.tuple(fc.constantFrom(...FOLDERS), stem).map(([dir, name]) => `${dir}${name}.md`),
    { minLength: 1, maxLength: 5, size: 'max', selector: (path) => path.normalize('NFC') },
  )
  .chain((paths) =>
    fc.tuple(
      ...paths.map((path) =>
        fc.record({
          path: fc.constant(path),
          title: fc.option(nameOf(SLASH_PIECES), { nil: null }),
          aliases: fc.array(nameOf(SLASH_PIECES), { maxLength: 2, size: 'max' }),
        }),
      ),
    ),
  );

const nfc = (value: string) => value.normalize('NFC');
const stemOf = (path: string) => path.slice(path.lastIndexOf('/') + 1).slice(0, -'.md'.length);
const byCodeUnits = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

function escapeAll(name: string): string {
  return name.replace(/[!-/:-@[-`{-~]/g, '\\$&');
}

type Expected =
  | { status: 'resolved'; target: string }
  | { status: 'ambiguous'; candidates: string[] }
  | { status: 'unresolved' };

function expected(notes: readonly Declared[], target: string): Expected {
  const key = nfc(target);
  const tiers: Array<(note: Declared) => string[]> = target.includes('/')
    ? [(note) => [note.path.slice(0, -'.md'.length)]]
    : [
        (note) => [stemOf(note.path)],
        (note) => [note.title ?? stemOf(note.path)],
        (note) => note.aliases,
      ];
  for (const names of tiers) {
    const candidates = notes
      .filter((note) => names(note).some((name) => nfc(name) === key))
      .map((note) => note.path)
      .sort(byCodeUnits);
    if (candidates.length === 1) return { status: 'resolved', target: candidates[0] as string };
    if (candidates.length > 1) return { status: 'ambiguous', candidates };
  }
  return { status: 'unresolved' };
}

function content(note: Declared): string {
  const fields = {
    ...(note.title === null ? {} : { title: note.title }),
    ...(note.aliases.length === 0 ? {} : { aliases: note.aliases }),
  };
  return Object.keys(fields).length === 0
    ? 'text'
    : `---\n${stringify(fields, { lineWidth: 0 })}---\ntext`;
}

function declaredNames(notes: readonly Declared[]): string[] {
  return notes.flatMap((note) => [
    stemOf(note.path),
    ...(note.title === null ? [] : [note.title]),
    ...note.aliases,
  ]);
}

function resolveAll(notes: readonly Declared[], names: readonly string[]) {
  const index = { path: 'zz/Links index.md', title: null, aliases: [] };
  const all = [...notes, index];
  const parsed = all.map((note) =>
    parseNote({
      relativePath: note.path,
      fileName: note.path.slice(note.path.lastIndexOf('/') + 1),
      content:
        note === index ? names.map((name) => `[[${escapeAll(name)}]]`).join('\n') : content(note),
    }),
  );
  const links = new KnowledgeGraph(parsed)
    .links()
    .filter(({ occurrence }) => occurrence.source === index.path)
    .map(({ link }) => link);
  return { all, links };
}

describe('PP4: every declared name, written as a link with all punctuation escaped, resolves by the lookup rules (US-04, syntax 3.4, D-022)', () => {
  it('matches an independent lookup by path, file name, title and aliases after NFC', () => {
    fc.assert(
      fc.property(folder, (notes) => {
        const names = declaredNames(notes);
        const { all, links } = resolveAll(notes, names);

        expect(
          links.map((link) => (link.status === 'resolved' ? link.target : link.status)),
        ).toEqual(
          names.map((name) => {
            const result = expected(all, name);
            return result.status === 'resolved' ? result.target : result.status;
          }),
        );
        links.forEach((link, index) => {
          const want = expected(all, names[index] as string);
          expect(link.status).toBe(want.status);
          if (link.status === 'ambiguous' && want.status === 'ambiguous') {
            expect(link.candidates).toEqual(want.candidates);
          }
        });
        for (const [index, name] of names.entries()) {
          if (!name.includes('/')) {
            expect(links[index]?.status).not.toBe('unresolved');
          }
        }
      }),
      runs(20261214, 300),
    );
  });

  it('generates the cases that matter: spaces at the ends, "#", "|", "/", brackets, NFC collisions and ambiguity', () => {
    const samples = fc.sample(folder, { seed: 20261215, numRuns: 1000 });
    const names = samples.flatMap(declaredNames);
    const outcomes = samples.flatMap((notes) => {
      const { all } = resolveAll(notes, []);
      return declaredNames(notes).map((name) => expected(all, name).status);
    });
    const reach = {
      leadingSpace: names.filter((name) => name.startsWith(' ')).length,
      trailingSpace: names.filter((name) => name.endsWith(' ')).length,
      hash: names.filter((name) => name.includes('#')).length,
      pipe: names.filter((name) => name.includes('|')).length,
      slash: names.filter((name) => name.includes('/')).length,
      bracket: names.filter((name) => name.includes(']')).length,
      mdInside: names.filter((name) => /\.md./.test(name)).length,
      nfdForm: names.filter((name) => name !== nfc(name)).length,
      ambiguous: outcomes.filter((status) => status === 'ambiguous').length,
      unresolvedSlash: outcomes.filter((status) => status === 'unresolved').length,
      nested: samples.filter((notes) => notes.some((note) => note.path.startsWith('g/h/'))).length,
    };

    expect(Object.entries(reach).filter(([, count]) => count === 0)).toEqual([]);
  });
});
