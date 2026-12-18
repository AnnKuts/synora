# Testing results

This document records verified historical test, coverage, mutation, sabotage,
CI, and manual smoke-test measurements. Each section states the exact commit,
date, scope, and methodology. Do not read older measurements as live results
for later commits without re-running the corresponding command.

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

Measured via `npm run test:coverage` on commit `182d833` (2026-12-14, 1,333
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

Tool: StrykerJS 9.6.1 with TypeScript checker and `perTest` coverage analysis.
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
