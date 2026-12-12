import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { rolldown } from 'rolldown';

export interface IsolatedParse {
  input: string;
  wikiLinks: string[];
  milliseconds: number;
}

export type IsolatedOutcome =
  | { kind: 'finished'; results: IsolatedParse[]; elapsed: number }
  | {
      kind: 'killed';
      signal: string | null;
      status: number | null;
      stderr: string;
      elapsed: number;
    };

const ENTRY = resolve(
  import.meta.dirname,
  '..',
  '..',
  '..',
  'src',
  'knowledge',
  'knowledge-parser.ts',
);

const RUNNER = `
import { parseNote } from './parser.mjs';
let raw = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => { raw += chunk; });
process.stdin.on('end', () => {
  const results = JSON.parse(raw).map((input) => {
    const started = performance.now();
    const note = parseNote({ relativePath: 'Note.md', fileName: 'Note.md', content: input });
    return {
      input,
      wikiLinks: note.wikiLinks.map((link) => link.target),
      milliseconds: performance.now() - started,
    };
  });
  process.stdout.write(JSON.stringify(results));
});
`;

export async function parseInChildProcess(
  inputs: readonly string[],
  deadline: number,
): Promise<IsolatedOutcome> {
  const directory = await mkdtemp(join(tmpdir(), 'synora-isolated-'));
  try {
    const bundle = await rolldown({ input: ENTRY, platform: 'node', logLevel: 'silent' });
    await bundle.write({ file: join(directory, 'parser.mjs'), format: 'esm' });
    await bundle.close();
    await writeFile(join(directory, 'runner.mjs'), RUNNER);
    const started = performance.now();
    const child = spawnSync(process.execPath, [join(directory, 'runner.mjs')], {
      input: JSON.stringify(inputs),
      timeout: deadline,
      killSignal: 'SIGKILL',
      maxBuffer: 64 * 1024 * 1024,
      encoding: 'utf8',
    });
    const elapsed = performance.now() - started;
    if (child.error !== undefined || child.signal !== null || child.status !== 0) {
      return {
        kind: 'killed',
        signal: child.signal,
        status: child.status,
        stderr: child.stderr ?? '',
        elapsed,
      };
    }
    return { kind: 'finished', results: JSON.parse(child.stdout) as IsolatedParse[], elapsed };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
