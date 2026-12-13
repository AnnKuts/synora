import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { scaled } from '../support/timeouts.js';

const execFileAsync = promisify(execFile);
const require = createRequire(import.meta.url);
const repository = join(import.meta.dirname, '..', '..');
const outDir = join(repository, 'node_modules', '.synora-cli-test');
let vault: string;

async function cli(...args: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
  try {
    const { stdout, stderr } = await execFileAsync(process.execPath, [
      join(outDir, 'cli.js'),
      ...args,
    ]);
    return { code: 0, stdout, stderr };
  } catch (error) {
    const failed = error as { code: number; stdout: string; stderr: string };
    return { code: failed.code, stdout: failed.stdout, stderr: failed.stderr };
  }
}

beforeAll(async () => {
  await rm(outDir, { recursive: true, force: true });
  await execFileAsync(process.execPath, [
    require.resolve('typescript/bin/tsc'),
    '-p',
    join(repository, 'tsconfig.build.json'),
    '--outDir',
    outDir,
    '--declaration',
    'false',
    '--declarationMap',
    'false',
    '--sourceMap',
    'false',
  ]);
  vault = await mkdtemp(join(tmpdir(), 'synora compiled '));
  await mkdir(join(vault, 'sub'), { recursive: true });
  await writeFile(join(vault, 'A.md'), '[[sub/B]] and [[Missing]]');
  await writeFile(join(vault, 'sub', 'B.md'), 'end');
}, scaled(120_000));

afterAll(async () => {
  await rm(outDir, { recursive: true, force: true });
  await rm(vault, { recursive: true, force: true });
});

describe('compiled synora executable (tsc output run with node)', () => {
  it('keeps the shebang so the bin entry can run directly', async () => {
    expect((await readFile(join(outDir, 'cli.js'), 'utf8')).split('\n')[0]).toBe(
      '#!/usr/bin/env node',
    );
  });

  it('builds a real directory and prints the summary on stdout with exit code 0', async () => {
    expect(await cli('build', vault)).toEqual({
      code: 0,
      stdout: 'Notes: 2\nEdges: 1\nLinks: 2\nProblem links: 1\nDiagnostics: 0\n',
      stderr: '',
    });
  });

  it('prints errors on stderr with exit code 1 for a missing directory and 2 for a usage error', async () => {
    const missing = join(vault, 'missing');

    expect(await cli('edges', missing)).toEqual({
      code: 1,
      stdout: '',
      stderr: `Error: cannot read directory ${missing} (not-found)\n`,
    });
    expect((await cli('bogus', vault)).code).toBe(2);
  });
});
