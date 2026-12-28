import { appendFileSync } from 'node:fs';
import { LineCursor } from '../../src/markdown/line-cursor.js';

export const OUTER_CALLS_PER_SOURCE_CHARACTER = 16;
export const OUTER_CALLS_PER_LINE_CONSTANT = 256;
export const INNER_CALLS_PER_LINE_CHARACTER = 2;
export const INNER_CALLS_PER_CALL_CONSTANT = 16;

export class CursorWorkBudgetError extends Error {
  constructor(
    readonly kind: 'outer' | 'inner',
    readonly calls: number,
    readonly budget: number,
    readonly lineStart: number,
    readonly lineLength: number,
    readonly sourceLength: number,
  ) {
    super(
      `cursor work budget exceeded: ${calls} ${kind} LineCursor calls on the line at ${lineStart} (line length ${lineLength}, source length ${sourceLength}), budget ${budget}`,
    );
    this.name = 'CursorWorkBudgetError';
  }
}

export function outerBudget(sourceLength: number): number {
  return OUTER_CALLS_PER_SOURCE_CHARACTER * (sourceLength + 1) + OUTER_CALLS_PER_LINE_CONSTANT;
}

export function innerBudget(lineLength: number): number {
  return INNER_CALLS_PER_LINE_CHARACTER * (lineLength + 1) + INNER_CALLS_PER_CALL_CONSTANT;
}

interface LineWork {
  outer: number;
  inner: number;
  depth: number;
  lineStart: number;
  lineLength: number;
  sourceLength: number;
}

const work = new WeakMap<LineCursor, LineWork>();
const violations: string[] = [];
const collecting = process.env['SYNORA_CURSOR_GUARD_STATS'] !== undefined;
const stats = { lines: 0, maxOuter: 0, maxOuterUse: 0, maxInner: 0, maxInnerUse: 0 };

function lineWork(cursor: LineCursor): LineWork {
  let current = work.get(cursor);
  if (current === undefined) {
    current = {
      outer: 0,
      inner: 0,
      depth: 0,
      lineStart: 0,
      lineLength: cursor.source.length,
      sourceLength: cursor.source.length,
    };
    work.set(cursor, current);
  }
  return current;
}

function fail(current: LineWork, kind: 'outer' | 'inner', calls: number, budget: number): never {
  const error = new CursorWorkBudgetError(
    kind,
    calls,
    budget,
    current.lineStart,
    current.lineLength,
    current.sourceLength,
  );
  violations.push(error.message);
  throw error;
}

function record(current: LineWork): void {
  stats.maxOuter = Math.max(stats.maxOuter, current.outer);
  stats.maxInner = Math.max(stats.maxInner, current.inner);
  stats.maxOuterUse = Math.max(
    stats.maxOuterUse,
    current.outer / outerBudget(current.sourceLength),
  );
  stats.maxInnerUse = Math.max(stats.maxInnerUse, current.inner / innerBudget(current.lineLength));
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
            const [lineStart, lineEnd] = args as [number, number];
            if (collecting) stats.lines += 1;
            current.outer = 0;
            current.inner = 0;
            current.depth = 0;
            current.lineStart = lineStart;
            current.lineLength = lineEnd - lineStart;
            return original.apply(this, args);
          }
        : function (this: LineCursor, ...args: unknown[]): unknown {
            const current = lineWork(this);
            if (current.depth === 0) {
              current.outer += 1;
              current.inner = 0;
              const budget = outerBudget(current.sourceLength);
              if (current.outer > budget) fail(current, 'outer', current.outer, budget);
            } else {
              current.inner += 1;
              const budget = innerBudget(current.lineLength);
              if (current.inner > budget) fail(current, 'inner', current.inner, budget);
            }
            if (collecting) record(current);
            current.depth += 1;
            try {
              return original.apply(this, args);
            } finally {
              current.depth -= 1;
            }
          };
  }
}

export function takeCursorWorkViolations(): string[] {
  return violations.splice(0);
}

export function writeCursorWorkStats(file: string, label: string): void {
  appendFileSync(file, `${JSON.stringify({ label, ...stats })}\n`);
}
