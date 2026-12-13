import { describe, expect, it } from 'vitest';
import { parseNote } from '../../src/knowledge/knowledge-parser.js';
import { parseMarkdown } from '../../src/markdown/markdown-parser.js';

const note = (content: string) =>
  parseNote({ relativePath: 'dir/N.md', fileName: 'N.md', content });

describe('frontmatter without values and YAML error messages (syntax 3.3, AC-02.4)', () => {
  it('reads a block with only a comment, or empty, as no fields and no diagnostics', () => {
    for (const content of ['---\n# just a comment\n---\nbody', '---\n\n---\nbody']) {
      const parsed = note(content);
      expect([parsed.title, parsed.aliases, parsed.tags, parsed.diagnostics]).toEqual([
        'N',
        [],
        [],
        [],
      ]);
    }
  });

  it('reports a YAML syntax error on one line, without a code frame', () => {
    const [diagnostic] = note('---\ntitle: [a\n---\n').diagnostics;

    expect(diagnostic?.kind).toBe('yaml-syntax-error');
    expect(diagnostic?.message).not.toContain('\n');
  });
});

describe('HTML block condition 7 excludes pre, script, style and textarea in any case (spec 4.6)', () => {
  it('keeps "<PRE/>" and "<Script/>" alone on a line as paragraph text', () => {
    for (const source of ['<PRE/>', '<Script/>', '<TEXTAREA/>']) {
      expect([source, parseMarkdown(source).children.map((block) => block.type)]).toEqual([
        source,
        ['paragraph'],
      ]);
    }
  });
});
