import { gzipSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';

interface PackFile {
  path: string;
  size: number;
  sourceMapReference?: boolean;
}

interface PackageInput {
  tarballBytes: number;
  files: PackFile[];
  other?: string[];
  manifest: Record<string, unknown> | undefined;
}

interface CheckResult {
  violations: string[];
  summary: {
    name: string | undefined;
    version: string | undefined;
    tarballBytes: number;
    unpackedBytes: number;
    fileCount: number;
    dependencies: string[];
  };
}

interface TarEntry {
  path: string;
  size: number;
  type?: string;
  data?: Uint8Array;
}

interface VerifierModule {
  BUDGETS: { tarballBytes: number; unpackedBytes: number };
  checkPackage(input: PackageInput): CheckResult;
  readTarEntries(gzipped: Uint8Array): TarEntry[];
}

let verifier: VerifierModule;

beforeAll(async () => {
  const url = new URL('../../tools/release/verify-package.mjs', import.meta.url).href;
  verifier = (await import(url)) as VerifierModule;
});

const BASE_FILES: PackFile[] = [
  { path: 'package.json', size: 2_000 },
  { path: 'README.md', size: 5_000 },
  { path: 'LICENSE', size: 1_000 },
  { path: 'data/ucd/license.txt', size: 2_000 },
  { path: 'data/ucd/18.0.0/UnicodeData.txt', size: 2_000_000 },
  { path: 'data/ucd/18.0.0/DerivedNormalizationProps.txt', size: 1_000_000 },
  { path: 'dist/index.js', size: 1_000 },
  { path: 'dist/index.d.ts', size: 1_000 },
  { path: 'dist/cli.js', size: 500 },
  { path: 'dist/cli/cli.js', size: 9_000 },
  { path: 'dist/cli/cli.d.ts', size: 800 },
];

function manifest(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    name: 'synora',
    version: '0.0.0-test',
    bin: { synora: './dist/cli.js' },
    dependencies: { yaml: '^2.9.1' },
    scripts: { build: 'tsc', prepack: 'npm run build:lib' },
    ...overrides,
  };
}

function check(input: Partial<PackageInput> = {}): CheckResult {
  return verifier.checkPackage({
    tarballBytes: 500_000,
    files: BASE_FILES,
    manifest: manifest(),
    ...input,
  });
}

