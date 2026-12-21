import { appendFileSync } from 'node:fs';
import { LineCursor } from '../../src/markdown/line-cursor.js';

export const CURSOR_CALLS_PER_SOURCE_CHARACTER = 32;
export const CURSOR_CALLS_PER_LINE_CONSTANT = 256;

export class CursorWorkBudgetError extends Error {
  constructor(
    readonly calls: number,
    readonly budget: number,
    readonly lineStart: number,
    readonly sourceLength: number,
  ) {
    super(
      `cursor work budget exceeded: ${calls} LineCursor calls on the line at ${lineStart} of a ${sourceLength}-character source, budget ${budget}`,
    );
    this.name = 'CursorWorkBudgetError';
  }
}

interface LineWork {
  calls: number;
  budget: number;
  lineStart: number;
  sourceLength: number;
}

export function lineBudget(sourceLength: number): number {
  return CURSOR_CALLS_PER_SOURCE_CHARACTER * (sourceLength + 1) + CURSOR_CALLS_PER_LINE_CONSTANT;
}

const work = new WeakMap<LineCursor, LineWork>();
const violations: string[] = [];
const stats = {
  lines: 0,
  maxCalls: 0,
  maxRatio: 0,
  maxRatioSourceLength: 0,
  maxUse: 0,
  maxUseSourceLength: 0,
};

function lineWork(cursor: LineCursor): LineWork {
  let current = work.get(cursor);
  if (current === undefined) {
    current = {
      calls: 0,
      budget: lineBudget(cursor.source.length),
      lineStart: 0,
      sourceLength: cursor.source.length,
    };
    work.set(cursor, current);
  }
  return current;
}

const collecting = process.env['SYNORA_CURSOR_GUARD_STATS'] !== undefined;

function record(current: LineWork): void {
  stats.maxCalls = Math.max(stats.maxCalls, current.calls);
  const ratio = current.calls / (current.sourceLength + 1);
  if (ratio > stats.maxRatio) {
    stats.maxRatio = ratio;
    stats.maxRatioSourceLength = current.sourceLength;
  }
  const use = current.calls / current.budget;
  if (use > stats.maxUse) {
    stats.maxUse = use;
    stats.maxUseSourceLength = current.sourceLength;
  }
}

let installed = false;

export function installCursorWorkGuard(): void {
  if (installed) return;
  installed = true;
  const prototype = LineCursor.prototype as unknown as Record<string, unknown>;
  for (const name of Object.getOwnPropertyNames(LineCursor.prototype)) {
    const descriptor = Object.getOwnPropertyDescriptor(LineCursor.prototype, name);
    if (name === 'constructor' || typeof descriptor?.value !== 'function') continue;
    const original = descriptor.value as (this: LineCursor, ...args: unknown[]) => unknown;
    prototype[name] =
      name === 'startLine'
        ? function (this: LineCursor, ...args: unknown[]): unknown {
            const current = lineWork(this);
            if (collecting) stats.lines += 1;
            current.calls = 0;
            current.lineStart = args[0] as number;
            return original.apply(this, args);
          }
        : function (this: LineCursor, ...args: unknown[]): unknown {
            const current = lineWork(this);
            current.calls += 1;
            if (collecting) record(current);
            if (current.calls > current.budget) {
              const error = new CursorWorkBudgetError(
                current.calls,
                current.budget,
                current.lineStart,
                current.sourceLength,
              );
              violations.push(error.message);
              throw error;
            }
            return original.apply(this, args);
          };
  }
}

export function takeCursorWorkViolations(): string[] {
  return violations.splice(0);
}

export function writeCursorWorkStats(file: string, label: string): void {
  appendFileSync(file, `${JSON.stringify({ label, ...stats })}\n`);
}
