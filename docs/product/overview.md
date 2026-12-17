# Product overview

Synora is a local-first knowledge graph engine for Markdown notes, written in
TypeScript. It ships as three surfaces built on the same core engine:

- The TypeScript library (`SynoraEngine`) scans a folder of `.md` files, parses
  YAML frontmatter and wiki-links, resolves link targets with Unicode
  normalization, builds a directed graph, runs graph analysis queries, and
  supports incremental updates and safe note renaming.
- The `synora` CLI exposes graph summaries, link diagnostics, path and cycle
  queries, and desktop app launching from the terminal.
- The macOS desktop app (Electron, Apple Silicon `arm64`) provides a file and
  tag explorer, note and folder creation, duplication and copy/paste, Markdown
  preview and editing with snippets, interactive 2D and 3D graph views, external
  file watching, conflict handling, and crash-leftover recovery.

## Purpose

Markdown vaults accumulate internal `[[wiki-links]]` over time, making broken
links, ambiguous targets, isolated notes, and link cycles hard to spot by
reading files one by one. Synora parses plain `.md` files directly from disk,
models note connections as a directed graph, and exposes both programmatic
analysis and visual inspection without locking notes into a proprietary format.

## Target users and use cases

- Note-takers and knowledge workers maintaining local Markdown vaults who want
  to explore connections visually, edit notes offline, rename notes without
  breaking links, and find broken or ambiguous references.
- Developers and tool builders who want an embeddable TypeScript library or CLI
  to index Markdown vaults, audit link health, compute graph metrics (shortest
  paths, components, cycles, PageRank, shared-tag relations), or react to file
  changes incrementally.

## Product scope

### Included

- Recursive Markdown scanning with optional directory exclusions.
- Custom CommonMark 0.31.2 subset parser (headings, lists, code blocks, block
  quotes, Obsidian callouts, thematic breaks, setext headings, HTML blocks, and
  inline HTML) so wiki-links inside code or HTML are ignored.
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

- Full CommonMark rendering to HTML inside the core engine (the desktop preview
  uses `markdown-it` and `markdown-it-mark` only in its rendering layer for
  inline emphasis, strikethrough, highlights, and tables).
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
