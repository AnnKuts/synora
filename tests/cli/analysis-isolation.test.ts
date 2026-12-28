import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { EXIT_OK, runCli } from '../../src/cli/cli.js';

const childProcess = vi.hoisted(() => {
  const refuse = (name: string) =>
    vi.fn(() => {
      throw new Error(`child_process.${name} must not be used`);
    });
  return {
    spawn: refuse('spawn'),
    spawnSync: refuse('spawnSync'),
    exec: refuse('exec'),
    execSync: refuse('execSync'),
    execFile: refuse('execFile'),
    execFileSync: refuse('execFileSync'),
    fork: refuse('fork'),
  };
});

vi.mock('node:child_process', () => ({ ...childProcess, default: childProcess }));

let parent: string;
let vault: string;

beforeAll(async () => {
  parent = await mkdtemp(join(tmpdir(), 'synora-isolation-'));
  vault = join(parent, 'vault é');
  await mkdir(vault);
  await writeFile(join(vault, 'A.md'), 'To [[B]] and [[Missing]].');
  await writeFile(join(vault, 'B.md'), 'Back to [[A]].');
  await writeFile(join(vault, 'Alone.md'), '');
});

afterAll(async () => {
  await rm(parent, { recursive: true, force: true });
});

describe('analysis commands without network or processes (AC-23.2)', () => {
  it.each([
    [['build'], 'Notes: 3'],
    [['notes'], 'A.md  title: A  aliases: -  tags: -'],
    [['edges'], 'A.md -> B.md'],
    [['links'], '[resolved] A.md  [[B]] -> B.md'],
    [['problems'], '[unresolved] A.md  [[Missing]]'],
    [['path', 'A.md', 'B.md'], 'A.md -> B.md'],
    [['isolated'], 'Alone.md'],
    [['components'], '1: A.md, B.md'],
    [['cycles'], 'Cycle: A.md -> B.md -> A.md'],
  ])('%j succeeds with throwing fetch and spawn stubs', async ([name, ...rest], line) => {
    const fetch = vi.fn(() => {
      throw new Error('fetch must not be used');
    });
    vi.stubGlobal('fetch', fetch);
    const throwing = () => {
      throw new Error('desktop boundary must not be used');
    };
    const out: string[] = [];
    const error: string[] = [];
    try {
      const code = await runCli(
        [name as string, vault, ...rest],
        { out: (value) => out.push(value), error: (value) => error.push(value) },
        { desktop: { spawn: throwing, run: throwing, inspect: throwing, wait: throwing } },
      );
      expect([code, error]).toEqual([EXIT_OK, []]);
      expect(out).toContain(line);
    } finally {
      vi.unstubAllGlobals();
    }
    expect(fetch).not.toHaveBeenCalled();
    for (const stub of Object.values(childProcess)) {
      expect(stub).not.toHaveBeenCalled();
    }
  });
});
