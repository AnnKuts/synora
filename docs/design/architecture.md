# Architecture and design

synora is organized as an independent TypeScript engine (`src/`) with two
consumers built on its public API: a CLI (`src/cli/`) and an Electron desktop
application (`tools/graph-viewer/`). The core engine has no dependency on
Electron, React, or DOM APIs. The engine, the API and the CLI are published as
one npm package; the desktop app is distributed separately (see
[Distribution and desktop launch](#distribution-and-desktop-launch)).

## High-level pipeline

```mermaid
flowchart LR
  Dir["Vault Directory"] --> Scanner["Markdown Notes Scanner"]
  Scanner --> KParser["Knowledge Syntax Parser"]
  MParser["Markdown Parser (CommonMark subset)"] --> KParser
  KParser --> Resolver["Link Resolver"]
  Unicode["Unicode Normalization (NFC/NFD)"] --> Resolver
  Resolver --> Builder["Graph Builder"]
  Builder --> Model["Graph Model"]
  Model --> Analysis["Graph Analysis"]
  KParser --> TagIdx["Tag Relations Index"]
  Engine["SynoraEngine / KnowledgeGraph"] -.-> Scanner
  Engine -.-> Resolver
  Engine -.-> Model
  Engine -.-> TagIdx
  Engine -.-> Rename["Note Rename & File Replace"]
```

### Component responsibilities

| Component                  | Source                                                             | Responsibility                                                                                                                                                                             |
| -------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Markdown Notes Scanner     | `src/scanner/markdown-scanner.ts`                                  | Recursively finds regular `.md` files (skipping symlinks and optional `excludedDirectories`), strips UTF-8 BOM, and returns filenames, relative paths, and content.                        |
| Markdown Parser            | `src/markdown/`                                                    | Custom two-phase (block + inline) parser for a CommonMark 0.31.2 and GFM subset producing an internal syntax tree with UTF-16 `SourceSpan`s; also rendered by the desktop preview.         |
| Knowledge Syntax Parser    | `src/knowledge/`                                                   | Parses YAML 1.2 frontmatter (`title`, `aliases`, `tags`), collects non-fatal diagnostics, and turns wiki-link nodes outside code, HTML and comments into link occurrences.                 |
| Unicode Normalization      | `src/unicode/`                                                     | Custom NFC and NFD implementation from vendored UCD 18.0.0 tables (`UnicodeData.txt`, `DerivedNormalizationProps.txt`), without `String.prototype.normalize()`.                            |
| Link Resolver              | `src/resolver/`                                                    | Maintains NFC-keyed lookup indexes by path, filename, `title`, and `aliases`, and assigns each link occurrence status `resolved`, `unresolved`, or `ambiguous`.                            |
| Graph Builder              | `src/graph/graph-builder.ts`                                       | Creates one vertex per note and adds edge support for every `resolved` link occurrence.                                                                                                    |
| Graph Model                | `src/graph/graph-model.ts`                                         | Stores vertices, directed outgoing edges with support counts, incoming neighbor sets, and edge count.                                                                                      |
| Graph Analysis             | `src/graph/graph-analysis.ts`, `cycle-analysis.ts`, `page-rank.ts` | Runs on-demand queries: degrees, BFS shortest path, isolated notes, weakly connected components, cycle detection, iterative Tarjan SCC, iterative Johnson elementary cycles, and PageRank. |
| Tag Relations              | `src/graph/tag-relations.ts`                                       | Maintains an inverted `tag -> notes` index outside `GraphModel` for derived undirected shared-tag relations.                                                                               |
| NoteId Rules               | `src/notes/note-id.ts`                                             | Shared validation and UTF-16 code-unit ordering for `NoteId` across scanning, updates, and renames.                                                                                        |
| Incremental Engine         | `src/engine/knowledge-graph.ts`, `synora-engine.ts`                | Coordinates `build()`, incremental `update()`, serialized execution, and `renameNote()`.                                                                                                   |
| Note Rename & File Replace | `src/rename/note-rename.ts`, `src/engine/file-replace.ts`          | Plans safe wiki-link rewrites, validates semantic preservation, performs atomic per-file replacement, and rolls back on failure.                                                           |

## Markdown parser

`src/markdown/` implements a two-phase parser for a subset of CommonMark 0.31.2
and GitHub Flavored Markdown 0.29-gfm, plus Obsidian callouts, comments and
highlights, without third-party Markdown parser dependencies. The supported
syntax and its precedence are specified in the
[syntax reference](../reference/syntax.md#supported-markdown-subset).

### Syntax tree

`parseMarkdown(body)` returns one internal syntax tree (`src/markdown/ast.ts`).
It is not exported from `src/index.ts`, so the public API does not depend on it.

- Blocks: paragraph, heading, list (ordered, start number, tight) with list
  items (optional task marker with its position), block quote, callout (type,
  fold sign, title inlines and title position), table (column alignment,
  header row, body rows, cells), code block (fenced, info string, language),
  HTML block, comment block and thematic break.
- Inlines: text, soft and hard line break, code span, link and image (with
  destination, title and child inlines), escape, raw HTML, emphasis, strong,
  strikethrough, highlight, wiki-link and comment.
- Every node has a `SourceSpan { start, end }`: half-open UTF-16 offsets into
  the body string, preserving `\n`, `\r\n`, and `\r` line endings. Child spans
  are ordered, disjoint and inside their parent, and every text node satisfies
  `text.value === source.slice(span.start, span.end)`. The source is never
  rewritten or normalized, which lets `renameNote()` rewrite link targets in
  place by exact offset.
- Invalid syntax stays text or escape nodes with original spans; nothing is
  dropped.

### Phases

1. The block phase (`block-parser.ts`, `line-cursor.ts`, `html.ts`) scans line
   by line to identify containers (block quotes, callouts, list items), leaf
   blocks (paragraphs, ATX and setext headings, fenced and indented code, all
   seven CommonMark HTML block start conditions, thematic breaks), tables and
   comment blocks. It follows the open-container algorithm of `commonmark.js`
   (`blocks.js`, adapted under its BSD-2-Clause license, see
   [third-party notices](../../THIRD_PARTY_NOTICES.md)). Table start, rows and
   termination follow cmark-gfm. A table row is split into cells by one
   protective scan that skips code spans and wiki-links.
2. The inline phase (`inline-parser.ts`, `html.ts`, `char-classes.ts`) parses
   each paragraph, heading, table cell and callout title separately. It scans
   left to right for escapes, code spans, inline comments and raw HTML (the
   first opener wins), and handles links and images with the bracket stack of
   the CommonMark 0.31.2 appendix «An algorithm for parsing nested emphasis and
   links». For each inline range, wiki-link ranges are found first by the
   shared recognizer (`wiki-link-syntax.ts`) and deactivate the delimiters
   inside them. Then `*`, `_`, `~~` and `==` runs are paired by the same
   appendix's `process_emphasis` procedure, including the rule of three; `~`
   and `=` pair only in runs of exactly two. Delimiter flanking classifies
   Unicode punctuation and whitespace by code point with the built-in
   `\p{P}`, `\p{S}` and `\p{Zs}` classes; a test compares these classes with
   UCD 18.0.0 `UnicodeData.txt`.

`src/knowledge/wiki-links.ts` walks the tree and turns each wiki-link node into
an occurrence (target, heading, label, raw text and note-relative span). It
visits paragraphs, headings, list items, quotes, callout titles and bodies,
table cells, link text, image alt text and formatting children, and skips code,
HTML and comments. Inside a table cell, an escaped `|` inside a wiki-link is the
label separator.

### Comments and renaming

Closed `%%` comments are tree nodes with no children, so they yield no
occurrence. `renameNote()` uses the same parser to find the occurrences it
rewrites and re-parses every rewritten file to verify the result, so links
inside comments, code and HTML are never rewritten and comment bytes stay
identical. Finding comment-block closers costs O(total length) without a
cache: the closer scans of failing openers are disjoint, because a later opener
in the same container would itself close the earlier one.

### Desktop renderer

The desktop preview (`tools/graph-viewer/src/components/MarkdownView.tsx`)
runs the same core parser in the sandboxed renderer and renders its tree
directly. It has no Markdown recognition of its own and no third-party Markdown
dependency. It matches the engine's links to the tree's
wiki-link nodes by order and raw text to show each link's status; if they
disagree, every link of the note is shown as `unknown`. Soft breaks render as line breaks, comments render nothing, and a
task checkbox toggles exactly one character of the source. Render recursion is
limited to 64 levels; deeper content falls back to raw text.

### Depth and complexity

The block parser, the inline parser and the wiki-link collector walk trees
iteratively with explicit stacks rather than recursion, avoiding call-stack
overflow on deeply nested lists and block quotes (tested to 12,000 levels) and
nested emphasis (10,000 levels). Linearity is checked with work-count tests
(operation counts, not time) at several input sizes. Measured on 2026-12-22
(`tests/engine/*work-counts.test.ts`):

| Input pattern                       | Sizes                     | Work counted                      | Measured                                               |
| ----------------------------------- | ------------------------- | --------------------------------- | ------------------------------------------------------ |
| `[[a` × N + `]]` (wiki-link ranges) | N = 2k / 4k / 8k / 16k    | recognizer reads                  | 12,005 / 24,005 / 48,005 / 96,005 (×2.00 per doubling) |
| Nested emphasis                     | 1k / 4k / 16k             | opener checks, removals and wraps | 4,000 / 16,000 / 64,000 (×4.0 per ×4)                  |
| Alternating `*_`                    | 1k / 4k / 16k             | opener checks, removals and wraps | 4,663 / 18,663 / 74,663                                |
| Table rows                          | 2.5k / 5k / 10k rows      | array pushes                      | 450,081 / 900,081 / 1,800,081                          |
| Table columns                       | 250 / 500 / 1,000 columns | array pushes                      | 11,515 / 23,015 / 46,015                               |
| Unmatched `%%`, one per list item   | 6,250 … 50,000 items      | line-cursor calls                 | 268,741 → 1,074,991 (×2.00 per doubling)               |
| Unclosed `%%` at the top of a note  | 1.25 … 10 MB              | line-cursor calls                 | 2.11 M → 8.43 M (×2.00 per doubling)                   |

Thematic break suffix bounds are computed once per line, inline HTML checks
look ahead for closing delimiters before running full matches, and link
destination scans read each character a bounded number of times, so
pathological inputs stay linear. Every consumer switch over node types ends in
a `never` branch, so an unhandled node type fails TypeScript compilation.

## Unicode normalization (NFC and NFD)

`src/unicode/ucd-reader.ts` loads `UnicodeData.txt` and
`DerivedNormalizationProps.txt` synchronously on first use by walking upward
from the module directory to locate `data/ucd/18.0.0/`. It verifies the
`18.0.0` version header and builds four lookup structures:

- `decompositions: Map<number, number[]>` (recursive canonical decompositions)
- `combiningClasses: Map<number, number>` (non-zero Canonical Combining Classes)
- `compositions: Map<string, number>` (primary composites excluding
  `Full_Composition_Exclusion`)
- `compositionExclusions: Set<number>`

`src/unicode/normalization.ts` operates on Unicode code points (`codePointAt`
and `String.fromCodePoint`) rather than raw UTF-16 code units. `toNFD()`
recursively decomposes each code point (using algorithmic Hangul syllable
decomposition for `U+AC00..U+D7A3`) and stably sorts runs of combining marks by
Canonical Combining Class with insertion sort. `toNFC()` runs `toNFD()`, then
scans from each starter (CCC 0) to compose unblocked primary pairs (plus
algorithmic Hangul Jamo composition) while respecting
`Full_Composition_Exclusion`.

## Wiki-link resolution

`LinkResolver` (`src/resolver/link-resolver.ts`) maintains four NFC-keyed
`Map<string, Set<NoteId>>` indexes:

1. Relative path without `.md`
2. Filename without `.md`
3. Frontmatter `title`
4. Frontmatter `aliases`

If a link target contains `/`, only the path index is checked. Otherwise, tiers
2 through 4 are checked in order, stopping at the first tier with at least one
candidate. One candidate yields `resolved`, zero yields `unresolved`, and two or
more yield `ambiguous` with sorted `candidates`. Matching is case-sensitive after
NFC normalization.

## Graph model and analysis algorithms

### NoteId and storage

`NoteId` is the note's root-relative path with `/` separators and `.md`
extension (for example, `CS/Algorithms.md`). Valid IDs have a non-empty stem and
contain no `\`, CR, LF, NUL, lone UTF-16 surrogates, empty segments, `.`, or
`..`. IDs sort by UTF-16 code-unit order.

`GraphModel` (`src/graph/graph-model.ts`) keeps each vertex in a single record
inside `Map<NoteId, Vertex>`:

- `Vertex.outgoing: Map<NoteId, number>` maps each outgoing neighbor to the
  number of `resolved` wiki-link occurrences supporting that edge.
- `Vertex.incoming: Set<NoteId>` stores incoming neighbors.
- An edge counter tracks total unique directed edges.

Tracking support counts lets incremental updates remove an edge only when its
last supporting wiki-link disappears, while keeping degrees and edge lists
deduplicated.

### Analysis algorithms

All analysis queries run on demand without mutating `GraphModel`:

- `findShortestPath()` runs breadth-first search (BFS) over directed edges,
  returning `[from]` when `from === to` or `null` when unreachable.
- `getWeaklyConnectedComponents()` traverses both `outgoing` and `incoming` sets
  to group notes regardless of edge direction.
- `findCycle()` runs depth-first search (DFS) while tracking the active path to
  return one closed chain `[a, ..., a]` (self-loop `[a, a]`), or `null`.
- `getStronglyConnectedComponents()` runs iterative Tarjan's algorithm with an
  explicit stack over adjacency sorted by `NoteId`.
- `iterateElementaryCycles()` runs iterative Johnson's algorithm as a lazy
  generator, emitting each elementary cycle once in closed form starting from
  its smallest `NoteId`.
- `getPageRank()` runs power iteration over unique directed edges with uniform
  redistribution of dangling-node rank (`damping = 0.85`, `tolerance = 1e-10`,
  `maxIterations = 100` by default) and returns ranks ordered by `NoteId`,
  `iterations`, and `converged`.
- `src/graph/tag-relations.ts` maintains an inverted `TagIndex` (`tagsByNote`
  and `notesByTag`) alongside `GraphModel` without affecting directed edges or
  graph metrics.

| Tag operation                      | Time complexity                      | Extra space    |
| ---------------------------------- | ------------------------------------ | -------------- |
| Build index (`build()`)            | `O(T)`                               | `O(T)`         |
| Update one note (`set` / `remove`) | `O(oldTags + newTags)`               | —              |
| `getTagRelatedNotes(noteId)`       | `O(sum(k_t) + r log r)`              | `O(r)`         |
| `getSharedTags(a, b)`              | `O(min(                              | A              | ,   | B   | ))` | —   |
| `iterateTagRelations()`            | `O(n log n + sum(k_t^2))` worst case | `O(T + max r)` |

Here `T` is total note-tag pairs, `k_t` is notes carrying tag `t`, and `r` is
matching neighbors for a note.

## Incremental updates

`KnowledgeGraph` (`src/engine/knowledge-graph.ts`) maintains mutable per-tier
name indexes inside `LinkResolver`, link resolutions keyed by
`LinkId = JSON.stringify([sourceNoteId, occurrenceIndex])`, a source index
`Map<NoteId, LinkId[]>`, a reverse index `Map<nfcTargetKey, Set<LinkId>>`
containing all links (including `unresolved` and `ambiguous`), `GraphModel`, and
`TagIndex`.

On `update({ added, modified, deleted })`:

1. Validate all paths first (rejecting invalid or duplicate paths with
   `TypeError`).
2. Read all `added` and `modified` files from disk before mutating state so a
   `ScanError` leaves the previous graph intact.
3. Parse each changed file once.
4. Remove deleted notes, update added and modified notes along with their name
   and tag indexes, and collect all name keys that appeared or disappeared.
5. Re-resolve the changed notes' own links plus only the dependent links from
   other notes found in the reverse index under changed keys.
6. Apply edge support deltas to `GraphModel`.

Body-only edits that leave `title`, `aliases`, and path unchanged do not
re-resolve other notes' links. Vertices, edges, metadata, link statuses, and tag
relations after `update()` match a full `build()`.

## Note renaming, atomic replacement, and rollback

`renameNote(from, to)` (`src/rename/note-rename.ts`,
`src/engine/synora-engine.ts`, `src/engine/file-replace.ts`) runs in two phases.

During planning and validation (no disk writes):

- Find every `resolved` wiki-link targeting `from`, including repeated links and
  self-links.
- Build a hypothetical post-rename note set and choose the shortest unambiguous
  target for each occurrence: keep the existing target if it still resolves to
  `to` (such as a `title` or `alias`), otherwise use the new filename, otherwise
  use the new path without `.md`, escaping Markdown special characters.
- Splice only the target span in each source file, preserving headings, labels,
  BOM, and line endings.
- Re-parse rewritten files and check that link counts, headings, labels,
  rewritten targets, and every unrelated link's status, target, and candidates
  remain unchanged. Any violation rejects with `RenameError` before writing.

During write and update:

- Each modified file is replaced atomically via a hidden sibling temp file
  (`.<name>.md.<12-hex>.synora-tmp`), synced (`fsync`), re-checked for
  concurrent modification, and renamed into place. On macOS, `/bin/cp -p` copies
  permissions, extended attributes, and ACLs (~37–40 ms per file).
- Case-only or Unicode-only filename renames in the same directory
  (`note.md -> Note.md` on case-insensitive APFS) park the file under a hidden
  `.synora-rename` name first.
- Every completed step records an undo action. If a write or the subsequent
  `update()` fails, steps roll back in reverse order. If restoring the deleted
  original fails, the newly created file stays as the sole copy and
  `RenameError('rollback-failed')` reports both paths.

## Concurrency model

Within a single `SynoraEngine` instance, mutating operations (`build()`,
`update()`, `renameNote()`) are serialized through an internal promise queue in
call order. A rejected call does not block later queued calls. Synchronous query
methods do not wait on the queue and read the state from the last completed
operation. Separate `SynoraEngine` instances are independent, and the queue does
not coordinate across external OS processes.

## Electron desktop architecture

```mermaid
flowchart LR
  subgraph Main["Electron Main Process"]
    NoteSvc["NoteService (SynoraEngine)"]
    Watch["VaultWatcher (fs.watch + 300ms debounce)"]
    Leftovers["Leftover Scanner (.synora-tmp / .synora-rename)"]
    Proto["synora://app Protocol + CSP"]
  end
  subgraph Preload["Sandboxed Preload"]
    Bridge["contextBridge -> window.synora"]
  end
  subgraph Renderer["Renderer (React 19)"]
    UI["Toolbar, FileExplorer, NoteEditor, MarkdownView"]
    G2D["GraphCanvas (Cytoscape.js)"]
    G3D["Graph3D (react-force-graph-3d / Three.js)"]
  end

  Main <-->|Validated IPC| Preload
  Preload <--> Renderer
  Proto -->|Static assets + /vault/ images| Renderer
```

The renderer runs with `contextIsolation: true`, `nodeIntegration: false`, and
`sandbox: true`, so it never accesses Node.js or the filesystem directly.
`electron/main.ts` accepts IPC only from `synora://app` (or `SYNORA_VIEWER_URL`
in development) and validates argument types and note IDs against the active
vault.

Saves verify a SHA-256 baseline hash before writing, use atomic replacement,
preserve BOM and uniform CRLF endings, and surface external edits through an
explicit conflict banner (Copy, Reload, or Overwrite with confirmation). Note
duplication and copy/paste stage content to a temporary file, fsync, and publish
via `link()` so competing files are never overwritten, verifying file identity
before removing the staged copy. On vault open, synora checks for leftover
`.synora-tmp` and `.synora-rename` files for non-destructive recovery.

Cytoscape.js renders the 2D graph (`cose` layout) and `react-force-graph-3d`
(lazy-loaded on first switch to 3D) renders the 3D graph. Per-vault 2D and 3D
node positions persist in `localStorage`, keyed by the vault's resolved real
path. 3D is offered only after an in-page WebGL 2 probe succeeds; main exposes
only a minimal WebGL status over IPC for the tooltip. A failed start or a lost
graphics context switches the renderer back to 2D and keeps graph state, navigation and
unsaved edits.

## Distribution and desktop launch

synora ships as two artifacts with one version number, built from one tagged
commit:

- the **npm package `synora`**: the core engine, the TypeScript API, the CLI
  and the three Unicode data files. `prepack` removes everything in `dist/`
  except the desktop build and compiles `src/` with `tsconfig.package.json`
  (no source maps); `files` excludes `dist/viewer/`. The only runtime
  dependency is `yaml`; no Electron or UI code is installed;
- the **desktop app** on GitHub Releases: `synora.app` (DMG and ZIP) for macOS
  arm64 and `synora-desktop` `.deb` packages for Linux amd64 and arm64.

`src/` outside `src/cli/` has no Electron, network or child-process code (the
file replacement module is the one allowed `node:child_process` user). The CLI
loads its download code (`src/cli/desktop/download.ts`) only through a dynamic
`import()`, so analysis commands never load it.

### CLI to desktop protocol

```mermaid
flowchart LR
  CLI["synora open / visualize"] --> Detect["detectDesktop (platform table)"]
  Detect -->|found| Spawn["spawn app --dir abs [--view graph]"]
  Detect -->|dev checkout| Dev["Electron child process"]
  Detect -->|missing / incompatible / unsupported| Offer{"interactive?"}
  Offer -->|no| Exit69["diagnostic, exit 69"]
  Offer -->|yes| Download["verified download to ~/Downloads"]
  Spawn --> Lock{"single-instance lock"}
  Lock -->|acquired| Window["new window"]
  Lock -->|held| Handoff["second-instance additionalData to the running app"]
```

- **Discovery.** `src/cli/desktop/platform.ts` holds one adapter per
  `platform-arch` key (`darwin-arm64`, `linux-x64`, `linux-arm64`) with the
  install locations, the executable path, how to read the launch protocol, the
  release asset name, the installer opener, the install steps and shell
  quoting. `discover.ts`, `launch.ts` and `download.ts` contain no platform
  branches. Discovery never executes a candidate: macOS reads
  `SynoraLaunchProtocol` from `Info.plist` with `plutil`; Linux reads
  `resources/launch-protocol.json` (at most 4 KiB). The CLI requires launch
  protocol 1; v0.1.x apps have none and count as protocol 0.
- **Launch arguments.** `--dir <absolute path>` and `--view graph`, passed
  unchanged from `path.resolve` (no Unicode normalization). The installed app is
  spawned detached without `ELECTRON_RUN_AS_NODE`; the CLI waits up to 1.5 s
  for an early failure and returns after dispatch.
- **App side.** After `app.setName` and any `userData` override, main requests
  the single-instance lock with `{ protocol, directory, view }` as
  `additionalData`. The running instance reads only `additionalData` (never the
  second process's `argv` or working directory), focuses its window and sends
  the request to the renderer, which runs the unsaved-changes prompt and opens
  the folder through the normal vault rules. Requests that arrive during a vault
  switch are held and the latest one is applied afterwards. A request for the
  open vault (same `dev` and `ino`) only switches the view. A request with
  another protocol number shows a notice. Unpackaged builds use the
  `synora-dev` profile, so they never share the lock with an installed app.
- **Download.** One request to the GitHub release tagged `v<cliVersion>`, a
  prompt on stderr, a streamed download into `mkdtemp` with a size cap and
  SHA-256, verification against the release digest and `SHA256SUMS.txt`, and a
  non-overwriting hard link (or verified copy across volumes) into
  `~/Downloads`. The CLI never installs, elevates privileges or runs the file
  beyond the platform opener (`open` on macOS; none on Linux).
- **Linux package.** The `.deb` installs to `/opt/synora/`, links
  `/usr/bin/synora-desktop`, ships an AppArmor profile for the Chromium sandbox
  on Ubuntu 24.04 and later, and uses one desktop identity `synora-desktop`
  for the desktop file, icon, X11 `WM_CLASS` and Wayland app id. No AppImage is
  built: electron-builder's AppImage launcher adds `--no-sandbox` when user
  namespaces are unavailable, and the sandbox must stay on.
- **Release.** `.github/workflows/release.yml` runs on a `v*` tag on `main`
  and calls the reusable `release-pipeline.yml`: it builds the macOS app,
  both `.deb` packages and the npm tarball from the tagged commit, checks that
  every artifact records that commit, writes one `SHA256SUMS.txt`, uploads
  everything to a draft release, verifies sizes and digests through the API,
  and only then publishes. npm publication is a separate, gated job in
  `release.yml` that checks the public release first.
  `release-rehearsal.yml` runs the same pipeline on pushes to
  `release-rehearsal/**` branches with a temporary draft release that it
  deletes; it never publishes and has no npm job.

## Known algorithmic and system limitations

- `data/ucd/18.0.0/` must exist next to or above the compiled module (the npm
  package ships it; bundlers must copy it); the first normalization loads the
  tables synchronously (~50 ms).
- NFD canonical ordering uses insertion sort, which is quadratic in the length
  of a single unbroken combining-mark run (~0.3 s for 32,000 marks, ~1.4 s for
  64,000 marks on Apple M5, measured 2026-12-13).
- The `yaml` library parses up to ~500 nesting levels normally and reports
  `yaml-syntax-error` around 1,000 levels without crashing (measured
  2026-12-13).
- Elementary cycle counts can grow exponentially with graph density; callers
  control traversal bounds when consuming `iterateElementaryCycles()`.
- Per-file replacement is atomic, but a crash midway through a multi-file rename
  can leave partial updates on disk. A microsecond TOCTOU race window remains
  between the final pre-rename check and the OS `rename(2)` call.
- Atomic replacement on macOS costs ~37–40 ms per file due to `/bin/cp -p`
  (~3.7 s for a note with 100 backlinks, measured 2026-12-14).
- `getEdges()`, `getIncoming()`, and `getOutgoing()` follow insertion order and
  are not part of the ordering contract. After `update()`, equal-length shortest
  paths or alternate cycles may differ from a fresh `build()`.
