# synora documentation

## Guides

| Document                                       | Contents                                                                                                        |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| [Getting started](guides/getting-started.md)   | The four parts of synora, supported and tested platforms, installation (desktop app, npm, source), quick start. |
| [Desktop application guide](guides/desktop.md) | Vaults, launch from the CLI, note editing, preview limits, snippets, shortcuts, 2D/3D graphs, file recovery.    |
| [Desktop distribution](desktop-packaging.md)   | macOS and Linux builds, ad-hoc signing, Gatekeeper, the `.deb`, verification, and the release workflow.         |

## Reference

| Document                                               | Contents                                                                                                       |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| [TypeScript API reference](reference/api.md)           | Installation, stability policy, `SynoraEngine` methods, types, diagnostics, `NoteId` rules, and error classes. |
| [CLI reference](reference/cli.md)                      | `synora` commands, desktop discovery and download, environment variables, and exit codes.                      |
| [Syntax and resolution reference](reference/syntax.md) | CommonMark 0.31.2 and GFM subset, YAML frontmatter, wiki-links, resolution priority, and Unicode NFC/NFD.      |

## Architecture and design

| Document                                                       | Contents                                                                                                                              |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| [Architecture and design](design/architecture.md)              | Component pipeline, graph algorithms, incremental updates, rename rollback, Electron IPC, distribution, and known limits.             |
| [Architectural decisions](design/decisions.md)                 | Concise ADR log for key technical choices and trade-offs.                                                                             |
| [Graph viewer implementation](../tools/graph-viewer/README.md) | Module layout, IPC surface, launch protocol, security model, 2D/3D and WebGL 2, preview, snippets, packaging, dev and test workflows. |

## Product

| Document                                                    | Contents                                                                                       |
| ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| [Product overview](product/overview.md)                     | Purpose, target users, scope, and current limitations.                                         |
| [Product requirements](product/requirements.md)             | User stories, functional and non-functional requirements, acceptance criteria, and extensions. |
| [Requirements traceability matrix](product/traceability.md) | Mapping of requirements to components, source modules, and verified test suites.               |
| [Roadmap](product/roadmap.md)                               | Implemented features, active work, and unscheduled exploratory ideas.                          |

## Testing and releases

| Document                                                            | Contents                                                                                                   |
| ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| [Testing strategy](testing/strategy.md)                             | Test layers, differential oracles, fuzzing, mutation testing, Electron E2E, CI, and reproduction commands. |
| [Testing results](testing/results.md)                               | Historical CI, coverage, mutation, sabotage, and smoke-test measurements.                                  |
| [Release notes (`v0.1.1-beta`)](releases/v0.1.1-beta.md)            | Release summary used by the GitHub Release workflow.                                                       |
| [Release notes (`v0.2.0-beta.0`, draft)](releases/v0.2.0-beta.0.md) | Draft for the next release; not released yet.                                                              |
