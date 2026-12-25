# Product requirements

These requirements describe the `dev` branch. For differences between the
published desktop builds and `dev`, see [Installation](../../README.md#installation).

## User stories

| ID    | Subsystem | Name                             | Description                                                                                                                                                              |
| ----- | --------- | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| US-01 | Core      | Directory scanning               | As a user, I want to point synora at a directory and collect all `.md` files in it so the engine processes only Markdown notes.                                          |
| US-02 | Core      | Metadata and link extraction     | As a user, I want `title`, `aliases`, `tags` from YAML frontmatter and `[[wiki-links]]` from note text extracted automatically so I do not maintain links manually.      |
| US-03 | Core      | Knowledge graph construction     | As a user, I want a directed graph where notes are vertices and resolved links are edges so I can inspect the structure of my vault.                                     |
| US-04 | Core      | Link resolution                  | As a user, I want wiki-links resolved by path, filename, `title`, and `aliases` so graph edges match my notes.                                                           |
| US-05 | Core      | Problem link reporting           | As a user, I want a list of `unresolved` and `ambiguous` links with their source notes so I can fix broken references.                                                   |
| US-06 | Core      | Incoming and outgoing links      | As a user, I want to query which notes link to a note and which notes it links to so I understand its local context.                                                     |
| US-07 | Core      | Shortest path                    | As a user, I want to find the shortest directed chain of links between two notes so I can discover indirect connections.                                                 |
| US-08 | Core      | Isolated notes                   | As a user, I want to list notes with neither incoming nor outgoing edges so I can find unlinked notes.                                                                   |
| US-09 | Core      | Connected groups                 | As a user, I want to list weakly connected components so I can see separate clusters in the vault.                                                                       |
| US-10 | Core      | Cycle detection                  | As a user, I want to detect directed link cycles so I can inspect circular references.                                                                                   |
| US-11 | Core      | Incremental updates              | As a user, I want to update the graph after adding, editing, or deleting notes without rebuilding the whole vault.                                                       |
| US-12 | Core      | Unicode support                  | As a user, I want canonically equivalent Unicode characters in note names and links to match reliably.                                                                   |
| US-13 | Desktop   | Vault lifecycle                  | As a desktop user, I want to open an existing folder, create a new empty vault, and switch or close vaults safely without losing unsaved edits.                          |
| US-14 | Desktop   | Note and folder management       | As a desktop user, I want to create notes and folders, duplicate or copy/paste notes across folders, rename notes without breaking links, and delete items to Trash.     |
| US-15 | Desktop   | Note reading and editing         | As a desktop user, I want to read formatted Markdown notes, edit raw text with shortcuts and snippets, and save changes reliably.                                        |
| US-16 | Desktop   | Visual graph exploration         | As a desktop user, I want to switch workspace modes, explore the graph in 2D or 3D, filter by tags, inspect node/edge details, and keep my node layout per vault.        |
| US-17 | Desktop   | External sync and recovery       | As a desktop user, I want external file changes reflected automatically, edit conflicts handled without silent overwrites, and interrupted saves or renames recoverable. |
| US-18 | CLI       | Command-line analysis and launch | As a CLI user, I want to inspect vault structure and link problems from the terminal and launch the desktop app on a chosen directory.                                   |
| US-19 | Library   | npm library                      | As a developer, I want to `npm install synora` and import its typed API from ESM, CommonJS or TypeScript without installing anything desktop-related.                    |
| US-20 | CLI       | CLI from npm                     | As a CLI user, I want `npm install -g synora` or `npx synora …` to give me every analysis command without the desktop app.                                               |
| US-21 | CLI       | Desktop launch from the CLI      | As a CLI user, I want `synora open` and `synora visualize` to start my installed desktop app on the right folder and view, or reuse the window that is already running.  |
| US-22 | CLI       | Desktop download                 | As a CLI user without the desktop app, I want a clear explanation and, if I agree, a verified download of the matching installer.                                        |
| US-23 | Desktop   | Linux desktop app                | As a Linux user on Debian or Ubuntu, I want to install the desktop app as a `.deb` and use `synora open` and `synora visualize` the same way as on macOS.                |

## Functional requirements

| ID    | Subsystem | Requirement                                                                 | Related user story | Acceptance criteria |
| ----- | --------- | --------------------------------------------------------------------------- | ------------------ | ------------------- |
| FR-01 | Core      | Directory scanning                                                          | US-01              | AC-01.1 – AC-01.4   |
| FR-02 | Core      | Metadata and link extraction                                                | US-02              | AC-02.1 – AC-02.6   |
| FR-03 | Core      | Knowledge graph construction                                                | US-03              | AC-03.1 – AC-03.8   |
| FR-04 | Core      | Link resolution                                                             | US-04              | AC-04.1 – AC-04.5   |
| FR-05 | Core      | Problem link reporting                                                      | US-05              | AC-05.1 – AC-05.6   |
| FR-06 | Core      | Incoming and outgoing links                                                 | US-06              | AC-06.1 – AC-06.4   |
| FR-07 | Core      | Shortest path                                                               | US-07              | AC-07.1 – AC-07.5   |
| FR-08 | Core      | Isolated notes                                                              | US-08              | AC-08.1 – AC-08.3   |
| FR-09 | Core      | Connected groups                                                            | US-09              | AC-09.1 – AC-09.4   |
| FR-10 | Core      | Cycle detection                                                             | US-10              | AC-10.1 – AC-10.4   |
| FR-11 | Core      | Incremental updates                                                         | US-11              | AC-11.1 – AC-11.8   |
| FR-12 | Core      | Unicode normalization                                                       | US-12              | AC-12.1 – AC-12.6   |
| FR-13 | Desktop   | Vault opening, creation, switching, and service-folder exclusion            | US-13              | AC-13.1 – AC-13.4   |
| FR-14 | Desktop   | Note and folder creation and Explorer navigation                            | US-14              | AC-14.1 – AC-14.5   |
| FR-15 | Desktop   | Note duplication and internal clipboard Copy/Paste                          | US-14              | AC-15.1 – AC-15.5   |
| FR-16 | Desktop   | Deletion to Trash and in-app note renaming                                  | US-14              | AC-16.1 – AC-16.4   |
| FR-17 | Desktop   | Note preview, editing, formatting shortcuts, snippets, and Save flow        | US-15              | AC-17.1 – AC-17.6   |
| FR-18 | Desktop   | Workspace modes, 2D/3D graph views, tag filtering, and persisted layouts    | US-16              | AC-18.1 – AC-18.5   |
| FR-19 | Desktop   | External change synchronization, conflict resolution, and leftover recovery | US-17              | AC-19.1 – AC-19.5   |
| FR-20 | CLI       | CLI graph commands, desktop launcher, and exit codes                        | US-18              | AC-20.1 – AC-20.4   |
| FR-21 | Package   | Package contents and boundaries                                             | US-19              | AC-21.1 – AC-21.6   |
| FR-22 | Package   | Module formats and types                                                    | US-19              | AC-22.1 – AC-22.5   |
| FR-23 | CLI       | CLI installed from npm                                                      | US-20              | AC-23.1 – AC-23.4   |
| FR-24 | CLI       | Desktop discovery                                                           | US-21              | AC-24.1 – AC-24.5   |
| FR-25 | CLI / App | Desktop launch and hand-off                                                 | US-21              | AC-25.1 – AC-25.7   |
| FR-26 | CLI       | Desktop unavailable                                                         | US-21, US-22       | AC-26.1 – AC-26.3   |
| FR-27 | CLI       | Desktop download                                                            | US-22              | AC-27.1 – AC-27.6   |
| FR-28 | Desktop   | Linux `.deb` builds                                                         | US-23              | AC-28.1 – AC-28.3   |
| FR-29 | CLI       | Linux discovery and launch                                                  | US-23              | AC-29.1 – AC-29.3   |
| FR-30 | CLI       | Linux download and install steps                                            | US-23              | AC-30.1 – AC-30.2   |
| FR-31 | CLI       | Rerun command after a download                                              | US-22, US-23       | AC-31.1             |

## Core acceptance criteria (`US-01` – `US-12`)

### US-01. Directory scanning

- **AC-01.1**: Given a directory, synora finds all `.md` files recursively,
  including nested directories. By default (library and CLI), hidden directories
  are included; callers can opt in to skipping specific folder names via
  `excludedDirectories`.
- **AC-01.2**: For each Markdown file, the scanner returns the filename with
  extension, relative path, and UTF-8 content.
- **AC-01.3**: Files with other extensions are ignored.
- **AC-01.4**: An empty directory returns an empty list. A missing or unreadable
  directory rejects with `ScanError`.

### US-02. Metadata and link extraction

- **AC-02.1**: Valid YAML frontmatter populates `title`, `aliases`, and `tags`
  according to the [syntax reference](../reference/syntax.md#frontmatter-and-metadata).
- **AC-02.2**: Wiki-links are extracted according to the
  [wiki-link rules](../reference/syntax.md#wiki-link-syntax).
- **AC-02.3**: Notes without frontmatter or without optional fields parse
  without errors.
- **AC-02.4**: Syntactically invalid YAML frontmatter records a diagnostic and
  does not fail the build. The note remains in the graph, its filename (without
  `.md`) is used as `title`, invalid metadata is ignored, and body wiki-links
  are still extracted.
- **AC-02.5**: The custom Markdown parser recognizes fenced and indented code
  blocks, headings, lists, inline code, and standard Markdown links (plus the
  constructs added in EXT-01, EXT-02, and EXT-07).
- **AC-02.6**: Wiki-links are extracted from paragraphs, headings, and list
  items, and ignored inside code blocks and inline code.

### US-03. Knowledge graph construction

- **AC-03.1**: Each scanned Markdown file becomes a distinct vertex in a
  directed graph.
- **AC-03.2**: A uniquely resolved wiki-link from note A to note B creates a
  directed edge `A -> B`.
- **AC-03.3**: `unresolved` and `ambiguous` links do not create edges.
- **AC-03.4**: Notes with no links remain vertices in the graph.
- **AC-03.5**: Two distinct files remain distinct vertices even if they share
  the same filename or `title`.
- **AC-03.6**: Multiple resolved links from A to B produce a single directed
  edge and do not inflate `inDegree` or `outDegree`.
- **AC-03.7**: A resolved self-link creates a self-loop edge `A -> A`.
- **AC-03.8**: Callers can query all vertices and all directed edges after a
  build.

### US-04. Link resolution

- **AC-04.1**: Targets are resolved by path (if the target contains `/`), or by
  priority order: filename without `.md`, frontmatter `title`, then `aliases`.
- **AC-04.2**: Exactly one candidate produces status `resolved` with that
  target.
- **AC-04.3**: Zero candidates produce status `unresolved`.
- **AC-04.4**: Multiple candidates at the winning tier produce status
  `ambiguous`; the engine never picks one arbitrarily.
- **AC-04.5**: Paths, filenames, `title`, `aliases`, and link targets are
  normalized to NFC before comparison.

### US-05. Problem link reporting

- **AC-05.1**: `getProblemLinks()` returns all `unresolved` and `ambiguous`
  links.
- **AC-05.2**: Each entry includes raw link text, status, and the source note's
  relative path (`NoteId`).
- **AC-05.3**: Each `ambiguous` entry includes all matching candidate `NoteId`s.
- **AC-05.4**: `resolved` links are excluded from `getProblemLinks()`.
- **AC-05.5**: If there are no problem links, an empty list is returned.
- **AC-05.6**: Every occurrence is reported separately, even when repeated in
  the same note.

### US-06. Incoming and outgoing links

- **AC-06.1**: `getOutgoing(noteId)` returns notes linked to by `noteId`.
- **AC-06.2**: `getIncoming(noteId)` returns notes that link to `noteId`.
- **AC-06.3**: `inDegree` equals the count of incoming edges and `outDegree`
  equals the count of outgoing edges.
- **AC-06.4**: Notes without incoming or outgoing edges return empty lists and
  degree `0`.

### US-07. Shortest path

- **AC-07.1**: When a directed path exists from `from` to `to`,
  `findShortestPath(from, to)` returns the sequence of `NoteId`s from `from` to
  `to`.
- **AC-07.2**: When multiple shortest paths exist, one of minimum edge count is
  returned.
- **AC-07.3**: Every adjacent pair in the returned array is a directed edge in
  the graph.
- **AC-07.4**: When `from === to`, `[from]` (length 0 edges) is returned.
- **AC-07.5**: When no directed path exists, `null` is returned.

### US-08. Isolated notes

- **AC-08.1**: A note is isolated if and only if both `inDegree` and `outDegree`
  are `0`.
- **AC-08.2**: `getIsolatedNotes()` returns all isolated notes.
- **AC-08.3**: If every note has at least one incident edge, an empty list is
  returned.

### US-09. Connected groups

- **AC-09.1**: `getWeaklyConnectedComponents()` groups notes ignoring edge
  direction.
- **AC-09.2**: Every vertex belongs to exactly one component.
- **AC-09.3**: An isolated note forms a single-vertex component.
- **AC-09.4**: Each component lists its member `NoteId`s.

### US-10. Cycle detection

- **AC-10.1**: `findCycle()` detects directed cycles.
- **AC-10.2**: If a cycle exists, it returns a closed chain `[a, ..., a]` where
  each step is a directed edge.
- **AC-10.3**: A self-loop is a cycle of length 1 (`[a, a]`).
- **AC-10.4**: If the graph is acyclic, `null` is returned.

### US-11. Incremental updates

- **AC-11.1**: Adding a file inserts its vertex and updates affected links.
- **AC-11.2**: Modifying a file updates its metadata, outgoing links, and edges.
- **AC-11.3**: Deleting a file removes its vertex and incident edges and
  re-evaluates links from other notes that depended on it.
- **AC-11.4**: Changing `title`, `aliases`, or note existence re-resolves
  dependent links, including previously `unresolved` or `ambiguous` links.
- **AC-11.5**: Within one `update()` call, each added or modified file is parsed
  at most once; unchanged files are not re-parsed.
- **AC-11.6**: After `update()`, vertices, edges, metadata, and link statuses
  match a full `build()` of the same directory state.
- **AC-11.7**: Path changes in `update()` are represented as a deletion of the
  old path and addition of the new path (dedicated link-rewriting rename is
  covered by EXT-03).
- **AC-11.8**: Dependent links are located through reverse indexes so local
  edits avoid full graph traversal.

### US-12. Unicode support

- **AC-12.1**: The engine implements NFC and NFD normalization per Unicode
  Standard Annex #15 (Unicode 18.0.0).
- **AC-12.2**: Canonically equivalent strings normalize to identical code point
  sequences.
- **AC-12.3**: Filenames, relative paths, `title`, `aliases`, and link targets
  are normalized to NFC before matching.
- **AC-12.4**: Normalization preserves letter case.
- **AC-12.5**: Distinct notes that collide after NFC normalization at the same
  resolution tier produce an `ambiguous` link and remain separate vertices.
- **AC-12.6**: Original file bytes, filenames, and metadata values are not
  mutated by normalization.

## Core extensions (`EXT-01` – `EXT-07`)

All seven extensions are implemented and tested.

### EXT-01. Block quotes, Obsidian callouts, thematic breaks, and setext headings

- **EXT-01.1**: The Markdown parser recognizes block quotes (`>`) per CommonMark
  0.31.2 §5.1, including nesting, lazy paragraph continuation, and nested code
  or list blocks.
- **EXT-01.2**: A block quote whose first line starts with `[!type]` (with
  optional `+` or `-` fold marker) produces a `callout` node. The rest of that
  line is the callout title, parsed as its own inline content; an inline
  construct opened on the title line never continues into the body, and the
  first paragraph starts on the next line with unchanged block structure.
- **EXT-01.3**: Thematic breaks (`***`, `---`, `___`) and setext headings
  (`===`, `---`) follow CommonMark 0.31.2 §§4.1 and 4.3.
- **EXT-01.4**: Wiki-links are extracted from block quote, callout, and setext
  heading text, and ignored inside code blocks inside quotes or indented lines
  after thematic breaks and setext headings.

### EXT-02. HTML blocks and inline HTML

- **EXT-02.1**: The Markdown parser recognizes all seven CommonMark 0.31.2 §4.6
  HTML block start and end conditions, including inside quotes and list items.
- **EXT-02.2**: The inline parser recognizes raw HTML (tags, comments,
  processing instructions, declarations, CDATA) per CommonMark 0.31.2 §6.6.
- **EXT-02.3**: Wiki-links inside HTML blocks, HTML comments, and tag attributes
  are ignored; text between inline tags (such as `<span>[[Note]]</span>`) is
  still searched.

### EXT-03. Note renaming with wiki-link rewriting

- **EXT-03.1**: `renameNote(from, to)` moves the note file and rewrites every
  `resolved` wiki-link targeting `from`, including repeated links and
  self-links.
- **EXT-03.2**: Only the link target inside `[[...]]` changes; headings, display
  labels, BOM, line endings, and all surrounding bytes remain untouched.
- **EXT-03.3**: The replacement target is chosen using the standard resolution
  rules so each rewritten link resolves uniquely to `to`.
- **EXT-03.4**: Invalid paths, existing destinations, stale files, non-UTF-8
  files, unaddressable destinations, unrepresentable rewrites, or renames that
  would alter the meaning of any other link are rejected with `RenameError`
  before any file is written.
- **EXT-03.5**: After writing, the engine updates incrementally and matches a
  full `build()`.

### EXT-04. Strongly connected components and elementary cycles

- **EXT-04.1**: `getStronglyConnectedComponents()` partitions all vertices into
  strongly connected components (iterative Tarjan).
- **EXT-04.2**: `iterateElementaryCycles()` lazily yields every elementary
  directed cycle once in closed form starting from its smallest `NoteId`
  (iterative Johnson).
- **EXT-04.3**: Both operations handle deep chains without call-stack overflow
  and produce identical results after `update()` and `build()`.

### EXT-05. PageRank

- **EXT-05.1**: `getPageRank(options)` runs power iteration over unique directed
  edges with configurable `damping` (default `0.85`), redistributing dangling
  node rank uniformly across all notes.
- **EXT-05.2**: Iteration stops when the L1 change drops below `tolerance`
  (default `1e-10`) or after `maxIterations` (default `100`), reporting
  `iterations` and `converged`. Ranks sum to `1`.
- **EXT-05.3**: Ranks are invariant under note renaming and identical after
  `update()` and `build()`.

### EXT-06. Shared-tag relations

- **EXT-06.1**: Two distinct notes have a tag relation when they share at least
  `minSharedTags` tags (default `1`), compared as exact strings without case
  folding or Unicode normalization.
- **EXT-06.2**: Each unordered pair appears at most once, ordered by `NoteId`,
  with sorted deduplicated `sharedTags`.
- **EXT-06.3**: The engine exposes `iterateTagRelations()`,
  `getTagRelatedNotes()`, and `getSharedTags()`, rejecting unknown notes with
  `UnknownNoteError` and invalid thresholds with `RangeError`.
- **EXT-06.4**: The tag index updates incrementally on `update()` and
  `renameNote()` and matches a full `build()`.
- **EXT-06.5**: Tag relations are separate from wiki-link edges and do not alter
  `getEdges()`, degrees, isolated notes, paths, components, cycles, or PageRank.
- **EXT-06.6**: The desktop graph viewer displays tag relations only when the
  user enables the optional tag layer, styled as dashed undirected curves, with
  a truncation notice above 3,000 relations.

### EXT-07. Native Markdown syntax tree expansion

Each criterion names the test files that exercise it; the measured results are
in the section «Native Markdown parser verification» of
[testing results](../testing/results.md).

- **EXT-07.1**: The inline parser recognizes images with alt text, link and
  image titles, and hard line breaks per CommonMark 0.31.2, and matches
  `commonmark.js` 0.31.2 on the compared specification examples (tests:
  `tests/markdown/inline-basics.test.ts`,
  `tests/markdown/differential-census.test.ts`,
  `tests/markdown/commonmark-differential.test.ts`; results: «Differential
  census and reference examples»).
- **EXT-07.2**: Emphasis and strong emphasis follow CommonMark 0.31.2 §6.2
  including the rule of three; `~~strikethrough~~` and `==highlight==` need
  runs of exactly two characters, and a single `~` is literal. Delimiter
  flanking classifies Unicode punctuation and whitespace by code point
  (tests: `tests/markdown/inline-delimiters.test.ts`,
  `tests/markdown/inline-char-classes.test.ts`; results: «Differential census
  and reference examples»).
- **EXT-07.3**: The Markdown parser recognizes wiki-link boundaries and emits
  wiki-link nodes; target, heading and label splitting and resolution stay in
  the knowledge parser. Link occurrences (target, heading, label, raw text,
  position, order and multiplicity) stay identical to v0.1.1-beta except for
  the documented rules of EXT-07.5, EXT-07.6, EXT-01.2 and images inside link
  text (tests: `tests/knowledge/wiki-link-compat.test.ts`,
  `tests/knowledge/pre-track-regressions.test.ts`,
  `tests/markdown/wiki-link-syntax.test.ts`,
  `tests/markdown/inline-delimiters.test.ts`,
  `tests/markdown/inline-destination-trees.test.ts`,
  `tests/markdown/inline-destination-equivalence.test.ts`; the legacy model in
  `tests/compat/`, run with `npm run test:compat`).
- **EXT-07.4**: Lists carry their start number and tightness, list items
  carry an optional task marker (`[ ]`, `[x]`, `[X]`) with its exact position,
  and fenced code blocks carry their info string and language (tests:
  `tests/markdown/block-attributes.test.ts`,
  `tests/engine/block-callout-title.integration.test.ts`).
- **EXT-07.5**: GFM tables follow cmark-gfm for table start, rows and
  termination; every source cell is kept. An unescaped `|` inside a code span
  or wiki-link does not split a cell, and inside a cell `\|` inside a wiki-link
  is the label separator (tests: `tests/markdown/block-tables.test.ts`,
  `tests/engine/block-tables.integration.test.ts`,
  `tests/compat/legacy-tables.test.ts`).
- **EXT-07.6**: Closed inline and block `%%` comments are recognized, yield no
  link occurrence and no edge, and are left byte-identical by `renameNote()`;
  an unclosed `%%` stays ordinary text (tests:
  `tests/markdown/inline-comments.test.ts`,
  `tests/markdown/block-comments.test.ts`,
  `tests/knowledge/comment-exception.test.ts`,
  `tests/knowledge/comment-metamorphic.property.test.ts`,
  `tests/engine/comments.integration.test.ts`).
- **EXT-07.7**: Parsing and link collection use no input-dependent recursion
  and do work linear in the input size on adversarial inputs, checked by work
  counts at several sizes (tests: `tests/engine/inline-work-counts.test.ts`,
  `tests/engine/block-work-counts.test.ts`,
  `tests/engine/block-table-work-counts.test.ts`,
  `tests/engine/comment-work-counts.test.ts`; results: «Work counts»).
- **EXT-07.8**: `renameNote()` rewrites exactly the link occurrences of the
  graph, and `update()` after edits to tables, callout titles and comments
  matches a fresh `build()` (tests: `tests/rename/table-cell-rename.test.ts`,
  `tests/engine/block-table-rename-refusal.integration.test.ts`,
  `tests/engine/block-tables.integration.test.ts`,
  `tests/engine/block-callout-title.integration.test.ts`,
  `tests/engine/comments.integration.test.ts`,
  `tests/engine/md-f-full-pipeline.integration.test.ts`).
- **EXT-07.9**: The desktop preview renders every node of the core syntax
  tree, with no Markdown recognition of its own and no third-party Markdown
  library;
  soft breaks show as line breaks, comments are hidden in View mode and
  visible in Edit mode, and a task checkbox changes exactly one character of
  the note (tests: `tools/graph-viewer/tests/markdown-inline-nodes.test.tsx`,
  `markdown-formatting-nodes.test.tsx`, `markdown-table-nodes.test.tsx`,
  `markdown-comments.test.tsx`, `markdown-blocks.test.tsx` and
  `code-blocks.test.tsx` in the same directory; results: «Packaged-app GUI
  smoke»).
- **EXT-07.10**: The syntax tree stays internal; the public `SynoraEngine` API
  and its type contract are unchanged (tests:
  `tests/foundation/api-contract.test-d.ts`, `tests/markdown/ast.test-d.ts`).

## Desktop and CLI acceptance criteria (`FR-13` – `FR-20`)

### FR-13. Vault opening, creation, switching, and service-folder exclusion (`US-13`)

- **AC-13.1**: Launching without a vault directory shows the welcome screen with
  **Open existing vault** and **Create new vault** actions.
- **AC-13.2**: Creating a vault accepts a new directory or an existing empty
  directory, rejects non-empty directories or file paths without writing, and
  displays an error message on failure.
- **AC-13.3**: Switching or closing a vault with unsaved edits prompts to save,
  discard, or cancel; closing the window with unsaved edits prompts to keep
  editing or discard.
- **AC-13.4**: The desktop app excludes `.git`, `.obsidian`, `.synora`, and
  `.trash` from scanning, watching, and explorer listings so service files do
  not create false links or ambiguity.

### FR-14. Note and folder creation and Explorer navigation (`US-14`)

- **AC-14.1**: Users can create a note or folder inside any existing folder or
  at the vault root (via folder context menus, right-clicking empty space in the
  **Files** panel including in an empty vault, or **synora -> New note** /
  `Cmd+N` / `Ctrl+N`).
- **AC-14.2**: New note creation appends `.md` if omitted, rejects empty names,
  path separators, traversal, control characters, and existing paths without
  overwriting, and adds the new note to the graph incrementally.
- **AC-14.3**: Creating a note opens it in Edit mode; if another note has
  unsaved changes, the app prompts before navigating away.
- **AC-14.4**: Empty folders appear alongside populated folders in the file
  tree; clicking empty space in the **Files** panel clears the active note
  selection.
- **AC-14.5**: Users can reveal the vault or selected entry in the OS file
  manager (**Reveal in Finder** / **Show in folder**).

### FR-15. Note duplication and internal clipboard Copy/Paste (`US-14`)

- **AC-15.1**: Users can duplicate a note via its context menu or `Cmd+D` /
  `Ctrl+D` (outside text fields), creating `Name copy.md`, `Name copy 2.md`, and
  so on without overwriting existing files.
- **AC-15.2**: Users can copy a note (`Copy` or `Cmd+C` / `Ctrl+C` outside text
  fields with no text selected) and paste it into any folder or the vault root
  (`Paste` or `Cmd+V` / `Ctrl+V`), keeping clipboard state synced across renames
  and clearing it when the source note is deleted or the vault changes.
- **AC-15.3**: Duplicating or pasting a note with unsaved changes prompts the
  user to save first or cancel.
- **AC-15.4**: Copied notes preserve file contents, metadata, wiki-links, BOM,
  and line endings, and update the graph incrementally.
- **AC-15.5**: If the destination filesystem rejects safe copy publication (for
  example, volumes without hard-link support), the operation fails with an error
  message without overwriting existing files or leaving visible partial `.md`
  files.

### FR-16. Deletion to Trash and in-app note renaming (`US-14`)

- **AC-16.1**: Deleting a note or folder requires confirmation and moves the
  target to the system Trash, removing deleted notes from the graph while
  leaving incoming wiki-links in other notes as `unresolved`.
- **AC-16.2**: Deleting an open note closes it (even if it has unsaved changes)
  and removes it from navigation history.
- **AC-16.3**: Renaming a note from the explorer rewrites resolved wiki-links
  via `renameNote()` (EXT-03) and updates the open note and graph.
- **AC-16.4**: Renaming a note is blocked when another note with unsaved edits
  contains links that would need to be rewritten.

### FR-17. Note preview, editing, formatting shortcuts, snippets, and Save flow (`US-15`)

- **AC-17.1**: View mode renders Markdown structure (including Obsidian
  callouts, tables, inline emphasis, strikethrough, `==highlight==`, and local
  vault images), opens resolved wiki-links on click, marks unresolved links, and
  presents candidate buttons for ambiguous links.
- **AC-17.2**: Edit mode provides formatting shortcuts (`Cmd/Ctrl+B/I/E`,
  `Cmd/Ctrl+Shift+X/H/7/8/9/.`) and eighteen built-in snippets via `Tab`, `/`,
  or `Cmd/Ctrl+Shift+P` with placeholder navigation: the original six (`;note`,
  `;meta`, `;link`, `;todo`, `;code`, `;callout`) and `;table`, `;img`, `;url`,
  `;alias`, `;anchor`, `;mark`, `;comment`, `;hidden`, `;quote`, `;hr`, `;ol`,
  `;h`. `;code`, `;table`, `;quote` and `;ol` also work inside a quote or list
  item. No snippet is inserted inside code, closed frontmatter or closed
  comments. The snippet menu stays inside the editor, also after a resize.
  (Amended 2026-12-25 on `dev`: the list grew from six to eighteen snippets.)
- **AC-17.3**: Saving via the editor footer **Save** button or `Cmd+S` /
  `Ctrl+S` writes changes, updates the graph incrementally, and switches back to
  View mode.
- **AC-17.4**: Unsaved edits show an indicator and prompt **Save / Discard /
  Keep editing** before switching notes.
- **AC-17.5**: Non-UTF-8 files, files with mixed line endings, read-only files,
  files with extra hard links, or files owned by another user open read-only.
- **AC-17.6**: Uniform CRLF line endings and UTF-8 BOM are preserved across
  saves.

### FR-18. Workspace modes, 2D/3D graph views, tag filtering, and persisted layouts (`US-16`)

- **AC-18.1**: Users can switch between **Notes**, **Split**, and **Graph**
  modes, resize panes by dragging or arrow keys, collapse the sidebar, and
  toggle the details panel; layout preferences persist across restarts.
- **AC-18.2**: The graph displays notes and directed edges in 2D by default and
  supports switching to an interactive 3D view with shared selection, tag
  filtering, and shared-tag layer state. 3D is offered only where WebGL 2
  works; otherwise the 3D control is disabled with a reason. If the 3D view
  fails to start or loses its graphics context, the app falls back to 2D and
  keeps graph state, navigation and unsaved edits. (Amended 2026-12-25: the
  check now requires WebGL 2, not WebGL.)
- **AC-18.3**: Clicking a tag in the Tags tab or note header dims non-matching
  notes and edges in the graph without altering layout or vault statistics.
- **AC-18.4**: Selecting a node or edge shows its metadata, degrees, neighbors,
  or supporting wiki-links in the details panel; opening a note centers the
  camera on its neighborhood.
- **AC-18.5**: Dragged 2D and 3D node positions (including 3D pins) persist per
  vault and can be unpinned or reset.

### FR-19. External change synchronization, conflict resolution, and leftover recovery (`US-17`)

- **AC-19.1**: External additions, edits, renames, and deletions on disk are
  detected and applied incrementally; clean open notes reload automatically and
  deleted open notes close.
- **AC-19.2**: If an externally modified note has unsaved edits in the editor,
  normal Save is disabled and a conflict banner offers **Copy**, **Reload**
  (with confirmation), and **Overwrite** (with confirmation tied to the observed
  on-disk version; newer edits trigger a new conflict).
- **AC-19.3**: If an open edited note is deleted on disk, the conflict banner
  offers to recreate it at the same path with the editor text (without
  overwriting if a competing file appears meanwhile) or copy the text.
- **AC-19.4**: File-watcher failures show an error notice, recover watching
  automatically, and resynchronize missed changes; temporarily missing vault
  folders do not wipe the graph.
- **AC-19.5**: Opening a vault detects hidden leftover files from interrupted
  saves or renames and offers non-destructive **Restore as note** (never
  overwriting existing files) and **Reveal in Finder** actions without deleting
  leftovers automatically.

### FR-20. CLI graph commands, desktop launcher, and exit codes (`US-18`)

- **AC-20.1**: `synora` supports `build`, `notes`, `edges`, `links`, `problems`,
  `path`, `isolated`, `components`, `cycles`, `visualize`, `open`, and
  `--help`/`-h`.
- **AC-20.2**: `visualize <directory>` and `open [directory]` validate directory
  paths before launching the desktop app and forward termination signals
  cleanly when they start it from a development checkout. `visualize` opens
  the vault in Graph View (FR-25).
- **AC-20.3**: Exit codes are `0` on success, `1` on directory/note/launch
  failures, `2` on invalid CLI arguments, `69` when the desktop app is not
  available (FR-26), and `130` when the user interrupts a download with
  `Ctrl+C`. When a development checkout launches the app, the CLI passes the
  app's own exit code through (`128 + signal` when a signal stops it).
  (Amended 2026-12-25: the distribution decisions added
  exit `69`, the sysexits code for an unavailable service, instead of a new
  small code, because the development launcher passes the app's own exit code
  through.)
- **AC-20.4**: Each CLI graph command builds from disk without persistent state
  and outputs deterministic plain text.

## Distribution acceptance criteria (`FR-21` – `FR-31`)

These requirements were added on 2026-12-25 for the first npm release and the
v0.2.0-beta.0 desktop release. They are implemented on `dev`; neither release is
published yet.

### FR-21. Package contents and boundaries (`US-19`)

- **AC-21.1**: The packed tarball contains only `package.json`, `README.md`,
  `LICENSE`, `dist/**/*.js`, `dist/**/*.d.ts` and the three files under
  `data/ucd/` listed in `files`; no desktop build (`dist/viewer/`), source maps,
  sources, tests, tools, docs or examples.
- **AC-21.2**: `dependencies` is exactly `yaml`. Installing the tarball in an
  empty project installs two packages, and Electron, React, Three.js and
  Cytoscape are absent.
- **AC-21.3**: The tarball is at most 650,000 bytes and at most 4,200,000 bytes
  unpacked.
- **AC-21.4**: `npm pack` rebuilds the library from `src/` first; stale files in
  `dist/` and an existing `dist/viewer/` are not packed, and `dist/viewer/`
  stays on disk.
- **AC-21.5**: `package.json` has `repository`, `homepage`, `bugs`, `keywords`,
  `license` and `publishConfig.tag`. The README uses only absolute links.
- **AC-21.6**: The published `package.json` has no `preinstall`, `install` or
  `postinstall` script.

### FR-22. Module formats and types (`US-19`)

- **AC-22.1**: `import { SynoraEngine } from 'synora'` builds a vault on every
  supported Node.js version (NFR-15).
- **AC-22.2**: `require('synora')` returns the same exports (one ESM build
  loaded through `require(esm)`, no dual package).
- **AC-22.3**: `synora/package.json` resolves through `require` and a JSON
  import.
- **AC-22.4**: A consumer project type-checks with `strict` and
  `skipLibCheck: false` under `NodeNext` and under `ESNext`/`Bundler`.
- **AC-22.5**: The public export list and its type contract are unchanged.

### FR-23. CLI installed from npm (`US-20`)

- **AC-23.1**: After a global install and through `npx`, the nine analysis
  commands print the same output as a repository build on the same vault.
- **AC-23.2**: Analysis commands make no network request, start no desktop
  process and do not load the download code.
- **AC-23.3**: Vault paths with spaces, non-ASCII characters and NFC or NFD
  names work in both installs.
- **AC-23.4**: Missing Unicode data gives a one-line `Error: …` on stderr and
  exit `1`, without a stack trace.

### FR-24. Desktop discovery (`US-21`)

- **AC-24.1**: The CLI uses the first match of `SYNORA_DESKTOP_PATH`, a built
  development checkout, and an installed app; otherwise the app is missing.
- **AC-24.2**: On macOS the installed app is searched in
  `/Applications/synora.app`, then `~/Applications/synora.app`; the first
  compatible installation wins, and when none is compatible the diagnostic
  lists every installation found. `SYNORA_DESKTOP_PATH` keeps strict precedence
  and its diagnostics name the variable.
- **AC-24.3**: An app is compatible when its launch protocol number is at least
  the one the CLI requires (1). A missing number (every 0.1.x app) means
  protocol 0 and is incompatible; the diagnostic names the version found and
  the update path. The CLI never modifies, moves or removes an installation.
  An unreadable protocol means incompatible with the reason stated.
- **AC-24.4**: A platform without a desktop build is reported as unsupported
  unless `SYNORA_DESKTOP_PATH` is set. x64 Node.js under Rosetta counts as
  macOS arm64.
- **AC-24.5**: Discovery never starts an app and never uses the network.

### FR-25. Desktop launch and hand-off (`US-21`)

- **AC-25.1**: `open` shows the welcome screen, `open <dir>` opens the vault in
  the saved layout, and `visualize <dir>` opens it in Graph View for this launch
  without changing the saved layout.
- **AC-25.2**: The directory is resolved to an absolute path and validated
  before discovery, and reaches the app byte for byte (no Unicode
  normalization).
- **AC-25.3**: The development launch keeps its behaviour: child process,
  signal forwarding, the app's exit code, `128 + signal` on a signal.
- **AC-25.4**: An installed app is started detached without
  `ELECTRON_RUN_AS_NODE`. The CLI waits up to 1.5 s: if the app is still
  running or exited with `0` (hand-off), it exits `0`; a spawn failure or an
  early non-zero exit or signal gives `Cannot start synora desktop: …`, the
  reason, a platform hint and exit `1`. The CLI never waits for the window to
  close.
- **AC-25.5**: A second launch passes its request to the running app and exits
  `0`. The running app focuses its window, runs the unsaved-changes prompt and
  opens the directory; on cancel the current vault stays. A request that arrives
  during a vault switch is applied after it (latest wins). A request for the
  vault that is already open (same folder on disk, including other Unicode
  spellings, case variants and symlinks) only switches the view.
- **AC-25.6**: An app started without `--view` behaves as before, so older
  command lines keep working. A request from another launch protocol shows a
  notice instead of opening anything.
- **AC-25.7**: Unpackaged builds use the `synora-dev` profile, so development
  runs and an installed app never share the single-instance lock.

### FR-26. Desktop unavailable (`US-21`, `US-22`)

- **AC-26.1**: Missing, incompatible or unsupported gives one diagnostic block
  on stderr with the reason, the CLI version, the platform and the release URLs
  for `v<cliVersion>` and all releases, and exit `69`, without a network request
  or prompt.
- **AC-26.2**: With stdin, stdout or stderr not a terminal, or `CI` set, the CLI
  never prompts, blocks or downloads.
- **AC-26.3**: The CLI version is read from the package's own `package.json` at
  runtime.

### FR-27. Desktop download (`US-22`)

- **AC-27.1**: On an interactive terminal, on a supported platform, with the
  app missing or every installed app too old, the CLI reads the release tagged
  `v<cliVersion>`, shows version, platform, file and size, and asks
  `Download synora desktop? (Y/n)`. Empty input means yes.
- **AC-27.2**: Declining downloads nothing, prints the release URL and exits
  `69`.
- **AC-27.3**: Accepting downloads the asset to a private temporary directory
  with progress on stderr and verifies the byte count and the SHA-256 digest of
  the release, and `SHA256SUMS.txt` when listed. A mismatch deletes the data
  and exits `1`; a missing digest stops before the download.
- **AC-27.4**: The verified file is placed in `~/Downloads/` without
  overwriting, opened with the platform opener where there is one, and the CLI
  prints the remaining steps and a command to run again, then exits `0`. It
  never says the app is installed.
- **AC-27.5**: `Ctrl+C` during the prompt or download aborts, removes the
  temporary directory and exits `130`.
- **AC-27.6**: `SYNORA_NO_DOWNLOAD` (any value) disables the offer. A `--yes`
  flag and a separate install command are not provided.

### FR-28. Linux `.deb` builds (`US-23`)

- **AC-28.1**: `.deb` packages for amd64 and arm64 (`synora-desktop_<ver>_<arch>.deb`)
  are built from the same commit as the macOS build. The executable and package
  are named `synora-desktop` (`/usr/bin/synora-desktop`), so the `synora` CLI is
  never shadowed; the menu entry is named `synora`, with one desktop identity
  `synora-desktop` for the desktop file, icon and window class.
- **AC-28.2**: Every build contains `resources/launch-protocol.json` with the
  launch protocol and version, readable without starting the app.
- **AC-28.3**: The launch contract on Linux is the same as on macOS
  (`--dir`, `--view graph`, single instance, hand-off).

### FR-29. Linux discovery and launch (`US-23`)

- **AC-29.1**: On `linux-x64` and `linux-arm64` the installed app is
  `/opt/synora/synora-desktop`, after `SYNORA_DESKTOP_PATH` and a development
  checkout.
- **AC-29.2**: The protocol is read from
  `/opt/synora/resources/launch-protocol.json` (at most 4 KiB) without executing
  anything; a missing or malformed file means incompatible with the reason.
- **AC-29.3**: Launch follows AC-25.4, with a Linux hint to run the executable
  in a terminal.

### FR-30. Linux download and install steps (`US-23`)

- **AC-30.1**: A `.deb` is offered only when `/etc/os-release` (or
  `/usr/lib/os-release`) names `debian` or `ubuntu` in `ID` or `ID_LIKE` and
  `dpkg` and `apt` are executables on the `PATH`; otherwise the CLI explains
  why, offers nothing and exits `69` without a network request.
- **AC-30.2**: The CLI downloads only the `.deb` of its own architecture, opens
  nothing and prints `sudo apt install <absolute path>`; it never runs `sudo`,
  `apt` or `dpkg`.

### FR-31. Rerun command after a download (`US-22`, `US-23`)

- **AC-31.1**: The command to run again keeps the original invocation and
  replaces only the directory argument by the resolved absolute vault path,
  quoted for POSIX shells.

## Non-functional requirements

| ID     | Subsystem      | Requirement                                                                                                                                                                                                                                                                                                                                                                                                       | Status                   |
| ------ | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| NFR-01 | Core           | Engine is a standalone, UI-independent TypeScript library with a typed public API.                                                                                                                                                                                                                                                                                                                                | Implemented              |
| NFR-02 | Core           | Core Markdown parser is implemented in TypeScript without third-party Markdown parser dependencies.                                                                                                                                                                                                                                                                                                               | Implemented              |
| NFR-03 | Core           | Core parser does not render Markdown to HTML; reference links, autolinks, character entities, and footnotes remain out of core parser scope.                                                                                                                                                                                                                                                                      | Implemented              |
| NFR-04 | Core           | Unicode NFC/NFD normalization is implemented in TypeScript without external normalization libraries or `String.prototype.normalize()`.                                                                                                                                                                                                                                                                            | Implemented              |
| NFR-05 | Core           | Unicode tables are loaded from official Unicode Character Database (UCD) 18.0.0 files; NFKC/NFKD are out of scope.                                                                                                                                                                                                                                                                                                | Implemented              |
| NFR-06 | Core           | Graph analysis queries run on demand without mutating the graph and are not eagerly recomputed after every `update()`.                                                                                                                                                                                                                                                                                            | Implemented              |
| NFR-07 | Core           | Query results always reflect the state after the last completed `build()`, `update()`, or `renameNote()`.                                                                                                                                                                                                                                                                                                         | Implemented              |
| NFR-08 | Core           | Unchanged files are not re-parsed during `update()`; dependent links re-resolve from in-memory data using reverse indexes.                                                                                                                                                                                                                                                                                        | Implemented              |
| NFR-09 | Core           | Incremental update cost scales with changed notes and dependent links rather than total vault size when changes are local.                                                                                                                                                                                                                                                                                        | Implemented              |
| NFR-10 | Core / Desktop | The compiled library, the CLI, repository development and building the Electron desktop app require Node.js `>=22.12.0` (`engines.node`); the installed desktop app bundles its own runtime and needs no Node.js. (Amended 2026-12-25: the library and CLI target was Node.js `>=20` before the npm package.)                                                                                                     | Implemented              |
| NFR-11 | Desktop        | Renderer runs with `contextIsolation: true`, `nodeIntegration: false`, and `sandbox: true`; assets and local vault images load only via `synora://app` under a strict CSP (no outbound network requests or `dangerouslySetInnerHTML`); IPC validates sender origin and arguments; filesystem access rejects symlinks and path traversal.                                                                          | Implemented              |
| NFR-12 | Core / Desktop | Note saves and link-rewriting renames replace individual files atomically while preserving permissions, macOS metadata, BOM, and uniform CRLF, verify content baselines before overwriting, and never overwrite competing files when creating or duplicating notes.                                                                                                                                               | Implemented              |
| NFR-13 | Desktop        | File-watcher failures recover automatically without losing graph state, and leftover files from interrupted saves or renames are never deleted automatically.                                                                                                                                                                                                                                                     | Implemented              |
| NFR-14 | Package        | The npm footprint stays within AC-21.1 – AC-21.3 on every pull request; desktop features add nothing to `dependencies` or `files`.                                                                                                                                                                                                                                                                                | Implemented              |
| NFR-15 | Package        | Supported Node.js: `engines.node` is `>=22.12.0`; CI checks the package on Node.js 22.12.0, 22 and 24.                                                                                                                                                                                                                                                                                                            | Implemented              |
| NFR-16 | Package        | No install-time effects: no lifecycle install scripts, and `npm install` makes no network access beyond the registry.                                                                                                                                                                                                                                                                                             | Implemented              |
| NFR-17 | Core / CLI     | `src/` outside `src/cli/` has no Electron reference, no network API (`fetch`, `node:http`, `node:https`, `node:net`) and no `node:child_process` except the file replacement module. The CLI loads the download code only through a dynamic `import()`.                                                                                                                                                           | Implemented              |
| NFR-18 | CLI            | Download safety: HTTPS only; hosts limited to `api.github.com`, `github.com`, `release-assets.githubusercontent.com` and `objects.githubusercontent.com`; `GITHUB_TOKEN` sent only to `api.github.com`, never on redirects; at most 5 redirects; size capped at the release size; fail closed on any integrity error; no privilege escalation and no execution of the downloaded file beyond the platform opener. | Implemented              |
| NFR-19 | CLI            | `npm test` makes no network request and does not need a real desktop app; platform, terminal, environment, file system, process and HTTP boundaries are injectable.                                                                                                                                                                                                                                               | Implemented              |
| NFR-20 | Development    | `npm start`, `npm run dev`, `npm run test:e2e:electron`, `npm run package:desktop` and `tools/release/verify-macos-app.sh` keep working.                                                                                                                                                                                                                                                                          | Implemented              |
| NFR-21 | Desktop        | Linux `.deb` support: Ubuntu 22.04, Ubuntu 24.04 and Debian 12 on amd64 and arm64. The app binary needs glibc 2.25 or newer.                                                                                                                                                                                                                                                                                      | Implemented (unreleased) |
| NFR-22 | Package        | The Linux build adds nothing to the npm package (`yaml` stays the only dependency).                                                                                                                                                                                                                                                                                                                               | Implemented              |
| NFR-23 | Desktop        | The Chromium sandbox is always on: no `--no-sandbox` in any production build or launch. The `.deb` relies on its AppArmor profile or the setuid sandbox helper; no AppImage is built because its launcher can turn the sandbox off.                                                                                                                                                                               | Implemented              |
| NFR-24 | Docs           | Documentation and release notes separate tested platforms (macOS arm64; the Linux `.deb` on Ubuntu 22.04, 24.04 and Debian 12 for amd64 and arm64 in CI; Ubuntu 26.04 arm64 by hand) from unverified ones (other distributions and desktops).                                                                                                                                                                     | Implemented              |

## Implementation status

The [traceability matrix](traceability.md) maps the requirements to source
files and tests. It distinguishes automated checks from manual verification
and identifies gaps, including runtime compatibility and update costs.
See [testing results](../testing/results.md) for coverage and mutation scores.
