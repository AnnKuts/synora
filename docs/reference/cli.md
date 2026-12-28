# CLI reference

The `synora` command analyses a vault from the terminal and starts the synora
desktop app. The analysis commands use only the core engine; they never start
the desktop app and make no network request.

## Setup

### From npm

Install the `synora` package with Node.js 22.12 or newer:

```sh
npm install -g synora
synora --help
```

or run it without a global install:

```sh
npx synora problems "$HOME/Documents/My Notes"
```

To get the newest beta explicitly, use `synora@beta`, for example
`npm install -g synora@beta`.

The package contains the CLI, the [TypeScript API](api.md) and the core engine.
It does not contain the desktop app; see
[Launching the desktop app](#launching-the-desktop-app).

### From a repository checkout

[Build synora from source](../guides/getting-started.md#build-from-source),
then run `node dist/cli.js` from the repository root, for example
`node dist/cli.js problems ./examples/notes`. To get a global `synora` command
that points to your checkout, run `npm link` once in the repository root and
keep the checkout in place. If your shell can't find `synora`, check that npm's
global bin directory is on your `PATH`.

## Usage

```text
synora <command> <directory> [arguments]
synora open [directory]
synora --help
```

## Commands

| Command                               | Output / behavior                                                                                    |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `synora build <directory>`            | Prints counts of notes, edges, links, problem links, and diagnostics.                                |
| `synora notes <directory>`            | Lists every note with its `title`, `aliases`, and `tags`.                                            |
| `synora edges <directory>`            | Lists all directed edges (`from -> to`).                                                             |
| `synora links <directory>`            | Lists every wiki-link occurrence with its status (`resolved`, `unresolved`, `ambiguous`).            |
| `synora problems <directory>`         | Lists only `unresolved` and `ambiguous` links, with candidates for ambiguous links.                  |
| `synora path <directory> <from> <to>` | Prints the shortest directed path between two `NoteId`s.                                             |
| `synora isolated <directory>`         | Lists notes with no incoming or outgoing edges.                                                      |
| `synora components <directory>`       | Lists weakly connected components.                                                                   |
| `synora cycles <directory>`           | Prints one directed cycle if present, or `No cycle found.`.                                          |
| `synora visualize <directory>`        | Opens `<directory>` in the desktop app in Graph View.                                                |
| `synora open [directory]`             | Opens `<directory>` in the desktop app (also `open --dir <directory>`), or the app's welcome screen. |
| `synora -h`, `synora --help`          | Prints usage help.                                                                                   |

Note arguments (`<from>`, `<to>`) are `NoteId`s relative to `<directory>`,
including `.md` (for example, `CS/Algorithms.md`). Quote paths that contain
spaces.

## Examples

### Outside the repository

Pass an absolute path from any directory, or use `.` inside the vault.

```sh
synora problems "$HOME/Documents/My Notes"
cd "$HOME/Documents/My Notes"
synora problems .
synora visualize .
```

### From the repository root

These commands use [examples/notes](../../examples/notes).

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

$ synora path ./examples/notes Index.md Sorting.md
No path from Index.md to Sorting.md.

$ synora cycles ./examples/notes
Cycle: CS/Algorithms.md -> Index.md -> CS/Algorithms.md
```

## Launching the desktop app

`synora open` and `synora visualize` resolve the directory to an absolute path
and check that it exists before they look for the app. The path reaches the app
unchanged (spaces and Unicode spelling are kept).

- `synora open` shows the welcome screen. If the app is already running, it
  brings the window to the front.
- `synora open <directory>` opens the vault in the layout you used last.
- `synora visualize <directory>` opens the vault in Graph View for this launch
  only; your saved layout is not changed.

The desktop app is a separate download (see
[Getting started](../guides/getting-started.md)). The CLI uses the first match
of:

1. `SYNORA_DESKTOP_PATH`: an app bundle, a directory with the app's layout, or
   an executable. When it is set, nothing else is tried.
2. A built repository checkout (`dist/viewer/electron/main.cjs` next to the
   CLI). The CLI then starts Electron from the checkout (see
   [Development checkout](#development-checkout)).
3. An installed app: on macOS `/Applications/synora.app`, then
   `~/Applications/synora.app`; on Linux `/opt/synora/synora-desktop` (the
   `.deb` package). The first compatible app wins, so an old app in
   `/Applications` does not hide a compatible one in `~/Applications`.

The CLI never starts an app to check it. It reads the app's launch protocol
number from `Info.plist` (macOS) or `resources/launch-protocol.json` (Linux).
This CLI needs protocol 1. Desktop apps from v0.1.x have no protocol number and
are reported as too old; the CLI never moves, changes or removes an installed
app. An executable named in `SYNORA_DESKTOP_PATH` is started without this
check.

### Installed app

The CLI starts the installed app in the background and returns once the app has
started or has passed the request to an already running synora window. It waits
up to 1.5 seconds for an early failure:

- If the app is still running, or a running window took the request, the exit
  code is `0`. Exit `0` does not mean the folder was opened: the app may ask
  about unsaved changes and reports problems in its own window.
- If the app cannot be started or exits early with an error or a signal, the
  CLI prints `Cannot start synora desktop: …` with the reason and exits with
  `1`. On macOS it adds a hint to open the app once from Finder, because
  Gatekeeper may stop an app that was never opened. On Linux it suggests
  running `/opt/synora/synora-desktop` in a terminal to see the error.

When the app is already running, it brings its window to the front and opens
the requested folder after its usual unsaved-changes prompt. A request for the
vault that is already open only switches the view and keeps unsaved edits.

### Development checkout

In a built checkout the CLI starts Electron as a child process and waits until
the window closes. It exits with the app's exit code (`0` after a normal
close), or `128 + signal` when the app is stopped by a signal (`130` for
`SIGINT`). If `dist/viewer/` or the `electron` package is missing, or the
Electron binary cannot be downloaded, it prints an actionable message and exits
with `1`. Unpackaged runs use their own profile (`synora-dev`), so they never
pass requests to an installed app.

### No compatible app

If no compatible app is found, the platform has no desktop build, or the app is
too old, the CLI prints one block on stderr and exits with `69`. It makes no
network request. Example on Linux:

```text
Error: synora desktop is not available: no installed app was found (searched: /opt/synora)
Install synora desktop 0.2.0-beta from the release page below, or set SYNORA_DESKTOP_PATH to a synora desktop app or executable.
  CLI version:  0.2.0-beta
  Platform:     linux-x64
  Release:      https://github.com/AnnKuts/synora/releases/tag/v0.2.0-beta
  All releases: https://github.com/AnnKuts/synora/releases
```

The release link always names the CLI's own version. The CLI knows desktop
builds for `darwin-arm64` (including x64 Node.js under Rosetta), `linux-x64`
and `linux-arm64`; on any other platform the result is "unsupported" unless
`SYNORA_DESKTOP_PATH` is set.

### Downloading the desktop app

In an interactive terminal the CLI can offer the matching installer instead of
the block above. It offers a download only when all of these hold:

- no app was found, or every installed app is too old (an app named in
  `SYNORA_DESKTOP_PATH` gets no offer);
- stdin, stdout and stderr are all terminals;
- `CI` and `SYNORA_NO_DOWNLOAD` are unset (any value, even empty or `0`, turns
  the offer off);
- on Linux, `/etc/os-release` (or `/usr/lib/os-release` when it cannot be
  read) names Debian or Ubuntu (`ID` or `ID_LIKE`) and
  `dpkg` and `apt` are on the `PATH`. Otherwise the CLI explains that only a
  `.deb` is published and exits with `69` without a network request.

The flow:

1. The CLI reads the GitHub release tagged `v<CLI version>` (never "latest")
   and shows the version, platform, file name and size, then asks
   `Download synora desktop? (Y/n)`. Enter, `y` or `yes` accepts; `n`, `no` or
   end of input declines, prints the release page and exits with `69`.
2. It downloads the file for this platform (`synora-<version>-arm64.dmg` on
   macOS, `synora-desktop_<version>_<amd64|arm64>.deb` on Linux) into a private
   temporary folder and shows progress on stderr.
3. It checks the byte count and the SHA-256 digest against the release, and
   against `SHA256SUMS.txt` when the release lists it. A mismatch deletes the
   data and exits with `1`; a release file without a digest stops the CLI
   before anything is downloaded.
4. It saves the verified file in `~/Downloads` under a new name if the name is
   taken (`name (1).dmg`, …); it never overwrites a file.
5. It prints the remaining steps and a command to run again, with the vault as
   an absolute path, then exits with `0`. It never installs the app:
   - macOS: the disk image is opened; drag synora to Applications, eject the
     image, then run the command again.
   - Linux: nothing is opened; run the printed `sudo apt install <path>` (quoted
     when needed),
     then the command again. The CLI never runs `sudo`, `apt` or `dpkg`.

Downloads go only over HTTPS to `api.github.com`, `github.com`,
`release-assets.githubusercontent.com` and `objects.githubusercontent.com`.
`Ctrl+C` during the prompt or the download stops it, removes the temporary
folder and exits with `130`. A missing release (`404`) or a release without a
file for this platform exits with `69`; rate limits, network errors and full or
unwritable disks exit with `1`.

Example on Ubuntu (abbreviated; the size and progress lines are omitted):

```text
$ synora visualize 'My Notes'
synora desktop is not available: no installed app was found (searched: /opt/synora)
A matching synora desktop is available from the official GitHub release:
  Version:   0.2.0-beta
  Platform:  linux x64
  File:      synora-desktop_0.2.0-beta_amd64.deb
  Release:   https://github.com/AnnKuts/synora/releases/tag/v0.2.0-beta
Download synora desktop? (Y/n) y
Downloaded and verified: /home/user/Downloads/synora-desktop_0.2.0-beta_amd64.deb
synora desktop is not installed yet; to finish:
  1. Install the package: sudo apt install /home/user/Downloads/synora-desktop_0.2.0-beta_amd64.deb
  2. Run again: synora visualize '/home/user/My Notes'
```

## Environment variables

| Variable              | Effect                                                                                    |
| --------------------- | ----------------------------------------------------------------------------------------- |
| `SYNORA_DESKTOP_PATH` | App bundle, app directory or executable to start; skips the search.                       |
| `SYNORA_NO_DOWNLOAD`  | When set to any value, the CLI never offers a download.                                   |
| `GITHUB_TOKEN`        | Optional; sent only to `api.github.com` to raise the GitHub API rate limit for downloads. |
| `CI`                  | When set to any value, the CLI never prompts or downloads.                                |

## Exit codes

| Code  | Meaning                                                                                                      |
| ----- | ------------------------------------------------------------------------------------------------------------ |
| `0`   | Success (including `--help`); for `open` and `visualize`, the app was started or received the request.       |
| `1`   | Unreadable or missing directory, unknown `NoteId`, missing Unicode data, launch failure, or failed download. |
| `2`   | Invalid command, missing required argument, or unexpected arguments.                                         |
| `69`  | Desktop app not available: missing, too old, unsupported platform, download declined or not offered.         |
| `130` | Interrupted with `Ctrl+C` during a download, or the development app stopped by `SIGINT`.                     |

When the consumer of standard output stops reading early, as in
`synora notes <directory> | head -5`, the CLI stops writing and finishes with
the status of the command, `0` on success, without an error message. Node.js
ignores `SIGPIPE`, so the CLI cannot be terminated by the signal the way C tools
are (status `141` in a shell); `0` keeps `set -o pipefail` scripts that only
read the first lines working. Only `EPIPE` on standard output, or `ENOTCONN`
when standard output is a socket whose reader has closed (as with a Node.js
`spawn` pipe on macOS), is treated this way: other write errors on standard output (such as `EIO` or `ENOSPC`) and any
error on standard error are still reported with the error details and exit with
`1`, and directory, note and usage errors keep their messages and exit codes.

## Limitations

- Every graph command rebuilds the graph from `<directory>` from scratch;
  nothing is cached between runs and incremental `update()` is not exposed via
  the CLI.
- Output is plain text only (no JSON output flag).
- By default, the CLI scans all directories inside `<directory>`, including
  hidden folders.
- There is no `--yes` flag and no separate command to install the desktop app.
