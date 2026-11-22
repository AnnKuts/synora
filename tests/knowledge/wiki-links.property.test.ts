import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { parseNote } from '../../src/knowledge/knowledge-parser.js';

const target = fc.stringMatching(/^[A-Za-zА-Яа-я0-9][A-Za-zА-Яа-я0-9 /._-]{0,10}$/);

const note = fc.array(fc.tuple(target, fc.constantFrom('paragraph', 'item', 'heading')), {
  minLength: 1,
  maxLength: 6,
});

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
      fc.property(note, target, (parts, hidden) => {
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
      { numRuns: 300 },
    );
  });

  it('changing LF to CRLF or CR keeps the targets and every span still covers the raw link text', () => {
    fc.assert(
      fc.property(note, fc.constantFrom('\r\n', '\r'), (parts, lineEnding) => {
        const content = `---\ntitle: T\n---\n${render(parts)}`.replace(/\n/g, lineEnding);

        const found = extract(content);

        expect(found.map((link) => link.target)).toEqual(parts.map(([name]) => name));
        for (const link of found) {
          expect(content.slice(link.span.start, link.span.end)).toBe(link.raw);
          expect(link.raw).toBe(`[[${link.target}]]`);
        }
      }),
      { numRuns: 300 },
    );
  });
});
