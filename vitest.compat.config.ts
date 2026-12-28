import { configDefaults, defineConfig } from 'vitest/config';
import base from './vitest.config.js';

export default defineConfig({
  ...base,
  test: {
    ...base.test,
    include: ['tests/compat/**/*.test.ts'],
    exclude: [...configDefaults.exclude],
    typecheck: { enabled: false },
  },
});
