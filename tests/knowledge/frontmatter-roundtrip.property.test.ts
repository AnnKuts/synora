import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { stringify } from 'yaml';
import { parseNote } from '../../src/knowledge/knowledge-parser.js';
import { runs } from '../support/property.js';

const PIECES = [
  'a',
  'Note',
  'ж',
  'é',
  '-',
  '---',
  ':',
  ': ',
  '#',
  ' #x',
  "'",
  '"',
  '[',
  ']',
  '{',
  '}',
  ' ',
  '1',
  'true',
  'null',
  '|',
  '>',
  '*',
  '&',
  '!',
  '%',
  '@',
  '`',
];

const text = fc
  .array(fc.constantFrom(...PIECES), { minLength: 1, maxLength: 6, size: 'max' })
  .map((parts) => parts.join(''));

const record = fc.record(
  {
    title: text,
    aliases: fc.array(text, { maxLength: 3, size: 'max' }),
    tags: fc.array(text, { maxLength: 3, size: 'max' }),
  },
  { requiredKeys: [] },
);

const ending = fc.constantFrom('\n', '\r\n', '\r');

describe('PP3: frontmatter written by an independent YAML writer reads back unchanged (AC-02.1, AC-02.3, syntax 3.3)', () => {
  it('returns the written title, aliases and tags with no diagnostics, for LF, CRLF and CR files', () => {
    const reach = { emptyRecord: 0, crlf: 0, cr: 0, dashes: 0, quoted: 0 };
    fc.assert(
      fc.property(
        fc.oneof({ weight: 1, arbitrary: fc.constant({}) }, { weight: 9, arbitrary: record }),
        ending,
        (fields: { title?: string; aliases?: string[]; tags?: string[] }, eol) => {
          const yaml = stringify(fields, { lineWidth: 0 });
          const content = `---\n${yaml}---\nbody [[x]]\n`.replaceAll('\n', eol);

          const note = parseNote({ relativePath: 'dir/Stem.md', fileName: 'Stem.md', content });

          expect(note.diagnostics).toEqual([]);
          expect(note.title).toBe(fields.title ?? 'Stem');
          expect(note.aliases).toEqual(fields.aliases ?? []);
          expect(note.tags).toEqual(fields.tags ?? []);
          expect(note.wikiLinks.map((link) => link.target)).toEqual(['x']);
          reach.emptyRecord += Object.keys(fields).length === 0 ? 1 : 0;
          reach.crlf += eol === '\r\n' ? 1 : 0;
          reach.cr += eol === '\r' ? 1 : 0;
          reach.dashes += JSON.stringify(fields).includes('---') ? 1 : 0;
          reach.quoted += /["']/.test(yaml) ? 1 : 0;
        },
      ),
      runs(20261213, 300),
    );
    expect(Object.entries(reach).filter(([, count]) => count === 0)).toEqual([]);
  });
});
