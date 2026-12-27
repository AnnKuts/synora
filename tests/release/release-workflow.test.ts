import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parse } from 'yaml';

interface Step {
  id?: string;
  name?: string;
  uses?: string;
  run?: string;
  if?: string;
  with?: Record<string, unknown>;
  env?: Record<string, string>;
}

interface Job {
  name?: string;
  needs?: string | string[];
  if?: string;
  uses?: string;
  with?: Record<string, unknown>;
  'runs-on'?: string;
  'timeout-minutes'?: number;
  permissions?: Record<string, string>;
  strategy?: { matrix?: { include?: Record<string, string>[] } };
  env?: Record<string, string>;
  outputs?: Record<string, string>;
  steps: Step[];
}

interface Workflow {
  on: Record<string, unknown>;
  permissions?: unknown;
  concurrency?: unknown;
  jobs: Record<string, Job>;
}

const root = fileURLToPath(new URL('../../', import.meta.url));

function load(path: string): Workflow {
  return parse(readFileSync(join(root, path), 'utf8')) as Workflow;
}

const release = load('.github/workflows/release.yml');
const pipeline = load('.github/workflows/release-pipeline.yml');
const rehearsal = load('.github/workflows/release-rehearsal.yml');
const ci = load('.github/workflows/ci.yml');
const baseline = load('tests/release/fixtures/release-before-rehearsal.yml');

const PRODUCTION =
  "github.event_name == 'push' && startsWith(github.ref, 'refs/tags/v') && !inputs.rehearsal";

function job(workflow: Workflow, id: string): Job {
  const found = workflow.jobs[id];
  if (found === undefined) throw new Error(`no job ${id}`);
  return found;
}

function step(entry: Job, name: string): Step {
  const found = entry.steps.find((candidate) => candidate.name === name || candidate.id === name);
  if (found === undefined) throw new Error(`no step ${name}`);
  return found;
}

function label(entry: Step): string {
  return entry.name ?? entry.uses ?? entry.id ?? '';
}

type Value = string | number | boolean | null | undefined;
type Status = 'success' | 'failure' | 'cancelled';

function tokenize(source: string): string[] {
  const tokens: string[] = [];
  const pattern = /\s*('(?:[^']|'')*'|==|!=|&&|\|\||[!(),]|[A-Za-z_][A-Za-z0-9_.-]*|\d+)/y;
  let index = 0;
  while (index < source.length) {
    pattern.lastIndex = index;
    const match = pattern.exec(source);
    if (match === null) {
      if (source.slice(index).trim() === '') break;
      throw new Error(`cannot tokenize ${source.slice(index)}`);
    }
    tokens.push(match[1] as string);
    index = pattern.lastIndex;
  }
  return tokens;
}

function truthy(value: Value): boolean {
  return !(value === null || value === undefined || value === false || value === '' || value === 0);
}

function equal(left: Value, right: Value): boolean {
  const a = left ?? null;
  const b = right ?? null;
  if (typeof a === 'string' && typeof b === 'string') return a.toLowerCase() === b.toLowerCase();
  if (typeof a === typeof b) return a === b;
  const number = (value: Value): number =>
    value === null ? 0 : typeof value === 'boolean' ? Number(value) : Number(value);
  return number(a) === number(b);
}

function evaluate(expression: string, context: Record<string, unknown>, status: Status): boolean {
  const tokens = tokenize(expression);
  let position = 0;
  let usesStatus = false;
  const peek = (): string | undefined => tokens[position];
  const take = (expected?: string): string => {
    const token = tokens[position];
    if (token === undefined || (expected !== undefined && token !== expected)) {
      throw new Error(`expected ${expected ?? 'a token'} in ${expression}`);
    }
    position += 1;
    return token;
  };
  const lookup = (path: string): Value => {
    let current: unknown = context;
    for (const part of path.split('.')) {
      if (current === null || typeof current !== 'object') return undefined;
      current = (current as Record<string, unknown>)[part];
    }
    return current as Value;
  };
  const primary = (): Value => {
    const token = take();
    if (token === '(') {
      const value = or();
      take(')');
      return value;
    }
    if (token.startsWith("'")) return token.slice(1, -1).replaceAll("''", "'");
    if (/^\d+$/.test(token)) return Number(token);
    if (token === 'true' || token === 'false') return token === 'true';
    if (peek() === '(') {
      take('(');
      const args: Value[] = [];
      while (peek() !== ')') {
        args.push(or());
        if (peek() === ',') take(',');
      }
      take(')');
      if (token === 'startsWith') {
        return String(args[0] ?? '')
          .toLowerCase()
          .startsWith(String(args[1] ?? '').toLowerCase());
      }
      usesStatus = true;
      if (token === 'always') return true;
      if (token === 'success') return status === 'success';
      if (token === 'failure') return status === 'failure';
      if (token === 'cancelled') return status === 'cancelled';
      throw new Error(`unknown function ${token}`);
    }
    return lookup(token);
  };
  const comparison = (): Value => {
    const left = primary();
    if (peek() === '==' || peek() === '!=') {
      const operator = take();
      const right = primary();
      return operator === '==' ? equal(left, right) : !equal(left, right);
    }
    return left;
  };
  const unary = (): Value => {
    if (peek() === '!') {
      take('!');
      return !truthy(unary());
    }
    return comparison();
  };
  const and = (): Value => {
    let value = unary();
    while (peek() === '&&') {
      take('&&');
      const right = unary();
      value = truthy(value) ? right : value;
    }
    return value;
  };
  const or = (): Value => {
    let value = and();
    while (peek() === '||') {
      take('||');
      const right = and();
      value = truthy(value) ? value : right;
    }
    return value;
  };
  const result = truthy(or());
  if (position !== tokens.length) throw new Error(`trailing tokens in ${expression}`);
  return usesStatus ? result : status === 'success' && result;
}

interface Scenario {
  event: string;
  ref: string;
  rehearsal: boolean | undefined;
  status?: Status;
  outputs?: Record<string, Record<string, string>>;
  vars?: Record<string, string>;
}

const rehearsalRun: Scenario = {
  event: 'push',
  ref: 'refs/heads/release-rehearsal/7087d0e',
  rehearsal: true,
};
const tagRun: Scenario = { event: 'push', ref: 'refs/tags/v0.2.0-beta', rehearsal: false };

function context(scenario: Scenario): Record<string, unknown> {
  const steps = Object.fromEntries(
    Object.entries(scenario.outputs ?? {}).map(([id, outputs]) => [id, { outputs }]),
  );
  return {
    github: { event_name: scenario.event, ref: scenario.ref },
    inputs: scenario.rehearsal === undefined ? {} : { rehearsal: scenario.rehearsal },
    vars: scenario.vars ?? {},
    steps,
  };
}

function ran(entry: Job, scenario: Scenario): string[] {
  return entry.steps
    .filter((candidate) =>
      evaluate(candidate.if ?? 'success()', context(scenario), scenario.status ?? 'success'),
    )
    .map(label);
}

function stripProduction(entry: Job): Job {
  const steps = entry.steps
    .filter(
      (candidate) =>
        !(candidate.name ?? '').startsWith('Rehearsal - ') &&
        candidate.id !== 'mode' &&
        candidate.id !== 'rehearsal_version',
    )
    .map((candidate) => {
      const copy: Step = { ...candidate };
      if (copy.if === PRODUCTION || copy.if === "steps.mode.outputs.mode == 'production'") {
        delete copy.if;
      } else if (copy.if?.startsWith(`${PRODUCTION} && `)) {
        copy.if = copy.if.slice(PRODUCTION.length + 4);
      }
      if (copy.env?.RELEASE_ID === '${{ steps.draft.outputs.id || steps.rehearsal_draft.outputs.id }}') {
        copy.env = { ...copy.env, RELEASE_ID: '${{ steps.draft.outputs.id }}' };
      }
      return copy;
    });
  const copy: Job = { ...entry, steps };
  if (entry.outputs !== undefined) {
    copy.outputs = Object.fromEntries(
      Object.entries(entry.outputs).map(([key, value]) => [
        key,
        value.replace(` || steps.rehearsal_version.outputs.${key} }}`, ' }}'),
      ]),
    );
  }
  return copy;
}

