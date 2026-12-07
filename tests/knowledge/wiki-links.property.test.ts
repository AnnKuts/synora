import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { parseNote } from '../../src/knowledge/knowledge-parser.js';
import { runs } from '../support/property.js';
import { linkDocument, plainNote, plainTarget, rawOf, renderLink } from './support/generators.js';

function render(parts: ReadonlyArray<readonly [string, string]>): string {
  return parts
    .map(([name, kind]) => {
      if (kind === 'item') return `- see [[${name}]]`;
      if (kind === 'heading') return `## [[${name}]]`;
      return `Text [[${name}]] here.`;
    })
    .join('\n\n');
}

function extract(content: string) {
  return parseNote({ fileName: 'N.md', relativePath: 'N.md', content }).wikiLinks;
}

describe('Knowledge Syntax Parser — metamorphic relations', () => {
  it('AC-02.6: adding inline, fenced and indented code that contains wiki-like text adds no occurrences', () => {
    fc.assert(
      fc.property(plainNote, plainTarget, (parts, hidden) => {
        const content = render(parts);
        const withCode = [
          content,
          `Inline \`[[${hidden}]]\` code.`,
          '```',
          `[[${hidden}]]`,
          '```',
          '',
          `    [[${hidden}]]`,
        ].join('\n\n');

        expect(extract(withCode).map((link) => link.target)).toEqual(parts.map(([name]) => name));
      }),
      runs(20261204, 300),
    );
  });

  it('changing LF to CRLF or CR keeps the targets and every span still covers the raw link text', () => {
    fc.assert(
      fc.property(plainNote, fc.constantFrom('\r\n', '\r'), (parts, lineEnding) => {
        const content = `---\ntitle: T\n---\n${render(parts)}`.replace(/\n/g, lineEnding);

        const found = extract(content);

        expect(found.map((link) => link.target)).toEqual(parts.map(([name]) => name));
        for (const link of found) {
          expect(content.slice(link.span.start, link.span.end)).toBe(link.raw);
          expect(link.raw).toBe(`[[${link.target}]]`);
        }
      }),
      runs(20261205, 300),
    );
  });

  it('PP2: every extracted link matches its source text in UTF-16 units, with non-BMP characters, headings, labels, tabs and LF, CRLF or CR', () => {
    fc.assert(
      fc.property(linkDocument, ({ links, lineEnding, frontmatter }) => {
        const body = links.map(renderLink).join('\n\n');
        const content = `${frontmatter ? '---\ntitle: T\n---\n' : ''}${body}`.replace(
          /\n/g,
          lineEnding,
        );

        const found = extract(content);

        expect(found.map(({ target, heading, label }) => ({ target, heading, label }))).toEqual(
          links.map(({ target, heading, label }) => ({ target, heading, label })),
        );
        expect(found.map((link) => content.slice(link.span.start, link.span.end))).toEqual(
          links.map(rawOf),
        );
        expect(found.map((link) => link.raw)).toEqual(links.map(rawOf));
      }),
      runs(20261206, 1000),
    );
  });
});