describe('verify-package rules on synthetic listings', () => {
  it('accepts a listing that contains only allowlisted files within budget', () => {
    const result = check();
    expect(result.violations).toEqual([]);
    expect(result.summary).toEqual({
      name: 'synora',
      version: '0.0.0-test',
      tarballBytes: 500_000,
      unpackedBytes: 3_022_300,
      fileCount: 11,
      dependencies: ['yaml'],
    });
  });

  it('rejects files outside the allowlist', () => {
    const result = check({
      files: [
        ...BASE_FILES,
        { path: 'docs/guide.md', size: 10 },
        { path: 'dist/cli/cli.ts', size: 10 },
        { path: 'data/ucd/18.0.0/extra.txt', size: 10 },
      ],
    });
    expect(result.violations).toEqual([
      'file not in the allowlist: docs/guide.md',
      'file not in the allowlist: dist/cli/cli.ts',
      'file not in the allowlist: data/ucd/18.0.0/extra.txt',
    ]);
  });

  it('rejects shipped files that reference a source map', () => {
    const result = check({
      files: BASE_FILES.map((file) => ({
        ...file,
        sourceMapReference: file.path === 'dist/index.js' || file.path === 'dist/index.d.ts',
      })),
    });
    expect(result.violations).toEqual([
      'source map reference in shipped file: dist/index.js',
      'source map reference in shipped file: dist/index.d.ts',
    ]);
  });

  it('rejects denylisted files even when their extension is allowed', () => {
    const result = check({
      files: [
        ...BASE_FILES,
        { path: 'dist/viewer/electron/main.cjs', size: 10 },
        { path: 'dist/viewer/desktop/assets/index.js', size: 10 },
        { path: 'dist/index.js.map', size: 10 },
        { path: 'src/index.ts', size: 10 },
        { path: 'tests/foundation/api-contract.test-d.ts', size: 10 },
      ],
    });
    expect(result.violations).toEqual([
      'denied file (Desktop viewer build): dist/viewer/electron/main.cjs',
      'denied file (Desktop viewer build): dist/viewer/desktop/assets/index.js',
      'denied file (source map): dist/index.js.map',
      'denied file (TypeScript sources): src/index.ts',
      'denied file (tests): tests/foundation/api-contract.test-d.ts',
    ]);
  });

  it('reports required files and the bin target when they are missing', () => {
    const files = BASE_FILES.filter(
      (file) => file.path !== 'dist/cli.js' && file.path !== 'data/ucd/18.0.0/UnicodeData.txt',
    );
    expect(check({ files }).violations).toEqual([
      'required file missing: dist/cli.js',
      'required file missing: data/ucd/18.0.0/UnicodeData.txt',
      'bin target missing from the tarball: dist/cli.js',
    ]);
  });

  it('fails when the tarball exceeds its budget by one byte and passes at the limit', () => {
    const limit = verifier.BUDGETS.tarballBytes;
    expect(check({ tarballBytes: limit }).violations).toEqual([]);
    expect(check({ tarballBytes: limit + 1 }).violations).toEqual([
      `tarball is ${limit + 1} B, budget ${limit} B`,
    ]);
  });

  it('fails when the unpacked size exceeds its budget by one byte and passes at the limit', () => {
    const limit = verifier.BUDGETS.unpackedBytes;
    const current = BASE_FILES.reduce((sum, file) => sum + file.size, 0);
    const atLimit = [...BASE_FILES, { path: 'dist/padding.js', size: limit - current }];
    const over = [...BASE_FILES, { path: 'dist/padding.js', size: limit - current + 1 }];
    expect(check({ files: atLimit }).violations).toEqual([]);
    expect(check({ files: over }).violations).toEqual([
      `unpacked size is ${limit + 1} B, budget ${limit} B`,
    ]);
  });

  it('fails on an extra, a missing or a bundled dependency', () => {
    expect(
      check({ manifest: manifest({ dependencies: { yaml: '^2.9.1', electron: '45.4.1' } }) })
        .violations,
    ).toEqual(['dependencies are ["electron","yaml"], expected ["yaml"]']);
    expect(check({ manifest: manifest({ dependencies: {} }) }).violations).toEqual([
      'dependencies are [], expected ["yaml"]',
    ]);
    expect(
      check({ manifest: manifest({ optionalDependencies: { fsevents: '2.3.3' } }) }).violations,
    ).toEqual(['optionalDependencies must be empty: ["fsevents"]']);
    expect(check({ manifest: manifest({ bundleDependencies: ['yaml'] }) }).violations).toEqual([
      'bundleDependencies must be empty: ["yaml"]',
    ]);
  });

  it('fails on every install lifecycle script and ignores other scripts', () => {
    const result = check({
      manifest: manifest({
        scripts: {
          prepack: 'npm run build:lib',
          preinstall: 'node a.js',
          install: 'node b.js',
          postinstall: 'node c.js',
        },
      }),
    });
    expect(result.violations).toEqual([
      'install lifecycle script present: preinstall',
      'install lifecycle script present: install',
      'install lifecycle script present: postinstall',
    ]);
  });

  it('fails when package.json is absent and when entries lie outside package/', () => {
    expect(check({ manifest: undefined, other: ['evil/x.js'] }).violations).toEqual([
      'unexpected tar entry outside package/ or not a regular file: evil/x.js',
      'package.json could not be read from the tarball',
    ]);
  });
});

function tarHeader(name: string, size: number, type: string, prefix = ''): Buffer {
  const header = Buffer.alloc(512);
  header.write(name, 0, 'utf8');
  header.write('0000644\0', 100, 'ascii');
  header.write(`${size.toString(8).padStart(11, '0')}\0`, 124, 'ascii');
  header.write(type, 156, 'ascii');
  header.write('ustar\0', 257, 'ascii');
  header.write('00', 263, 'ascii');
  header.write(prefix, 345, 'utf8');
  header.fill(0x20, 148, 156);
  let sum = 0;
  for (const byte of header) sum += byte;
  header.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 'ascii');
  return header;
}

function tarFile(name: string, content: string, type = '0', prefix = ''): Buffer {
  const data = Buffer.from(content, 'utf8');
  const padding = Buffer.alloc((512 - (data.length % 512)) % 512);
  return Buffer.concat([tarHeader(name, data.length, type, prefix), data, padding]);
}

function paxRecord(key: string, value: string): string {
  const body = ` ${key}=${value}\n`;
  let length = body.length + 1;
  while (`${length}${body}`.length !== length) length += 1;
  return `${length}${body}`;
}

describe('verify-package tar reader', () => {
  it('lists regular files with sizes, honours ustar prefixes and pax paths', () => {
    const longPath = `package/dist/${'a'.repeat(120)}.js`;
    const archive = gzipSync(
      Buffer.concat([
        tarFile('package/package.json', '{"name":"synora"}'),
        tarFile('index.js', 'export {};', '0', 'package/dist'),
        tarFile('PaxHeader', paxRecord('path', longPath), 'x'),
        tarFile('package/dist/short-name.js', 'x'),
        tarFile('package/dist/link', '', '2'),
        Buffer.alloc(1024),
      ]),
    );
    const entries = verifier.readTarEntries(archive).map(({ path, size, type }) => ({
      path,
      size,
      type,
    }));
    expect(entries).toEqual([
      { path: 'package/package.json', size: 17, type: undefined },
      { path: 'package/dist/index.js', size: 10, type: undefined },
      { path: longPath, size: 1, type: undefined },
      { path: 'package/dist/link', size: 0, type: '2' },
    ]);
  });
});
