import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { PassThrough } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { EXIT_OK, EXIT_UNAVAILABLE, runCli } from '../../src/cli/cli.js';

const loaded = vi.hoisted(() => ({ download: 0, prompt: 0 }));

vi.mock('../../src/cli/desktop/download.js', async (importOriginal) => {
  loaded.download += 1;
  return importOriginal();
});

vi.mock('../../src/cli/desktop/prompt.js', async (importOriginal) => {
  loaded.prompt += 1;
  return importOriginal();
});

const SOURCE = join(import.meta.dirname, '..', '..', 'src');

let parent: string;
let vault: string;

beforeAll(async () => {
  parent = await mkdtemp(join(tmpdir(), 'synora-download-isolation-'));
  vault = join(parent, 'vault');
  await mkdir(vault);
  await writeFile(join(vault, 'A.md'), 'To [[B]].');
  await writeFile(join(vault, 'B.md'), 'Back to [[A]].');
});

afterAll(async () => {
  await rm(parent, { recursive: true, force: true });
});

const missingDesktop = (env: NodeJS.ProcessEnv) => ({
  env,
  platform: 'darwin',
  arch: 'arm64',
  homedir: '/Users/me',
  devMainScript: '/repo/dist/viewer/electron/main.cjs',
  inspect: () => null,
  run: () => ({ status: 1, stdout: '' }),
});

const tty = { stdin: { isTTY: true }, stdout: { isTTY: true }, stderr: { isTTY: true } };

function sourceFiles(directory: string): Promise<string[]> {
  return readdir(directory, { withFileTypes: true }).then(async (entries) =>
    (
      await Promise.all(
        entries.map((entry) => {
          const path = join(directory, entry.name);
          return entry.isDirectory()
            ? sourceFiles(path)
            : Promise.resolve(entry.name.endsWith('.ts') ? [path] : []);
        }),
      )
    ).flat(),
  );
}

describe('the download module is loaded only on the unavailable, interactive path (AC-23.2, NFR-17)', () => {
  it('is not loaded by analysis commands, help, or a non-interactive unavailable Desktop', async () => {
    const output = { out: () => undefined, error: () => undefined };
    for (const args of [
      ['build', vault],
      ['notes', vault],
      ['edges', vault],
      ['links', vault],
      ['problems', vault],
      ['path', vault, 'A.md', 'B.md'],
      ['isolated', vault],
      ['components', vault],
      ['cycles', vault],
    ]) {
      expect(await runCli(args, output)).toBe(EXIT_OK);
    }
    expect(await runCli(['--help'], output)).toBe(EXIT_OK);
    for (const env of [{ CI: '1' }, { SYNORA_NO_DOWNLOAD: '1' }]) {
      expect(
        await runCli(['open', vault], output, { desktop: missingDesktop(env), terminal: tty }),
      ).toBe(EXIT_UNAVAILABLE);
    }
    expect(
      await runCli(['open', vault], output, {
        desktop: missingDesktop({}),
        terminal: { ...tty, stdout: { isTTY: false } },
      }),
    ).toBe(EXIT_UNAVAILABLE);
    expect(loaded).toEqual({ download: 0, prompt: 0 });
  });

  it('is loaded once the interactive offer starts (control for the check above)', async () => {
    const stdin = new PassThrough();
    stdin.end();
    const code = await runCli(
      ['open', vault],
      { out: () => undefined, error: () => undefined },
      {
        desktop: missingDesktop({}),
        terminal: tty,
        download: {
          fetch: async () => new Response('{}', { status: 404 }),
          stdin,
          stderr: Object.assign(new PassThrough(), { isTTY: false }),
          onInterrupt: () => () => undefined,
        },
      },
    );
    expect(code).toBe(EXIT_UNAVAILABLE);
    expect(loaded).toEqual({ download: 1, prompt: 1 });
  });

  it('is referenced from src only through import() in cli.ts and type-only imports', async () => {
    const files = await sourceFiles(SOURCE);
    const references: string[] = [];
    for (const path of files) {
      const text = await readFile(path, 'utf8');
      const file = relative(SOURCE, path).split('\\').join('/');
      for (const match of text.matchAll(
        /^.*['"][./]*(?:desktop\/)?(download|prompt)\.js['"].*$/gm,
      )) {
        references.push(`${file}: ${match[0].trim()}`);
      }
    }
    expect(references.sort()).toEqual([
      "cli/cli.ts: const { offerDownload } = await import('./desktop/download.js');",
      "cli/cli.ts: import type { DownloadDependencies, DownloadOffer } from './desktop/download.js';",
      "cli/desktop/download.ts: import { type Answer, askYesNo } from './prompt.js';",
    ]);
  });
});
