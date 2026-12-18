# CLI reference

## Setup

[Build Synora from source](../guides/getting-started.md#option-2-build-from-source-and-run-the-cli),
then run these commands in the repository root.

```sh
npm link
synora --help
```

`npm link` creates a global command that points to your local build. Run it
once and keep the checkout in place. If your shell can't find `synora`, check
that npm's global bin directory is on your `PATH`. Synora isn't published on npm.

To skip the global link, replace `synora` with `node dist/cli.js` from the
repository root. For example, run `node dist/cli.js problems ./examples/notes`.

## Usage

```text
synora <command> <directory> [arguments]
synora open [directory]
synora --help
```

## Commands

| Command                               | Output / behavior                                                                                                                  |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `synora build <directory>`            | Prints counts of notes, edges, links, problem links, and diagnostics.                                                              |
| `synora notes <directory>`            | Lists every note with its `title`, `aliases`, and `tags`.                                                                          |
| `synora edges <directory>`            | Lists all directed edges (`from -> to`).                                                                                           |
| `synora links <directory>`            | Lists every wiki-link occurrence with its status (`resolved`, `unresolved`, `ambiguous`).                                          |
| `synora problems <directory>`         | Lists only `unresolved` and `ambiguous` links, with candidates for ambiguous links.                                                |
| `synora path <directory> <from> <to>` | Prints the shortest directed path between two `NoteId`s.                                                                           |
| `synora isolated <directory>`         | Lists notes with no incoming or outgoing edges.                                                                                    |
| `synora components <directory>`       | Lists weakly connected components.                                                                                                 |
| `synora cycles <directory>`           | Prints one directed cycle if present, or `No cycle found.`.                                                                        |
| `synora visualize <directory>`        | Opens `<directory>` in the Electron desktop app.                                                                                   |
| `synora open [directory]`             | Opens the Electron desktop app on the welcome screen, or directly on `[directory]` (also accepts `synora open --dir <directory>`). |
| `synora -h`, `synora --help`          | Prints usage help.                                                                                                                 |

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
synora open .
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

## Launching the desktop app from the CLI

`synora visualize <directory>` and `synora open [directory]` validate the
directory first, launch Electron as a child process, and wait until the window
closes.

- Closing the window exits with code `0`.
- `Ctrl+C` closes the window and exits with code `130` (`128 + signal`).
- Missing `dist/viewer/`, missing `electron` package, or a failed Electron
  binary download prints an actionable message and exits with code `1`.

## Exit codes

| Code | Meaning                                                                              |
| ---- | ------------------------------------------------------------------------------------ |
| `0`  | Success (including `--help`).                                                        |
| `1`  | Unreadable or missing directory, unknown `NoteId`, or desktop viewer launch failure. |
| `2`  | Invalid command, missing required argument, or unexpected arguments.                 |

## Limitations

- Every graph command rebuilds the graph from `<directory>` from scratch;
  nothing is cached between runs and incremental `update()` is not exposed via
  the CLI.
- Output is plain text only (no JSON output flag).
- By default, the CLI scans all directories inside `<directory>`, including
  hidden folders.
