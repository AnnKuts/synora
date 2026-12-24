import { mkdir, mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type CliDependencies,
  EXIT_UNAVAILABLE,
  offersDownload,
  runCli,
  type TerminalStreams,
} from '../../src/cli/cli.js';
import { unavailableDiagnostic } from '../../src/cli/desktop/diagnostics.js';
import type { DesktopUnavailable, EntryKind } from '../../src/cli/desktop/discover.js';
import type { DownloadDependencies } from '../../src/cli/desktop/download.js';
import type { DesktopDependencies } from '../../src/cli/desktop/launch.js';
import type { CommandRunner } from '../../src/cli/desktop/platform.js';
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
const HOME = '/Users/me';
const APP = '/Applications/synora.app';
const ASSET = `synora-${VERSION}-arm64.dmg`;
const BYTES = syntheticBytes(4096, 3);
const API_PATH = `/repos/AnnKuts/synora/releases/tags/${TAG}`;
const TTY: TerminalStreams = {
  stdin: { isTTY: true },
  stdout: { isTTY: true },
  stderr: { isTTY: true },
};

let fixture: Fixture;
let root: string;
let vault: string;
let downloads: string;
let temp: string;

beforeEach(async () => {
  fixture = await startFixture();
  root = await mkdtemp(join(tmpdir(), 'synora-offer-test-'));
  vault = join(root, 'my notes');
  downloads = join(root, 'Downloads');
  temp = join(root, 'tmp');
  await Promise.all([mkdir(vault), mkdir(downloads), mkdir(temp)]);
  fixture.route('api', API_PATH, (_request, response) =>
    sendJson(response, 200, {
      tag_name: TAG,
      draft: false,
      assets: [
        {
          name: ASSET,
          size: BYTES.length,
          digest: `sha256:${sha256(BYTES)}`,
          browser_download_url: `${fixture.origin('github')}/d/${ASSET}`,
        },
      ],
    }),
  );
  fixture.route('github', `/d/${ASSET}`, (_request, response) =>
    redirect(response, `${fixture.origin('cdn')}/b/${ASSET}`),
  );
  fixture.route('cdn', `/b/${ASSET}`, (_request, response) => sendBytes(response, BYTES));
});

afterEach(async () => {
  vi.unstubAllGlobals();
  await fixture.close();
  await rm(root, { recursive: true, force: true });
});

function plutil(protocol: string | null): CommandRunner {
  return (command, args) => {
    if (command !== 'plutil') return { status: 1, stdout: '' };
    if (args[1] === 'CFBundleShortVersionString') return { status: 0, stdout: '0.1.1-beta\n' };
    if (args[1] === 'SynoraLaunchProtocol' && protocol !== null) {
      return { status: 0, stdout: args[0] === '-type' ? 'integer\n' : `${protocol}\n` };
    }
    return { status: 1, stdout: '' };
  };
}

interface Setup {
  env?: NodeJS.ProcessEnv;
  terminal?: TerminalStreams;
  entries?: Record<string, EntryKind>;
  platform?: string;
  input?: string;
}

function setup({
  env = {},
  terminal = TTY,
  entries = {},
  platform = 'darwin',
  input = 'n\n',
}: Setup) {
  const fetched: string[] = [];
  const opened: string[][] = [];
  const stdin = new PassThrough();
  stdin.write(input);
  let prompt = '';
  const stderr = Object.assign(new PassThrough(), { isTTY: false });
  stderr.on('data', (chunk: Buffer) => {
    prompt += chunk.toString('utf8');
  });
  const desktop: Partial<DesktopDependencies> = {
    env,
    platform,
    arch: 'arm64',
    homedir: HOME,
    devMainScript: '/repo/dist/viewer/electron/main.cjs',
    inspect: (path) => entries[path] ?? null,
    run: plutil(null),
    spawn: () => {
      throw new Error('spawn must not be used');
    },
    wait: () => () => undefined,
  };
  const download: Partial<DownloadDependencies> = {
    fetch: (url, init) => {
      fetched.push(url);
      return fetch(url, init);
    },
    endpoints: fixture.endpoints(),
    tmpdir: temp,
    downloadsDir: downloads,
    stdin,
    stderr,
    terminal: false,
    now: () => 0,
    onInterrupt: () => () => undefined,
    openFile: async (command, args) => {
      opened.push([command, ...args]);
      return null;
    },
  };
  const dependencies: CliDependencies = {
    cliVersion: () => VERSION,
    desktop,
    download,
    terminal,
  };
  return { dependencies, fetched, opened, prompt: () => prompt, stdin };
}

