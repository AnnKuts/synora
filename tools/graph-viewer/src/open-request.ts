export type LaunchView = 'graph';

export interface OpenRequest {
  directory: string;
  view: LaunchView | null;
}

export const VIEW_QUERY = 'view';

export function launchView(value: unknown): LaunchView | null {
  return value === 'graph' ? 'graph' : null;
}

export function startupView(search: string): LaunchView | null {
  return launchView(new URLSearchParams(search).get(VIEW_QUERY));
}

export function withoutView(href: string): string {
  const url = new URL(href);
  if (!url.searchParams.has(VIEW_QUERY)) {
    return href;
  }
  url.searchParams.delete(VIEW_QUERY);
  return url.toString();
}

export function openRequestOf(value: unknown): OpenRequest | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const record = value as Record<string, unknown>;
  const directory = record['directory'];
  return typeof directory === 'string' && directory !== ''
    ? { directory, view: launchView(record['view']) }
    : null;
}

export interface LatestRequest<T> {
  offer(request: T, busy: boolean, deliver: (request: T) => void): void;
  drain(deliver: (request: T) => void): void;
}

export function latestRequest<T>(): LatestRequest<T> {
  let pending: { request: T } | null = null;
  return {
    offer(request, busy, deliver) {
      if (busy) {
        pending = { request };
        return;
      }
      pending = null;
      deliver(request);
    },
    drain(deliver) {
      const next = pending;
      pending = null;
      if (next !== null) {
        deliver(next.request);
      }
    },
  };
}
