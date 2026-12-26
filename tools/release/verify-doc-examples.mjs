#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { inspect } from 'node:util';

const repository = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const require = createRequire(import.meta.url);

export const DOC_FILES = Object.freeze(['README.md', 'docs/reference/api.md', 'docs/guides/getting-started.md']);
export const VAULTS = Object.freeze(['examples/notes', 'examples/cs-vault']);
export const SCRIPTS = Object.freeze([
  { path: 'examples/quick-start.mjs', from: "'../dist/index.js'", to: "'synora'" },
]);

const LANGUAGES = new Map([
  ['js', 'js'],
  ['javascript', 'js'],
  ['mjs', 'js'],
  ['ts', 'ts'],
  ['typescript', 'ts'],
  ['mts', 'ts'],
]);
const TRANSCRIPT_LANGUAGES = new Set(['text', 'console', 'shell-session']);
const FLAGS = new Set(['skip', 'output', 'values', 'cli']);
const MARKER_START = /^ {0,3}<!--\s*doc-example\b/;
const MARKER = /^ {0,3}<!--\s*doc-example\b(.*?)-->\s*$/;
const FENCE = /^( {0,3})(`{3,}|~{3,})(.*)$/;
const CALL_STATEMENT = /^(\s*)([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*\(.*\));\s*$/;
const ID = /^[a-z0-9][a-z0-9-]*$/;

class DocExampleFailure extends Error {}

export function parseMarker(body, location) {
  const options = { skip: false, id: undefined, after: undefined, output: false, values: false, cli: false };
  const errors = [];
  for (const token of body.trim().split(/\s+/).filter(Boolean)) {
    const equals = token.indexOf('=');
    if (equals === -1) {
      if (FLAGS.has(token)) options[token] = true;
      else errors.push(`${location}: unknown doc-example option "${token}"`);
      continue;
    }
    const key = token.slice(0, equals);
    const value = token.slice(equals + 1);
    if (key !== 'id' && key !== 'after') {
      errors.push(`${location}: unknown doc-example option "${key}"`);
    } else if (!ID.test(value)) {
      errors.push(`${location}: doc-example ${key} "${value}" must match ${ID}`);
    } else {
      options[key] = value;
    }
  }
  if (options.skip && body.trim() !== 'skip') errors.push(`${location}: doc-example skip takes no other options`);
  if (options.values && !options.output) errors.push(`${location}: doc-example values requires output`);
  if (options.cli && (options.after || options.values || options.output)) {
    errors.push(`${location}: doc-example cli takes only id`);
  }
  return { options, errors };
}

export function extractExamples(markdown, file) {
  const lines = markdown.split(/\r?\n/);
  const examples = [];
  const errors = [];
  let pending;
  let fence;
  const closePending = (where) => {
    if (pending) errors.push(`${file}:${pending.line}: doc-example marker is not followed by a fenced code block${where}`);
    pending = undefined;
  };
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const number = index + 1;
    if (fence) {
      const close = FENCE.exec(line);
      if (close && close[2][0] === fence.char && close[2].length >= fence.length && close[3].trim() === '') {
        finishBlock(fence, examples, errors, file);
        fence = undefined;
      } else {
        fence.code.push(line);
      }
      continue;
    }
    if (MARKER_START.test(line)) {
      closePending('');
      const marker = MARKER.exec(line);
      if (!marker) {
        errors.push(`${file}:${number}: doc-example marker must be a single-line HTML comment`);
        continue;
      }
      const parsed = parseMarker(marker[1], `${file}:${number}`);
      errors.push(...parsed.errors);
      pending = { line: number, options: parsed.options };
      continue;
    }
    const open = FENCE.exec(line);
    if (open && !(open[2][0] === '`' && open[3].includes('`'))) {
      const info = open[3].trim().split(/\s+/)[0]?.toLowerCase() ?? '';
      fence = { char: open[2][0], length: open[2].length, info, line: number, code: [], marker: pending };
      pending = undefined;
      continue;
    }
    if (line.trim() !== '') closePending(` (found text at line ${number})`);
  }
  closePending('');
  if (fence) {
    if (fence.marker || LANGUAGES.has(fence.info)) errors.push(`${file}:${fence.line}: code block is not closed`);
  }
  return { examples, errors };
}

function finishBlock(block, examples, errors, file) {
  const language = LANGUAGES.get(block.info);
  const location = `${file}:${block.line}`;
  if (!block.marker) {
    if (language) {
      errors.push(
        `${location}: ${block.info} code block has no marker; add <!-- doc-example --> (runnable) or <!-- doc-example skip --> before it`,
      );
    }
    return;
  }
  const { options } = block.marker;
  if (options.skip) return;
  if (options.cli) {
    if (!TRANSCRIPT_LANGUAGES.has(block.info)) {
      errors.push(`${location}: doc-example cli needs a text, console or shell-session block, found "${block.info}"`);
      return;
    }
  } else if (!language) {
    errors.push(`${location}: doc-example needs a js or ts block, found "${block.info}"`);
    return;
  }
  examples.push({
    id: options.id ?? `${file.replace(/^.*\//, '').replace(/\.md$/i, '').toLowerCase()}-${block.line}`,
    file,
    line: block.line,
    codeLine: block.line + 1,
    language: options.cli ? 'cli' : language,
    lines: block.code,
    after: options.after,
    output: options.output,
    values: options.values,
  });
}

