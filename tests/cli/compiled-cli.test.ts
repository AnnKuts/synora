import { execFile, spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { scaled } from '../support/timeouts.js';

const execFileAsync = promisify(execFile);
const require = createRequire(import.meta.url);
const repository = join(import.meta.dirname, '..', '..');
const outDir = join(repository, 'node_modules', '.synora-cli-test');
const LINK_COUNT = 30_000;
let vault: string;
let large: string;
let preload: string;

interface Finished {
  code: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
}

function spawnCli(
  args: string[],
  closeStdout: 'at-spawn' | 'after-first-chunk' | 'never',
  inject: Record<string, string> = {},
): Promise<Finished> {
  const importArgs =
    Object.keys(inject).length === 0 ? [] : ['--import', pathToFileURL(preload).href];
  const child = spawn(process.execPath, [...importArgs, join(outDir, 'cli.js'), ...args], {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, ...inject },
  });
  let stdout = '';
  let stderr = '';
  child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
    stderr += chunk;
  });
  if (closeStdout === 'at-spawn') {
    child.stdout.destroy();
  } else {
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
      stdout += chunk;
      if (closeStdout === 'after-first-chunk') {
        child.stdout.destroy();
      }
    });
  }
  return new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', (code, signal) => resolve({ code, signal, stdout, stderr }));
  });
}

function missingLine(index: number): string {
  return `[unresolved] Big.md  [[Missing ${String(index).padStart(5, '0')}]]`;
}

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
  large = await mkdtemp(join(tmpdir(), 'synora compiled large '));
  await writeFile(
    join(large, 'Big.md'),
    Array.from(
      { length: LINK_COUNT },
      (_, index) => `[[Missing ${String(index).padStart(5, '0')}]]`,
    ).join('\n'),
  );
  preload = join(large, 'inject-stream-error.mjs');
  await writeFile(
    preload,
    [
      "const stream = process.env.SYNORA_TEST_STREAM === 'stderr' ? process.stderr : process.stdout;",
      'const code = process.env.SYNORA_TEST_STREAM_ERROR;',
      'stream.write = () => {',
      "  stream.destroy(Object.assign(new Error(`write ${code}`), { code, syscall: 'write' }));",
      '  return false;',
      '};',
      '',
    ].join('\n'),
  );
}, scaled(120_000));

afterAll(async () => {
  await rm(outDir, { recursive: true, force: true });
  await rm(vault, { recursive: true, force: true });
  await rm(large, { recursive: true, force: true });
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

describe('compiled synora executable with stdout closed by the consumer', () => {
  it(
    'produces more output than a pipe can hold, so the consumer closing early forces EPIPE',
    async () => {
      const full = await spawnCli(['links', large], 'never');

      expect(full.code).toBe(0);
      expect(full.stderr).toBe('');
      expect(full.stdout.length).toBeGreaterThan(1_000_000);
      expect(full.stdout.split('\n').slice(0, 2)).toEqual([missingLine(0), missingLine(1)]);
    },
    scaled(60_000),
  );

  it(
    'ends quietly with exit 0 when the reader closes after the first chunk',
    async () => {
      const result = await spawnCli(['links', large], 'after-first-chunk');

      expect(result).toMatchObject({ code: 0, signal: null, stderr: '' });
      expect(result.stdout.startsWith(`${missingLine(0)}\n`)).toBe(true);
    },
    scaled(60_000),
  );

  it(
    'ends quietly with exit 0 when the reader is gone before the first write',
    async () => {
      expect(await spawnCli(['build', vault], 'at-spawn')).toMatchObject({
        code: 0,
        signal: null,
        stderr: '',
      });
    },
    scaled(60_000),
  );

  it(
    'keeps the exit code and message of a filesystem error when stdout is closed',
    async () => {
      const missing = join(vault, 'missing');

      expect(await spawnCli(['notes', missing], 'at-spawn')).toMatchObject({
        code: 1,
        stderr: `Error: cannot read directory ${missing} (not-found)\n`,
      });
    },
    scaled(60_000),
  );

  it.each(['EPIPE', 'ENOTCONN'])(
    'treats an injected %s on stdout like a closed reader',
    async (code) => {
      expect(
        await spawnCli(['build', vault], 'never', { SYNORA_TEST_STREAM_ERROR: code }),
      ).toMatchObject({ code: 0, stdout: '', stderr: '' });
    },
    scaled(60_000),
  );

  it.each(['EIO', 'ENOSPC'])(
    'still reports a %s write error on stdout with exit 1',
    async (code) => {
      const result = await spawnCli(['build', vault], 'never', { SYNORA_TEST_STREAM_ERROR: code });

      expect(result.code).toBe(1);
      expect(result.stdout).toBe('');
      expect(result.stderr).toContain(`Error: write ${code}`);
      expect(result.stderr).toContain(`code: '${code}'`);
    },
    scaled(60_000),
  );

  it(
    'still reports an EPIPE on stderr with exit 1',
    async () => {
      const result = await spawnCli(['notes', join(vault, 'missing')], 'never', {
        SYNORA_TEST_STREAM: 'stderr',
        SYNORA_TEST_STREAM_ERROR: 'EPIPE',
      });

      expect(result.code).toBe(1);
      expect(result.stderr).toContain('Error: write EPIPE');
      expect(result.stderr).toContain("code: 'EPIPE'");
    },
    scaled(60_000),
  );

  it.each([
    ['links', () => large, missingLine(0)],
    ['build', () => vault, 'Notes: 2'],
  ])(
    'exits 0 without a stack trace in a shell pipeline "synora %s | head -1"',
    async (command, directory, first) => {
      const errors = join(large, `${command}.stderr`);
      const { stdout } = await execFileAsync('bash', [
        '-c',
        '"$0" "$1" "$2" "$3" 2>"$4" | head -1; echo "${PIPESTATUS[0]}"',
        process.execPath,
        join(outDir, 'cli.js'),
        command,
        directory(),
        errors,
      ]);

      expect(stdout).toBe(`${first}\n0\n`);
      expect(await readFile(errors, 'utf8')).toBe('');
    },
    scaled(60_000),
  );
});
