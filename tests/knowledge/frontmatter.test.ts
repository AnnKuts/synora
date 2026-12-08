import { describe, expect, it } from 'vitest';
import { parseNote } from '../../src/knowledge/knowledge-parser.js';

const FILE = { fileName: 'Graph Theory.md', relativePath: 'cs/Graph Theory.md' };

function note(content: string) {
  return parseNote({ ...FILE, content });
}

function metadata(content: string) {
  const { title, aliases, tags, diagnostics } = note(content);
  return { title, aliases, tags, diagnostics };
}

function span(content: string, text: string, from = 0) {
  const start = content.indexOf(text, from);
  if (start === -1) {
    throw new Error(`Test fixture does not contain ${text}`);
  }
  return { start, end: start + text.length };
}

function link(content: string, raw: string, target: string) {
  return {
    source: FILE.relativePath,
    raw,
    target,
    heading: null,
    label: null,
    span: span(content, raw),
  };
}

describe('Knowledge Syntax Parser — YAML frontmatter (syntax §3.3)', () => {
  it('AC-02.1: reads title, aliases and tags from a valid frontmatter block', () => {
    const content =
      '---\ntitle: Graph Theory Basics\naliases:\n  - Graphs\n  - Теорія графів\ntags:\n  - algorithms\n  - mathematics\n---\nBody';

    expect(note(content)).toEqual({
      ...FILE,
      title: 'Graph Theory Basics',
      aliases: ['Graphs', 'Теорія графів'],
      tags: ['algorithms', 'mathematics'],
      wikiLinks: [],
      diagnostics: [],
    });
  });

  it.each([
    ['no frontmatter', 'Just text', []],
    ['an empty block', '---\n---\nBody', []],
    ['a block with only tags', '---\ntags:\n  - x\n---\n', ['x']],
  ])('AC-02.3: uses the file name without .md and empty lists for %s', (_, content, tags) => {
    expect(metadata(content)).toEqual({
      title: 'Graph Theory',
      aliases: [],
      tags,
      diagnostics: [],
    });
  });

  it('does not take the title from a Markdown H1 heading', () => {
    expect(note('# A Heading Title\n\ntext').title).toBe('Graph Theory');
    expect(note('---\ntitle: From YAML\n---\n# A Heading Title').title).toBe('From YAML');
  });

  it('AC-02.4: records a YAML syntax error, keeps the note with default metadata and still extracts body links outside code', () => {
    const content =
      '---\ntitle: [unclosed\naliases:\n  - A\n---\nBody [[Kept]]\n\n- `[[Code]]` and [[Also]]';
    const yamlBlock = span(content, 'title: [unclosed\naliases:\n  - A\n');

    const parsed = note(content);

    expect(parsed).toEqual({
      ...FILE,
      title: 'Graph Theory',
      aliases: [],
      tags: [],
      wikiLinks: [link(content, '[[Kept]]', 'Kept'), link(content, '[[Also]]', 'Also')],
      diagnostics: [
        { kind: 'yaml-syntax-error', message: expect.any(String), span: expect.any(Object) },
      ],
    });
    const [diagnostic] = parsed.diagnostics;
    expect(diagnostic?.message).toMatch(/\S/);
    expect(yamlBlock.start).toBeLessThanOrEqual(diagnostic?.span.start as number);
    expect(diagnostic?.span.start).toBeLessThanOrEqual(diagnostic?.span.end as number);
    expect(diagnostic?.span.end).toBeLessThanOrEqual(yamlBlock.end);
  });

  it('AC-02.4: treats a duplicate key as a YAML error and ignores the block', () => {
    expect(metadata('---\ntitle: A\ntitle: B\n---\n')).toEqual({
      title: 'Graph Theory',
      aliases: [],
      tags: [],
      diagnostics: [expect.objectContaining({ kind: 'yaml-syntax-error' })],
    });
  });

  it('AC-02.4: records excessive YAML alias expansion as an error instead of expanding it', () => {
    const content =
      '---\ntitle: T\na: &a [x,x,x,x,x,x,x,x,x,x]\nb: &b [*a,*a,*a,*a,*a,*a,*a,*a,*a,*a]\nc: &c [*b,*b,*b,*b,*b,*b,*b,*b,*b,*b]\nd: [*c,*c,*c,*c,*c,*c,*c,*c,*c,*c]\n---\n[[Kept]]';

    const parsed = note(content);

    expect(parsed).toMatchObject({ title: 'Graph Theory', aliases: [], tags: [] });
    expect(parsed.diagnostics).toEqual([expect.objectContaining({ kind: 'yaml-syntax-error' })]);
    expect(parsed.wikiLinks).toEqual([link(content, '[[Kept]]', 'Kept')]);
  });

  it('ignores each field of the wrong type separately and points the diagnostic at its value', () => {
    const content = '---\ntitle: 42\naliases:\n  - Kept alias\ntags: [a, 1]\n---\n';

    expect(metadata(content)).toEqual({
      title: 'Graph Theory',
      aliases: ['Kept alias'],
      tags: [],
      diagnostics: [
        {
          kind: 'invalid-field-type',
          field: 'title',
          message: '"title" must be a string',
          span: span(content, '42'),
        },
        {
          kind: 'invalid-field-type',
          field: 'tags',
          message: '"tags" must be a list of strings',
          span: span(content, '[a, 1]'),
        },
      ],
    });
  });

  it('rejects a single string where a list is required and an empty (null) title', () => {
    const content = '---\ntitle:\naliases: Graphs\n---\n';

    const parsed = metadata(content);

    expect(parsed).toEqual({
      title: 'Graph Theory',
      aliases: [],
      tags: [],
      diagnostics: [
        expect.objectContaining({
          kind: 'invalid-field-type',
          field: 'title',
          message: '"title" must be a string',
        }),
        {
          kind: 'invalid-field-type',
          field: 'aliases',
          message: '"aliases" must be a list of strings',
          span: span(content, 'Graphs'),
        },
      ],
    });
  });

  it('ignores unrelated fields without diagnostics', () => {
    expect(metadata('---\ntitle: T\ncreated: 2026-11-10\nauthor:\n  name: Ann\n---\n')).toEqual({
      title: 'T',
      aliases: [],
      tags: [],
      diagnostics: [],
    });
  });

  it('reports frontmatter that is not a mapping and ignores it', () => {
    expect(metadata('---\n- a\n- b\n---\n')).toEqual({
      title: 'Graph Theory',
      aliases: [],
      tags: [],
      diagnostics: [
        {
          kind: 'metadata-not-a-mapping',
          message: 'Frontmatter must be a YAML mapping',
          span: { start: 4, end: 12 },
        },
      ],
    });
  });

  it('reports an opening delimiter without a closing line and parses the whole file as Markdown', () => {
    const content = '---\ntitle: T\nSee [[W]]';

    expect(note(content)).toEqual({
      ...FILE,
      title: 'Graph Theory',
      aliases: [],
      tags: [],
      wikiLinks: [link(content, '[[W]]', 'W')],
      diagnostics: [
        {
          kind: 'unterminated-frontmatter',
          message: 'Frontmatter opened with "---" has no closing "---" line',
          span: { start: 0, end: 3 },
        },
      ],
    });
  });

  it('recognises frontmatter only at the very start of the file', () => {
    expect(metadata('\n---\ntitle: Not metadata\n---\n')).toEqual({
      title: 'Graph Theory',
      aliases: [],
      tags: [],
      diagnostics: [],
    });
  });

  it.each([
    ['CRLF', '\r\n'],
    ['CR', '\r'],
  ])('accepts %s delimiters and reads values without line-ending characters', (_, eol) => {
    const content = ['---', 'title: Line Endings', 'aliases:', '  - A', '---', 'Body'].join(eol);

    expect(metadata(content)).toEqual({
      title: 'Line Endings',
      aliases: ['A'],
      tags: [],
      diagnostics: [],
    });
  });
});

