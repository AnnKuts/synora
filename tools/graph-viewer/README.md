# synora graph viewer (desktop and browser UI)

Technical documentation for the Electron desktop application and React graph
viewer in `tools/graph-viewer/`.

For end-user workflows, keyboard shortcuts, and snippets, see the
[desktop application guide](../../docs/guides/desktop.md). For the macOS
`.app` / `.dmg`, the Linux `.deb` and release verification, see
[desktop distribution](../../docs/desktop-packaging.md).

## Stack

React 19, TypeScript, Vite, Cytoscape.js (2D graph), `react-force-graph-3d` /
Three.js (lazy-loaded 3D graph), plain CSS with custom properties, Electron 45,
Font Awesome Free SVG icons (`@fortawesome/free-solid-svg-icons`), and offline
bundled WOFF2 fonts (`@fontsource/ibm-plex-sans`, `@fontsource/ibm-plex-mono`).

## Development workflows

Requires Node.js `>=22.12.0` (`devEngines` in `package.json`).

### Desktop mode (Electron)

```sh
npm run build:desktop                      # build main, preload, and renderer into dist/viewer/
npm run dev -- --dir examples/notes        # build everything and open examples/notes
npm start -- --dir examples/cs-vault       # open 50-note sample vault without rebuilding
```

`npm run dev` and `npm start` run `synora open` from `dist/cli.js`. In a built
checkout the CLI starts this checkout's Electron as a child process with the
separate `synora-dev` profile, so a development run never shares settings with
an installed app. `npm run graph:desktop` is an alias for `npm run dev`.
Electron 45 downloads its runtime binary lazily on the first desktop launch
(requires network once, then cached offline).

### Browser mode (read-only development)

```sh
npm run graph:visualize -- --dir examples/notes  # Vite dev server (default http://localhost:5173/)
npm run graph:build -- --dir examples/notes      # static bundle in tools/graph-viewer/dist/
```

Browser mode injects a `GraphSnapshot` via `virtual:synora-graph` and exposes
only a read-only `GET /__synora/note` endpoint (no write endpoint is exposed
over localhost HTTP).

To run Electron against the live Vite dev server (hot reload):

```sh
# Terminal 1
npm run graph:visualize -- --dir examples/notes

# Terminal 2
npm run build:desktop
SYNORA_VIEWER_URL=http://localhost:5173/desktop.html npx electron dist/viewer/electron/main.cjs --dir examples/notes
```

Packaged builds ignore `SYNORA_VIEWER_URL`.

## Module layout

```text
src/cli/visualize.ts              Dev-checkout launch: Electron child process, signal/exit-code handling
src/cli/desktop/                  Installed-app discovery, launch protocol check, detached launch, download offer
src/engine/file-replace.ts        Atomic file replacement used by note saves
tools/graph-viewer/
  synora-graph.ts                 loadSnapshot(dir) and Vite virtual:synora-graph plugin
  note-service.ts                 openVault(dir) -> NoteService over SynoraEngine (read, atomic save, CRUD, duplicate, rename)
  vault-watch.ts                  fs.watch + 300 ms debounce -> sync of changed files through update()
  vault-directory.ts              Default vault folder for a first note, checks for a new vault folder
  vault-policy.ts                 Excluded service directories (.git, .obsidian, .synora, .trash)
  leftovers.ts                    Detection and non-destructive restore of .synora-tmp / .synora-rename files
  font-licenses.ts                Bundles SIL OFL license texts next to WOFF2 fonts
  electron/
    main.ts                       Main process: app lifecycle, single instance, menu, synora://app protocol, IPC handlers
    preload.ts                    Sandboxed contextBridge exposing window.synora
    ipc.ts                        Typed IPC channel constants
    protocol.ts                   Launch arguments and protocol, CSP header, safe static/vault path resolution,
                                  IPC sender origin validation
    vite.config.ts                Builds main.cjs, preload.cjs and launch-protocol.json into dist/viewer/electron/
  vite.config.ts                  Browser dev/build Vite config
  vite.desktop.config.ts          Renderer build into dist/viewer/desktop/
  src/
    App.tsx, components/          Toolbar, Sidebar, FileExplorer, TagBrowser, ContextMenu, Welcome, NoteContent,
                                  NoteEditor, FormatBar, SnippetMenu, MarkdownView, CodeBlock, VaultImage,
                                  InfoPanel, NoteDetails, GraphCanvas (2D), Graph3DView / GraphCanvas3D (3D),
                                  GraphViewToggle, GraphLegend, LayoutControls, TagLayerControls, Splitter, Icon,
                                  LeftoverNotice, TagChips
    desktop.tsx, desktop.html     Desktop entry point (IPC via window.synora)
    main.tsx, index.html          Browser entry point (virtual:synora-graph)
    desktop-api.ts                SynoraDesktopApi interface shared by preload and renderer
    snapshot.ts                   GraphSnapshot types and createSnapshot(engine) (3,000 tag-relation cap)
    note-session.ts               Pure reducer for selection, history, preview/edit mode, unsaved state
    note-source.ts                Shared note read/save/external-change types
    conflict-actions.ts           Conflict resolution state transitions (Reload / Overwrite / Recreate)
    explorer-clipboard.ts         Internal note clipboard state and Cmd+C / Cmd+V / Cmd+D shortcut resolution
    graph-style.ts, graph-3d.ts   Pure 2D/3D graph element builders, CSS-token styling, zoom limits, WebGL 2 probe
    webgl-status.ts               WebGL 2 status from the GPU feature report and the 3D unavailable messages
    layout.ts, layout-store.ts    Pane layout sizing and per-vault 2D/3D position persistence in localStorage
    notes-tree.ts, new-entry.ts   Folder tree builder and entry creation helpers
    tags.ts, vault-image.ts       Tag aggregation/filtering and safe /vault/ image URL helpers
    open-request.ts               Launch requests (folder and optional Graph View) and latest-request queue
    vault-switch.ts               Vault open/create/close and launch request handling
    editor/                       Formatting shortcuts and task toggling
    snippets/                     Snippet definitions, place rules, menu filtering/placement, tab stops
  tests/                          Vitest suites and the Electron E2E test (note-management.electron.cjs)
```

