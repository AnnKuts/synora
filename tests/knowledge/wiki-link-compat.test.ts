import { describe, expect, it } from 'vitest';
import { parseNote } from '../../src/knowledge/knowledge-parser.js';
import type { WikiLinkOccurrence } from '../../src/knowledge/types.js';
import { NoteRename } from '../../src/rename/note-rename.js';
import type { ScannedFile } from '../../src/scanner/markdown-scanner.js';

const SOURCE = 'N.md';

function links(content: string): WikiLinkOccurrence[] {
  return parseNote({ fileName: SOURCE, relativePath: SOURCE, content }).wikiLinks;
}

interface Parts {
  target: string;
  heading?: string;
  label?: string;
  from?: number;
}

function link(content: string, raw: string, parts: Parts): WikiLinkOccurrence {
  const start = content.indexOf(raw, parts.from ?? 0);
  if (start === -1) throw new Error(`fixture does not contain ${raw}`);
  return {
    source: SOURCE,
    raw,
    target: parts.target,
    heading: parts.heading ?? null,
    label: parts.label ?? null,
    span: { start, end: start + raw.length },
  };
}

describe('wiki-link compatibility fixtures (testing «Wiki-link compatibility cases»; current occurrences)', () => {
  it('links inside bold, italic, highlight and strikethrough', () => {
    const content = '**Read [[Graph Theory]] today** *[[A]]* _[[B]]_ ==[[C]]== ~~[[D]]~~';
    expect(links(content)).toEqual([
      link(content, '[[Graph Theory]]', { target: 'Graph Theory' }),
      link(content, '[[A]]', { target: 'A' }),
      link(content, '[[B]]', { target: 'B' }),
      link(content, '[[C]]', { target: 'C' }),
      link(content, '[[D]]', { target: 'D' }),
    ]);
  });

  it('formatting around inline code next to a link', () => {
    const content = '**`[[X]]` [[Y]]** _`code`_[[Z]]';
    expect(links(content)).toEqual([
      link(content, '[[Y]]', { target: 'Y' }),
      link(content, '[[Z]]', { target: 'Z' }),
    ]);
  });

  it('targets and labels containing "*", "_", "~", "=" and "%"', () => {
    const content = '[[a*b*|l_x_]] [[~~s~~]] [[==h==#=x=]] [[50%|p%%]]';
    expect(links(content)).toEqual([
      link(content, '[[a*b*|l_x_]]', { target: 'a*b*', label: 'l_x_' }),
      link(content, '[[~~s~~]]', { target: '~~s~~' }),
      link(content, '[[==h==#=x=]]', { target: '==h==', heading: '=x=' }),
      link(content, '[[50%|p%%]]', { target: '50%', label: 'p%%' }),
    ]);
  });

  it('labels with pipes: the first unescaped "|" separates', () => {
    const content = '[[A|b|c]] [[A\\|B|c]]';
    expect(links(content)).toEqual([
      link(content, '[[A|b|c]]', { target: 'A', label: 'b|c' }),
      link(content, '[[A\\|B|c]]', { target: 'A|B', label: 'c' }),
    ]);
  });

  it('[Q-4] links in table cells, excess cells included; inside a cell an escaped pipe in a link is the label separator (D-073 Q-4)', () => {
    const content =
      '| h [[H]] | h2 |\n|---|---|\n| [[A]] | [[B|b]] | [[Excess]] |\n| [[T\\|label]] | `[[K]]` |';
    expect(links(content)).toEqual([
      link(content, '[[H]]', { target: 'H' }),
      link(content, '[[A]]', { target: 'A' }),
      link(content, '[[B|b]]', { target: 'B', label: 'b' }),
      link(content, '[[Excess]]', { target: 'Excess' }),
      link(content, '[[T\\|label]]', { target: 'T', label: 'label' }),
    ]);
  });

  it('[Q-4] outside a table the same escaped pipe stays part of the target', () => {
    const content = '[[T\\|label]] and [[Graph\\|graph]]';
    expect(links(content)).toEqual([
      link(content, '[[T\\|label]]', { target: 'T|label' }),
      link(content, '[[Graph\\|graph]]', { target: 'Graph|graph' }),
    ]);
  });

  it('links in task items and nested lists', () => {
    const content = '- [ ] [[T]]\n- [x] done [[U]]\n  - b [[B]]\n    1. c [[C]]';
    expect(links(content)).toEqual([
      link(content, '[[T]]', { target: 'T' }),
      link(content, '[[U]]', { target: 'U' }),
      link(content, '[[B]]', { target: 'B' }),
      link(content, '[[C]]', { target: 'C' }),
    ]);
  });

  it('[Q-3] links in callout titles and bodies (title moves out of the paragraph, occurrences stay)', () => {
    const content = '> [!note]- Title [[A]]\n> body [[B]]\n> > [!tip] [[C]]';
    expect(links(content)).toEqual([
      link(content, '[[A]]', { target: 'A' }),
      link(content, '[[B]]', { target: 'B' }),
      link(content, '[[C]]', { target: 'C' }),
    ]);
  });

  it('wiki-like text in code and HTML gives no occurrence', () => {
    const content =
      '`[[X]]` <span title="[[Y]]">t</span>\n\n```\n[[F]]\n```\n\n<div>\n[[H]]\n</div>';
    expect(links(content)).toEqual([]);
  });

  it('[Q-1] a closed inline or block comment yields no occurrence; links around it stay (D-073 Q-1, MD-03 replaces the pre-track expectation)', () => {
    const content = 'a %% [[C]] %% b\n\n%%\n[[D]]\n%%';
    expect(links(content)).toEqual([]);
    const around = '[[A]] %% [[C]] %% [[B]]\n\n%%\n[[D]]\n%% [[E]]';
    expect(links(around)).toEqual([
      link(around, '[[A]]', { target: 'A' }),
      link(around, '[[B]]', { target: 'B' }),
      link(around, '[[E]]', { target: 'E' }),
    ]);
  });

  it('an unclosed comment is text and keeps its link (Q-1b: unchanged)', () => {
    const content = 'a %% [[U]]\n\n%%\n[[V]]';
    expect(links(content)).toEqual([
      link(content, '[[U]]', { target: 'U' }),
      link(content, '[[V]]', { target: 'V' }),
    ]);
  });

  it('several identical occurrences in one note keep their own spans and order', () => {
    const content = '[[A]] [[A]]\n- [[A]]\n> [[A]]';
    expect(links(content)).toEqual([
      link(content, '[[A]]', { target: 'A' }),
      link(content, '[[A]]', { target: 'A', from: 6 }),
      link(content, '[[A]]', { target: 'A', from: 12 }),
      link(content, '[[A]]', { target: 'A', from: 22 }),
    ]);
  });

  it('a link after emoji, combining characters, tabs or escaped punctuation', () => {
    const content = '😀[[A]] é[[B]]\t[[C]] \\*[[D]] \\[[E]]';
    expect(links(content)).toEqual([
      link(content, '[[A]]', { target: 'A' }),
      link(content, '[[B]]', { target: 'B' }),
      link(content, '[[C]]', { target: 'C' }),
      link(content, '[[D]]', { target: 'D' }),
    ]);
    expect(links(content)[0]?.span).toEqual({ start: 2, end: 7 });
  });

  it('malformed formatting around a valid link', () => {
    const content = '**[[A]]* __[[B]] ~[[C]]~~ ==[[D]]=';
    expect(links(content)).toEqual([
      link(content, '[[A]]', { target: 'A' }),
      link(content, '[[B]]', { target: 'B' }),
      link(content, '[[C]]', { target: 'C' }),
      link(content, '[[D]]', { target: 'D' }),
    ]);
  });

  it('a malformed link inside valid formatting', () => {
    const content = '**[[A]** *[[B]]]* _[[C[x]]_ ==[[ ]==';
    expect(links(content)).toEqual([link(content, '[[B]]', { target: 'B' })]);
  });

  it('crossing formatting keeps the link text literal: **Read [[Graph** Theory]]', () => {
    const content = '**Read [[Graph** Theory]]';
    expect(links(content)).toEqual([
      link(content, '[[Graph** Theory]]', { target: 'Graph** Theory' }),
    ]);
  });

  it('[[Note]](x) is a Markdown link with text [Note]; ![[Note]] is "!" plus a wiki link (Q-7)', () => {
    const content = '[[Note]](x) ![[Embed]]';
    expect(links(content)).toEqual([link(content, '[[Embed]]', { target: 'Embed' })]);
  });
});

describe('wiki-link compatibility fixtures — renameNote rewrites only the target', () => {
  function file(relativePath: string, content: string): ScannedFile {
    return { relativePath, fileName: relativePath, content };
  }

  function rename(content: string): string {
    const files = [file('T.md', 't'), file('B.md', content)];
    const plan = new NoteRename({
      notes: files.map(parseNote),
      renamed: files[0] as ScannedFile,
      sources: [files[1] as ScannedFile],
      to: 'U.md',
      parse: parseNote,
    }).plan();
    return (plan.files[1] as ScannedFile).content;
  }

  it('keeps heading, label and surrounding formatting byte-identical', () => {
    expect(rename('**[[T#h|label]]** and [[T]]')).toBe('**[[U#h|label]]** and [[U]]');
  });

  it('[Q-4] rewrites only "T" of [[T\\|label]] in a cell and keeps "\\|label" byte-identical', () => {
    const content = '| a |\n|---|\n| [[T\\|label]] |\n| [[T|x]] |';
    expect(rename(content)).toBe('| a |\n|---|\n| [[U\\|label]] |\n| [[U|x]] |');
  });
});
