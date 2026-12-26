#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repository = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const require = createRequire(import.meta.url);
const NFD_E = 'e\u0301';
const NFC_E = '\u00e9';

const FIXTURE = [
  {
    path: 'Alpha.md',
    content: `---\ntitle: Alpha\ntags: [start]\n---\n# Alpha\n\nSee [[Beta]], [[Caf${NFC_E}]] and [[Missing note]].\n`,
  },
  { path: 'Beta.md', content: `# Beta\n\nBack to [[Alpha]] and [[Caf${NFD_E}|the NFD link]].\n` },
  { path: `Caf${NFD_E}.md`, content: `# Caf${NFC_E}\n\nLinks to [[Beta]].\n` },
  { path: 'sub dir/Gamma note.md', content: '# Gamma\n\nNo links here.\n' },
  { path: `\u00dcn\u00efcode/D${NFC_E}lta.md`, content: '# Delta\n\nPoints at [[Gamma note]].\n' },
];

const EXPECTED = {
  notes: 5,
  edges: [
    'Alpha.md -> Beta.md',
    `Alpha.md -> Caf${NFC_E}.md`,
    'Beta.md -> Alpha.md',
    `Beta.md -> Caf${NFC_E}.md`,
    `Caf${NFC_E}.md -> Beta.md`,
    `\u00dcn\u00efcode/D${NFC_E}lta.md -> sub dir/Gamma note.md`,
  ],
  problems: ['Alpha.md:[[Missing note]]'],
};

const COMMANDS = [
  ['build'],
  ['notes'],
  ['edges'],
  ['links'],
  ['problems'],
  ['path', 'Alpha.md', 'Beta.md'],
  ['isolated'],
  ['components'],
  ['cycles'],
];

class SmokeFailure extends Error {}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    ...options,
  });
  if (result.error) throw new SmokeFailure(`${command} ${args.join(' ')}: ${result.error.message}`);
  return { code: result.status, signal: result.signal, stdout: result.stdout, stderr: result.stderr };
}

function runOk(command, args, options = {}) {
  const result = run(command, args, options);
  if (result.code !== 0) {
    throw new SmokeFailure(
      `${command} ${args.join(' ')} exited ${result.code ?? result.signal}\n${result.stdout}${result.stderr}`,
    );
  }
  return result;
}

function assert(condition, message) {
  if (!condition) throw new SmokeFailure(message);
}

function assertEqual(actual, expected, message) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  assert(a === e, `${message}\n  expected: ${e}\n  actual:   ${a}`);
}

function writeFixture(vault) {
  for (const file of FIXTURE) {
    const target = join(vault, file.path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, file.content);
  }
  const names = readdirSync(vault);
  assert(
    names.includes(`Caf${NFD_E}.md`),
    `the file system did not keep the NFD file name: ${JSON.stringify(names)}`,
  );
}

const ESM_PROBE = `import { SynoraEngine } from 'synora';
import * as namespace from 'synora';
import pkg from 'synora/package.json' with { type: 'json' };
const engine = new SynoraEngine();
await engine.build(process.argv[2]);
console.log(JSON.stringify({
  name: pkg.name,
  version: pkg.version,
  exports: Object.keys(namespace).sort(),
  notes: engine.getNotes().map((note) => note.id).sort(),
  edges: engine.getEdges().map((edge) => edge.from + ' -> ' + edge.to).sort(),
  problems: engine.getProblemLinks().map((link) => link.source + ':' + link.text).sort(),
}));
`;

const CJS_PROBE = `const synora = require('synora');
const pkg = require('synora/package.json');
import('synora').then((esm) => {
  console.log(JSON.stringify({
    name: pkg.name,
    version: pkg.version,
    exports: Object.keys(synora).sort(),
    sameEngine: synora.SynoraEngine === esm.SynoraEngine,
    resolved: require.resolve('synora'),
  }));
});
`;

const TS_PROBE = `import { SynoraEngine, UnknownNoteError, type GraphEdge, type NoteInfo } from 'synora';

export async function summarize(directory: string): Promise<string> {
  const engine: SynoraEngine = new SynoraEngine();
  await engine.build(directory);
  const notes: NoteInfo[] = engine.getNotes();
  const edges: GraphEdge[] = engine.getEdges();
  const path: string[] | null = engine.findShortestPath('Alpha.md', 'Beta.md');
  const error: Error = new UnknownNoteError('x');
  return [notes.length, edges.length, path?.join(','), error.name].join(' ');
}
`;