async function cli(args: string[], dependencies: CliDependencies) {
  const out: string[] = [];
  const error: string[] = [];
  const code = await runCli(
    args,
    { out: (line) => out.push(line), error: (line) => error.push(line) },
    dependencies,
  );
  return { code, out, error };
}

const MISSING: DesktopUnavailable = {
  status: 'missing',
  platform: 'darwin-arm64',
  searched: [APP, `${HOME}/Applications/synora.app`],
};

describe('non-interactive sessions never prompt or download (AC-26.2, AC-27.6)', () => {
  it.each<[string, Setup]>([
    ['stdin is not a TTY', { terminal: { ...TTY, stdin: { isTTY: false } } }],
    ['stdout is not a TTY', { terminal: { ...TTY, stdout: {} } }],
    ['stderr is not a TTY', { terminal: { ...TTY, stderr: { isTTY: false } } }],
    ['CI=1', { env: { CI: '1' } }],
    ['CI=true', { env: { CI: 'true' } }],
    ['CI is set but empty', { env: { CI: '' } }],
    ['SYNORA_NO_DOWNLOAD=1', { env: { SYNORA_NO_DOWNLOAD: '1' } }],
    ['SYNORA_NO_DOWNLOAD=0', { env: { SYNORA_NO_DOWNLOAD: '0' } }],
  ])('%s: AC-26.1 diagnostic, exit 69, zero network', async (_case, scenario) => {
    const global = vi.fn(() => Promise.reject(new Error('network used')));
    vi.stubGlobal('fetch', global);
    const { dependencies, fetched, prompt, stdin } = setup(scenario);
    const result = await cli(['open', vault], dependencies);
    expect(result).toEqual({
      code: EXIT_UNAVAILABLE,
      out: [],
      error: unavailableDiagnostic(MISSING, VERSION),
    });
    expect(fetched).toEqual([]);
    expect(global).not.toHaveBeenCalled();
    expect(fixture.requests).toEqual([]);
    expect(prompt()).toBe('');
    expect(stdin.readableLength).toBe(2);
  });

  it('offers nothing for an unsupported platform, even on a TTY', async () => {
    const { dependencies, fetched } = setup({ platform: 'linux' });
    const result = await cli(['open', vault], dependencies);
    expect(result.code).toBe(EXIT_UNAVAILABLE);
    expect(result.error[0]).toBe(
      'Error: Synora Desktop is not available: there is no Synora Desktop build for linux-arm64',
    );
    expect(fetched).toEqual([]);
  });

  it('offers nothing when SYNORA_DESKTOP_PATH points to an outdated app', async () => {
    const override = '/opt/old/synora.app';
    const { dependencies, fetched } = setup({
      env: { SYNORA_DESKTOP_PATH: override },
      entries: {
        [override]: 'directory',
        [`${override}/Contents/MacOS/synora`]: 'executable',
      },
    });
    const result = await cli(['open', vault], dependencies);
    expect(result.code).toBe(EXIT_UNAVAILABLE);
    expect(result.error[0]).toMatch(/^Error: Synora Desktop is not available: SYNORA_DESKTOP_PATH/);
    expect(fetched).toEqual([]);
  });

  it('decides the offer only from the status, the environment and the three streams', () => {
    const incompatible = (kind: 'installed' | 'override'): DesktopUnavailable => ({
      status: 'incompatible',
      platform: 'darwin-arm64',
      requiredProtocol: 1,
      candidates: [
        {
          location: {
            kind,
            path: APP,
            executable: `${APP}/Contents/MacOS/synora`,
            leadingArgs: [],
            version: '0.1.1-beta',
            protocol: 0,
          },
          unreadable: null,
        },
      ],
    });
    expect(offersDownload(MISSING, {}, TTY)).toBe(true);
    expect(offersDownload(incompatible('installed'), {}, TTY)).toBe(true);
    expect(offersDownload(incompatible('override'), {}, TTY)).toBe(false);
    expect(offersDownload({ status: 'unsupported', platform: 'linux-x64' }, {}, TTY)).toBe(false);
    expect(offersDownload(MISSING, { GITHUB_TOKEN: 'x', HOME: '/h' }, TTY)).toBe(true);
    expect(offersDownload(MISSING, {}, { ...TTY, stdin: {} })).toBe(false);
  });
});