export function findLineComment(line) {
  let quote;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (quote) {
      if (char === '\\') index += 1;
      else if (char === quote) quote = undefined;
    } else if (char === "'" || char === '"' || char === '`') {
      quote = char;
    } else if (char === '/' && line[index + 1] === '/') {
      return index;
    }
  }
  return -1;
}

export function parseExpectations(example) {
  if (!example.output) return [];
  const expectations = [];
  example.lines.forEach((line, index) => {
    const start = findLineComment(line);
    if (start === -1) return;
    const text = line.slice(start + 2).trim();
    const location = `${example.file}:${example.codeLine + index}`;
    if (text.startsWith('Includes:')) {
      expectations.push({ kind: 'includes', text: text.slice('Includes:'.length).trim(), location });
    } else {
      expectations.push({ kind: 'exact', text, location });
    }
  });
  return expectations;
}

export function applyValues(example) {
  if (!example.values) return { lines: example.lines, wrapped: 0 };
  let wrapped = 0;
  const lines = example.lines.map((line, index) => {
    const call = CALL_STATEMENT.exec(line);
    const next = example.lines[index + 1];
    if (!call || findLineComment(line) !== -1 || next === undefined || !next.trim().startsWith('//')) return line;
    wrapped += 1;
    return `${call[1]}console.log(${call[2]});`;
  });
  return { lines, wrapped };
}

export function validateExamples(examples) {
  const errors = [];
  const byId = new Map();
  for (const example of examples) {
    const where = `${example.file}:${example.line}`;
    if (byId.has(example.id)) {
      const first = byId.get(example.id);
      errors.push(`${where}: duplicate doc-example id "${example.id}" (first at ${first.file}:${first.line})`);
      continue;
    }
    byId.set(example.id, example);
  }
  for (const example of examples) {
    const where = `${example.file}:${example.line}`;
    if (example.after !== undefined) {
      const base = byId.get(example.after);
      if (!base) errors.push(`${where}: after=${example.after} names no doc-example`);
      else if (base.after !== undefined) errors.push(`${where}: after=${example.after} must name an example without after`);
      else if (base.language !== 'js' && !(base.language === 'ts' && example.language === 'ts')) {
        errors.push(`${where}: after=${example.after} must name a js example (or a ts example for a ts block)`);
      }
    }
    if (example.output) {
      const expectations = parseExpectations(example);
      if (expectations.length === 0) errors.push(`${where}: output is set but the block has no // comment to compare`);
      const kinds = new Set(expectations.map((entry) => entry.kind));
      if (kinds.size > 1) errors.push(`${where}: output mixes exact comments with "Includes:" comments`);
    }
    if (example.values && applyValues(example).wrapped === 0) {
      errors.push(`${where}: values is set but no call statement is followed by a // comment`);
    }
    if (example.language === 'cli') errors.push(...parseTranscript(example).errors);
  }
  return { errors, byId };
}

