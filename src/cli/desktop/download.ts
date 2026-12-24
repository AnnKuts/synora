import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, constants as fsConstants } from 'node:fs';
import { copyFile, link, mkdtemp, open, readFile, rm, unlink } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { describe, RELEASES_PAGE, releaseUrl } from './diagnostics.js';
import type { DesktopUnavailable } from './discover.js';
import { PLATFORMS, type PlatformAdapter, type PlatformTable } from './platform.js';
import { type Answer, askYesNo } from './prompt.js';

const EXIT_OK = 0;
const EXIT_FAILURE = 1;
const EXIT_UNAVAILABLE = 69;
const EXIT_INTERRUPTED = 130;

export const MAX_REDIRECTS = 5;
export const PROGRESS_INTERVAL_MS = 100;
export const CHECKSUMS_ASSET = 'SHA256SUMS.txt';

export interface DownloadEndpoints {
  releaseApi: string;
  apiHost: string;
  assetHosts: readonly string[];
  protocol: string;
}

export const GITHUB_ENDPOINTS: DownloadEndpoints = {
  releaseApi: 'https://api.github.com/repos/AnnKuts/synora/releases/tags/',
  apiHost: 'api.github.com',
  assetHosts: [
    'github.com',
    'release-assets.githubusercontent.com',
    'objects.githubusercontent.com',
  ],
  protocol: 'https:',
};

export interface WritableFile {
  write(data: Uint8Array): Promise<unknown>;
  close(): Promise<void>;
}

export interface DownloadFileSystem {
  mkdtemp(prefix: string): Promise<string>;
  rm(path: string): Promise<void>;
  create(path: string): Promise<WritableFile>;
  link(source: string, target: string): Promise<void>;
  copyExclusive(source: string, target: string): Promise<void>;
  unlink(path: string): Promise<void>;
  hashFile(path: string): Promise<string>;
  readText(path: string): Promise<string>;
}

export interface ErrorStream extends NodeJS.WritableStream {
  isTTY?: boolean;
}

export interface DownloadDependencies {
  env: NodeJS.ProcessEnv;
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  endpoints: DownloadEndpoints;
  tmpdir: string;
  downloadsDir: string;
  fs: DownloadFileSystem;
  stdin: NodeJS.ReadableStream;
  stderr: ErrorStream;
  terminal: boolean;
  now: () => number;
  onInterrupt: (handler: () => void) => () => void;
  openFile: (command: string, args: string[]) => Promise<string | null>;
  timeouts: { response: number; idle: number };
  platforms?: PlatformTable;
}

export interface DownloadOffer {
  detection: Extract<DesktopUnavailable, { status: 'missing' | 'incompatible' }>;
  version: string;
  argv: readonly string[];
  output: { error(line: string): void };
}

interface ReleaseAsset {
  name: string;
  size: number;
  digest: string | null;
  url: string;
}

interface Release {
  assets: ReleaseAsset[];
}

class Failure extends Error {
  constructor(
    readonly exitCode: number,
    readonly lines: string[],
  ) {
    super(lines[0]);
  }
}

class Interrupted extends Error {}

class TimedOut extends Error {}

export const nodeFileSystem: DownloadFileSystem = {
  mkdtemp: (prefix) => mkdtemp(prefix),
  rm: (path) => rm(path, { recursive: true, force: true }),
  create: async (path) => {
    const handle = await open(path, 'wx', 0o600);
    return { write: (data) => handle.write(data), close: () => handle.close() };
  },
  link: (source, target) => link(source, target),
  copyExclusive: (source, target) => copyFile(source, target, fsConstants.COPYFILE_EXCL),
  unlink: (path) => unlink(path),
  readText: (path) => readFile(path, 'utf8'),
  hashFile: (path) =>
    new Promise((resolvePromise, reject) => {
      const hash = createHash('sha256');
      createReadStream(path)
        .on('data', (chunk) => hash.update(chunk))
        .on('error', reject)
        .on('end', () => resolvePromise(hash.digest('hex')));
    }),
};

function runOpener(command: string, args: string[]): Promise<string | null> {
  return new Promise((resolvePromise) => {
    let child;
    try {
      child = spawn(command, args, { stdio: 'ignore' });
    } catch (error) {
      resolvePromise(errorCode(error) ?? (error as Error).message);
      return;
    }
    child.once('error', (error) => resolvePromise(errorCode(error) ?? error.message));
    child.once('exit', (code, signal) =>
      resolvePromise(
        code === 0
          ? null
          : signal === null
            ? `exited with code ${code ?? 'unknown'}`
            : `was terminated by ${signal}`,
      ),
    );
  });
}

