import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

interface Asset {
  name: string;
  size: number;
  state: string;
  digest: string | null;
  browser_download_url: string;
}

interface Release {
  tag_name: string;
  draft: boolean;
  prerelease: boolean;
  immutable?: boolean;
  assets: Asset[];
}

interface VerifyResult {
  release: Release;
  problems: string[];
}

interface VerifierModule {
  SUMS_NAME: string;
  versionFromTag(tag: string): string;
  isPrereleaseTag(tag: string): boolean;
  expectedAssetNames(version: string): string[];
  parseSums(text: string): { entries: Map<string, string>; problems: string[] };
  verifyPublicRelease(options: {
    tag: string;
    api: string;
    metadataOnly?: boolean;
    tarball?: string;
    downloadDir?: string;
    requireImmutable?: boolean;
    fetchImpl?: typeof fetch;
  }): Promise<VerifyResult>;
  verifyLocalRelease(options: {
    tag: string;
    releaseJson: string;
    localDir: string;
    expectDraft?: boolean;
  }): VerifyResult;
  main(argv: string[], io: { out: (line: string) => void; err: (line: string) => void }): Promise<number>;
}

const TAG = 'v0.2.0-beta';
const VERSION = '0.2.0-beta';
const NAMES = [
  `synora-${VERSION}-arm64.dmg`,
  `synora-${VERSION}-arm64.zip`,
  `synora-${VERSION}.tgz`,
  `synora-desktop_${VERSION}_amd64.deb`,
  `synora-desktop_${VERSION}_arm64.deb`,
];

let verifier: VerifierModule;
let server: Server;
let origin: string;
let release: Release | null;
let files: Map<string, Buffer>;
let requests: string[];
let reusedConnection: Map<string, boolean>;
let servedSockets: WeakSet<object>;
let routes: Map<string, (respond: (status: number, headers: Record<string, string>, body?: Buffer) => void) => void>;
let temp: string;

function sha(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function sumsFor(contents: Map<string, Buffer>): Buffer {
  return Buffer.from(
    [...contents.entries()]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([name, bytes]) => `${sha(bytes)}  ${name}\n`)
      .join(''),
  );
}

function asset(name: string, bytes: Buffer): Asset {
  return {
    name,
    size: bytes.byteLength,
    state: 'uploaded',
    digest: `sha256:${sha(bytes)}`,
    browser_download_url: `${origin}/download/${TAG}/${encodeURIComponent(name)}`,
  };
}

function buildFixture(): void {
  files = new Map(NAMES.map((name, index) => [name, Buffer.from(`${name} payload ${index} `.repeat(50 + index))]));
  const sums = sumsFor(files);
  files.set('SHA256SUMS.txt', sums);
  release = {
    tag_name: TAG,
    draft: false,
    prerelease: true,
    immutable: true,
    assets: [...files.entries()].map(([name, bytes]) => asset(name, bytes)),
  };
}

function findAsset(name: string): Asset {
  const found = release?.assets.find((entry) => entry.name === name);
  if (found === undefined) throw new Error(`fixture has no ${name}`);
  return found;
}

beforeAll(async () => {
  verifier = (await import(new URL('../../tools/release/verify-release.mjs', import.meta.url).href)) as VerifierModule;
  server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
    requests.push(path);
    reusedConnection.set(path, servedSockets.has(req.socket));
    servedSockets.add(req.socket);
    const respond = (status: number, headers: Record<string, string>, body?: Buffer): void => {
      res.writeHead(status, headers);
      res.end(body);
    };
    const route = routes.get(path);
    if (route !== undefined) {
      route(respond);
      return;
    }
    if (path === `/repos/AnnKuts/synora/releases/tags/${TAG}`) {
      if (req.headers.authorization !== undefined) {
        respond(400, {}, Buffer.from('authorization header sent'));
        return;
      }
      if (release === null) respond(404, { 'content-type': 'application/json' }, Buffer.from('{"message":"Not Found"}'));
      else respond(200, { 'content-type': 'application/json' }, Buffer.from(JSON.stringify(release)));
      return;
    }
    const download = /^\/download\/[^/]+\/(.+)$/.exec(path);
    if (download !== null) {
      respond(302, { location: `/objects/${encodeURIComponent(download[1] ?? '')}` });
      return;
    }
    const object = /^\/objects\/(.+)$/.exec(path);
    const bytes = object === null ? undefined : files.get(object[1] ?? '');
    if (bytes !== undefined) {
      respond(200, { 'content-type': 'application/octet-stream' }, bytes);
      return;
    }
    respond(404, {});
  });
  server.keepAliveTimeout = 0;
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((done) => server.close(() => done()));
});

