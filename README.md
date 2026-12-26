<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/AnnKuts/synora/main/assets/brand/logo-horizontal.svg" />
    <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/AnnKuts/synora/main/assets/brand/logo-black.svg" />
    <img src="https://raw.githubusercontent.com/AnnKuts/synora/main/assets/brand/logo-black.svg" alt="synora" width="260" />
  </picture>
</p>

<p align="center">
  Explore the connections between your Markdown notes.
</p>

<p align="center">
  <a href="https://github.com/AnnKuts/synora/releases"><img src="https://img.shields.io/github/v/release/AnnKuts/synora?include_prereleases&sort=semver&label=release&color=blue" alt="Latest GitHub release, including prereleases" /></a>
  <a href="https://github.com/AnnKuts/synora/actions/workflows/ci.yml?query=branch%3Adev"><img src="https://github.com/AnnKuts/synora/actions/workflows/ci.yml/badge.svg?branch=dev&event=push" alt="CI status on the dev branch" /></a>
  <a href="https://github.com/AnnKuts/synora/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT License" /></a>
  <a href="https://nodejs.org/"><img src="https://img.shields.io/badge/node-%3E%3D22.12.0-blue.svg" alt="Node.js 22.12.0 or newer" /></a>
</p>

<p align="center">
  <a href="https://github.com/AnnKuts/synora/blob/main/README.md#installation">Installation</a>
  ·
  <a href="https://github.com/AnnKuts/synora/blob/main/README.md#desktop-app">Desktop</a>
  ·
  <a href="https://github.com/AnnKuts/synora/blob/main/README.md#cli">CLI</a>
  ·
  <a href="https://github.com/AnnKuts/synora/blob/main/README.md#typescript-api">TypeScript API</a>
  ·
  <a href="https://github.com/AnnKuts/synora/blob/main/README.md#documentation">Documentation</a>
</p>

synora reads a folder of Markdown notes and shows how they connect through
`[[wiki-links]]`. It is local-first: your notes stay ordinary Markdown files on
your disk, synora works offline, and you can keep editing the same files in
other editors. Use it as a desktop app, from the command line, or as a
TypeScript library.

