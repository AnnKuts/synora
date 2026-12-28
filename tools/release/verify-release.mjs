#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { createWriteStream, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const DEFAULT_API = 'https://api.github.com';
export const DEFAULT_REPO = 'AnnKuts/synora';
export const SUMS_NAME = 'SHA256SUMS.txt';
export const DOWNLOAD_HOSTS = Object.freeze([
  'github.com',
  'release-assets.githubusercontent.com',
  'objects.githubusercontent.com',
]);
export const MAX_REDIRECTS = 5;
export const MAX_SUMS_BYTES = 65_536;
export const EXIT_RATE_LIMITED = 3;

export class RateLimitError extends Error {
  constructor(retryAt, status, url) {
    super(`rate limited, retry after ${retryAt} (HTTP ${status} from ${url})`);
    this.name = 'RateLimitError';
    this.retryAt = retryAt;
    this.status = status;
  }
}

export function rateLimitRetryAt(status, headers, now = Date.now()) {
  const retryAfter = headers.get('retry-after');
  const remaining = headers.get('x-ratelimit-remaining');
  const limited = status === 429 || (status === 403 && (remaining === '0' || retryAfter !== null));
  if (!limited) return undefined;
  if (retryAfter !== null) {
    const trimmed = retryAfter.trim();
    if (/^\d+$/.test(trimmed)) return new Date(now + Number(trimmed) * 1000).toISOString();
    const date = Date.parse(trimmed);
    if (!Number.isNaN(date)) return new Date(date).toISOString();
  }
  const reset = headers.get('x-ratelimit-reset');
  if (reset !== null && /^\d+$/.test(reset.trim())) return new Date(Number(reset.trim()) * 1000).toISOString();
  return 'an unknown time';
}

const TAG_PATTERN = /^v(\d+\.\d+\.\d+(?:-[0-9A-Za-z]+(?:\.[0-9A-Za-z]+)*)?)$/;
const SUMS_LINE = /^([0-9a-f]{64}) [ *](.+)$/;
const DIGEST = /^sha256:([0-9a-f]{64})$/;

export function versionFromTag(tag) {
  const match = TAG_PATTERN.exec(tag);
  if (match === null) throw new Error(`tag ${JSON.stringify(tag)} is not v<major>.<minor>.<patch>[-<prerelease>]`);
  return match[1];
}

export function isPrereleaseTag(tag) {
  return versionFromTag(tag).includes('-');
}

export function expectedAssetNames(version) {
  return [
    SUMS_NAME,
    `synora-${version}-arm64.dmg`,
    `synora-${version}-arm64.zip`,
    `synora-${version}.tgz`,
    `synora-desktop_${version}_amd64.deb`,
    `synora-desktop_${version}_arm64.deb`,
  ].sort();
}

export function tarballName(version) {
  return `synora-${version}.tgz`;
}

export function parseSums(text) {
  const entries = new Map();
  const problems = [];
  const lines = text.split('\n');
  if (lines.at(-1) === '') lines.pop();
  for (const [index, line] of lines.entries()) {
    const match = SUMS_LINE.exec(line);
    if (match === null) {
      problems.push(`${SUMS_NAME} line ${index + 1} is not "<sha256>  <name>": ${JSON.stringify(line)}`);
      continue;
    }
    const [, hex, name] = match;
    if (entries.has(name)) problems.push(`${SUMS_NAME} lists ${name} twice`);
    entries.set(name, hex);
  }
  if (lines.length === 0) problems.push(`${SUMS_NAME} is empty`);
  return { entries, problems };
}