export function systemDownload(): DownloadDependencies {
  return {
    env: process.env,
    fetch: (url, init) => fetch(url, init),
    endpoints: GITHUB_ENDPOINTS,
    tmpdir: tmpdir(),
    downloadsDir: join(homedir(), 'Downloads'),
    fs: nodeFileSystem,
    stdin: process.stdin,
    stderr: process.stderr,
    terminal: process.stdin.isTTY === true,
    now: () => Date.now(),
    onInterrupt: (handler) => {
      process.on('SIGINT', handler);
      return () => process.off('SIGINT', handler);
    },
    openFile: runOpener,
    timeouts: { response: 30_000, idle: 60_000 },
  };
}

function errorCode(error: unknown): string | null {
  const code = (error as NodeJS.ErrnoException | null)?.code;
  return typeof code === 'string' ? code : null;
}

function networkReason(error: unknown): string {
  if (error instanceof TimedOut) return 'the connection timed out';
  const cause = (error as { cause?: unknown } | null)?.cause;
  const code = errorCode(cause) ?? errorCode(error);
  if (code !== null) return code;
  if (cause instanceof Error) return cause.message;
  return error instanceof Error ? error.message : String(error);
}

export function formatBytes(bytes: number): string {
  const exact = `${String(bytes).replace(/\B(?=(\d{3})+(?!\d))/g, ',')} bytes`;
  const units = ['kB', 'MB', 'GB'];
  let value = bytes;
  let unit = '';
  for (const next of units) {
    if (value < 1000) break;
    value /= 1000;
    unit = next;
  }
  return unit === '' ? exact : `${value.toFixed(1)} ${unit} (${exact})`;
}

function shortBytes(bytes: number): string {
  return `${(bytes / 1_000_000).toFixed(1)} MB`;
}