![Split view: the Graph Theory note rendered from Markdown with a callout, a table and wiki-links, beside the 2D graph of its incoming and outgoing links](https://raw.githubusercontent.com/AnnKuts/synora/main/docs/assets/desktop-split-view.png)

## What synora includes

- **synora desktop**: read, edit and explore a vault in 2D or 3D. Download it
  from [GitHub Releases](https://github.com/AnnKuts/synora/releases).
- **synora CLI**: find broken links, isolated notes, paths and cycles from the
  terminal, and open a vault in synora desktop.
- **synora API**: build your own tools in TypeScript on `SynoraEngine`.
- **synora core**: the Markdown parser, link resolver and graph behind all
  three.

The CLI, the API and the core are one npm package, `synora`. Installing it
never installs the desktop app.

**Release status.** The latest published release is
[v0.1.1-beta](https://github.com/AnnKuts/synora/releases/tag/v0.1.1-beta)
(desktop app for macOS). The next release, v0.2.0-beta.0, is planned and not
published yet. Its desktop prerelease for macOS and Linux (`.deb`) comes first
on GitHub Releases; the `synora` npm package follows as `synora@beta`, built
from the same verified release.

## Key features

- Read or edit a note next to the graph. Insert links, tables, images, code
  blocks, callouts and more with 18 snippets.
- Preview tables, task lists, callouts, `==highlights==` and images. Single
  line breaks stay visible and `%%comments%%` stay hidden. See the
  [supported syntax](https://github.com/AnnKuts/synora/blob/main/docs/reference/syntax.md#supported-markdown-subset).
- Filter notes by tag, follow backlinks and inspect the links behind an edge.
- Rename a note and update links that point to it across the vault.
- Use the [CLI](https://github.com/AnnKuts/synora/blob/main/docs/reference/cli.md)
  to find broken links, isolated notes and paths between notes, or build your
  own tools with the
  [TypeScript API](https://github.com/AnnKuts/synora/blob/main/docs/reference/api.md).

## Explore the graph

Switch from 2D to 3D to orbit the graph. Select a note to highlight incoming
and outgoing links, then double-click a neighbor to read it in Split view. The
3D view needs WebGL 2; without it synora stays in 2D.

![A 3D view of Graph Theory and its links to computer science topics](https://raw.githubusercontent.com/AnnKuts/synora/main/docs/assets/desktop-graph-3d.png)

The screenshots show `dev` with the atlas example vault; the notes were arranged
into topic groups and the layout was saved. synora draws connections from links
in your notes.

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

See [Getting started](https://github.com/AnnKuts/synora/blob/main/docs/guides/getting-started.md)
for supported and tested platforms.

### Desktop app

**macOS (Apple Silicon).** Download the DMG from
[GitHub Releases](https://github.com/AnnKuts/synora/releases), drag **synora**
to **Applications** and open it. You don't need Node.js. The app is ad-hoc
signed and not notarized by Apple, so Gatekeeper may block the first launch;
see [desktop distribution](https://github.com/AnnKuts/synora/blob/main/docs/desktop-packaging.md).

**Linux (Debian and Ubuntu, amd64 and arm64), from v0.2.0-beta.0.** Download
the `.deb` from the release and install it:

```sh
sudo apt install ./synora-desktop_0.2.0-beta.0_amd64.deb
synora-desktop
```

The Linux build is tested on Ubuntu 22.04, Ubuntu 24.04 and Debian 12; other
distributions are untested. There is no AppImage, Windows or Intel Mac build.

### CLI and TypeScript API from npm (from v0.2.0-beta.0)

With Node.js 22.12 or newer:

```sh
npm install -g synora@beta      # the synora command
npx synora@beta --help          # or run it without installing
npm install synora@beta         # the TypeScript API in your project
```

Open a vault in synora desktop from the terminal:

```sh
synora visualize "$HOME/Documents/My Notes"   # Graph View
synora open "$HOME/Documents/My Notes"        # your last layout
```

If the desktop app is missing or too old, the CLI exits with code `69`. In an
interactive terminal it offers to download the matching installer, verifies it
and saves it in `~/Downloads`; it never installs anything itself. See
[launching the desktop app](https://github.com/AnnKuts/synora/blob/main/docs/reference/cli.md#launching-the-desktop-app).
Desktop apps from v0.1.x cannot be started by this CLI.

### Build from source

Use Node.js 22.12 or newer:

```sh
git clone --branch dev https://github.com/AnnKuts/synora.git
cd synora
npm ci
npm run build
node dist/cli.js build ./examples/notes
```

Run `npm link` once in the checkout to get a `synora` command that points to
your build, and `npm link synora` in another project to use the library from
it. See [Contributing](https://github.com/AnnKuts/synora/blob/main/CONTRIBUTING.md).

## Example vaults

Choose **Open existing vault** and select one of these folders from a checkout
of `dev`. The installers and the npm package omit these examples. Open a copy if
you plan to edit.

- [notes](https://github.com/AnnKuts/synora/tree/main/examples/notes) has 7 notes. Open `Index.md` to see why two files match `Sorting` and why `Missing Note` has no match.
- [cs-vault](https://github.com/AnnKuts/synora/tree/main/examples/cs-vault) has 50 notes. Start at `Computer Science Map.md` and follow links from graph traversal to queues and shortest paths.
- [atlas](https://github.com/AnnKuts/synora/tree/main/examples/atlas) has 43 notes in six topic folders and is the vault in the screenshots. Start at `Start Here.md` or `Graphs/Graph Theory.md`.

From the repository root, inspect the connected groups or open the vault.

```sh
synora components ./examples/cs-vault
synora visualize ./examples/cs-vault
```

## CLI

<!-- doc-example cli -->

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

See the [CLI reference](https://github.com/AnnKuts/synora/blob/main/docs/reference/cli.md)
for commands, environment variables and exit codes.

## TypeScript API

<!-- doc-example -->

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

The API is 0.x: a minor version may change it. See the
[TypeScript API reference](https://github.com/AnnKuts/synora/blob/main/docs/reference/api.md)
for installation, the stability policy, signatures, types and error classes.

## Documentation

See the [documentation index](https://github.com/AnnKuts/synora/blob/main/docs/README.md).

| Area         | Documents                                                                                                                                                                                                                                                                                                                                                   |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Guides       | [Getting started](https://github.com/AnnKuts/synora/blob/main/docs/guides/getting-started.md), [Desktop app guide](https://github.com/AnnKuts/synora/blob/main/docs/guides/desktop.md), [Desktop distribution](https://github.com/AnnKuts/synora/blob/main/docs/desktop-packaging.md)                                                                       |
| Reference    | [TypeScript API](https://github.com/AnnKuts/synora/blob/main/docs/reference/api.md), [CLI](https://github.com/AnnKuts/synora/blob/main/docs/reference/cli.md), [Syntax & link resolution](https://github.com/AnnKuts/synora/blob/main/docs/reference/syntax.md)                                                                                             |
| Architecture | [Architecture & design](https://github.com/AnnKuts/synora/blob/main/docs/design/architecture.md), [Architectural decisions](https://github.com/AnnKuts/synora/blob/main/docs/design/decisions.md), [Graph viewer internals](https://github.com/AnnKuts/synora/blob/main/tools/graph-viewer/README.md)                                                       |
| Product      | [Overview](https://github.com/AnnKuts/synora/blob/main/docs/product/overview.md), [Requirements](https://github.com/AnnKuts/synora/blob/main/docs/product/requirements.md), [Traceability matrix](https://github.com/AnnKuts/synora/blob/main/docs/product/traceability.md), [Roadmap](https://github.com/AnnKuts/synora/blob/main/docs/product/roadmap.md) |
| Testing      | [Testing strategy](https://github.com/AnnKuts/synora/blob/main/docs/testing/strategy.md), [Testing results](https://github.com/AnnKuts/synora/blob/main/docs/testing/results.md)                                                                                                                                                                            |

## Contributing

[Contributing to synora](https://github.com/AnnKuts/synora/blob/main/CONTRIBUTING.md)
covers local setup, source directories, tests and pull requests against `dev`.

## License

Released under the [MIT License](https://github.com/AnnKuts/synora/blob/main/LICENSE). Third-party attributions are listed in [THIRD_PARTY_NOTICES.md](https://github.com/AnnKuts/synora/blob/main/THIRD_PARTY_NOTICES.md).