const WORK_DIR_RELOCATIONS: [string, string, number][] = [
  [
    'set -euo pipefail\nls -lR artifacts\ntest "$(ls artifacts | wc -l)" -eq 4\n',
    'set -euo pipefail\nartifacts="$RUNNER_TEMP/release-artifacts"\nassets="$RUNNER_TEMP/release-assets"\nls -lR "$artifacts"\ntest "$(ls "$artifacts" | wc -l)" -eq 4\n',
    1,
  ],
  ['dir="artifacts/${set%%:*}"', 'dir="$artifacts/${set%%:*}"', 1],
  ['mkdir assets\n', 'mkdir "$assets"\n', 1],
  ['"artifacts/release-', '"$artifacts/release-', 5],
  ['" assets/\n', '" "$assets/"\n', 4],
  ['(cd assets && ', '(cd "$assets" && ', 1],
  ['"$RUNNER_TEMP/SHA256SUMS.txt" assets/SHA256SUMS.txt\n', '"$RUNNER_TEMP/SHA256SUMS.txt" "$assets/SHA256SUMS.txt"\n', 1],
  ['cat assets/SHA256SUMS.txt\n', 'cat "$assets/SHA256SUMS.txt"\n', 1],
  ['ls assets > ', 'ls "$assets" > ', 1],
  ['for file in assets/*; do', 'for file in "$RUNNER_TEMP"/release-assets/*; do', 1],
  ['--local-dir assets --draft', '--local-dir "$RUNNER_TEMP/release-assets" --draft', 1],
];

function relocateWorkDirs(entry: Job): Job {
  const scripts = entry.steps.map((candidate) => candidate.run ?? '').join('\n');
  for (const [from, , count] of WORK_DIR_RELOCATIONS) {
    expect(scripts.split(from).length - 1, from).toBe(count);
  }
  const steps = entry.steps.map((candidate) => {
    const copy: Step = { ...candidate };
    if (copy.uses?.startsWith('actions/download-artifact@') && copy.with?.path === 'artifacts') {
      copy.with = { ...copy.with, path: '${{ runner.temp }}/release-artifacts' };
    }
    if (copy.run !== undefined) {
      let run = copy.run;
      for (const [from, to] of WORK_DIR_RELOCATIONS) run = run.split(from).join(to);
      copy.run = run;
    }
    return copy;
  });
  return { ...entry, steps };
}

