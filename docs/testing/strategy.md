# Testing strategy

synora combines unit, integration, property-based, differential, metamorphic,
fuzz, fault-injection, and mutation testing to verify its parsing, Unicode,
resolution, graph, incremental update, rename, and desktop file-handling logic.

## Test methods and tools

| Method                         | Scope                                                                                                                                                                                     | Tools                                                                                     |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Unit testing                   | Individual modules (`markdown`, `knowledge`, `unicode`, `resolver`, `graph`, `rename`, `notes`, `scanner`, viewer pure state modules) with exact expected outputs including `SourceSpan`s | Vitest                                                                                    |
| Type-level testing             | Public API type contracts (`*.test-d.ts`)                                                                                                                                                 | Vitest (`--typecheck`)                                                                    |
| Integration testing            | Full pipeline on temporary directories, public `SynoraEngine` API, compiled CLI, desktop `NoteService`, IPC protocol, and packaging config                                                | Vitest                                                                                    |
| Property-based testing         | Graph invariants, `GraphModel` operation sequences, Markdown AST span invariants, NFC/NFD idempotence and identities, note rename properties, tag relations                               | `fast-check` (fixed seeds in `npm test`)                                                  |
| Differential testing           | Custom algorithms compared against independent oracles and reference implementations                                                                                                      | Vitest, `fast-check`, `commonmark.js` 0.31.2, vendored GFM 0.29-gfm examples              |
| Metamorphic testing            | Vertex permutation and bijective renaming, edge reversal, repeated links, line-ending conversions (LF/CRLF/CR), injecting wiki-link-like text into code blocks                            | Vitest                                                                                    |
| Fuzz testing                   | Deeply nested lists and block quotes (up to 12,000 levels), long lines, hostile note names and paths                                                                                      | `fast-check`, custom generators (`npm run test:fuzz`)                                     |
| Fault injection and regression | Simulated failures at each step of atomic file replacement and multi-file rename rollback, watcher recovery, and conflict detection                                                       | Vitest                                                                                    |
| Mutation testing               | Algorithmic core, scanner, engine file operations, and desktop note-management modules                                                                                                    | StrykerJS + TypeScript checker (`perTest` coverage)                                       |
| Compatibility testing          | Link occurrences of the current parser compared with a frozen copy of the v0.1.1-beta parser and a model of every documented difference (manual suite in `tests/compat/`)                 | Vitest, `fast-check` (`npm run test:compat`)                                              |
| Electron E2E testing           | Live Electron note-management workflows (vault open, note creation, duplication, copy/paste, rename, save), launch hand-off, snippet menu, WebGL 2 status and 2D fallback                 | Electron (`npm run test:e2e:electron`)                                                    |
| Packaging verification         | Standalone macOS `.app`, ad-hoc `codesign --verify --deep --strict`, DMG/ZIP integrity, launch outside checkout without Node.js on `PATH`                                                 | `./tools/release/verify-macos-app.sh`                                                     |
| npm package verification       | Tarball allowlist, size budgets, manifest and publint; clean consumer install comparing ESM, CommonJS, TypeScript and CLI output with the repository build                                | `tools/release/verify-package.mjs`, `tools/release/consumer-smoke.mjs`                    |
| Linux package verification     | `.deb` contents, installation in containers, packaged start with the Chromium sandbox, renderer sandbox, CLI to desktop launch and hand-off                                               | `tools/release/verify-linux-app.sh`, `verify-renderer-sandbox.mjs`, `verify-linux-cli.sh` |

## Differential test oracles

1. The Markdown parser is compared against `commonmark.js` 0.31.2 on the
   CommonMark 0.31.2 specification examples plus generated documents, checking
   tree structure, code boundaries, and wiki-link extraction. A census test
   (`tests/markdown/differential-census.test.ts`) assigns every one of the 652
   examples either to the comparison or to a named exclusion (a section outside
   the subset, link reference definitions, URI autolinks, entity references) and
   pins the per-section counts. The reference adapter models synora's own
   rules (callout titles, wiki-link ranges) independently of the parser under
   test. Known spec-vs-reference divergences (tabs in inline links, `<pre/>`,
   trailing lone `\r`) are documented and excluded explicitly in
   `tests/markdown/support/commonmark-reference.ts`.
