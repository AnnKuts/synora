<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/brand/logo-horizontal.svg" />
    <source media="(prefers-color-scheme: light)" srcset="./assets/brand/logo-black.svg" />
    <img src="./assets/brand/logo-black.svg" alt="synora" width="260" />
  </picture>
</p>

<p align="center">
  Explore the connections between your Markdown notes.
</p>

<p align="center">
  <a href="https://github.com/AnnKuts/synora/releases/tag/v0.1.1-beta"><img src="https://img.shields.io/badge/release-v0.1.1--beta-blue.svg" alt="Release v0.1.1-beta" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT License" /></a>
</p>

Open a folder of Markdown files in Synora. Follow `[[wiki-links]]` as you read,
or see how a note connects to the rest of your vault. You can work offline
and keep using your files in other editors.

![Graph Theory open beside the file explorer and its incoming and outgoing links](docs/assets/desktop-split-view.png)

## Key features

- Read or edit a note next to the graph. Insert links, code blocks and callouts with snippets.
- Preview tables, task lists, callouts, `==highlights==` and images. Single line breaks stay visible and `%%comments%%` stay hidden. See the [supported syntax](docs/reference/syntax.md#supported-markdown-subset).
- Filter notes by tag, follow backlinks and inspect the links behind an edge.
- Rename a note and update links that point to it across the vault.
- Use the [CLI](docs/reference/cli.md) to find broken links, isolated notes and paths between notes, or build your own tools with the [TypeScript API](docs/reference/api.md).

## Explore the graph

Switch from 2D to 3D to orbit the graph. Select a note to highlight incoming
and outgoing links, then double-click a neighbor to read it in Split view.

![A 3D view of Graph Theory and its links to computer science topics](docs/assets/desktop-graph-3d.png)

The screenshots show `dev` with an adapted example vault and manually arranged
nodes. Synora draws connections from links in your notes.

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

Download the DMG for [v0.1.0](https://github.com/AnnKuts/synora/releases/tag/v0.1.0)
or [v0.1.1-beta](https://github.com/AnnKuts/synora/releases/tag/v0.1.1-beta).
Drag **synora** to **Applications** and open it. You don't need Node.js.

The beta adds [conflict handling and recovery for interrupted writes](docs/releases/v0.1.1-beta.md).
Duplicating notes and copying them between folders require a build from `dev`.
The CLI and library also run from source.

The beta bundle is ad-hoc signed and not notarized by Apple, so Gatekeeper may block the first launch. See [macOS desktop distribution](docs/desktop-packaging.md) for signing details and installation steps.

### Build from source (CLI, library, and desktop)

Building from source requires Node.js 22.12 or newer. The compiled library and CLI in `dist/` run on Node.js 20+.

```sh
git clone --branch dev https://github.com/AnnKuts/synora.git
cd synora
npm ci
npm run build
```

For the CLI, run `npm link` once from the repository root after building.
This links the local build so you can run `synora` from any directory.
Synora isn't published on npm. Replace the example path with your vault's path.

```sh
synora build "$HOME/Documents/My Notes"
```

Inside the vault, run `synora build .` instead. See the [CLI setup](docs/reference/cli.md#setup)
for usage without a global link.

## Example vaults

Choose **Open existing vault** and select either folder from a checkout of
`dev`. The installers omit these examples. Open a copy if you plan to edit.

- [notes](examples/notes) has 7 notes. Open `Index.md` to see why two files match `Sorting` and why `Missing Note` has no match.
- [cs-vault](examples/cs-vault) has 50 notes. Start at `Computer Science Map.md` and follow links from graph traversal to queues and shortest paths.

From the repository root, inspect the connected groups or open the vault.

```sh
synora components ./examples/cs-vault
synora open ./examples/cs-vault
```

## CLI example

```text
$ synora build ./examples/notes
Notes: 7
Edges: 5
Links: 7
Problem links: 2
Diagnostics: 0

$ synora problems ./examples/notes
[ambiguous] Index.md  [[Sorting#Quicksort|quicksort]]  candidates: CS/Sorting.md, Sorting.md
[unresolved] Index.md  [[Missing Note]]

$ synora path ./examples/notes Graph.md Index.md
Graph.md -> CS/Algorithms.md -> Index.md

$ synora cycles ./examples/notes
Cycle: CS/Algorithms.md -> Index.md -> CS/Algorithms.md
```

See the [CLI reference](docs/reference/cli.md) for commands and exit codes.

## TypeScript API example

Run `node examples/quick-start.mjs` from the built checkout to try the library.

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

See the [TypeScript API reference](docs/reference/api.md) for full signatures, types, and error classes. To use the linked library in another project, run `npm link synora` there.

## Documentation

See [docs/README.md](docs/README.md) for the full documentation index.

| Area         | Documents                                                                                                                                                                   |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Guides       | [Getting started](docs/guides/getting-started.md), [Desktop app guide](docs/guides/desktop.md), [macOS packaging](docs/desktop-packaging.md)                                |
| Reference    | [TypeScript API](docs/reference/api.md), [CLI](docs/reference/cli.md), [Syntax & link resolution](docs/reference/syntax.md)                                                 |
| Architecture | [Architecture & design](docs/design/architecture.md), [Architectural decisions](docs/design/decisions.md), [Graph viewer internals](tools/graph-viewer/README.md)           |
| Product      | [Overview](docs/product/overview.md), [Requirements](docs/product/requirements.md), [Traceability matrix](docs/product/traceability.md), [Roadmap](docs/product/roadmap.md) |
| Testing      | [Testing strategy](docs/testing/strategy.md), [Testing results](docs/testing/results.md)                                                                                    |

## Contributing

[Contributing to Synora](CONTRIBUTING.md) covers local setup, source directories,
tests and pull requests against `dev`.

## License

Released under the [MIT License](LICENSE). Third-party attributions are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
