<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/brand/logo-horizontal.svg" />
    <source media="(prefers-color-scheme: light)" srcset="./assets/brand/logo-black.svg" />
    <img src="./assets/brand/logo-black.svg" alt="synora" width="260" />
  </picture>
</p>

<p align="center">
  Local-first knowledge graph engine, CLI, and macOS desktop app for Markdown notes.
</p>

<p align="center">
  <a href="https://github.com/AnnKuts/synora/releases/tag/v0.1.1-beta"><img src="https://img.shields.io/badge/release-v0.1.1--beta-blue.svg" alt="Release v0.1.1-beta" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT License" /></a>
</p>

Synora scans a folder of Markdown files, parses YAML frontmatter and `[[wiki-links]]`, resolves link targets with Unicode 18.0.0 NFC normalization, and builds a directed knowledge graph. Use it as a standalone macOS (Apple Silicon) desktop app, from the command line, or as a TypeScript library.

## Key features

- Parses a CommonMark 0.31.2 subset (headings, lists, code blocks, block quotes, Obsidian callouts, thematic breaks, setext headings, HTML blocks, and inline HTML) and YAML 1.2 frontmatter (`title`, `aliases`, `tags`) with non-fatal diagnostics.
- Resolves `[[Note]]`, `[[Folder/Note]]`, `[[Note|Label]]`, and `[[Note#Heading]]` by path, filename, `title`, and `aliases` after custom Unicode 18.0.0 NFC normalization, reporting `unresolved` and `ambiguous` links with candidates.
- Queries incoming and outgoing links, degrees, shortest paths (BFS), isolated notes, weakly connected components, directed cycles, strongly connected components (Tarjan), lazy elementary cycle enumeration (Johnson), PageRank, and shared-tag relations.
- Updates the graph incrementally via `update()` by re-parsing only changed files and re-resolving dependent links through reverse indexes.
- Renames notes with `renameNote()`, rewriting resolved wiki-links across the vault with pre-write validation, atomic per-file replacement, and rollback.
- Ships an offline macOS desktop app (Electron) with Notes, Split, and Graph modes, 2D (Cytoscape.js) and 3D (Three.js) views, a note editor with snippets, note duplication and copy/paste, external file watching, edit-conflict handling, and crash-leftover recovery.

## Technology stack

<p align="left">
  <a href="https://www.typescriptlang.org/"><img src="https://cdn.jsdelivr.net/gh/devicons/devicon@latest/icons/typescript/typescript-original.svg" width="45" height="45" alt="TypeScript" /></a>
  &nbsp;
  <a href="https://nodejs.org/"><img src="https://cdn.jsdelivr.net/gh/devicons/devicon@latest/icons/nodejs/nodejs-original.svg" width="45" height="45" alt="Node.js" /></a>
  &nbsp;
  <a href="https://www.electronjs.org/"><img src="https://cdn.jsdelivr.net/gh/devicons/devicon@latest/icons/electron/electron-original.svg" width="45" height="45" alt="Electron" /></a>
  &nbsp;
  <a href="https://react.dev/"><img src="https://cdn.jsdelivr.net/gh/devicons/devicon@latest/icons/react/react-original.svg" width="45" height="45" alt="React" /></a>
  &nbsp;
  <a href="https://threejs.org/"><img src="https://cdn.simpleicons.org/threedotjs/6e7681" width="45" height="45" alt="Three.js" /></a>
  &nbsp;
  <a href="https://js.cytoscape.org/"><img src="https://raw.githubusercontent.com/cytoscape/cytoscape.js/unstable/documentation/img/cytoscape-logo.svg" width="45" height="45" alt="Cytoscape.js" /></a>
  &nbsp;
  <a href="https://vite.dev/"><img src="https://cdn.jsdelivr.net/gh/devicons/devicon@latest/icons/vitejs/vitejs-original.svg" width="45" height="45" alt="Vite" /></a>
  &nbsp;
  <a href="https://vitest.dev/"><img src="https://cdn.jsdelivr.net/gh/devicons/devicon@latest/icons/vitest/vitest-original.svg" width="45" height="45" alt="Vitest" /></a>
  &nbsp;
  <a href="https://stryker-mutator.io/"><img src="https://raw.githubusercontent.com/stryker-mutator/stryker-mutator.github.io/master/static/images/stryker.svg" width="45" height="45" alt="Stryker Mutator" /></a>
  &nbsp;
  <a href="https://github.com/features/actions"><img src="https://cdn.jsdelivr.net/gh/devicons/devicon@latest/icons/githubactions/githubactions-original.svg" width="45" height="45" alt="GitHub Actions" /></a>
