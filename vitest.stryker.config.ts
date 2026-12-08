import { defineConfig, mergeConfig } from 'vitest/config';
import base from './vitest.config.js';

export default mergeConfig(
  base,
  defineConfig({
    test: {
      testTimeout: 60_000,
      typecheck: { enabled: false },
    },
  }),
);
