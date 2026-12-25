# Architectural decisions

This log records the key architectural decisions behind synora's current
implementation, along with their rationale and trade-offs.

## ADR-001: Use root-relative `.md` paths as `NoteId`

Status: Adopted.

Notes in different folders can share the same filename or `title` (for example,
`Sorting.md` and `CS/Sorting.md`). Rather than generating synthetic UUIDs,
`NoteId` is the note's path relative to the vault root using `/` separators and
including `.md`. Validation and UTF-16 code-unit ordering live in
`src/notes/note-id.ts`.

This keeps notes with identical filenames or titles distinct without maintaining
a separate ID store. Renaming or moving a note changes its `NoteId`, which
`renameNote()` handles by updating the graph and rewriting links.

## ADR-002: Build a custom CommonMark 0.31.2 subset parser in core

Status: Adopted.

Extracting wiki-links reliably requires distinguishing prose from code blocks,
inline code, block quotes, and HTML while mapping every token back to exact
UTF-16 offsets for link rewriting. `src/markdown/` implements a zero-dependency
block and inline parser following CommonMark 0.31.2, checked differentially
against `commonmark.js` 0.31.2 on the specification examples of its subset.
Where `commonmark.js` diverges from the 0.31.2 spec (tabs in inline links,
`<pre/>`), the parser follows the spec and documents the explicit harness
exception.

Core stays free of Markdown-parser runtime dependencies and guarantees exact
`SourceSpan` offsets. ADR-011 extends the subset; reference links, autolinks
and character entities remain plain text in the core parser.

## ADR-003: Implement Unicode 18.0.0 NFC/NFD from vendored UCD tables

Status: Adopted.

macOS (APFS/HFS+) and other platforms frequently produce canonically equivalent
filenames and links in different Unicode forms (NFC vs. NFD), while
`String.prototype.normalize()` depends on the host Node.js ICU version. synora
vendors `UnicodeData.txt` and `DerivedNormalizationProps.txt` from UCD 18.0.0 in
`data/ucd/18.0.0/` and implements UAX #15 NFC and NFD in `src/unicode/`.
`String.prototype.normalize()` is used only in differential tests, filtered by
`DerivedAge.txt`.

This guarantees identical Unicode 18.0.0 behavior across Node.js runtimes at the
cost of ~6.5 MB of UCD text data in the repository and a one-time ~50 ms
synchronous load on first normalization.

## ADR-004: Use `yaml` (YAML 1.2) for frontmatter with non-fatal diagnostics

Status: Adopted.

Full YAML 1.2 parsing is complex, and malformed frontmatter in one note should
not abort an entire vault build. synora uses `yaml` (`parseDocument` with
`version: '1.2'` and `uniqueKeys: true`) as the sole runtime dependency of the
core engine. Syntax, structure, and field-type errors become `Diagnostic`
entries returned by `getDiagnostics()`, while the note remains in the graph with
its filename as fallback `title`.

Callers get spec-compliant YAML 1.2 handling with minimal maintenance cost, and
inspect `getDiagnostics()` when they want to surface metadata errors.

## ADR-005: Keep shared-tag relations outside `GraphModel`

Status: Adopted.

Exploring notes that share tags should not distort directed wiki-link metrics
(degrees, isolated notes, shortest paths, cycles, PageRank). synora maintains a
separate inverted `TagIndex` in `src/graph/tag-relations.ts` updated alongside
`KnowledgeGraph`, emitting all pairs lazily via `iterateTagRelations()`.

Directed wiki-link invariants remain unaffected by tags, and popular tags do not
materialize `O(k^2)` pairs in memory.

## ADR-006: Atomic per-file replacement and reverse-order rollback for renames

Status: Adopted.

Rewriting multiple notes on disk risks partial corruption on crash, silent
overwrites of concurrent external edits, or loss of macOS file metadata
(permissions, ACLs, extended attributes). `renameNote()` validates the entire
plan before writing, replaces each file atomically via a sibling `.synora-tmp`
file (using `/bin/cp -p` on macOS to preserve metadata), re-checks file state
before renaming into place, supports case-only renames via `.synora-rename`
parking, and rolls back in reverse order on failure. If restoring the deleted
original fails, the newly created file is kept as the sole copy.

Individual files are never truncated on crash and macOS metadata is preserved,
at the cost of ~37–40 ms per file on macOS for `cp -p` and non-atomicity across
multi-file crashes.

## ADR-007: Preserve default full-vault scanning with opt-in `excludedDirectories`

Status: Adopted.

