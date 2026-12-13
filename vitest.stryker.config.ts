import { defineConfig, mergeConfig } from 'vitest/config';
import base from './vitest.config.js';

export default mergeConfig(
  base,
  defineConfig({
    test: {
      testTimeout: 60_000,
      env: { SYNORA_TIMEOUT_FACTOR: '10' },
      typecheck: { enabled: false },
    },
  }),
);