beforeEach(() => {
  requests = [];
  reusedConnection = new Map();
  servedSockets = new WeakSet();
  routes = new Map();
  temp = mkdtempSync(join(tmpdir(), 'synora-verify-release-'));
  buildFixture();
});

afterEach(() => {
  rmSync(temp, { recursive: true, force: true });
});

function objectRequests(): string[] {
  return requests.filter((path) => path.startsWith('/objects/')).map((path) => path.slice('/objects/'.length)).sort();
}

async function run(argv: string[]): Promise<{ code: number; out: string[]; err: string[] }> {
  const out: string[] = [];
  const err: string[] = [];
  const code = await verifier.main(argv, { out: (line) => out.push(line), err: (line) => err.push(line) });
  return { code, out, err };
}

describe('tag and checksum parsing', () => {
  it('accepts only v<major>.<minor>.<patch>[-<prerelease>] tags and flags prereleases by the hyphen', () => {
    expect(verifier.versionFromTag('v0.2.0-beta')).toBe('0.2.0-beta');
    expect(verifier.versionFromTag('v0.2.0-beta.1')).toBe('0.2.0-beta.1');
    expect(verifier.versionFromTag('v1.0.0')).toBe('1.0.0');
    expect(verifier.isPrereleaseTag('v0.2.0-beta')).toBe(true);
    expect(verifier.isPrereleaseTag('v0.2.0-beta.1')).toBe(true);
    expect(verifier.isPrereleaseTag('v1.0.0')).toBe(false);
    for (const bad of ['0.2.0', 'v0.2', 'v0.2.0-', 'v0.2.0-beta..0', 'v0.2.0/../x', 'v0.2.0-beta 0']) {
      expect(() => verifier.versionFromTag(bad)).toThrow(/is not v<major>/);
    }
  });

  it('expects the DMG, ZIP, both debs, the npm tarball and SHA256SUMS.txt', () => {
    expect(verifier.expectedAssetNames(VERSION)).toEqual(['SHA256SUMS.txt', ...NAMES].sort());
  });

  it('parses sha256sum output and reports malformed and duplicate lines', () => {
    const hex = 'a'.repeat(64);
    const good = verifier.parseSums(`${hex}  one.dmg\n${'b'.repeat(64)} *two.zip\n`);
    expect(good.problems).toEqual([]);
    expect([...good.entries]).toEqual([
      ['one.dmg', hex],
      ['two.zip', 'b'.repeat(64)],
    ]);
    const bad = verifier.parseSums(`${hex}  one.dmg\n${hex}  one.dmg\nnot a line\n`);
    expect(bad.problems).toEqual([
      'SHA256SUMS.txt lists one.dmg twice',
      'SHA256SUMS.txt line 3 is not "<sha256>  <name>": "not a line"',
    ]);
    expect(verifier.parseSums('').problems).toEqual(['SHA256SUMS.txt is empty']);
  });
});

