import { afterAll, afterEach, beforeEach, expect } from 'vitest';
import {
  installCursorWorkGuard,
  takeCursorWorkViolations,
  writeCursorWorkStats,
} from './cursor-work-guard.js';

installCursorWorkGuard();

const message = 'LineCursor work budget (cursor-work-guard)';

beforeEach(() => {
  expect(takeCursorWorkViolations(), `${message}, before this test`).toEqual([]);
});

afterEach(() => {
  expect(takeCursorWorkViolations(), message).toEqual([]);
});

afterAll(() => {
  expect(takeCursorWorkViolations(), `${message}, outside tests`).toEqual([]);
});

const statsFile = process.env['SYNORA_CURSOR_GUARD_STATS'];
if (statsFile !== undefined) {
  afterAll(() => {
    writeCursorWorkStats(statsFile, expect.getState().testPath ?? 'unknown');
  });
}
