# synora graph viewer (desktop and browser UI)

Technical documentation for the Electron desktop application and React graph
viewer in `tools/graph-viewer/`.

For end-user workflows, keyboard shortcuts, and snippets, see the
[desktop application guide](../../docs/guides/desktop.md). For macOS `.app` /
`.dmg` packaging and release verification, see
[macOS desktop distribution](../../docs/desktop-packaging.md).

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

`npm run graph:desktop` is an alias for `npm run dev`. Electron 45 downloads its
runtime binary lazily on the first desktop launch (requires network once, then
cached offline).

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

The packaged `.app` ignores `SYNORA_VIEWER_URL`.

## Module layout

```text
src/cli/visualize.ts              CLI directory check, Electron spawn, signal/exit-code handling
tools/graph-viewer/
  synora-graph.ts                 loadSnapshot(dir) and Vite virtual:synora-graph plugin
  note-service.ts                 openVault(dir) -> NoteService over SynoraEngine (read, atomic save, CRUD, duplicate, rename)
  vault-watch.ts                  fs.watch + 300 ms debounced metadata diff -> incremental update()
  vault-directory.ts              Vault folder enumeration and path validation
  vault-policy.ts                 Excluded service directories (.git, .obsidian, .synora, .trash)
  leftovers.ts                    Detection and non-destructive restore of .synora-tmp / .synora-rename files
  font-licenses.ts                Bundles SIL OFL license texts next to WOFF2 fonts
  electron/
    main.ts                       Main process: app lifecycle, menu, synora://app protocol, IPC handlers
    preload.ts                    Sandboxed contextBridge exposing window.synora
    ipc.ts                        Typed IPC channel constants
    protocol.ts                   CSP header, safe static/vault path resolution, IPC sender origin validation
    vite.config.ts                Builds dist/viewer/electron/main.cjs and preload.cjs
  vite.config.ts                  Browser dev/build Vite config
  vite.desktop.config.ts          Renderer build into dist/viewer/desktop/
  src/
    App.tsx, components/          Toolbar, FileExplorer, NoteContent, NoteEditor, MarkdownView,
                                  InfoPanel, NoteDetails, GraphCanvas (2D), Graph3D, Splitter, Icon
    desktop.tsx, desktop.html     Desktop entry point (IPC via window.synora)
    main.tsx, index.html          Browser entry point (virtual:synora-graph)
    desktop-api.ts                SynoraDesktopApi interface shared by preload and renderer
    snapshot.ts                   GraphSnapshot types and createSnapshot(engine) (3,000 tag-relation cap)
    note-session.ts               Pure reducer for selection, history, preview/edit mode, unsaved state
    note-source.ts                Shared note read/save/external-change types
    conflict-actions.ts           Conflict resolution state transitions (Reload / Overwrite / Recreate)
    explorer-clipboard.ts         Internal note clipboard state and Cmd+C / Cmd+V / Cmd+D shortcut resolution
    graph-style.ts, graph-3d.ts   Pure 2D/3D graph element builders, CSS-token styling, zoom limits
    layout.ts, layout-store.ts    Pane layout sizing and per-vault 2D/3D position persistence in localStorage
    notes-tree.ts, new-entry.ts   Folder tree builder and entry creation helpers
    tags.ts, vault-image.ts       Tag aggregation/filtering and safe /vault/ image URL helpers
    vault-switch.ts               Vault open/create/close state handling
    editor/, snippets/            Formatting shortcuts and snippet expansion logic
  tests/                          Vitest suites and Electron E2E test (note-management.electron.cjs)
```

## Data flow and IPC surface

1. `electron/main.ts` opens a vault through `NoteService` (`SynoraEngine` with
   `excludedDirectories` from `vault-policy.ts`) and serves a `GraphSnapshot`
   over IPC. The renderer never resolves links or touches the filesystem.
2. `electron/preload.ts` exposes `window.synora` (`SynoraDesktopApi`) via
   `contextBridge` without exposing `ipcRenderer` (19 methods):
   - Graph & notes: `getGraph`, `readNote`, `saveNote`, `createNote`,
     `duplicateNote`, `renameNote`, `deleteEntry`, `startNote`
   - Folders & vaults: `listFolders`, `createFolder`, `openVault`,
     `createVault`, `closeVault`, `revealPath`, `confirmUnsaved`
   - Recovery & events: `listLeftovers`, `recoverLeftover`, `onMenuAction`,
     `onGraphChanged`
3. Saves (`synora:save-note`) verify the file's SHA-256 baseline hash, replace
   the file atomically via a sibling `.synora-tmp` copy (`file-replace.ts`,
   preserving permissions, macOS ACLs/xattrs, BOM, and uniform CRLF), run
   `SynoraEngine.update({ modified: [id] })`, and return a fresh snapshot.
   Duplication (`synora:duplicate-note`) stages bytes to a temporary file,
   fsyncs, publishes via `link()` so competing files are never overwritten,
   verifies file identity before unlinking the staged file, syncs the directory,
   and updates the graph incrementally.
4. `VaultWatcher` watches the vault directory, debounces changes (300 ms), diffs
   file size and mtime against the last snapshot, and feeds only changed paths
   into `update()`, emitting `synora:graph-changed` to the renderer.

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

## Security model

- BrowserWindow runs with `contextIsolation: true`, `nodeIntegration: false`,
  and `sandbox: true`.
- New windows and external navigations are blocked.
- All IPC handlers validate the sender origin (`synora://app`, or
  `SYNORA_VIEWER_URL` in dev) and argument types/arities.
- Static assets and local vault images (`/vault/`) are served via `synora://app`
  with a Content-Security-Policy blocking external origins and inline scripts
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
the packaged `.app` (`npm run package:desktop`) uses
`assets/brand/macos/Synora.icns` and displays `synora`.

## Testing notes

`tools/graph-viewer/tests/` covers `NoteService`, atomic save and duplication
fault injection, vault sync and watching, leftover recovery, IPC/protocol
security, packaging config, desktop builds, and pure UI modules (`notes-tree`,
`explorer-clipboard`, `layout`, `layout-store`, `note-session`, `graph-style`,
`graph-3d`, `editor-format`, `snippets`, `tags`, and static component
rendering). Live Electron note-management workflows (creation, duplication,
copy/paste, renaming, saving) are exercised by `npm run test:e2e:electron`
(`tools/graph-viewer/tests/note-management.electron.cjs`), which also runs in
macOS CI. Interactive 2D/3D canvas dragging and WebGL rendering remain manual.
