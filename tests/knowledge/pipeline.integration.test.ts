import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parseNote } from '../../src/knowledge/knowledge-parser.js';
import { scanMarkdownFiles } from '../../src/scanner/markdown-scanner.js';

let root: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'synora-knowledge-'));
  const files: Record<string, string> = {
    'Graph Theory.md': [
      '---',
      'title: Graph Theory',
      'aliases:',
      '  - Graphs',
      '  - Теорія графів',
      'tags:',
      '  - mathematics',
      '---',
      '# Graphs',
      '',
      'Related: [[CS/Algorithms|algorithms]] and [[Missing Note]].',
      '',
      '`[[Not a link]]`',
    ].join('\n'),
    'CS/Algorithms.md': [
      '# Algorithms',
      '',
      '- See [[Graph Theory#Paths]]',
      '- Again [[Graphs]]',
      '',
      '```',
      '[[Fenced]]',
      '```',
      '',
    ].join('\r\n'),
    'broken/Invalid.md':
      '---\ntitle: [oops\n---\nStill links to [[Graph Theory]] and [[Graph Theory]].',
    'notes.txt': '[[Ignored]]',
  };
  for (const [relativePath, content] of Object.entries(files)) {
    await mkdir(join(root, relativePath, '..'), { recursive: true });
    await writeFile(join(root, relativePath), content);
  }
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('Scanner → Knowledge Syntax Parser → Markdown Parser (real files)', () => {
  it('AC-01.1 … AC-01.3, AC-02.1 … AC-02.4, AC-02.6: builds note models with metadata, diagnostics and every wiki-link occurrence', async () => {
    const files = await scanMarkdownFiles(root);

    const notes = files.map(parseNote);

    expect(
      notes.map((note) => ({
        relativePath: note.relativePath,
        title: note.title,
        aliases: note.aliases,
        tags: note.tags,
        links: note.wikiLinks.map((link) => [link.source, link.target, link.heading, link.label]),
        diagnostics: note.diagnostics.map((diagnostic) => diagnostic.kind),
      })),
    ).toEqual([
      {
        relativePath: 'CS/Algorithms.md',
        title: 'Algorithms',
        aliases: [],
        tags: [],
        links: [
          ['CS/Algorithms.md', 'Graph Theory', 'Paths', null],
          ['CS/Algorithms.md', 'Graphs', null, null],
        ],
        diagnostics: [],
      },
      {
        relativePath: 'Graph Theory.md',
        title: 'Graph Theory',
        aliases: ['Graphs', 'Теорія графів'],
        tags: ['mathematics'],
        links: [
          ['Graph Theory.md', 'CS/Algorithms', null, 'algorithms'],
          ['Graph Theory.md', 'Missing Note', null, null],
        ],
        diagnostics: [],
      },
      {
        relativePath: 'broken/Invalid.md',
        title: 'Invalid',
        aliases: [],
        tags: [],
        links: [
          ['broken/Invalid.md', 'Graph Theory', null, null],
          ['broken/Invalid.md', 'Graph Theory', null, null],
        ],
        diagnostics: ['yaml-syntax-error'],
      },
    ]);
  });

  it('reports spans that locate each occurrence in the scanned file content', async () => {
    const files = await scanMarkdownFiles(root);

    for (const file of files) {
      for (const link of parseNote(file).wikiLinks) {
        expect(file.content.slice(link.span.start, link.span.end)).toBe(link.raw);
      }
    }
  });
});
