import { describe, expect, it } from 'vitest';
import { parseNote } from '../../src/knowledge/knowledge-parser.js';
import type { WikiLinkOccurrence } from '../../src/knowledge/types.js';
import { referenceWikiLinks } from '../markdown/support/commonmark-reference.js';

const SOURCE = 'dir/Source.md';

function links(content: string): WikiLinkOccurrence[] {
  return parseNote({ fileName: 'Source.md', relativePath: SOURCE, content }).wikiLinks;
}

interface Expected {
  target: string;
  heading?: string;
  label?: string;
  from?: number;
}

function expected(content: string, raw: string, parts: Expected): WikiLinkOccurrence {
  const start = content.indexOf(raw, parts.from ?? 0);
  if (start === -1) {
    throw new Error(`Test fixture does not contain ${raw}`);
  }
  return {
    source: SOURCE,
    raw,
    target: parts.target,
    heading: parts.heading ?? null,
    label: parts.label ?? null,
    span: { start, end: start + raw.length },
  };
}

describe('Knowledge Syntax Parser — wiki-link extraction (syntax §3.4)', () => {
  it('AC-02.2: extracts the four supported formats with target, heading and label separated', () => {
    const content =
      'A [[Algorithms]] B [[CS/Algorithms]] C [[Algorithms|Алгоритми]] D [[Algorithms#Sorting]]';

    const found = links(content);

    expect(found).toEqual([
      expected(content, '[[Algorithms]]', { target: 'Algorithms' }),
      expected(content, '[[CS/Algorithms]]', { target: 'CS/Algorithms' }),
      expected(content, '[[Algorithms|Алгоритми]]', { target: 'Algorithms', label: 'Алгоритми' }),
      expected(content, '[[Algorithms#Sorting]]', { target: 'Algorithms', heading: 'Sorting' }),
    ]);
  });

  it('splits a combined heading and label without letting either change the target', () => {
    const content = 'See [[Note#Part|Shown]].';

    expect(links(content)).toEqual([
      expected(content, '[[Note#Part|Shown]]', { target: 'Note', heading: 'Part', label: 'Shown' }),
    ]);
  });

  it('AC-02.6: keeps every occurrence of a repeated link as a separate entry with its own position', () => {
    const content = '[[A]] and [[A]]\n\n- [[A]]';

    expect(links(content)).toEqual([
      expected(content, '[[A]]', { target: 'A' }),
      expected(content, '[[A]]', { target: 'A', from: 1 }),
      expected(content, '[[A]]', { target: 'A', from: 11 }),
    ]);
  });

  it('AC-02.6: extracts links from headings, nested list items and Markdown link text', () => {
    const content =
      '# [[H]]\n\n- [[L1]]\n  - [[L2]]\n    1. [[L3]]\n\n[see [[InLinkText]]](https://example.org)';

    expect(links(content)).toEqual([
      expected(content, '[[H]]', { target: 'H' }),
      expected(content, '[[L1]]', { target: 'L1' }),
      expected(content, '[[L2]]', { target: 'L2' }),
      expected(content, '[[L3]]', { target: 'L3' }),
      expected(content, '[[InLinkText]]', { target: 'InLinkText' }),
    ]);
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

    expect(links(content)).toEqual([expected(content, '[[Kept]]', { target: 'Kept' })]);
  });

  it('does not treat Markdown link destinations or titles as wiki-links', () => {
    expect(links('[Note](Note.md) [x](<[[Dest]]>) [y](u "[[Title]]")')).toEqual([]);
  });

  it('does not open a link at an escaped bracket', () => {
    const content = '\\[[Escaped]] \\[\\[Both]] [[Real]]';

    expect(links(content)).toEqual([expected(content, '[[Real]]', { target: 'Real' })]);
  });

  it('keeps an escaped delimiter in the target instead of splitting at it', () => {
    const content = '[[A\\#B|C\\|D]]';

    expect(links(content)).toEqual([
      expected(content, '[[A\\#B|C\\|D]]', { target: 'A#B', label: 'C|D' }),
    ]);
  });

  it('extracts nothing for empty targets, unclosed or line-broken links and brackets inside the target', () => {
    expect(links('[[]] [[|Label]] [[#Heading]] [[Unclosed\n\n[[Broken\nLine]] [[[x]]]')).toEqual(
      [],
    );
  });

  it('uses the innermost opening when an earlier [[ was never closed', () => {
    const content = '[[a [[b]]';

    expect(links(content)).toEqual([expected(content, '[[b]]', { target: 'b' })]);
  });

  it('currently extracts wiki-like text inside HTML comments and HTML tags, which stay ordinary text (D-018, open)', () => {
    const content = '<!-- [[InComment]] -->\n\n<div>[[InHtml]]</div>';

    expect(links(content)).toEqual([
      expected(content, '[[InComment]]', { target: 'InComment' }),
      expected(content, '[[InHtml]]', { target: 'InHtml' }),
    ]);
  });

  it.each([
    ['LF', '\n'],
    ['CRLF', '\r\n'],
    ['CR', '\r'],
  ])('maps positions back to the whole file after frontmatter with %s line endings', (_, eol) => {
    const content = ['---', 'title: T', '---', '# [[H]]', '', '- [[L|Label]]', ''].join(eol);

    expect(links(content)).toEqual([
      expected(content, '[[H]]', { target: 'H' }),
      expected(content, '[[L|Label]]', { target: 'L', label: 'Label' }),
    ]);
  });
});

