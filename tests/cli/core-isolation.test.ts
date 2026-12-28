import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const SOURCE = join(import.meta.dirname, '..', '..', 'src');
const CHILD_PROCESS_ALLOWED = new Set(['engine/file-replace.ts']);

const RULES: ReadonlyArray<{ name: string; pattern: RegExp }> = [
  { name: 'electron', pattern: /electron/i },
  { name: 'fetch', pattern: /\bfetch\b/ },
  { name: 'network module', pattern: /['"](?:node:)?(?:https?|http2|net|tls|dgram)['"]/ },
  { name: 'child_process', pattern: /child_process/ },
];

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? sourceFiles(path) : entry.name.endsWith('.ts') ? [path] : [];
  });
}

function violations(file: string, text: string): string[] {
  return RULES.filter(({ name, pattern }) => {
    if (name === 'child_process' && CHILD_PROCESS_ALLOWED.has(file)) return false;
    return pattern.test(text);
  }).map(({ name }) => `${file}: ${name}`);
}

describe('core isolation (NFR-17)', () => {
  const files = sourceFiles(SOURCE)
    .map((path) => relative(SOURCE, path).split('\\').join('/'))
    .filter((file) => !file.startsWith('cli/'));

  it('scans the whole core outside src/cli/', () => {
    expect(files.length).toBeGreaterThanOrEqual(30);
    expect(new Set(files.map((file) => file.split('/')[0]))).toEqual(
      new Set(readdirSync(SOURCE).filter((entry) => entry !== 'cli')),
    );
    expect(files).toEqual(
      expect.arrayContaining(['index.ts', 'engine/file-replace.ts', 'unicode/ucd-reader.ts']),
    );
  });

  it('has no Electron, network or new child_process reference', () => {
    expect(
      files.flatMap((file) => violations(file, readFileSync(join(SOURCE, file), 'utf8'))),
    ).toEqual([]);
  });

  it('allows child_process only in the allow-listed file, which really uses it', () => {
    expect(readFileSync(join(SOURCE, 'engine/file-replace.ts'), 'utf8')).toMatch(
      /from 'node:child_process'/,
    );
  });

  it('detects every forbidden reference', () => {
    expect(
      [
        "import { app } from 'electron';",
        'await fetch(url);',
        "import https from 'node:https';",
        "import { request } from 'http';",
        "await import('node:net');",
        "import { spawn } from 'node:child_process';",
      ].flatMap((text) => violations('graph/x.ts', text)),
    ).toEqual([
      'graph/x.ts: electron',
      'graph/x.ts: fetch',
      'graph/x.ts: network module',
      'graph/x.ts: network module',
      'graph/x.ts: network module',
      'graph/x.ts: child_process',
    ]);
    expect(
      violations('engine/file-replace.ts', "import { execFile } from 'node:child_process';"),
    ).toEqual([]);
  });
});