describe('interactive offer from synora open/visualize (AC-27.1, AC-27.2, AC-27.4)', () => {
  it('offers the download for a missing app and exits 69 when declined', async () => {
    const { dependencies, fetched, prompt } = setup({ input: 'n\n' });
    const result = await cli(['visualize', vault], dependencies);
    expect(result.code).toBe(EXIT_UNAVAILABLE);
    expect(result.error).toContain(`  Version:   ${VERSION}`);
    expect(result.error.slice(-3)).toEqual([
      'Not downloading. Install Synora Desktop from the release page:',
      `  Release:      https://github.com/AnnKuts/synora/releases/tag/${TAG}`,
      '  All releases: https://github.com/AnnKuts/synora/releases',
    ]);
    expect(prompt()).toBe('Download Synora Desktop? (Y/n) ');
    expect(fetched).toEqual([`${fixture.origin('api')}${API_PATH}`]);
  });

  it('downloads into the downloads folder and asks to rerun the original command', async () => {
    const { dependencies, opened } = setup({ input: 'y\n' });
    const result = await cli(['visualize', vault], dependencies);
    const saved = join(downloads, ASSET);
    expect(result.code).toBe(0);
    expect(result.error.at(-1)).toBe(`  3. Run again: synora visualize '${vault}'`);
    expect(opened).toEqual([['open', saved]]);
    expect(await readFile(saved)).toEqual(BYTES);
    expect(await readdir(temp)).toEqual([]);
  });

  it('offers the update for an installed 0.1.x app and never touches it (Q-17)', async () => {
    const { dependencies, fetched } = setup({ entries: { [APP]: 'directory' }, input: 'n\n' });
    const result = await cli(['open', vault], dependencies);
    expect(result.code).toBe(EXIT_UNAVAILABLE);
    expect(result.error.slice(0, 2)).toEqual([
      `Synora Desktop is not available: the app at ${APP} (version 0.1.1-beta) is too old for this CLI (launch protocol 0, required 1)`,
      `This CLI needs Synora Desktop ${VERSION}. Downloading it does not change the installed app; replace that app yourself after quitting it.`,
    ]);
    expect(fetched).toHaveLength(1);
  });

  it('passes GITHUB_TOKEN from the CLI environment to the API request only', async () => {
    const { dependencies } = setup({ env: { GITHUB_TOKEN: 'ghp_cli_token' }, input: 'y\n' });
    expect((await cli(['open', vault], dependencies)).code).toBe(0);
    expect(
      fixture.requests.map((entry) => [entry.server, entry.headers.authorization ?? null]),
    ).toEqual([
      ['api', 'Bearer ghp_cli_token'],
      ['github', null],
      ['cdn', null],
    ]);
  });
});