Service folders such as `.git`, `.obsidian`, `.synora`, and `.trash` can hold
stale Markdown copies that cause false `ambiguous` links in the desktop app,
while core requirement AC-01.1 specifies scanning all `.md` files by default.
`new SynoraEngine()` therefore scans all directories by default and accepts an
optional `excludedDirectories` list; the desktop app passes
`['.git', '.obsidian', '.synora', '.trash']` via `vault-policy.ts`.

Library and CLI defaults stay backwards-compatible while desktop vaults avoid
false ambiguity from service folders.

## ADR-008: Sandboxed Electron shell with custom `synora://app` protocol

Status: Adopted.

Notes come from arbitrary local vaults and may contain raw HTML or untrusted
text, and a local HTTP write endpoint would be reachable by any local webpage.
The desktop renderer therefore runs with `contextIsolation: true`,
`nodeIntegration: false`, and `sandbox: true`. Assets and local vault images are
served via `synora://app` with strict CSP, IPC handlers validate sender origin
and arguments in `electron/main.ts`, and browser dev mode stays read-only.

Note content cannot execute scripts or access the filesystem directly. Inline
styles remain permitted in CSP (`style-src 'unsafe-inline'`) because
Cytoscape.js writes inline style attributes on its container.

## ADR-009: Render the desktop preview from synora's own syntax tree

Status: Adopted. Replaces the earlier preview layer that rendered emphasis,
strikethrough, highlights and tables with a third-party Markdown library.

Users expect bold, italics, strikethrough, `==highlights==`, tables, task lists
and callouts in the desktop note preview, and the preview must show the same
structure the engine uses for links. `MarkdownView.tsx` renders every block and
inline node of the core syntax tree (ADR-011) directly. The renderer has no
Markdown recognition of its own and no third-party Markdown dependency.

The preview and the graph cannot disagree about where a link, code span or
comment is. New syntax needs a render path in the viewer in the same change
that makes the parser emit it.

## ADR-010: Publish duplicated notes via staged temporary files and hard links

Status: Adopted.

Duplicating or pasting a note (`NoteService.duplicateNote()`) must neither
expose half-written `.md` files to watchers nor silently overwrite a competing
file at the same destination path (such as `Name copy.md`). `NoteService` stages
duplicated bytes to a hidden sibling temporary file, calls `fsync`, and
publishes to the destination via `link()` (retrying with incremented copy
numbers on `EEXIST`). Before removing the staged file, it checks
`sameFileIdentity` (`dev`, `ino`, `size`, `mtimeNs`, `isFile()`) so cleanup
never unlinks a replaced file, then syncs the parent directory
(`syncDirectory()`).

Competing files are never overwritten and watchers never observe partial `.md`
copies. On filesystems that do not support hard links (FAT32, exFAT, some FUSE
or network mounts), `NoteService` detects the error (`EPERM`, `ENOTSUP`,
`EOPNOTSUPP`, `EXDEV`, `EMLINK`, `EACCES`) and fails safely with an explanation
instead of falling back to an unsafe overwrite. Because Node.js lacks
descriptor-based `linkat`/`unlinkat`, checking `lstat()` before
`link()`/`unlink()` narrows but does not eliminate the theoretical TOCTOU race
window.

## ADR-011: Expand the native Markdown parser into one shared syntax tree

Status: Adopted.

Notes use tables, emphasis, images, task lists, callout titles and Obsidian
comments, and the engine, `renameNote()` and the desktop preview must agree on
them. The core parser now covers emphasis and strong (CommonMark §6.2),
`~~strikethrough~~`, `==highlight==`, images, hard line breaks, link titles,
GFM tables and task list items, structured callout titles, and `%%` comments.
Its single syntax tree is used by link extraction, renaming and the preview.

- The Markdown parser recognizes where a wiki-link starts and ends and emits an
  opaque wiki-link node. Splitting into target, heading and label and resolving
  stay in `src/knowledge/`, so link occurrences stay the same as before except
  where ADR-012 changes them.
- Emphasis delimiter flanking uses the built-in `\p{P}`, `\p{S}` and `\p{Zs}`
  classes by code point, which work in Node.js and in the sandboxed renderer. A
  test compares them with UCD 18.0.0 `UnicodeData.txt` and lists the
  differences caused by the runtime's Unicode version. This is not
  normalization; NFC and NFD stay on synora's own tables (ADR-003).
- The syntax tree stays internal and is not exported from `src/index.ts`. The
  public API gets no node positions.
- The preview matches the engine's links to the tree's wiki-link nodes by order
  and raw text. On any mismatch, every link of the note shows `unknown`; a
  status is never assigned to another link.