describe('release workflow', () => {
  it('runs only on version tags, calls the pipeline once for every artifact and the publish job, then the gated npm job', () => {
    expect(Object.keys(release.on)).toEqual(['push']);
    expect(release.on.push).toEqual({
      tags: ['v[0-9]+.[0-9]+.[0-9]+', 'v[0-9]+.[0-9]+.[0-9]+-*'],
    });
    expect(Object.keys(release.jobs)).toEqual(['release', 'npm-publish']);
    expect(job(release, 'release').uses).toBe('./.github/workflows/release-pipeline.yml');
    expect(job(release, 'release').with).toEqual({ rehearsal: false });
    expect(job(release, 'npm-publish').needs).toBe('release');
    expect(job(release, 'npm-publish').if).toBe(
      "github.event_name == 'push' && startsWith(github.ref, 'refs/tags/v') && vars.NPM_PUBLISH == 'true'",
    );
    const needs = Object.fromEntries(
      Object.entries(pipeline.jobs).map(([id, entry]) => [id, entry.needs ?? null]),
    );
    expect(needs).toEqual({
      validate: null,
      'build-macos': 'validate',
      'build-linux': 'validate',
      'package-npm': 'validate',
      publish: ['validate', 'build-macos', 'build-linux', 'package-npm'],
    });
  });

  it('keeps the pipeline callable only through workflow_call with one boolean rehearsal input that defaults to false', () => {
    expect(pipeline.on).toEqual({
      workflow_call: {
        inputs: { rehearsal: { type: 'boolean', required: false, default: false } },
        outputs: {
          version: { value: '${{ jobs.validate.outputs.version }}' },
          prerelease: { value: '${{ jobs.validate.outputs.prerelease }}' },
          npm_tag: { value: '${{ jobs.validate.outputs.npm_tag }}' },
        },
      },
    });
    expect(pipeline.concurrency).toBeUndefined();
  });

  it('starts the rehearsal only on a push to release-rehearsal/** and calls the pipeline with rehearsal: true and contents: write only', () => {
    expect(rehearsal.on).toEqual({ push: { branches: ['release-rehearsal/**'] } });
    expect(rehearsal.permissions).toEqual({});
    expect(rehearsal.jobs).toEqual({
      rehearsal: {
        if: "github.event_name == 'push' && startsWith(github.ref, 'refs/heads/release-rehearsal/') && !github.event.deleted",
        permissions: { contents: 'write' },
        uses: './.github/workflows/release-pipeline.yml',
        with: { rehearsal: true },
      },
    });
    expect(Object.keys(ci.on)).toEqual(['pull_request', 'push']);
    expect(ci.on.push).toEqual({ branches: ['dev'] });
  });

  it('leaves no job with id-token or npm publishing in the rehearsal call graph', () => {
    const files = ['.github/workflows/release-rehearsal.yml'];
    const seen: string[] = [];
    while (files.length > 0) {
      const file = files.shift() as string;
      if (seen.includes(file)) continue;
      seen.push(file);
      for (const entry of Object.values(load(file).jobs)) {
        expect(entry.permissions ?? {}, file).not.toHaveProperty('id-token');
        if (entry.uses !== undefined) {
          expect(entry.uses).toMatch(/^\.\/\.github\/workflows\/[a-z-]+\.yml$/);
          files.push(entry.uses.slice(2));
        }
        for (const candidate of entry.steps ?? []) {
          expect(candidate.run ?? '', `${file}: ${label(candidate)}`).not.toMatch(/npm publish/);
        }
      }
    }
    expect(seen).toEqual([
      '.github/workflows/release-rehearsal.yml',
      '.github/workflows/release-pipeline.yml',
    ]);
    const npm = job(release, 'npm-publish');
    for (const scenario of [rehearsalRun, { ...rehearsalRun, rehearsal: undefined }]) {
      expect(
        evaluate(npm.if ?? '', context({ ...scenario, vars: { NPM_PUBLISH: 'true' } }), 'success'),
      ).toBe(false);
    }
    expect(
      evaluate(npm.if ?? '', context({ ...tagRun, rehearsal: undefined, vars: { NPM_PUBLISH: 'true' } }), 'success'),
    ).toBe(true);
    expect(
      evaluate(npm.if ?? '', context({ ...tagRun, rehearsal: undefined }), 'success'),
    ).toBe(false);
  });

  it('grants nothing at workflow level and the minimum per job', () => {
    expect(release.permissions).toEqual({});
    expect(pipeline.permissions).toEqual({});
    const permissions = (workflow: Workflow): Record<string, unknown> =>
      Object.fromEntries(Object.entries(workflow.jobs).map(([id, entry]) => [id, entry.permissions]));
    expect(permissions(release)).toEqual({
      release: { contents: 'write' },
      'npm-publish': { contents: 'read', 'id-token': 'write' },
    });
    expect(permissions(pipeline)).toEqual({
      validate: { contents: 'read' },
      'build-macos': { contents: 'read' },
      'build-linux': { contents: 'read' },
      'package-npm': { contents: 'read' },
      publish: { contents: 'write' },
    });
  });

  it('pins every action by commit SHA and checks out the run commit without persisted credentials', () => {
    for (const workflow of [release, pipeline]) {
      for (const [id, entry] of Object.entries(workflow.jobs)) {
        for (const candidate of entry.steps ?? []) {
          if (candidate.uses === undefined) continue;
          expect(candidate.uses, `${id}: ${candidate.uses}`).toMatch(/^actions\/[a-z-]+@[0-9a-f]{40}$/);
          if (candidate.uses.startsWith('actions/checkout@')) {
            expect(candidate.with?.['persist-credentials'], id).toBe(false);
            expect(candidate.with?.ref, id).toBe('${{ github.sha }}');
          }
        }
      }
    }
  });

  it('never triggers on pull_request_target', () => {
    for (const text of ['release.yml', 'release-pipeline.yml', 'release-rehearsal.yml', 'ci.yml']) {
      expect(readFileSync(join(root, '.github/workflows', text), 'utf8')).not.toContain(
        'pull_request_target',
      );
    }
  });

  it('keeps the tag-triggered production graph identical to the reviewed workflow apart from the rehearsal steps and guards', () => {
    for (const id of ['validate', 'build-macos', 'build-linux', 'package-npm']) {
      expect(stripProduction(job(pipeline, id)), id).toEqual(job(baseline, id));
    }
    const reviewedPublish = job(baseline, 'publish');
    expect(relocateWorkDirs(reviewedPublish)).not.toEqual(reviewedPublish);
    expect(stripProduction(job(pipeline, 'publish'))).toEqual(relocateWorkDirs(reviewedPublish));
    const npm = job(release, 'npm-publish');
    const before = job(baseline, 'npm-publish');
    expect({
      ...npm,
      needs: before.needs,
      if: before.if,
      env: {
        ...npm.env,
        VERSION: before.env?.VERSION,
        NPM_TAG: before.env?.NPM_TAG,
      },
    }).toEqual(before);
    expect(npm.env?.VERSION).toBe('${{ needs.release.outputs.version }}');
    expect(npm.env?.NPM_TAG).toBe('${{ needs.release.outputs.npm_tag }}');
    expect(release.concurrency).toEqual(baseline.concurrency);
    expect(release.on).toEqual(baseline.on);
  });

  it('runs the tag checks only in production and the release-rehearsal ref check only in rehearsal', () => {
    const validate = job(pipeline, 'validate');
    const tagChecks = [
      'Verify tag matches package.json version',
      'Verify the tagged commit is on main',
      'Verify the release notes file exists',
    ];
    const always = [
      'actions/checkout@11d5960a326750d5838078e36cf38b85af677262',
      'actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020',
      'Check the run mode against the event and the ref',
    ];
    expect(ran(validate, { ...tagRun, outputs: { mode: { mode: 'production' } } })).toEqual([
      ...always,
      ...tagChecks,
    ]);
    expect(ran(validate, { ...rehearsalRun, outputs: { mode: { mode: 'rehearsal' } } })).toEqual([
      ...always,
      'Read the rehearsed version from package.json and verify its release notes file',
    ]);
    const mode = step(validate, 'mode');
    expect(mode.env).toEqual({
      REHEARSAL: '${{ inputs.rehearsal }}',
      EVENT: '${{ github.event_name }}',
      REF: '${{ github.ref }}',
    });
    const script = mode.run ?? '';
    const run = (env: Record<string, string>): { status: number | null; mode: string } => {
      const dir = mkdtempSync(join(tmpdir(), 'synora-release-mode-'));
      try {
        const output = join(dir, 'output');
        writeFileSync(output, '');
        const result = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', script], {
          env: { PATH: process.env.PATH ?? '', GITHUB_OUTPUT: output, ...env },
          encoding: 'utf8',
        });
        return { status: result.status, mode: readFileSync(output, 'utf8') };
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    };
    expect(run({ REHEARSAL: 'true', EVENT: 'push', REF: 'refs/heads/release-rehearsal/abc' })).toEqual(
      { status: 0, mode: 'mode=rehearsal\n' },
    );
    expect(run({ REHEARSAL: 'false', EVENT: 'push', REF: 'refs/tags/v0.2.0-beta' })).toEqual({
      status: 0,
      mode: 'mode=production\n',
    });
    for (const env of [
      { REHEARSAL: 'true', EVENT: 'push', REF: 'refs/heads/feat/dist' },
      { REHEARSAL: 'true', EVENT: 'push', REF: 'refs/tags/v0.2.0-beta' },
      { REHEARSAL: 'true', EVENT: 'workflow_dispatch', REF: 'refs/heads/release-rehearsal/abc' },
      { REHEARSAL: 'false', EVENT: 'push', REF: 'refs/heads/release-rehearsal/abc' },
      { REHEARSAL: 'false', EVENT: 'workflow_dispatch', REF: 'refs/tags/v0.2.0-beta' },
      { REHEARSAL: '', EVENT: 'push', REF: 'refs/tags/v0.2.0-beta' },
    ]) {
      expect(run(env), JSON.stringify(env)).toEqual({ status: 1, mode: '' });
    }
    const rehearsed = step(validate, 'rehearsal_version').run ?? '';
    expect(rehearsed).toContain('NOTES="docs/releases/v${VERSION}.md"');
    expect(rehearsed).toContain('if [ ! -s "$NOTES" ]; then');
    expect(rehearsed).toContain("versionFromTag(process.argv[1]);\" \"v${VERSION}\"");
  });

  it('never reaches the find-release lookup, the production draft, the publish PATCH or the public check in rehearsal', () => {
    const publish = job(pipeline, 'publish');
    const rehearsalSteps = [
      'actions/checkout@11d5960a326750d5838078e36cf38b85af677262',
      'actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020',
      'Rehearsal - record every existing release and check that no rehearsal tag exists',
      'actions/download-artifact@d3f86a106a0bac45b974a628896c90dbdf5c8093',
      'Check the build commit of every artifact and write SHA256SUMS.txt',
      'Rehearsal - create a draft prerelease owned by this run',
      'Upload every asset to the draft by its release id',
      'Rehearsal - read back the draft, check its ownership and compare size and digest of every asset',
      'Rehearsal - delete the recorded draft after the ownership guards and check that nothing else changed',
    ];
    expect(ran(publish, rehearsalRun)).toEqual(rehearsalSteps);
    expect(ran(publish, { ...rehearsalRun, ref: 'refs/tags/v0.2.0-beta' })).toEqual(rehearsalSteps);
    expect(ran(publish, { ...tagRun, ref: 'refs/heads/release-rehearsal/7087d0e' })).toEqual([
      'actions/checkout@11d5960a326750d5838078e36cf38b85af677262',
      'actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020',
      'actions/download-artifact@d3f86a106a0bac45b974a628896c90dbdf5c8093',
      'Check the build commit of every artifact and write SHA256SUMS.txt',
      'Upload every asset to the draft by its release id',
    ]);
    for (const status of ['failure', 'cancelled'] as const) {
      expect(ran(publish, { ...rehearsalRun, status })).toEqual([
        'Rehearsal - delete the recorded draft after the ownership guards and check that nothing else changed',
      ]);
    }
    expect(ran(publish, { ...tagRun, outputs: { state: { state: 'none' } } })).toEqual([
      'actions/checkout@11d5960a326750d5838078e36cf38b85af677262',
      'actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020',
      'Find an existing release for the tag',
      'actions/download-artifact@d3f86a106a0bac45b974a628896c90dbdf5c8093',
      'Check the build commit of every artifact and write SHA256SUMS.txt',
      'Create the draft release, or reuse the existing draft and drop its assets',
      'Upload every asset to the draft by its release id',
      'Read back size and digest of every asset and compare them with the local files and SHA256SUMS.txt',
      'Publish the draft',
      'Check the public release without authentication',
    ]);
    expect(ran(publish, { ...tagRun, outputs: { state: { state: 'complete' } } })).toEqual([
      'actions/checkout@11d5960a326750d5838078e36cf38b85af677262',
      'actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020',
      'Find an existing release for the tag',
    ]);
    const publishing = publish.steps.filter((candidate) =>
      /-F draft=false|-f tag_name="\$TAG"|verify-release\.mjs "\$TAG" --metadata-only|select\(\.tag_name == \$ENV\.TAG\)/.test(
        candidate.run ?? '',
      ),
    );
    expect(publishing.map(label)).toEqual([
      'Find an existing release for the tag',
      'Create the draft release, or reuse the existing draft and drop its assets',
      'Publish the draft',
      'Check the public release without authentication',
    ]);
    for (const candidate of publishing) expect(candidate.if?.startsWith(PRODUCTION), label(candidate)).toBe(true);
  });

  it('builds the Linux debs with exactly the steps, matrix and environment of the CI linux-desktop job', () => {
    const built = job(pipeline, 'build-linux');
    const checked = job(ci, 'linux-desktop');
    expect(built.strategy).toEqual(checked.strategy);
    expect(built['runs-on']).toBe(checked['runs-on']);
    expect(built['timeout-minutes']).toBe(checked['timeout-minutes']);
    const runners = (entry: Job): string[] =>
      (entry.strategy?.matrix?.include ?? []).map((row) =>
        (entry['runs-on'] ?? '').replace('${{ matrix.runner }}', row.runner ?? ''),
      );
    expect(runners(built)).toEqual(['ubuntu-24.04', 'ubuntu-24.04-arm']);
    expect(runners(built)).toEqual(runners(checked));
    expect(checked.steps[0]?.with).toBeUndefined();
    expect(built.steps[0]?.with).toEqual({ ref: '${{ github.sha }}', 'persist-credentials': false });
    expect({ ...built.env, COMMIT: undefined }).toEqual({ ...checked.env, COMMIT: undefined });
    expect(built.env?.COMMIT).toBe('${{ github.sha }}');
    expect(built.steps[0]?.uses).toBe(checked.steps[0]?.uses);
    const shared = checked.steps.slice(1, -1);
    expect(checked.steps.at(-1)?.name).toBe('Upload the verified ${{ matrix.deb_arch }} deb (kept 7 days)');
    expect(built.steps.slice(1, 1 + shared.length)).toEqual(shared);
    expect(built.steps.slice(1 + shared.length).map((candidate) => candidate.name ?? candidate.uses)).toEqual([
      'Collect the verified deb with the build commit',
      'actions/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02',
    ]);
  });

  it('checks the deb Maintainer, its Version as the Debian form of the package version and its dpkg ordering on both architectures', () => {
    const maintainer = 'Anna Kuts <171962137+AnnKuts@users.noreply.github.com>';
    const inspectName =
      'Inspect the deb (name, paths, desktop entry, icons, maintainer scripts, AppArmor profile, protocol file, Electron fuses)';
    for (const entry of [job(ci, 'linux-desktop'), job(pipeline, 'build-linux')]) {
      expect(entry.strategy?.matrix?.include?.map((row) => row.deb_arch)).toEqual(['amd64', 'arm64']);
      const inspect = (step(entry, inspectName).run ?? '').split('\n');
      const version = inspect.indexOf('test "$(dpkg-deb -f "$DEB" Version)" = "$DEB_VERSION"');
      const lt = inspect.indexOf('  dpkg --compare-versions "$DEB_VERSION" lt "$STABLE_VERSION"');
      expect(inspect).toContain(`test "$(dpkg-deb -f "$DEB" Maintainer)" = "${maintainer}"`);
      expect(version).toBeGreaterThan(0);
      expect(lt).toBeGreaterThan(version);
      expect(inspect[lt - 1]).toBe('if [ "$DEB_VERSION" != "$STABLE_VERSION" ]; then');
      expect(inspect[lt + 1]).toBe('fi');
      expect(inspect).toContain('dpkg --compare-versions "$DEB_VERSION" gt 0.1.1~beta');
    }
  });

  it('derives the expected deb Version exactly as electron-builder writes it and the stable version without the prerelease part', () => {
    const builderRequire = createRequire(createRequire(import.meta.url).resolve('electron-builder'));
    const { LinuxTargetHelper } = builderRequire('app-builder-lib/out/targets/LinuxTargetHelper.js') as {
      LinuxTargetHelper: new (packager: unknown) => { getSanitizedVersion: (target: string) => string };
    };
    const sanitized = (version: string): string =>
      new LinuxTargetHelper({ appInfo: { version } }).getSanitizedVersion('deb');
    const packageVersion = (JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version: string })
      .version;
    const locate = step(job(ci, 'linux-desktop'), 'Locate the artifacts').run ?? '';
    expect(step(job(pipeline, 'build-linux'), 'Locate the artifacts').run).toBe(locate);
    const derivation = locate
      .split('\n')
      .filter((line) => /^echo "(DEB_VERSION|STABLE_VERSION)=/.test(line))
      .join('\n');
    expect(derivation.split('\n')).toHaveLength(2);
    const directory = mkdtempSync(join(tmpdir(), 'deb-version-'));
    try {
      const derive = (version: string): Record<string, string> => {
        const env = join(directory, `${version}.env`);
        const result = spawnSync(
          'bash',
          ['--noprofile', '--norc', '-euo', 'pipefail', '-c', `version='${version}'\n${derivation}`],
          { env: { PATH: process.env['PATH'] ?? '', GITHUB_ENV: env }, encoding: 'utf8' },
        );
        expect(result.status, result.stderr).toBe(0);
        return Object.fromEntries(
          readFileSync(env, 'utf8')
            .trim()
            .split('\n')
            .map((line) => line.split('=', 2) as [string, string]),
        );
      };
      expect(derive(packageVersion)).toEqual({
        DEB_VERSION: sanitized(packageVersion),
        STABLE_VERSION: packageVersion.split('-')[0],
      });
      for (const [version, expected] of [
        ['0.2.0-beta', { DEB_VERSION: '0.2.0~beta', STABLE_VERSION: '0.2.0' }],
        ['0.2.0-beta.1', { DEB_VERSION: '0.2.0~beta.1', STABLE_VERSION: '0.2.0' }],
        ['0.3.0-rc-1.2', { DEB_VERSION: '0.3.0~rc~1.2', STABLE_VERSION: '0.3.0' }],
        ['1.0.0', { DEB_VERSION: '1.0.0', STABLE_VERSION: '1.0.0' }],
      ] as const) {
        expect(derive(version), version).toEqual(expected);
        expect(sanitized(version), version).toBe(expected.DEB_VERSION);
      }
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it('uploads one artifact set per build job, each with its build commit, under the names the publish job reads', () => {
    const uploads = Object.entries(pipeline.jobs).flatMap(([id, entry]) =>
      entry.steps
        .filter((candidate) => candidate.uses?.startsWith('actions/upload-artifact@'))
        .map((candidate) => [id, candidate.with?.name]),
    );
    expect(uploads).toEqual([
      ['build-macos', 'release-macos'],
      ['build-linux', 'release-linux-${{ matrix.deb_arch }}'],
      ['package-npm', 'release-npm'],
    ]);
    for (const id of ['build-macos', 'build-linux', 'package-npm']) {
      expect(
        job(pipeline, id).steps.some((candidate) => candidate.run?.includes('git rev-parse HEAD > "$RUNNER_TEMP/')),
      ).toBe(true);
    }
    const publishScript = job(pipeline, 'publish')
      .steps.map((candidate) => candidate.run ?? '')
      .join('\n');
    expect(publishScript).toContain('release-macos:3 release-linux-amd64:2 release-linux-arm64:2 release-npm:2');
    expect(publishScript).toContain('-F draft=true');
    expect(publishScript).toContain('--local-dir "$RUNNER_TEMP/release-assets" --draft');
    expect(publishScript).toContain('-F draft=false');
  });

  it('keeps every release working directory under $RUNNER_TEMP, never a relative directory in the checkout', () => {
    const jobs = [...Object.entries(pipeline.jobs), ...Object.entries(release.jobs)];
    let mkdirs = 0;
    let transfers = 0;
    for (const [id, entry] of jobs) {
      for (const candidate of entry.steps ?? []) {
        if (/^actions\/(?:download|upload)-artifact@/.test(candidate.uses ?? '')) {
          transfers += 1;
          expect(String(candidate.with?.path), `${id}: ${label(candidate)}`).toMatch(/^\$\{\{ runner\.temp \}\}\/[\w.-]+\/?$/);
        }
        for (const match of (candidate.run ?? '').matchAll(/\bmkdir\b([^\n;&|]*)/g)) {
          const targets = (match[1] ?? '').trim().split(/\s+/).filter((word) => word !== '' && !word.startsWith('-'));
          expect(targets.length, `${id}: ${match[0]}`).toBeGreaterThan(0);
          for (const target of targets) {
            mkdirs += 1;
            expect(target, `${id}: ${label(candidate)}`).toMatch(/^"(?:\$RUNNER_TEMP\/|\$assets"$)/);
          }
        }
      }
    }
    expect(mkdirs).toBeGreaterThanOrEqual(5);
    expect(transfers).toBe(5);
    const publish = job(pipeline, 'publish');
    const sums = step(publish, 'Check the build commit of every artifact and write SHA256SUMS.txt').run ?? '';
    expect(sums).toContain('artifacts="$RUNNER_TEMP/release-artifacts"\n');
    expect(sums).toContain('assets="$RUNNER_TEMP/release-assets"\n');
    const relative = /(?:^|[\s"'(=])(?:\.\/)?(?:assets|artifacts)(?:\/|(?=[\s"');|>]|$))/;
    for (const candidate of publish.steps) {
      for (const line of (candidate.run ?? '').split('\n')) {
        if (line.trim().startsWith('echo ')) continue;
        expect(relative.test(line), `${label(candidate)}: ${line}`).toBe(false);
      }
    }
  });

  it('passes GH_TOKEN only to the publish steps that run gh, never at job level', () => {
    const publish = job(pipeline, 'publish');
    expect(publish.env).not.toHaveProperty('GH_TOKEN');
    const runsGh = (candidate: Step): boolean => /(^|[\s;&|(])gh\s/m.test(candidate.run ?? '');
    expect(publish.steps.filter(runsGh).map((candidate) => candidate.name)).toEqual([
      'Rehearsal - record every existing release and check that no rehearsal tag exists',
      'Find an existing release for the tag',
      'Create the draft release, or reuse the existing draft and drop its assets',
      'Rehearsal - create a draft prerelease owned by this run',
      'Upload every asset to the draft by its release id',
      'Read back size and digest of every asset and compare them with the local files and SHA256SUMS.txt',
      'Rehearsal - read back the draft, check its ownership and compare size and digest of every asset',
      'Publish the draft',
      'Rehearsal - delete the recorded draft after the ownership guards and check that nothing else changed',
    ]);
    for (const candidate of publish.steps) {
      if (runsGh(candidate)) expect(candidate.env?.GH_TOKEN, label(candidate)).toBe('${{ secrets.GITHUB_TOKEN }}');
      else expect(candidate.env ?? {}, label(candidate)).not.toHaveProperty('GH_TOKEN');
    }
    for (const workflow of [release, pipeline, rehearsal]) {
      for (const [id, entry] of Object.entries(workflow.jobs)) {
        if (workflow === pipeline && id === 'publish') continue;
        expect(entry.env ?? {}, id).not.toHaveProperty('GH_TOKEN');
        for (const candidate of entry.steps ?? []) {
          expect(runsGh(candidate), `${id}: ${label(candidate)}`).toBe(false);
          expect(candidate.env ?? {}, `${id}: ${label(candidate)}`).not.toHaveProperty('GH_TOKEN');
        }
      }
    }
  });

  it('uploads the assets to the draft by its release id through the REST upload endpoint', () => {
    const steps = job(pipeline, 'publish').steps;
    const upload = step(job(pipeline, 'publish'), 'Upload every asset to the draft by its release id');
    expect(upload.env?.RELEASE_ID).toBe('${{ steps.draft.outputs.id || steps.rehearsal_draft.outputs.id }}');
    expect(upload.run).toContain('[[ "$RELEASE_ID" =~ ^[0-9]+$ ]]');
    expect(upload.run).toContain('[[ "$name" =~ ^[A-Za-z0-9._-]+$ ]]');
    expect(upload.run).toContain('gh api --method POST -H "Content-Type: application/octet-stream" --input "$file"');
    expect(upload.run).toContain(
      '"https://uploads.github.com/repos/${GH_REPO}/releases/${RELEASE_ID}/assets?name=${name}"',
    );
    expect(steps.findIndex((candidate) => candidate.id === 'draft')).toBeLessThan(steps.indexOf(upload));
    expect(steps.findIndex((candidate) => candidate.id === 'rehearsal_draft')).toBeLessThan(steps.indexOf(upload));
    for (const candidate of steps) expect(candidate.run ?? '').not.toContain('gh release');
  });

  it('treats a rate-limited completeness check (exit 3) as transient and keeps «publish a new version» for real gaps', () => {
    const steps = job(pipeline, 'publish').steps;
    const state = steps.find((candidate) => candidate.id === 'state')?.run ?? '';
    expect(state).toContain('node tools/release/verify-release.mjs "$TAG" --metadata-only --repo "$GH_REPO" || code=$?');
    const transient = state.indexOf('if [ "$code" -eq 3 ]; then');
    const rateMessage = state.indexOf('rate limited (see the retry time above). This is transient: rerun this job later.');
    const newVersion = state.indexOf('publish a new version');
    expect(transient).toBeGreaterThan(-1);
    expect(rateMessage).toBeGreaterThan(transient);
    expect(newVersion).toBeGreaterThan(rateMessage);
    expect(state.slice(transient, newVersion)).toContain('exit 1');
    expect(state.match(/publish a new version/g)).toHaveLength(1);
    const check = steps.find((candidate) => candidate.name === 'Check the public release without authentication')?.run ?? '';
    expect(check).toContain('|| code=$?');
    expect(check).toContain('if [ "$code" -eq 3 ]; then');
    expect(check).toContain('rate limited');
  });

  it('publishes to npm only the release tarball artifact, with provenance, after the public release check', () => {
    const steps = job(release, 'npm-publish').steps;
    const check = steps.findIndex((candidate) => candidate.run?.includes('verify-release.mjs "$TAG" --metadata-only'));
    const publish = steps.findIndex((candidate) => candidate.run?.includes('npm publish '));
    expect(check).toBeGreaterThan(-1);
    expect(publish).toBeGreaterThan(check);
    expect(steps[check]?.run).toContain('--tarball "$RUNNER_TEMP/npm/synora-${VERSION}.tgz"');
    expect(steps[publish]?.run).toContain(
      'npm publish "$RUNNER_TEMP/npm/synora-${VERSION}.tgz" --tag "$NPM_TAG" --provenance --access public',
    );
    expect(steps.find((candidate) => candidate.uses?.startsWith('actions/download-artifact@'))?.with?.name).toBe(
      'release-npm',
    );
    const setup = steps.find((candidate) => candidate.uses?.startsWith('actions/setup-node@'));
    expect(setup?.with).toEqual({ 'node-version': 24 });
    for (const candidate of steps) expect(candidate.env ?? {}).not.toHaveProperty('NODE_AUTH_TOKEN');
    expect(job(release, 'npm-publish').env ?? {}).not.toHaveProperty('NODE_AUTH_TOKEN');
  });
});

const SHA = '7087d0e44c964ce308a34ae1dc226e3643a1336d';
const RUN_ID = '123456789';
const RUN_ATTEMPT = '2';
const REHEARSAL_NAME = `rehearsal 7087d0e run ${RUN_ID}.${RUN_ATTEMPT}`;
const REHEARSAL_TAG = `rehearsal-7087d0e-${RUN_ID}-${RUN_ATTEMPT}`;
const PREVIOUS_ATTEMPT_NAME = `rehearsal 7087d0e run ${RUN_ID}.1`;
const PREVIOUS_ATTEMPT_TAG = `rehearsal-7087d0e-${RUN_ID}-1`;
const VERSION = (JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version: string }).version;

interface Release {
  id: number | string;
  tag_name: string;
  name: string;
  draft: boolean;
  prerelease: boolean;
  target_commitish: string;
  published_at?: string | null;
  updated_at?: string;
  body?: string;
  assets: { id?: number; name: string; size: number; state: string; digest: string; updated_at?: string }[];
}

const published: Release[] = [
  {
    id: 101,
    tag_name: 'v0.1.0',
    name: 'v0.1.0',
    draft: false,
    prerelease: false,
    target_commitish: 'main',
    published_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    body: 'notes',
    assets: [{ id: 1, name: 'a.dmg', size: 10, state: 'uploaded', digest: 'sha256:00', updated_at: '2026-01-01T00:00:00Z' }],
  },
  {
    id: 102,
    tag_name: 'v0.1.1-beta',
    name: 'v0.1.1-beta',
    draft: false,
    prerelease: true,
    target_commitish: 'main',
    published_at: '2026-02-01T00:00:00Z',
    updated_at: '2026-02-01T00:00:00Z',
    body: 'beta notes',
    assets: [],
  },
];

function owned(overrides: Partial<Release> = {}): Release {
  return {
    id: 555,
    tag_name: REHEARSAL_TAG,
    name: REHEARSAL_NAME,
    draft: true,
    prerelease: true,
    target_commitish: SHA,
    published_at: null,
    updated_at: '2026-12-26T00:00:00Z',
    body: 'notes',
    assets: [],
    ...overrides,
  };
}

describe('rehearsal steps against a fake gh', { timeout: 60_000 }, () => {
  let temp: string;

  beforeEach(() => {
    temp = mkdtempSync(join(tmpdir(), 'synora-rehearsal-'));
    mkdirSync(join(temp, 'bin'));
    mkdirSync(join(temp, 'gh'));
    mkdirSync(join(temp, 'runner'));
    mkdirSync(join(temp, 'work'));
    writeFileSync(
      join(temp, 'bin', 'gh'),
      `#!/bin/sh\nexec "${process.execPath}" "${join(root, 'tests/release/fixtures/fake-gh.mjs')}" "$@"\n`,
      { mode: 0o755 },
    );
    writeFileSync(join(temp, 'gh', 'tags.json'), '[]');
  });

  afterEach(() => {
    rmSync(temp, { recursive: true, force: true });
  });

  function state(releases: Release[], tags: string[] = []): void {
    writeFileSync(join(temp, 'gh', 'releases.json'), JSON.stringify(releases));
    writeFileSync(join(temp, 'gh', 'tags.json'), JSON.stringify(tags.map((ref) => ({ ref }))));
  }

  function releases(): Release[] {
    return JSON.parse(readFileSync(join(temp, 'gh', 'releases.json'), 'utf8')) as Release[];
  }

  function calls(): string[][] {
    const file = join(temp, 'gh', 'calls.jsonl');
    if (!existsSync(file)) return [];
    return readFileSync(file, 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as string[]);
  }

  function deletes(): string[] {
    return calls()
      .filter((args) => args.includes('DELETE'))
      .map((args) => args.at(-1) ?? '');
  }

  function runStep(name: string, env: Record<string, string> = {}): { status: number | null; output: string } {
    const entry = step(job(pipeline, 'publish'), name);
    const stepEnv = Object.fromEntries(
      Object.entries(entry.env ?? {}).filter(([, value]) => !value.includes('${{')),
    );
    const result = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', entry.run ?? ''], {
      cwd: join(temp, 'work'),
      env: {
        PATH: `${join(temp, 'bin')}:${process.env.PATH ?? ''}`,
        FAKE_GH_DIR: join(temp, 'gh'),
        GH_TOKEN: 'fake',
        GH_REPO: 'owner/repo',
        GITHUB_SHA: SHA,
        GITHUB_RUN_ID: RUN_ID,
        GITHUB_RUN_ATTEMPT: RUN_ATTEMPT,
        GITHUB_OUTPUT: join(temp, 'runner', 'output'),
        RUNNER_TEMP: join(temp, 'runner'),
        VERSION,
        PRERELEASE: VERSION.includes('-') ? 'true' : 'false',
        ...stepEnv,
        ...env,
      },
      encoding: 'utf8',
    });
    return { status: result.status, output: `${result.stdout}${result.stderr}` };
  }

  const RECORD = 'Rehearsal - record every existing release and check that no rehearsal tag exists';
  const DRAFT = 'Rehearsal - create a draft prerelease owned by this run';
  const READ_BACK = 'Rehearsal - read back the draft, check its ownership and compare size and digest of every asset';
  const CLEANUP =
    'Rehearsal - delete the recorded draft after the ownership guards and check that nothing else changed';

  function fakeSleep(): void {
    writeFileSync(join(temp, 'bin', 'sleep'), `#!/bin/sh\necho "$@" >> "${join(temp, 'gh', 'sleeps.txt')}"\n`, {
      mode: 0o755,
    });
  }

  function sleeps(): string[] {
    const file = join(temp, 'gh', 'sleeps.txt');
    return existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n') : [];
  }

  function recordId(id: string): void {
    writeFileSync(join(temp, 'runner', 'rehearsal-release-id'), `${id}\n`);
  }

  it('uses one release snapshot query for the start and the end of the rehearsal', () => {
    const publish = job(pipeline, 'publish');
    expect(step(publish, RECORD).env?.RELEASES_JQ).toBe(step(publish, CLEANUP).env?.RELEASES_JQ);
    expect(step(publish, CLEANUP).if).toBe('always() && inputs.rehearsal');
  });

  it('creates the draft with the rehearsal name, tag name, commit, draft and prerelease flags and records its id first', () => {
    mkdirSync(join(temp, 'work', 'docs', 'releases'), { recursive: true });
    writeFileSync(join(temp, 'work', 'docs', 'releases', `v${VERSION}.md`), 'notes\n');
    state([...published]);
    expect(runStep(DRAFT).status).toBe(0);
    const created = releases().at(-1);
    expect(created).toMatchObject({
      id: 103,
      tag_name: REHEARSAL_TAG,
      name: REHEARSAL_NAME,
      target_commitish: SHA,
      draft: true,
      prerelease: true,
      body: 'notes',
    });
    expect(readFileSync(join(temp, 'runner', 'rehearsal-release-id'), 'utf8')).toBe('103\n');
    expect(readFileSync(join(temp, 'runner', 'output'), 'utf8')).toBe('id=103\n');

    state([...published]);
    rmSync(join(temp, 'runner', 'rehearsal-release-id'));
    expect(runStep(DRAFT, { FAKE_GH_POST_ID: 'not-a-number' }).status).not.toBe(0);
    expect(readFileSync(join(temp, 'runner', 'rehearsal-release-id'), 'utf8')).toBe('not-a-number\n');
    const cleanup = runStep(CLEANUP);
    expect(cleanup.status).toBe(1);
    expect(cleanup.output).toContain('is not numeric; nothing is deleted');
    expect(deletes()).toEqual([]);
  });

  it('deletes exactly the recorded draft when every guard holds and confirms the other releases and tags are unchanged', () => {
    state([...published]);
    expect(runStep(RECORD).status).toBe(0);
    state([...published, owned()]);
    recordId('555');
    const result = runStep(CLEANUP);
    expect(result.output).toContain('Deleted the rehearsal draft 555');
    expect(result.status).toBe(0);
    expect(deletes()).toEqual(['repos/owner/repo/releases/555']);
    expect(releases()).toEqual(published);
  });

  it('names the draft by run id and attempt so a re-run attempt creates its own draft next to the previous one', () => {
    mkdirSync(join(temp, 'work', 'docs', 'releases'), { recursive: true });
    writeFileSync(join(temp, 'work', 'docs', 'releases', `v${VERSION}.md`), 'notes\n');
    const previous = owned({ id: 554, name: PREVIOUS_ATTEMPT_NAME, tag_name: PREVIOUS_ATTEMPT_TAG });
    state([...published, previous]);
    expect(runStep(RECORD).status).toBe(0);
    expect(runStep(DRAFT).status).toBe(0);
    expect(releases().at(-1)).toMatchObject({ id: 555, name: REHEARSAL_NAME, tag_name: REHEARSAL_TAG });
    const result = runStep(CLEANUP);
    expect(result.output).toContain('Deleted the rehearsal draft 555');
    expect(result.status).toBe(0);
    expect(deletes()).toEqual(['repos/owner/repo/releases/555']);
    expect(releases()).toEqual([...published, previous]);

    state([...published, previous]);
    recordId('554');
    const foreign = runStep(CLEANUP);
    expect(foreign.status).toBe(1);
    expect(foreign.output).toContain('failed the ownership guards');
    expect(deletes()).toEqual(['repos/owner/repo/releases/555']);
  });

  it('re-reads a deleted draft a bounded number of times and accepts it once it is gone', () => {
    fakeSleep();
    state([...published]);
    expect(runStep(RECORD).status).toBe(0);
    state([...published, owned()]);
    recordId('555');
    const result = runStep(CLEANUP, { FAKE_GH_DELETE_STALE_READS: '2' });
    expect(result.output).toContain('still readable after DELETE (check 2 of 5)');
    expect(result.output).toContain('Deleted the rehearsal draft 555');
    expect(result.status).toBe(0);
    expect(sleeps()).toEqual(['2', '2']);
    expect(releases()).toEqual(published);
  });

  it('fails after five reads when the draft still exists after DELETE', () => {
    fakeSleep();
    state([...published]);
    expect(runStep(RECORD).status).toBe(0);
    state([...published, owned()]);
    recordId('555');
    const result = runStep(CLEANUP, { FAKE_GH_DELETE_KEEPS: 'true' });
    expect(result.status).toBe(1);
    expect(result.output).toContain('still readable after DELETE (check 5 of 5)');
    expect(result.output).toContain('The rehearsal draft 555 still exists after DELETE');
    expect(result.output).not.toContain('Deleted the rehearsal draft');
    expect(sleeps()).toEqual(['2', '2', '2', '2']);
    expect(deletes()).toEqual(['repos/owner/repo/releases/555']);
    const reads = calls().filter(
      (args) => args.at(-1) === 'repos/owner/repo/releases/555' && !args.includes('DELETE'),
    );
    expect(reads.length).toBe(6);
  });

  it.each([
    ['a published release', { draft: false }],
    ['a release without the rehearsal name prefix', { name: 'v0.2.0-beta' }],
    ['another tag name', { tag_name: 'v0.2.0-beta' }],
    ['the draft of the previous attempt of the same run', { name: PREVIOUS_ATTEMPT_NAME, tag_name: PREVIOUS_ATTEMPT_TAG }],
    ['another commit', { target_commitish: 'main' }],
  ])('deletes nothing and fails when the recorded id is %s', (_, overrides) => {
    state([...published]);
    expect(runStep(RECORD).status).toBe(0);
    state([...published, owned(overrides)]);
    recordId('555');
    const result = runStep(CLEANUP);
    expect(result.status).toBe(1);
    expect(result.output).toContain('failed the ownership guards');
    expect(deletes()).toEqual([]);
    expect(releases()).toHaveLength(3);
  });

  it('deletes nothing when no id was recorded but still fails on a leftover draft of this run', () => {
    state([...published]);
    expect(runStep(RECORD).status).toBe(0);
    expect(runStep(CLEANUP).status).toBe(0);
    state([...published, owned()]);
    const result = runStep(CLEANUP);
    expect(result.status).toBe(1);
    expect(result.output).toContain('Releases of this rehearsal remain and were not deleted');
    expect(deletes()).toEqual([]);
  });

  it('fails when the recorded release cannot be read back, a rehearsal tag exists or an existing release changed', () => {
    state([...published]);
    expect(runStep(RECORD).status).toBe(0);
    recordId('777');
    const missing = runStep(CLEANUP);
    expect(missing.status).toBe(1);
    expect(missing.output).toContain('cannot be read back; ownership is uncertain and nothing is deleted');
    rmSync(join(temp, 'runner', 'rehearsal-release-id'));
    state([...published], ['refs/tags/rehearsal-7087d0e-1']);
    const tagged = runStep(CLEANUP);
    expect(tagged.status).toBe(1);
    expect(tagged.output).toContain('refs/tags/rehearsal-* exist after the rehearsal');
    const [first, second] = published as [Release, Release];
    state([{ ...first, assets: [...first.assets, { ...first.assets[0], id: 2 } as Release['assets'][number]] }, second]);
    const changed = runStep(CLEANUP);
    expect(changed.status).toBe(1);
    expect(changed.output).toContain('The existing releases changed during the rehearsal');
    state([{ ...first, updated_at: '2026-12-26T01:00:00Z' }, second]);
    expect(runStep(CLEANUP).status).toBe(1);
    rmSync(join(temp, 'runner', 'releases-before.tsv'));
    state([...published]);
    const unrecorded = runStep(CLEANUP);
    expect(unrecorded.status).toBe(1);
    expect(unrecorded.output).toContain('were not recorded at the start');
    expect(deletes()).toEqual([]);
  });

  it('refuses to start when a rehearsal tag already exists', () => {
    state([...published], ['refs/tags/rehearsal-old']);
    const result = runStep(RECORD);
    expect(result.status).toBe(1);
    expect(result.output).toContain('refs/tags/rehearsal-* already exist; nothing is created');
    expect(existsSync(join(temp, 'runner', 'releases-before.tsv'))).toBe(false);
  });

  it('reads back the rehearsal draft, checks its ownership and verifies the assets as the version release', () => {
    mkdirSync(join(temp, 'work', 'tools', 'release'), { recursive: true });
    copyFileSync(
      join(root, 'tools/release/verify-release.mjs'),
      join(temp, 'work', 'tools/release/verify-release.mjs'),
    );
    mkdirSync(join(temp, 'work', 'assets', 'brand'), { recursive: true });
    writeFileSync(join(temp, 'work', 'assets', 'brand', 'icon.svg'), '<svg/>');
    const assetsDir = join(temp, 'runner', 'release-assets');
    mkdirSync(assetsDir);
    const names = [
      `synora-${VERSION}-arm64.dmg`,
      `synora-${VERSION}-arm64.zip`,
      `synora-${VERSION}.tgz`,
      `synora-desktop_${VERSION}_amd64.deb`,
      `synora-desktop_${VERSION}_arm64.deb`,
    ];
    const hex = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex');
    const sums = names
      .map((name) => {
        const bytes = Buffer.from(`content of ${name}`);
        writeFileSync(join(assetsDir, name), bytes);
        return `${hex(bytes)}  ${name}\n`;
      })
      .join('');
    writeFileSync(join(assetsDir, 'SHA256SUMS.txt'), sums);
    const assets = [...names, 'SHA256SUMS.txt'].map((name, index) => {
      const bytes = readFileSync(join(assetsDir, name));
      return { id: index + 1, name, size: bytes.byteLength, state: 'uploaded', digest: `sha256:${hex(bytes)}` };
    });
    state([...published, owned({ assets })]);
    const ok = runStep(READ_BACK, { RELEASE_ID: '555' });
    expect(ok.output).toContain(`OK: release v${VERSION} verified`);
    expect(ok.status).toBe(0);

    state([...published, owned({ assets, target_commitish: 'main' })]);
    const foreign = runStep(READ_BACK, { RELEASE_ID: '555' });
    expect(foreign.status).toBe(1);
    expect(foreign.output).toContain("is not this rehearsal's draft");
    expect(calls().filter((args) => args.includes('repos/owner/repo/releases/555')).length).toBe(2);

    state([...published, owned({ assets, name: PREVIOUS_ATTEMPT_NAME, tag_name: PREVIOUS_ATTEMPT_TAG })]);
    const previous = runStep(READ_BACK, { RELEASE_ID: '555' });
    expect(previous.status).toBe(1);
    expect(previous.output).toContain("is not this rehearsal's draft");
  });

  function tree(dir: string, prefix = ''): string[] {
    return readdirSync(join(dir, prefix), { withFileTypes: true })
      .sort((a, b) => a.name.localeCompare(b.name))
      .flatMap((entry) => {
        const path = join(prefix, entry.name);
        if (entry.isDirectory()) return [`${path}/`, ...tree(dir, path)];
        return [`${path} ${createHash('sha256').update(readFileSync(join(dir, path))).digest('hex')}`];
      });
  }

  it('builds, uploads and reads back the assets under $RUNNER_TEMP in a checkout that has its own assets/ and artifacts/ folders', () => {
    const work = join(temp, 'work');
    mkdirSync(join(work, 'tools', 'release'), { recursive: true });
    copyFileSync(join(root, 'tools/release/verify-release.mjs'), join(work, 'tools/release/verify-release.mjs'));
    mkdirSync(join(work, 'assets', 'brand', 'icons'), { recursive: true });
    writeFileSync(join(work, 'assets', 'brand', 'synora.svg'), '<svg/>');
    writeFileSync(join(work, 'assets', 'brand', 'icons', '256x256.png'), 'png');
    mkdirSync(join(work, 'artifacts'));
    writeFileSync(join(work, 'artifacts', 'README.md'), 'repo folder');
    const sets: Record<string, string[]> = {
      'release-macos': [`synora-${VERSION}-arm64.dmg`, `synora-${VERSION}-arm64.zip`],
      'release-linux-amd64': [`synora-desktop_${VERSION}_amd64.deb`],
      'release-linux-arm64': [`synora-desktop_${VERSION}_arm64.deb`],
      'release-npm': [`synora-${VERSION}.tgz`],
    };
    const downloaded = join(temp, 'runner', 'release-artifacts');
    for (const [set, files] of Object.entries(sets)) {
      mkdirSync(join(downloaded, set), { recursive: true });
      writeFileSync(join(downloaded, set, 'BUILD_COMMIT'), `${SHA}\n`);
      for (const name of files) writeFileSync(join(downloaded, set, name), `bytes of ${name}`);
    }
    const before = tree(work);
    expect(before).toContain('assets/brand/synora.svg ' + createHash('sha256').update('<svg/>').digest('hex'));

    const sums = runStep('Check the build commit of every artifact and write SHA256SUMS.txt');
    expect(sums.output).not.toContain('File exists');
    expect(sums.status).toBe(0);
    const built = join(temp, 'runner', 'release-assets');
    const names = Object.values(sets).flat();
    expect(readdirSync(built).sort()).toEqual([...names, 'SHA256SUMS.txt'].sort());
    const hex = (name: string): string => createHash('sha256').update(`bytes of ${name}`).digest('hex');
    expect(readFileSync(join(built, 'SHA256SUMS.txt'), 'utf8')).toBe(
      [...names]
        .sort()
        .map((name) => `${hex(name)}  ${name}\n`)
        .join(''),
    );
    expect(tree(work)).toEqual(before);

    state([
      ...published,
      {
        id: 777,
        tag_name: `v${VERSION}`,
        name: `v${VERSION}`,
        draft: true,
        prerelease: VERSION.includes('-'),
        target_commitish: 'main',
        published_at: null,
        body: 'notes',
        assets: [],
      },
    ]);
    const upload = runStep('Upload every asset to the draft by its release id', { RELEASE_ID: '777' });
    expect(upload.status).toBe(0);
    const draft = releases().find((candidate) => candidate.id === 777);
    expect(draft?.assets.map((asset) => asset.name).sort()).toEqual([...names, 'SHA256SUMS.txt'].sort());
    expect(tree(work)).toEqual(before);

    const readBack = runStep(
      'Read back size and digest of every asset and compare them with the local files and SHA256SUMS.txt',
      { RELEASE_ID: '777', TAG: `v${VERSION}` },
    );
    expect(readBack.output).toContain(`OK: release v${VERSION} verified`);
    expect(readBack.status).toBe(0);
    expect(tree(work)).toEqual(before);
  });

  it('fails the SHA256SUMS step when an artifact was built from another commit, without touching the checkout', () => {
    const work = join(temp, 'work');
    mkdirSync(join(work, 'assets', 'brand'), { recursive: true });
    writeFileSync(join(work, 'assets', 'brand', 'synora.svg'), '<svg/>');
    const downloaded = join(temp, 'runner', 'release-artifacts');
    for (const [set, count] of [
      ['release-macos', 2],
      ['release-linux-amd64', 1],
      ['release-linux-arm64', 1],
      ['release-npm', 1],
    ] as const) {
      mkdirSync(join(downloaded, set), { recursive: true });
      writeFileSync(join(downloaded, set, 'BUILD_COMMIT'), set === 'release-npm' ? 'other\n' : `${SHA}\n`);
      for (let index = 0; index < count; index += 1) writeFileSync(join(downloaded, set, `file${index}`), 'x');
    }
    const before = tree(work);
    const result = runStep('Check the build commit of every artifact and write SHA256SUMS.txt');
    expect(result.status).toBe(1);
    expect(result.output).toContain(`release-artifacts/release-npm was built from other, not ${SHA}`);
    expect(existsSync(join(temp, 'runner', 'release-assets'))).toBe(false);
    expect(tree(work)).toEqual(before);
  });
});