export function sha256Hex(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

export function checkRelease({ tag, release, sumsText, sumsSha256, files, expectDraft = false, requireImmutable = false }) {
  const problems = [];
  const version = versionFromTag(tag);
  const expected = expectedAssetNames(version);
  if (release.tag_name !== tag) problems.push(`release tag is ${JSON.stringify(release.tag_name)}, expected ${tag}`);
  if (release.draft !== expectDraft) {
    problems.push(expectDraft ? 'release is not a draft' : 'release is a draft, not published');
  }
  const prerelease = isPrereleaseTag(tag);
  if (release.prerelease !== prerelease) {
    problems.push(`release prerelease flag is ${release.prerelease}, expected ${prerelease} for ${tag}`);
  }
  if (requireImmutable && release.immutable !== true) problems.push('release is not immutable');

  const assets = new Map();
  for (const asset of Array.isArray(release.assets) ? release.assets : []) {
    if (assets.has(asset.name)) problems.push(`asset ${asset.name} appears twice`);
    assets.set(asset.name, asset);
  }
  for (const name of expected) if (!assets.has(name)) problems.push(`missing asset ${name}`);
  for (const name of assets.keys()) if (!expected.includes(name)) problems.push(`unexpected asset ${name}`);

  const digests = new Map();
  for (const name of expected) {
    const asset = assets.get(name);
    if (asset === undefined) continue;
    if (asset.state !== 'uploaded') problems.push(`asset ${name} state is ${JSON.stringify(asset.state)}`);
    const match = typeof asset.digest === 'string' ? DIGEST.exec(asset.digest) : null;
    if (match === null) {
      problems.push(`asset ${name} has no sha256 digest (${JSON.stringify(asset.digest ?? null)})`);
      continue;
    }
    digests.set(name, match[1]);
  }

  if (sumsText === undefined) {
    problems.push(`${SUMS_NAME} could not be read`);
  } else {
    if (digests.has(SUMS_NAME) && sumsSha256 !== digests.get(SUMS_NAME)) {
      problems.push(`${SUMS_NAME} content sha256 ${sumsSha256} differs from its asset digest ${digests.get(SUMS_NAME)}`);
    }
    const sums = parseSums(sumsText);
    problems.push(...sums.problems);
    const listed = expected.filter((name) => name !== SUMS_NAME);
    for (const name of listed) {
      const hex = sums.entries.get(name);
      if (hex === undefined) {
        problems.push(`${SUMS_NAME} does not list ${name}`);
      } else if (digests.has(name) && digests.get(name) !== hex) {
        problems.push(`asset ${name} digest ${digests.get(name)} differs from ${SUMS_NAME} ${hex}`);
      }
    }
    for (const name of sums.entries.keys()) {
      if (!listed.includes(name)) problems.push(`${SUMS_NAME} lists unexpected ${name}`);
    }
  }

  if (files !== undefined) {
    for (const name of expected) {
      const asset = assets.get(name);
      if (asset === undefined) continue;
      const file = files.get(name);
      if (file === undefined) {
        problems.push(`no local file for ${name}`);
        continue;
      }
      if (asset.size !== file.size) problems.push(`asset ${name} size ${asset.size} differs from local ${file.size}`);
      if (digests.has(name) && digests.get(name) !== file.sha256) {
        problems.push(`asset ${name} digest ${digests.get(name)} differs from local sha256 ${file.sha256}`);
      }
    }
  }
  return problems;
}

function allowedUrl(url, apiOrigin) {
  if (url.origin === apiOrigin) return true;
  return url.protocol === 'https:' && DOWNLOAD_HOSTS.includes(url.hostname);
}

async function request(fetchImpl, startUrl, apiOrigin, headers) {
  let url = new URL(startUrl);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    if (!allowedUrl(url, apiOrigin)) throw new Error(`refusing to fetch ${url.href}: host not allowed`);
    const response = await fetchImpl(url, { redirect: 'manual', headers });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      await response.body?.cancel();
      if (location === null) throw new Error(`redirect without location from ${url.href}`);
      url = new URL(location, url);
      continue;
    }
    const retryAt = rateLimitRetryAt(response.status, response.headers);
    if (retryAt !== undefined) {
      await response.body?.cancel();
      throw new RateLimitError(retryAt, response.status, url.href);
    }
    return { response, url };
  }
  throw new Error(`more than ${MAX_REDIRECTS} redirects for ${startUrl}`);
}

async function download(fetchImpl, asset, apiOrigin, { keep, maxBytes, toFile }) {
  const { response, url } = await request(fetchImpl, asset.browser_download_url, apiOrigin, {
    'User-Agent': 'synora-verify-release',
    Accept: 'application/octet-stream',
  });
  if (response.status !== 200) {
    await response.body?.cancel();
    throw new Error(`download of ${asset.name} from ${url.href} returned HTTP ${response.status}`);
  }
  const hash = createHash('sha256');
  const chunks = [];
  const out = toFile === undefined ? undefined : createWriteStream(toFile, { flags: 'wx' });
  let size = 0;
  try {
    for await (const chunk of response.body ?? []) {
      size += chunk.byteLength;
      if (size > maxBytes) throw new Error(`download of ${asset.name} exceeds ${maxBytes} bytes`);
      hash.update(chunk);
      if (keep) chunks.push(Buffer.from(chunk));
      if (out !== undefined && !out.write(chunk)) await new Promise((done) => out.once('drain', done));
    }
  } finally {
    if (out !== undefined) await new Promise((done, fail) => out.end((error) => (error ? fail(error) : done())));
  }
  return { size, sha256: hash.digest('hex'), bytes: keep ? Buffer.concat(chunks) : undefined };
}

