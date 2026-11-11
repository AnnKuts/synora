import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parseNote } from '../../src/knowledge/knowledge-parser.js';
import { scanMarkdownFiles } from '../../src/scanner/markdown-scanner.js';

const GRAPH_THEORY = [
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
].join('\n');

const ALGORITHMS = [
  '# Algorithms',
  '',
  '- See [[Graph Theory#Paths]]',
  '- Again [[Graphs]]',
  '',
  '```',
  '[[Fenced]]',
  '```',
  '',
].join('\r\n');

const INVALID = '---\ntitle: [oops\n---\nStill links to [[Graph Theory]] and [[Graph Theory]].';

let root: string;

function occurrence(
  source: string,
  content: string,
  raw: string,
  parts: { target: string; heading?: string; label?: string },
  from = 0,
) {
  const start = content.indexOf(raw, from);
  return {
    source,
    raw,
    target: parts.target,
    heading: parts.heading ?? null,
    label: parts.label ?? null,
    span: { start, end: start + raw.length },
  };
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'synora-knowledge-'));
  const files: Record<string, string> = {
    'Graph Theory.md': GRAPH_THEORY,
    'CS/Algorithms.md': ALGORITHMS,
    'broken/Invalid.md': INVALID,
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
  it('AC-01.1 … AC-01.3, AC-02.1 … AC-02.4, AC-02.6: builds complete note models from a real directory', async () => {
    const files = await scanMarkdownFiles(root);

    const notes = files.map(parseNote);

    expect(notes).toEqual([
      {
        relativePath: 'CS/Algorithms.md',
        fileName: 'Algorithms.md',
        title: 'Algorithms',
        aliases: [],
        tags: [],
        wikiLinks: [
          occurrence('CS/Algorithms.md', ALGORITHMS, '[[Graph Theory#Paths]]', {
            target: 'Graph Theory',
            heading: 'Paths',
          }),
          occurrence('CS/Algorithms.md', ALGORITHMS, '[[Graphs]]', { target: 'Graphs' }),
        ],
        diagnostics: [],
      },
      {
        relativePath: 'Graph Theory.md',
        fileName: 'Graph Theory.md',
        title: 'Graph Theory',
        aliases: ['Graphs', 'Теорія графів'],
        tags: ['mathematics'],
        wikiLinks: [
          occurrence('Graph Theory.md', GRAPH_THEORY, '[[CS/Algorithms|algorithms]]', {
            target: 'CS/Algorithms',
            label: 'algorithms',
          }),
          occurrence('Graph Theory.md', GRAPH_THEORY, '[[Missing Note]]', {
            target: 'Missing Note',
          }),
        ],
        diagnostics: [],
      },
      {
        relativePath: 'broken/Invalid.md',
        fileName: 'Invalid.md',
        title: 'Invalid',
        aliases: [],
        tags: [],
        wikiLinks: [
          occurrence('broken/Invalid.md', INVALID, '[[Graph Theory]]', { target: 'Graph Theory' }),
          occurrence(
            'broken/Invalid.md',
            INVALID,
            '[[Graph Theory]]',
            { target: 'Graph Theory' },
            40,
          ),
        ],
        diagnostics: [
          { kind: 'yaml-syntax-error', message: expect.any(String), span: expect.any(Object) },
        ],
      },
    ]);
  });

  it('AC-02.4: a malformed note does not stop the other notes from being parsed, and its error lies inside its YAML block', async () => {
    const files = await scanMarkdownFiles(root);

    const invalid = parseNote(
      files.find((file) => file.relativePath === 'broken/Invalid.md') as (typeof files)[number],
    );
    const others = files.filter((file) => file.relativePath !== 'broken/Invalid.md').map(parseNote);

    const yamlBlock = { start: INVALID.indexOf('title'), end: INVALID.indexOf('---', 3) };
    expect(invalid.diagnostics).toHaveLength(1);
    const [diagnostic] = invalid.diagnostics;
    expect(diagnostic?.kind).toBe('yaml-syntax-error');
    expect(diagnostic?.message).toMatch(/\S/);
    expect(yamlBlock.start).toBeLessThanOrEqual(diagnostic?.span.start as number);
    expect(diagnostic?.span.start).toBeLessThanOrEqual(diagnostic?.span.end as number);
    expect(diagnostic?.span.end).toBeLessThanOrEqual(yamlBlock.end);
    expect(others.map((note) => [note.relativePath, note.diagnostics])).toEqual([
      ['CS/Algorithms.md', []],
      ['Graph Theory.md', []],
    ]);
  });
});
