# Synora documentation

## Guides

| Document                                           | Contents                                                                                                         |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| [Getting started](guides/getting-started.md)       | Installation, supported platforms, and quick start for the desktop app, CLI, and TypeScript library.             |
| [Desktop application guide](guides/desktop.md)     | Vaults, note editing, duplication and copy/paste, snippets, keyboard shortcuts, 2D/3D graphs, and file recovery. |
| [macOS desktop distribution](desktop-packaging.md) | Building, ad-hoc signing, Gatekeeper notes, verification, and GitHub release publishing.                         |

## Reference

| Document                                               | Contents                                                                                                               |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| [TypeScript API reference](reference/api.md)           | `SynoraEngine` methods, types, diagnostics, `NoteId` rules, and error classes.                                         |
| [CLI reference](reference/cli.md)                      | `synora` commands, examples, and exit codes.                                                                           |
| [Syntax and resolution reference](reference/syntax.md) | CommonMark 0.31.2 subset, YAML frontmatter, wiki-link parsing, resolution priority, and Unicode NFC/NFD normalization. |

## Architecture and design

| Document                                                       | Contents                                                                                                                     |
| -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| [Architecture and design](design/architecture.md)              | Component pipeline, data structures, graph algorithms, incremental updates, rename rollback, Electron IPC, and known limits. |
| [Architectural decisions](design/decisions.md)                 | Concise ADR log for key technical choices and trade-offs.                                                                    |
| [Graph viewer implementation](../tools/graph-viewer/README.md) | Internal module layout, Electron security boundary, IPC surface, and dev workflows.                                          |

## Product

| Document                                                    | Contents                                                                                       |
| ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| [Product overview](product/overview.md)                     | Purpose, target users, scope, and current limitations.                                         |
| [Product requirements](product/requirements.md)             | User stories, functional and non-functional requirements, acceptance criteria, and extensions. |
| [Requirements traceability matrix](product/traceability.md) | Mapping of requirements to components, source modules, and verified test suites.               |
| [Roadmap](product/roadmap.md)                               | Implemented features, active work, and unscheduled exploratory ideas.                          |

## Testing and releases

| Document                                                 | Contents                                                                                                   |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| [Testing strategy](testing/strategy.md)                  | Test layers, differential oracles, fuzzing, mutation testing, Electron E2E, CI, and reproduction commands. |
| [Testing results](testing/results.md)                    | Historical CI, coverage, mutation, sabotage, and smoke-test measurements.                                  |
| [Release notes (`v0.1.1-beta`)](releases/v0.1.1-beta.md) | Release summary used by the GitHub Release workflow.                                                       |
