const fuzz = process.env['SYNORA_FUZZ'] === '1';
const fuzzSeed = process.env['SYNORA_FUZZ_SEED'];
const fuzzFactor = Number(process.env['SYNORA_FUZZ_FACTOR'] ?? '10');

export function runs(seed: number, numRuns: number): { seed: number; numRuns: number } {
  if (!fuzz) {
    return { seed, numRuns };
  }
  return {
    seed: fuzzSeed === undefined ? (Date.now() + seed) % 2 ** 31 : Number(fuzzSeed),
    numRuns: numRuns * fuzzFactor,
  };
}
