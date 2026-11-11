import { describe, expect, it } from 'vitest';
import { parseNote } from '../../src/knowledge/knowledge-parser.js';

function note(content: string) {
  return parseNote({ fileName: 'Graph Theory.md', relativePath: 'cs/Graph Theory.md', content });
}

describe('Knowledge Syntax Parser — YAML frontmatter (syntax §3.3)', () => {
  it('AC-02.1: reads title, aliases and tags from a valid frontmatter block', () => {
    const parsed = note(
      '---\ntitle: Graph Theory Basics\naliases:\n  - Graphs\n  - Теорія графів\ntags:\n  - algorithms\n  - mathematics\n---\nBody',
    );

    expect(parsed).toMatchObject({
      title: 'Graph Theory Basics',
      aliases: ['Graphs', 'Теорія графів'],
      tags: ['algorithms', 'mathematics'],
      diagnostics: [],
    });
  });

  it('AC-02.3: uses the file name without .md and empty lists when there is no frontmatter or no fields', () => {
    for (const content of ['Just text', '---\n---\nBody', '---\ntags:\n  - x\n---\n']) {
      const parsed = note(content);

      expect(parsed.title).toBe('Graph Theory');
      expect(parsed.aliases).toEqual([]);
      expect(parsed.diagnostics).toEqual([]);
    }
    expect(note('---\ntags:\n  - x\n---\n').tags).toEqual(['x']);
  });

  it('does not take the title from a Markdown H1 heading', () => {
    expect(note('# A Heading Title\n\ntext').title).toBe('Graph Theory');
    expect(note('---\ntitle: From YAML\n---\n# A Heading Title').title).toBe('From YAML');
  });

  it('AC-02.4: records a YAML syntax error, ignores all metadata of the block and still extracts body wiki-links', () => {
    const content = '---\ntitle: [unclosed\naliases:\n  - A\n---\nBody [[Kept]]';

    const parsed = note(content);

    expect(parsed).toMatchObject({ title: 'Graph Theory', aliases: [], tags: [] });
    expect(parsed.diagnostics).toHaveLength(1);
    const [diagnostic] = parsed.diagnostics;
    expect(diagnostic?.kind).toBe('yaml-syntax-error');
    expect(diagnostic?.span.start).toBeGreaterThanOrEqual(4);
    expect(diagnostic?.span.end).toBeLessThanOrEqual(36);
    expect(parsed.wikiLinks).toEqual([
      expect.objectContaining({ target: 'Kept', raw: '[[Kept]]', span: { start: 45, end: 53 } }),
    ]);
  });

  it('AC-02.4: treats a duplicate key as a YAML error', () => {
    const parsed = note('---\ntitle: A\ntitle: B\n---\n');

    expect(parsed.title).toBe('Graph Theory');
    expect(parsed.diagnostics.map((diagnostic) => diagnostic.kind)).toEqual(['yaml-syntax-error']);
  });

  it('AC-02.4: records excessive YAML alias expansion as an error instead of expanding it', () => {
    const parsed = note(
      '---\ntitle: T\na: &a [x,x,x,x,x,x,x,x,x,x]\nb: &b [*a,*a,*a,*a,*a,*a,*a,*a,*a,*a]\nc: &c [*b,*b,*b,*b,*b,*b,*b,*b,*b,*b]\nd: [*c,*c,*c,*c,*c,*c,*c,*c,*c,*c]\n---\n[[Kept]]',
    );

    expect(parsed.title).toBe('Graph Theory');
    expect(parsed.diagnostics.map((diagnostic) => diagnostic.kind)).toEqual(['yaml-syntax-error']);
    expect(parsed.wikiLinks.map((link) => link.target)).toEqual(['Kept']);
  });

  it('ignores each field of the wrong type separately and points the diagnostic at its value', () => {
    const content = '---\ntitle: 42\naliases:\n  - Kept alias\ntags: [a, 1]\n---\n';

    const parsed = note(content);

    expect(parsed).toMatchObject({ title: 'Graph Theory', aliases: ['Kept alias'], tags: [] });
    expect(
      parsed.diagnostics.map((diagnostic) => [
        diagnostic.kind,
        diagnostic.kind === 'invalid-field-type' && diagnostic.field,
        content.slice(diagnostic.span.start, diagnostic.span.end),
      ]),
    ).toEqual([
      ['invalid-field-type', 'title', '42'],
      ['invalid-field-type', 'tags', '[a, 1]'],
    ]);
  });

  it('rejects a single string where a list is required and a null title', () => {
    const parsed = note('---\ntitle:\naliases: Graphs\n---\n');

    expect(parsed).toMatchObject({ title: 'Graph Theory', aliases: [] });
    expect(
      parsed.diagnostics.map(
        (diagnostic) => diagnostic.kind === 'invalid-field-type' && diagnostic.field,
      ),
    ).toEqual(['title', 'aliases']);
  });

  it('ignores unrelated fields without diagnostics', () => {
    const parsed = note('---\ntitle: T\ncreated: 2026-11-10\nauthor:\n  name: Ann\n---\n');

    expect(parsed).toMatchObject({ title: 'T', aliases: [], tags: [], diagnostics: [] });
  });

  it('reports frontmatter that is not a mapping and ignores it', () => {
    const parsed = note('---\n- a\n- b\n---\n');

    expect(parsed.title).toBe('Graph Theory');
    expect(parsed.diagnostics.map((diagnostic) => diagnostic.kind)).toEqual([
      'metadata-not-a-mapping',
    ]);
  });

  it('reports an opening delimiter without a closing line and parses the whole file as Markdown', () => {
    const content = '---\ntitle: T\nSee [[W]]';

    const parsed = note(content);

    expect(parsed.title).toBe('Graph Theory');
    expect(parsed.diagnostics).toEqual([
      expect.objectContaining({ kind: 'unterminated-frontmatter', span: { start: 0, end: 3 } }),
    ]);
    expect(parsed.wikiLinks.map((link) => link.target)).toEqual(['W']);
  });

  it('recognises frontmatter only at the very start of the file', () => {
    const parsed = note('\n---\ntitle: Not metadata\n---\n');

    expect(parsed.title).toBe('Graph Theory');
    expect(parsed.diagnostics).toEqual([]);
  });

  it('accepts CRLF and CR delimiters and reads values without line-ending characters', () => {
    expect(note('---\r\ntitle: Crlf\r\naliases:\r\n  - A\r\n---\r\nBody').title).toBe('Crlf');
    expect(note('---\rtitle: Cr\raliases:\r  - A\r---\rBody')).toMatchObject({
      title: 'Cr',
      aliases: ['A'],
    });
  });
});
