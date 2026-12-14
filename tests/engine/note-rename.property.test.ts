import { rm } from 'node:fs/promises';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { parseNote } from '../../src/knowledge/knowledge-parser.js';
import type { WikiLinkOccurrence } from '../../src/knowledge/types.js';
import { type LinkInfo, RenameError, SynoraEngine } from '../../src/index.js';
import { runs } from '../support/property.js';
import { filesOf, stateOf, vaultWith } from './support/vault-files.js';
import { scaled } from '../support/timeouts.js';

const NAMES = ['A', 'B', 'Note', 'Gr#aph', 'Ж', 'x y', 'Dup', 'x<b>', 'q`r`', '[s]', '\u00E9'];
const FOLDERS = ['', 'f/', 'g/h/', 'g/h/i/'];

const path = fc
  .tuple(fc.constantFrom(...FOLDERS), fc.constantFrom(...NAMES))
  .map(([folder, name]) => `${folder}${name}.md`);

const linkText = (paths: readonly string[]) =>
  fc
    .tuple(
      fc.oneof(
        fc.constantFrom(...NAMES, 'Title', 'Alias', 'Missing'),
        fc.constantFrom(...paths).map((note) => note.replace(/\.md$/, '')),
      ),
      fc.option(fc.constantFrom('Part', 'a/b'), { nil: null }),
      fc.option(fc.constantFrom('Label', 'x|y'), { nil: null }),
    )
    .map(([target, heading, label]) => {
      const escaped = target.replace(/[#|<`[\]]/g, '\\$&');
      const tail = `${heading === null ? '' : `#${heading}`}${label === null ? '' : `|${label.replace('|', '\\|')}`}`;
      return `[[${escaped}${tail}]]`;
    });

const vault = fc.uniqueArray(path, { minLength: 2, maxLength: 6, size: 'max' }).chain((paths) =>
  fc.record({
    notes: fc.tuple(
      ...paths.map((notePath) =>
        fc.record({
          path: fc.constant(notePath),
          title: fc.option(fc.constantFrom('Title', 'Other title'), { nil: null }),
          alias: fc.option(fc.constantFrom('Alias', 'Dup'), { nil: null }),
          links: fc.array(linkText(paths), { maxLength: 5, size: 'max' }),
        }),
      ),
    ),
    from: fc.constantFrom(...paths),
    to: fc.oneof(
      { weight: 5, arbitrary: path },
      { weight: 1, arbitrary: fc.constantFrom(...paths) },
      {
        weight: 1,
        arbitrary: fc.constantFrom(
          'bad\u0000.md',
          'bad\uD800.md',
          'we\\ird.md',
          'a/../b.md',
          'f/.md',
          'x\ny.md',
        ),
      },
    ),
  }),
);

function content(note: { title: string | null; alias: string | null; links: string[] }): string {
  const fields = [
    ...(note.title === null ? [] : [`title: "${note.title}"`]),
    ...(note.alias === null ? [] : [`aliases: ["${note.alias}"]`]),
  ];
  const frontmatter = fields.length === 0 ? '' : `---\n${fields.join('\n')}\n---\n`;
  return `${frontmatter}Text ${note.links.join(' and ')} end.\n\n\`[[A]]\` <!-- [[B]] -->\n`;
}

function linksBySource(links: readonly LinkInfo[]): Map<string, LinkInfo[]> {
  const grouped = new Map<string, LinkInfo[]>();
  for (const link of links) {
    grouped.set(link.source, [...(grouped.get(link.source) ?? []), link]);
  }
  return grouped;
}

function occurrences(path: string, text: string): WikiLinkOccurrence[] {
  const fileName = path.slice(path.lastIndexOf('/') + 1);
  return parseNote({ fileName, relativePath: path, content: text }).wikiLinks;
}

function outside(text: string, spans: ReadonlyArray<{ start: number; end: number }>): string[] {
  const parts: string[] = [];
  let position = 0;
  for (const span of spans) {
    parts.push(text.slice(position, span.start));
    position = span.end;
  }
  parts.push(text.slice(position));
  return parts;
}

describe('SynoraEngine.renameNote() — generated vaults on real folders (EXT-03)', () => {
  it(
    'always succeeds for independently constructed unambiguous renames and preserves exact bytes',
    async () => {
      const validRename = fc.record({
        serial: fc.integer({ min: 0, max: 999 }),
        folder: fc.constantFrom('', 'new/', 'g/h/i/'),
        eol: fc.constantFrom('\n', '\r\n', '\r'),
        bom: fc.boolean(),
        heading: fc.constantFrom('Intro', 'Part two', 'Розділ'),
        label: fc.constantFrom('label', 'shown text', 'мітка'),
      });
      await fc.assert(
        fc.asyncProperty(validRename, async ({ serial, folder, eol, bom, heading, label }) => {
          const oldName = `Old${serial}`;
          const newName = `New${serial}`;
          const from = `old/${oldName}.md`;
          const to = `${folder}${newName}.md`;
          const self = (name: string) => `# Self${eol}${eol}[[${name}]]${eol}`;
          const source = (name: string, path: string) =>
            (bom ? '\uFEFF' : '') +
            [
              'Unrelated bytes: café,  two spaces.\tEnd.',
              `[[${name}#${heading}|${label}]] [[${path}|${label}]] [[${name}]]`,
              `\`[[${oldName}]]\` and <!-- [[${oldName}]] -->`,
              '[[Other]] [[Missing]]',
              '',
            ].join(eol);
          const other = `# Other${eol}Unchanged.\t${eol}`;
          const root = await vaultWith({
            [from]: self(oldName),
            'Source.md': source(oldName, `old/${oldName}`),
            'Other.md': other,
          });
          try {
            const engine = new SynoraEngine();
            await engine.build(root);
            await expect(engine.renameNote(from, to)).resolves.toMatchObject({ from, to });
            expect(await filesOf(root)).toEqual(
              new Map([
                [to, Buffer.from(self(newName))],
                ['Source.md', Buffer.from(source(newName, `${folder}${newName}`))],
                ['Other.md', Buffer.from(other)],
              ]),
            );
            const fresh = new SynoraEngine();
            await fresh.build(root);
            expect(stateOf(engine)).toEqual(stateOf(fresh));
          } finally {
            await rm(root, { recursive: true, force: true });
          }
        }),
        {
          ...runs(20261280, 60),
          examples: [
            {
              serial: 0,
              folder: 'g/h/i/',
              eol: '\r\n',
              bom: true,
              heading: 'Intro',
              label: 'label',
            },
          ].map((example) => [example]),
        },
      );
    },
    scaled(60_000),
  );

  it(
    'a rename either rewrites exactly the links to the note and equals a fresh build, or changes nothing',
    async () => {
      const outcomes: Record<string, number> = {};
      let rewrittenLinks = 0;
      await fc.assert(
        fc.asyncProperty(vault, async ({ notes, from, to }) => {
          const root = await vaultWith(
            Object.fromEntries(notes.map((note) => [note.path, content(note)])),
          );
          try {
            const engine = new SynoraEngine();
            await engine.build(root);
            const before = await filesOf(root);
            const state = stateOf(engine);
            const moved = (id: string) => (id === from ? to : id);

            const outcome = await engine.renameNote(from, to).then(
              () => 'renamed',
              (error: unknown) => {
                if (!(error instanceof RenameError)) throw error;
                return error.reason;
              },
            );
            outcomes[outcome] = (outcomes[outcome] ?? 0) + 1;

            const after = await filesOf(root);
            if (outcome !== 'renamed') {
              expect(after).toEqual(before);
              expect(stateOf(engine)).toEqual(state);
              if (outcome === 'destination-exists' || outcome === 'same-path') {
                expect(before.has(to)).toBe(true);
              }
              return;
            }

            expect([...after.keys()].sort()).toEqual(
              [...before.keys()].map(moved).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
            );
            const oldLinks = linksBySource(state.links);
            const newLinks = linksBySource(engine.getLinks());
            for (const [source, bytes] of before) {
              const oldText = bytes.toString('utf8');
              const newText = (after.get(moved(source)) as Buffer).toString('utf8');
              const oldOccurrences = occurrences(source, oldText);
              const newOccurrences = occurrences(moved(source), newText);
              const previous = oldLinks.get(source) ?? [];
              const next = newLinks.get(moved(source)) ?? [];
              expect(next).toHaveLength(previous.length);
              const toOld = previous.map(
                (link) => link.status === 'resolved' && link.target === from,
              );
              previous.forEach((link, index) => {
                const now = next[index] as LinkInfo;
                const oldOccurrence = oldOccurrences[index] as WikiLinkOccurrence;
                const newOccurrence = newOccurrences[index] as WikiLinkOccurrence;
                expect([newOccurrence.heading, newOccurrence.label]).toEqual([
                  oldOccurrence.heading,
                  oldOccurrence.label,
                ]);
                if (toOld[index] === true) {
                  expect(now).toMatchObject({ status: 'resolved', target: to });
                  if (newOccurrence.raw !== oldOccurrence.raw) rewrittenLinks += 1;
                } else {
                  expect(newOccurrence.raw).toBe(oldOccurrence.raw);
                  expect(now.status).toBe(link.status);
                  if (link.status === 'resolved' && now.status === 'resolved') {
                    expect(now.target).toBe(moved(link.target));
                  }
                  if (link.status === 'ambiguous' && now.status === 'ambiguous') {
                    expect(now.candidates).toEqual(link.candidates.map(moved).sort());
                  }
                }
              });
              expect(
                outside(
                  newText,
                  newOccurrences.filter((_, index) => toOld[index]).map((link) => link.span),
                ),
              ).toEqual(
                outside(
                  oldText,
                  oldOccurrences.filter((_, index) => toOld[index]).map((link) => link.span),
                ),
              );
            }
            const fresh = new SynoraEngine();
            await fresh.build(root);
            expect(stateOf(engine)).toEqual(stateOf(fresh));
          } finally {
            await rm(root, { recursive: true, force: true });
          }
        }),
        runs(20261250, 150),
      );

      expect(outcomes['unrepresentable']).toBeUndefined();
      expect(outcomes['renamed']).toBeGreaterThan(30);
      expect(outcomes['destination-exists']).toBeGreaterThan(5);
      expect(outcomes['meaning-changed']).toBeGreaterThan(5);
      expect(outcomes['invalid-path']).toBeGreaterThan(5);
      expect(rewrittenLinks).toBeGreaterThan(50);
    },
    scaled(300_000),
  );
});