function tsconfig(module, moduleResolution) {
  return `${JSON.stringify(
    {
      compilerOptions: {
        target: 'ES2022',
        lib: ['ES2022'],
        module,
        moduleResolution,
        strict: true,
        skipLibCheck: false,
        noEmit: true,
        types: [],
      },
      files: ['probe.ts'],
    },
    null,
    2,
  )}\n`;
}

async function main(args) {
  if (args.length !== 1) {
    console.error('Usage: node tools/release/consumer-smoke.mjs <tarball>');
    return 2;
  }
  const tarball = resolve(args[0]);
  assert(existsSync(tarball), `tarball not found: ${tarball}`);
  const repoCli = join(repository, 'dist', 'cli.js');
  const repoIndex = join(repository, 'dist', 'index.js');
  assert(
    existsSync(repoCli) && existsSync(repoIndex),
    'dist/cli.js and dist/index.js are missing in the repository; run npm pack or npm run build:lib first',
  );
  const tsc = require.resolve('typescript/bin/tsc');

  const root = mkdtempSync(join(process.env.RUNNER_TEMP || tmpdir(), `synora consumer \u00dcn\u00ef `));
  const cleanup = () => rmSync(root, { recursive: true, force: true });
  const onSignal = (signal) => {
    cleanup();
    process.kill(process.pid, signal);
  };
  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);
  try {
    assert(
      !root.startsWith(repository + '/') && !repository.startsWith(root + '/'),
      `the temporary directory must be outside the repository: ${root}`,
    );
    const cache = join(root, 'empty npm cache');
    const consumer = join(root, `consumer app \u00dcn\u00ef`);
    const prefix = join(root, 'global prefix');
    const vault = join(root, `R${NFD_E}sum${NFD_E} vault`);
    for (const directory of [cache, consumer, prefix]) mkdirSync(directory, { recursive: true });
    assertEqual(readdirSync(cache), [], 'the npm cache directory must start empty');
    writeFixture(vault);

    const env = {
      ...process.env,
      npm_config_cache: cache,
      npm_config_audit: 'false',
      npm_config_fund: 'false',
      npm_config_update_notifier: 'false',
    };
    const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';
    const log = (line) => console.log(`ok: ${line}`);
    console.log(`node ${process.version}, tarball ${tarball}`);
    console.log(`consumer root ${root}`);

    writeFileSync(
      join(consumer, 'package.json'),
      `${JSON.stringify({ name: 'synora-consumer', private: true, type: 'module' }, null, 2)}\n`,
    );
    runOk(npm, ['install', '--cache', cache, tarball], { cwd: consumer, env });
    log('npm install <tarball> with an empty cache');

    const tree = JSON.parse(runOk(npm, ['ls', '--all', '--json'], { cwd: consumer, env }).stdout);
    const installed = [];
    const walk = (dependencies) => {
      for (const [name, info] of Object.entries(dependencies ?? {})) {
        installed.push(name);
        walk(info.dependencies);
      }
    };
    walk(tree.dependencies);
    assertEqual(installed.sort(), ['synora', 'yaml'], 'installed package tree');
    log(`installed packages: ${installed.join(', ')}`);

    const heavy = run(npm, ['ls', 'electron', 'react', 'three', 'cytoscape', '--all', '--json'], {
      cwd: consumer,
      env,
    });
    const heavyTree = JSON.parse(heavy.stdout || '{}');
    assertEqual(
      Object.keys(heavyTree.dependencies ?? {}),
      [],
      'npm ls electron react three cytoscape must be empty',
    );
    log('npm ls electron react three cytoscape is empty');

    const repoExports = Object.keys(await import(pathToFileURL(repoIndex).href)).sort();
    writeFileSync(join(consumer, 'esm-probe.mjs'), ESM_PROBE);
    const esm = JSON.parse(
      runOk(process.execPath, ['esm-probe.mjs', vault], { cwd: consumer, env }).stdout,
    );
    assertEqual(esm.exports, repoExports, 'ESM exports must match the repository build');
    assertEqual(esm.notes.length, EXPECTED.notes, 'ESM build: note count');
    assertEqual(
      esm.edges.map((edge) => edge.replaceAll(NFD_E, NFC_E)).sort(),
      EXPECTED.edges,
      'ESM build: edges',
    );
    assertEqual(esm.problems, EXPECTED.problems, 'ESM build: problem links');
    assert(esm.name === 'synora', `synora/package.json import returned ${esm.name}`);
    log(
      `ESM import built the NFD fixture: ${esm.notes.length} notes, ${esm.edges.length} edges, problems ${JSON.stringify(esm.problems)}`,
    );
    log(`import synora/package.json with { type: 'json' } -> ${esm.name}@${esm.version}`);

    writeFileSync(join(consumer, 'cjs-probe.cjs'), CJS_PROBE);
    const cjs = JSON.parse(runOk(process.execPath, ['cjs-probe.cjs'], { cwd: consumer, env }).stdout);
    assertEqual(cjs.exports, repoExports, "require('synora') exports must match the ESM exports");
    assert(cjs.sameEngine, "require('synora') must return the same SynoraEngine as import()");
    assert(
      cjs.name === 'synora' && cjs.version === esm.version,
      "require('synora/package.json') failed",
    );
    log(`require('synora') returned ${cjs.exports.length} exports, same SynoraEngine as import()`);
    log(`require('synora/package.json') -> ${cjs.name}@${cjs.version}`);

    writeFileSync(join(consumer, 'probe.ts'), TS_PROBE);
    for (const [name, module, resolution] of [
      ['tsconfig.nodenext.json', 'NodeNext', 'NodeNext'],
      ['tsconfig.bundler.json', 'ESNext', 'Bundler'],
    ]) {
      writeFileSync(join(consumer, name), tsconfig(module, resolution));
      runOk(process.execPath, [tsc, '--noEmit', '-p', name], { cwd: consumer, env });
      log(`tsc --noEmit ${module}/${resolution}, strict, skipLibCheck false`);
    }

    runOk(npm, ['install', '-g', '--prefix', prefix, '--cache', cache, tarball], {
      cwd: root,
      env,
    });
    const globalBin = join(prefix, 'bin', 'synora');
    assert(existsSync(globalBin), `global bin not found: ${globalBin}`);
    log(`npm i -g --prefix <tmp> <tarball> -> ${globalBin}`);

    for (const command of COMMANDS) {
      const cliArgs = [command[0], vault, ...command.slice(1)];
      const expected = run(process.execPath, [repoCli, ...cliArgs], { cwd: '/', env });
      assert(
        expected.code === 0,
        `repository CLI ${command.join(' ')} exited ${expected.code}: ${expected.stderr}`,
      );
      assert(expected.stdout.trim() !== '', `repository CLI ${command.join(' ')} printed nothing`);
      if (command[0] === 'edges') {
        assertEqual(
          expected.stdout.trimEnd().split('\n').length,
          EXPECTED.edges.length,
          'repository CLI edges: line count',
        );
      }
      if (command[0] === 'problems') {
        assert(expected.stdout.includes('Missing note'), 'repository CLI problems: missing link not reported');
      }
      const viaNpx = run(npx, ['--no-install', 'synora', ...cliArgs], { cwd: consumer, env });
      const viaGlobal = run(globalBin, cliArgs, { cwd: '/', env });
      for (const [label, actual] of [
        ['npx', viaNpx],
        ['global', viaGlobal],
      ]) {
        assertEqual(
          { code: actual.code, stdout: actual.stdout, stderr: actual.stderr },
          { code: expected.code, stdout: expected.stdout, stderr: expected.stderr },
          `${label} synora ${command.join(' ')} must equal the repository run`,
        );
      }
      const lines = expected.stdout.trimEnd().split('\n').length;
      log(`synora ${command.join(' ')}: npx and global (from /) equal the repository run (${lines} line(s))`);
    }

    console.log('OK: consumer smoke passed');
    return 0;
  } finally {
    process.removeListener('SIGINT', onSignal);
    process.removeListener('SIGTERM', onSignal);
    cleanup();
    if (existsSync(root)) console.error(`warning: temporary directory was not removed: ${root}`);
  }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    process.exitCode = await main(process.argv.slice(2));
  } catch (error) {
    if (!(error instanceof SmokeFailure)) throw error;
    console.error(`FAIL: ${error.message}`);
    process.exitCode = 1;
  }
}
