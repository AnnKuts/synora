# Getting started

A vault is a folder of Markdown files. Install the desktop app to read and edit
notes, or build from source to use the CLI and TypeScript library.

## Supported platforms and requirements

| Component                                       | Platform / Runtime                  | Notes                                                                   |
| ----------------------------------------------- | ----------------------------------- | ----------------------------------------------------------------------- |
| Packaged desktop app                            | macOS (Apple Silicon `arm64`)       | Standalone `.app` / `.dmg` / `.zip`; no Node.js or repository required. |
| Development build & `synora open` / `visualize` | macOS or Linux, Node.js `>=22.12.0` | Use a graphical session for Electron.                                   |
| Compiled library & CLI (`dist/`)                | macOS or Linux, Node.js `>=20`      | Declared in `engines.node`.                                             |

## Option 1: Install the macOS desktop app

1. For conflict handling and file recovery, download the DMG from the
   [v0.1.1-beta release](https://github.com/AnnKuts/synora/releases/tag/v0.1.1-beta).
2. Open the DMG in Finder and drag **synora** into **Applications**.
3. Open **synora** from Applications.

Because the beta build is ad-hoc signed and not notarized by Apple, Gatekeeper
may block the first launch. After attempting to open the app, go to **System
Settings -> Privacy & Security -> Open Anyway** if you trust the download. See
[macOS desktop distribution](../desktop-packaging.md) for signing details and
verification steps.

Choose **Open existing vault** to work with your notes or **Create new vault**
to start in an empty folder. The [example vaults](#example-vaults) work with
the installed app once you have a local copy.

![Synora welcome screen with buttons to open or create a vault](../assets/desktop-welcome.png)

## Option 2: Build from source and run the CLI

Clone the repository and build both the library (`dist/`) and the desktop viewer
(`dist/viewer/`):

```sh
git clone --branch dev https://github.com/AnnKuts/synora.git
cd synora
npm ci
npm run build
```

Run `npm link` once from the repository root to make the local `synora`
command available from any directory. Check the link with `synora --help`.
The [CLI reference](../reference/cli.md#setup) also explains how to run
without a global link.

To check your own vault, replace the path below with its location.
A dot means the current directory.

```sh
synora build "$HOME/Documents/My Notes"
cd "$HOME/Documents/My Notes"
synora problems .
```

Run `synora open` for the welcome screen or `synora open .` to open the
current folder. Electron may download its runtime on first launch.

### Example vaults

The examples live in the [repository](../../examples). The macOS installer
doesn't include them. If you only use the desktop app, download and extract
the source ZIP for `dev`. You can skip the build. Choose **Open existing vault**
and select a folder below. Work on a copy to keep the original notes intact.

#### Find two kinds of broken links

Open [notes](../../examples/notes) (7 notes) and select `Index.md`.
The quicksort link has two possible targets, `Sorting.md` and `CS/Sorting.md`.
The link to `Missing Note` has none. The file `Missing note.md` differs in case.

Run the following examples from the repository root after linking the CLI.

```sh
synora open ./examples/notes
synora problems ./examples/notes
synora path ./examples/notes Graph.md Index.md
```

Close the app to return to the terminal. The path passes through `CS/Algorithms.md`.

#### Explore a larger graph

Open [cs-vault](../../examples/cs-vault) (50 notes) and select
`Computer Science Map.md`. Follow `BFS` to `Breadth-First Search` through
its alias, then follow `Queue`. Switch to **Graph** and use **Fit** to see
where those notes sit in the vault. Compare the connected groups with the CLI output.

```sh
synora open ./examples/cs-vault
synora build ./examples/cs-vault
synora components ./examples/cs-vault
```

See the [CLI reference](../reference/cli.md) and [desktop guide](desktop.md)
for more commands and controls.

## Option 3: Use the TypeScript library

The package is not published to the npm registry yet. You can import it from a
local build. After running `npm link` in the checkout, run `npm link synora`
in another project to use the library there.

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