## Data flow and IPC surface

1. `electron/main.ts` opens a vault through `NoteService` (`SynoraEngine` with
   `excludedDirectories` from `vault-policy.ts`) and serves a `GraphSnapshot`
   over IPC. The renderer never resolves links or touches the filesystem.
2. `electron/preload.ts` exposes `window.synora` (`SynoraDesktopApi`) via
   `contextBridge` without exposing `ipcRenderer` (23 methods):
   - Graph & notes: `getGraph`, `readNote`, `saveNote`, `createNote`,
     `duplicateNote`, `renameNote`, `deleteEntry`, `startNote`
   - Folders & vaults: `listFolders`, `createFolder`, `openVault`,
     `openVaultAt`, `isOpenVault`, `createVault`, `closeVault`, `revealPath`,
     `confirmUnsaved`
   - Graphics: `webgl2Status`
   - Recovery & events: `listLeftovers`, `recoverLeftover`, `onMenuAction`,
     `onGraphChanged`, `onOpenRequest`
3. Saves (`synora:save-note`) verify the file's SHA-256 baseline hash, replace
   the file atomically via a sibling `.synora-tmp` copy (`src/engine/file-replace.ts`,
   preserving permissions, macOS ACLs/xattrs, BOM, and uniform CRLF), run
   `SynoraEngine.update({ modified: [id] })`, and return a fresh snapshot.
   Duplication (`synora:duplicate-note`) stages bytes to a temporary file,
   fsyncs, publishes via `link()` so competing files are never overwritten,
   verifies file identity before unlinking the staged file, syncs the directory,
   and updates the graph incrementally.
4. `vault-watch.ts` watches the vault directory and debounces changes
   (300 ms); `NoteService.syncExternal()` compares the files with the last
   scan, feeds only changed paths into `update()`, and the main process sends
   `synora:graph-changed` to the renderer.

## Launch protocol

- `main.ts` reads `--dir <directory>` and `--view graph` from its arguments and
  takes the single-instance lock with `{ protocol, directory, view }` as
  additional data (`LAUNCH_PROTOCOL` = 1 in `electron/protocol.ts`).
- A second launch hands its request to the running window: the window is
  restored and focused, and the renderer opens the latest request after the
  unsaved-changes check. A request with another protocol number is ignored and
  shows a dialog asking to quit synora and run the command again.
- `open <directory>` opens the folder with the saved layout; `visualize`
  (`--view graph`) opens it once in Graph View without changing the saved
  layout.
- The CLI never starts an installed app to learn its protocol. It reads
  `SynoraLaunchProtocol` from `Info.plist` on macOS or
  `resources/launch-protocol.json` on Linux; the build writes both from
  `LAUNCH_PROTOCOL`.
- An unpackaged run without `--user-data-dir` uses the `synora-dev` profile
  instead of the default one.

## 2D and 3D graph

The 2D graph uses Cytoscape.js on a canvas. The 3D graph
(`react-force-graph-3d`, Three.js) is lazy-loaded and offered only when the
renderer can create a WebGL 2 context. When it cannot, the main process reports
the GPU feature status (`app.getGPUFeatureStatus()`, `webgl2Status` over IPC),
the **3D** button is disabled and its tooltip names the reason (unavailable,
disabled for the hardware or driver, or software rendering). If the 3D view
fails to start or loses its WebGL context, the app returns to 2D, keeps the
selection and the open note, shows a dismissible notice and keeps 3D disabled
until the vault is reopened. 2D and 3D positions are stored per vault in
`localStorage`.

## Note preview

