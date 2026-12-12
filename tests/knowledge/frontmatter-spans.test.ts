import { describe, expect, it } from 'vitest';
import { parseNote } from '../../src/knowledge/knowledge-parser.js';

const ENDINGS = [
  ['LF', '\n'],
  ['CRLF', '\r\n'],
  ['CR', '\r'],
] as const;

function diagnosticsOf(lines: readonly string[], ending: string) {
  const content = ['---', ...lines, '---', 'text'].join(ending);
  const note = parseNote({ relativePath: 'N.md', fileName: 'N.md', content });
  return note.diagnostics.map(({ kind, span }) => [kind, content.slice(span.start, span.end)]);
}

describe('Frontmatter diagnostics point at the offending text with every line ending (AC-02.4, syntax 3.3)', () => {
  it.each(ENDINGS)('marks the value of a field of the wrong type (%s)', (_name, ending) => {
    expect(diagnosticsOf(['tags: 5'], ending)).toEqual([['invalid-field-type', '5']]);
    expect(diagnosticsOf(['aliases: 3'], ending)).toEqual([['invalid-field-type', '3']]);
    expect(diagnosticsOf(['title: [a, b]'], ending)).toEqual([['invalid-field-type', '[a, b]']]);
    expect(diagnosticsOf(['title: x', 'tags: [1, two]'], ending)).toEqual([
      ['invalid-field-type', '[1, two]'],
    ]);
  });

  it.each(ENDINGS)(
    'marks the same text for a YAML syntax error as with LF (%s)',
    (_name, ending) => {
      expect(diagnosticsOf(['title: [a', 'b: 1'], ending)).toEqual(
        diagnosticsOf(['title: [a', 'b: 1'], '\n'),
      );
      expect(diagnosticsOf(['title: [a', 'b: 1'], ending)).toEqual([['yaml-syntax-error', 'b']]);
    },
  );
});