</p>

## Installation

### macOS desktop app (Apple Silicon)

Download the DMG from the [v0.1.1-beta release](https://github.com/AnnKuts/synora/releases/tag/v0.1.1-beta), drag **synora** to **Applications**, and open it. No Node.js installation or source checkout is needed.

The beta bundle is ad-hoc signed and not notarized by Apple, so Gatekeeper may block the first launch. See [macOS desktop distribution](docs/desktop-packaging.md) for signing details and installation steps.

### Build from source (CLI, library, and desktop)

Building from source requires Node.js 22.12 or newer. The compiled library and CLI in `dist/` run on Node.js 20+.

```sh
git clone git@github.com:AnnKuts/synora.git
cd synora
npm ci
npm run build
```

Optional: run `npm link` to make the `synora` command available globally.

## Quick start

Launch the desktop app on one of the bundled sample vaults:

```sh
npm start -- --dir ./examples/notes      # 7-note sample vault
npm start -- --dir ./examples/cs-vault   # 50-note computer science vault
```

Or run the bundled library example:

```sh
node examples/quick-start.mjs
```

## CLI example

```text
$ node dist/cli.js build ./examples/notes
Notes: 7
Edges: 5
Links: 7
Problem links: 2
Diagnostics: 0

$ node dist/cli.js problems ./examples/notes
[ambiguous] Index.md  [[Sorting#Quicksort|quicksort]]  candidates: CS/Sorting.md, Sorting.md
[unresolved] Index.md  [[Missing Note]]

$ node dist/cli.js path ./examples/notes Graph.md Index.md
Graph.md -> CS/Algorithms.md -> Index.md

$ node dist/cli.js cycles ./examples/notes
Cycle: CS/Algorithms.md -> Index.md -> CS/Algorithms.md
```

See the [CLI reference](docs/reference/cli.md) for all commands (`build`, `notes`, `edges`, `links`, `problems`, `path`, `isolated`, `components`, `cycles`, `visualize`, `open`).

## TypeScript API example

```ts
import { SynoraEngine } from 'synora';

const engine = new SynoraEngine();
await engine.build('./examples/notes');

const notes = engine.getNotes();
const problems = engine.getProblemLinks();
const path = engine.findShortestPath('Graph.md', 'Index.md');
const { ranks } = engine.getPageRank({ damping: 0.85 });

await engine.update({
  added: [],
  modified: ['Index.md'],
  deleted: [],
});
```

See the [TypeScript API reference](docs/reference/api.md) for full signatures, types, and error classes. The package is not published on npm yet; import it from a local build or via `npm link synora`.

## Documentation

See [docs/README.md](docs/README.md) for the full documentation index.

| Area         | Documents                                                                                                                                                                   |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Guides       | [Getting started](docs/guides/getting-started.md), [Desktop app guide](docs/guides/desktop.md), [macOS packaging](docs/desktop-packaging.md)                                |
| Reference    | [TypeScript API](docs/reference/api.md), [CLI](docs/reference/cli.md), [Syntax & link resolution](docs/reference/syntax.md)                                                 |
| Architecture | [Architecture & design](docs/design/architecture.md), [Architectural decisions](docs/design/decisions.md), [Graph viewer internals](tools/graph-viewer/README.md)           |
| Product      | [Overview](docs/product/overview.md), [Requirements](docs/product/requirements.md), [Traceability matrix](docs/product/traceability.md), [Roadmap](docs/product/roadmap.md) |
| Testing      | [Testing strategy](docs/testing/strategy.md), [Testing results](docs/testing/results.md)                                                                                    |

## Development

```sh
npm test                   # unit, integration, property, differential, and type-level tests
npm run test:e2e:electron  # Electron note-management E2E test
npm run typecheck          # TypeScript check across library, viewer, and Electron
npm run format:check       # Prettier formatting check
npm run build              # build dist/ and dist/viewer/
npm run test:coverage      # V8 coverage report
npm run test:fuzz          # 10x property-based fuzz run with a fresh seed
npm run test:mutation      # StrykerJS mutation testing (core + scanner + engine)
npm run package:desktop    # build macOS arm64 .app, .dmg, and .zip
```

## Contributing

Contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request.

## License

Released under the [MIT License](LICENSE). Third-party attributions are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

Synora began as a university software engineering coursework project. The original academic submission and instructor feedback are preserved in the [`coursework`](https://github.com/AnnKuts/synora/tree/coursework) branch.
