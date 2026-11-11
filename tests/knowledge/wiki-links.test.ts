import { describe, expect, it } from 'vitest';
import { parseNote } from '../../src/knowledge/knowledge-parser.js';

function links(content: string) {
  return parseNote({ fileName: 'Source.md', relativePath: 'dir/Source.md', content }).wikiLinks;
}

function targets(content: string): string[] {
  return links(content).map((link) => link.target);
}

function occurrence(content: string, raw: string, from = 0) {
  const start = content.indexOf(raw, from);
  return { start, end: start + raw.length };
}

describe('Knowledge Syntax Parser — wiki-link extraction (syntax §3.4)', () => {
  it('AC-02.2: extracts the four supported formats with target, heading and label separated', () => {
    const content =
      'A [[Algorithms]] B [[CS/Algorithms]] C [[Algorithms|Алгоритми]] D [[Algorithms#Sorting]]';

    expect(links(content)).toEqual([
      {
        source: 'dir/Source.md',
        raw: '[[Algorithms]]',
        target: 'Algorithms',
        heading: null,
        label: null,
        span: occurrence(content, '[[Algorithms]]'),
      },
      {
        source: 'dir/Source.md',
        raw: '[[CS/Algorithms]]',
        target: 'CS/Algorithms',
        heading: null,
        label: null,
        span: occurrence(content, '[[CS/Algorithms]]'),
      },
      {
        source: 'dir/Source.md',
        raw: '[[Algorithms|Алгоритми]]',
        target: 'Algorithms',
        heading: null,
        label: 'Алгоритми',
        span: occurrence(content, '[[Algorithms|Алгоритми]]'),
      },
      {
        source: 'dir/Source.md',
        raw: '[[Algorithms#Sorting]]',
        target: 'Algorithms',
        heading: 'Sorting',
        label: null,
        span: occurrence(content, '[[Algorithms#Sorting]]'),
      },
    ]);
  });

  it('splits a combined heading and label without letting either change the target', () => {
    expect(links('[[Note#Part|Shown]]')).toEqual([
      expect.objectContaining({ target: 'Note', heading: 'Part', label: 'Shown' }),
    ]);
  });

  it('AC-02.6: keeps every occurrence of a repeated link as a separate entry with its own position', () => {
    const content = '[[A]] and [[A]]\n\n- [[A]]';

    const found = links(content);

    expect(found.map((link) => link.target)).toEqual(['A', 'A', 'A']);
    expect(found.map((link) => link.span)).toEqual([
      occurrence(content, '[[A]]'),
      occurrence(content, '[[A]]', 1),
      occurrence(content, '[[A]]', 11),
    ]);
  });

  it('AC-02.6: extracts links from headings, nested list items and Markdown link text', () => {
    const content =
      '# [[H]]\n\n- [[L1]]\n  - [[L2]]\n    1. [[L3]]\n\n[see [[InLinkText]]](https://example.org)';

    expect(targets(content)).toEqual(['H', 'L1', 'L2', 'L3', 'InLinkText']);
  });

  it('AC-02.6: ignores links in inline code, fenced code and indented code, including inside lists', () => {
    const content = [
      'Real [[Kept]] and `[[InlineCode]]`',
      '```',
      '[[Fenced]]',
      '```',
      '~~~',
      '[[Tilde]]',
      '~~~',
      '',
      '    [[Indented]]',
      '',
      '- item `[[InListCode]]`',
      '',
      '      [[IndentedInItem]]',
    ].join('\n');

    expect(targets(content)).toEqual(['Kept']);
  });

  it('does not treat Markdown link destinations or titles as wiki-links', () => {
    expect(targets('[Note](Note.md) [x](<[[Dest]]>) [y](u "[[Title]]")')).toEqual([]);
  });

  it('does not open a link at an escaped bracket, and keeps an escaped delimiter as part of the target', () => {
    expect(targets('\\[[Escaped]] \\[\\[Both]] [[Real]]')).toEqual(['Real']);
    expect(links('[[A\\#B]]')).toEqual([expect.objectContaining({ target: 'A#B', heading: null })]);
  });

  it('extracts nothing for empty targets, unclosed or line-broken links and brackets inside the target', () => {
    expect(targets('[[]] [[|Label]] [[#Heading]] [[Unclosed\n\n[[Broken\nLine]] [[[x]]]')).toEqual(
      [],
    );
  });

  it('currently extracts wiki-like text inside HTML comments and HTML tags, which stay ordinary text (D-018, open)', () => {
    expect(targets('<!-- [[InComment]] -->\n\n<div>[[InHtml]]</div>')).toEqual([
      'InComment',
      'InHtml',
    ]);
  });

  it('uses the innermost opening when an earlier [[ was never closed', () => {
    expect(targets('[[a [[b]]')).toEqual(['b']);
  });

  it('maps positions back to the whole file after frontmatter with LF, CRLF and CR line endings', () => {
    for (const lineEnding of ['\n', '\r\n', '\r']) {
      const content = ['---', 'title: T', '---', '# [[H]]', '', '- [[L]]', ''].join(lineEnding);

      const found = links(content);

      expect(found.map((link) => link.span)).toEqual([
        occurrence(content, '[[H]]'),
        occurrence(content, '[[L]]'),
      ]);
      expect(found.map((link) => content.slice(link.span.start, link.span.end))).toEqual([
        '[[H]]',
        '[[L]]',
      ]);
    }
  });
});
