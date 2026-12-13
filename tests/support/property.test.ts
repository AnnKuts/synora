import { afterEach, describe, expect, it, vi } from 'vitest';

async function runsWith(env: Record<string, string | undefined>) {
  vi.resetModules();
  for (const [name, value] of Object.entries(env)) {
    vi.stubEnv(name, value);
  }
  return (await import('./property.js')).runs;
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('property run settings', () => {
  it('keeps the fixed seed and run count in regular test runs', async () => {
    const runs = await runsWith({ SYNORA_FUZZ: undefined, SYNORA_FUZZ_SEED: '5' });
    expect(runs(20261212, 300)).toEqual({ seed: 20261212, numRuns: 300 });
  });

  it('derives every property seed from the reported fuzz seed, so a run can be repeated', async () => {
    const runs = await runsWith({
      SYNORA_FUZZ: '1',
      SYNORA_FUZZ_SEED: '1000',
      SYNORA_FUZZ_FACTOR: '3',
    });
    expect(runs(7, 100)).toEqual({ seed: 1007, numRuns: 300 });
    expect(runs(7, 100)).toEqual(runs(7, 100));
  });

  it('refuses to fuzz without a seed instead of choosing one silently', async () => {
    const runs = await runsWith({ SYNORA_FUZZ: '1', SYNORA_FUZZ_SEED: undefined });
    expect(() => runs(7, 100)).toThrow('SYNORA_FUZZ_SEED must be an integer');
  });
});
