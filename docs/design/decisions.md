# Architectural decisions

This log records the key architectural decisions behind Synora's current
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
against `commonmark.js` 0.31.2 on 347 spec examples. Where `commonmark.js`
diverges from the 0.31.2 spec (tabs in inline links, `<pre/>`), the parser
follows the spec and documents the explicit harness exception.

Core stays free of Markdown-parser runtime dependencies and guarantees exact
`SourceSpan` offsets. Constructs outside the subset (tables, emphasis, reference
links, character entities) remain plain text in the core parser.

## ADR-003: Implement Unicode 18.0.0 NFC/NFD from vendored UCD tables

Status: Adopted.

macOS (APFS/HFS+) and other platforms frequently produce canonically equivalent
filenames and links in different Unicode forms (NFC vs. NFD), while
`String.prototype.normalize()` depends on the host Node.js ICU version. Synora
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
not abort an entire vault build. Synora uses `yaml` (`parseDocument` with
`version: '1.2'` and `uniqueKeys: true`) as the sole runtime dependency of the
core engine. Syntax, structure, and field-type errors become `Diagnostic`
entries returned by `getDiagnostics()`, while the note remains in the graph with
its filename as fallback `title`.

Callers get spec-compliant YAML 1.2 handling with minimal maintenance cost, and
inspect `getDiagnostics()` when they want to surface metadata errors.

## ADR-005: Keep shared-tag relations outside `GraphModel`

Status: Adopted.

Exploring notes that share tags should not distort directed wiki-link metrics
(degrees, isolated notes, shortest paths, cycles, PageRank). Synora maintains a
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

## ADR-009: Restrict `markdown-it` to the desktop preview layer

Status: Adopted.

Users expect bold, italics, strikethrough, `==highlights==`, and tables in the
desktop note preview, while the core engine keeps a minimal CommonMark subset
parser. `markdown-it` and `markdown-it-mark` are used only inside the desktop
renderer's preview layer; block structure and all engine parsing and link
extraction remain on Synora's own parser.

This improves note preview readability without coupling the core engine or graph
semantics to third-party Markdown parsers.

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
