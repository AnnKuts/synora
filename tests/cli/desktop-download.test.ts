import { chmod, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { DesktopLocation } from '../../src/cli/desktop/discover.js';
import {
  CHECKSUMS_ASSET,
  candidateName,
  checkUrl,
  type DownloadDependencies,
  type DownloadOffer,
  formatBytes,
  GITHUB_ENDPOINTS,
  MAX_REDIRECTS,
  METADATA_LIMIT,
  nodeFileSystem,
  offerDownload,
  parseChecksums,
  shellQuote,
  systemDownload,
} from '../../src/cli/desktop/download.js';
import { linuxX64, macOSArm64, type PlatformAdapter } from '../../src/cli/desktop/platform.js';
import {
  type Fixture,
  redirect,
  sendBytes,
  sendJson,
  sha256,
  startFixture,
  syntheticBytes,
} from './release-fixture.js';

const VERSION = '0.2.0-beta.7';
const TAG = `v${VERSION}`;
const ASSET = `synora-${VERSION}-arm64.dmg`;
const ZIP = `synora-${VERSION}-arm64.zip`;
const BYTES = syntheticBytes(250_000);
const DIGEST = sha256(BYTES);
const RELEASE_PAGE = `https://github.com/AnnKuts/synora/releases/tag/${TAG}`;
const ALL_RELEASES = 'https://github.com/AnnKuts/synora/releases';
const MANUAL = [`  Release:      ${RELEASE_PAGE}`, `  All releases: ${ALL_RELEASES}`];
const API_PATH = `/repos/AnnKuts/synora/releases/tags/${TAG}`;
const DOWNLOAD_PATH = (name: string) => `/AnnKuts/synora/releases/download/${TAG}/${name}`;
const BLOB_PATH = (name: string) => `/blob/${encodeURIComponent(name)}?sig=1`;
const TOKEN = 'ghp_secret_test_token';

const MISSING: DownloadOffer['detection'] = {
  status: 'missing',
  platform: 'darwin-arm64',
  searched: ['/Applications/synora.app', '/Users/me/Applications/synora.app'],
};

let fixture: Fixture;
let root: string;
let temp: string;
let downloads: string;

beforeEach(async () => {
  fixture = await startFixture();
  root = await mkdtemp(join(tmpdir(), 'synora-download-test-'));
  temp = join(root, 'tmp');
  downloads = join(root, 'Downloads');
  await mkdir(temp);
  await mkdir(downloads);
});

afterEach(async () => {
  await fixture.close();
  await chmod(downloads, 0o700).catch(() => undefined);
  await rm(root, { recursive: true, force: true });
});

interface AssetSpec {
  name: string;
  size: number;
  digest?: string | null;
  url?: string;
}

function asset({ name, size, digest, url }: AssetSpec) {
  return {
    name,
    size,
    digest: digest === undefined ? null : digest,
    browser_download_url: url ?? `${fixture.origin('github')}${DOWNLOAD_PATH(name)}`,
  };
}

function checksums(entries: Record<string, string>): string {
  return Object.entries(entries)
    .map(([name, hex]) => `${hex}  ${name}\n`)
    .join('');
}

interface Publish {
  bytes?: Buffer;
  digest?: string | null;
  size?: number;
  sums?: string | null;
  sumsDigest?: string | null;
  extra?: AssetSpec[];
  serve?: (response: import('node:http').ServerResponse) => void;
}

function publish({
  bytes = BYTES,
  digest = `sha256:${sha256(bytes)}`,
  size = bytes.length,
  sums = checksums({ [ASSET]: sha256(bytes), [ZIP]: sha256('zip') }),
  sumsDigest,
  extra = [],
  serve,
}: Publish = {}) {
  const assets: AssetSpec[] = [
    { name: ASSET, size, digest },
    { name: ZIP, size: 3, digest: `sha256:${sha256('zip')}` },
    ...extra,
  ];
  if (sums !== null) {
    assets.push({
      name: CHECKSUMS_ASSET,
      size: Buffer.byteLength(sums),
      digest: sumsDigest === undefined ? `sha256:${sha256(sums)}` : sumsDigest,
    });
    fixture.route('github', DOWNLOAD_PATH(CHECKSUMS_ASSET), (_request, response) =>
      redirect(response, `${fixture.origin('cdn')}${BLOB_PATH(CHECKSUMS_ASSET)}`),
    );
    fixture.route('cdn', BLOB_PATH(CHECKSUMS_ASSET), (_request, response) =>
      sendBytes(response, Buffer.from(sums)),
    );
  }
  fixture.route('api', API_PATH, (_request, response) =>
    sendJson(response, 200, {
      tag_name: TAG,
      draft: false,
      prerelease: true,
      html_url: RELEASE_PAGE,
      assets: assets.map(asset),
    }),
  );
  fixture.route('github', DOWNLOAD_PATH(ASSET), (_request, response) =>
    redirect(response, `${fixture.origin('cdn')}${BLOB_PATH(ASSET)}`),
  );
  fixture.route('cdn', BLOB_PATH(ASSET), (_request, response) =>
    serve === undefined ? sendBytes(response, bytes) : serve(response),
  );
}

interface Run {
  input?: string | null;
  terminal?: boolean;
  tty?: boolean;
  env?: NodeJS.ProcessEnv;
  detection?: DownloadOffer['detection'];
  argv?: string[];
  deps?: Partial<DownloadDependencies>;
  onInterrupt?: (trigger: () => void) => void;
}

interface Outcome {
  code: number;
  lines: string[];
  stderr: string;
  transcript: string;
  opened: Array<[string, string[]]>;
  fetched: Array<[string, RequestInit]>;
  temps: string[];
}

async function run({
  input = '\n',
  terminal = false,
  tty = false,
  env = {},
  detection = MISSING,
  argv = ['open', '/Users/me/my notes'],
  deps = {},
  onInterrupt,
}: Run = {}): Promise<Outcome> {
  const stdin = new PassThrough();
  if (input === null) stdin.end();
  else stdin.write(input);
  let stderr = '';
  let transcript = '';
  const errorStream = Object.assign(new PassThrough(), { isTTY: tty });
  errorStream.on('data', (chunk: Buffer) => {
    stderr += chunk.toString('utf8');
    transcript += chunk.toString('utf8');
  });
  const lines: string[] = [];
  const opened: Array<[string, string[]]> = [];
  const fetched: Array<[string, RequestInit]> = [];
  const temps: string[] = [];
  let handler: (() => void) | null = null;
  const code = await offerDownload(
    {
      detection,
      version: VERSION,
      rerunArgs: argv,
      output: {
        error: (line) => {
          lines.push(line);
          transcript += `${line}\n`;
        },
      },
    },
    {
      env,
      fetch: (url, init) => {
        fetched.push([url, init]);
        return fetch(url, init);
      },
      endpoints: fixture.endpoints(),
      tmpdir: temp,
      downloadsDir: downloads,
      fs: {
        ...nodeFileSystem,
        mkdtemp: async (prefix) => {
          const path = await nodeFileSystem.mkdtemp(prefix);
          temps.push(path);
          return path;
        },
      },
      stdin,
      stderr: errorStream,
      terminal,
      now: () => 0,
      onInterrupt: (callback) => {
        handler = callback;
        onInterrupt?.(() => handler?.());
        return () => {
          handler = null;
        };
      },
      openFile: async (command, args) => {
        opened.push([command, args]);
        return null;
      },
      timeouts: { response: 5000, idle: 5000 },
      ...deps,
    },
  );
  stdin.destroy();
  expect(handler).toBeNull();
  return { code, lines, stderr, transcript, opened, fetched, temps };
}

async function tempEntries(): Promise<string[]> {
  return readdir(temp);
}

async function downloadEntries(): Promise<string[]> {
  return (await readdir(downloads)).sort();
}

function served(server: string): string[] {
  return fixture.requests.filter((entry) => entry.server === server).map((entry) => entry.path);
}

const PROMPT_LINES = [
  'A matching Synora Desktop is available from the official GitHub release:',
  `  Version:   ${VERSION}`,
  '  Platform:  darwin arm64',
  `  File:      ${ASSET}`,
  '  Size:      250.0 kB (250,000 bytes)',
  `  Release:   ${RELEASE_PAGE}`,
];

const INTRO = [
  'Synora Desktop is not available: no installed app was found (searched: /Applications/synora.app, /Users/me/Applications/synora.app)',
];

describe('accepted download (AC-27.1, AC-27.3, AC-27.4)', () => {
  it('shows the offer, downloads, verifies, saves without overwriting, opens and explains the manual steps', async () => {
    publish();
    const outcome = await run({ input: '\n' });
    const saved = join(downloads, ASSET);
    expect(outcome.code).toBe(0);
    expect(outcome.lines).toEqual([
      ...INTRO,
      ...PROMPT_LINES,
      `Downloaded and verified: ${saved}`,
      'Synora Desktop is not installed yet. The disk image was opened; to finish:',
      '  1. In the disk image window, drag synora to Applications.',
      '  2. Eject the disk image.',
      "  3. Run again: synora open '/Users/me/my notes'",
    ]);
    expect(outcome.stderr).toBe('Download Synora Desktop? (Y/n) ');
    expect(outcome.lines.join('\n')).not.toMatch(
      /(?:is|was|has been) installed|installed successfully/i,
    );
    expect(await readFile(saved)).toEqual(BYTES);
    expect(outcome.opened).toEqual([['open', [saved]]]);
    expect(outcome.temps).toHaveLength(1);
    expect(outcome.temps[0]?.startsWith(join(temp, 'synora-'))).toBe(true);
    expect(await tempEntries()).toEqual([]);
    expect(await downloadEntries()).toEqual([ASSET]);
    expect(fixture.requests.map(({ server, path }) => [server, path])).toEqual([
      ['api', API_PATH],
      ['github', DOWNLOAD_PATH(CHECKSUMS_ASSET)],
      ['cdn', BLOB_PATH(CHECKSUMS_ASSET)],
      ['github', DOWNLOAD_PATH(ASSET)],
      ['cdn', BLOB_PATH(ASSET)],
    ]);
    expect(outcome.fetched.map(([, init]) => init.redirect)).toEqual(Array(5).fill('manual'));
    expect(served('foreign')).toEqual([]);
  });

  it.each(['y\n', 'Y\n', '\n', 'yes\n'])('accepts %j', async (input) => {
    publish();
    const outcome = await run({ input });
    expect(outcome.code).toBe(0);
    expect(await downloadEntries()).toEqual([ASSET]);
  });

  it('requests the release by the exact tag of the CLI version, never latest', async () => {
    publish();
    await run({ input: 'n\n' });
    expect(served('api')).toEqual([API_PATH]);
    expect(fixture.requests.some((entry) => entry.path.includes('latest'))).toBe(false);
  });

  it('downloads without SHA256SUMS.txt when the release has none', async () => {
    publish({ sums: null });
    const outcome = await run();
    expect(outcome.code).toBe(0);
    expect(served('cdn')).toEqual([BLOB_PATH(ASSET)]);
    expect(await readFile(join(downloads, ASSET))).toEqual(BYTES);
  });

  it('follows exactly five redirects between allowed hosts', async () => {
    publish();
    fixture.route('github', DOWNLOAD_PATH(ASSET), (_request, response) =>
      redirect(response, `${fixture.origin('cdn')}/hop/1`),
    );
    for (let hop = 1; hop < MAX_REDIRECTS; hop += 1) {
      const target = hop === MAX_REDIRECTS - 1 ? BLOB_PATH(ASSET) : `/hop/${hop + 1}`;
      fixture.route('cdn', `/hop/${hop}`, (_request, response) =>
        redirect(response, target, hop % 2 === 0 ? 307 : 301),
      );
    }
    const outcome = await run();
    expect(outcome.code).toBe(0);
    expect(served('cdn').filter((path) => path !== BLOB_PATH(CHECKSUMS_ASSET))).toEqual([
      '/hop/1',
      '/hop/2',
      '/hop/3',
      '/hop/4',
      BLOB_PATH(ASSET),
    ]);
  });

  it('explains the update for an incompatible app and leaves the old app alone (Q-17)', async () => {
    publish();
    const location: DesktopLocation = {
      kind: 'installed',
      path: '/Applications/synora.app',
      executable: '/Applications/synora.app/Contents/MacOS/synora',
      leadingArgs: [],
      version: '0.1.1-beta',
      protocol: 0,
    };
    const outcome = await run({
      input: 'n\n',
      detection: {
        status: 'incompatible',
        platform: 'darwin-arm64',
        requiredProtocol: 1,
        candidates: [{ location, unreadable: null }],
      },
    });
    expect(outcome.code).toBe(69);
    expect(outcome.lines.slice(0, 2)).toEqual([
      'Synora Desktop is not available: the app at /Applications/synora.app (version 0.1.1-beta) is too old for this CLI (launch protocol 0, required 1)',
      `This CLI needs Synora Desktop ${VERSION}. Downloading it does not change the installed app; replace that app yourself after quitting it.`,
    ]);
    expect(outcome.opened).toEqual([]);
  });

  it('takes the asset name and the opener from the platform adapter (D-110)', async () => {
    const adapter: PlatformAdapter = {
      ...macOSArm64,
      assetName: (version) => `synora-${version}-test.pkg`,
      openInstaller: (path) => ({ command: 'test-opener', args: ['--reveal', path] }),
    };
    const name = `synora-${VERSION}-test.pkg`;
    fixture.route('api', API_PATH, (_request, response) =>
      sendJson(response, 200, {
        tag_name: TAG,
        draft: false,
        assets: [asset({ name, size: BYTES.length, digest: `sha256:${DIGEST}` })],
      }),
    );
    fixture.route('github', DOWNLOAD_PATH(name), (_request, response) =>
      sendBytes(response, BYTES),
    );
    const outcome = await run({
      detection: { ...MISSING, platform: 'test-os' },
      deps: { platforms: { 'test-os': adapter } },
    });
    expect(outcome.code).toBe(0);
    expect(outcome.opened).toEqual([['test-opener', ['--reveal', join(downloads, name)]]]);
    expect(outcome.lines).toContain('  Platform:  test os');
    expect(await downloadEntries()).toEqual([name]);
  });

  it('downloads the deb on linux-x64, opens nothing and prints the apt step (D-118 stub for DST-L3)', async () => {
    const name = `synora-desktop_${VERSION}_amd64.deb`;
    fixture.route('api', API_PATH, (_request, response) =>
      sendJson(response, 200, {
        tag_name: TAG,
        draft: false,
        assets: [
          asset({ name: ASSET, size: 3, digest: `sha256:${sha256('dmg')}` }),
          asset({ name, size: BYTES.length, digest: `sha256:${DIGEST}` }),
        ],
      }),
    );
    fixture.route('github', DOWNLOAD_PATH(name), (_request, response) =>
      sendBytes(response, BYTES),
    );
    const outcome = await run({
      detection: { status: 'missing', platform: 'linux-x64', searched: ['/opt/synora'] },
      argv: ['visualize', '/home/me/my notes'],
      deps: { platforms: { 'linux-x64': linuxX64 } },
    });
    const saved = join(downloads, name);
    expect(outcome.code).toBe(0);
    expect(outcome.opened).toEqual([]);
    expect(outcome.lines).toContain('  Platform:  linux x64');
    expect(outcome.lines).toContain(`  File:      ${name}`);
    expect(outcome.lines.slice(-4)).toEqual([
      `Downloaded and verified: ${saved}`,
      'Synora Desktop is not installed yet; to finish:',
      `  1. Install the package: sudo apt install ${shellQuote(saved)}`,
      "  2. Run again: synora visualize '/home/me/my notes'",
    ]);
    expect(await downloadEntries()).toEqual([name]);
    expect(await readFile(saved)).toEqual(BYTES);
  });

  it('quotes the rerun command so it can be pasted', async () => {
    publish();
    const outcome = await run({ argv: ['visualize', "Tom's notes"] });
    expect(outcome.lines).toContain(`  3. Run again: synora visualize 'Tom'\\''s notes'`);
  });
});

describe('declined or interrupted prompt (AC-27.2, AC-27.5)', () => {
  it.each([
    ['n\n', false],
    ['N\n', false],
    [null, false],
  ])('declines on %j: no asset request, release URL, exit 69', async (input, terminal) => {
    publish();
    const outcome = await run({ input, terminal });
    expect(outcome.code).toBe(69);
    expect(outcome.lines).toEqual([
      ...INTRO,
      ...PROMPT_LINES,
      'Not downloading. Install Synora Desktop from the release page:',
      ...MANUAL,
    ]);
    expect(served('github')).toEqual([]);
    expect(served('cdn')).toEqual([]);
    expect(outcome.temps).toEqual([]);
    expect(await downloadEntries()).toEqual([]);
  });

  it('exits 130 on Ctrl+C at the prompt without downloading', async () => {
    publish();
    const outcome = await run({ input: '\u0003', terminal: true });
    expect(outcome.code).toBe(130);
    expect(outcome.lines.at(-1)).toBe('Interrupted; nothing was saved.');
    expect(served('github')).toEqual([]);
    expect(outcome.temps).toEqual([]);
  });

  it('exits 130 on SIGINT at the prompt', async () => {
    publish();
    const outcome = await run({
      input: '',
      onInterrupt: (trigger) => setTimeout(trigger, 50),
    });
    expect(outcome.code).toBe(130);
    expect(served('github')).toEqual([]);
  });

  it('aborts a running download on SIGINT, removes the temporary directory and exits 130', async () => {
    let trigger: (() => void) | null = null;
    publish({
      serve: (response) => {
        response.writeHead(200, { 'content-length': BYTES.length });
        response.write(BYTES.subarray(0, 10_000), () => setTimeout(() => trigger?.(), 20));
      },
    });
    const outcome = await run({
      onInterrupt: (callback) => {
        trigger = callback;
      },
    });
    expect(outcome.code).toBe(130);
    expect(outcome.lines.at(-1)).toBe('Interrupted; nothing was saved.');
    expect(outcome.temps).toHaveLength(1);
    expect(await tempEntries()).toEqual([]);
    expect(await downloadEntries()).toEqual([]);
    expect(outcome.opened).toEqual([]);
  });
});

describe('release lookup failures (requirements §9)', () => {
  it('reports a missing release with exit 69 and no prompt', async () => {
    const outcome = await run();
    expect(outcome.code).toBe(69);
    expect(outcome.lines).toEqual([
      ...INTRO,
      `Error: Synora Desktop is not available: there is no published release ${TAG} on GitHub.`,
      `Synora Desktop ${VERSION} may not be released yet; see the releases page:`,
      ...MANUAL,
    ]);
    expect(outcome.stderr).toBe('');
    expect(outcome.temps).toEqual([]);
  });

  it('treats a draft release like a missing one', async () => {
    fixture.route('api', API_PATH, (_request, response) =>
      sendJson(response, 200, { tag_name: TAG, draft: true, assets: [] }),
    );
    const outcome = await run();
    expect(outcome.code).toBe(69);
    expect(outcome.lines).toContain(
      `Error: Synora Desktop is not available: there is no published release ${TAG} on GitHub.`,
    );
  });

  it('lists the available files when the platform asset is missing (exit 69)', async () => {
    fixture.route('api', API_PATH, (_request, response) =>
      sendJson(response, 200, {
        tag_name: TAG,
        draft: false,
        assets: [asset({ name: ZIP, size: 3, digest: `sha256:${sha256('zip')}` })],
      }),
    );
    const outcome = await run();
    expect(outcome.code).toBe(69);
    expect(outcome.lines.slice(1)).toEqual([
      `Error: Synora Desktop is not available: release ${TAG} has no file for darwin-arm64 (expected ${ASSET}).`,
      `Files in the release: ${ZIP}`,
      ...MANUAL,
    ]);
    expect(outcome.stderr).toBe('');
  });

  it.each([
    [403, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1767225600' }],
    [429, { 'x-ratelimit-reset': '1767225600' }],
  ])(
    'reports the rate limit (HTTP %i) with the reset time and the token hint',
    async (status, headers) => {
      fixture.route('api', API_PATH, (_request, response) => {
        response.writeHead(status, headers);
        response.end('{"message":"API rate limit exceeded"}');
      });
      const outcome = await run();
      expect(outcome.code).toBe(1);
      expect(outcome.lines.slice(1)).toEqual([
        `Error: Cannot download Synora Desktop: the GitHub API rate limit is exhausted (HTTP ${status}).`,
        'The limit resets at 2026-01-01T00:00:00.000Z. Set GITHUB_TOKEN to a GitHub token to raise the limit, or download Synora Desktop manually:',
        ...MANUAL,
      ]);
    },
  );

  it('reports another 403 as an HTTP error, not as the rate limit', async () => {
    fixture.route('api', API_PATH, (_request, response) => {
      response.writeHead(403, { 'x-ratelimit-remaining': '42' });
      response.end('{}');
    });
    const outcome = await run();
    expect(outcome.code).toBe(1);
    expect(outcome.lines[1]).toBe(
      `Error: Cannot download Synora Desktop: GitHub answered HTTP 403 for release ${TAG}.`,
    );
  });

  it('asks to check GITHUB_TOKEN when GitHub rejects it', async () => {
    fixture.route('api', API_PATH, (_request, response) => {
      response.writeHead(401);
      response.end('{}');
    });
    const outcome = await run({ env: { GITHUB_TOKEN: TOKEN } });
    expect(outcome.code).toBe(1);
    expect(outcome.lines).toContain('Check the token in GITHUB_TOKEN, or unset it.');
  });

  it('does not follow a redirect of the metadata request', async () => {
    fixture.route('api', API_PATH, (_request, response) =>
      redirect(response, `${fixture.origin('foreign')}/elsewhere`),
    );
    const outcome = await run({ env: { GITHUB_TOKEN: TOKEN } });
    expect(outcome.code).toBe(1);
    expect(served('foreign')).toEqual([]);
  });

  it.each([
    ['not JSON', 'not json'],
    ['another tag', JSON.stringify({ tag_name: 'v9.9.9', assets: [] })],
    ['assets missing', JSON.stringify({ tag_name: TAG })],
    ['a malformed asset', JSON.stringify({ tag_name: TAG, assets: [{ name: ASSET, size: '1' }] })],
  ])('rejects unexpected metadata: %s', async (_case, body) => {
    fixture.route('api', API_PATH, (_request, response) => {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(body);
    });
    const outcome = await run();
    expect(outcome.code).toBe(1);
    expect(outcome.lines[1]).toBe(
      `Error: Cannot download Synora Desktop: GitHub returned unexpected metadata for release ${TAG}.`,
    );
  });

  it('reports a refused connection as a network error', async () => {
    const endpoints = fixture.endpoints();
    await fixture.close();
    const outcome = await run({ deps: { endpoints } });
    expect(outcome.code).toBe(1);
    expect(outcome.lines.slice(1)).toEqual([
      'Error: Cannot download Synora Desktop: network error while reading the release metadata (ECONNREFUSED).',
      'Check the connection and run the command again, or download Synora Desktop manually:',
      ...MANUAL,
    ]);
  });

  it.each([
    [new TypeError('fetch failed', { cause: new Error('bad port') }), 'bad port'],
    [new TypeError('fetch failed'), 'fetch failed'],
  ])('names the underlying reason of a failed request (%s)', async (error, reason) => {
    const outcome = await run({ deps: { fetch: () => Promise.reject(error) } });
    expect(outcome.code).toBe(1);
    expect(outcome.lines[1]).toBe(
      `Error: Cannot download Synora Desktop: network error while reading the release metadata (${reason}).`,
    );
  });

  it('times out when the API does not answer', async () => {
    fixture.route('api', API_PATH, () => undefined);
    const outcome = await run({ deps: { timeouts: { response: 100, idle: 100 } } });
    expect(outcome.code).toBe(1);
    expect(outcome.lines[1]).toBe(
      'Error: Cannot download Synora Desktop: network error while reading the release metadata (the connection timed out).',
    );
  });
});

describe('integrity and transport failures (NFR-18, AC-27.3)', () => {
  async function expectNothingLeft(outcome: Outcome): Promise<void> {
    expect(await tempEntries()).toEqual([]);
    expect(await downloadEntries()).toEqual([]);
    expect(outcome.opened).toEqual([]);
  }

  it('fails closed when the release publishes no digest, before prompting or downloading', async () => {
    publish({ digest: null });
    const outcome = await run();
    expect(outcome.code).toBe(1);
    expect(outcome.lines.slice(1)).toEqual([
      `Error: verification failed: the release does not publish a SHA-256 digest for ${ASSET}.`,
      'Nothing was downloaded. Download Synora Desktop manually and check it yourself:',
      ...MANUAL,
    ]);
    expect(outcome.stderr).toBe('');
    expect(served('cdn')).toEqual([]);
    await expectNothingLeft(outcome);
  });

  it.each(['sha512:abc', `sha256:${DIGEST.toUpperCase()}`, `sha256:${DIGEST.slice(1)}`, ''])(
    'fails closed on an unusable digest %j',
    async (digest) => {
      publish({ digest });
      const outcome = await run();
      expect(outcome.code).toBe(1);
      expect(outcome.lines[1]).toBe(
        `Error: verification failed: the release does not publish a SHA-256 digest for ${ASSET} (found "${digest}").`,
      );
      expect(served('cdn')).toEqual([]);
    },
  );

  it('deletes the data when the SHA-256 differs from the digest', async () => {
    const other = `sha256:${sha256('something else')}`;
    publish({ digest: other, sums: null });
    const outcome = await run();
    expect(outcome.code).toBe(1);
    expect(outcome.lines.slice(-4)).toEqual([
      `Error: verification failed for ${ASSET}: SHA-256 ${DIGEST} does not match the release digest ${other.slice(7)}. The downloaded data was deleted.`,
      'Run the command again, or download Synora Desktop manually:',
      ...MANUAL,
    ]);
    await expectNothingLeft(outcome);
  });

  it('deletes the data when SHA256SUMS.txt disagrees with the file', async () => {
    const listed = sha256('tampered');
    publish({ sums: checksums({ [ASSET]: listed }) });
    const outcome = await run();
    expect(outcome.code).toBe(1);
    expect(outcome.lines).toContain(
      `Error: verification failed for ${ASSET}: ${CHECKSUMS_ASSET} lists ${listed}, but the file has ${DIGEST}. The downloaded data was deleted.`,
    );
    await expectNothingLeft(outcome);
  });

  it('fails when SHA256SUMS.txt has no entry for the file', async () => {
    publish({ sums: checksums({ [ZIP]: sha256('zip') }) });
    const outcome = await run();
    expect(outcome.code).toBe(1);
    expect(outcome.lines).toContain(
      `Error: verification failed for ${ASSET}: ${CHECKSUMS_ASSET} has no entry for it. The downloaded data was deleted.`,
    );
    await expectNothingLeft(outcome);
  });

  it('fails when SHA256SUMS.txt itself does not match its digest', async () => {
    publish({ sumsDigest: `sha256:${sha256('other sums')}` });
    const outcome = await run();
    expect(outcome.code).toBe(1);
    expect(
      outcome.lines.some((line) =>
        line.startsWith(`Error: verification failed for ${CHECKSUMS_ASSET}: SHA-256`),
      ),
    ).toBe(true);
    expect(served('cdn')).toEqual([BLOB_PATH(CHECKSUMS_ASSET)]);
    await expectNothingLeft(outcome);
  });

  it('fails when SHA256SUMS.txt has no digest', async () => {
    publish({ sumsDigest: null });
    const outcome = await run();
    expect(outcome.code).toBe(1);
    expect(outcome.lines).toContain(
      `Error: verification failed: the release does not publish a SHA-256 digest for ${CHECKSUMS_ASSET}.`,
    );
    expect(served('cdn')).toEqual([]);
  });

  it('aborts a body larger than the listed size without a Content-Length', async () => {
    const bigger = Buffer.concat([BYTES, Buffer.alloc(10)]);
    publish({ serve: (response) => sendBytes(response, bigger, { length: false }) });
    const outcome = await run();
    expect(outcome.code).toBe(1);
    expect(outcome.lines).toContain(
      `Error: verification failed for ${ASSET}: received more than the ${BYTES.length} bytes listed in the release. The downloaded data was deleted.`,
    );
    await expectNothingLeft(outcome);
  });

  it('refuses a Content-Length above the listed size before writing anything', async () => {
    publish({
      serve: (response) => {
        response.writeHead(200, { 'content-length': BYTES.length + 1 });
        response.end(Buffer.concat([BYTES, Buffer.alloc(1)]));
      },
    });
    const outcome = await run();
    expect(outcome.code).toBe(1);
    expect(outcome.lines).toContain(
      `Error: verification failed for ${ASSET}: the server announced ${BYTES.length + 1} bytes, but the release lists ${BYTES.length}. The downloaded data was deleted.`,
    );
    await expectNothingLeft(outcome);
  });

  it('fails on a body shorter than the listed size', async () => {
    publish({ size: BYTES.length + 5, sums: null, digest: `sha256:${DIGEST}` });
    const outcome = await run();
    expect(outcome.code).toBe(1);
    expect(outcome.lines).toContain(
      `Error: verification failed for ${ASSET}: received ${BYTES.length} bytes, but the release lists ${BYTES.length + 5}. The downloaded data was deleted.`,
    );
    await expectNothingLeft(outcome);
  });

  it('reports a connection reset in the middle of the download', async () => {
    publish({
      serve: (response) => {
        response.writeHead(200, { 'content-length': BYTES.length });
        response.write(BYTES.subarray(0, 20_000), () => response.socket?.destroy());
      },
    });
    const outcome = await run();
    expect(outcome.code).toBe(1);
    expect(
      outcome.lines.some((line) =>
        line.startsWith(
          `Error: Cannot download Synora Desktop: network error while downloading ${ASSET} (`,
        ),
      ),
    ).toBe(true);
    await expectNothingLeft(outcome);
  });

  it('times out a stalled download', async () => {
    publish({
      serve: (response) => {
        response.writeHead(200, { 'content-length': BYTES.length });
        response.write(BYTES.subarray(0, 20_000));
      },
    });
    const outcome = await run({ deps: { timeouts: { response: 5000, idle: 150 } } });
    expect(outcome.code).toBe(1);
    expect(outcome.lines).toContain(
      `Error: Cannot download Synora Desktop: network error while downloading ${ASSET} (the connection timed out).`,
    );
    await expectNothingLeft(outcome);
  });

  it('stops at a redirect to a host outside the allowlist without contacting it', async () => {
    publish();
    fixture.route('github', DOWNLOAD_PATH(ASSET), (_request, response) =>
      redirect(response, `${fixture.origin('foreign')}${BLOB_PATH(ASSET)}`),
    );
    const outcome = await run();
    expect(outcome.code).toBe(1);
    expect(outcome.lines).toContain(
      `Error: Cannot download Synora Desktop: the download address ${fixture.origin('foreign')}${BLOB_PATH(ASSET)} is not an allowed GitHub download host; the download was stopped.`,
    );
    expect(served('foreign')).toEqual([]);
    await expectNothingLeft(outcome);
  });

  it('refuses an asset URL outside the allowlist without contacting it', async () => {
    fixture.route('api', API_PATH, (_request, response) =>
      sendJson(response, 200, {
        tag_name: TAG,
        draft: false,
        assets: [
          asset({
            name: ASSET,
            size: BYTES.length,
            digest: `sha256:${DIGEST}`,
            url: `${fixture.origin('foreign')}/x.dmg`,
          }),
        ],
      }),
    );
    const outcome = await run();
    expect(outcome.code).toBe(1);
    expect(served('foreign')).toEqual([]);
    await expectNothingLeft(outcome);
  });

  it('refuses the API host as a download host', async () => {
    publish();
    fixture.route('github', DOWNLOAD_PATH(ASSET), (_request, response) =>
      redirect(response, `${fixture.origin('api')}/asset`),
    );
    const outcome = await run();
    expect(outcome.code).toBe(1);
    expect(served('api')).toEqual([API_PATH]);
  });

  it('stops after more than five redirects', async () => {
    publish();
    fixture.route('github', DOWNLOAD_PATH(ASSET), (_request, response) =>
      redirect(response, `${fixture.origin('cdn')}/loop`),
    );
    fixture.route('cdn', '/loop', (_request, response) =>
      redirect(response, `${fixture.origin('cdn')}/loop`),
    );
    const outcome = await run();
    expect(outcome.code).toBe(1);
    expect(outcome.lines).toContain(
      `Error: Cannot download Synora Desktop: more than ${MAX_REDIRECTS} redirects for ${ASSET}.`,
    );
    expect(served('cdn').filter((path) => path === '/loop')).toHaveLength(MAX_REDIRECTS);
    await expectNothingLeft(outcome);
  });

  it('reports an HTTP error of the asset host', async () => {
    publish();
    fixture.route('cdn', BLOB_PATH(ASSET), (_request, response) => {
      response.writeHead(500);
      response.end();
    });
    const outcome = await run();
    expect(outcome.code).toBe(1);
    expect(outcome.lines).toContain(
      `Error: Cannot download Synora Desktop: HTTP 500 for ${ASSET}.`,
    );
    await expectNothingLeft(outcome);
  });
});

describe('GITHUB_TOKEN (NFR-18)', () => {
  it('is sent only to the API host, never to download hosts or on redirects', async () => {
    publish();
    const outcome = await run({ env: { GITHUB_TOKEN: TOKEN } });
    expect(outcome.code).toBe(0);
    expect(
      fixture.requests.map(({ server, headers }) => [server, headers.authorization ?? null]),
    ).toEqual([
      ['api', `Bearer ${TOKEN}`],
      ['github', null],
      ['cdn', null],
      ['github', null],
      ['cdn', null],
    ]);
    expect(JSON.stringify(fixture.requests.slice(1).map((entry) => entry.headers))).not.toContain(
      TOKEN,
    );
  });

  it('is not sent when it is empty', async () => {
    publish();
    await run({ input: 'n\n', env: { GITHUB_TOKEN: '' } });
    expect(fixture.requests[0]?.headers.authorization).toBeUndefined();
  });
});

describe('saving into the downloads folder (Q-7)', () => {
  it('never overwrites an existing file', async () => {
    publish();
    await writeFile(join(downloads, ASSET), 'old');
    await writeFile(join(downloads, `synora-${VERSION}-arm64 (1).dmg`), 'older');
    const outcome = await run();
    const saved = join(downloads, `synora-${VERSION}-arm64 (2).dmg`);
    expect(outcome.code).toBe(0);
    expect(outcome.lines).toContain(`Downloaded and verified: ${saved}`);
    expect(await readFile(join(downloads, ASSET), 'utf8')).toBe('old');
    expect(await readFile(join(downloads, `synora-${VERSION}-arm64 (1).dmg`), 'utf8')).toBe(
      'older',
    );
    expect(await readFile(saved)).toEqual(BYTES);
    expect(outcome.opened).toEqual([['open', [saved]]]);
  });

  it('copies, re-verifies and removes the temporary file across volumes (EXDEV)', async () => {
    publish();
    const copied: string[] = [];
    const outcome = await run({
      deps: {
        fs: {
          ...nodeFileSystem,
          link: async () => {
            throw Object.assign(new Error('cross-device link'), { code: 'EXDEV' });
          },
          create: async (path) => {
            if (path.startsWith(downloads)) copied.push(path);
            return nodeFileSystem.create(path);
          },
        },
      },
    });
    expect(outcome.code).toBe(0);
    expect(copied).toEqual([join(downloads, ASSET)]);
    expect(await readFile(join(downloads, ASSET))).toEqual(BYTES);
    expect(await tempEntries()).toEqual([]);
  });

  it('keeps existing files when copying across volumes too', async () => {
    publish();
    await writeFile(join(downloads, ASSET), 'old');
    const outcome = await run({
      deps: {
        fs: {
          ...nodeFileSystem,
          link: async () => {
            throw Object.assign(new Error('cross-device link'), { code: 'EXDEV' });
          },
        },
      },
    });
    expect(outcome.code).toBe(0);
    expect(await readFile(join(downloads, ASSET), 'utf8')).toBe('old');
    expect(await readFile(join(downloads, `synora-${VERSION}-arm64 (1).dmg`))).toEqual(BYTES);
  });

  it('deletes a copy whose re-hash does not match', async () => {
    publish();
    const outcome = await run({
      deps: {
        fs: {
          ...nodeFileSystem,
          link: async () => {
            throw Object.assign(new Error('cross-device link'), { code: 'EXDEV' });
          },
          hashFile: async (path) =>
            path.startsWith(downloads) ? sha256('corrupted copy') : nodeFileSystem.hashFile(path),
        },
      },
    });
    expect(outcome.code).toBe(1);
    expect(outcome.lines).toContain(
      `Error: verification failed for ${join(downloads, ASSET)}: the copy does not match the verified download. The copy was deleted.`,
    );
    expect(await downloadEntries()).toEqual([]);
    expect(await tempEntries()).toEqual([]);
  });

  it('deletes a partial copy when the target volume is full', async () => {
    publish();
    let writes = 0;
    const outcome = await run({
      deps: {
        fs: {
          ...nodeFileSystem,
          link: async () => {
            throw Object.assign(new Error('cross-device link'), { code: 'EXDEV' });
          },
          create: async (path) => {
            const file = await nodeFileSystem.create(path);
            if (!path.startsWith(downloads)) return file;
            return {
              write: async (data) => {
                writes += 1;
                if (writes > 1) throw Object.assign(new Error('no space'), { code: 'ENOSPC' });
                return file.write(data);
              },
              close: () => file.close(),
            };
          },
        },
      },
    });
    expect(writes).toBe(2);
    expect(outcome.code).toBe(1);
    expect(outcome.lines).toContain(
      `Error: Cannot save Synora Desktop to ${join(downloads, ASSET)} (ENOSPC).`,
    );
    expect(await downloadEntries()).toEqual([]);
    expect(await tempEntries()).toEqual([]);
  });

  it('names the folder when it is not writable', async () => {
    publish();
    await chmod(downloads, 0o500);
    const outcome = await run();
    expect(outcome.code).toBe(1);
    expect(outcome.lines.slice(-4)).toEqual([
      `Error: Cannot save Synora Desktop to ${join(downloads, ASSET)} (EACCES).`,
      'Free some disk space or make the folder writable, then run the command again, or download Synora Desktop manually:',
      ...MANUAL,
    ]);
    expect(await tempEntries()).toEqual([]);
  });

  it('names the folder when it does not exist', async () => {
    publish();
    const missing = join(root, 'no-such-folder');
    const outcome = await run({ deps: { downloadsDir: missing } });
    expect(outcome.code).toBe(1);
    expect(outcome.lines).toContain(
      `Error: Cannot save Synora Desktop to ${join(missing, ASSET)} (ENOENT).`,
    );
    expect(await tempEntries()).toEqual([]);
  });

  it('removes the temporary directory when the temporary disk is full', async () => {
    publish();
    const outcome = await run({
      deps: {
        fs: {
          ...nodeFileSystem,
          create: async () => ({
            write: async () => {
              throw Object.assign(new Error('no space'), { code: 'ENOSPC' });
            },
            close: async () => undefined,
          }),
        },
      },
    });
    expect(outcome.code).toBe(1);
    expect(
      outcome.lines.some((line) =>
        /^Error: Cannot save Synora Desktop to .*synora-.* \(ENOSPC\)\.$/.test(line),
      ),
    ).toBe(true);
    expect(await tempEntries()).toEqual([]);
    expect(await downloadEntries()).toEqual([]);
  });

  it('reports a temporary directory that cannot be created', async () => {
    publish();
    const outcome = await run({ deps: { tmpdir: join(root, 'missing-tmp') } });
    expect(outcome.code).toBe(1);
    expect(outcome.lines).toContain(
      `Error: Cannot save Synora Desktop to ${join(root, 'missing-tmp')} (ENOENT).`,
    );
  });
});

describe('opener and progress', () => {
  it('prints the verified path and the manual steps when the opener fails, exit 0', async () => {
    publish();
    const saved = join(downloads, ASSET);
    const outcome = await run({ deps: { openFile: async () => 'exited with code 1' } });
    expect(outcome.code).toBe(0);
    expect(outcome.lines.slice(-6)).toEqual([
      `Downloaded and verified: ${saved}`,
      'Could not open the disk image (open exited with code 1). Synora Desktop is not installed yet; to finish:',
      `  0. Open ${saved} in Finder.`,
      '  1. In the disk image window, drag synora to Applications.',
      '  2. Eject the disk image.',
      "  3. Run again: synora open '/Users/me/my notes'",
    ]);
    expect(await readFile(saved)).toEqual(BYTES);
  });

  it('renders progress on a TTY stderr only at the start, the end and every 100 ms', async () => {
    publish({ sums: null });
    const constant = await run({ tty: true });
    const frames = constant.stderr.split('\r').slice(1);
    expect(frames).toEqual([
      `Downloading ${ASSET}: 0.0 MB of 0.3 MB (0%)\u001b[K`,
      `Downloading ${ASSET}: 0.3 MB of 0.3 MB (100%)\u001b[K\n`,
    ]);
    await rm(join(downloads, ASSET));
    let clock = 0;
    const moving = await run({ tty: true, deps: { now: () => (clock += 100) } });
    expect(moving.stderr.split('\r').length - 1).toBeGreaterThan(2);
  });

  it('renders no progress when stderr is not a TTY', async () => {
    publish();
    let clock = 0;
    const outcome = await run({ tty: false, deps: { now: () => (clock += 1000) } });
    expect(outcome.code).toBe(0);
    expect(outcome.stderr).toBe('Download Synora Desktop? (Y/n) ');
  });
});

describe('production endpoints (NFR-18, release channel)', () => {
  it('pins the exact host allowlist and the release API of the repository', () => {
    expect(GITHUB_ENDPOINTS).toEqual({
      releaseApi: 'https://api.github.com/repos/AnnKuts/synora/releases/tags/',
      apiHost: 'api.github.com',
      assetHosts: [
        'github.com',
        'release-assets.githubusercontent.com',
        'objects.githubusercontent.com',
      ],
      protocol: 'https:',
    });
  });

  it('asks the real API for exactly v<cliVersion>, with the token, whatever the environment says', async () => {
    const calls: Array<[string, RequestInit]> = [];
    const lines: string[] = [];
    const code = await offerDownload(
      {
        detection: MISSING,
        version: VERSION,
        rerunArgs: ['open'],
        output: { error: (line) => lines.push(line) },
      },
      {
        env: {
          GITHUB_TOKEN: TOKEN,
          GITHUB_API_URL: 'http://127.0.0.1:1',
          SYNORA_RELEASE_TAG: 'v0.0.1',
          SYNORA_RELEASE_HOST: 'evil.example',
        },
        fetch: async (url, init) => {
          calls.push([url, init]);
          return new Response('{"message":"Not Found"}', { status: 404 });
        },
        tmpdir: temp,
        downloadsDir: downloads,
        stdin: new PassThrough(),
        stderr: Object.assign(new PassThrough(), { isTTY: false }),
        onInterrupt: () => () => undefined,
      },
    );
    expect(code).toBe(69);
    expect(calls.map(([url]) => url)).toEqual([
      `https://api.github.com/repos/AnnKuts/synora/releases/tags/${TAG}`,
    ]);
    const [, init] = calls[0] as [string, RequestInit];
    expect(init.redirect).toBe('manual');
    expect(init.headers).toMatchObject({
      authorization: `Bearer ${TOKEN}`,
      accept: 'application/vnd.github+json',
    });
  });

  it.each([
    ['https://github.com/AnnKuts/synora/releases/download/v1/a.dmg', null],
    ['https://release-assets.githubusercontent.com/x', null],
    ['https://objects.githubusercontent.com/x', null],
    ['http://github.com/x', 'protocol'],
    ['https://api.github.com/x', 'host'],
    ['https://github.com:8443/x', 'host'],
    ['https://github.com.evil.example/x', 'host'],
    ['https://evilgithub.com/x', 'host'],
    ['https://user:pass@github.com/x', 'credentials'],
    ['https://token@github.com/x', 'credentials'],
    ['file:///etc/passwd', 'protocol'],
  ])('checks %s as %s', (url, problem) => {
    expect(checkUrl(new URL(url), GITHUB_ENDPOINTS.protocol, GITHUB_ENDPOINTS.assetHosts)).toBe(
      problem,
    );
  });
});

describe('helpers', () => {
  it.each([
    [0, '0 bytes'],
    [999, '999 bytes'],
    [1000, '1.0 kB (1,000 bytes)'],
    [250_000, '250.0 kB (250,000 bytes)'],
    [117_312_345, '117.3 MB (117,312,345 bytes)'],
    [1_234_567_890, '1.2 GB (1,234,567,890 bytes)'],
  ])('formats %i bytes as %s', (bytes, text) => {
    expect(formatBytes(bytes)).toBe(text);
  });

  it('parses SHA256SUMS.txt in shasum format', () => {
    const a = sha256('a');
    const b = sha256('b');
    expect(
      parseChecksums(`${a}  synora-1-arm64.dmg\n${b.toUpperCase()} *synora 2.zip\r\nnoise\n`),
    ).toEqual(
      new Map([
        ['synora-1-arm64.dmg', a],
        ['synora 2.zip', b],
      ]),
    );
  });

  it('names collisions like Finder', () => {
    expect(candidateName('synora-1-arm64.dmg', 0)).toBe('synora-1-arm64.dmg');
    expect(candidateName('synora-1-arm64.dmg', 2)).toBe('synora-1-arm64 (2).dmg');
    expect(candidateName('README', 1)).toBe('README (1)');
  });

  it('quotes shell words only when needed', () => {
    expect(shellQuote('visualize')).toBe('visualize');
    expect(shellQuote('./notes/a-b_c.md')).toBe('./notes/a-b_c.md');
    expect(shellQuote('my notes')).toBe("'my notes'");
    expect(shellQuote("it's")).toBe(`'it'\\''s'`);
    expect(shellQuote('$HOME')).toBe("'$HOME'");
  });

  it.each<[string, string]>([
    ['', "''"],
    ['=ls', "'=ls'"],
    ['a=b', 'a=b'],
    ['--dir=/v/n', '--dir=/v/n'],
    ['-notes', '-notes'],
    ['~/notes', "'~/notes'"],
    ['a"b', `'a"b'`],
    ['`id`', "'`id`'"],
    ['a\nb', "'a\nb'"],
    ['a\\b', "'a\\b'"],
    ['*', "'*'"],
    ['a;b', "'a;b'"],
    ['Нотатки', "'Нотатки'"],
    ['é', "'é'"],
  ])('quotes %j for POSIX shells as %j', (value, quoted) => {
    expect(shellQuote(value)).toBe(quoted);
    expect(macOSArm64.quote(value)).toBe(quoted);
    expect(linuxX64.quote(value)).toBe(quoted);
  });
});

describe('CP-C fix round', () => {
  const EXDEV = async (): Promise<void> => {
    throw Object.assign(new Error('cross-device link'), { code: 'EXDEV' });
  };
  const tempAsset = (path: string): boolean => path.startsWith(temp) && path.endsWith(ASSET);

  async function expectNothingSaved(outcome: Outcome): Promise<void> {
    expect(await tempEntries()).toEqual([]);
    expect(await downloadEntries()).toEqual([]);
    expect(outcome.opened).toEqual([]);
  }

  describe('SF-1: short writes and the file on disk (NFR-18)', () => {
    it('keeps writing until every byte of a short write is on disk', async () => {
      publish();
      let writes = 0;
      const outcome = await run({
        deps: {
          fs: {
            ...nodeFileSystem,
            create: async (path) => {
              const file = await nodeFileSystem.create(path);
              return {
                write: async (data) => {
                  writes += 1;
                  return file.write(data.subarray(0, 1000));
                },
                close: () => file.close(),
              };
            },
          },
        },
      });
      expect(outcome.code).toBe(0);
      expect(writes).toBeGreaterThanOrEqual(BYTES.length / 1000);
      expect(await readFile(join(downloads, ASSET))).toEqual(BYTES);
    });

    it('fails closed when a write makes no progress', async () => {
      publish();
      const outcome = await run({
        deps: {
          fs: {
            ...nodeFileSystem,
            create: async (path) => {
              const file = await nodeFileSystem.create(path);
              if (!tempAsset(path)) return file;
              return { write: async () => 0, close: () => file.close() };
            },
          },
        },
      });
      expect(outcome.code).toBe(1);
      expect(
        outcome.lines.some((line) =>
          /^Error: Cannot save Synora Desktop to .*synora-.*\.dmg \(no data was written\)\.$/.test(
            line,
          ),
        ),
      ).toBe(true);
      await expectNothingSaved(outcome);
    });

    it('fails closed when a write reports fewer bytes than it wrote', async () => {
      publish();
      const outcome = await run({
        deps: {
          fs: {
            ...nodeFileSystem,
            create: async (path) => {
              const file = await nodeFileSystem.create(path);
              if (!tempAsset(path)) return file;
              return {
                write: async (data) => Math.max(1, (await file.write(data)) - 1),
                close: () => file.close(),
              };
            },
          },
        },
      });
      expect(outcome.code).toBe(1);
      const line = outcome.lines.find((entry) =>
        entry.startsWith(`Error: verification failed for ${ASSET}: the saved file has `),
      );
      expect(line).toMatch(
        new RegExp(
          `^Error: verification failed for ${ASSET.replace(/\./g, '\\.')}: the saved file has \\d+ bytes, but the release lists ${BYTES.length}\\. The downloaded data was deleted\\.$`,
        ),
      );
      expect(line).not.toContain(`has ${BYTES.length} bytes`);
      await expectNothingSaved(outcome);
    });

    it('fails closed when the file on disk differs from the downloaded bytes', async () => {
      publish();
      const outcome = await run({
        deps: {
          fs: {
            ...nodeFileSystem,
            create: async (path) => {
              const file = await nodeFileSystem.create(path);
              if (!tempAsset(path)) return file;
              return {
                write: async (data) => {
                  const altered = Uint8Array.from(data);
                  altered[0] = (altered[0] as number) ^ 0xff;
                  return file.write(altered);
                },
                close: () => file.close(),
              };
            },
          },
        },
      });
      expect(outcome.code).toBe(1);
      const line = outcome.lines.find((entry) =>
        entry.startsWith(`Error: verification failed for ${ASSET}: the saved file has SHA-256 `),
      );
      expect(line).toMatch(
        new RegExp(
          `^Error: verification failed for ${ASSET.replace(/\./g, '\\.')}: the saved file has SHA-256 [0-9a-f]{64}, but the release digest is ${DIGEST}\\. The downloaded data was deleted\\.$`,
        ),
      );
      expect(line).not.toContain(`SHA-256 ${DIGEST}`);
      await expectNothingSaved(outcome);
    });

    it('fails closed when the temporary file cannot be read back', async () => {
      publish();
      const outcome = await run({
        deps: {
          fs: {
            ...nodeFileSystem,
            hashFile: async (path) => {
              if (tempAsset(path)) throw Object.assign(new Error('io'), { code: 'EIO' });
              return nodeFileSystem.hashFile(path);
            },
          },
        },
      });
      expect(outcome.code).toBe(1);
      expect(outcome.lines).toContain(
        `Error: verification failed for ${ASSET}: the saved file cannot be read back (EIO). The downloaded data was deleted.`,
      );
      await expectNothingSaved(outcome);
    });
  });

  describe('SF-2: only files this process created are deleted (Q-7)', () => {
    const OLD = syntheticBytes(4096, 3);
    const SECOND = `synora-${VERSION}-arm64 (1).dmg`;

    it('keeps an existing file when the copy source cannot be opened (EXDEV, EMFILE)', async () => {
      publish();
      await writeFile(join(downloads, ASSET), OLD);
      const created: string[] = [];
      const outcome = await run({
        deps: {
          fs: {
            ...nodeFileSystem,
            link: EXDEV,
            create: async (path) => {
              if (path.startsWith(downloads)) created.push(path);
              return nodeFileSystem.create(path);
            },
            read: (path) =>
              path.startsWith(temp)
                ? (async function* () {
                    yield* [];
                    throw Object.assign(new Error('too many files'), { code: 'EMFILE' });
                  })()
                : nodeFileSystem.read(path),
          },
        },
      });
      expect(outcome.code).toBe(1);
      expect(outcome.lines).toContain(
        `Error: Cannot save Synora Desktop to ${join(downloads, SECOND)} (EMFILE).`,
      );
      expect(created).toEqual([join(downloads, ASSET), join(downloads, SECOND)]);
      expect(await downloadEntries()).toEqual([ASSET]);
      expect(await readFile(join(downloads, ASSET))).toEqual(OLD);
      expect(await tempEntries()).toEqual([]);
      expect(outcome.opened).toEqual([]);
    });

    it('removes its own partial copy and keeps the existing file when reading fails midway', async () => {
      publish();
      await writeFile(join(downloads, ASSET), OLD);
      let written = 0;
      const outcome = await run({
        deps: {
          fs: {
            ...nodeFileSystem,
            link: EXDEV,
            create: async (path) => {
              const file = await nodeFileSystem.create(path);
              if (!path.startsWith(downloads)) return file;
              return {
                write: async (data) => {
                  const count = await file.write(data);
                  written += count;
                  return count;
                },
                close: () => file.close(),
              };
            },
            read: (path) =>
              path.startsWith(temp)
                ? (async function* () {
                    yield BYTES.subarray(0, 1000);
                    throw Object.assign(new Error('io'), { code: 'EIO' });
                  })()
                : nodeFileSystem.read(path),
          },
        },
      });
      expect(outcome.code).toBe(1);
      expect(written).toBe(1000);
      expect(outcome.lines).toContain(
        `Error: Cannot save Synora Desktop to ${join(downloads, SECOND)} (EIO).`,
      );
      expect(await downloadEntries()).toEqual([ASSET]);
      expect(await readFile(join(downloads, ASSET))).toEqual(OLD);
      expect(await tempEntries()).toEqual([]);
    });

    it('never deletes a destination it could not create', async () => {
      publish();
      await writeFile(join(downloads, ASSET), OLD);
      const unlinked: string[] = [];
      const outcome = await run({
        deps: {
          fs: {
            ...nodeFileSystem,
            link: EXDEV,
            create: async (path) => {
              if (path.startsWith(downloads)) {
                throw Object.assign(new Error('denied'), { code: 'EACCES' });
              }
              return nodeFileSystem.create(path);
            },
            unlink: async (path) => {
              unlinked.push(path);
              await nodeFileSystem.unlink(path);
            },
          },
        },
      });
      expect(outcome.code).toBe(1);
      expect(outcome.lines).toContain(
        `Error: Cannot save Synora Desktop to ${join(downloads, ASSET)} (EACCES).`,
      );
      expect(unlinked).toEqual([]);
      expect(await readFile(join(downloads, ASSET))).toEqual(OLD);
    });
  });

  describe('SF-3: install steps come from the platform adapter (D-110)', () => {
    const fake: PlatformAdapter = {
      ...macOSArm64,
      installSteps: (path, rerun, state) => [`steps ${JSON.stringify(state)}`, path, rerun],
    };
    const RERUN = "synora open '/Users/me/my notes'";

    it.each([
      [null, { opened: true }],
      ['exited with code 1', { opened: false, problem: 'open exited with code 1' }],
    ])('prints the adapter steps when the opener reports %j', async (problem, state) => {
      publish();
      const saved = join(downloads, ASSET);
      const outcome = await run({
        deps: { platforms: { 'darwin-arm64': fake }, openFile: async () => problem },
      });
      expect(outcome.code).toBe(0);
      expect(outcome.lines.slice(-4)).toEqual([
        `Downloaded and verified: ${saved}`,
        `steps ${JSON.stringify(state)}`,
        saved,
        RERUN,
      ]);
      const after = outcome.lines.slice(outcome.lines.indexOf(`Downloaded and verified: ${saved}`));
      expect(after.join('\n')).not.toMatch(/disk image|Finder|Applications|Eject/);
    });

    it('keeps the macOS wording for every opener outcome', () => {
      const tail = [
        '  1. In the disk image window, drag synora to Applications.',
        '  2. Eject the disk image.',
        `  3. Run again: ${RERUN}`,
      ];
      expect(macOSArm64.installSteps('/d/x.dmg', RERUN, { opened: true })).toEqual([
        'Synora Desktop is not installed yet. The disk image was opened; to finish:',
        ...tail,
      ]);
      expect(
        macOSArm64.installSteps('/d/x.dmg', RERUN, { opened: false, problem: 'open failed' }),
      ).toEqual([
        'Could not open the disk image (open failed). Synora Desktop is not installed yet; to finish:',
        '  0. Open /d/x.dmg in Finder.',
        ...tail,
      ]);
      expect(macOSArm64.installSteps('/d/x.dmg', RERUN, { opened: false, problem: null })).toEqual([
        'Synora Desktop is not installed yet; to finish:',
        '  0. Open /d/x.dmg in Finder.',
        ...tail,
      ]);
    });
  });

  describe('N-1: Ctrl+C after the download', () => {
    function interruptible() {
      let fire: () => void = () => undefined;
      return {
        onInterrupt: (trigger: () => void) => {
          fire = trigger;
        },
        fire: () => fire(),
      };
    }

    it('removes its own partial copy and exits 130 when interrupted during the cross-volume copy', async () => {
      publish();
      const signal = interruptible();
      let chunks = 0;
      const outcome = await run({
        onInterrupt: signal.onInterrupt,
        deps: {
          fs: {
            ...nodeFileSystem,
            link: EXDEV,
            read: (path) =>
              (async function* () {
                for await (const chunk of nodeFileSystem.read(path)) {
                  chunks += 1;
                  if (chunks === 2) signal.fire();
                  yield chunk;
                }
              })(),
          },
        },
      });
      expect(outcome.code).toBe(130);
      expect(chunks).toBe(2);
      expect(outcome.lines.at(-1)).toBe('Interrupted; nothing was saved.');
      await expectNothingSaved(outcome);
    });

    it('deletes the copy and exits 130 when interrupted during its re-hash', async () => {
      publish();
      const signal = interruptible();
      const outcome = await run({
        onInterrupt: signal.onInterrupt,
        deps: {
          fs: {
            ...nodeFileSystem,
            link: EXDEV,
            hashFile: async (path) => {
              const hex = await nodeFileSystem.hashFile(path);
              if (path.startsWith(downloads)) signal.fire();
              return hex;
            },
          },
        },
      });
      expect(outcome.code).toBe(130);
      expect(outcome.lines.at(-1)).toBe('Interrupted; nothing was saved.');
      await expectNothingSaved(outcome);
    });

    it('saves nothing and exits 130 when interrupted during the re-hash of the temporary file', async () => {
      publish();
      const signal = interruptible();
      const outcome = await run({
        onInterrupt: signal.onInterrupt,
        deps: {
          fs: {
            ...nodeFileSystem,
            hashFile: async (path) => {
              const hex = await nodeFileSystem.hashFile(path);
              if (tempAsset(path)) signal.fire();
              return hex;
            },
          },
        },
      });
      expect(outcome.code).toBe(130);
      expect(outcome.lines.at(-1)).toBe('Interrupted; nothing was saved.');
      await expectNothingSaved(outcome);
    });

    const KEPT = (saved: string) => [
      `Downloaded and verified: ${saved}`,
      'Interrupted; the verified download was kept.',
      'Synora Desktop is not installed yet; to finish:',
      `  0. Open ${saved} in Finder.`,
      '  1. In the disk image window, drag synora to Applications.',
      '  2. Eject the disk image.',
      "  3. Run again: synora open '/Users/me/my notes'",
    ];

    it('keeps the placed file, skips the opener and exits 130 when interrupted right after placing', async () => {
      publish();
      const signal = interruptible();
      const saved = join(downloads, ASSET);
      const outcome = await run({
        onInterrupt: signal.onInterrupt,
        deps: {
          fs: {
            ...nodeFileSystem,
            link: async (source, target) => {
              await nodeFileSystem.link(source, target);
              signal.fire();
            },
          },
        },
      });
      expect(outcome.code).toBe(130);
      expect(outcome.opened).toEqual([]);
      expect(outcome.lines.slice(-7)).toEqual(KEPT(saved));
      expect(await readFile(saved)).toEqual(BYTES);
      expect(await tempEntries()).toEqual([]);
    });

    it('keeps a verified cross-volume copy and exits 130 when interrupted after it is placed', async () => {
      publish();
      const signal = interruptible();
      const saved = join(downloads, ASSET);
      const outcome = await run({
        onInterrupt: signal.onInterrupt,
        deps: {
          fs: { ...nodeFileSystem, link: EXDEV },
          openFile: async () => {
            signal.fire();
            return null;
          },
        },
      });
      expect(outcome.code).toBe(130);
      expect(outcome.lines.slice(-7)).toEqual(KEPT(saved));
      expect(await readFile(saved)).toEqual(BYTES);
      expect(await downloadEntries()).toEqual([ASSET]);
      expect(await tempEntries()).toEqual([]);
    });

    it('prints the saved path and the steps and exits 130 when interrupted while the opener runs', async () => {
      publish();
      const signal = interruptible();
      const saved = join(downloads, ASSET);
      const calls: string[][] = [];
      const outcome = await run({
        onInterrupt: signal.onInterrupt,
        deps: {
          openFile: async (command, args) => {
            calls.push([command, ...args]);
            signal.fire();
            return null;
          },
        },
      });
      expect(outcome.code).toBe(130);
      expect(calls).toEqual([['open', saved]]);
      expect(outcome.lines.slice(-7)).toEqual(KEPT(saved));
      expect(await readFile(saved)).toEqual(BYTES);
    });
  });

  describe('N-2: SHA256SUMS.txt digest is checked before the prompt', () => {
    it.each([
      [null, ''],
      ['sha512:abc', ' (found "sha512:abc")'],
      ['', ' (found "")'],
    ])('fails before prompting when its digest is %j', async (sumsDigest, found) => {
      publish({ sumsDigest });
      const outcome = await run();
      expect(outcome.code).toBe(1);
      expect(outcome.lines.slice(1)).toEqual([
        `Error: verification failed: the release does not publish a SHA-256 digest for ${CHECKSUMS_ASSET}${found}.`,
        'Nothing was downloaded. Download Synora Desktop manually and check it yourself:',
        ...MANUAL,
      ]);
      expect(outcome.stderr).toBe('');
      expect(outcome.temps).toEqual([]);
      expect(served('github')).toEqual([]);
      expect(served('cdn')).toEqual([]);
    });
  });

  describe('N-3: missing download address', () => {
    it.each([
      ['missing', ASSET, undefined],
      ['empty', ASSET, ''],
      ['missing', CHECKSUMS_ASSET, undefined],
    ])('names a %s address of %s without printing an empty URL', async (_kind, name, url) => {
      const sums = checksums({ [ASSET]: DIGEST });
      const assets = [
        { ...asset({ name: ASSET, size: BYTES.length, digest: `sha256:${DIGEST}` }) },
        {
          ...asset({
            name: CHECKSUMS_ASSET,
            size: Buffer.byteLength(sums),
            digest: `sha256:${sha256(sums)}`,
          }),
        },
      ].map((entry) => {
        if (entry.name !== name) return entry;
        const { browser_download_url: _dropped, ...rest } = entry;
        return url === undefined ? rest : { ...rest, browser_download_url: url };
      });
      fixture.route('api', API_PATH, (_request, response) =>
        sendJson(response, 200, { tag_name: TAG, draft: false, assets }),
      );
      const outcome = await run();
      expect(outcome.code).toBe(1);
      expect(outcome.lines.slice(1)).toEqual([
        `Error: Cannot download Synora Desktop: release ${TAG} lists no download address for ${name}.`,
        'Nothing was downloaded. Download Synora Desktop manually:',
        ...MANUAL,
      ]);
      expect(outcome.lines.join('\n')).not.toContain('address  ');
      expect(outcome.stderr).toBe('');
      expect(outcome.temps).toEqual([]);
      expect(served('github')).toEqual([]);
    });
  });

  describe('N-5: secondary rate limit', () => {
    it.each([
      [403, { 'retry-after': '60', 'x-ratelimit-remaining': '4999' }],
      [429, { 'retry-after': '60', 'x-ratelimit-reset': '1767225600' }],
    ])(
      'reports HTTP %i with retry-after as the rate limit with the retry time and the token hint',
      async (status, headers) => {
        fixture.route('api', API_PATH, (_request, response) => {
          response.writeHead(status, headers);
          response.end('{"message":"You have exceeded a secondary rate limit"}');
        });
        const outcome = await run();
        expect(outcome.code).toBe(1);
        expect(outcome.lines.slice(1)).toEqual([
          `Error: Cannot download Synora Desktop: the GitHub API rate limit is exhausted (HTTP ${status}).`,
          'Try again after 1970-01-01T00:01:00.000Z (in 60 seconds). Set GITHUB_TOKEN to a GitHub token to raise the limit, or download Synora Desktop manually:',
          ...MANUAL,
        ]);
      },
    );

    it('accepts an HTTP date in retry-after', async () => {
      fixture.route('api', API_PATH, (_request, response) => {
        response.writeHead(403, { 'retry-after': 'Fri, 01 Jan 2027 00:00:00 GMT' });
        response.end('{}');
      });
      const outcome = await run();
      expect(outcome.code).toBe(1);
      expect(outcome.lines[2]).toBe(
        'Try again after 2027-01-01T00:00:00.000Z. Set GITHUB_TOKEN to a GitHub token to raise the limit, or download Synora Desktop manually:',
      );
    });
  });

  describe('huge Retry-After values (CP-C nit, DST-L3)', () => {
    const tail =
      ' Set GITHUB_TOKEN to a GitHub token to raise the limit, or download Synora Desktop manually:';
    it.each<[string, number, Record<string, string>, string]>([
      ['20 digits', 429, { 'retry-after': '99999999999999999999' }, 'Try again later.'],
      ['400 digits', 403, { 'retry-after': '9'.repeat(400) }, 'Try again later.'],
      [
        'one second past the last valid date',
        429,
        { 'retry-after': '8640000000001' },
        'Try again later.',
      ],
      [
        'the last valid date',
        429,
        { 'retry-after': '8640000000000' },
        'Try again after +275760-09-13T00:00:00.000Z (in 8640000000000 seconds).',
      ],
      [
        'a huge value with a usable reset time',
        403,
        {
          'retry-after': '99999999999999999999',
          'x-ratelimit-remaining': '0',
          'x-ratelimit-reset': '1767225600',
        },
        'The limit resets at 2026-01-01T00:00:00.000Z.',
      ],
      [
        'a huge value and a huge reset time',
        403,
        {
          'retry-after': '1'.repeat(30),
          'x-ratelimit-remaining': '0',
          'x-ratelimit-reset': '1e300',
        },
        'Try again later.',
      ],
      [
        'a huge reset time alone',
        403,
        { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '8640000000001' },
        'Try again later.',
      ],
    ])(
      'reports the rate limit with a valid time for %s, never a network error',
      async (_case, status, headers, when) => {
        fixture.route('api', API_PATH, (_request, response) => {
          response.writeHead(status, headers);
          response.end('{}');
        });
        const outcome = await run();
        expect(outcome.code).toBe(1);
        expect(outcome.lines.slice(1)).toEqual([
          `Error: Cannot download Synora Desktop: the GitHub API rate limit is exhausted (HTTP ${status}).`,
          `${when}${tail}`,
          ...MANUAL,
        ]);
        expect(outcome.lines.join('\n')).not.toMatch(/Invalid|network error/);
        expect(served('github')).toEqual([]);
      },
    );
  });

  describe('N-4: release metadata size cap', () => {
    it.each([true, false])(
      'refuses metadata larger than the cap (Content-Length: %s)',
      async (length) => {
        const body = Buffer.alloc(METADATA_LIMIT + 1, 0x20);
        fixture.route('api', API_PATH, (_request, response) =>
          sendBytes(response, body, { chunk: 1_000_000, length }),
        );
        const outcome = await run();
        expect(outcome.code).toBe(1);
        expect(outcome.lines.slice(1)).toEqual([
          `Error: Cannot download Synora Desktop: the metadata of release ${TAG} is larger than 5.0 MB (5,000,000 bytes).`,
          'Download Synora Desktop manually:',
          ...MANUAL,
        ]);
        expect(outcome.stderr).toBe('');
      },
    );

    it('accepts metadata of exactly the cap', async () => {
      const json = JSON.stringify({
        tag_name: TAG,
        draft: false,
        assets: [asset({ name: ASSET, size: BYTES.length, digest: `sha256:${DIGEST}` })],
      });
      const body = Buffer.concat([
        Buffer.from(json),
        Buffer.alloc(METADATA_LIMIT - Buffer.byteLength(json), 0x20),
      ]);
      fixture.route('api', API_PATH, (_request, response) =>
        sendBytes(response, body, { chunk: 1_000_000, length: false }),
      );
      const outcome = await run({ input: 'n\n' });
      expect(outcome.code).toBe(69);
      expect(outcome.lines).toEqual([
        ...INTRO,
        ...PROMPT_LINES,
        'Not downloading. Install Synora Desktop from the release page:',
        ...MANUAL,
      ]);
    });
  });
});

describe('Q-13 mutation follow-up', () => {
  const EXDEV = async (): Promise<void> => {
    throw Object.assign(new Error('cross-device link'), { code: 'EXDEV' });
  };
  const tempAsset = (path: string): boolean => path.startsWith(temp) && path.endsWith(ASSET);
  const tempSums = (path: string): boolean =>
    path.startsWith(temp) && path.endsWith(CHECKSUMS_ASSET);
  const pause = (milliseconds: number) =>
    new Promise((resolve) => setTimeout(resolve, milliseconds));

  function interruptible() {
    let fire: () => void = () => undefined;
    return {
      onInterrupt: (trigger: () => void) => {
        fire = trigger;
      },
      fire: () => fire(),
    };
  }

  function releaseWith(assets: unknown[]) {
    fixture.route('api', API_PATH, (_request, response) =>
      sendJson(response, 200, { tag_name: TAG, draft: false, assets }),
    );
  }

  const MAIN = () => asset({ name: ASSET, size: BYTES.length, digest: `sha256:${DIGEST}` });

  const DECLINED = [
    ...INTRO,
    ...PROMPT_LINES,
    'Not downloading. Install Synora Desktop from the release page:',
    ...MANUAL,
  ];

  async function expectNothingSaved(outcome: Outcome): Promise<void> {
    expect(await tempEntries()).toEqual([]);
    expect(await downloadEntries()).toEqual([]);
    expect(outcome.opened).toEqual([]);
  }

  describe('production boundaries', () => {
    it('saves into ~/Downloads and uses the system temporary directory and timeouts', () => {
      const system = systemDownload();
      expect(system.downloadsDir).toBe(join(homedir(), 'Downloads'));
      expect(system.tmpdir).toBe(tmpdir());
      expect(system.env).toBe(process.env);
      expect(system.endpoints).toBe(GITHUB_ENDPOINTS);
      expect(system.timeouts).toEqual({ response: 30_000, idle: 60_000 });
    });

    it('uses terminal mode for the prompt only when stdin is a TTY', () => {
      const original = Object.getOwnPropertyDescriptor(process.stdin, 'isTTY');
      try {
        for (const [value, terminal] of [
          [true, true],
          [undefined, false],
          [false, false],
        ] as const) {
          Object.defineProperty(process.stdin, 'isTTY', {
            value,
            configurable: true,
            writable: true,
          });
          expect(systemDownload().terminal).toBe(terminal);
        }
      } finally {
        if (original === undefined) {
          delete (process.stdin as { isTTY?: boolean }).isTTY;
        } else {
          Object.defineProperty(process.stdin, 'isTTY', original);
        }
      }
    });

    it('listens for SIGINT while the offer runs and stops listening afterwards', () => {
      const before = process.listeners('SIGINT');
      const calls: string[] = [];
      const off = systemDownload().onInterrupt(() => calls.push('interrupt'));
      const added = process.listeners('SIGINT').filter((listener) => !before.includes(listener));
      expect(added).toHaveLength(1);
      (added[0] as () => void)();
      expect(calls).toEqual(['interrupt']);
      off();
      expect(process.listeners('SIGINT')).toEqual(before);
    });

    it('rejects when a file cannot be hashed instead of waiting forever', async () => {
      const path = join(root, 'present.bin');
      await writeFile(path, BYTES);
      expect(await nodeFileSystem.hashFile(path)).toBe(DIGEST);
      await expect(nodeFileSystem.hashFile(join(root, 'absent.bin'))).rejects.toMatchObject({
        code: 'ENOENT',
      });
    });
  });

  describe('system opener', () => {
    const open = (command: string, args: string[]) => systemDownload().openFile(command, args);

    it.each<[string, string[], string | null]>([
      ['exit 0', ['-e', ''], null],
      ['exit 3', ['-e', 'process.exit(3)'], 'exited with code 3'],
      [
        'a signal',
        ['-e', "process.kill(process.pid, 'SIGTERM'); setTimeout(() => undefined, 10000)"],
        'was terminated by SIGTERM',
      ],
      ['a large output', ['-e', 'process.stdout.write("x".repeat(4000000))'], null],
    ])('reports %s', async (_case, args, expected) => {
      expect(await open(process.execPath, args)).toBe(expected);
    });

    it('reports the error code of a command that cannot be started', async () => {
      expect(await open(join(root, 'no-such-opener'), [])).toBe('ENOENT');
      expect(await open('bad\u0000name', [])).toBe('ERR_INVALID_ARG_VALUE');
    });
  });

  describe('release metadata', () => {
    it.each([
      [
        'a foreign host',
        (endpoints: ReturnType<Fixture['endpoints']>) => ({
          ...endpoints,
          releaseApi: `${fixture.origin('foreign')}/repos/AnnKuts/synora/releases/tags/`,
        }),
      ],
      [
        'a protocol other than the pinned one',
        (endpoints: ReturnType<Fixture['endpoints']>) => ({
          ...endpoints,
          protocol: 'https:',
        }),
      ],
    ])('refuses a release API address on %s without any request', async (_case, change) => {
      publish();
      const outcome = await run({ deps: { endpoints: change(fixture.endpoints()) } });
      expect(outcome.code).toBe(1);
      expect(outcome.lines).toEqual([
        ...INTRO,
        'Error: the release metadata address is not allowed.',
      ]);
      expect(outcome.fetched).toEqual([]);
      expect(fixture.requests).toEqual([]);
    });

    it('sends the GitHub API headers, no token when GITHUB_TOKEN is unset, and plain headers to download hosts', async () => {
      publish();
      const outcome = await run();
      expect(outcome.code).toBe(0);
      const [api, ...downloadRequests] = fixture.requests;
      expect(api?.headers).toMatchObject({
        accept: 'application/vnd.github+json',
        'x-github-api-version': '2022-11-28',
        'user-agent': `synora-cli/${VERSION}`,
      });
      expect(api?.headers.authorization).toBeUndefined();
      expect(downloadRequests).toHaveLength(4);
      for (const request of downloadRequests) {
        expect(request.headers).toMatchObject({
          accept: 'application/octet-stream',
          'user-agent': `synora-cli/${VERSION}`,
        });
        expect(request.headers.authorization).toBeUndefined();
      }
    });

    it('treats a successful answer with no remaining rate limit as a normal release', async () => {
      const body = JSON.stringify({ tag_name: TAG, draft: false, assets: [MAIN()] });
      fixture.route('api', API_PATH, (_request, response) => {
        response.writeHead(200, {
          'content-type': 'application/json',
          'x-ratelimit-remaining': '0',
        });
        response.end(body);
      });
      const outcome = await run({ input: 'n\n' });
      expect(outcome.code).toBe(69);
      expect(outcome.lines).toEqual(DECLINED);
    });

    it.each<[string, number, Record<string, string>]>([
      ['no reset time', 403, { 'x-ratelimit-remaining': '0' }],
      [
        'an infinite reset time',
        403,
        { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': 'Infinity' },
      ],
      ['a zero reset time', 403, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '0' }],
      ['retry-after with a leading letter', 429, { 'retry-after': 'x1' }],
      ['retry-after with a trailing word', 429, { 'retry-after': '60abc' }],
    ])('says "Try again later." for a rate limit with %s', async (_case, status, headers) => {
      fixture.route('api', API_PATH, (_request, response) => {
        response.writeHead(status, headers);
        response.end('{}');
      });
      const outcome = await run();
      expect(outcome.code).toBe(1);
      expect(outcome.lines.slice(1)).toEqual([
        `Error: Cannot download Synora Desktop: the GitHub API rate limit is exhausted (HTTP ${status}).`,
        'Try again later. Set GITHUB_TOKEN to a GitHub token to raise the limit, or download Synora Desktop manually:',
        ...MANUAL,
      ]);
    });

    it.each<[number, NodeJS.ProcessEnv]>([
      [401, {}],
      [500, { GITHUB_TOKEN: TOKEN }],
      [403, { GITHUB_TOKEN: TOKEN }],
    ])('gives no token hint for HTTP %i with env %j', async (status, env) => {
      fixture.route('api', API_PATH, (_request, response) => {
        response.writeHead(status);
        response.end('{}');
      });
      const outcome = await run({ env });
      expect(outcome.code).toBe(1);
      expect(outcome.lines.slice(1)).toEqual([
        `Error: Cannot download Synora Desktop: GitHub answered HTTP ${status} for release ${TAG}.`,
        'Run the command again later, or download Synora Desktop manually:',
        ...MANUAL,
      ]);
    });

    it('prints the full advice for unexpected metadata', async () => {
      fixture.route('api', API_PATH, (_request, response) => {
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end('not json');
      });
      const outcome = await run();
      expect(outcome.code).toBe(1);
      expect(outcome.lines.slice(1)).toEqual([
        `Error: Cannot download Synora Desktop: GitHub returned unexpected metadata for release ${TAG}.`,
        'Download Synora Desktop manually:',
        ...MANUAL,
      ]);
    });

    it.each<[string, unknown]>([
      ['null', null],
      ['a numeric name', { name: 7, size: 1, digest: null }],
      ['a negative size', { name: 'notes.txt', size: -1, digest: null }],
      ['a numeric digest', { name: 'notes.txt', size: 1, digest: 5 }],
    ])('rejects a release with one asset that is %s', async (_case, extra) => {
      releaseWith([MAIN(), extra]);
      const outcome = await run();
      expect(outcome.code).toBe(1);
      expect(outcome.lines.slice(1)).toEqual([
        `Error: Cannot download Synora Desktop: GitHub returned unexpected metadata for release ${TAG}.`,
        'Download Synora Desktop manually:',
        ...MANUAL,
      ]);
      expect(outcome.stderr).toBe('');
    });

    it.each<[string, unknown]>([
      ['an empty file', { name: 'empty.txt', size: 0, digest: `sha256:${sha256('')}` }],
      ['a file without a digest field', { name: 'notes.txt', size: 3 }],
    ])('accepts a release that also lists %s', async (_case, extra) => {
      releaseWith([MAIN(), extra]);
      const outcome = await run({ input: 'n\n' });
      expect(outcome.code).toBe(69);
      expect(outcome.lines).toEqual(DECLINED);
    });

    it('refuses an announced oversize body at once, without waiting for it', async () => {
      fixture.route('api', API_PATH, (_request, response) => {
        response.writeHead(200, { 'content-length': METADATA_LIMIT + 1 });
        response.write('{');
      });
      const outcome = await run({ deps: { timeouts: { response: 1500, idle: 1500 } } });
      expect(outcome.code).toBe(1);
      expect(outcome.lines[1]).toBe(
        `Error: Cannot download Synora Desktop: the metadata of release ${TAG} is larger than 5.0 MB (5,000,000 bytes).`,
      );
    });

    it('accepts metadata whose Content-Length is exactly the cap', async () => {
      const json = JSON.stringify({ tag_name: TAG, draft: false, assets: [MAIN()] });
      const body = Buffer.concat([
        Buffer.from(json),
        Buffer.alloc(METADATA_LIMIT - Buffer.byteLength(json), 0x20),
      ]);
      fixture.route('api', API_PATH, (_request, response) =>
        sendBytes(response, body, { chunk: 1_000_000, length: true }),
      );
      const outcome = await run({ input: 'n\n' });
      expect(outcome.code).toBe(69);
      expect(outcome.lines).toEqual(DECLINED);
    });

    it.each<[string, string[], string]>([
      ['none', [], 'none'],
      ['all names', [ZIP, 'notes.txt'], `${ZIP}, notes.txt`],
    ])('lists %s when the platform asset is missing', async (_case, names, files) => {
      releaseWith(names.map((name) => asset({ name, size: 1, digest: null })));
      const outcome = await run();
      expect(outcome.code).toBe(69);
      expect(outcome.lines.slice(1)).toEqual([
        `Error: Synora Desktop is not available: release ${TAG} has no file for darwin-arm64 (expected ${ASSET}).`,
        `Files in the release: ${files}`,
        ...MANUAL,
      ]);
    });

    it('explains that there is no build for a platform without an adapter', async () => {
      publish();
      const outcome = await run({ detection: { ...MISSING, platform: 'plan9-mips' } });
      expect(outcome.code).toBe(69);
      expect(outcome.lines).toEqual(['Error: there is no Synora Desktop build for plan9-mips.']);
      expect(outcome.fetched).toEqual([]);
      expect(outcome.stderr).toBe('');
    });
  });

  describe('digests and checksums', () => {
    it.each([`xsha256:${DIGEST}`, `sha256:${DIGEST}ff`])(
      'fails closed on a digest with extra characters %j',
      async (digest) => {
        publish({ digest });
        const outcome = await run();
        expect(outcome.code).toBe(1);
        expect(outcome.lines[1]).toBe(
          `Error: verification failed: the release does not publish a SHA-256 digest for ${ASSET} (found "${digest}").`,
        );
        expect(served('cdn')).toEqual([]);
        await expectNothingSaved(outcome);
      },
    );

    it('reads only whole shasum lines from SHA256SUMS.txt', () => {
      const hex = sha256('a');
      expect(
        parseChecksums(
          [`0${hex}  a.dmg`, `x${hex}  b.dmg`, `${hex}  c.dmg\rd.dmg`, `${hex}  e.dmg`].join('\n'),
        ),
      ).toEqual(new Map([['e.dmg', hex]]));
    });

    it('treats a password without a user name as credentials', () => {
      expect(
        checkUrl(
          new URL('https://:secret@github.com/x'),
          GITHUB_ENDPOINTS.protocol,
          GITHUB_ENDPOINTS.assetHosts,
        ),
      ).toBe('credentials');
    });
  });

  describe('download transport', () => {
    it.each<[string, (host: string) => string, string]>([
      ['a redirect away from the pinned protocol', (host) => `https://${host}/x`, 'is not HTTPS'],
      ['a redirect with credentials', (host) => `http://user:pw@${host}/x`, 'contains credentials'],
    ])('names %s', async (_case, target, why) => {
      publish();
      const location = target(fixture.host('cdn'));
      fixture.route('github', DOWNLOAD_PATH(ASSET), (_request, response) =>
        redirect(response, location),
      );
      const outcome = await run();
      expect(outcome.code).toBe(1);
      expect(outcome.lines.slice(-4)).toEqual([
        `Error: Cannot download Synora Desktop: the download address ${new URL(location).href} ${why}; the download was stopped.`,
        'Download Synora Desktop manually:',
        ...MANUAL,
      ]);
      expect(served('cdn')).toEqual([BLOB_PATH(CHECKSUMS_ASSET)]);
      await expectNothingSaved(outcome);
    });

    it('names a redirect without a target', async () => {
      publish();
      fixture.route('github', DOWNLOAD_PATH(ASSET), (_request, response) => {
        response.writeHead(302, { 'content-length': 0 });
        response.end();
      });
      const outcome = await run();
      expect(outcome.code).toBe(1);
      expect(outcome.lines.slice(-4)).toEqual([
        `Error: Cannot download Synora Desktop: a redirect without a valid target for ${ASSET}.`,
        'Download Synora Desktop manually:',
        ...MANUAL,
      ]);
      await expectNothingSaved(outcome);
    });

    it('prints the full advice for an HTTP error of the asset host', async () => {
      publish();
      fixture.route('cdn', BLOB_PATH(ASSET), (_request, response) => {
        response.writeHead(500);
        response.end();
      });
      const outcome = await run();
      expect(outcome.code).toBe(1);
      expect(outcome.lines.slice(-4)).toEqual([
        `Error: Cannot download Synora Desktop: HTTP 500 for ${ASSET}.`,
        'Run the command again later, or download Synora Desktop manually:',
        ...MANUAL,
      ]);
    });

    it('stops a stalled download at once on SIGINT, long before any timeout', async () => {
      let trigger: (() => void) | null = null;
      let firedAt = 0;
      publish({
        serve: (response) => {
          response.writeHead(200, { 'content-length': BYTES.length });
          response.write(BYTES.subarray(0, 10_000), () =>
            setTimeout(() => {
              firedAt = Date.now();
              trigger?.();
            }, 20),
          );
        },
      });
      const outcome = await run({
        deps: { timeouts: { response: 20_000, idle: 20_000 } },
        onInterrupt: (callback) => {
          trigger = callback;
        },
      });
      expect(outcome.code).toBe(130);
      expect(Date.now() - firedAt).toBeLessThan(2000);
      expect(outcome.lines.at(-1)).toBe('Interrupted; nothing was saved.');
      await expectNothingSaved(outcome);
    });

    it('never aborts a finished metadata request later by its timer', async () => {
      publish();
      const outcome = await run({
        input: 'n\n',
        deps: { timeouts: { response: 300, idle: 300 } },
      });
      expect(outcome.code).toBe(69);
      await pause(600);
      expect(outcome.fetched).toHaveLength(1);
      expect(outcome.fetched[0]?.[1].signal?.aborted).toBe(false);
    });

    it('never aborts a finished metadata request on a later Ctrl+C', async () => {
      publish();
      const outcome = await run({
        input: '',
        onInterrupt: (trigger) => setTimeout(trigger, 50),
      });
      expect(outcome.code).toBe(130);
      expect(outcome.fetched).toHaveLength(1);
      expect(outcome.fetched[0]?.[1].signal?.aborted).toBe(false);
    });

    it('throttles progress to one frame per 100 ms of the injected clock', async () => {
      publish({ sums: null });
      const chunked: DownloadDependencies['fetch'] = async (url, init) => {
        if (!url.endsWith(BLOB_PATH(ASSET))) return fetch(url, init);
        const chunks = [0, 1, 2, 3, 4].map((index) =>
          BYTES.subarray(index * 50_000, (index + 1) * 50_000),
        );
        return new Response(
          new ReadableStream<Uint8Array>({
            pull(controller) {
              const next = chunks.shift();
              if (next === undefined) controller.close();
              else controller.enqueue(new Uint8Array(next));
            },
          }),
          { status: 200 },
        );
      };
      const frame = (bytes: string, percent: number) =>
        `Downloading ${ASSET}: ${bytes} MB of 0.3 MB (${percent}%)\u001b[K`;
      let clock = 0;
      const slow = await run({ tty: true, deps: { fetch: chunked, now: () => (clock += 60) } });
      expect(slow.code).toBe(0);
      expect(slow.stderr.split('\r').slice(1)).toEqual([
        frame('0.0', 0),
        frame('0.1', 40),
        frame('0.2', 80),
        `${frame('0.3', 100)}\n`,
      ]);
      await rm(join(downloads, ASSET));
      clock = 0;
      const steady = await run({ tty: true, deps: { fetch: chunked, now: () => (clock += 100) } });
      expect(steady.code).toBe(0);
      expect(steady.stderr.split('\r').slice(1)).toEqual([
        frame('0.0', 0),
        frame('0.1', 20),
        frame('0.1', 40),
        frame('0.1', 60),
        frame('0.2', 80),
        frame('0.3', 100),
        `${frame('0.3', 100)}\n`,
      ]);
    });

    it('shows 100 % for an empty file', async () => {
      const empty = Buffer.alloc(0);
      publish({ bytes: empty, sums: null });
      const outcome = await run({ tty: true });
      expect(outcome.code).toBe(0);
      expect(outcome.stderr.split('\r').slice(1)).toEqual([
        `Downloading ${ASSET}: 0.0 MB of 0.0 MB (100%)\u001b[K`,
        `Downloading ${ASSET}: 0.0 MB of 0.0 MB (100%)\u001b[K\n`,
      ]);
      expect(await readFile(join(downloads, ASSET))).toEqual(empty);
    });
  });

  describe('writes and verification on disk', () => {
    it('fails closed when a write reports more bytes than it was given', async () => {
      publish();
      const outcome = await run({
        deps: {
          fs: {
            ...nodeFileSystem,
            create: async (path) => {
              const file = await nodeFileSystem.create(path);
              if (!tempAsset(path)) return file;
              let head = true;
              return {
                write: async (data) => {
                  if (head) {
                    head = false;
                    return file.write(data.subarray(0, 1));
                  }
                  head = true;
                  return (await file.write(data)) + 1;
                },
                close: () => file.close(),
              };
            },
          },
        },
      });
      expect(outcome.code).toBe(1);
      expect(
        outcome.lines.some((line) =>
          /^Error: Cannot save Synora Desktop to .*synora-.*\.dmg \(no data was written\)\.$/.test(
            line,
          ),
        ),
      ).toBe(true);
      await expectNothingSaved(outcome);
    });

    it('reports a size mismatch without reading the wrong file back', async () => {
      publish();
      const hashed: string[] = [];
      const outcome = await run({
        deps: {
          fs: {
            ...nodeFileSystem,
            create: async (path) => {
              const file = await nodeFileSystem.create(path);
              if (!tempAsset(path)) return file;
              return {
                write: async (data) => Math.max(1, (await file.write(data)) - 1),
                close: () => file.close(),
              };
            },
            hashFile: async (path) => {
              if (tempAsset(path)) {
                hashed.push(path);
                throw Object.assign(new Error('io'), { code: 'EIO' });
              }
              return nodeFileSystem.hashFile(path);
            },
          },
        },
      });
      expect(outcome.code).toBe(1);
      expect(hashed).toEqual([]);
      expect(
        outcome.lines.some((line) =>
          line.startsWith(`Error: verification failed for ${ASSET}: the saved file has `),
        ),
      ).toBe(true);
      expect(outcome.lines.join('\n')).not.toContain('cannot be read back');
      await expectNothingSaved(outcome);
    });

    it('exits 130 when Ctrl+C interrupts a failing read-back', async () => {
      publish();
      const signal = interruptible();
      const outcome = await run({
        onInterrupt: signal.onInterrupt,
        deps: {
          fs: {
            ...nodeFileSystem,
            hashFile: async (path) => {
              if (tempAsset(path)) {
                signal.fire();
                throw Object.assign(new Error('io'), { code: 'EIO' });
              }
              return nodeFileSystem.hashFile(path);
            },
          },
        },
      });
      expect(outcome.code).toBe(130);
      expect(outcome.lines.at(-1)).toBe('Interrupted; nothing was saved.');
      expect(outcome.lines.join('\n')).not.toContain('verification failed');
      await expectNothingSaved(outcome);
    });

    it('does not request the installer after Ctrl+C during the SHA256SUMS.txt read-back', async () => {
      publish();
      const signal = interruptible();
      const outcome = await run({
        onInterrupt: signal.onInterrupt,
        deps: {
          fs: {
            ...nodeFileSystem,
            hashFile: async (path) => {
              const hex = await nodeFileSystem.hashFile(path);
              if (tempSums(path)) signal.fire();
              return hex;
            },
          },
        },
      });
      expect(outcome.code).toBe(130);
      expect(outcome.lines.at(-1)).toBe('Interrupted; nothing was saved.');
      expect(served('github')).toEqual([DOWNLOAD_PATH(CHECKSUMS_ASSET)]);
      expect(served('cdn')).toEqual([BLOB_PATH(CHECKSUMS_ASSET)]);
      await expectNothingSaved(outcome);
    });

    it('does not request the installer after Ctrl+C while SHA256SUMS.txt is read', async () => {
      publish();
      const signal = interruptible();
      const read: string[] = [];
      const outcome = await run({
        onInterrupt: signal.onInterrupt,
        deps: {
          fs: {
            ...nodeFileSystem,
            readText: async (path) => {
              read.push(path);
              const text = await nodeFileSystem.readText(path);
              if (tempSums(path)) signal.fire();
              return text;
            },
          },
        },
      });
      expect(outcome.code).toBe(130);
      expect(outcome.lines.at(-1)).toBe('Interrupted; nothing was saved.');
      expect(read).toHaveLength(1);
      expect(tempSums(read[0] as string)).toBe(true);
      expect(served('github')).toEqual([DOWNLOAD_PATH(CHECKSUMS_ASSET)]);
      expect(served('cdn')).toEqual([BLOB_PATH(CHECKSUMS_ASSET)]);
      await expectNothingSaved(outcome);
    });

    it('requests no file after Ctrl+C while the temporary directory is created', async () => {
      publish();
      const signal = interruptible();
      const created: string[] = [];
      const outcome = await run({
        onInterrupt: signal.onInterrupt,
        deps: {
          fs: {
            ...nodeFileSystem,
            mkdtemp: async (prefix) => {
              const path = await nodeFileSystem.mkdtemp(prefix);
              created.push(path);
              signal.fire();
              return path;
            },
          },
        },
      });
      expect(outcome.code).toBe(130);
      expect(outcome.lines.at(-1)).toBe('Interrupted; nothing was saved.');
      expect(created).toHaveLength(1);
      expect(served('github')).toEqual([]);
      expect(served('cdn')).toEqual([]);
      await expectNothingSaved(outcome);
    });
  });

  describe('saving into the downloads folder', () => {
    it.each(['EPERM', 'ENOTSUP', 'EOPNOTSUPP', 'ENOSYS'])(
      'falls back to a verified copy when hard links fail with %s',
      async (code) => {
        publish();
        const outcome = await run({
          deps: {
            fs: {
              ...nodeFileSystem,
              link: async () => {
                throw Object.assign(new Error('no links'), { code });
              },
            },
          },
        });
        expect(outcome.code).toBe(0);
        expect(await readFile(join(downloads, ASSET))).toEqual(BYTES);
        expect(await tempEntries()).toEqual([]);
      },
    );

    it('stops on any other hard link error instead of copying', async () => {
      publish();
      const created: string[] = [];
      const outcome = await run({
        deps: {
          fs: {
            ...nodeFileSystem,
            link: async () => {
              throw Object.assign(new Error('io'), { code: 'EIO' });
            },
            create: async (path) => {
              if (path.startsWith(downloads)) created.push(path);
              return nodeFileSystem.create(path);
            },
          },
        },
      });
      expect(outcome.code).toBe(1);
      expect(outcome.lines.slice(-4)).toEqual([
        `Error: Cannot save Synora Desktop to ${join(downloads, ASSET)} (EIO).`,
        'Free some disk space or make the folder writable, then run the command again, or download Synora Desktop manually:',
        ...MANUAL,
      ]);
      expect(created).toEqual([]);
      await expectNothingSaved(outcome);
    });

    it('tries 1000 names and then reports that no free name is left', async () => {
      publish();
      const targets: string[] = [];
      const outcome = await run({
        deps: {
          fs: {
            ...nodeFileSystem,
            link: async (_source, target) => {
              targets.push(target);
              throw Object.assign(new Error('exists'), { code: 'EEXIST' });
            },
          },
        },
      });
      expect(outcome.code).toBe(1);
      expect(targets).toHaveLength(1000);
      expect(targets.at(-1)).toBe(join(downloads, `synora-${VERSION}-arm64 (999).dmg`));
      expect(outcome.lines).toContain(
        `Error: Cannot save Synora Desktop to ${join(downloads, ASSET)} (no free file name).`,
      );
      await expectNothingSaved(outcome);
    });

    it('deletes a copy whose file cannot be closed', async () => {
      publish();
      const closed: string[] = [];
      const outcome = await run({
        deps: {
          fs: {
            ...nodeFileSystem,
            link: EXDEV,
            create: async (path) => {
              const file = await nodeFileSystem.create(path);
              if (!path.startsWith(downloads)) return file;
              return {
                write: (data) => file.write(data),
                close: async () => {
                  closed.push(path);
                  await file.close();
                  throw Object.assign(new Error('io'), { code: 'EIO' });
                },
              };
            },
          },
        },
      });
      expect(outcome.code).toBe(1);
      expect(closed).toEqual([join(downloads, ASSET)]);
      expect(outcome.lines).toContain(
        `Error: Cannot save Synora Desktop to ${join(downloads, ASSET)} (EIO).`,
      );
      await expectNothingSaved(outcome);
    });

    it('exits 130 when Ctrl+C comes with a failing cross-volume copy', async () => {
      publish();
      const signal = interruptible();
      const outcome = await run({
        onInterrupt: signal.onInterrupt,
        deps: {
          fs: {
            ...nodeFileSystem,
            link: EXDEV,
            read: (path) =>
              path.startsWith(temp)
                ? (async function* () {
                    yield BYTES.subarray(0, 1000);
                    signal.fire();
                    throw Object.assign(new Error('io'), { code: 'EIO' });
                  })()
                : nodeFileSystem.read(path),
          },
        },
      });
      expect(outcome.code).toBe(130);
      expect(outcome.lines.at(-1)).toBe('Interrupted; nothing was saved.');
      expect(outcome.lines.join('\n')).not.toContain('Cannot save');
      await expectNothingSaved(outcome);
    });

    it('prints the full advice when the copy does not match', async () => {
      publish();
      const outcome = await run({
        deps: {
          fs: {
            ...nodeFileSystem,
            link: EXDEV,
            hashFile: async (path) =>
              path.startsWith(downloads) ? sha256('corrupted copy') : nodeFileSystem.hashFile(path),
          },
        },
      });
      expect(outcome.code).toBe(1);
      expect(outcome.lines.slice(-4)).toEqual([
        `Error: verification failed for ${join(downloads, ASSET)}: the copy does not match the verified download. The copy was deleted.`,
        'Run the command again, or download Synora Desktop manually:',
        ...MANUAL,
      ]);
    });
  });

  describe('exit codes of unexpected errors', () => {
    it('does not disguise an unexpected error as an interrupt', async () => {
      publish();
      await expect(
        run({
          deps: {
            openFile: async () => {
              throw new Error('opener crashed');
            },
          },
        }),
      ).rejects.toThrow('opener crashed');
    });

    it('maps an unexpected error after Ctrl+C to exit 130', async () => {
      publish();
      const signal = interruptible();
      const outcome = await run({
        onInterrupt: signal.onInterrupt,
        deps: {
          fs: {
            ...nodeFileSystem,
            readText: async () => {
              signal.fire();
              return 42 as unknown as string;
            },
          },
        },
      });
      expect(outcome.code).toBe(130);
      expect(outcome.lines.at(-1)).toBe('Interrupted; nothing was saved.');
      await expectNothingSaved(outcome);
    });
  });
});
