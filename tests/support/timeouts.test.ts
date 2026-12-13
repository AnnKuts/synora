import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const ROOT = join(import.meta.dirname, '..', '..');

async function scaledWith(value: string | undefined): Promise<(ms: number) => number> {
  vi.resetModules();
  vi.stubEnv('SYNORA_TIMEOUT_FACTOR', value);
  return (await import('./timeouts.js')).scaled;
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('timeouts scale only in the mutation-testing run (D-052)', () => {
  it('keeps every limit as written unless a factor above 1 is set', async () => {
    expect((await scaledWith(undefined))(60_000)).toBe(60_000);
    expect((await scaledWith('1'))(60_000)).toBe(60_000);
    expect((await scaledWith('0.5'))(60_000)).toBe(60_000);
    expect((await scaledWith('fast'))(60_000)).toBe(60_000);
    expect((await scaledWith('10'))(60_000)).toBe(600_000);
  });

  it('sets the factor only in the Stryker configuration, never in the regular one', async () => {
    const regular = await readFile(join(ROOT, 'vitest.config.ts'), 'utf8');
    const mutation = await readFile(join(ROOT, 'vitest.stryker.config.ts'), 'utf8');
    const scripts = JSON.parse(await readFile(join(ROOT, 'package.json'), 'utf8'))
      .scripts as Record<string, string>;

    expect(regular).not.toContain('SYNORA_TIMEOUT_FACTOR');
    expect(Object.values(scripts).some((script) => script.includes('SYNORA_TIMEOUT_FACTOR'))).toBe(
      false,
    );
    expect(mutation).toContain("SYNORA_TIMEOUT_FACTOR: '10'");
  });
});