export function buildProgram(example, byId) {
  const segments = [];
  const lines = [];
  const expectations = [];
  const base = example.after === undefined ? undefined : byId.get(example.after);
  const own = parseExpectations(example);
  const exact = own.every((entry) => entry.kind === 'exact');
  for (const part of base ? [base, example] : [example]) {
    segments.push({ start: lines.length + 1, count: part.lines.length, file: part.file, line: part.codeLine });
    lines.push(...applyValues(part).lines);
    if (part === example) expectations.push(...own);
    else if (example.output && exact) expectations.push(...parseExpectations(part));
  }
  return { source: `${lines.join('\n')}\n`, segments, expectations };
}

export function mapLine(segments, line) {
  const segment = segments.find((entry) => line >= entry.start && line < entry.start + entry.count);
  return segment ? `${segment.file}:${segment.line + line - segment.start}` : undefined;
}

export function remapLocations(text, generated) {
  let result = text;
  for (const [name, segments] of generated) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = new RegExp(`(?:[^\\s'"(]*[/\\\\])?${escaped}(?:\\((\\d+),(\\d+)\\)|:(\\d+)(?::(\\d+))?)`, 'g');
    result = result.replace(pattern, (match, tscLine, tscColumn, nodeLine, nodeColumn) => {
      const mapped = mapLine(segments, Number(tscLine ?? nodeLine));
      if (!mapped) return match;
      const column = tscColumn ?? nodeColumn;
      return column ? `${mapped}:${column}` : mapped;
    });
  }
  return result;
}

function quote(text) {
  return `'${text.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n')}'`;
}

