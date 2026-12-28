# Testing results

This document records verified historical test, coverage, mutation, sabotage,
CI, and manual smoke-test measurements. Each section states the exact commit,
date, scope, and methodology. Do not read older measurements as live results
for later commits without re-running the corresponding command.

The first section holds the measurements of the native Markdown parser
expansion (`59e3258`, December 2026). All later sections are historical
measurements of earlier commits and are kept for comparison.

Note (2026-12-25): the npm package, the Linux `.deb`, the CLI desktop launch
and the desktop download added after `59e3258` have no measurements in this
document yet. Their automated checks are listed in
[CI verification](strategy.md#ci-verification) and the
[traceability matrix](../product/traceability.md#distribution-requirements-fr-21--fr-31-nfr-14--nfr-24).

## Native Markdown parser verification (`59e3258`, 2026-12-22 to 2026-12-23)

The Markdown track expanded the core parser (tables, emphasis, images, task
lists, callout titles, comments) and moved the desktop preview to the core
syntax tree. Production code is unchanged between the mutation run commit
`69fd465` and `59e3258`; later commits only add or change tests.

### Tests, coverage, and compatibility suite

Measured on macOS arm64 (Node.js 20.19.6, Vitest 4.1.12) on `59e3258` on
2026-12-23:

- `npm test`: 162 files, 2,077 tests: 2,076 passed, 0 failed, 1 skipped.
- `npm run test:compat` (compatibility suite): 9 files, 123 of 123 passed.
- `npm run test:coverage -- --maxWorkers=2 --coverage.reportOnFailure=true`
  (default timeouts):

| Module                           | Statements | Branches | Functions |   Lines |
| -------------------------------- | ---------: | -------: | --------: | ------: |
| `src/markdown`                   |    100.00% |   99.34% |   100.00% | 100.00% |
| `src/knowledge`                  |     98.07% |   95.83% |    95.23% |  97.87% |
| `src/rename`                     |    100.00% |  100.00% |   100.00% | 100.00% |
| `src/resolver`                   |    100.00% |  100.00% |   100.00% | 100.00% |
| `src/notes`                      |    100.00% |  100.00% |   100.00% | 100.00% |
| `src/graph`                      |    100.00% |   95.27% |   100.00% | 100.00% |
| `src/unicode`                    |    100.00% |   95.06% |   100.00% | 100.00% |
| `src/engine`                     |     99.29% |   96.77% |   100.00% |  99.24% |
| `src/cli`                        |     98.56% |   96.34% |    96.96% |  98.49% |
| `src/scanner`                    |     98.55% |   97.22% |   100.00% | 100.00% |
| All files (including desktop UI) |     76.18% |   74.94% |    68.00% |  76.62% |

- `block-parser.ts` has 98.85% branch coverage. In `wiki-links.ts` (94.82%
  branches) the uncovered lines 74, 141 and 176 are exhaustive `never`
  defaults of switches over the node types, unreachable with a well-typed tree.
- In every coverage run on this machine on 2026-12-23 (four runs with 2
  workers, one with 1 worker), one test hit the default 5 s wall-clock timeout:
  `cursor-work-guard.test.ts` «500 nested list items … within the budget» took
  5.7–8.8 s under coverage instrumentation (about 1.2 s when run alone in an
  earlier diagnosis). The other 2,075 tests passed and 1 was skipped. The same
  test passes in the plain `npm test` run above; an earlier plain run under
  heavy machine load hit the same 5 s timeout, and one compatibility-suite test
  timed out under load as well; both passed on rerun.
  Timeouts were not raised; the table comes from the run with
  `reportOnFailure`. The same percentages were measured on 2026-12-22 on the
  final tree of the track in a coverage run where all tests passed.

### Differential census and reference examples

Measured 2026-12-22 on the final tree of the track:

- CommonMark 0.31.2 census: of 652 specification examples, 521 are compared
  with `commonmark.js` 0.31.2 with 0 mismatches. 131 are excluded by named
  reasons: 63 in sections outside the subset (entities 17, link reference
  definitions 27, autolinks 19), 58 further examples with link reference
  definitions, 6 with URI autolinks and 4 with entity references.
- The span invariants hold on all 652 examples with LF, CRLF and CR line
  endings.
- Vendored GFM 0.29-gfm examples: tables 198–205 (8), strikethrough 491–493
  (3), task list items 279–280 (2).
- Fuzz runs (`SYNORA_FUZZ=1`, seeds 1–4) of the Markdown and knowledge suites
  passed: 919 of 919 tests per seed (before the legacy oracle moved to the
  compatibility suite). The compatibility suite passed 123 of 123 tests on fuzz
  seeds 1–4.

### Work counts

Operation counts (not time) from the work-count tests, measured 2026-12-22.
No count grows faster than the input:

| Pattern                            | Sizes                | Counts                                                     |
| ---------------------------------- | -------------------- | ---------------------------------------------------------- |
| Wiki-link ranges, `[[a` × N + `]]` | 2k / 4k / 8k / 16k   | 12,005 / 24,005 / 48,005 / 96,005 recognizer reads         |
| Wiki-link ranges, `[[a]b]]` × N    | 2k … 16k             | 40,000 → 320,000 recognizer reads (×2.00 per doubling)     |
| Nested emphasis                    | 1k / 4k / 16k        | 4,000 / 16,000 / 64,000 delimiter operations (×4.0 per ×4) |
| Rule of three                      | 1k / 4k / 16k        | 1,001 / 4,001 / 16,001 delimiter operations                |
| Table rows                         | 2.5k / 5k / 10k rows | 450,081 / 900,081 / 1,800,081 array pushes                 |
| Table columns                      | 250 / 500 / 1,000    | 11,515 / 23,015 / 46,015 array pushes                      |
| 100k inline `%%` pairs             | 4 sizes              | 20 line-cursor calls; `indexOf` 37.5k → 300k characters    |
| Unclosed `%%` in a note            | 1.25 … 10 MB         | 2.11 M → 8.43 M line-cursor calls (×2.00 per doubling)     |

### Sabotage probes

On 2026-12-22, 18 probes each changed one parser, collector, rename or engine
rule in the working tree; each file was restored and checked byte-identical.
17 were detected by 4 to 124 failing tests each (for example: farthest opener
instead of nearest 24, escapes ignored 83, closed `%%` not a comment 42, code
spans removed 102, recursion in the collector walk 6, each link taking the
previous link's status 25). The probe that made `renameNote()` also rewrite
labels and headings was detected by no test at first; a regression test was
added and the probe then failed 1 test.

### Packaged-app GUI smoke

Automated with Playwright on the packaged macOS app, on a generated throw-away
vault and isolated user data, on 2026-12-22: once for the block-renderer build
(`bfc9829` plus the list-spacing change) and again for the final build of this
section. Ten checklist items passed both times: inline formatting and breaks,
wiki-link navigation and ambiguous candidates, comments hidden in View and
shown in Edit (also in the Split layout), tables and lists, checkbox toggles in
six containers and in LF, CRLF and CRLF-with-BOM notes (each click changed
exactly one byte on disk), code-block language labels and inert raw HTML, a
refused write after an outside change, rename rewriting only links outside
comments and code, and no graph edge from a link inside a comment. The only
console errors were the expected 404s for deliberately missing images.

### Mutation testing

Full StrykerJS 9.6.1 run on `69fd465` (2026-12-22, 713 min, `--concurrency 2
--timeoutMS 60000 --timeoutFactor 3`, TypeScript checker, `perTest`), scope =
the whole-core `mutate` list of `stryker.config.json`, no incremental reuse:

| Mutants | Killed | Timeout | Survived | No coverage | Runtime errors | Checker errors | Stryker score | Conservative (timeout = survived) | Runtime errors as survived |
| ------: | -----: | ------: | -------: | ----------: | -------------: | -------------: | ------------: | --------------------------------: | -------------------------: |
|   4,846 |  2,745 |     139 |      250 |          18 |             37 |          1,657 |    **91.50%** |                            87.09% |                     90.44% |

- 91.50% is the official score of the expanded core. Files below 90%:
  `char-classes.ts` 73.3%, `tag-relations.ts` 83.6%, `ucd-reader.ts` 84.5%,
  `cycle-analysis.ts` 85.4%, `line-cursor.ts` 88.9%, `block-parser.ts` 89.0%.
  Every file also mutated in the pre-expansion baseline run (2026-12-19,
  `edaa358`) scored equal or better. 1,277 mutants were static (reached while
  test files load); by the Stryker estimate they took about 75% of the run time.
- The 268 survived and no-coverage mutants were classified by code reading as
  191 equivalent, 45 test gaps, 13 environment and 19 unverified.
- Runtime errors (37) are out-of-memory or child exits of looping mutants and
  are not counted as detected in the third score. Of 139 timeouts, 127 hit the
  hit limit and 12 the wall clock; the 12 were not verified to loop.
- Follow-up without a new Stryker run (does not change the official score):
  each of the 15 highest-priority test gaps was reproduced exactly from the
  report in an isolated copy; 12 are now killed by new regression tests and 3
  were proven equivalent. 5 more `synora-engine.ts` mutants and 20
  lower-priority mutants are killed by new tests. The static mutants that test
  setup code had caused were removed (parser calls outside tests: 23 → 0).
  Remaining backlog: 9 medium- and 32 low-priority gaps, and 5 equivalences
  assessed by differential runs only.

## PR #10 note management verification (`24b7f63`–`82dceac`, 2026-12-17)

PR #10 (`feat/note-management`, merged as `93d9b5e`) added note duplication,
copy/paste via an internal file clipboard, File Explorer context menus, updated
editor footer/Save behavior, and automated Electron E2E tests in CI. The
algorithmic core was unchanged (only `handle.close().catch(() => undefined)` in
`src/engine/file-replace.ts` changed under `src/`).

### Tests, coverage, fuzz, and Electron E2E

Measured on macOS arm64 (APFS, Node.js 20.19.6, Vitest 4.1.12, Electron 45.4.1):

- `npm run typecheck`, `npm run format:check`, `npm test`, and `npm run build`
  passed: **1,411 tests passed** across 113 files (0 failed, 1 skipped on
  case-insensitive APFS).
- Coverage of the four note-management modules (`note-service.ts`,
  `explorer-clipboard.ts`, `App.tsx`, `Welcome.tsx`): 58.05% lines / 53.89%
  branches combined, with `note-service.ts` at **95.22% lines / 91.25%
  branches** and `explorer-clipboard.ts` at **100% / 100%**.
- Fuzz run (`SYNORA_FUZZ_FACTOR=2 SYNORA_FUZZ_SEED=20261217 npm run test:fuzz -- vault-sync note-rename.property`):
  20/20 passed (earlier runs with `SYNORA_FUZZ_FACTOR=3 SYNORA_FUZZ_SEED=17122026`
  and `SYNORA_FUZZ_FACTOR=2 SYNORA_FUZZ_SEED=12172026` also passed).
- Electron E2E (`npm run test:e2e:electron`,
  `tools/graph-viewer/tests/note-management.electron.cjs`): passed locally and
  added to the macOS `verify` CI job.

### Targeted StrykerJS run (note-management modules)

StrykerJS 9.6.1 with TypeScript checker (`perTest`, 9 viewer test suites,
`--concurrency 4 --timeoutMS 20000 --timeoutFactor 3`; core `stryker.config.json`
unchanged):

| Run                  | Scope (`mutate`)                                         | Mutants | Killed | Survived | Timeout | No coverage | Checker errors | Stryker score | Conservative (timeout = survived) |
| -------------------- | -------------------------------------------------------- | ------: | -----: | -------: | ------: | ----------: | -------------: | ------------: | --------------------------------: |
| Baseline (`252b9de`) | `explorer-clipboard.ts`, `note-service.ts:324-491`       |     269 |    142 |       34 |       2 |           0 |             91 |        80.90% |                            79.78% |
| Final (`eb6395e`)    | `explorer-clipboard.ts`, `note-service.ts:79-99,346-532` |     325 |    200 |        7 |       4 |           0 |            114 |        96.68% |                            94.79% |

- Per-file final scores: `explorer-clipboard.ts` **100.00%** (38 killed, 0
  survived, 0 timeouts, 37 checker errors); `note-service.ts` **95.95%** (162
  killed, 4 timeouts, 7 survived, 77 checker errors; up from 75.71% baseline).
- All 34 surviving mutants from the baseline run were killed. All 4 timeouts in
  `note-service.ts` were genuine infinite loops caused by mutating loop bodies
  or collision-retry conditions.

### Sabotage checks and filesystem boundaries

In isolated copies, 21 prior note-management sabotages and 9 new sabotages
(`handle.close()` failure in `syncDirectory`, skipping `unlink` on incomplete
write, skipping `sameFileIdentity` check before post-publish `unlink`, removing
`EOPNOTSUPP` from `HARD_LINK_UNSUPPORTED`, skipping `mtimeNs`/`isFile()` checks,
skipping `EEXIST` retry in `link()`, bypassing the `exclusive` queue, and
intercepting `Cmd+C` with selected text) were all caught by the test suite.

Behavior was verified natively on macOS (APFS, arm64). Filesystems without
hard-link support (FAT32/exFAT, some FUSE or network mounts) were tested via
fault injection (`EPERM`, `ENOTSUP`, `EOPNOTSUPP`, `EXDEV`, `EMLINK`,
`EACCES`): duplication fails safely without overwriting or leaving visible
partial `.md` files. Checking `lstat()` before `link()`/`unlink()` narrows but
does not eliminate the theoretical TOCTOU window because Node.js lacks
descriptor-based `linkat`/`unlinkat`. Windows (NTFS) and cloud-synced mounts
were not tested natively.

## CI and release verification (`v0.1.1-beta`)

### GitHub CI (`7e57f94`, 2026-12-16)

After merging PR #8 (`fix/desktop-stability`, tree identical to `87b9d66`):

- macOS (`verify`, `macos-15`, run `49857301635`) passed with 1,334 tests passed
  and 1 skipped (case-sensitive volume test skipped on case-insensitive APFS;
  case-insensitive tests ran instead), 0 type errors, valid ad-hoc bundle
  signature (`codesign --verify --deep --strict`), valid DMG, and standalone app
  launch outside checkout without Node.js (`7 notes, 5 edges`).
- Linux (`library-linux`, `ubuntu-latest`, run `49857301635`) passed with 1,326
  tests passed and 9 skipped (macOS-only metadata/APFS/`cp -p` tests), with
  clean library and CLI compilation.

### Local `v0.1.1-beta` release check (`1f30189`, 2026-12-16)

Measured on macOS (Node.js 24.13.1, clean worktree):

- `npm ci`, `npm run typecheck`, `npm run format:check`, `npm test` (1,334
  passed, 1 skipped across 113 files), `npm run build`,
  `npm run package:desktop`, and `./tools/release/verify-macos-app.sh` all
  passed.
- CLI checks: `examples/notes` (7 notes, 5 edges, 0 diagnostics) and
  `examples/cs-vault` (50 notes, 147 edges, 0 diagnostics).
- Packaged bundle: `arm64`, `Info.plist` version `0.1.1-beta`, valid ad-hoc
  signature, valid DMG and ZIP, standalone launch verified outside checkout.
- `npm audit --omit=dev`: 0 vulnerabilities. Full dev-dependency audit reported
  18 moderate, 1 high (`tar`), and 1 critical (`cross-spawn`) advisories in
  development dependencies only.

## Code coverage (V8)

Historical. Measured via `npm run test:coverage` on commit `182d833` (2026-12-14, 1,333
passing tests):

| Module                           | Statements | Branches | Functions |   Lines |
| -------------------------------- | ---------: | -------: | --------: | ------: |
| `src/markdown`                   |    100.00% |   98.97% |   100.00% | 100.00% |
| `src/graph`                      |    100.00% |   95.27% |   100.00% | 100.00% |
| `src/unicode`                    |    100.00% |   95.06% |   100.00% | 100.00% |
| `src/resolver`                   |    100.00% |  100.00% |   100.00% | 100.00% |
| `src/notes`                      |    100.00% |  100.00% |   100.00% | 100.00% |
| `src/engine`                     |     98.58% |   96.13% |    99.14% |  98.74% |
| `src/rename`                     |     99.07% |  100.00% |   100.00% |  99.04% |
| `src/cli`                        |     98.56% |   96.34% |    96.97% |  98.50% |
| `src/scanner`                    |     98.55% |   97.22% |   100.00% | 100.00% |
| `src/knowledge`                  |     97.76% |   96.30% |    95.65% |  97.64% |
| All files (including desktop UI) |     73.99% |   73.40% |    66.45% |  74.35% |

Overall coverage is lower than core coverage because `tools/graph-viewer/src/components`
tests cover pure state and formatting modules rather than full interactive
DOM/WebGL rendering.

## Mutation testing (StrykerJS)

Historical runs before the Markdown parser expansion; see the first section for
the current score. Tool: StrykerJS 9.6.1 with TypeScript checker and `perTest` coverage analysis.
Raw HTML/JSON reports are generated locally under `reports/` (ignored by Git).

### Full runs (comparing `v0.1.0` vs. `v0.1.1-beta` code)

Executed 2026-12-14 to 2026-12-15 (474 min and 513 min) with identical
`stryker.config.json` and `--concurrency 3 --timeoutMS 60000 --timeoutFactor 3 --ignorePatterns release,reports,coverage`:

| Version                   | Mutants | Killed | Survived | Timeout | No coverage | Checker errors | Runtime errors | Stryker score | Conservative (timeout = survived) |
| ------------------------- | ------: | -----: | -------: | ------: | ----------: | -------------: | -------------: | ------------: | --------------------------------: |
| `7803a76` (`v0.1.0`)      |   3,409 |  1,853 |      168 |     113 |          15 |          1,232 |             28 |        91.48% |                            86.23% |
| `e89bec2` (`v0.1.1` code) |   3,506 |  1,940 |      162 |     118 |          16 |          1,245 |             25 |        92.04% |                            86.76% |

- `Stryker score = (killed + timeout) / (killed + timeout + survived + no coverage)`.
- Notable per-file improvements (`killed/survived/timeout/noCov`):
  - `src/engine/synora-engine.ts`: `168/16/0/1` (90.81%) -> `223/12/6/2` (94.24%)
  - `src/scanner/markdown-scanner.ts`: `52/7/0/0` (88.14%) -> `77/8/0/0` (90.59%)
  - `src/graph/graph-builder.ts`: `3/1/0/0` (75.00%) -> `3/0/1/0` (100.00%)
- All 5 mutants that appeared to survive only in `e89bec2` were in unchanged core
  code and survived identically in both versions when tested manually (they had
  previously timed out in `7803a76`). Conversely, 17 previously surviving
  mutants were killed in `e89bec2`.
- Among 7 surviving mutants in new code, 6 were equivalent or unreachable, and 1
  (`src/engine/synora-engine.ts:166`, skipping pre-restore content re-check in
  rollback) was closed by a regression test in `c496165`.

### Targeted runs

| Scope                                           | Commit    | Date       | Stryker score | Conservative | Killed | Timeout | Survived | No coverage | Checker errors |
| ----------------------------------------------- | --------- | ---------- | ------------: | -----------: | -----: | ------: | -------: | ----------: | -------------: |
| Algorithmic core (full core run, 140 min)       | `8c31000` | 2026-12-13 |        91.55% |       91.55% |  1,618 |     138 |      148 |          14 |          1,081 |
| `src/engine/file-replace.ts` (60s timeout)      | `182d833` | 2026-12-14 |        90.00% |       90.00% |     90 |       0 |        9 |           1 |             40 |
| `src/engine/synora-engine.ts` (60s timeout)     | `182d833` | 2026-12-14 |        92.59% |       92.59% |    225 |       0 |       16 |           2 |            134 |
| `src/scanner/markdown-scanner.ts` (60s timeout) | `182d833` | 2026-12-14 |        90.59% |       90.59% |     77 |       0 |        8 |           0 |             30 |

Methodological note on `file-replace.ts`: `src/engine/file-replace.ts` is not in
the default `stryker.config.json` `mutate` list because each atomic replacement
spawns `/bin/cp -p` (~37 ms on macOS). An earlier run (`38b6d71`) with default
5 s timeouts inflated scores (`96.55% / 95.65% / 94.74%`) by counting slow
mutants as timeouts; re-running with `--concurrency 2 --timeoutMS 60000 --timeoutFactor 3`
eliminated all timeouts (`0`) and produced the accurate scores above.

## Sabotage and fuzz runs

On commit `e89bec2` (2026-12-14), all 62 manual sabotages across `v0.1.1`
file-safety invariants (sync ordering, atomic replacement, rename journal,
case-only rename, `excludedDirectories`, watcher recovery, edit conflicts,
rollback sole-copy preservation, and leftover recovery) were caught by the test
suite (one initial probe had a compile error and was caught after fixing the
probe).

A 10x fuzz run (`SYNORA_FUZZ=1`, 2026-12-13) passed with zero crashes, including
12,000-level nested lists and block quotes and hostile vault names.

## Manual GUI smoke testing (`e89bec2`, 2026-12-14 to 2026-12-16)

Executed against the packaged macOS app on disposable vaults (UI driven via
Chrome DevTools Protocol, native dialogs via AppleScript/Accessibility, file
state verified on disk):

| Scenario                       | Verified behavior                                                                                                                                                        |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| M-1. Gatekeeper                | Quarantined copy showed standard unverified developer prompt (not "damaged"); launched cleanly to welcome screen after **Open Anyway**.                                  |
| M-2. Rendering and network     | Bundled IBM Plex fonts, local vault images, wiki-link statuses, 2D and 3D graphs; requests restricted to `synora://` and `data:` with zero outbound network connections. |
| M-3. File operations           | Create, save, rename (including case-only), BOM/CRLF preservation, delete to Trash with Cancel, leftover restore, Reveal in Finder.                                      |
| M-4. Edit conflicts            | Clean reload without local edits; conflict banner with confirmed Reload/Overwrite, deleted-note restore, Copy, and rename blocking on unsaved links.                     |
| M-5. Modes and graph           | Node positions preserved across Notes/Split/Graph and 2D/3D switches; camera focus, Fit, splitter resize, Back navigation.                                               |
| M-6. Vault switching and close | Save/Discard/Cancel prompts on vault switch, Close Vault, window close with unsaved edits, native folder picker.                                                         |

Not verified in that run: physically disconnected network interface, browser DMG
download and Finder drag-to-Applications, Intel Macs, macOS versions other than
26.4, or Apple notarization (not configured).

## Robustness and boundary measurements

Observed environment-dependent measurements (not guaranteed specification limits):

- YAML nesting depth (`yaml` library, measured 2026-12-13): frontmatter nested
  up to 500 levels parsed normally; at 1,000 levels, the library returned
  `yaml-syntax-error` and the engine kept the note in the graph without
  crashing.
- Combining-mark canonical ordering (measured 2026-12-13 on Apple M5): insertion
  sort over a single unbroken combining-mark run took ~0.3 s for 32,000 marks
  and ~1.4 s for 64,000 marks.
- Atomic file replacement on macOS (measured 2026-12-14): `/bin/cp -p` adds
  ~37–40 ms per rewritten file (~3.7 s for a note with 100 backlinks).

## Algorithmic core size

Measured with `cloc 2.12` (TypeScript code lines only, excluding blanks,
comments, tests, CLI, desktop viewer, UCD data files, and error/type-only
files):

- Algorithmic core (23 files): 3,018 LOC (`src/markdown`, `src/knowledge`,
  `src/resolver`, `src/unicode`, `src/graph/graph-model.ts`,
  `graph-analysis.ts`, `graph-builder.ts`, `cycle-analysis.ts`, `page-rank.ts`,
  `tag-relations.ts`, `src/engine/knowledge-graph.ts`,
  `src/rename/note-rename.ts`, `src/notes/note-id.ts`).
- Scanner (`src/scanner/markdown-scanner.ts`): 138 LOC.
- Engine file orchestration: `src/engine/synora-engine.ts` (525 LOC) and
  `src/engine/file-replace.ts` (149 LOC).
