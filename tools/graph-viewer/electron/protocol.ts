import { isAbsolute, relative, resolve } from 'node:path';
import type { GraphSnapshot } from '../src/snapshot.js';

export const APP_SCHEME = 'synora';
export const APP_ORIGIN = `${APP_SCHEME}://app`;
export const RENDERER_ENTRY = `${APP_ORIGIN}/desktop.html`;
export const CONTENT_SECURITY_POLICY =
  "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

export function directoryArgument(argv: readonly string[]): string | null {
  const index = argv.indexOf('--dir');
  const value = index === -1 ? undefined : argv[index + 1];
  return value === undefined || value.startsWith('--') ? null : resolve(value);
}

function originOf(url: string): string | null {
  try {
    const parsed = new URL(url);
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    return null;
  }
}

export function rendererFile(root: string, requestUrl: string): string | null {
  if (originOf(requestUrl) !== APP_ORIGIN) {
    return null;
  }
  let pathname: string;
  try {
    pathname = decodeURIComponent(new URL(requestUrl).pathname);
  } catch {
    return null;
  }
  const file = resolve(root, `.${pathname}`);
  const inside = relative(root, file);
  return inside === '' || inside.startsWith('..') || isAbsolute(inside) ? null : file;
}

export function isTrustedSender(
  frameUrl: string | undefined,
  developmentUrl: string | undefined,
): boolean {
  const origin = frameUrl === undefined ? null : originOf(frameUrl);
  if (origin === null) {
    return false;
  }
  return (
    origin === APP_ORIGIN || (developmentUrl !== undefined && origin === originOf(developmentUrl))
  );
}

export interface GraphRequest {
  senderFrame?: { url: string } | null;
}

export function graphRequestHandler(
  snapshot: GraphSnapshot,
  developmentUrl: string | undefined,
): (event: GraphRequest, ...args: unknown[]) => GraphSnapshot {
  return (event, ...args) => {
    if (!isTrustedSender(event.senderFrame?.url, developmentUrl)) {
      throw new Error('Graph requested by an untrusted page');
    }
    if (args.length !== 0) {
      throw new Error('The graph request takes no arguments');
    }
    return snapshot;
  };
}
