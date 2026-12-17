# Testing strategy

Synora combines unit, integration, property-based, differential, metamorphic,
fuzz, fault-injection, and mutation testing to verify its parsing, Unicode,
resolution, graph, incremental update, rename, and desktop file-handling logic.

## Test methods and tools

| Method                         | Scope                                                                                                                                                                                     | Tools                                                 |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Unit testing                   | Individual modules (`markdown`, `knowledge`, `unicode`, `resolver`, `graph`, `rename`, `notes`, `scanner`, viewer pure state modules) with exact expected outputs including `SourceSpan`s | Vitest                                                |
| Type-level testing             | Public API type contracts (`*.test-d.ts`)                                                                                                                                                 | Vitest (`--typecheck`)                                |
| Integration testing            | Full pipeline on temporary directories, public `SynoraEngine` API, compiled CLI, desktop `NoteService`, IPC protocol, and packaging config                                                | Vitest                                                |
| Property-based testing         | Graph invariants, `GraphModel` operation sequences, Markdown AST span invariants, NFC/NFD idempotence and identities, note rename properties, tag relations                               | `fast-check` (fixed seeds in `npm test`)              |
| Differential testing           | Custom algorithms compared against independent oracles and reference implementations                                                                                                      | Vitest, `fast-check`, `commonmark.js` 0.31.2          |
| Metamorphic testing            | Vertex permutation and bijective renaming, edge reversal, repeated links, line-ending conversions (LF/CRLF/CR), injecting wiki-link-like text into code blocks                            | Vitest                                                |
| Fuzz testing                   | Deeply nested lists and block quotes (up to 12,000 levels), long lines, hostile note names and paths                                                                                      | `fast-check`, custom generators (`npm run test:fuzz`) |
| Fault injection and regression | Simulated failures at each step of atomic file replacement and multi-file rename rollback, watcher recovery, and conflict detection                                                       | Vitest                                                |
| Mutation testing               | Algorithmic core, scanner, engine file operations, and desktop note-management modules                                                                                                    | StrykerJS + TypeScript checker (`perTest` coverage)   |
| Electron E2E testing           | Live Electron note-management workflows (vault open, note creation, duplication, copy/paste, rename, save)                                                                                | Electron (`npm run test:e2e:electron`)                |
| Packaging verification         | Standalone macOS `.app`, ad-hoc `codesign --verify --deep --strict`, DMG/ZIP integrity, launch outside checkout without Node.js on `PATH`                                                 | `./tools/release/verify-macos-app.sh`                 |

## Differential test oracles

1. The Markdown parser is compared against `commonmark.js` 0.31.2 across 347
   CommonMark 0.31.2 specification examples (including block quotes, thematic
   breaks, setext headings, HTML blocks, and raw inline HTML) plus generated
   documents, checking AST structure, code boundaries, and wiki-link extraction.
   Known spec-vs-reference divergences (tabs in inline links, `<pre/>`, trailing
   lone `\r`) are documented and excluded explicitly in
   `tests/markdown/support/commonmark-reference.ts`.
2. `toNFC()` and `toNFD()` are tested against the full official
   `NormalizationTest.txt` (Unicode 18.0.0) and against
   `String.prototype.normalize()` in tests only, filtered by `DerivedAge.txt` to
   account for the host Node.js Unicode version.
3. Incremental `update()` is checked against a fresh `build()` after every step
   of generated sequences of additions, modifications, deletions, and metadata
   or Unicode changes.
4. Graph algorithms (BFS shortest paths, weakly and strongly connected
   components, cycles, elementary cycle enumeration, PageRank, and shared-tag
   relations) are verified against independent oracles (Floyd–Warshall, Kahn's
   algorithm, union-find, brute-force cycle enumeration, Gaussian elimination,
   and a pairwise tag oracle).
5. Desktop vault sync checks arbitrary sequences of app operations (create,
   save, duplicate, rename, delete) interleaved with external disk edits against
   a fresh `build()`, and `excludedDirectories` is checked against an
   independent specification oracle.

## Sabotage testing

In addition to automated mutation testing, critical invariants (rollback safety,
permission preservation for `0666` under `umask 0022`, atomic replacement checks,
watcher resynchronization, conflict handling, and leftover recovery) have been
checked with targeted manual sabotages: introducing a concrete defect,
confirming a regression test fails, and reverting.

## CI verification

GitHub Actions (`.github/workflows/ci.yml`) runs two jobs on pull requests to
`dev` or `main` and pushes to `dev`:

- `verify` (`macos-15`, Node 24) runs `npm ci`, `npm run typecheck`,
  `npm run format:check`, `npm test`, `npm run build`,
  `npm run test:e2e:electron` (`timeout-minutes: 5`), `npm run package:desktop`,
  and `./tools/release/verify-macos-app.sh`.
- `library-linux` (`ubuntu-latest`, Node 24) runs `npm ci --ignore-scripts`,
  `npm run typecheck`, `npm test`, `npx tsc -p tsconfig.build.json`, and
  `node dist/cli.js build examples/notes`.

## Running checks locally

```sh
npm test                   # all Vitest runtime and type-level tests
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
