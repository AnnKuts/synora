import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { PassThrough } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type CliDependencies,
  EXIT_UNAVAILABLE,
  offersDownload,
  runCli,
  type TerminalStreams,
  withAbsoluteDirectory,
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
  arch?: string;
  files?: Record<string, string>;
  downloadsDir?: string;
  input?: string;
}

function setup({
  env = {},
  terminal = TTY,
  entries = {},
  platform = 'darwin',
  arch = 'arm64',
  files = {},
  downloadsDir = downloads,
  input = 'n\n',
}: Setup) {
  const fetched: string[] = [];
  const reads: string[] = [];
  const commands: string[] = [];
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
    arch,
    homedir: HOME,
    devMainScript: '/repo/dist/viewer/electron/main.cjs',
    inspect: (path) => entries[path] ?? null,
    run: (command, args) => {
      commands.push([command, ...args].join(' '));
      return plutil(null)(command, args);
    },
    readFile: (path, maxBytes) => {
      reads.push(path);
      const text = files[path];
      if (text === undefined) return { ok: false, reason: 'cannot be read (ENOENT)' };
      return text.length > maxBytes
        ? { ok: false, reason: `is larger than ${maxBytes} bytes` }
        : { ok: true, text };
    },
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
    downloadsDir,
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
  return { dependencies, fetched, opened, reads, commands, prompt: () => prompt, stdin };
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
    const { dependencies, fetched } = setup({ platform: 'linux', arch: 'riscv64' });
    const result = await cli(['open', vault], dependencies);
    expect(result.code).toBe(EXIT_UNAVAILABLE);
    expect(result.error[0]).toBe(
      'Error: Synora Desktop is not available: there is no Synora Desktop build for linux-riscv64',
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

function shellWords(line: string): string[] {
  const output = execFileSync('/bin/sh', ['-c', `printf '%s\\0' ${line}`], { encoding: 'utf8' });
  return output.split('\0').slice(0, -1);
}

describe('rerun line keeps the invocation and uses the absolute vault path (FR-31, D-115)', () => {
  it.each<[string, string, (dir: string) => string[], (abs: string) => string[], string]>([
    [
      'visualize with a relative path',
      'my notes',
      (dir) => ['visualize', relative(process.cwd(), dir)],
      (abs) => ['visualize', abs],
      `synora visualize '{abs}'`,
    ],
    [
      'open --dir <relative>',
      'my notes',
      (dir) => ['open', '--dir', relative(process.cwd(), dir)],
      (abs) => ['open', '--dir', abs],
      `synora open --dir '{abs}'`,
    ],
    [
      'open --dir=<relative>',
      'my notes',
      (dir) => ['open', `--dir=${relative(process.cwd(), dir)}`],
      (abs) => ['open', `--dir=${abs}`],
      `synora open '--dir={abs}'`,
    ],
    [
      'open -- <relative path to a name with a leading dash>',
      '-notes',
      (dir) => ['open', '--', relative(process.cwd(), dir)],
      (abs) => ['open', '--', abs],
      'synora open -- {abs}',
    ],
    [
      'visualize <absolute> with a single quote',
      "Tom's notes",
      (dir) => ['visualize', dir],
      (abs) => ['visualize', abs],
      `synora visualize '{root}/Tom'\\''s notes'`,
    ],
    [
      'double quotes',
      'say "hi"',
      (dir) => ['visualize', dir],
      (abs) => ['visualize', abs],
      `synora visualize '{root}/say "hi"'`,
    ],
    [
      'a dollar sign',
      '$HOME notes',
      (dir) => ['visualize', dir],
      (abs) => ['visualize', abs],
      `synora visualize '{root}/$HOME notes'`,
    ],
    [
      'backticks',
      '`touch pwned`',
      (dir) => ['visualize', dir],
      (abs) => ['visualize', abs],
      "synora visualize '{root}/`touch pwned`'",
    ],
    [
      'a newline',
      'two\nlines',
      (dir) => ['open', dir],
      (abs) => ['open', abs],
      `synora open '{root}/two\nlines'`,
    ],
    [
      'non-ASCII letters',
      'Нотатки ünd 笔记',
      (dir) => ['open', '--dir', dir],
      (abs) => ['open', '--dir', abs],
      `synora open --dir '{root}/Нотатки ünd 笔记'`,
    ],
    [
      'a name starting with =',
      '=notes',
      (dir) => ['visualize', relative(process.cwd(), dir)],
      (abs) => ['visualize', abs],
      'synora visualize {abs}',
    ],
  ])('%s', async (_case, name, args, words, line) => {
    const dir = join(root, name);
    await mkdir(dir, { recursive: true });
    const { dependencies, opened, commands } = setup({ input: 'y\n' });
    const result = await cli(args(dir), dependencies);
    expect(result.code).toBe(0);
    const expected = line.replaceAll('{abs}', dir).replaceAll('{root}', root);
    expect(result.error.at(-1)).toBe(`  3. Run again: ${expected}`);
    expect(shellWords(expected)).toEqual(['synora', ...words(dir)]);
    expect(opened).toEqual([['open', join(downloads, ASSET)]]);
    expect(commands).toEqual([]);
  });

  it('keeps "open" without a directory as it was typed', async () => {
    const { dependencies } = setup({ input: 'y\n' });
    const result = await cli(['open'], dependencies);
    expect(result.code).toBe(0);
    expect(result.error.at(-1)).toBe('  3. Run again: synora open');
  });

  it.each<[string[], string, string[]]>([
    [['visualize', 'notes'], '/v/notes', ['visualize', '/v/notes']],
    [['open', 'notes'], '/v/notes', ['open', '/v/notes']],
    [['open', '--dir=-notes'], '/v/-notes', ['open', '--dir=/v/-notes']],
    [['open', '--dir=a=b'], '/v/a=b', ['open', '--dir=/v/a=b']],
    [['open', '--', '-notes'], '/v/-notes', ['open', '--', '/v/-notes']],
    [['open', '--', '--dir'], '/v/--dir', ['open', '--', '/v/--dir']],
    [['--dir', 'n', 'open'], '/v/n', ['--dir', '/v/n', 'open']],
    [['visualize', '--', 'n'], '/v/n', ['visualize', '--', '/v/n']],
    [['open'], '/unused', ['open']],
    [['open', '--dir', 'a', '--dir', 'b'], '/abs/b', ['open', '--dir', 'a', '--dir', '/abs/b']],
    [['open', '--dir=a', '--dir', 'b'], '/abs/b', ['open', '--dir=a', '--dir', '/abs/b']],
  ])('replaces only the directory argument of %j', (argv, absolute, expected) => {
    expect(withAbsoluteDirectory(argv, absolute)).toEqual(expected);
  });
});

const DEB = `synora-desktop_${VERSION}_amd64.deb`;
const DEB_BYTES = syntheticBytes(5000, 11);
const DEB_ARM64 = `synora-desktop_${VERSION}_arm64.deb`;
const DEB_ARM64_BYTES = syntheticBytes(6000, 13);
const OPT = '/opt/synora';
const LINUX_PATH = '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin';
const TOOLS: Record<string, EntryKind> = {
  '/usr/bin/dpkg': 'executable',
  '/usr/bin/apt': 'executable',
};
const DEBIAN_12 =
  'PRETTY_NAME="Debian GNU/Linux 12 (bookworm)"\nNAME="Debian GNU/Linux"\nVERSION_ID="12"\nID=debian\n';
const UBUNTU_24 =
  'PRETTY_NAME="Ubuntu 24.04.1 LTS"\nNAME="Ubuntu"\nVERSION_ID="24.04"\nID=ubuntu\nID_LIKE=debian\n';
const LINUX_FOOTER = [
  `  CLI version:  ${VERSION}`,
  '  Platform:     linux-x64',
  `  Release:      https://github.com/AnnKuts/synora/releases/tag/${TAG}`,
  '  All releases: https://github.com/AnnKuts/synora/releases',
];

function linux(overrides: Setup = {}): Setup {
  return {
    platform: 'linux',
    arch: 'x64',
    env: { PATH: LINUX_PATH },
    entries: TOOLS,
    files: { '/etc/os-release': DEBIAN_12 },
    ...overrides,
  };
}

describe('Linux deb download offer on x64 and arm64 (FR-30, AC-30.1, AC-30.2, D-117, D-118, D-119)', () => {
  let spaced: string;

  beforeEach(async () => {
    spaced = join(root, 'My Downloads');
    await mkdir(spaced);
    const sums = `${sha256(BYTES)}  ${ASSET}\n${sha256(DEB_BYTES)}  ${DEB}\n${sha256(DEB_ARM64_BYTES)}  ${DEB_ARM64}\n`;
    const listed = (name: string, bytes: Buffer | string) => ({
      name,
      size: Buffer.byteLength(bytes),
      digest: `sha256:${sha256(bytes)}`,
      browser_download_url: `${fixture.origin('github')}/d/${name}`,
    });
    fixture.route('api', API_PATH, (_request, response) =>
      sendJson(response, 200, {
        tag_name: TAG,
        draft: false,
        assets: [
          listed(ASSET, BYTES),
          listed(DEB, DEB_BYTES),
          listed(DEB_ARM64, DEB_ARM64_BYTES),
          listed('SHA256SUMS.txt', sums),
        ],
      }),
    );
    for (const [name, bytes] of [
      [DEB, DEB_BYTES],
      [DEB_ARM64, DEB_ARM64_BYTES],
      ['SHA256SUMS.txt', Buffer.from(sums)],
    ] as const) {
      fixture.route('github', `/d/${name}`, (_request, response) =>
        redirect(response, `${fixture.origin('cdn')}/b/${name}`),
      );
      fixture.route('cdn', `/b/${name}`, (_request, response) => sendBytes(response, bytes));
    }
  });

  it('downloads and verifies the deb on Debian, opens nothing and prints the apt command and the rerun line', async () => {
    const { dependencies, opened, reads, commands, prompt, stdin } = setup(
      linux({ input: 'y\n', downloadsDir: spaced }),
    );
    const result = await cli(['visualize', relative(process.cwd(), vault)], dependencies);
    const saved = join(spaced, DEB);
    expect(result).toEqual({
      code: 0,
      out: [],
      error: [
        `Synora Desktop is not available: no installed app was found (searched: ${OPT})`,
        'A matching Synora Desktop is available from the official GitHub release:',
        `  Version:   ${VERSION}`,
        '  Platform:  linux x64',
        `  File:      ${DEB}`,
        '  Size:      5.0 kB (5,000 bytes)',
        `  Release:   https://github.com/AnnKuts/synora/releases/tag/${TAG}`,
        `Downloaded and verified: ${saved}`,
        'Synora Desktop is not installed yet; to finish:',
        `  1. Install the package: sudo apt install '${saved}'`,
        `  2. Run again: synora visualize '${vault}'`,
      ],
    });
    expect(shellWords(`sudo apt install '${saved}'`)).toEqual(['sudo', 'apt', 'install', saved]);
    expect(prompt()).toBe('Download Synora Desktop? (Y/n) ');
    expect(stdin.readableLength).toBe(0);
    expect(await readFile(saved)).toEqual(DEB_BYTES);
    expect(await readdir(spaced)).toEqual([DEB]);
    expect(await readdir(temp)).toEqual([]);
    expect(opened).toEqual([]);
    expect(commands).toEqual([]);
    expect(reads).toEqual(['/etc/os-release']);
    expect(fixture.requests.map(({ server, path }) => `${server} ${path}`)).toEqual([
      `api ${API_PATH}`,
      'github /d/SHA256SUMS.txt',
      'cdn /b/SHA256SUMS.txt',
      `github /d/${DEB}`,
      `cdn /b/${DEB}`,
    ]);
  });

  it.each<['x64' | 'arm64', string, Buffer, string]>([
    ['x64', DEB, DEB_BYTES, '5.0 kB (5,000 bytes)'],
    ['arm64', DEB_ARM64, DEB_ARM64_BYTES, '6.0 kB (6,000 bytes)'],
  ])(
    'downloads only the deb of its own architecture on linux-%s from a release that lists both (D-119)',
    async (arch, name, bytes, size) => {
      const { dependencies, opened, commands } = setup(
        linux({ arch, input: 'y\n', downloadsDir: spaced }),
      );
      const result = await cli(['open', vault], dependencies);
      const saved = join(spaced, name);
      expect(result).toEqual({
        code: 0,
        out: [],
        error: [
          `Synora Desktop is not available: no installed app was found (searched: ${OPT})`,
          'A matching Synora Desktop is available from the official GitHub release:',
          `  Version:   ${VERSION}`,
          `  Platform:  linux ${arch}`,
          `  File:      ${name}`,
          `  Size:      ${size}`,
          `  Release:   https://github.com/AnnKuts/synora/releases/tag/${TAG}`,
          `Downloaded and verified: ${saved}`,
          'Synora Desktop is not installed yet; to finish:',
          `  1. Install the package: sudo apt install '${saved}'`,
          `  2. Run again: synora open '${vault}'`,
        ],
      });
      expect(await readFile(saved)).toEqual(bytes);
      expect(await readdir(spaced)).toEqual([name]);
      expect(opened).toEqual([]);
      expect(commands).toEqual([]);
      expect(fixture.requests.map(({ server, path }) => `${server} ${path}`)).toEqual([
        `api ${API_PATH}`,
        'github /d/SHA256SUMS.txt',
        'cdn /b/SHA256SUMS.txt',
        `github /d/${name}`,
        `cdn /b/${name}`,
      ]);
    },
  );

  it.each<[string, Record<string, string>]>([
    ['Ubuntu (ID_LIKE=debian)', { '/etc/os-release': UBUNTU_24 }],
    [
      'Linux Mint (quoted ID_LIKE list)',
      { '/etc/os-release': 'ID=linuxmint\nID_LIKE="ubuntu debian"\n' },
    ],
    ['Raspberry Pi OS', { '/etc/os-release': "ID='raspbian'\nID_LIKE=debian\n" }],
    ['upper-case ID', { '/etc/os-release': 'ID=Debian\n' }],
    ['only /usr/lib/os-release', { '/usr/lib/os-release': UBUNTU_24 }],
  ])('offers the deb on %s', async (_case, files) => {
    const { dependencies, fetched, prompt } = setup(linux({ files }));
    const result = await cli(['open', vault], dependencies);
    expect(result.code).toBe(EXIT_UNAVAILABLE);
    expect(result.error).toContain(`  File:      ${DEB}`);
    expect(result.error.slice(-3)).toEqual([
      'Not downloading. Install Synora Desktop from the release page:',
      `  Release:      https://github.com/AnnKuts/synora/releases/tag/${TAG}`,
      '  All releases: https://github.com/AnnKuts/synora/releases',
    ]);
    expect(prompt()).toBe('Download Synora Desktop? (Y/n) ');
    expect(fetched).toEqual([`${fixture.origin('api')}${API_PATH}`]);
  });

  it('declines on Debian without downloading anything (AC-27.2)', async () => {
    const { dependencies, opened } = setup(linux({ input: 'n\n', downloadsDir: spaced }));
    const result = await cli(['visualize', vault], dependencies);
    expect(result.code).toBe(EXIT_UNAVAILABLE);
    expect(result.error.slice(-4)).toEqual([
      `  Release:   https://github.com/AnnKuts/synora/releases/tag/${TAG}`,
      'Not downloading. Install Synora Desktop from the release page:',
      `  Release:      https://github.com/AnnKuts/synora/releases/tag/${TAG}`,
      '  All releases: https://github.com/AnnKuts/synora/releases',
    ]);
    expect(fixture.requests.map(({ server }) => server)).toEqual(['api']);
    expect(await readdir(spaced)).toEqual([]);
    expect(opened).toEqual([]);
  });

  it.each<[string, Setup, string]>([
    [
      'Fedora',
      { files: { '/etc/os-release': 'NAME="Fedora Linux"\nID=fedora\n' } },
      '/etc/os-release names fedora',
    ],
    ['Arch Linux', { files: { '/etc/os-release': 'ID=arch\n' } }, '/etc/os-release names arch'],
    [
      'openSUSE',
      { files: { '/etc/os-release': 'ID="opensuse-tumbleweed"\nID_LIKE="opensuse suse"\n' } },
      '/etc/os-release names opensuse-tumbleweed, opensuse, suse',
    ],
    [
      'a name that only contains "debian"',
      { files: { '/etc/os-release': 'ID=notdebian\nID_LIKE=ubuntuish\n' } },
      '/etc/os-release names notdebian, ubuntuish',
    ],
    [
      'Fedora with dpkg and apt installed',
      { files: { '/etc/os-release': 'ID=fedora\n' } },
      '/etc/os-release names fedora',
    ],
    [
      'debian only in a comment or another key',
      { files: { '/etc/os-release': '# ID=debian\nVERSION_ID=debian\nNAME=debian\n' } },
      '/etc/os-release names no distribution',
    ],
    ['no os-release file', { files: {} }, '/etc/os-release and /usr/lib/os-release cannot be read'],
    [
      'Debian without dpkg',
      { entries: { '/usr/bin/apt': 'executable' } },
      'dpkg was not found on PATH',
    ],
    [
      'Debian without apt',
      { entries: { '/usr/bin/dpkg': 'executable' } },
      'apt was not found on PATH',
    ],
    [
      'dpkg that is not executable',
      { entries: { ...TOOLS, '/usr/bin/dpkg': 'file' } },
      'dpkg was not found on PATH',
    ],
    [
      'dpkg only outside PATH',
      { entries: { '/opt/tools/dpkg': 'executable', '/usr/bin/apt': 'executable' } },
      'dpkg was not found on PATH',
    ],
    [
      'tools only in a relative PATH entry',
      {
        env: { PATH: 'bin::.' },
        entries: { 'bin/dpkg': 'executable', 'bin/apt': 'executable', dpkg: 'executable' },
      },
      'dpkg was not found on PATH',
    ],
    ['no PATH', { env: {} }, 'dpkg was not found on PATH'],
  ])(
    'offers nothing on %s: explanation, exit 69, zero network, no prompt',
    async (_case, overrides, reason) => {
      const global = vi.fn(() => Promise.reject(new Error('network used')));
      vi.stubGlobal('fetch', global);
      const { dependencies, fetched, opened, commands, prompt, stdin } = setup(
        linux({ input: 'y\n', ...overrides }),
      );
      const result = await cli(['visualize', vault], dependencies);
      expect(result).toEqual({
        code: EXIT_UNAVAILABLE,
        out: [],
        error: [
          `Error: Synora Desktop is not available: no installed app was found (searched: ${OPT})`,
          `Synora Desktop for Linux is published only as a .deb package for Debian and Ubuntu on x64 and arm64, and this system does not look like one (${reason}), so no download is offered.`,
          'On Debian or Ubuntu, install the .deb from the release page below; on another system, set SYNORA_DESKTOP_PATH to a Synora Desktop executable.',
          ...LINUX_FOOTER,
        ],
      });
      expect(fetched).toEqual([]);
      expect(global).not.toHaveBeenCalled();
      expect(fixture.requests).toEqual([]);
      expect(prompt()).toBe('');
      expect(stdin.readableLength).toBe(2);
      expect(opened).toEqual([]);
      expect(commands).toEqual([]);
    },
  );

  it('applies the same distribution rule on linux-arm64: Fedora gets the explanation, no prompt and no network (D-119)', async () => {
    const { dependencies, fetched, prompt, reads } = setup(
      linux({
        arch: 'arm64',
        input: 'y\n',
        files: { '/etc/os-release': 'NAME="Fedora Linux"\nID=fedora\n' },
      }),
    );
    const result = await cli(['visualize', vault], dependencies);
    expect(result).toEqual({
      code: EXIT_UNAVAILABLE,
      out: [],
      error: [
        `Error: Synora Desktop is not available: no installed app was found (searched: ${OPT})`,
        'Synora Desktop for Linux is published only as a .deb package for Debian and Ubuntu on x64 and arm64, and this system does not look like one (/etc/os-release names fedora), so no download is offered.',
        'On Debian or Ubuntu, install the .deb from the release page below; on another system, set SYNORA_DESKTOP_PATH to a Synora Desktop executable.',
        ...LINUX_FOOTER.map((line) => line.replace('linux-x64', 'linux-arm64')),
      ],
    });
    expect(reads).toEqual(['/etc/os-release']);
    expect(fetched).toEqual([]);
    expect(fixture.requests).toEqual([]);
    expect(prompt()).toBe('');
  });

  it('reads os-release only when it would offer: a non-interactive Debian session gets the AC-26.1 block', async () => {
    const { dependencies, fetched, reads } = setup(linux({ env: { PATH: LINUX_PATH, CI: '1' } }));
    const result = await cli(['open', vault], dependencies);
    expect(result).toEqual({
      code: EXIT_UNAVAILABLE,
      out: [],
      error: [
        `Error: Synora Desktop is not available: no installed app was found (searched: ${OPT})`,
        `Install Synora Desktop ${VERSION} from the release page below, or set SYNORA_DESKTOP_PATH to a Synora Desktop app or executable.`,
        ...LINUX_FOOTER,
      ],
    });
    expect(reads).toEqual([]);
    expect(fetched).toEqual([]);
    expect(fixture.requests).toEqual([]);
  });

  it('offers the update for an outdated installed deb on Debian and leaves it alone (Q-17)', async () => {
    const { dependencies, reads } = setup(
      linux({
        entries: { ...TOOLS, [OPT]: 'directory', [`${OPT}/synora-desktop`]: 'executable' },
        files: {
          '/etc/os-release': DEBIAN_12,
          [`${OPT}/resources/launch-protocol.json`]: '{"protocol":0,"version":"0.1.9"}',
        },
      }),
    );
    const result = await cli(['open', vault], dependencies);
    expect(result.code).toBe(EXIT_UNAVAILABLE);
    expect(result.error.slice(0, 2)).toEqual([
      `Synora Desktop is not available: the app at ${OPT} (version 0.1.9) is too old for this CLI (launch protocol 0, required 1)`,
      `This CLI needs Synora Desktop ${VERSION}. Downloading it does not change the installed app; replace that app yourself after quitting it.`,
    ]);
    expect(reads).toEqual([`${OPT}/resources/launch-protocol.json`, '/etc/os-release']);
  });

  it('keeps the unsupported linux-riscv64 path free of any os-release read (linux-arm64 is a supported row since D-119)', async () => {
    const { dependencies, reads, fetched } = setup(linux({ arch: 'riscv64' }));
    const result = await cli(['open', vault], dependencies);
    expect(result.code).toBe(EXIT_UNAVAILABLE);
    expect(result.error[0]).toBe(
      'Error: Synora Desktop is not available: there is no Synora Desktop build for linux-riscv64',
    );
    expect(reads).toEqual([]);
    expect(fetched).toEqual([]);
  });
});
