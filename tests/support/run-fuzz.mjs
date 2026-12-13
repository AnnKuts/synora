import { spawnSync } from 'node:child_process';

const seed = process.env.SYNORA_FUZZ_SEED ?? String(Date.now() % 2 ** 31);
console.log(`SYNORA_FUZZ_SEED=${seed} (repeat with: SYNORA_FUZZ_SEED=${seed} npm run test:fuzz)`);
const result = spawnSync(
  'npx',
  ['vitest', 'run', '--testTimeout=600000', ...process.argv.slice(2)],
  {
    stdio: 'inherit',
    env: { ...process.env, SYNORA_FUZZ: '1', SYNORA_FUZZ_SEED: seed },
    shell: process.platform === 'win32',
  },
);
process.exit(result.status ?? 1);
