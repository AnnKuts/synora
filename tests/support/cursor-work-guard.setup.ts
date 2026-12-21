import { afterAll, afterEach, beforeEach, expect } from 'vitest';
import {
  installCursorWorkGuard,
  takeCursorWorkViolations,
  writeCursorWorkStats,
} from './cursor-work-guard.js';

installCursorWorkGuard();

beforeEach(() => {
  takeCursorWorkViolations();
});

afterEach(() => {
  expect(takeCursorWorkViolations(), 'LineCursor work budget (cursor-work-guard)').toEqual([]);
});

const statsFile = process.env['SYNORA_CURSOR_GUARD_STATS'];
if (statsFile !== undefined) {
  afterAll(() => {
    writeCursorWorkStats(statsFile, expect.getState().testPath ?? 'unknown');
  });
}