- Every tree walk over input-dependent depth is iterative, and linear work is
  checked with work-count tests.

A third-party parser was not used because exact source offsets, the wiki-link
precedence rules and the sandboxed renderer all need control over the grammar.
commonmark.js, the CommonMark and GFM specification examples and cmark-gfm
measurements serve only as test references.

## ADR-012: Graph semantics of the expanded Markdown syntax

Status: Adopted.

Recognizing more syntax could silently change which links a note has. The
following rules are deliberate and documented in the
[syntax reference](../reference/syntax.md#supported-markdown-subset):

- Closed `%%…%%` comments produce no link occurrence and no edge, like code and
  HTML comments. `renameNote()` does not rewrite links inside comments.
- An unclosed `%%` is ordinary text, inline and at block level, so an
  accidental `%%` never hides the rest of a note or removes its links. This
  differs from Obsidian.
- Text after the closing `%%` of a multi-line comment on the same line is
  visible.
- The callout title is its own inline content. An inline construct opened on
  the `[!type]` line never continues into the body; links in the title are
  extracted.
- An unescaped `|` inside a wiki-link or code span does not split a table cell.
  Inside a table cell only, `\|` inside a wiki-link is the label separator.
  `renameNote()` rewrites only the target and keeps `\|` and the label
  byte-identical.
- Strikethrough needs exactly `~~` and highlight exactly `==`; a single `~` is
  literal. `![[Note]]` stays a literal `!` plus a wiki-link with its edge.
- Tables follow cmark-gfm for start, rows and termination.

Outside these rules, link occurrences may differ from v0.1.1-beta only in
narrow, enumerated cases, each covered by exact regression tests,
`renameNote()` and `update()` tests and a compatibility suite that runs the
v0.1.1-beta parser as a model: the first paragraph of a callout with a title, a
paragraph that contains a table, the surroundings of a closed comment, and an
image inside link text. Links may appear or disappear there; everywhere else
target, heading, label, raw text, position, order and multiplicity stay
identical.

## ADR-013: Desktop preview shows soft breaks as line breaks and hides comments

Status: Adopted.

Notes written in Obsidian and similar editors expect a single line break to
stay visible. The preview renders a soft break as a visible line break instead
of a space; the syntax tree still keeps soft and hard breaks distinct. There is
no setting for this.

Comments are presentation-specific: View mode renders neither `%%` delimiters
nor comment content and shows no placeholder, Edit mode shows comments as
source text, and the graph ignores them. A paragraph that holds only comments
renders no element.

## ADR-014: Ship the engine on npm and the desktop app on GitHub Releases

Status: Adopted 2026-12-25 for v0.2.0-beta.0 (not released yet).

The library, the CLI and the desktop app had one repository but no published
package. Desktop features (Electron, React, graph libraries, and later search
or embeddings) must never grow what library and CLI users install.

synora therefore ships one npm package, `synora`, with the engine, the
TypeScript API, the CLI and the Unicode data, built from `src/` only, with
`yaml` as its single runtime dependency and no install scripts. The desktop app
is published separately on GitHub Releases under the same version: a DMG and
ZIP for macOS arm64 and `.deb` packages named `synora-desktop` for Linux amd64
and arm64. One release workflow builds all of them from one tagged commit and
publishes a verified draft before npm publication.

The CLI finds an installed app (or `SYNORA_DESKTOP_PATH`, or a development
checkout) and starts it directly with `--dir` and `--view graph`.
Compatibility is an integer launch protocol read without starting the app
(`SynoraLaunchProtocol` in `Info.plist`, `resources/launch-protocol.json` on
Linux), not semver; v0.1.x apps have none and are reported as too old. The app
takes a single-instance lock and receives later requests through
`additionalData`. When the app is unavailable, the CLI exits with `69` (sysexits
"service unavailable"), because the development launcher already passes the
app's own exit code through; in an interactive terminal it can download the
exact matching release asset, verify it and leave the installation to the user.
Platforms are rows in one adapter table, so a new platform adds data and an
adapter, not branches.

Linux ships only the `.deb`: electron-builder's AppImage launcher adds
`--no-sandbox` when user namespaces are unavailable, and the Chromium sandbox
stays on in every build. The Linux executable is `synora-desktop` so that it
never shadows the npm `synora` command.

Trade-offs: users install two things for the full experience; the download is
checked against GitHub's own digests, which detects corruption but not a
compromised release; the public API is 0.x, and `SynoraEngineOptions.parse` is
experimental.
