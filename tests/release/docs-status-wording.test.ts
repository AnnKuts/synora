import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(import.meta.dirname, '..', '..');

const phrases: { name: string; pattern: RegExp }[] = [
  { name: 'latest published build', pattern: /\blatest published build/giu },
  { name: 'published builds', pattern: /\bpublished (?:[\p{L}-]+ ){0,2}builds\b/giu },
  { name: 'require(s) `dev`', pattern: /\brequires? `dev`/giu },
  { name: 'planned', pattern: /\bplanned\b/giu },
  { name: 'not yet published', pattern: /\bnot yet published\b/giu },
  { name: 'not published', pattern: /\bnot published\b/giu },
  { name: 'will be published', pattern: /\bwill be published\b/giu },
  { name: 'once it is', pattern: /\bonce it is\b/giu },
  { name: 'Draft, not released', pattern: /\bdraft, not released\b/giu },
];

const allowlist: { file: string; phrase: string; context: string }[] = [
  {
    file: 'docs/product/roadmap.md',
    phrase: 'planned',
    context: '## Planned and in progress',
  },
];

function collectMarkdown(directory: string, files: string[]): void {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    const name = relative(root, path).split(sep).join('/');
    if (entry.isDirectory()) {
      if (name !== 'docs/testing') {
        collectMarkdown(path, files);
      }
    } else if (entry.isFile() && entry.name.endsWith('.md')) {
      files.push(name);
    }
  }
}

function scannedFiles(): string[] {
  const files = ['README.md'];
  collectMarkdown(join(root, 'docs'), files);
  return files.sort();
}

function findings(file: string, text: string): string[] {
  const flat = text.replace(/\s+/gu, ' ');
  const result: string[] = [];
  for (const { name, pattern } of phrases) {
    for (const match of flat.matchAll(pattern)) {
      const start = Math.max(0, match.index - 40);
      const context = flat.slice(start, match.index + match[0].length + 40);
      const allowed = allowlist.some(
        (entry) => entry.file === file && entry.phrase === name && context.includes(entry.context),
      );
      if (!allowed) {
        result.push(`${file}: «${name}» in «…${context}…»`);
      }
    }
  }
  return result;
}

describe('documentation status wording', () => {
  it('scans README.md, docs/** and docs/releases/** but not docs/testing/**', () => {
    const files = scannedFiles();
    expect(files).toContain('README.md');
    expect(files).toContain('docs/releases/v0.2.0-beta.md');
    expect(files).toContain('docs/product/overview.md');
    expect(files).toContain('docs/desktop-packaging.md');
    expect(files.filter((file) => file.startsWith('docs/testing/'))).toEqual([]);
  });

  it('contains no temporary release or branch status phrase outside the allowlist', () => {
    const found = scannedFiles().flatMap((file) =>
      findings(file, readFileSync(join(root, file), 'utf8')),
    );
    expect(found).toEqual([]);
  });

  it('keeps every allowlist entry in use', () => {
    for (const entry of allowlist) {
      const flat = readFileSync(join(root, entry.file), 'utf8').replace(/\s+/gu, ' ');
      expect(flat).toContain(entry.context);
    }
  });

  it('detects the phrases across line breaks and indentation', () => {
    expect(
      findings(
        'docs/example.md',
        '(the\n   latest published build is v0.1.1-beta)\nNote duplication require `dev`.\n> Draft, not released\nBoth published macOS\nbuilds include it.',
      ),
    ).toHaveLength(4);
    expect(findings('docs/product/roadmap.md', '## Planned and in progress\n')).toEqual([]);
    expect(findings('docs/product/overview.md', '## Planned and in progress\n')).toHaveLength(1);
  });
});
