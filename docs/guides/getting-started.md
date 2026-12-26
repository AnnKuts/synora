# Getting started

A vault is a folder of Markdown files. synora has four parts:

- the **synora desktop app** to read, edit and explore notes (macOS; Linux `.deb`
  from v0.2.0-beta.0);
- the **`synora` CLI** to analyse a vault from the terminal and start the
  desktop app;
- the **TypeScript API** (`SynoraEngine`) to build your own tools;
- the **core engine** behind all three: the Markdown parser, link resolver and
  graph.

The CLI, the API and the engine come in one npm package. The desktop app is a
separate download from [GitHub Releases](https://github.com/AnnKuts/synora/releases).

## Supported platforms

| Part                             | Platform                                                    | Status                                                                                             |
| -------------------------------- | ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Desktop app, macOS               | Apple Silicon (`arm64`)                                     | v0.1.0 and v0.1.1-beta published; v0.2.0-beta.0 planned                                            |
| Desktop app, Linux               | `.deb` for amd64 and arm64, Debian and Ubuntu               | Planned for v0.2.0-beta.0; not published yet                                                       |
| npm package (CLI, API, engine)   | Node.js 22.12 or newer on macOS or Linux                    | Planned for v0.2.0-beta.0; not published yet. Until then, [build from source](#build-from-source). |
| Build from source, `npm run dev` | macOS or Linux, Node.js 22.12 or newer, a graphical session | Available on `dev`                                                                                 |

Tested for v0.2.0-beta.0:

- macOS on Apple Silicon, in CI and by hand.
- The Linux `.deb` on Ubuntu 22.04, Ubuntu 24.04 and Debian 12, for amd64 and
  arm64, in CI (install, start with the sandbox on, removal), and on Ubuntu
  26.04 arm64 with GNOME by hand.

Other Linux distributions and desktops may work but are not tested. There is no
AppImage, Windows build or Intel Mac build.

## Install the desktop app

### macOS (Apple Silicon)

1. Download the DMG from
   [GitHub Releases](https://github.com/AnnKuts/synora/releases). The latest
   published build is
   [v0.1.1-beta](https://github.com/AnnKuts/synora/releases/tag/v0.1.1-beta);
   v0.2.0-beta.0 is not published yet.
2. Open the DMG in Finder and drag **synora** into **Applications**.
3. Open **synora** from Applications.

The app is ad-hoc signed and not notarized by Apple, so Gatekeeper may block
the first launch. After attempting to open the app, go to **System Settings →
Privacy & Security → Open Anyway** if you trust the download. See
[desktop distribution](../desktop-packaging.md) for signing details.

The `synora` CLI from v0.2.0-beta.0 cannot start v0.1.x apps. Replace an old
app with v0.2.0-beta.0 once it is published (quit the old app first).

### Linux (Debian and Ubuntu, from v0.2.0-beta.0)

Download `synora-desktop_<version>_amd64.deb` or
`synora-desktop_<version>_arm64.deb` from the release, then install and start
it:

```sh
sudo apt install ./synora-desktop_0.2.0-beta.0_amd64.deb
synora-desktop
```

The package installs the app in `/opt/synora`, the command `synora-desktop`,
the menu entry **synora** and, on Ubuntu 24.04 and later, an AppArmor profile
that lets the Chromium sandbox run. The command is `synora-desktop`, so it never
hides the `synora` CLI. Remove it with `sudo apt remove synora-desktop`.

### From the CLI

Once the CLI is installed, `synora open` and `synora visualize` start the app.
If it is missing, the CLI can download and verify the installer for you and
tells you how to finish the installation; see
[Downloading the desktop app](../reference/cli.md#downloading-the-desktop-app).

Choose **Open existing vault** to work with your notes or **Create new vault**
to start in an empty folder.

![synora welcome screen with buttons to open or create a vault](../assets/desktop-welcome.png)

## Install the CLI and API from npm (from v0.2.0-beta.0)

The npm package is planned for v0.2.0-beta.0 and not published yet. It will
be published as `synora@beta` after the v0.2.0-beta.0 desktop prerelease is on
GitHub Releases. Once it is:

```sh
npm install -g synora@beta      # the synora command
npx synora@beta --help          # or run it without a global install
npm install synora@beta         # the TypeScript API in your project
```

The package depends only on `yaml` and never installs the desktop app. Then
check a vault and open it:

```sh
synora problems "$HOME/Documents/My Notes"
synora visualize "$HOME/Documents/My Notes"
```

## Build from source

Clone the repository and build the library, the CLI (`dist/`) and the desktop
viewer (`dist/viewer/`) with Node.js 22.12 or newer:

```sh
git clone --branch dev https://github.com/AnnKuts/synora.git
cd synora
npm ci
npm run build
```

Run the CLI with `node dist/cli.js`, or run `npm link` once in the repository
root to get a `synora` command that points to your checkout. Check it with
`synora --help`. In a built checkout, `synora open` starts the desktop app from
the checkout and waits until you close it; Electron may download its runtime on
first launch. See the [CLI reference](../reference/cli.md#setup).

To check your own vault, replace the path below with its location. A dot means
the current directory.

```sh
synora build "$HOME/Documents/My Notes"
cd "$HOME/Documents/My Notes"
synora problems .
```

### Example vaults

The examples live in the [repository](../../examples). The installers and the
npm package don't include them. If you only use the desktop app, download and
extract the source ZIP for `dev`; you can skip the build. Choose **Open
existing vault** and select a folder below. Work on a copy to keep the original
notes intact.

#### Find two kinds of broken links

Open [notes](../../examples/notes) (7 notes) and select `Index.md`.
The quicksort link has two possible targets, `Sorting.md` and `CS/Sorting.md`.
The link to `Missing Note` has none. The file `Missing note.md` differs in case.

Run the following examples from the repository root.

```sh
synora problems ./examples/notes
synora path ./examples/notes Graph.md Index.md
synora open ./examples/notes
```

The path passes through `CS/Algorithms.md`.

#### Explore a larger graph

Open [cs-vault](../../examples/cs-vault) (50 notes) and select
`Computer Science Map.md`. Follow `BFS` to `Breadth-First Search` through
its alias, then follow `Queue`. Switch to **Graph** and use **Fit** to see
where those notes sit in the vault. Compare the connected groups with the CLI output.

```sh
synora build ./examples/cs-vault
synora components ./examples/cs-vault
synora visualize ./examples/cs-vault
```

See the [CLI reference](../reference/cli.md) and [desktop guide](desktop.md)
for more commands and controls.

## Use the TypeScript API

After `npm install synora@beta` (from v0.2.0-beta.0), or in a built checkout:

<!-- doc-example -->

```ts
import { SynoraEngine } from 'synora';

const engine = new SynoraEngine();
await engine.build('./examples/notes');

console.log(engine.getNotes());
console.log(engine.getEdges());
console.log(engine.getProblemLinks());
console.log(engine.findShortestPath('Graph.md', 'Index.md'));
```

The npm package doesn't include the example vaults, so outside a checkout
replace `./examples/notes` with the path to your own vault. In a checkout, run
`node examples/quick-start.mjs` after building. See the
[TypeScript API reference](../reference/api.md) for all methods, types, error
contracts and the stability policy.