2. GFM constructs, which `commonmark.js` does not implement, are checked
   against vendored GFM 0.29-gfm examples with expected results taken from the
   GFM spec:
   tables 198–205, strikethrough 491–493 and task list items 279–280. Table
   start, rows and termination are checked against case matrices measured with
   cmark-gfm 0.29.0.gfm.2, and a property generator plants tables with a known
   structure (header, rows, every termination line and container) so the
   expected result never comes from the parser under test.
3. Accepted differences are tested explicitly rather than excluded: a single
   `~` is literal, pipes inside code spans and wiki-links do not split table
   cells, `\|` inside a wiki-link in a cell is the label separator, and the
   callout title is its own inline content. Comments have no external reference
   implementation; they are checked by a metamorphic property (a commented link adds
   no occurrence or edge, and removing the delimiters adds exactly that
   occurrence) and hand-written fixtures.
4. `toNFC()` and `toNFD()` are tested against the full official
   `NormalizationTest.txt` (Unicode 18.0.0) and against
   `String.prototype.normalize()` in tests only, filtered by `DerivedAge.txt` to
   account for the host Node.js Unicode version.
5. Incremental `update()` is checked against a fresh `build()` after every step
   of generated sequences of additions, modifications, deletions, and metadata
   or Unicode changes.
6. Graph algorithms (BFS shortest paths, weakly and strongly connected
   components, cycles, elementary cycle enumeration, PageRank, and shared-tag
   relations) are verified against independent oracles (Floyd–Warshall, Kahn's
   algorithm, union-find, brute-force cycle enumeration, Gaussian elimination,
   and a pairwise tag oracle).
7. Desktop vault sync checks arbitrary sequences of app operations (create,
   save, duplicate, rename, delete) interleaved with external disk edits against
   a fresh `build()`, and `excludedDirectories` is checked against an
   independent specification oracle.

## Compatibility with the previous parser

