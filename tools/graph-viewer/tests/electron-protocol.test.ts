import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  APP_ORIGIN,
  CONTENT_SECURITY_POLICY,
  DEVELOPMENT_PROFILE,
  developmentUserData,
  directoryArgument,
  directoryRequestHandler,
  LAUNCH_PROTOCOL,
  launchRequest,
  rendererUrl,
  routeLaunch,
  secondInstanceRequest,
  singleInstanceData,
  graphRequestHandler,
  incompatibleLaunchNotice,
  isOpenVaultRoot,
  isTrustedSender,
  noteRequestHandlers,
  RENDERER_ENTRY,
  rendererFile,
  webgl2StatusRequestHandler,
} from '../electron/protocol.js';
import { type GraphSnapshot, NO_TAG_RELATIONS } from '../src/snapshot.js';

const ROOT = resolve('/app/dist/viewer/desktop');
const SNAPSHOT: GraphSnapshot = {
  vaultName: 'notes',
  notes: [],
  edges: [],
  tagRelations: NO_TAG_RELATIONS,
};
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
    'synora://evil@app/desktop.html',
    'synora://u:p@app/desktop.html',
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
    expect(isTrustedSender('http://evil@localhost:5173/', DEV)).toBe(false);
    expect(isTrustedSender('https://example.com/', undefined)).toBe(false);
    expect(isTrustedSender('synora://other/desktop.html', undefined)).toBe(false);
    expect(isTrustedSender('synora-app://app/desktop.html', undefined)).toBe(false);
    expect(isTrustedSender(undefined, DEV)).toBe(false);
  });

  it('returns the snapshot to the trusted page', () => {
    const handle = graphRequestHandler(() => SNAPSHOT, undefined);
    expect(handle({ senderFrame: { url: RENDERER_ENTRY } })).toBe(SNAPSHOT);
  });

  it('refuses untrusted senders and unexpected arguments', () => {
    const handle = graphRequestHandler(() => SNAPSHOT, undefined);
    expect(() => handle({ senderFrame: { url: 'https://example.com/' } })).toThrow('untrusted');
    expect(() => handle({ senderFrame: null })).toThrow('untrusted');
    expect(() => handle({ senderFrame: { url: RENDERER_ENTRY } }, '/etc')).toThrow('no arguments');
  });
});

describe('WebGL 2 status IPC (D-120)', () => {
  it('answers the trusted renderer with the status alone', () => {
    let reads = 0;
    const handle = webgl2StatusRequestHandler(() => {
      reads += 1;
      return 'software';
    }, DEV);
    expect(handle({ senderFrame: { url: RENDERER_ENTRY } })).toBe('software');
    expect(handle({ senderFrame: { url: 'http://localhost:5173/' } })).toBe('software');
    expect(reads).toBe(2);
  });

  it('refuses untrusted senders and arguments without reading the status', () => {
    let reads = 0;
    const handle = webgl2StatusRequestHandler(() => {
      reads += 1;
      return 'enabled';
    }, undefined);
    expect(() => handle({ senderFrame: { url: 'https://example.com/' } })).toThrow('untrusted');
    expect(() => handle({ senderFrame: { url: 'http://localhost:5173/' } })).toThrow('untrusted');
    expect(() => handle({ senderFrame: null })).toThrow('untrusted');
    expect(() => handle({})).toThrow('untrusted');
    expect(() => handle({ senderFrame: { url: RENDERER_ENTRY } }, 'basic')).toThrow('no arguments');
    expect(reads).toBe(0);
  });
});