export function shellQuote(value: string): string {
  return /^[\w./:=@%+-]+$/.test(value) ? value : `'${value.replace(/'/g, `'\\''`)}'`;
}

export type UrlProblem = 'protocol' | 'credentials' | 'host' | null;

export function checkUrl(url: URL, protocol: string, hosts: readonly string[]): UrlProblem {
  if (url.protocol !== protocol) return 'protocol';
  if (url.username !== '' || url.password !== '') return 'credentials';
  if (!hosts.includes(url.host)) return 'host';
  return null;
}

function parseUrl(text: string, base?: URL): URL | null {
  try {
    return new URL(text, base);
  } catch {
    return null;
  }
}

const DIGEST = /^sha256:([0-9a-f]{64})$/;

export function parseChecksums(text: string): Map<string, string> {
  const sums = new Map<string, string>();
  for (const line of text.split(/\r?\n/)) {
    const match = /^([0-9a-fA-F]{64}) [ *](.+)$/.exec(line);
    if (match !== null) sums.set(match[2] as string, (match[1] as string).toLowerCase());
  }
  return sums;
}

function isAsset(value: unknown): value is ReleaseAsset {
  const asset = value as Record<string, unknown> | null;
  return (
    typeof asset === 'object' &&
    asset !== null &&
    typeof asset['name'] === 'string' &&
    typeof asset['size'] === 'number' &&
    Number.isSafeInteger(asset['size']) &&
    asset['size'] >= 0 &&
    (asset['digest'] === null ||
      asset['digest'] === undefined ||
      typeof asset['digest'] === 'string')
  );
}

function readRelease(body: unknown, tag: string): Release | null {
  const release = body as Record<string, unknown> | null;
  if (typeof release !== 'object' || release === null) return null;
  if (release['tag_name'] !== tag) return null;
  const assets = release['assets'];
  if (!Array.isArray(assets) || !assets.every(isAsset)) return null;
  return {
    assets: assets.map((asset) => {
      const raw = asset as unknown as Record<string, unknown>;
      return {
        name: asset.name,
        size: asset.size,
        digest: typeof raw['digest'] === 'string' ? raw['digest'] : null,
        url: typeof raw['browser_download_url'] === 'string' ? raw['browser_download_url'] : '',
      };
    }),
  };
}

interface Session {
  deps: DownloadDependencies;
  version: string;
  interrupt: AbortSignal;
  output: (line: string) => void;
}

function manual(session: Session): string[] {
  return [`  Release:      ${releaseUrl(session.version)}`, `  All releases: ${RELEASES_PAGE}`];
}

function guard(session: Session, milliseconds: number) {
  const controller = new AbortController();
  const onInterrupt = (): void => controller.abort(new Interrupted());
  session.interrupt.addEventListener('abort', onInterrupt);
  let timer: ReturnType<typeof setTimeout> | null = null;
  const arm = (limit = milliseconds): void => {
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(() => controller.abort(new TimedOut()), limit);
  };
  return {
    signal: controller.signal,
    arm,
    stop: (): void => {
      if (timer !== null) clearTimeout(timer);
      session.interrupt.removeEventListener('abort', onInterrupt);
    },
    reason: (error: unknown): unknown =>
      session.interrupt.aborted
        ? new Interrupted()
        : controller.signal.aborted
          ? controller.signal.reason
          : error,
  };
}

function rethrow(error: unknown, session: Session, what: string): never {
  if (error instanceof Failure || error instanceof Interrupted) throw error;
  if (session.interrupt.aborted) throw new Interrupted();
  throw new Failure(EXIT_FAILURE, [
    `Error: Cannot download Synora Desktop: network error while ${what} (${networkReason(error)}).`,
    'Check the connection and run the command again, or download Synora Desktop manually:',
    ...manual(session),
  ]);
}

function notPublished(session: Session, tag: string): Failure {
  return new Failure(EXIT_UNAVAILABLE, [
    `Error: Synora Desktop is not available: there is no published release ${tag} on GitHub.`,
    `Synora Desktop ${session.version} may not be released yet; see the releases page:`,
    ...manual(session),
  ]);
}

async function fetchRelease(session: Session): Promise<Release> {
  const { deps, version } = session;
  const tag = `v${version}`;
  const url = parseUrl(`${deps.endpoints.releaseApi}${encodeURIComponent(tag)}`);
  if (url === null || checkUrl(url, deps.endpoints.protocol, [deps.endpoints.apiHost]) !== null) {
    throw new Failure(EXIT_FAILURE, ['Error: the release metadata address is not allowed.']);
  }
  const headers: Record<string, string> = {
    accept: 'application/vnd.github+json',
    'x-github-api-version': '2022-11-28',
    'user-agent': `synora-cli/${version}`,
  };
  const token = deps.env['GITHUB_TOKEN'];
  if (token !== undefined && token !== '') {
    headers['authorization'] = `Bearer ${token}`;
  }
  const timer = guard(session, deps.timeouts.response);
  timer.arm();
  try {
    const response = await deps.fetch(url.href, {
      redirect: 'manual',
      headers,
      signal: timer.signal,
    });
    if (response.status === 404) {
      await response.body?.cancel();
      throw notPublished(session, tag);
    }
    const remaining = response.headers.get('x-ratelimit-remaining');
    if (response.status === 429 || (response.status === 403 && remaining === '0')) {
      await response.body?.cancel();
      const reset = Number(response.headers.get('x-ratelimit-reset'));
      const when =
        Number.isFinite(reset) && reset > 0
          ? `The limit resets at ${new Date(reset * 1000).toISOString()}.`
          : 'Try again later.';
      throw new Failure(EXIT_FAILURE, [
        `Error: Cannot download Synora Desktop: the GitHub API rate limit is exhausted (HTTP ${response.status}).`,
        `${when} Set GITHUB_TOKEN to a GitHub token to raise the limit, or download Synora Desktop manually:`,
        ...manual(session),
      ]);
    }
    if (response.status !== 200) {
      await response.body?.cancel();
      throw new Failure(EXIT_FAILURE, [
        `Error: Cannot download Synora Desktop: GitHub answered HTTP ${response.status} for release ${tag}.`,
        ...(response.status === 401 && headers['authorization'] !== undefined
          ? ['Check the token in GITHUB_TOKEN, or unset it.']
          : []),
        'Run the command again later, or download Synora Desktop manually:',
        ...manual(session),
      ]);
    }
    const text = await response.text();
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
    if ((body as { draft?: unknown } | null)?.draft === true) {
      throw notPublished(session, tag);
    }
    const release = readRelease(body, tag);
    if (release === null) {
      throw new Failure(EXIT_FAILURE, [
        `Error: Cannot download Synora Desktop: GitHub returned unexpected metadata for release ${tag}.`,
        'Download Synora Desktop manually:',
        ...manual(session),
      ]);
    }
    return release;
  } catch (error) {
    rethrow(timer.reason(error), session, 'reading the release metadata');
  } finally {
    timer.stop();
  }
}

function expectedDigest(session: Session, asset: ReleaseAsset): string {
  const match = asset.digest === null ? null : DIGEST.exec(asset.digest);
  if (match === null) {
    throw new Failure(EXIT_FAILURE, [
      `Error: verification failed: the release does not publish a SHA-256 digest for ${asset.name}${asset.digest === null ? '' : ` (found "${asset.digest}")`}.`,
      'Nothing was downloaded. Download Synora Desktop manually and check it yourself:',
      ...manual(session),
    ]);
  }
  return match[1] as string;
}

function blocked(session: Session, url: string, problem: Exclude<UrlProblem, null>): Failure {
  const why =
    problem === 'protocol'
      ? 'is not HTTPS'
      : problem === 'credentials'
        ? 'contains credentials'
        : 'is not an allowed GitHub download host';
  return new Failure(EXIT_FAILURE, [
    `Error: Cannot download Synora Desktop: the download address ${url} ${why}; the download was stopped.`,
    'Download Synora Desktop manually:',
    ...manual(session),
  ]);
}

async function openAsset(
  session: Session,
  asset: ReleaseAsset,
  signal: AbortSignal,
): Promise<Response> {
  const { endpoints } = session.deps;
  const first = parseUrl(asset.url);
  if (first === null) {
    throw blocked(session, asset.url, 'host');
  }
  let current: URL = first;
  for (let hop = 0; ; hop += 1) {
    const problem = checkUrl(current, endpoints.protocol, endpoints.assetHosts);
    if (problem !== null) throw blocked(session, current.href, problem);
    const response = await session.deps.fetch(current.href, {
      redirect: 'manual',
      headers: {
        'user-agent': `synora-cli/${session.version}`,
        accept: 'application/octet-stream',
      },
      signal,
    });
    if (![301, 302, 303, 307, 308].includes(response.status)) {
      if (response.status !== 200) {
        await response.body?.cancel();
        throw new Failure(EXIT_FAILURE, [
          `Error: Cannot download Synora Desktop: HTTP ${response.status} for ${asset.name}.`,
          'Run the command again later, or download Synora Desktop manually:',
          ...manual(session),
        ]);
      }
      return response;
    }
    await response.body?.cancel();
    const location = response.headers.get('location');
    const next: URL | null = location === null ? null : parseUrl(location, current);
    if (hop >= MAX_REDIRECTS || next === null) {
      throw new Failure(EXIT_FAILURE, [
        `Error: Cannot download Synora Desktop: ${next === null ? 'a redirect without a valid target' : `more than ${MAX_REDIRECTS} redirects`} for ${asset.name}.`,
        'Download Synora Desktop manually:',
        ...manual(session),
      ]);
    }
    current = next;
  }
}

function verificationFailure(session: Session, asset: ReleaseAsset, detail: string): Failure {
  return new Failure(EXIT_FAILURE, [
    `Error: verification failed for ${asset.name}: ${detail}. The downloaded data was deleted.`,
    'Run the command again, or download Synora Desktop manually:',
    ...manual(session),
  ]);
}

function diskFailure(session: Session, path: string, error: unknown): Failure {
  return new Failure(EXIT_FAILURE, [
    `Error: Cannot save Synora Desktop to ${path} (${errorCode(error) ?? (error as Error).message}).`,
    'Free some disk space or make the folder writable, then run the command again, or download Synora Desktop manually:',
    ...manual(session),
  ]);
}

async function download(
  session: Session,
  asset: ReleaseAsset,
  digest: string,
  path: string,
  progress: boolean,
): Promise<void> {
  const { deps } = session;
  const timer = guard(session, deps.timeouts.response);
  timer.arm();
  let file: WritableFile | null = null;
  let lineOpen = false;
  try {
    const response = await openAsset(session, asset, timer.signal);
    const announced = Number(response.headers.get('content-length') ?? Number.NaN);
    if (Number.isFinite(announced) && announced > asset.size) {
      await response.body?.cancel();
      throw verificationFailure(
        session,
        asset,
        `the server announced ${announced} bytes, but the release lists ${asset.size}`,
      );
    }
    try {
      file = await deps.fs.create(path);
    } catch (error) {
      throw diskFailure(session, path, error);
    }
    const reader = response.body?.getReader();
    const hash = createHash('sha256');
    let received = 0;
    let shown = Number.NEGATIVE_INFINITY;
    const show = (force: boolean): void => {
      if (!progress) return;
      const now = deps.now();
      if (!force && now - shown < PROGRESS_INTERVAL_MS) return;
      shown = now;
      lineOpen = true;
      const percent = asset.size === 0 ? 100 : Math.floor((received / asset.size) * 100);
      deps.stderr.write(
        `\rDownloading ${asset.name}: ${shortBytes(received)} of ${shortBytes(asset.size)} (${percent}%)\u001b[K`,
      );
    };
    show(true);
    while (reader !== undefined) {
      timer.arm(deps.timeouts.idle);
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
      if (received > asset.size) {
        await reader.cancel().catch(() => undefined);
        throw verificationFailure(
          session,
          asset,
          `received more than the ${asset.size} bytes listed in the release`,
        );
      }
      hash.update(value);
      try {
        await file.write(value);
      } catch (error) {
        await reader.cancel().catch(() => undefined);
        throw diskFailure(session, path, error);
      }
      show(false);
    }
    show(true);
    if (received !== asset.size) {
      throw verificationFailure(
        session,
        asset,
        `received ${received} bytes, but the release lists ${asset.size}`,
      );
    }
    const actual = hash.digest('hex');
    if (actual !== digest) {
      throw verificationFailure(
        session,
        asset,
        `SHA-256 ${actual} does not match the release digest ${digest}`,
      );
    }
  } catch (error) {
    rethrow(timer.reason(error), session, `downloading ${asset.name}`);
  } finally {
    timer.stop();
    if (lineOpen) deps.stderr.write('\n');
    if (file !== null) await file.close().catch(() => undefined);
  }
}

const LINK_UNSUPPORTED = new Set(['EXDEV', 'EPERM', 'ENOTSUP', 'EOPNOTSUPP', 'ENOSYS']);

export function candidateName(name: string, index: number): string {
  if (index === 0) return name;
  const extension = extname(name);
  return `${name.slice(0, name.length - extension.length)} (${index})${extension}`;
}

async function place(
  session: Session,
  source: string,
  name: string,
  digest: string,
): Promise<string> {
  const { fs, downloadsDir } = session.deps;
  let copy = false;
  for (let index = 0; index < 1000; index += 1) {
    const target = join(downloadsDir, candidateName(name, index));
    if (!copy) {
      try {
        await fs.link(source, target);
        return target;
      } catch (error) {
        const code = errorCode(error);
        if (code === 'EEXIST') continue;
        if (code === null || !LINK_UNSUPPORTED.has(code)) throw diskFailure(session, target, error);
        copy = true;
      }
    }
    try {
      await fs.copyExclusive(source, target);
    } catch (error) {
      if (errorCode(error) === 'EEXIST') continue;
      await fs.unlink(target).catch(() => undefined);
      throw diskFailure(session, target, error);
    }
    let copied: string | null;
    try {
      copied = await fs.hashFile(target);
    } catch {
      copied = null;
    }
    if (copied !== digest) {
      await fs.unlink(target).catch(() => undefined);
      throw new Failure(EXIT_FAILURE, [
        `Error: verification failed for ${target}: the copy does not match the verified download. The copy was deleted.`,
        'Run the command again, or download Synora Desktop manually:',
        ...manual(session),
      ]);
    }
    return target;
  }
  throw diskFailure(session, join(downloadsDir, name), new Error('no free file name'));
}

async function verifiedChecksums(
  session: Session,
  release: Release,
  directory: string,
): Promise<Map<string, string> | null> {
  const asset = release.assets.find((entry) => entry.name === CHECKSUMS_ASSET);
  if (asset === undefined) return null;
  const digest = expectedDigest(session, asset);
  const path = join(directory, CHECKSUMS_ASSET);
  await download(session, asset, digest, path, false);
  let text: string;
  try {
    text = await session.deps.fs.readText(path);
  } catch (error) {
    throw diskFailure(session, path, error);
  }
  return parseChecksums(text);
}

function intro(offer: DownloadOffer): string[] {
  const { reason, details } = describe(offer.detection, offer.version);
  const lines = [`Synora Desktop is not available: ${reason}`, ...details];
  if (offer.detection.status === 'incompatible') {
    lines.push(
      `This CLI needs Synora Desktop ${offer.version}. Downloading it does not change the installed app; replace that app yourself after quitting it.`,
    );
  }
  return lines;
}

async function confirm(session: Session, asset: ReleaseAsset, platform: string): Promise<Answer> {
  const { deps } = session;
  session.output('A matching Synora Desktop is available from the official GitHub release:');
  session.output(`  Version:   ${session.version}`);
  session.output(`  Platform:  ${platform.replace('-', ' ')}`);
  session.output(`  File:      ${asset.name}`);
  session.output(`  Size:      ${formatBytes(asset.size)}`);
  session.output(`  Release:   ${releaseUrl(session.version)}`);
  return askYesNo(
    'Download Synora Desktop? (Y/n) ',
    { input: deps.stdin, output: deps.stderr, terminal: deps.terminal },
    session.interrupt,
  );
}

function interrupted(session: Session): number {
  session.output('Interrupted; nothing was saved.');
  return EXIT_INTERRUPTED;
}

async function flow(
  offer: DownloadOffer,
  adapter: PlatformAdapter,
  session: Session,
): Promise<number> {
  const { deps, version } = session;
  intro(offer).forEach(session.output);
  const release = await fetchRelease(session);
  const name = adapter.assetName(version);
  const asset = release.assets.find((entry) => entry.name === name);
  if (asset === undefined) {
    const available = release.assets.map((entry) => entry.name);
    throw new Failure(EXIT_UNAVAILABLE, [
      `Error: Synora Desktop is not available: release v${version} has no file for ${offer.detection.platform} (expected ${name}).`,
      `Files in the release: ${available.length === 0 ? 'none' : available.join(', ')}`,
      ...manual(session),
    ]);
  }
  const digest = expectedDigest(session, asset);
  const answer = await confirm(session, asset, offer.detection.platform);
  if (answer === 'interrupted') return interrupted(session);
  if (answer === 'no') {
    session.output('Not downloading. Install Synora Desktop from the release page:');
    manual(session).forEach(session.output);
    return EXIT_UNAVAILABLE;
  }
  let directory: string;
  try {
    directory = await deps.fs.mkdtemp(join(deps.tmpdir, 'synora-'));
  } catch (error) {
    throw diskFailure(session, deps.tmpdir, error);
  }
  let saved: string;
  try {
    const sums = await verifiedChecksums(session, release, directory);
    const temporary = join(directory, name);
    await download(session, asset, digest, temporary, deps.stderr.isTTY === true);
    if (sums !== null) {
      const listed = sums.get(name);
      if (listed !== digest) {
        throw verificationFailure(
          session,
          asset,
          listed === undefined
            ? `${CHECKSUMS_ASSET} has no entry for it`
            : `${CHECKSUMS_ASSET} lists ${listed}, but the file has ${digest}`,
        );
      }
    }
    if (session.interrupt.aborted) throw new Interrupted();
    saved = await place(session, temporary, name, digest);
  } finally {
    await deps.fs.rm(directory).catch(() => undefined);
  }
  session.output(`Downloaded and verified: ${saved}`);
  const opener = adapter.openInstaller(saved);
  const problem = await deps.openFile(opener.command, opener.args);
  const rerun = `synora ${offer.argv.map(shellQuote).join(' ')}`;
  if (problem === null) {
    session.output('Synora Desktop is not installed yet. The disk image was opened; to finish:');
  } else {
    session.output(
      `Could not open the disk image (${opener.command} ${problem}). Synora Desktop is not installed yet; to finish:`,
    );
    session.output(`  0. Open ${saved} in Finder.`);
  }
  session.output('  1. In the disk image window, drag synora to Applications.');
  session.output('  2. Eject the disk image.');
  session.output(`  3. Run again: ${rerun}`);
  return EXIT_OK;
}

export async function offerDownload(
  offer: DownloadOffer,
  overrides: Partial<DownloadDependencies> = {},
): Promise<number> {
  const deps: DownloadDependencies = { ...systemDownload(), ...overrides };
  const adapter = (deps.platforms ?? PLATFORMS)[offer.detection.platform];
  const output = (line: string): void => offer.output.error(line);
  if (adapter === undefined) {
    output(`Error: there is no Synora Desktop build for ${offer.detection.platform}.`);
    return EXIT_UNAVAILABLE;
  }
  const controller = new AbortController();
  const unsubscribe = deps.onInterrupt(() => controller.abort());
  const session: Session = { deps, version: offer.version, interrupt: controller.signal, output };
  try {
    return await flow(offer, adapter, session);
  } catch (error) {
    if (
      error instanceof Interrupted ||
      (controller.signal.aborted && !(error instanceof Failure))
    ) {
      return interrupted(session);
    }
    if (error instanceof Failure) {
      error.lines.forEach(output);
      return error.exitCode;
    }
    throw error;
  } finally {
    unsubscribe();
  }
}
