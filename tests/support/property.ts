const fuzz = process.env['SYNORA_FUZZ'] === '1';
const fuzzSeed = Number(process.env['SYNORA_FUZZ_SEED']);
const fuzzFactor = Number(process.env['SYNORA_FUZZ_FACTOR'] ?? '10');

export function runs(seed: number, numRuns: number): { seed: number; numRuns: number } {
  if (!fuzz) {
    return { seed, numRuns };
  }
  if (!Number.isSafeInteger(fuzzSeed)) {
    throw new Error('SYNORA_FUZZ_SEED must be an integer; start fuzzing with "npm run test:fuzz"');
  }
  return { seed: (fuzzSeed + seed) % 2 ** 31, numRuns: numRuns * fuzzFactor };
}