describe('Knowledge Syntax Parser — frontmatter edge cases (syntax §3.3, D-020)', () => {
  it('AC-02.4: does not extract links from a frontmatter block with a YAML syntax error', () => {
    const content = '---\ntitle: [unclosed\nsee: "[[InYaml]]"\n---\nBody [[Kept]]\n';

    expect(note(content).wikiLinks).toEqual([link(content, '[[Kept]]', 'Kept')]);
    expect(note(content).diagnostics.map((diagnostic) => diagnostic.kind)).toEqual([
      'yaml-syntax-error',
    ]);
  });

  it('reports a block that is a single scalar as not a mapping and ignores it', () => {
    expect(metadata('---\njust text\n---\nBody\n')).toEqual({
      title: 'Graph Theory',
      aliases: [],
      tags: [],
      diagnostics: [
        {
          kind: 'metadata-not-a-mapping',
          message: 'Frontmatter must be a YAML mapping',
          span: { start: 4, end: 14 },
        },
      ],
    });
  });

  it('closes the block at a "---" line followed by spaces and tabs', () => {
    const content = '---\ntitle: T\n--- \t\nBody [[B]]\n';

    expect(note(content)).toMatchObject({
      title: 'T',
      diagnostics: [],
      wikiLinks: [link(content, '[[B]]', 'B')],
    });
  });

  it('does not close the block at a "----" line', () => {
    const content = '---\ntitle: T\n----\nBody [[B]]\n';

    expect(note(content)).toMatchObject({
      title: 'Graph Theory',
      wikiLinks: [link(content, '[[B]]', 'B')],
      diagnostics: [
        {
          kind: 'unterminated-frontmatter',
          message: 'Frontmatter opened with "---" has no closing "---" line',
          span: { start: 0, end: 3 },
        },
      ],
    });
  });

  it('does not close the block at a line that only ends with "---"', () => {
    expect(metadata('---\ntitle: a---\n---\nBody\n')).toEqual({
      title: 'a---',
      aliases: [],
      tags: [],
      diagnostics: [],
    });
  });
});
