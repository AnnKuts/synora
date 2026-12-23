# Product overview

Synora turns a folder of Markdown notes into a directed graph. Each note is
a vertex. A resolved `[[wiki-link]]` points from the note that contains it
to the note it names. You can open the same files in another editor.

## Purpose

Use the [desktop app](../guides/desktop.md) to follow links, edit notes offline
and see which notes refer to a topic before you rename it. The
[CLI](../reference/cli.md) lists missing or ambiguous targets and finds paths
and cycles. The [TypeScript library](../reference/api.md) lets other tools
query the graph and update it when files change.

## Target users and use cases

A writer can check whether a new note connects to an existing topic. A
developer can audit a whole vault for broken references or use PageRank
and shared tags to suggest related reading.

## Product scope

### Included

The scope below describes `dev`. Both published macOS builds include the editor
and 2D and 3D graphs. [v0.1.1-beta](../releases/v0.1.1-beta.md) adds conflict
handling and recovery. Note duplication and copy/paste require `dev`.

- Recursive Markdown scanning with optional directory exclusions.
- Custom CommonMark 0.31.2 and GFM subset parser (headings, lists, task lists,
  code blocks, block quotes, Obsidian callouts, tables, emphasis,
  strikethrough, highlights, images, `%%` comments, thematic breaks, setext
  headings, HTML blocks, and inline HTML) so wiki-links inside code, HTML or
  comments are ignored. The desktop preview renders the same syntax tree.
- YAML 1.2 frontmatter parsing (`title`, `aliases`, `tags`) with non-fatal
  diagnostics on malformed YAML.
- Custom Unicode 18.0.0 NFC and NFD normalization (UAX #15) without relying on
  `String.prototype.normalize()`.
- Deterministic wiki-link resolution (`resolved`, `unresolved`, `ambiguous`)
  across path, filename, `title`, and `aliases`.
- Directed graph queries: incoming/outgoing neighbors, degrees, shortest path,
  isolated notes, weakly connected components, cycle detection, strongly
  connected components, elementary cycle enumeration, PageRank, and derived
  shared-tag relations.
- Incremental graph updates (`update()`) and link-rewriting note renames
  (`renameNote()`) with atomic per-file replacement and rollback.
- Offline macOS desktop application and CLI.

### Out of scope (current version)

- Markdown rendering to HTML inside the core engine, and full CommonMark or GFM
  coverage (reference links, autolinks, character entities, footnotes, embeds).
- Persistent disk caching between CLI invocations.
- Cloud sync, collaborative editing, or mobile applications.
- Windows, Linux, or Intel Mac desktop installers (the library and CLI run on
  Node.js 20+ on macOS and Linux; packaged desktop builds target Apple Silicon
  macOS only).
- Apple Developer ID notarization and automatic updates for the desktop app.

## Known product limitations

- The library does not watch the filesystem on its own; callers pass changed
  paths to `update()` or re-run `build()`. (The desktop app provides file
  watching on top of the engine.)
- Multi-file `renameNote()` replaces each file atomically and rolls back on
  error, but a hard crash mid-rename can leave a partial state on disk.
- Desktop note duplication and copy/paste require filesystem hard-link support
  to prevent overwriting competing files; on volumes without hard links (such as
  FAT32, exFAT, or some network/FUSE mounts), duplication fails safely without
  overwriting.
- The npm package is not published to the public registry yet; library consumers
  build from source or link locally.
- The macOS beta bundle is ad-hoc signed, so Gatekeeper prompts on first launch
  after browser download. See [macOS desktop distribution](../desktop-packaging.md).
