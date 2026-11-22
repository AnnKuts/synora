import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    typecheck: {
      enabled: true,
      include: ['tests/**/*.test-d.ts'],
      tsconfig: './tsconfig.json',
    },
    coverage: {
      provider: 'v8',
      include: [
        'src/graph/**/*.ts',
        'src/markdown/**/*.ts',
        'src/scanner/**/*.ts',
        'src/knowledge/**/*.ts',
        'src/resolver/**/*.ts',
        'src/engine/**/*.ts',
        'src/cli/**/*.ts',
      ],
      reporter: ['text', 'json-summary'],
      reportsDirectory: 'coverage',
    },
  },
});
