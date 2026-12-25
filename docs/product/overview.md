# Product overview

synora turns a folder of Markdown notes into a directed graph. Each note is
a vertex. A resolved `[[wiki-link]]` points from the note that contains it
to the note it names. You can open the same files in another editor.

## Purpose

Use the [desktop app](../guides/desktop.md) to follow links, edit notes offline
and see which notes refer to a topic before you rename it. The
[CLI](../reference/cli.md) lists missing or ambiguous targets, finds paths
and cycles, and starts the desktop app. The [TypeScript API](../reference/api.md)
lets other tools query the graph and update it when files change. All three
use the same core engine. The CLI and the API come in the `synora` npm package
(planned for v0.2.0-beta.0); the desktop app is a separate download from GitHub
Releases.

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
- Offline desktop application for macOS (Apple Silicon) and, from
  v0.2.0-beta.0, Linux (`.deb` for amd64 and arm64), and a CLI that can start
  it and download a verified installer.

### Out of scope (current version)

- Markdown rendering to HTML inside the core engine, and full CommonMark or GFM
  coverage (reference links, autolinks, character entities, footnotes, embeds).
- Persistent disk caching between CLI invocations.
- Cloud sync, collaborative editing, or mobile applications.
- Windows and Intel Mac desktop builds, a Linux AppImage, and Linux packages
  other than the `.deb` (the library and CLI run on Node.js 22.12 or newer on
  macOS and Linux).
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
- The npm package is planned for v0.2.0-beta.0 and not published yet; until
  then, library consumers build from source or link locally.
- The macOS beta bundle is ad-hoc signed, so Gatekeeper prompts on first launch
  after browser download. See [desktop distribution](../desktop-packaging.md).
- The Linux `.deb` is tested on Ubuntu 22.04, Ubuntu 24.04 and Debian 12; other
  distributions are untested.
