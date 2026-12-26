# Contributing to synora

You can contribute by fixing bugs, improving documentation, testing desktop
workflows, or working on the graph engine.

## Getting started

Use Node.js 22.12 or newer on macOS or Linux (CI runs Node 24, and the npm
package is also checked on 22.12.0 and 22). The published library and CLI
require Node.js 22.12 or newer as well (`engines.node`).

```sh
git clone --branch dev https://github.com/AnnKuts/synora.git
cd synora
npm ci
npm run dev -- --dir ./examples/notes
```

`npm run dev` builds the library, CLI, and desktop app, then opens the vault.
Electron requires a graphical session and may download its runtime binary on
first launch. Run `npm start` to reopen the last build at the welcome screen,
and rebuild after source changes. For terminal-only work, run `npm run build:lib`
and use the CLI directly (`node dist/cli.js`). Unpackaged runs use their own
`synora-dev` profile, so they never pass requests to an installed synora app.

### Build scripts

| Script                                                                     | What it does                                                                                                                                                 |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `npm run build:lib`                                                        | Compiles `src/` to `dist/` (library and CLI, with source maps) using `tsconfig.build.json`.                                                                  |
| `npm run build`                                                            | `build:lib`, then `build:desktop` (Electron main, preload and renderer into `dist/viewer/`).                                                                 |
| `npm pack`                                                                 | `prepack` deletes everything in `dist/` except `dist/viewer/` and compiles with `tsconfig.package.json` (no source maps); `postpack` runs `build:lib` again. |
| `npm run package:desktop`                                                  | Builds and packages the macOS app into `release/` (Apple Silicon only).                                                                                      |
| `npm run package:desktop:linux:x64`, `npm run package:desktop:linux:arm64` | Builds and packages the Linux `.deb` for one architecture (run on a native Linux machine).                                                                   |

The npm package never contains `dist/viewer/`, source maps, tests or docs. After
changing `package.json`, `files` or the build, check the real tarball:

```sh
npm pack
node tools/release/verify-package.mjs synora-<version>.tgz
node tools/release/consumer-smoke.mjs synora-<version>.tgz
```

`verify-package.mjs` checks the file allowlist, the size budgets, that
`dependencies` is exactly `yaml`, that there are no install scripts or
source-map references, and runs publint. `consumer-smoke.mjs` installs the
tarball into a clean temporary directory with an empty npm cache and compares
the API and all analysis commands with the repository build; it needs network
access to the npm registry for `yaml`.

### Try the example vault

Start with a small copy of the sample vault so the tracked examples stay clean.
After building, run:

```sh
vault=$(mktemp -d)
cp -R examples/notes/. "$vault"
node dist/cli.js problems "$vault"
```

Two files match `Sorting`. Change the link target in `"$vault/Index.md"` from
`Sorting` to `CS/Sorting` and run `node dist/cli.js problems "$vault"` again.
Only the missing note should remain.

## Ways to contribute

- For a [bug report](.github/ISSUE_TEMPLATE/bug_report.yml), include the version
  or commit, OS, minimal reproduction files, steps, expected result, and actual
  output. Replace private notes and paths with a small sample.
- For a [feature request](.github/ISSUE_TEMPLATE/feature_request.yml), describe
  the task you cannot complete, your current workaround, and how the change
  would help.
- Follow a [guide](docs/README.md) from a fresh checkout. Fix the first step
  that leaves you guessing, or add an example with verified output.
- Test a desktop workflow with the keyboard. Check whether focused menu items
  are clear and whether pressing `Escape` returns focus to the editor, and note
  the exact key sequence and any accessibility tools you used.
- To fix a defect, reproduce it in the closest test suite first. Keep the
  failing case small, change the implementation, and confirm the test passes.

## Find the code and tests