describe('public release verification against a 127.0.0.1 fixture', () => {
  it('downloads every asset through the redirect without authentication and accepts a consistent release', async () => {
    const result = await verifier.verifyPublicRelease({ tag: TAG, api: origin, downloadDir: temp });
    expect(result.problems).toEqual([]);
    expect(objectRequests()).toEqual(['SHA256SUMS.txt', ...NAMES].sort());
    expect(readdirSync(temp).sort()).toEqual(['SHA256SUMS.txt', ...NAMES].sort());
    for (const [name, bytes] of files) expect(readFileSync(join(temp, name)).equals(bytes)).toBe(true);
  });

  it('keeps a reused connection usable when the test process stalls past the default server idle close', async () => {
    const defaults: Server & { keepAliveTimeoutBuffer?: number } = createServer();
    const stallMs = defaults.keepAliveTimeout + (defaults.keepAliveTimeoutBuffer ?? 0) + 500;
    const stalled = `/download/${TAG}/synora-desktop_${VERSION}_arm64.deb`;
    let stalls = 0;
    const fetchImpl: typeof fetch = (input, init) => {
      if (String(input) === `${origin}${stalled}`) {
        stalls += 1;
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, stallMs);
      }
      return fetch(input, init);
    };
    const result = await verifier.verifyPublicRelease({ tag: TAG, api: origin, downloadDir: temp, fetchImpl });
    expect(stalls).toBe(1);
    expect(result.problems).toEqual([]);
    expect(reusedConnection.get(stalled)).toBe(true);
    expect(objectRequests()).toEqual(['SHA256SUMS.txt', ...NAMES].sort());
    for (const [name, bytes] of files) expect(readFileSync(join(temp, name)).equals(bytes)).toBe(true);
  }, 20_000);

  it('in metadata-only mode downloads just SHA256SUMS.txt', async () => {
    const result = await verifier.verifyPublicRelease({ tag: TAG, api: origin, metadataOnly: true });
    expect(result.problems).toEqual([]);
    expect(objectRequests()).toEqual(['SHA256SUMS.txt']);
  });

  it('confirms a local tarball byte-identical to the release asset and rejects a one-byte difference', async () => {
    const tgz = `synora-${VERSION}.tgz`;
    const same = join(temp, 'same.tgz');
    writeFileSync(same, files.get(tgz) ?? Buffer.alloc(0));
    const ok = await verifier.verifyPublicRelease({ tag: TAG, api: origin, metadataOnly: true, tarball: same });
    expect(ok.problems).toEqual([]);
    expect(objectRequests()).toEqual(['SHA256SUMS.txt', tgz].sort());

    const changed = Buffer.from(files.get(tgz) ?? Buffer.alloc(0));
    changed[10] = (changed[10] ?? 0) ^ 1;
    const other = join(temp, 'other.tgz');
    writeFileSync(other, changed);
    const bad = await verifier.verifyPublicRelease({ tag: TAG, api: origin, metadataOnly: true, tarball: other });
    expect(bad.problems).toEqual([`local tarball ${other} is not byte-identical to the release asset ${tgz}`]);
  });

  it('detects served bytes that differ from the API digest and SHA256SUMS.txt', async () => {
    const deb = `synora-desktop_${VERSION}_arm64.deb`;
    const original = files.get(deb) ?? Buffer.alloc(0);
    const tampered = Buffer.from(original);
    tampered[0] = (tampered[0] ?? 0) ^ 1;
    files.set(deb, tampered);
    const result = await verifier.verifyPublicRelease({ tag: TAG, api: origin });
    expect(result.problems).toEqual([`asset ${deb} digest ${sha(original)} differs from local sha256 ${sha(tampered)}`]);
  });

  it('detects an API digest that disagrees with SHA256SUMS.txt', async () => {
    const zip = `synora-${VERSION}-arm64.zip`;
    findAsset(zip).digest = `sha256:${'0'.repeat(64)}`;
    const result = await verifier.verifyPublicRelease({ tag: TAG, api: origin, metadataOnly: true });
    expect(result.problems).toEqual([
      `asset ${zip} digest ${'0'.repeat(64)} differs from SHA256SUMS.txt ${sha(files.get(zip) ?? Buffer.alloc(0))}`,
    ]);
  });

  it('detects a SHA256SUMS.txt whose content does not match its own digest', async () => {
    const original = files.get('SHA256SUMS.txt') ?? Buffer.alloc(0);
    files.set('SHA256SUMS.txt', Buffer.concat([original, Buffer.from('\n')]));
    const result = await verifier.verifyPublicRelease({ tag: TAG, api: origin, metadataOnly: true });
    expect(result.problems).toEqual([
      `SHA256SUMS.txt content sha256 ${sha(files.get('SHA256SUMS.txt') ?? Buffer.alloc(0))} differs from its asset digest ${sha(original)}`,
      'SHA256SUMS.txt line 6 is not "<sha256>  <name>": ""',
    ]);
  });

  it('reports a missing, an unexpected and a not-yet-uploaded asset', async () => {
    const arm = `synora-desktop_${VERSION}_arm64.deb`;
    if (release === null) throw new Error('fixture');
    release.assets = release.assets.filter((entry) => entry.name !== arm);
    release.assets.push(asset('notes.md', Buffer.from('x')));
    findAsset(`synora-${VERSION}-arm64.dmg`).state = 'starter';
    const result = await verifier.verifyPublicRelease({ tag: TAG, api: origin, metadataOnly: true });
    expect(result.problems).toEqual([
      `missing asset ${arm}`,
      'unexpected asset notes.md',
      `asset synora-${VERSION}-arm64.dmg state is "starter"`,
    ]);
  });

  it('requires a sha256 digest on every asset', async () => {
    findAsset(`synora-${VERSION}.tgz`).digest = null;
    const result = await verifier.verifyPublicRelease({ tag: TAG, api: origin, metadataOnly: true });
    expect(result.problems).toEqual([`asset synora-${VERSION}.tgz has no sha256 digest (null)`]);
  });

  it('reports an API size that differs from the downloaded bytes', async () => {
    const dmg = findAsset(`synora-${VERSION}-arm64.dmg`);
    const real = dmg.size;
    dmg.size = real + 1;
    const result = await verifier.verifyPublicRelease({ tag: TAG, api: origin });
    expect(result.problems).toEqual([`asset ${dmg.name} size ${real + 1} differs from local ${real}`]);
  });

  it('stops a download that grows beyond the declared size', async () => {
    const dmg = findAsset(`synora-${VERSION}-arm64.dmg`);
    dmg.size -= 1;
    const result = await verifier.verifyPublicRelease({ tag: TAG, api: origin });
    expect(result.problems).toContain(`download of ${dmg.name} exceeds ${dmg.size} bytes`);
    expect(result.problems).toContain(`no local file for ${dmg.name}`);
  });

  it('checks the prerelease flag against the tag, the draft state and, on request, immutability', async () => {
    if (release === null) throw new Error('fixture');
    release.prerelease = false;
    release.draft = true;
    release.immutable = false;
    const result = await verifier.verifyPublicRelease({ tag: TAG, api: origin, metadataOnly: true, requireImmutable: true });
    expect(result.problems).toEqual([
      'release is a draft, not published',
      `release prerelease flag is false, expected true for ${TAG}`,
      'release is not immutable',
    ]);
  });

  it('refuses download hosts outside the GitHub allowlist and redirects to them', async () => {
    findAsset(`synora-${VERSION}-arm64.zip`).browser_download_url = 'https://example.invalid/synora.zip';
    routes.set(`/download/${TAG}/synora-${VERSION}-arm64.dmg`, (respond) =>
      respond(302, { location: 'http://github.com/redirected.dmg' }),
    );
    const result = await verifier.verifyPublicRelease({ tag: TAG, api: origin });
    expect(result.problems).toContain('refusing to fetch https://example.invalid/synora.zip: host not allowed');
    expect(result.problems).toContain('refusing to fetch http://github.com/redirected.dmg: host not allowed');
  });

  it('gives up after five redirects', async () => {
    const zip = `synora-${VERSION}-arm64.zip`;
    for (let hop = 0; hop < 7; hop += 1) {
      routes.set(`/loop/${hop}`, (respond) => respond(302, { location: `/loop/${hop + 1}` }));
    }
    findAsset(zip).browser_download_url = `${origin}/loop/0`;
    const result = await verifier.verifyPublicRelease({ tag: TAG, api: origin });
    expect(result.problems).toContain(`more than 5 redirects for ${origin}/loop/0`);
    expect(requests.filter((path) => path.startsWith('/loop/'))).toEqual(['/loop/0', '/loop/1', '/loop/2', '/loop/3', '/loop/4', '/loop/5']);
  });
});