describe('note IPC (P-6, E-2)', () => {
  const calls: unknown[][] = [];
  const service = {
    read: async (id: string) => {
      calls.push(['read', id]);
      return { ok: false as const, message: 'read' };
    },
    save: async (id: string, text: string, baseline: string) => {
      calls.push(['save', id, text, baseline]);
      return { ok: false as const, message: 'save' };
    },
  };
  const trusted = { senderFrame: { url: RENDERER_ENTRY } };

  it('passes a note id, or a note id, text and baseline, to the service for the trusted page', async () => {
    const handlers = noteRequestHandlers(service, undefined);
    calls.length = 0;

    expect(await handlers.read(trusted, 'A.md')).toEqual({ ok: false, message: 'read' });
    expect(await handlers.save(trusted, 'A.md', 'text', 'hash')).toEqual({
      ok: false,
      message: 'save',
    });
    expect(calls).toEqual([
      ['read', 'A.md'],
      ['save', 'A.md', 'text', 'hash'],
    ]);
  });

  it('refuses untrusted senders and unexpected arguments before calling the service', () => {
    const handlers = noteRequestHandlers(service, undefined);
    calls.length = 0;
    const untrusted = { senderFrame: { url: 'https://example.com/' } };

    expect(() => handlers.read(untrusted, 'A.md')).toThrow('untrusted');
    expect(() => handlers.save({ senderFrame: null }, 'A.md', 't', 'h')).toThrow('untrusted');
    expect(() => handlers.read(trusted)).toThrow('one note id');
    expect(() => handlers.read(trusted, 'A.md', 'B.md')).toThrow('one note id');
    expect(() => handlers.read(trusted, { path: '/etc/passwd' })).toThrow('one note id');
    expect(() => handlers.save(trusted, 'A.md', 't')).toThrow('a text and a baseline');
    expect(() => handlers.save(trusted, 'A.md', 42, 'h')).toThrow('a text and a baseline');
    expect(calls).toEqual([]);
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

describe('launchRequest (AC-25.1, AC-25.2, AC-25.6)', () => {
  const app = '/Applications/synora.app/Contents/MacOS/synora';

  it('reads --dir alone, without a view', () => {
    expect(launchRequest([app, '--dir', '/notes/vault'])).toEqual({
      directory: '/notes/vault',
      view: null,
    });
  });

  it('reads --dir with --view graph in either order', () => {
    const expected = { directory: '/notes/vault', view: 'graph' };

    expect(launchRequest([app, '--dir', '/notes/vault', '--view', 'graph'])).toEqual(expected);
    expect(launchRequest([app, '--view', 'graph', '--dir', '/notes/vault'])).toEqual(expected);
  });

  it('ignores an unknown or missing view value', () => {
    for (const view of [['--view', 'notes'], ['--view', 'Graph'], ['--view'], ['--view', '--x']]) {
      expect(launchRequest([app, '--dir', '/v', ...view])).toEqual({ directory: '/v', view: null });
    }
  });

  it('finds both arguments among interleaved Chromium and Electron flags', () => {
    const argv = [
      app,
      '--enable-logging',
      '--user-data-dir=/tmp/profile',
      '--dir',
      '/notes/vault',
      '--no-sandbox',
      '--view',
      'graph',
      '--inspect=9229',
      '-psn_0_12345',
    ];

    expect(launchRequest(argv)).toEqual({ directory: '/notes/vault', view: 'graph' });
  });

  it('opens nothing without --dir, even with a view', () => {
    expect(launchRequest([app])).toEqual({ directory: null, view: null });
    expect(launchRequest([app, '--view', 'graph'])).toEqual({ directory: null, view: 'graph' });
  });

  it('keeps paths with spaces, NFC and NFD byte for byte', () => {
    for (const directory of [
      '/Users/me/My Notes/vault one',
      '/Users/me/Caf\u00e9',
      '/Users/me/Cafe\u0301',
      '/Users/me/\u0423\u0447\u0438\u0306\u043b\u0438\u0449\u0435',
    ]) {
      const fromArgv = launchRequest([app, '--dir', directory, '--view', 'graph']);
      const handedOff = launchRequest(singleInstanceData(fromArgv));

      expect(fromArgv.directory).toBe(directory);
      expect(handedOff).toEqual({ directory, view: 'graph' });
    }
  });

  it('builds the single-instance data with the launch protocol', () => {
    expect(LAUNCH_PROTOCOL).toBe(1);
    expect(singleInstanceData({ directory: '/v', view: 'graph' })).toEqual({
      protocol: 1,
      directory: '/v',
      view: 'graph',
    });
    expect(singleInstanceData({ directory: null, view: null })).toEqual({
      protocol: 1,
      directory: null,
      view: null,
    });
  });

  it('takes a second launch only from additionalData, never from its argv', () => {
    const argv = [app, '--dir', '/from/argv', '--view', 'graph'];

    expect(
      secondInstanceRequest(argv, { protocol: 1, directory: '/from/data', view: null }),
    ).toEqual({ directory: '/from/data', view: null });
    expect(secondInstanceRequest(argv, undefined)).toEqual({ directory: null, view: null });
    expect(secondInstanceRequest(argv, {})).toEqual({ directory: null, view: null });
  });

  it('rejects additionalData from another protocol, a relative path or a wrong type', () => {
    expect(launchRequest({ protocol: 2, directory: '/v', view: 'graph' })).toEqual({
      directory: null,
      view: null,
      incompatibleProtocol: 2,
    });
    expect(launchRequest({ protocol: 1, directory: 'relative/v', view: 'graph' })).toEqual({
      directory: null,
      view: 'graph',
    });
    expect(launchRequest({ protocol: 1, directory: 42 })).toEqual({ directory: null, view: null });
    expect(launchRequest({ protocol: 1, directory: '/v', view: 'notes' })).toEqual({
      directory: '/v',
      view: null,
    });
    expect(launchRequest(null)).toEqual({ directory: null, view: null });
  });
});

describe('a launch from another protocol version (CP-B finding 3)', () => {
  const app = '/Applications/synora.app/Contents/MacOS/synora';

  it('reports the other protocol number instead of dropping the request silently', () => {
    for (const protocol of [0, 2, 3, 1.5]) {
      const request = launchRequest({ protocol, directory: '/v', view: 'graph' });

      expect(request).toEqual({ directory: null, view: null, incompatibleProtocol: protocol });
      expect(secondInstanceRequest([app], { protocol, directory: '/v', view: null })).toEqual(
        request,
      );
    }
  });

  it('keeps a missing or non-numeric protocol as an empty request without a notice', () => {
    for (const protocol of [undefined, '1', '2', null, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(launchRequest({ protocol, directory: '/v', view: 'graph' })).toEqual({
        directory: null,
        view: null,
      });
    }
    expect(launchRequest({ protocol: 1, directory: '/v', view: 'graph' })).toEqual({
      directory: '/v',
      view: 'graph',
    });
  });

  it('builds the notice that names the protocol and tells the user what to do', () => {
    expect(incompatibleLaunchNotice(2)).toEqual({
      type: 'warning',
      message: 'A request from another synora version (launch protocol 2) was ignored.',
      detail: 'Quit synora and run the command again.',
    });
  });
});

describe('routing a second launch in main (CP-B finding 3)', () => {
  const route = (additionalData: unknown) => {
    const notices: unknown[] = [];
    const opened: unknown[] = [];
    routeLaunch(secondInstanceRequest(['/synora'], additionalData), {
      showNotice: (notice) => notices.push(notice),
      open: (request) => opened.push(request),
    });
    return { notices, opened };
  };

  it('shows the notice once and opens nothing for another protocol number', () => {
    expect(route({ protocol: 2, directory: '/v', view: 'graph' })).toEqual({
      notices: [incompatibleLaunchNotice(2)],
      opened: [],
    });
  });

  it('opens a request of this protocol without a notice', () => {
    expect(route({ protocol: 1, directory: '/v b', view: 'graph' })).toEqual({
      notices: [],
      opened: [{ directory: '/v b', view: 'graph' }],
    });
  });

  it('neither opens nor notifies for a launch without a directory or without data', () => {
    expect(route({ protocol: 1, directory: null, view: 'graph' })).toEqual({
      notices: [],
      opened: [],
    });
    expect(route(undefined)).toEqual({ notices: [], opened: [] });
    expect(route({ directory: '/v' })).toEqual({ notices: [], opened: [] });
  });
});

describe('already open vault (CP-B finding 2, INV-2)', () => {
  it('answers only a trusted page with one absolute directory', async () => {
    const base = await mkdtemp(join(tmpdir(), 'synora-open-vault-'));
    try {
      const open = join(base, 'a');
      await mkdir(open);
      await mkdir(join(base, 'b'));
      const trusted = { senderFrame: { url: RENDERER_ENTRY } };
      const handler = directoryRequestHandler(
        (directory) => isOpenVaultRoot(open, directory),
        undefined,
      );

      expect(await handler(trusted, open)).toBe(true);
      expect(await handler(trusted, join(base, 'b'))).toBe(false);
      expect(await handler(trusted, join(base, 'missing'))).toBe(false);
      await expect(handler({ senderFrame: { url: 'https://example.com/' } }, open)).rejects.toThrow(
        'untrusted',
      );
      await expect(handler(trusted, 'notes/a')).rejects.toThrow('one absolute directory');
      await expect(handler(trusted)).rejects.toThrow('one absolute directory');
    } finally {
      await rm(base, { recursive: true, force: true });
    }
  });
});

describe('development profile (AC-25.7)', () => {
  const appData = '/Users/me/Library/Application Support';
  const devProfile = join(appData, DEVELOPMENT_PROFILE);
  const location = {
    packaged: false,
    explicit: false,
    appData,
    userData: join(appData, 'synora'),
    defaultNames: ['Electron', 'synora'],
  };

  it('moves an unpackaged build named Electron before setName to synora-dev', () => {
    expect(DEVELOPMENT_PROFILE).toBe('synora-dev');
    expect(developmentUserData(location)).toBe('/Users/me/Library/Application Support/synora-dev');
  });

  it('moves an unpackaged build whose profile was fixed under the pre-setName name', () => {
    expect(developmentUserData({ ...location, userData: join(appData, 'Electron') })).toBe(
      devProfile,
    );
  });

  it('moves an unpackaged build that already had the name synora', () => {
    expect(developmentUserData({ ...location, defaultNames: ['synora', 'synora'] })).toBe(
      devProfile,
    );
  });

  it('keeps the packaged profile untouched', () => {
    expect(
      developmentUserData({ ...location, packaged: true, defaultNames: ['synora', 'synora'] }),
    ).toBeNull();
    expect(developmentUserData({ ...location, packaged: true })).toBeNull();
  });

  it('keeps a profile chosen with --user-data-dir', () => {
    expect(
      developmentUserData({ ...location, explicit: true, userData: '/tmp/synora-smoke/profile' }),
    ).toBeNull();
    expect(developmentUserData({ ...location, explicit: true })).toBeNull();
  });

  it('keeps a profile the E2E harness set before main runs', () => {
    expect(
      developmentUserData({ ...location, userData: '/private/tmp/synora-e2e-abc/profile' }),
    ).toBeNull();
    expect(developmentUserData({ ...location, userData: join(appData, 'Other') })).toBeNull();
  });
});

describe('renderer start URL', () => {
  it('adds the view query only for a requested view', () => {
    expect(rendererUrl(RENDERER_ENTRY, null)).toBe(RENDERER_ENTRY);
    expect(rendererUrl(RENDERER_ENTRY, 'graph')).toBe(`${RENDERER_ENTRY}?view=graph`);
    expect(rendererUrl('http://localhost:5173/', 'graph')).toBe(
      'http://localhost:5173/?view=graph',
    );
  });
});

describe('open vault at a directory request', () => {
  const trusted = { senderFrame: { url: RENDERER_ENTRY } };

  it('runs only for the trusted page with one absolute directory', async () => {
    const calls: string[] = [];
    const handler = directoryRequestHandler(async (directory) => {
      calls.push(directory);
      return directory;
    }, undefined);

    expect(await handler(trusted, '/Users/me/Cafe\u0301')).toBe('/Users/me/Cafe\u0301');
    await expect(handler({ senderFrame: { url: 'https://example.com/' } }, '/v')).rejects.toThrow(
      'untrusted',
    );
    await expect(handler(trusted)).rejects.toThrow('one absolute directory');
    await expect(handler(trusted, 'relative')).rejects.toThrow('one absolute directory');
    await expect(handler(trusted, '/a', '/b')).rejects.toThrow('one absolute directory');
    await expect(handler(trusted, 42)).rejects.toThrow('one absolute directory');
    expect(calls).toEqual(['/Users/me/Cafe\u0301']);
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