export async function fetchRelease({ tag, api = DEFAULT_API, repo = DEFAULT_REPO, fetchImpl = fetch }) {
  const apiOrigin = new URL(api).origin;
  const url = `${api.replace(/\/$/, '')}/repos/${repo}/releases/tags/${encodeURIComponent(tag)}`;
  const { response } = await request(fetchImpl, url, apiOrigin, {
    'User-Agent': 'synora-verify-release',
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  });
  if (response.status === 404) {
    await response.body?.cancel();
    throw new Error(`release ${tag} is not public in ${repo} (missing, or still a draft)`);
  }
  if (response.status !== 200) {
    await response.body?.cancel();
    throw new Error(`release lookup for ${tag} returned HTTP ${response.status}`);
  }
  return response.json();
}

export async function verifyPublicRelease({
  tag,
  api = DEFAULT_API,
  repo = DEFAULT_REPO,
  metadataOnly = false,
  tarball,
  downloadDir,
  requireImmutable = false,
  fetchImpl = fetch,
  log = () => {},
}) {
  const version = versionFromTag(tag);
  const apiOrigin = new URL(api).origin;
  const release = await fetchRelease({ tag, api, repo, fetchImpl });
  log(`release: ${release.tag_name} draft=${release.draft} prerelease=${release.prerelease} immutable=${release.immutable ?? 'unknown'}`);
  const expected = expectedAssetNames(version);
  const assets = (Array.isArray(release.assets) ? release.assets : []).filter((asset) => expected.includes(asset.name));
  const problems = [];
  const files = metadataOnly ? undefined : new Map();
  let sumsText;
  let sumsSha256;
  let tarballBytes;
  for (const asset of assets) {
    const isSums = asset.name === SUMS_NAME;
    const isTarball = asset.name === tarballName(version);
    if (metadataOnly && !isSums && !(isTarball && tarball !== undefined)) continue;
    const maxBytes = isSums ? MAX_SUMS_BYTES : asset.size;
    try {
      const result = await download(fetchImpl, asset, apiOrigin, {
        keep: isSums || isTarball,
        maxBytes,
        toFile: downloadDir === undefined ? undefined : join(downloadDir, asset.name),
      });
      log(`downloaded: ${asset.name} ${result.size} B sha256 ${result.sha256}`);
      if (isSums) {
        sumsText = result.bytes.toString('utf8');
        sumsSha256 = result.sha256;
      }
      if (isTarball) tarballBytes = result.bytes;
      if (files !== undefined) files.set(asset.name, { size: result.size, sha256: result.sha256 });
      else if (isTarball && result.size !== asset.size) {
        problems.push(`asset ${asset.name} size ${asset.size} differs from downloaded ${result.size}`);
      }
    } catch (error) {
      if (error instanceof RateLimitError) throw error;
      problems.push(error instanceof Error ? error.message : String(error));
    }
  }
  problems.push(...checkRelease({ tag, release, sumsText, sumsSha256, files, requireImmutable }));
  if (tarball !== undefined) {
    const local = readFileSync(tarball);
    log(`local tarball: ${tarball} ${local.byteLength} B sha256 ${sha256Hex(local)}`);
    if (tarballBytes === undefined) problems.push(`tarball asset ${tarballName(version)} was not downloaded`);
    else if (!local.equals(tarballBytes)) problems.push(`local tarball ${tarball} is not byte-identical to the release asset ${tarballName(version)}`);
  }
  return { release, problems };
}

export function hashLocalDir(dir) {
  const files = new Map();
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (!statSync(path).isFile()) continue;
    const bytes = readFileSync(path);
    files.set(name, { size: bytes.byteLength, sha256: sha256Hex(bytes) });
  }
  return files;
}

