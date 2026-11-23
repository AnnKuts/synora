import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  APP_ORIGIN,
  CONTENT_SECURITY_POLICY,
  directoryArgument,
  graphRequestHandler,
  isTrustedSender,
  RENDERER_ENTRY,
  rendererFile,
} from '../electron/protocol.js';
import type { GraphSnapshot } from '../src/snapshot.js';

const ROOT = resolve('/app/dist/viewer/desktop');
const SNAPSHOT: GraphSnapshot = { vaultName: 'notes', notes: [], edges: [] };
const DEV = 'http://localhost:5173/desktop.html';

describe('rendererFile', () => {
  it('maps app URLs to files inside the renderer directory', () => {
    expect(rendererFile(ROOT, RENDERER_ENTRY)).toBe(join(ROOT, 'desktop.html'));
    expect(rendererFile(ROOT, `${APP_ORIGIN}/assets/desktop-1.js?x=1`)).toBe(
      join(ROOT, 'assets', 'desktop-1.js'),
    );
    expect(rendererFile(ROOT, `${APP_ORIGIN}/assets/a%20b.css`)).toBe(
      join(ROOT, 'assets', 'a b.css'),
    );
  });

  it('keeps dot segments inside the renderer directory', () => {
    expect(rendererFile(ROOT, `${APP_ORIGIN}/../secret.txt`)).toBe(join(ROOT, 'secret.txt'));
    expect(rendererFile(ROOT, `${APP_ORIGIN}/%2e%2e/secret.txt`)).toBe(join(ROOT, 'secret.txt'));
  });

  it.each([
    `${APP_ORIGIN}/assets/%2e%2e%2f%2e%2e%2fsecret.txt`,
    `${APP_ORIGIN}/%2e%2e%2f%2e%2e%2f%2e%2e%2fetc%2fpasswd`,
    `${APP_ORIGIN}/`,
    'synora://other/desktop.html',
    'file:///app/dist/viewer/desktop/desktop.html',
    `${APP_ORIGIN}/%E0%A4%A`,
    'not a url',
  ])('refuses %s', (url) => {
    expect(rendererFile(ROOT, url)).toBeNull();
  });
});

describe('graph IPC', () => {
  it('accepts only the app origin, or the development server when one is configured', () => {
    expect(isTrustedSender(RENDERER_ENTRY, undefined)).toBe(true);
    expect(isTrustedSender('http://localhost:5173/desktop.html', DEV)).toBe(true);
    expect(isTrustedSender('http://localhost:5173/desktop.html', undefined)).toBe(false);
    expect(isTrustedSender('http://localhost:5174/', DEV)).toBe(false);
    expect(isTrustedSender('http://localhost:5173.evil.test/', DEV)).toBe(false);
    expect(isTrustedSender('https://example.com/', undefined)).toBe(false);
    expect(isTrustedSender('synora://other/desktop.html', undefined)).toBe(false);
    expect(isTrustedSender('synora-app://app/desktop.html', undefined)).toBe(false);
    expect(isTrustedSender(undefined, DEV)).toBe(false);
  });

  it('returns the snapshot to the trusted page', () => {
    const handle = graphRequestHandler(SNAPSHOT, undefined);
    expect(handle({ senderFrame: { url: RENDERER_ENTRY } })).toBe(SNAPSHOT);
  });

  it('refuses untrusted senders and unexpected arguments', () => {
    const handle = graphRequestHandler(SNAPSHOT, undefined);
    expect(() => handle({ senderFrame: { url: 'https://example.com/' } })).toThrow('untrusted');
    expect(() => handle({ senderFrame: null })).toThrow('untrusted');
    expect(() => handle({ senderFrame: { url: RENDERER_ENTRY } }, '/etc')).toThrow('no arguments');
  });
});

describe('directoryArgument', () => {
  it('reads --dir and resolves it', () => {
    expect(directoryArgument(['electron', 'main.cjs', '--dir', '/notes/my vault'])).toBe(
      resolve('/notes/my vault'),
    );
    expect(directoryArgument(['electron', 'main.cjs', '--dir', 'notes'])).toBe(resolve('notes'));
  });

  it('returns null when the value is missing', () => {
    expect(directoryArgument(['electron', 'main.cjs'])).toBeNull();
    expect(directoryArgument(['electron', 'main.cjs', '--dir'])).toBeNull();
    expect(directoryArgument(['electron', 'main.cjs', '--dir', '--inspect'])).toBeNull();
  });
});

describe('Content-Security-Policy', () => {
  it('allows only bundled scripts and no remote content', () => {
    const directives = Object.fromEntries(
      CONTENT_SECURITY_POLICY.split(';').map((part) => {
        const [name = '', ...values] = part.trim().split(/\s+/);
        return [name, values];
      }),
    );
    expect(directives['default-src']).toEqual(["'none'"]);
    expect(directives['script-src']).toEqual(["'self'"]);
    expect(directives['connect-src']).toEqual(["'self'"]);
    expect(CONTENT_SECURITY_POLICY).not.toMatch(/unsafe-eval|https?:|\*/);
  });
});