| Task                                  | Start here                                                                                                                                         | Tests                                                                                                                                                                      | Reference                                                                                                               |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Parse Markdown, frontmatter, or links | [`src/markdown/`](src/markdown/), [`src/knowledge/`](src/knowledge/)                                                                               | [`tests/markdown/`](tests/markdown/), [`tests/knowledge/`](tests/knowledge/)                                                                                               | [Syntax](docs/reference/syntax.md)                                                                                      |
| Normalize Unicode                     | [`src/unicode/`](src/unicode/), [`data/ucd/`](data/ucd/)                                                                                           | [`tests/unicode/`](tests/unicode/)                                                                                                                                         | [ADR-003](docs/design/decisions.md#adr-003-implement-unicode-1800-nfcnfd-from-vendored-ucd-tables)                      |
| Resolve wiki-links                    | [`src/resolver/`](src/resolver/)                                                                                                                   | [`tests/resolver/`](tests/resolver/)                                                                                                                                       | [Link resolution](docs/reference/syntax.md#link-resolution-algorithm)                                                   |
| Change a graph query                  | [`src/graph/`](src/graph/)                                                                                                                         | [`tests/graph/`](tests/graph/)                                                                                                                                             | [API](docs/reference/api.md)                                                                                            |
| Update affected notes                 | [`src/engine/knowledge-graph.ts`](src/engine/knowledge-graph.ts)                                                                                   | [`dependent-resolution.test.ts`](tests/engine/dependent-resolution.test.ts), [`update-differential.test.ts`](tests/engine/update-differential.test.ts)                     | [Architecture](docs/design/architecture.md#incremental-updates)                                                         |
| Save, rename, or copy files           | [`src/rename/`](src/rename/), [`src/engine/file-replace.ts`](src/engine/file-replace.ts), [`note-service.ts`](tools/graph-viewer/note-service.ts)  | [`tests/rename/`](tests/rename/), [`tests/engine/`](tests/engine/), [`note-save-faults.test.ts`](tools/graph-viewer/tests/note-save-faults.test.ts)                        | [File safety ADRs](docs/design/decisions.md#adr-006-atomic-per-file-replacement-and-reverse-order-rollback-for-renames) |
| Add a CLI command                     | [`src/cli.ts`](src/cli.ts), [`src/cli/`](src/cli/)                                                                                                 | [`tests/cli/`](tests/cli/)                                                                                                                                                 | [CLI](docs/reference/cli.md)                                                                                            |
| Edit the desktop interface            | [`App.tsx`](tools/graph-viewer/src/App.tsx), [`components/`](tools/graph-viewer/src/components/)                                                   | [`components.test.tsx`](tools/graph-viewer/tests/components.test.tsx), [`explorer-menus.test.tsx`](tools/graph-viewer/tests/explorer-menus.test.tsx)                       | [Desktop guide](docs/guides/desktop.md)                                                                                 |
| Change Electron integration           | [`electron/`](tools/graph-viewer/electron/)                                                                                                        | [`electron-protocol.test.ts`](tools/graph-viewer/tests/electron-protocol.test.ts), [`note-management.electron.cjs`](tools/graph-viewer/tests/note-management.electron.cjs) | [Viewer internals](tools/graph-viewer/README.md)                                                                        |
| Change 2D or 3D rendering             | [`GraphCanvas.tsx`](tools/graph-viewer/src/components/GraphCanvas.tsx), [`GraphCanvas3D.tsx`](tools/graph-viewer/src/components/GraphCanvas3D.tsx) | [`graph-style.test.ts`](tools/graph-viewer/tests/graph-style.test.ts), [`graph-3d.test.ts`](tools/graph-viewer/tests/graph-3d.test.ts)                                     | [Graph controls](docs/guides/desktop.md#graph-interaction-2d-and-3d)                                                    |

## Making changes

Active development happens on `dev`, and verified releases promote to `main`.
Create a feature or fix branch from `dev` and target `dev` in your pull request:

```sh
git checkout dev
git pull origin dev
git checkout -b fix/my-change
```

If you do not have push access to the repository, fork it on GitHub, clone your
fork, add this repository as `upstream` (`git remote add upstream https://github.com/AnnKuts/synora.git`),
branch from `upstream/dev`, push the branch to your fork, and open a pull
request targeting `dev`.

Keep these engineering boundaries intact:

- Keep `src/` independent of Electron and the DOM so CLI and library callers get
  the same results.
- Keep one Markdown parser: the engine and the desktop preview use the same
  syntax tree from [`src/markdown/`](src/markdown/). The preview in
  [`tools/graph-viewer/`](tools/graph-viewer/) renders that tree and has no
  Markdown recognition of its own.
- Keep filesystem access in the Electron main process behind validated IPC so
  note content cannot grant the renderer disk access.
- The custom Markdown parser and vendored Unicode 18.0.0 tables implement
  explicit [non-functional requirements](docs/product/requirements.md#non-functional-requirements)
  and [architectural decisions](docs/design/decisions.md). If you propose
  replacing either one, compare parsing or normalization outputs and note which
  decisions in [`docs/design/decisions.md`](docs/design/decisions.md) would
  change.

## Testing your changes

Run commands from the repository root, starting with the row closest to your
change:

| Change                           | Recommended checks                                                                                                                                       |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Documentation                    | `npm run format:check`, preview the changed pages, and check links                                                                                       |
| Core engine                      | `npm run typecheck`, `npm test -- tests/engine`                                                                                                          |
| Parser or resolver               | `npm test -- tests/markdown tests/knowledge tests/resolver tests/unicode`                                                                                |
| Graph algorithms                 | `npm test -- tests/graph tests/engine`                                                                                                                   |
| Desktop UI                       | `npm test -- tools/graph-viewer/tests`, then `npm run dev` and check keyboard and pointer interactions                                                   |
| Electron or file operations      | `npm test -- tests/rename tests/engine tools/graph-viewer/tests`, `npm run build`, then `npm run test:e2e:electron`                                      |
| Packaging on Apple Silicon macOS | `npm run package:desktop`, then `./tools/release/verify-macos-app.sh`                                                                                    |
| npm package or `package.json`    | `npm pack`, then `tools/release/verify-package.mjs` and `tools/release/consumer-smoke.mjs` on the tarball                                                |
| Linux packaging                  | CI `linux-desktop` job (`.deb` build, install and smoke on amd64 and arm64); see [desktop distribution](docs/desktop-packaging.md#linux-from-v020-beta0) |

Use unit tests for specific inputs and property tests for invariants such as an
incremental update matching a fresh build. For hard-to-reproduce input bugs, run
`npm run test:fuzz` and record the seed. Run `npm run test:e2e:electron` when a
change crosses the renderer, preload, and main process. To check whether tests
catch a subtle algorithm change, run a targeted mutation check such as
`npm run test:mutation -- --mutate src/graph/graph-analysis.ts`. Fuzzing and
mutation testing are optional; see the [testing strategy](docs/testing/strategy.md).

[CI](.github/workflows/ci.yml) runs type checks and the full test suite on macOS
and Linux. The macOS job also checks formatting, builds, runs Electron E2E,
packages the app, and verifies its signature and launch. The `library-linux`
job compiles the library and CLI and runs the CLI against `examples/notes`. The
`package` job verifies the npm tarball and a clean consumer install on Node.js
22.12.0, 22 and 24. The `linux-desktop` job builds, inspects, installs and
starts the `.deb` on amd64 and arm64 runners and in Ubuntu 22.04, Ubuntu 24.04
and Debian 12 containers, and runs the CLI against it. See the
[testing strategy](docs/testing/strategy.md#ci-verification).

## Regenerating documentation screenshots

The desktop screenshots in [`docs/assets/`](docs/assets/) (`desktop-*.png`) are
produced by [`tools/screenshots/`](tools/screenshots/) from the
[atlas](examples/atlas/) example vault. Regenerate them after a visible UI
change:

```sh
npm ci
npm run screenshots
```

The script runs `build:desktop`, then starts the built app twice in Electron:
once at the welcome screen and once with a temporary copy of `examples/atlas`
named `atlas`. Each run uses a new temporary profile (`--user-data-dir`) and a
temporary documents folder, both deleted afterwards, so your own profile,
recent vaults and notes are never used. The script sets the window content to
1280×800 at device scale 2, seeds the saved 2D and 3D layouts of that profile
with topic groups, captures only the app window with
`webContents.capturePage()`, and writes 1600×1000 PNG files with the existing
names into `docs/assets/`. Repeated runs should produce identical files on the
same machine; this was verified on one Mac, and 3D output may differ across
GPUs.

Options (after `--`): `--out <dir>` writes to another folder, for example to
compare with the committed images, and `--only desktop-editor,desktop-welcome`
regenerates selected images. To skip the build, run
`node tools/screenshots/run.cjs` after `npm run build:desktop`.

Platform notes:

- Use macOS; the committed images come from macOS. The 3D image needs WebGL 2:
  when the app reports it unavailable, the script stops with the reason. Menu
  wording is platform-specific (for example "Reveal in Finder").
- The display must fit a 1280×800 window; the script stops if the window
  content ends up smaller. A graphical session is required.
- The script does not reduce the PNG palette, so regenerated files are about
  three times larger than the committed ones (about 2.2 MB instead of 0.7 MB
  for all seven). Optimizing them with a local tool is optional; no image tool
  is a project dependency.

Before committing, open every changed image and check that it shows only the
app window with the atlas vault, no personal names, paths or other notes, and
that it still matches the captions in the README and the guides. If the UI
changed in a way the script no longer reaches (for example a renamed button),
update `tools/screenshots/capture.cjs` in the same pull request.

## Opening a pull request

Use the [PR template](.github/pull_request_template.md). Focus each pull request
on one change, link the related issue if applicable, and describe the behavior
before and after. Include a regression test for bug fixes and update affected
guides or reference docs. For visible UI changes, attach screenshots captured on
a public example vault. Check off only the commands you ran and note any
platform-specific checks you could not run.
