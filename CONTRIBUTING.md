# Contributing to Synora

## Pick a first change

Start with a vault small enough to share. For example, run
`node dist/cli.js problems examples/notes` after building. Two files match
`Sorting`. In a copy of the vault, change the target in `Index.md` to
`CS/Sorting` and run the command again. Only the missing note should remain.

- For a [bug report](.github/ISSUE_TEMPLATE/bug_report.yml), include the version or commit, OS, minimal files, steps, expected result and actual output. Replace private notes and paths with a small reproduction.
- For a [feature request](.github/ISSUE_TEMPLATE/feature_request.yml), describe the task you can't complete, your workaround and how the proposed change would help.
- Try a [guide](docs/README.md) from a fresh checkout. Fix the first instruction that leaves you guessing, or add an example with verified output.
- Test a desktop workflow with the keyboard. Can you tell which menu item has focus and return to the editor after pressing Escape? Describe the exact key sequence and any accessibility tools you used.
- To fix a defect, reproduce it in the closest test suite first. Keep the failing case small, then change the implementation and confirm the test passes.

## Run Synora locally

Use Node.js 22.12 or newer on macOS or Linux. CI uses Node 24. The compiled
library and non-desktop CLI commands support Node 20 and later.

```sh
git clone --branch dev https://github.com/AnnKuts/synora.git
cd synora
npm ci
npm run dev -- --dir ./examples/notes
```

`npm run dev` builds the library, CLI and desktop app, then opens the vault.
Use a copy for editing tests. Electron needs a graphical session and may
download its runtime on first launch. Run `npm start` to reopen the last build
at the welcome screen. Rebuild after source changes. For terminal-only work,
run `npm run build` followed by the CLI example above.

## Find the code and tests

The desktop paths below use `viewer/` as shorthand for
[`tools/graph-viewer/`](tools/graph-viewer/).

| Task                                 | Start here                                                                         | Tests                                                                                   | Read                                                                 |
| ------------------------------------ | ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Parse Markdown, frontmatter or links | `src/markdown/`, `src/knowledge/`                                                  | `tests/markdown/`, `tests/knowledge/`                                                   | [Syntax](docs/reference/syntax.md)                                   |
| Normalize Unicode                    | `src/unicode/`, `data/ucd/`                                                        | `tests/unicode/`                                                                        | [Decisions](docs/design/decisions.md)                                |
| Resolve wiki-links                   | `src/resolver/`                                                                    | `tests/resolver/`                                                                       | [Resolution](docs/reference/syntax.md)                               |
| Change a graph query                 | `src/graph/`                                                                       | `tests/graph/`                                                                          | [API](docs/reference/api.md)                                         |
| Update affected notes                | `src/engine/knowledge-graph.ts`                                                    | `tests/engine/dependent-resolution.test.ts`, `tests/engine/update-differential.test.ts` | [Architecture](docs/design/architecture.md)                          |
| Save, rename or copy files           | `src/rename/`, `src/engine/file-replace.ts`, `viewer/note-service.ts`              | `tests/rename/`, `tests/engine/`, `viewer/tests/note-save-faults.test.ts`               | [File safety](docs/design/decisions.md)                              |
| Add a CLI command                    | `src/cli.ts`, `src/cli/`                                                           | `tests/cli/`                                                                            | [CLI](docs/reference/cli.md)                                         |
| Edit the desktop interface           | `viewer/src/App.tsx`, `viewer/src/components/`                                     | `viewer/tests/components.test.tsx`, `viewer/tests/explorer-menus.test.tsx`              | [Desktop guide](docs/guides/desktop.md)                              |
| Change Electron integration          | `viewer/electron/`                                                                 | `viewer/tests/electron-protocol.test.ts`, `viewer/tests/note-management.electron.cjs`   | [Viewer internals](tools/graph-viewer/README.md)                     |
| Change 2D or 3D rendering            | `viewer/src/components/GraphCanvas.tsx`, `viewer/src/components/GraphCanvas3D.tsx` | `viewer/tests/graph-style.test.ts`, `viewer/tests/graph-3d.test.ts`                     | [Graph controls](docs/guides/desktop.md#graph-interaction-2d-and-3d) |

## Make the change

Branch from `dev` and target **dev** in your pull request. Releases move to
`main`. The `coursework` branch preserves the original submission.

Keep graph queries independent of Electron and the DOM so CLI and library
users get the same results. The engine extracts links from Markdown. The
desktop preview handles rendering. Keep filesystem access in the main process
behind validated IPC so note content can't grant the renderer access to disk.

The custom parser and Unicode tables implement specific
[requirements](docs/product/requirements.md#non-functional-requirements).
The original coursework constraints explain their history. If you propose a
replacement, compare parsing or normalization results and explain which
[design decisions](docs/design/decisions.md) would change.

## Choose local checks

Run commands from the repository root. Start with the row closest to your change.

| Change                           | Recommended checks                                                                                                  |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Documentation                    | `npm run format:check`, preview the changed pages and follow their links                                            |
| Core engine                      | `npm run typecheck`, `npm test -- tests/engine`                                                                     |
| Parser or resolver               | `npm test -- tests/markdown tests/knowledge tests/resolver tests/unicode`                                           |
| Graph algorithms                 | `npm test -- tests/graph tests/engine`                                                                              |
| Desktop UI                       | `npm test -- tools/graph-viewer/tests`, then `npm run dev` and check keyboard and pointer interactions              |
| Electron or file operations      | `npm test -- tests/rename tests/engine tools/graph-viewer/tests`, `npm run build`, then `npm run test:e2e:electron` |
| Packaging on Apple Silicon macOS | `npm run package:desktop`, then `./tools/release/verify-macos-app.sh`                                               |

Use unit tests for specific inputs and property tests for invariants such as
an incremental update matching a fresh build. For hard-to-reproduce input
bugs, run `npm run test:fuzz` and record the seed. Use Electron E2E when a
change crosses the renderer, preload and main process. To check whether tests
catch a subtle algorithm change, try
`npm run test:mutation -- --mutate src/graph/graph-analysis.ts`.
Fuzzing and mutation testing are optional. See the [testing strategy](docs/testing/strategy.md).

[CI](.github/workflows/ci.yml) runs type checks and the full test suite on
macOS and Linux. macOS also checks formatting, builds, runs Electron E2E,
packages the app and verifies its signature and launch. Linux compiles the
library and CLI and runs the CLI on the small vault.

## Open a pull request

Use the [PR template](.github/pull_request_template.md). Explain one change,
link the issue if applicable and show the behavior before and after. Include
the regression test for a fix and update the affected guides or reference.
For visible changes, attach screenshots using a public example vault.
Check off only the commands you ran and mention any platform-specific checks
you couldn't run.
