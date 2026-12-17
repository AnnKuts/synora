# Getting started

Synora can be used in three ways: as a standalone macOS desktop app, as a CLI,
or as a TypeScript library.

## Supported platforms and requirements

| Surface                                         | Platform / Runtime                  | Notes                                                                   |
| ----------------------------------------------- | ----------------------------------- | ----------------------------------------------------------------------- |
| Packaged desktop app                            | macOS (Apple Silicon `arm64`)       | Standalone `.app` / `.dmg` / `.zip`; no Node.js or repository required. |
| Development build & `synora open` / `visualize` | macOS or Linux, Node.js `>=22.12.0` | Required by Electron 45 (`devEngines` in `package.json`).               |
| Compiled library & CLI (`dist/`)                | macOS or Linux, Node.js `>=20`      | Declared in `engines.node`.                                             |

## Option 1: Install the macOS desktop app

1. Download the DMG from the
   [v0.1.1-beta release](https://github.com/AnnKuts/synora/releases/tag/v0.1.1-beta).
2. Open the DMG in Finder and drag **synora** into **Applications**.
3. Open **synora** from Applications.

Because the beta build is ad-hoc signed and not notarized by Apple, Gatekeeper
may block the first launch. After attempting to open the app, go to **System
Settings -> Privacy & Security -> Open Anyway** if you trust the download. See
[macOS desktop distribution](../desktop-packaging.md) for signing details and
verification steps.

## Option 2: Build from source and run the CLI

Clone the repository and build both the library (`dist/`) and the desktop viewer
(`dist/viewer/`):

```sh
git clone git@github.com:AnnKuts/synora.git
cd synora
npm ci
npm run build
```

Run the CLI directly with Node, or link `synora` globally with `npm link`:

```sh
node dist/cli.js build ./examples/notes
node dist/cli.js problems ./examples/notes
node dist/cli.js path ./examples/notes Graph.md Index.md
```

To launch the desktop app from a source checkout:

```sh
npm start                              # welcome screen
npm start -- --dir ./examples/notes    # open the small sample vault
npm start -- --dir ./examples/cs-vault # open the 50-note sample vault
```

Electron 45 downloads its runtime binary on the first launch of `synora open` or
`synora visualize` (network access is required once; subsequent runs work
offline).

See the [CLI reference](../reference/cli.md) for all commands and exit codes,
and the [desktop user guide](desktop.md) for app workflows.

## Option 3: Use the TypeScript library

The package is not published to the npm registry yet. You can import it from a
local build or link it into another project with `npm link synora`.

Run the included example script after building:

```sh
node examples/quick-start.mjs
```

Minimal usage:

```ts
import { SynoraEngine } from 'synora';

const engine = new SynoraEngine();
await engine.build('./examples/notes');

console.log(engine.getNotes());
console.log(engine.getEdges());
console.log(engine.getProblemLinks());
console.log(engine.findShortestPath('Graph.md', 'Index.md'));
```

See the [TypeScript API reference](../reference/api.md) for all methods, types,
and error contracts.