Every change of link occurrences against v0.1.1-beta must be documented
([syntax reference](../reference/syntax.md#changes-to-extracted-links-since-v011-beta)).
`tests/compat/` keeps a frozen copy of the v0.1.1-beta Markdown parser and a
model that predicts, per occurrence, each documented difference (comments,
callout titles, escaped pipes and table regions, images inside link text). The
model's self-checks fail the test instead of skipping a document. Property tests
compare the current occurrences with the model on 500 to 1,500 generated
documents each. The suite is excluded from the default test run and from
mutation runs. Run it manually after any change of parser, link collection,
`renameNote()` or `update()` semantics and before every release:

```sh
npm run test:compat                             # compatibility suite
SYNORA_FUZZ_SEED=<seed> npm run test:compat:fuzz # 10x runs with a given seed
```

Recorded counterexamples and v0.1.1-beta expectations also stay in the default
suite as exact regression tests (`tests/knowledge/pre-track-regressions.test.ts`).

## Property reach

Property tests record how often each interesting case occurs with `fast-check`
statistics (`tests/support/reach.ts`) and assert lower bounds on these shares,
so a property cannot pass vacuously because its generator never produces the
case. Caps on filtered inputs are fractions of the number of runs, so they
scale with fuzz runs.

## Sabotage testing

In addition to automated mutation testing, critical invariants (rollback safety,
permission preservation for `0666` under `umask 0022`, atomic replacement checks,
watcher resynchronization, conflict handling, and leftover recovery) have been
checked with targeted manual sabotages: introducing a concrete defect,
confirming a regression test fails, and reverting. For the Markdown parser,
each probe changes one rule (delimiter precedence, run lengths, escapes, the
rule of three, table cells, comments, code spans, occurrence positions,
recursion, rename scope, link status) in an isolated copy, records the failing
tests, and restores the file byte-identically. A probe that no test detects is
a test gap and gets a regression test.

## Mutation testing

Full runs mutate the whole algorithmic core listed in `stryker.config.json`
(`mutate`) with the TypeScript checker, `perTest` coverage,
`--concurrency 2 --timeoutMS 60000 --timeoutFactor 3`, the progress reporter
and thresholds high 90 / low 80. Static mutants are not ignored, tests are not
filtered, and property tests keep their normal number of runs. Three scores are
reported: the standard Stryker score, a conservative score that counts timeouts
as survived, and a score that counts runtime errors as survived. Every
surviving mutant is classified as equivalent, test gap, environment or
unverified. A test gap is closed by a regression test shown to fail on the
exact mutant from the report while the original code passes. Test fixtures
must not run the parser outside a test or setup hook, because such calls make
mutants static and slow the run.

## CI verification

GitHub Actions (`.github/workflows/ci.yml`) runs these jobs on pull requests to
`dev` or `main` and pushes to `dev` (updated 2026-12-25; earlier runs had only
`verify` and `library-linux`):

- `verify` (`macos-15`, Node 24) runs `npm ci`, `npm run typecheck`,
  `npm run format:check`, `npm test`, `npm run build`,
  `npm run test:e2e:electron` (`timeout-minutes: 5`), `npm run package:desktop`,
  and `./tools/release/verify-macos-app.sh`.
- `library-linux` (`ubuntu-latest`, Node 24) runs `npm ci --ignore-scripts`,
  `npm run typecheck`, `npm test`, `npx tsc -p tsconfig.build.json`, and
  `node dist/cli.js build examples/notes`.
- `package` (`ubuntu-latest`, Node 22.12.0, 22 and 24) plants stale files in
  `dist/`, runs `npm pack`, checks that `prepack` removed them and kept
  `dist/viewer/`, runs `node tools/release/verify-package.mjs` on the tarball
  (file allowlist, size budgets, `dependencies` exactly `yaml`, no install
  scripts, no source-map references, publint), and
  `node tools/release/consumer-smoke.mjs`, which installs the tarball into a
  clean directory with an empty npm cache and checks ESM, `require`, the JSON
  import, `tsc` with `NodeNext` and `Bundler`, and that all nine analysis
  commands print the same output via `npx` and a global install as the
  repository build on an NFC/NFD vault. The Node 24 leg uploads the verified
  tarball as an artifact kept 7 days.
- `linux-desktop` (`ubuntu-24.04` for amd64 and `ubuntu-24.04-arm` for arm64,
  Node 24) checks that the runner is native, builds the `.deb` for its
  architecture, inspects it (name, architecture, maintainer, paths, desktop
  entry, icons, maintainer scripts, AppArmor profile, protocol file, no
  `--no-sandbox`), installs it on the runner with the AppArmor user-namespace
  restriction on and runs `tools/release/verify-linux-app.sh` (packaged start,
  namespaces and seccomp, window class), checks that the npm CLI is not shadowed,
  runs `tools/release/verify-renderer-sandbox.mjs` and
  `tools/release/verify-linux-cli.sh`, installs, starts and removes the package
  in Ubuntu 22.04, Ubuntu 24.04 and Debian 12 containers, runs the Electron E2E
  under Xvfb, and uploads the `.deb` as an artifact kept 7 days.

`.github/workflows/release.yml` runs only on a release tag. Through the
reusable `release-pipeline.yml` it repeats the macOS, Linux and package checks
on the tagged commit before it publishes; npm publication is its own gated job.
`release-rehearsal.yml` runs the same pipeline on pushes to
`release-rehearsal/**` branches with a temporary draft release that it
deletes, never publishing and without an npm job; see
[desktop distribution](../desktop-packaging.md#publishing-a-release). Neither
has run yet; `tests/release/release-workflow.test.ts` and
`tests/release/verify-release.test.ts` check their structure, the rehearsal
guards and the verification script.

## Running checks locally

```sh
npm test                   # all Vitest runtime and type-level tests
npm run test:compat        # manual compatibility suite (v0.1.1-beta parser model)
npm run test:e2e:electron  # Electron note-management E2E test
npm run typecheck          # tsc --noEmit for library, viewer, and Electron
npm run format:check       # Prettier formatting check
npm run build              # compile dist/ and desktop viewer dist/viewer/
npm run test:coverage      # V8 code coverage report
npm run test:fuzz          # 10x property-test runs with a fresh seed
npm run test:mutation      # StrykerJS mutation testing (long-running)
```

To reproduce a specific fuzz run, pass the seed printed at the start of
`npm run test:fuzz`:

```sh
SYNORA_FUZZ_SEED=<seed> npm run test:fuzz
```

Note that `stryker.config.json` covers the algorithmic core, `synora-engine.ts`,
and `src/scanner/`. To include `src/engine/file-replace.ts`, pass `--mutate`
explicitly (see [testing results](results.md)).
