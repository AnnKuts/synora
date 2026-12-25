import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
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
  'runs-on'?: string;
  'timeout-minutes'?: number;
  permissions?: Record<string, string>;
  strategy?: { matrix?: { include?: Record<string, string>[] } };
  env?: Record<string, string>;
  steps: Step[];
}

interface Workflow {
  on: Record<string, unknown>;
  permissions?: unknown;
  jobs: Record<string, Job>;
}

function load(name: string): Workflow {
  return parse(readFileSync(new URL(`../../.github/workflows/${name}`, import.meta.url), 'utf8')) as Workflow;
}

const release = load('release.yml');
const ci = load('ci.yml');

function job(workflow: Workflow, id: string): Job {
  const found = workflow.jobs[id];
  if (found === undefined) throw new Error(`no job ${id}`);
  return found;
}

describe('release workflow', () => {
  it('runs only on version tags and builds every artifact before one publish job, then the gated npm job', () => {
    expect(Object.keys(release.on)).toEqual(['push']);
    expect(release.on.push).toEqual({ tags: ['v[0-9]+.[0-9]+.[0-9]+', 'v[0-9]+.[0-9]+.[0-9]+-*'] });
    const needs = Object.fromEntries(Object.entries(release.jobs).map(([id, entry]) => [id, entry.needs ?? null]));
    expect(needs).toEqual({
      validate: null,
      'build-macos': 'validate',
      'build-linux': 'validate',
      'package-npm': 'validate',
      publish: ['validate', 'build-macos', 'build-linux', 'package-npm'],
      'npm-publish': ['validate', 'publish'],
    });
    expect(job(release, 'npm-publish').if).toBe("vars.NPM_PUBLISH == 'true'");
  });

  it('grants nothing at workflow level and the minimum per job', () => {
    expect(release.permissions).toEqual({});
    const permissions = Object.fromEntries(Object.entries(release.jobs).map(([id, entry]) => [id, entry.permissions]));
    expect(permissions).toEqual({
      validate: { contents: 'read' },
      'build-macos': { contents: 'read' },
      'build-linux': { contents: 'read' },
      'package-npm': { contents: 'read' },
      publish: { contents: 'write' },
      'npm-publish': { contents: 'read', 'id-token': 'write' },
    });
  });

  it('pins every action by commit SHA and checks out the tagged commit without persisted credentials', () => {
    for (const [id, entry] of Object.entries(release.jobs)) {
      for (const step of entry.steps) {
        if (step.uses === undefined) continue;
        expect(step.uses, `${id}: ${step.uses}`).toMatch(/^actions\/[a-z-]+@[0-9a-f]{40}$/);
        if (step.uses.startsWith('actions/checkout@')) {
          expect(step.with?.['persist-credentials'], id).toBe(false);
          expect(step.with?.ref, id).toBe('${{ github.sha }}');
        }
      }
    }
  });

  it('never triggers on pull_request_target', () => {
    for (const text of ['release.yml', 'ci.yml']) {
      expect(readFileSync(new URL(`../../.github/workflows/${text}`, import.meta.url), 'utf8')).not.toContain(
        'pull_request_target',
      );
    }
  });

  it('builds the Linux debs with exactly the steps, matrix and environment of the CI linux-desktop job', () => {
    const built = job(release, 'build-linux');
    const checked = job(ci, 'linux-desktop');
    expect(built.strategy).toEqual(checked.strategy);
    expect(built['runs-on']).toBe(checked['runs-on']);
    expect(built['timeout-minutes']).toBe(checked['timeout-minutes']);
    const runners = (entry: Job): string[] =>
      (entry.strategy?.matrix?.include ?? []).map((row) => (entry['runs-on'] ?? '').replace('${{ matrix.runner }}', row.runner ?? ''));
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
    expect(built.steps.slice(1 + shared.length).map((step) => step.name ?? step.uses)).toEqual([
      'Collect the verified deb with the build commit',
      'actions/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02',
    ]);
  });

  it('uploads one artifact set per build job, each with its build commit, under the names the publish job reads', () => {
    const uploads = Object.entries(release.jobs).flatMap(([id, entry]) =>
      entry.steps.filter((step) => step.uses?.startsWith('actions/upload-artifact@')).map((step) => [id, step.with?.name]),
    );
    expect(uploads).toEqual([
      ['build-macos', 'release-macos'],
      ['build-linux', 'release-linux-${{ matrix.deb_arch }}'],
      ['package-npm', 'release-npm'],
    ]);
    for (const id of ['build-macos', 'build-linux', 'package-npm']) {
      expect(job(release, id).steps.some((step) => step.run?.includes('git rev-parse HEAD > "$RUNNER_TEMP/'))).toBe(true);
    }
    const publishScript = job(release, 'publish')
      .steps.map((step) => step.run ?? '')
      .join('\n');
    expect(publishScript).toContain('release-macos:3 release-linux-amd64:2 release-linux-arm64:2 release-npm:2');
    expect(publishScript).toContain('-F draft=true');
    expect(publishScript).toContain('--local-dir assets --draft');
    expect(publishScript).toContain('-F draft=false');
  });

  it('passes GH_TOKEN only to the publish steps that run gh, never at job level', () => {
    const publish = job(release, 'publish');
    expect(publish.env).not.toHaveProperty('GH_TOKEN');
    const runsGh = (step: Step): boolean => /(^|[\s;&|(])gh\s/m.test(step.run ?? '');
    const withGh = publish.steps.filter(runsGh).map((step) => step.name);
    expect(withGh).toEqual([
      'Find an existing release for the tag',
      'Create the draft release, or reuse the existing draft and drop its assets',
      'Upload every asset to the draft by its release id',
      'Read back size and digest of every asset and compare them with the local files and SHA256SUMS.txt',
      'Publish the draft',
    ]);
    for (const step of publish.steps) {
      const label = step.name ?? step.uses ?? '';
      if (runsGh(step)) expect(step.env?.GH_TOKEN, label).toBe('${{ secrets.GITHUB_TOKEN }}');
      else expect(step.env ?? {}, label).not.toHaveProperty('GH_TOKEN');
    }
    for (const [id, entry] of Object.entries(release.jobs)) {
      if (id === 'publish') continue;
      expect(entry.env ?? {}, id).not.toHaveProperty('GH_TOKEN');
      for (const step of entry.steps) {
        expect(runsGh(step), `${id}: ${step.name ?? step.uses ?? ''}`).toBe(false);
        expect(step.env ?? {}, `${id}: ${step.name ?? step.uses ?? ''}`).not.toHaveProperty('GH_TOKEN');
      }
    }
  });

  it('uploads the assets to the draft by its release id through the REST upload endpoint', () => {
    const steps = job(release, 'publish').steps;
    const upload = steps.find((step) => step.name === 'Upload every asset to the draft by its release id');
    expect(upload?.env?.RELEASE_ID).toBe('${{ steps.draft.outputs.id }}');
    expect(upload?.run).toContain('[[ "$RELEASE_ID" =~ ^[0-9]+$ ]]');
    expect(upload?.run).toContain('[[ "$name" =~ ^[A-Za-z0-9._-]+$ ]]');
    expect(upload?.run).toContain('gh api --method POST -H "Content-Type: application/octet-stream" --input "$file"');
    expect(upload?.run).toContain('"https://uploads.github.com/repos/${GH_REPO}/releases/${RELEASE_ID}/assets?name=${name}"');
    expect(steps.findIndex((step) => step.id === 'draft')).toBeLessThan(steps.indexOf(upload as Step));
    for (const step of steps) expect(step.run ?? '').not.toContain('gh release');
  });

  it('treats a rate-limited completeness check (exit 3) as transient and keeps «publish a new version» for real gaps', () => {
    const steps = job(release, 'publish').steps;
    const state = steps.find((step) => step.id === 'state')?.run ?? '';
    expect(state).toContain('node tools/release/verify-release.mjs "$TAG" --metadata-only --repo "$GH_REPO" || code=$?');
    const transient = state.indexOf('if [ "$code" -eq 3 ]; then');
    const rateMessage = state.indexOf('rate limited (see the retry time above). This is transient: rerun this job later.');
    const newVersion = state.indexOf('publish a new version');
    expect(transient).toBeGreaterThan(-1);
    expect(rateMessage).toBeGreaterThan(transient);
    expect(newVersion).toBeGreaterThan(rateMessage);
    expect(state.slice(transient, newVersion)).toContain('exit 1');
    expect(state.match(/publish a new version/g)).toHaveLength(1);
    const check = steps.find((step) => step.name === 'Check the public release without authentication')?.run ?? '';
    expect(check).toContain('|| code=$?');
    expect(check).toContain('if [ "$code" -eq 3 ]; then');
    expect(check).toContain('rate limited');
  });

  it('publishes to npm only the release tarball artifact, with provenance, after the public release check', () => {
    const steps = job(release, 'npm-publish').steps;
    const check = steps.findIndex((step) => step.run?.includes('verify-release.mjs "$TAG" --metadata-only'));
    const publish = steps.findIndex((step) => step.run?.includes('npm publish '));
    expect(check).toBeGreaterThan(-1);
    expect(publish).toBeGreaterThan(check);
    expect(steps[check]?.run).toContain('--tarball "$RUNNER_TEMP/npm/synora-${VERSION}.tgz"');
    expect(steps[publish]?.run).toContain(
      'npm publish "$RUNNER_TEMP/npm/synora-${VERSION}.tgz" --tag "$NPM_TAG" --provenance --access public',
    );
    expect(steps.find((step) => step.uses?.startsWith('actions/download-artifact@'))?.with?.name).toBe('release-npm');
    const setup = steps.find((step) => step.uses?.startsWith('actions/setup-node@'));
    expect(setup?.with).toEqual({ 'node-version': 24 });
    for (const step of steps) expect(step.env ?? {}).not.toHaveProperty('NODE_AUTH_TOKEN');
    expect(job(release, 'npm-publish').env ?? {}).not.toHaveProperty('NODE_AUTH_TOKEN');
  });
});