function isPlainObject(value) {
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

export function formatDocValue(value, nested = false) {
  if (typeof value === 'string') return nested ? quote(value) : value;
  if (typeof value === 'bigint') return `${value}n`;
  if (value === null || typeof value !== 'object') return typeof value === 'function' ? inspect(value) : String(value);
  if (Array.isArray(value)) return `[${value.map((item) => formatDocValue(item, true)).join(', ')}]`;
  if (!isPlainObject(value)) return inspect(value, { breakLength: Infinity, depth: 4 });
  const entries = Object.entries(value).map(
    ([key, item]) => `${/^[A-Za-z_$][\w$]*$/.test(key) ? key : quote(key)}: ${formatDocValue(item, true)}`,
  );
  return entries.length === 0 ? '{}' : `{ ${entries.join(', ')} }`;
}

export function formatDocLine(values) {
  return values.map((value) => formatDocValue(value)).join(' ');
}

function normalize(text) {
  return text.replace(/\s+/g, ' ').trim();
}

export function compareOutput(expectations, stdout, location) {
  const failures = [];
  const includes = expectations.filter((entry) => entry.kind === 'includes');
  if (includes.length > 0) {
    const lines = stdout.split('\n').map(normalize);
    for (const entry of includes) {
      if (!lines.includes(normalize(entry.text))) {
        failures.push(`${entry.location}: expected an output line "${normalize(entry.text)}", got:\n${stdout}`);
      }
    }
    return failures;
  }
  let rest = normalize(stdout);
  for (const entry of expectations) {
    const expected = normalize(entry.text);
    if (rest === expected || rest.startsWith(`${expected} `)) {
      rest = rest.slice(expected.length).trimStart();
      continue;
    }
    const actual = rest === '' ? '(no more output)' : rest.slice(0, expected.length + 40);
    failures.push(`${entry.location}: expected output "${expected}", actual output continues with "${actual}"`);
    return failures;
  }
  if (rest !== '') failures.push(`${location}: unexpected extra output "${rest.slice(0, 200)}"`);
  return failures;
}

export function parseTranscript(example) {
  const commands = [];
  const errors = [];
  example.lines.forEach((line, index) => {
    const location = `${example.file}:${example.codeLine + index}`;
    if (line.startsWith('$ ')) {
      const args = line.slice(2).trim().split(/\s+/);
      if (args[0] !== 'synora') errors.push(`${location}: transcript command must start with "synora"`);
      if (args.some((arg) => /["'\\$`]/.test(arg))) errors.push(`${location}: transcript arguments cannot be quoted`);
      commands.push({ location, line: example.codeLine + index, args: args.slice(1), expected: [] });
    } else if (commands.length === 0) {
      if (line.trim() !== '') errors.push(`${location}: transcript output before the first "$ synora" command`);
    } else {
      commands.at(-1).expected.push(line);
    }
  });
  for (const command of commands) {
    while (command.expected.length > 0 && command.expected.at(-1).trim() === '') command.expected.pop();
  }
  if (commands.length === 0) errors.push(`${example.file}:${example.line}: transcript has no "$ synora" command`);
  return { commands, errors };
}

export function compareTranscript(command, stdout) {
  const actual = stdout.replace(/\n$/, '').split('\n');
  if (stdout === '') actual.length = 0;
  const count = Math.max(actual.length, command.expected.length);
  for (let index = 0; index < count; index += 1) {
    if (actual[index] !== command.expected[index]) {
      const docLine = command.line + 1 + Math.min(index, command.expected.length);
      const file = command.location.slice(0, command.location.lastIndexOf(':'));
      return [
        `${file}:${docLine}: synora ${command.args.join(' ')} output line ${index + 1} differs\n  expected: ${JSON.stringify(command.expected[index] ?? null)}\n  actual:   ${JSON.stringify(actual[index] ?? null)}`,
      ];
    }
  }
  return [];
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 120_000, ...options });
  if (result.error) throw new DocExampleFailure(`${command} ${args.join(' ')}: ${result.error.message}`);
  return { code: result.status, signal: result.signal, stdout: result.stdout, stderr: result.stderr };
}

function runOk(command, args, options = {}) {
  const result = run(command, args, options);
  if (result.code !== 0) {
    throw new DocExampleFailure(`${command} ${args.join(' ')} exited ${result.code ?? result.signal}\n${result.stdout}${result.stderr}`);
  }
  return result;
}

function tsconfig(module, moduleResolution, files, emit) {
  const compilerOptions = {
    target: 'ES2022',
    module,
    moduleResolution,
    strict: true,
    skipLibCheck: false,
    types: [],
    ...(emit ? { sourceMap: true } : { noEmit: true }),
  };
  return `${JSON.stringify({ compilerOptions, files }, null, 2)}\n`;
}

function copyVaults(target) {
  const listed = spawnSync('git', ['-C', repository, 'ls-files', '-z', '--', ...VAULTS], { encoding: 'utf8' });
  const files = listed.status === 0 ? listed.stdout.split('\0').filter(Boolean) : undefined;
  if (!files || files.length === 0) {
    for (const vault of VAULTS) cpSync(join(repository, vault), join(target, vault), { recursive: true });
    return 'copied the vault directories (git file list unavailable)';
  }
  for (const file of files) {
    mkdirSync(dirname(join(target, file)), { recursive: true });
    cpSync(join(repository, file), join(target, file));
  }
  const changed = spawnSync('git', ['-C', repository, 'status', '--porcelain', '--', ...VAULTS], { encoding: 'utf8' });
  if (changed.status === 0 && changed.stdout.trim() !== '') {
    console.warn(`warning: example vault files differ from HEAD; copied the tracked files as they are:\n${changed.stdout}`);
  }
  return `copied ${files.length} tracked vault files`;
}

export function collectExamples(root = repository) {
  const examples = [];
  const errors = [];
  for (const file of DOC_FILES) {
    const extracted = extractExamples(readFileSync(join(root, file), 'utf8'), file);
    examples.push(...extracted.examples);
    errors.push(...extracted.errors);
  }
  const validated = validateExamples(examples);
  errors.push(...validated.errors);
  return { examples, byId: validated.byId, errors };
}

async function main(args) {
  if (args.length !== 1) {
    console.error('Usage: node tools/release/verify-doc-examples.mjs <tarball>');
    return 2;
  }
  const started = Date.now();
  const tarball = resolve(args[0]);
  if (!existsSync(tarball)) throw new DocExampleFailure(`tarball not found: ${tarball}`);
  const { examples, byId, errors } = collectExamples();
  if (errors.length > 0) throw new DocExampleFailure(`invalid doc-example markers:\n${errors.join('\n')}`);
  const scripts = SCRIPTS.map((script) => {
    const text = readFileSync(join(repository, script.path), 'utf8');
    if (!text.includes(script.from)) throw new DocExampleFailure(`${script.path}: import ${script.from} not found`);
    return { ...script, text: text.replace(script.from, script.to) };
  });
  const tsc = require.resolve('typescript/bin/tsc');
  const failures = [];
  const log = (line) => console.log(`ok: ${line}`);

  const root = mkdtempSync(join(process.env.RUNNER_TEMP || tmpdir(), 'synora doc examples '));
  const cleanup = () => rmSync(root, { recursive: true, force: true });
  const onSignal = (signal) => {
    cleanup();
    process.kill(process.pid, signal);
  };
  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);
  try {
    if (root.startsWith(repository + '/') || repository.startsWith(root + '/')) {
      throw new DocExampleFailure(`the temporary directory must be outside the repository: ${root}`);
    }
    const cache = join(root, 'empty npm cache');
    const consumer = join(root, 'consumer');
    const vaults = join(root, 'vaults');
    const temp = join(root, 'tmp');
    for (const directory of [cache, consumer, vaults, temp]) mkdirSync(directory, { recursive: true });
    if (readdirSync(cache).length !== 0) throw new DocExampleFailure('the npm cache directory must start empty');
    const env = {
      ...process.env,
      npm_config_cache: cache,
      npm_config_audit: 'false',
      npm_config_fund: 'false',
      npm_config_update_notifier: 'false',
    };
    const runEnv = { ...env, TMPDIR: temp, TMP: temp, TEMP: temp, NODE_OPTIONS: '' };
    const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';
    console.log(`node ${process.version}, tarball ${tarball}`);
    console.log(`found ${examples.length} doc examples in ${DOC_FILES.join(', ')}`);

    writeFileSync(
      join(consumer, 'package.json'),
      `${JSON.stringify({ name: 'synora-doc-examples', private: true, type: 'module' }, null, 2)}\n`,
    );
    runOk(npm, ['install', '--cache', cache, tarball], { cwd: consumer, env });
    log('npm install <tarball> with an empty cache');
    log(copyVaults(vaults));

    const prelude = join(root, 'doc-console.mjs');
    writeFileSync(
      prelude,
      `import { formatDocLine } from ${JSON.stringify(import.meta.url)};\nconsole.log = (...values) => process.stdout.write(formatDocLine(values) + '\\n');\n`,
    );

    const jobs = [];
    const generated = new Map();
    for (const example of examples) {
      const directory = join(consumer, 'runs', example.id);
      mkdirSync(directory, { recursive: true });
      cpSync(join(vaults, 'examples'), join(directory, 'examples'), { recursive: true });
      if (example.language === 'cli') {
        jobs.push({ example, directory });
        continue;
      }
      const program = buildProgram(example, byId);
      const name = `${example.id}.${example.language === 'ts' ? 'mts' : 'mjs'}`;
      writeFileSync(join(directory, name), program.source);
      generated.set(name, program.segments);
      generated.set(name.replace(/\.mts$/, '.mjs'), program.segments);
      jobs.push({ example, directory, name, program });
    }
    for (const script of scripts) {
      const directory = join(consumer, 'runs', script.path.replace(/[^\w-]+/g, '-'));
      cpSync(join(vaults, 'examples'), join(directory, 'examples'), { recursive: true });
      writeFileSync(join(directory, script.path), script.text);
      jobs.push({ script, directory, name: script.path });
    }

    const tsFiles = jobs
      .filter((job) => job.example?.language === 'ts')
      .map((job) => relative(consumer, join(job.directory, job.name)));
    if (tsFiles.length > 0) {
      for (const [config, module, resolution, emit] of [
        ['tsconfig.nodenext.json', 'NodeNext', 'NodeNext', true],
        ['tsconfig.bundler.json', 'ESNext', 'Bundler', false],
      ]) {
        writeFileSync(join(consumer, config), tsconfig(module, resolution, tsFiles, emit));
        const checked = run(process.execPath, [tsc, '-p', config], { cwd: consumer, env });
        if (checked.code !== 0) {
          failures.push(`tsc ${module}/${resolution} failed:\n${remapLocations(checked.stdout + checked.stderr, generated)}`);
        } else {
          log(`tsc ${module}/${resolution}, strict, skipLibCheck false: ${tsFiles.length} TypeScript examples`);
        }
      }
    }

    for (const job of jobs) {
      if (job.script) {
        const result = run(process.execPath, [job.name], { cwd: job.directory, env: runEnv });
        if (result.code !== 0 || result.stderr !== '') {
          failures.push(`${job.script.path}: exited ${result.code ?? result.signal}\n${result.stdout}${result.stderr}`);
        } else {
          log(`${job.script.path} ran with its import pointing at synora`);
        }
        continue;
      }
      const { example } = job;
      const where = `${example.file}:${example.line}`;
      if (example.language === 'cli') {
        const { commands } = parseTranscript(example);
        const before = failures.length;
        for (const command of commands) {
          const result = run(npx, ['--no-install', 'synora', ...command.args], { cwd: job.directory, env: runEnv });
          if (result.code !== 0 || result.stderr !== '') {
            failures.push(`${command.location}: synora ${command.args.join(' ')} exited ${result.code ?? result.signal}\n${result.stderr}`);
            continue;
          }
          failures.push(...compareTranscript(command, result.stdout));
        }
        if (failures.length === before) log(`${where} ${example.id}: ${commands.length} CLI commands, exact output`);
        continue;
      }
      const file = example.language === 'ts' ? job.name.replace(/\.mts$/, '.mjs') : job.name;
      if (!existsSync(join(job.directory, file))) {
        failures.push(`${where} ${example.id}: not run because tsc emitted no ${file}`);
        continue;
      }
      const nodeArgs = ['--enable-source-maps', ...(example.output ? ['--import', pathToFileURL(prelude).href] : []), file];
      const result = run(process.execPath, nodeArgs, { cwd: job.directory, env: runEnv });
      if (result.code !== 0 || result.stderr !== '') {
        failures.push(
          `${where} ${example.id}: exited ${result.code ?? result.signal}\n${remapLocations(result.stdout + result.stderr, generated)}`,
        );
        continue;
      }
      const compared = example.output ? compareOutput(job.program.expectations, result.stdout, where) : [];
      failures.push(...compared);
      if (compared.length === 0) {
        const checks = [
          'ran',
          ...(example.language === 'ts' ? ['type-checked'] : []),
          ...(example.output ? [`${job.program.expectations.length} output comments matched`] : []),
        ];
        log(`${where} ${example.id}: ${checks.join(', ')}`);
      }
    }

    if (failures.length > 0) {
      throw new DocExampleFailure(`${failures.length} doc example check(s) failed:\n\n${failures.join('\n\n')}`);
    }
    console.log(`OK: ${examples.length} doc examples and ${scripts.length} example script verified in ${((Date.now() - started) / 1000).toFixed(1)} s`);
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
    if (!(error instanceof DocExampleFailure)) throw error;
    console.error(`FAIL: ${error.message}`);
    process.exitCode = 1;
  }
}
