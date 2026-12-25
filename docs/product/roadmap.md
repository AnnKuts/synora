# Roadmap

This roadmap reflects established capabilities and known gaps recorded in the
repository. It does not set release dates or commit to unscheduled work.

## Implemented

- Core knowledge graph engine (`SynoraEngine`): recursive Markdown scanner with
  optional `excludedDirectories`, custom CommonMark 0.31.2 subset parser
  (including block quotes, Obsidian callouts, thematic breaks, setext headings,
  HTML blocks, and inline HTML), YAML 1.2 frontmatter parser with diagnostics,
  custom Unicode 18.0.0 NFC/NFD normalization, priority-based wiki-link
  resolver, directed graph model, and incremental `update()`.
- Graph analysis: incoming and outgoing queries, degrees, shortest path (BFS),
  isolated notes, weakly connected components, cycle detection, strongly
  connected components (iterative Tarjan), elementary cycle enumeration
  (iterative Johnson), PageRank, and derived shared-tag relations.
- Safe note renaming (`renameNote`): wiki-link target rewriting, pre-write
  semantic validation, atomic per-file replacement, case-only rename support on
  case-insensitive filesystems, and reverse-order rollback.
- CLI (`synora`): graph summary, listing, path, component, and cycle commands,
  plus `synora visualize` and `synora open`, which find and start an installed
  desktop app or offer a verified download of it (on `dev`).
- macOS desktop app: standalone Apple Silicon Electron app with Notes, Split,
  and Graph modes, 2D and 3D graph views, note preview and editing with
  formatting shortcuts and snippets, file and folder creation, note duplication
  and copy/paste between folders, deletion to Trash, in-app rename, external
  change watching, conflict resolution, and `.synora-tmp` / `.synora-rename`
  leftover recovery.
- Linux desktop app (on `dev`): `.deb` packages for amd64 and arm64 with the
  Chromium sandbox on, tested in CI on Ubuntu 22.04, Ubuntu 24.04 and Debian 12.
- CI and release automation: GitHub Actions verification on macOS (including
  automated Electron note-management E2E) and Linux, npm tarball verification
  with a clean consumer install, Linux `.deb` builds and installs, and a
  tag-triggered release workflow that builds every artifact from the tagged
  commit and publishes a verified release (not run yet).

## Planned and in progress

- v0.2.0-beta.0: the first `synora` npm package and the matching desktop
  release for macOS and Linux.
- Documentation transition from academic coursework materials to
  product-oriented English documentation on `dev` and `main`.

## Exploratory (unscheduled)

These items appear as potential future improvements in existing documentation
without a committed timeline:

- Persistent graph caching across sessions and CLI invocations.
- Desktop editor and explorer additions: moving files between folders, in-vault
  search, multiple tabs, syntax highlighting, and YAML diagnostic display inside
  the UI.
- Additional desktop platforms and distribution: Windows, a Linux AppImage,
  Intel Mac support, Apple Developer ID code signing and notarization, and
  automatic updates.
- Clickable external links in the desktop preview.
- JSON output mode in the CLI for scripting and downstream tooling.
