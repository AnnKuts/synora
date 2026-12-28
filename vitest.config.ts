import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts', 'tools/graph-viewer/tests/**/*.test.{ts,tsx}'],
    exclude: [...configDefaults.exclude, 'tests/compat/**'],
    maxWorkers: '50%',
    globalSetup: ['tests/support/electron-binary.global-setup.ts'],
    setupFiles: ['tests/support/cursor-work-guard.setup.ts'],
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
        'src/rename/**/*.ts',
        'src/notes/**/*.ts',
        'src/cli/**/*.ts',
        'src/unicode/**/*.ts',
        'tools/graph-viewer/synora-graph.ts',
        'tools/graph-viewer/electron/protocol.ts',
        'tools/graph-viewer/electron/hardening.ts',
        'tools/graph-viewer/src/**/*.{ts,tsx}',
      ],
      reporter: ['text', 'json-summary'],
      reportsDirectory: 'coverage',
    },
  },
});
