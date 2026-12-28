import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { EXIT_FAILURE, runCli } from '../../src/cli/cli.js';
import {
  findDataDirectory,
  UNICODE_VERSION,
  UnicodeDataNotFoundError,
} from '../../src/unicode/ucd-reader.js';

const missing = vi.hoisted(() => ({ active: false }));

vi.mock('../../src/unicode/ucd-reader.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/unicode/ucd-reader.js')>();
  return {
    ...actual,
    loadNormalizationData: (...args: Parameters<typeof actual.loadNormalizationData>) => {
      if (missing.active) {
        actual.findDataDirectory('/package/dist/unicode', () => false);
      }
      return actual.loadNormalizationData(...args);
    },
  };
});

let parent: string;
let vault: string;

beforeAll(async () => {
  parent = await mkdtemp(join(tmpdir(), 'synora-ucd-cli-'));
  vault = join(parent, 'vault');
  await mkdir(vault);
  await writeFile(join(vault, 'Café.md'), 'To [[Café]].');
});

afterAll(async () => {
  await rm(parent, { recursive: true, force: true });
});

describe('missing Unicode data (AC-23.4)', () => {
  it('is reported as a typed error naming the searched location', () => {
    const searched: string[] = [];
    const attempt = () =>
      findDataDirectory('/a/b', (path) => {
        searched.push(path);
        return false;
      });
    expect(attempt).toThrow(UnicodeDataNotFoundError);
    expect(attempt).toThrow(
      `Unicode ${UNICODE_VERSION} data (data/ucd/${UNICODE_VERSION}) not found above /a/b`,
    );
    expect(searched.slice(0, 3)).toEqual([
      `/a/b/data/ucd/${UNICODE_VERSION}/UnicodeData.txt`,
      `/a/data/ucd/${UNICODE_VERSION}/UnicodeData.txt`,
      `/data/ucd/${UNICODE_VERSION}/UnicodeData.txt`,
    ]);
    expect(
      findDataDirectory(
        '/x/y',
        (path) => path === `/x/data/ucd/${UNICODE_VERSION}/UnicodeData.txt`,
      ),
    ).toBe(`/x/data/ucd/${UNICODE_VERSION}`);
  });

  it.each([
    ['build'],
    ['notes'],
    ['edges'],
    ['links'],
    ['problems'],
    ['path', 'Café.md', 'Café.md'],
    ['isolated'],
    ['components'],
    ['cycles'],
  ])('%s prints one error line and exits 1 without a stack trace', async (name, ...rest) => {
    missing.active = true;
    const out: string[] = [];
    const error: string[] = [];
    try {
      const code = await runCli([name, vault, ...rest], {
        out: (line) => out.push(line),
        error: (line) => error.push(line),
      });
      expect({ code, out, error }).toEqual({
        code: EXIT_FAILURE,
        out: [],
        error: [
          `Error: Unicode ${UNICODE_VERSION} data (data/ucd/${UNICODE_VERSION}) not found above /package/dist/unicode`,
        ],
      });
    } finally {
      missing.active = false;
    }
  });

  it('builds again once the data is found', async () => {
    const out: string[] = [];
    expect(await runCli(['build', vault], { out: (line) => out.push(line), error: () => {} })).toBe(
      0,
    );
    expect(out[0]).toBe('Notes: 1');
  });
});
