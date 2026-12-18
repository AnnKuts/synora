# CLI reference

The `synora` CLI is a thin command-line adapter over `SynoraEngine` and the
Electron desktop launcher (`src/cli/cli.ts`, `src/cli/visualize.ts`).

After running `npm run build`, invoke it via `node dist/cli.js` or link it once
with `npm link` to use `synora` from any directory.

## Usage

```text
synora <command> <directory> [arguments]
synora open [directory]
synora --help
```

## Commands

| Command                        | Output / behavior                                                                                                           |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| `build <directory>`            | Prints counts of notes, edges, links, problem links, and diagnostics.                                                       |
| `notes <directory>`            | Lists every note with its `title`, `aliases`, and `tags`.                                                                   |
| `edges <directory>`            | Lists all directed edges (`from -> to`).                                                                                    |
| `links <directory>`            | Lists every wiki-link occurrence with its status (`resolved`, `unresolved`, `ambiguous`).                                   |
| `problems <directory>`         | Lists only `unresolved` and `ambiguous` links, with candidates for ambiguous links.                                         |
| `path <directory> <from> <to>` | Prints the shortest directed path between two `NoteId`s.                                                                    |
| `isolated <directory>`         | Lists notes with no incoming or outgoing edges.                                                                             |
| `components <directory>`       | Lists weakly connected components.                                                                                          |
| `cycles <directory>`           | Prints one directed cycle if present, or `No cycle found.`.                                                                 |
| `visualize <directory>`        | Opens `<directory>` in the Electron desktop app.                                                                            |
| `open [directory]`             | Opens the Electron desktop app on the welcome screen, or directly on `[directory]` (also accepts `open --dir <directory>`). |
| `-h`, `--help`                 | Prints usage help.                                                                                                          |

Note arguments (`<from>`, `<to>`) are `NoteId`s relative to `<directory>`,
including `.md` (for example, `CS/Algorithms.md`). Quote paths that contain
spaces.

## Examples

These commands use [examples/notes](../../examples/notes) from the repository.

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

$ node dist/cli.js path ./examples/notes Index.md Sorting.md
No path from Index.md to Sorting.md.

$ node dist/cli.js cycles ./examples/notes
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