describe('Knowledge Syntax Parser — deeply nested lists', () => {
  it('AC-02.6: extracts a link from a list item nested 3,000 levels deep instead of overflowing the stack', () => {
    const content = `${'- '.repeat(3000)}see [[Deep]]\n`;

    expect(links(content)).toEqual([expected(content, '[[Deep]]', { target: 'Deep' })]);
  });

  it('AC-02.6: extracts a link from a list item nested 10,000 levels deep', () => {
    const content = `${'- '.repeat(10_000)}see [[Deeper]]\n`;

    expect(links(content)).toEqual([expected(content, '[[Deeper]]', { target: 'Deeper' })]);
  });

  it('AC-02.6: keeps document order for links at every level of a nested list and after it', () => {
    const depth = 200;
    const lines = Array.from(
      { length: depth },
      (_, level) => `${'  '.repeat(level)}- [[N${level}]]`,
    );
    const content = `${lines.join('\n')}\n\nAfter [[After]]\n`;
    const targets = [...Array.from({ length: depth }, (_, level) => `N${level}`), 'After'];

    expect(links(content)).toEqual(
      targets.map((target) => expected(content, `[[${target}]]`, { target })),
    );
  });
});

describe('Knowledge Syntax Parser — wiki-link edge cases (syntax §3.4, D-021)', () => {
  it('gives raw text and span in UTF-16 code units after an emoji (two code units)', () => {
    const content = '\u{1F600} [[Note]] and \u{1F600}\u{1F600} [[Other|L]]';

    expect(links(content)).toEqual([
      expected(content, '[[Note]]', { target: 'Note' }),
      expected(content, '[[Other|L]]', { target: 'Other', label: 'L' }),
    ]);
    expect(links(content).map((link) => link.span)).toEqual([
      { start: 3, end: 11 },
      { start: 21, end: 32 },
    ]);
  });

  it('splits the heading at the first # and keeps later # signs in the heading', () => {
    const content = '[[Note#Part#Sub]] and [[Note#A#B|Label]]';

    expect(links(content)).toEqual([
      expected(content, '[[Note#Part#Sub]]', { target: 'Note', heading: 'Part#Sub' }),
      expected(content, '[[Note#A#B|Label]]', { target: 'Note', heading: 'A#B', label: 'Label' }),
    ]);
  });

  it('extracts no link when a closing bracket stands inside the target', () => {
    expect(links('[[a]b]] then [[x]y|z]]')).toEqual([]);
  });
});

describe('Knowledge Syntax Parser — block quotes, callouts, thematic breaks and setext headings (extension x1, feedback §14)', () => {
  it.each([
    ['a thematic break, then an indented line', 'Text\n\n***\n    [[InCode]]'],
    ['a setext underline, then an indented line', 'Title\n---\n    [[InCode]]'],
    ['a fence inside a callout', '> [!note]\n> ~~~\n> [[InCode]]\n> ~~~'],
    ['">" followed by five spaces', '>     [[InCode]]'],
  ])('AC-02.6: ignores a link in code after %s, as commonmark.js does', (_name, content) => {
    expect(referenceWikiLinks(content)).toEqual([]);
    expect(links(content)).toEqual([]);
  });

  it('AC-02.2, AC-02.6: extracts links from quote text, lazy lines, nested quotes, lists in quotes and setext headings, with exact spans', () => {
    const content = [
      '---',
      'title: T',
      '---',
      '> Quote [[A]]',
      'lazy [[B|Label]]',
      '',
      '> > nested [[C#Part]]',
      '> - item [[D]]',
      '',
      'Setext [[E]]',
      '===',
    ].join('\n');

    expect(links(content)).toEqual([
      expected(content, '[[A]]', { target: 'A' }),
      expected(content, '[[B|Label]]', { target: 'B', label: 'Label' }),
      expected(content, '[[C#Part]]', { target: 'C', heading: 'Part' }),
      expected(content, '[[D]]', { target: 'D' }),
      expected(content, '[[E]]', { target: 'E' }),
    ]);
  });

  it('AC-02.2, AC-02.6: extracts links from the title line and the body of a callout, but not from its code', () => {
    const content =
      '> [!tip]+ See [[Title]]\n> Body [[Body]] and `[[Inline]]`\n>\n>     [[Indented]]';

    expect(links(content)).toEqual([
      expected(content, '[[Title]]', { target: 'Title' }),
      expected(content, '[[Body]]', { target: 'Body' }),
    ]);
  });

  it('AC-02.6: extracts a link from quotes nested 10,000 levels and from quotes and lists alternating 3,000 levels', () => {
    const quotes = `${'> '.repeat(10_000)}see [[Deep]]`;
    const mixed = `${'> - '.repeat(3000)}see [[Mixed]]`;

    expect(links(quotes)).toEqual([expected(quotes, '[[Deep]]', { target: 'Deep' })]);
    expect(links(mixed)).toEqual([expected(mixed, '[[Mixed]]', { target: 'Mixed' })]);
  });
});