describe('command line', () => {
  it('exits 0 for a verified release and 1 when the tag is not public', async () => {
    const ok = await run([TAG, '--api', origin, '--metadata-only']);
    expect(ok.code).toBe(0);
    expect(ok.out.at(-1)).toBe(`OK: release ${TAG} verified (public metadata and checksums)`);
    release = null;
    const missing = await run([TAG, '--api', origin]);
    expect(missing.code).toBe(1);
    expect(missing.err).toEqual([`FAIL: release ${TAG} is not public in AnnKuts/synora (missing, or still a draft)`]);
  });

  it('exits 1 and lists every problem', async () => {
    findAsset(`synora-${VERSION}.tgz`).digest = null;
    const result = await run([TAG, '--api', origin, '--metadata-only']);
    expect(result.code).toBe(1);
    expect(result.err).toEqual([
      `FAIL: 1 problem(s) in release ${TAG}`,
      `  - asset synora-${VERSION}.tgz has no sha256 digest (null)`,
    ]);
  });

  it('exits 3 with the retry time when the API answers 403 with x-ratelimit-remaining: 0', async () => {
    routes.set(`/repos/AnnKuts/synora/releases/tags/${TAG}`, (respond) =>
      respond(403, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1798200000' }, Buffer.from('{"message":"API rate limit exceeded"}')),
    );
    const result = await run([TAG, '--api', origin, '--metadata-only']);
    expect(result.code).toBe(3);
    expect(result.err).toEqual([
      `rate limited, retry after 2026-12-25T12:00:00.000Z (HTTP 403 from ${origin}/repos/AnnKuts/synora/releases/tags/${TAG})`,
    ]);
    expect(objectRequests()).toEqual([]);
  });

  it('exits 3 with the retry time when the API answers 429 with retry-after', async () => {
    routes.set(`/repos/AnnKuts/synora/releases/tags/${TAG}`, (respond) => respond(429, { 'retry-after': '120' }));
    const before = Date.now();
    const result = await run([TAG, '--api', origin, '--metadata-only']);
    const after = Date.now();
    expect(result.code).toBe(3);
    expect(result.err).toHaveLength(1);
    const match = /^rate limited, retry after (\S+) \(HTTP 429 from (\S+)\)$/.exec(result.err[0] ?? '');
    expect(match?.[2]).toBe(`${origin}/repos/AnnKuts/synora/releases/tags/${TAG}`);
    const retryAt = Date.parse(match?.[1] ?? '');
    expect(retryAt).toBeGreaterThanOrEqual(Math.floor(before / 1000) * 1000 + 120_000 - 1000);
    expect(retryAt).toBeLessThanOrEqual(after + 120_000);
  });

  it('exits 3 when an asset download is rate limited, and 1 for a 403 that is not a rate limit', async () => {
    routes.set('/objects/SHA256SUMS.txt', (respond) => respond(429, { 'retry-after': 'Fri, 25 Dec 2026 14:00:00 GMT' }));
    const limited = await run([TAG, '--api', origin, '--metadata-only']);
    expect(limited.code).toBe(3);
    expect(limited.err).toEqual([`rate limited, retry after 2026-12-25T14:00:00.000Z (HTTP 429 from ${origin}/objects/SHA256SUMS.txt)`]);
    routes.set(`/repos/AnnKuts/synora/releases/tags/${TAG}`, (respond) => respond(403, { 'x-ratelimit-remaining': '12' }));
    const forbidden = await run([TAG, '--api', origin, '--metadata-only']);
    expect(forbidden.code).toBe(1);
    expect(forbidden.err).toEqual([`FAIL: release lookup for ${TAG} returned HTTP 403`]);
  });

  it('exits 2 on bad arguments without any request', async () => {
    for (const argv of [[], ['v1'], [TAG, '--unknown'], [TAG, '--tarball'], [TAG, '--draft'], [TAG, '--release-json', 'x.json'], [TAG, '--release-json', 'x', '--local-dir', 'y', '--metadata-only']]) {
      const result = await run(argv);
      expect(result.code).toBe(2);
    }
    expect(requests).toEqual([]);
  });
});

describe('local verification of the draft read back from the API', () => {
  function writeLocal(): { json: string; dir: string } {
    const assetsDir = mkdtempSync(join(temp, 'assets-'));
    for (const [name, bytes] of files) writeFileSync(join(assetsDir, name), bytes);
    const json = join(temp, 'draft.json');
    writeFileSync(json, JSON.stringify(release));
    return { json, dir: assetsDir };
  }

  it('accepts a draft whose sizes and digests match the local files and SHA256SUMS.txt', async () => {
    if (release === null) throw new Error('fixture');
    release.draft = true;
    const { json, dir } = writeLocal();
    expect(verifier.verifyLocalRelease({ tag: TAG, releaseJson: json, localDir: dir, expectDraft: true }).problems).toEqual([]);
    const cli = await run([TAG, '--release-json', json, '--local-dir', dir, '--draft']);
    expect(cli.code).toBe(0);
    expect(requests).toEqual([]);
  });

  it('rejects a draft read back with a different digest or size and an extra local file', () => {
    if (release === null) throw new Error('fixture');
    release.draft = true;
    const deb = findAsset(`synora-desktop_${VERSION}_amd64.deb`);
    deb.digest = `sha256:${'f'.repeat(64)}`;
    const zip = findAsset(`synora-${VERSION}-arm64.zip`);
    zip.size += 3;
    const { json, dir } = writeLocal();
    writeFileSync(join(dir, 'stray.txt'), 'x');
    const real = sha(files.get(deb.name) ?? Buffer.alloc(0));
    expect(verifier.verifyLocalRelease({ tag: TAG, releaseJson: json, localDir: dir, expectDraft: true }).problems).toEqual([
      'unexpected local file stray.txt',
      `asset ${deb.name} digest ${'f'.repeat(64)} differs from SHA256SUMS.txt ${real}`,
      `asset ${zip.name} size ${zip.size} differs from local ${zip.size - 3}`,
      `asset ${deb.name} digest ${'f'.repeat(64)} differs from local sha256 ${real}`,
    ]);
  });

  it('rejects local files that disagree with the local SHA256SUMS.txt and a release that is no longer a draft', () => {
    const { json, dir } = writeLocal();
    const tgz = `synora-${VERSION}.tgz`;
    const changed = Buffer.from('rebuilt tarball');
    writeFileSync(join(dir, tgz), changed);
    const problems = verifier.verifyLocalRelease({ tag: TAG, releaseJson: json, localDir: dir, expectDraft: true }).problems;
    expect(problems).toEqual([
      `local ${tgz} sha256 ${sha(changed)} differs from SHA256SUMS.txt ${sha(files.get(tgz) ?? Buffer.alloc(0))}`,
      'release is not a draft',
      `asset ${tgz} size ${files.get(tgz)?.byteLength} differs from local ${changed.byteLength}`,
      `asset ${tgz} digest ${sha(files.get(tgz) ?? Buffer.alloc(0))} differs from local sha256 ${sha(changed)}`,
    ]);
  });
});
