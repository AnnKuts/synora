import type { TabStop } from './template.js';

export interface SnippetSession {
  stops: TabStop[];
  current: number;
}

export interface TextEdit {
  start: number;
  end: number;
  inserted: number;
}

export function startSession(stops: readonly TabStop[], offset: number): SnippetSession {
  return {
    stops: stops.map((stop) => ({ ...stop, start: stop.start + offset, end: stop.end + offset })),
    current: 0,
  };
}

export function currentStop(session: SnippetSession): TabStop {
  return session.stops[session.current] as TabStop;
}

export function nextStop(session: SnippetSession): {
  session: SnippetSession | null;
  stop: TabStop;
} {
  const current = Math.min(session.current + 1, session.stops.length - 1);
  const stop = session.stops[current] as TabStop;
  return { session: current === session.stops.length - 1 ? null : { ...session, current }, stop };
}

export function previousStop(session: SnippetSession): { session: SnippetSession; stop: TabStop } {
  const current = Math.max(session.current - 1, 0);
  return { session: { ...session, current }, stop: session.stops[current] as TabStop };
}

export function applyEdit(session: SnippetSession, edit: TextEdit): SnippetSession | null {
  const stop = currentStop(session);
  if (edit.start < stop.start || edit.end > stop.end) {
    return null;
  }
  const delta = edit.inserted - (edit.end - edit.start);
  return {
    ...session,
    stops: session.stops.map((other, index) => {
      if (index === session.current) {
        return { ...other, end: other.end + delta };
      }
      return other.start >= stop.end
        ? { ...other, start: other.start + delta, end: other.end + delta }
        : other;
    }),
  };
}

export function textEdit(before: string, after: string): TextEdit {
  let prefix = 0;
  const shorter = Math.min(before.length, after.length);
  while (prefix < shorter && before.charCodeAt(prefix) === after.charCodeAt(prefix)) {
    prefix += 1;
  }
  let suffix = 0;
  while (
    suffix < shorter - prefix &&
    before.charCodeAt(before.length - 1 - suffix) === after.charCodeAt(after.length - 1 - suffix)
  ) {
    suffix += 1;
  }
  return { start: prefix, end: before.length - suffix, inserted: after.length - suffix - prefix };
}
