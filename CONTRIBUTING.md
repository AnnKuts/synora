# Contributing to Synora

Thank you for your interest in contributing to Synora.

## Development setup

Development requires Node.js `>=22.12.0` (enforced by `devEngines` in
`package.json` for Electron 45). The compiled library and CLI in `dist/` remain
compatible with Node.js `>=20`.

Library, CLI, and unit-test development work on both macOS and Linux. Packaging
the standalone `.app`/`.dmg` (`npm run package:desktop`) and running
`./tools/release/verify-macos-app.sh` require macOS on Apple Silicon.

```sh
git clone git@github.com:AnnKuts/synora.git
cd synora
npm ci
npm run build
npm test
```

## Branching model

- `dev` is the active integration branch for ongoing work. Target pull requests
  at `dev`.
- `main` holds verified releases promoted from `dev`.
- `coursework` is a preserved archive of the original university coursework
  submission and instructor feedback. Do not target PRs at `coursework`.

## Core engineering boundaries

When modifying `src/`, keep the engine self-contained:

- Do not add a third-party Markdown parser to `src/`. `src/markdown/` is a
  custom CommonMark 0.31.2 subset parser (`markdown-it` and `markdown-it-mark`
  stay in the desktop preview layer under `tools/graph-viewer/`).
- Do not call `String.prototype.normalize()` in production code. `src/unicode/`
  implements NFC and NFD directly from vendored UCD 18.0.0 data; built-in
  `.normalize()` is used only in differential tests.
- Do not import Electron or DOM APIs in `src/`. The core engine must remain a
  standalone Node.js/TypeScript library.

## Verification before opening a PR

Run these checks locally before submitting:

```sh
npm run typecheck
npm run format:check
npm test
npm run build
npm run test:e2e:electron  # when changing desktop note management or Electron code
```

When touching parser, resolver, graph, or file-safety logic, also consider
running:

```sh
npm run test:fuzz
```

If you change desktop packaging or Electron main/preload code on macOS, verify
the standalone bundle:

```sh
npm run package:desktop
./tools/release/verify-macos-app.sh
```

Use `npm run format` to apply Prettier formatting.

## Reporting issues and proposing features

- Use the [Bug report](.github/ISSUE_TEMPLATE/bug_report.yml) template for
  defects, including minimal Markdown or vault reproduction steps.
- Use the [Feature request](.github/ISSUE_TEMPLATE/feature_request.yml) template
  for new capabilities or API changes.