export function verifyLocalRelease({ tag, releaseJson, localDir, expectDraft = false }) {
  const release = JSON.parse(readFileSync(releaseJson, 'utf8'));
  const files = hashLocalDir(localDir);
  const expected = expectedAssetNames(versionFromTag(tag));
  const problems = [];
  for (const name of files.keys()) if (!expected.includes(name)) problems.push(`unexpected local file ${name}`);
  let sumsText;
  let sumsSha256;
  try {
    const bytes = readFileSync(join(localDir, SUMS_NAME));
    sumsText = bytes.toString('utf8');
    sumsSha256 = sha256Hex(bytes);
  } catch {
    sumsText = undefined;
  }
  if (sumsText !== undefined) {
    const sums = parseSums(sumsText);
    for (const [name, hex] of sums.entries) {
      const file = files.get(name);
      if (file !== undefined && file.sha256 !== hex) problems.push(`local ${name} sha256 ${file.sha256} differs from ${SUMS_NAME} ${hex}`);
    }
  }
  problems.push(...checkRelease({ tag, release, sumsText, sumsSha256, files, expectDraft }));
  return { release, problems };
}

const USAGE = `usage:
  verify-release.mjs <tag> [--metadata-only] [--tarball <file>] [--download-dir <dir>] [--require-immutable] [--repo <owner/name>] [--api <url>]
  verify-release.mjs <tag> --release-json <file> --local-dir <dir> [--draft]
exit codes: 0 verified, 1 problems found, 2 bad arguments, 3 rate limited (transient, retry later)`;

export function parseArgs(argv) {
  const options = { metadataOnly: false, draft: false, requireImmutable: false };
  const valued = { '--tarball': 'tarball', '--download-dir': 'downloadDir', '--repo': 'repo', '--api': 'api', '--release-json': 'releaseJson', '--local-dir': 'localDir' };
  const positional = [];
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--metadata-only') options.metadataOnly = true;
    else if (arg === '--draft') options.draft = true;
    else if (arg === '--require-immutable') options.requireImmutable = true;
    else if (Object.hasOwn(valued, arg)) {
      const value = argv[index + 1];
      if (value === undefined) throw new Error(`${arg} needs a value`);
      options[valued[arg]] = value;
      index += 1;
    } else if (arg.startsWith('--')) throw new Error(`unknown option ${arg}`);
    else positional.push(arg);
  }
  if (positional.length !== 1) throw new Error('expected exactly one tag');
  options.tag = positional[0];
  versionFromTag(options.tag);
  const local = options.releaseJson !== undefined || options.localDir !== undefined;
  if (local && (options.releaseJson === undefined || options.localDir === undefined)) {
    throw new Error('--release-json and --local-dir go together');
  }
  if (!local && options.draft) throw new Error('--draft needs --release-json and --local-dir');
  if (local && (options.tarball !== undefined || options.downloadDir !== undefined || options.metadataOnly || options.api !== undefined)) {
    throw new Error('--release-json mode reads no network and takes no download options');
  }
  options.mode = local ? 'local' : 'public';
  return options;
}

export async function main(argv, { fetchImpl = fetch, out = console.log, err = console.error } = {}) {
  let options;
  try {
    options = parseArgs(argv);
  } catch (error) {
    err(`${error.message}\n${USAGE}`);
    return 2;
  }
  let result;
  try {
    if (options.mode === 'local') {
      result = verifyLocalRelease({
        tag: options.tag,
        releaseJson: resolve(options.releaseJson),
        localDir: resolve(options.localDir),
        expectDraft: options.draft,
      });
    } else {
      result = await verifyPublicRelease({
        tag: options.tag,
        api: options.api ?? DEFAULT_API,
        repo: options.repo ?? DEFAULT_REPO,
        metadataOnly: options.metadataOnly,
        tarball: options.tarball === undefined ? undefined : resolve(options.tarball),
        downloadDir: options.downloadDir === undefined ? undefined : resolve(options.downloadDir),
        requireImmutable: options.requireImmutable,
        fetchImpl,
        log: out,
      });
    }
  } catch (error) {
    if (error instanceof RateLimitError) {
      err(error.message);
      return EXIT_RATE_LIMITED;
    }
    err(`FAIL: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
  if (result.problems.length > 0) {
    err(`FAIL: ${result.problems.length} problem(s) in release ${options.tag}`);
    for (const problem of result.problems) err(`  - ${problem}`);
    return 1;
  }
  out(`OK: release ${options.tag} verified (${options.mode === 'local' ? 'local files against the API metadata' : options.metadataOnly ? 'public metadata and checksums' : 'public assets downloaded and hashed'})`);
  return 0;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = await main(process.argv.slice(2));
}