`src/components/MarkdownView.tsx` parses the note body in the renderer with the
core parser (`src/markdown/markdown-parser.ts`, bundled into the sandboxed
renderer) and renders every block and inline node of its syntax tree:
headings, lists and task lists, block quotes, callouts with titles, tables,
code blocks, inline formatting (bold, italic, strikethrough, highlight), links,
images, and wiki-links with their resolution status. The component has no
Markdown recognition of its own and uses no third-party Markdown library. Soft breaks render as line
breaks, `%%` comments render nothing (the editor shows them as source text),
and a task checkbox saves the note with exactly one character changed. Wiki-link
statuses come from the engine's links, matched to the tree's wiki-link nodes by
order and raw text; on a mismatch every link of the note shows `unknown`.
Nesting deeper than 64 levels falls back to raw source. The supported syntax is
specified in the [syntax reference](../../docs/reference/syntax.md#supported-markdown-subset).

## Snippets

`src/snippets/definitions.ts` defines the 18 built-in snippets (abbreviation,
place, body with tab stops). `context.ts` decides where a snippet may be
inserted (empty note, start of the note, start of a line, inside a quote or list
item, never in code, frontmatter or comments) and gives the reason shown for a
dimmed menu entry. `menu.ts` filters and orders the menu and places it inside
the editor; `insert-text.ts` inserts through `document.execCommand('insertText')`
so one insertion is one undo step. The user-facing table is in the
[desktop guide](../../docs/guides/desktop.md#built-in-snippets-edit-mode).

## Security model

- BrowserWindow runs with `contextIsolation: true`, `nodeIntegration: false`,
  and `sandbox: true`.
- New windows (`setWindowOpenHandler` denies them) and navigations
  (`will-navigate`) are blocked.
- All IPC handlers validate the sender origin (`synora://app`, or
  `SYNORA_VIEWER_URL` in dev) and argument types/arities.
- Static assets and local vault images (`/vault/`) are served via `synora://app`
  with a Content-Security-Policy (`default-src 'none'`, `script-src 'self'`,
  `img-src 'self' data:`) that blocks external origins and inline scripts
  (`style-src 'unsafe-inline'` is required by Cytoscape.js).
- Every note path segment is checked with `lstat` (symlinks, `..`, and
  non-regular files are rejected).
- React renders note text without `dangerouslySetInnerHTML`; raw HTML renders as
  code and Cytoscape.js draws labels on canvas.

## Assets, styling, and branding

Icons come from Font Awesome Free 7.3.1 (CC BY 4.0 icons, MIT code) and render
as inline `<svg>` through `Icon` (tree-shaken, no CDN or icon fonts). Fonts are
IBM Plex Sans (400, 500, 600) and IBM Plex Mono (400) in Latin, Latin Extended,
and Cyrillic WOFF2 subsets bundled offline under SIL OFL 1.1; `font-licenses.ts`
emits the license files alongside the fonts.

Colors, typography, spacing, and radii are defined as CSS custom properties in
`:root` inside `src/styles.css` and read by Cytoscape.js so 2D graph colors
match the UI theme. Logos and icons live in `assets/brand/`. Unpackaged
`electron` runs show "Electron" in the macOS menu bar and briefly in the Dock;
the packaged `.app` uses `assets/brand/macos/Synora.icns` and displays `synora`.

## Packaging

`electron-builder.yml` packages `dist/viewer/` with `asar`:

```sh
npm run package:desktop               # macOS arm64 .dmg and .zip (ad hoc signed)
npm run package:desktop:linux:x64     # Linux amd64 .deb
npm run package:desktop:linux:arm64   # Linux arm64 .deb
```

Each command runs `build:desktop` first and writes to `release/`. The `.deb`
installs the app in `/opt/synora` with the command `/usr/bin/synora-desktop`
(it never installs `/usr/bin/synora`, which belongs to the npm CLI), a
`synora` menu entry and, on Ubuntu 24.04 and later, an AppArmor profile. There
is no AppImage. Details and verification scripts are in
[desktop distribution](../../docs/desktop-packaging.md).

## Testing notes

`tools/graph-viewer/tests/` covers `NoteService`, atomic save and duplication
fault injection, vault sync and watching, leftover recovery, IPC/protocol
security, packaging config, desktop builds, and pure UI modules (`notes-tree`,
`explorer-clipboard`, `layout`, `layout-store`, `note-session`, `graph-style`,
`graph-3d`, `editor-format`, `snippets`, `tags`, and static component
rendering). `npm run test:e2e:electron`
(`tools/graph-viewer/tests/note-management.electron.cjs`, after
`npm run build:desktop`) drives the built app with an isolated profile and
covers note management (creation, duplication, copy/paste, renaming, saving),
launch hand-off between instances, the snippet menu (placement, keys, undo) and
the WebGL 2 path (3D start and the fallback to 2D after a lost context). CI
runs it on macOS and under Xvfb on Linux amd64 and arm64. Dragging nodes and
the visual result of 2D/3D rendering are checked manually.
