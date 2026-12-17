# Desktop application guide

The Synora desktop app is an offline Electron application for browsing, editing,
and visualizing local Markdown vaults. Your vault stays a regular folder of
`.md` files on disk.

## Opening and creating vaults

When you launch Synora without a directory argument, the welcome screen offers
**Open existing vault** (any folder where you have read/write access) and
**Create new vault** (a new empty folder or an existing empty folder).

From the CLI (after `npm link`), you can open a vault directly:

```sh
synora open ./examples/notes
synora open "/path/to/my notes"
```

The desktop app excludes `.git`, `.obsidian`, `.synora`, and `.trash` from
scanning and watching so service copies (such as deleted notes in Obsidian's
`.trash`) do not create false ambiguous links.

## Workspace layout and modes

The window has a top toolbar and up to three resizable columns:

- The top toolbar switches between **Notes**, **Split**, and **Graph** modes and
  toggles the details panel.
- The left sidebar holds **Files** (a collapsible folder tree with folders
  first, then files alphabetically, and a dot next to unsaved notes) and
  **Tags** (all vault tags with note counts, search, and sorting by name or
  count). Clicking a tag filters both the sidebar and the graph by dimming
  non-matching notes without removing them; click the tag again or use the clear
  button to reset. Collapsing the sidebar leaves a 34 px strip so the rest of
  the layout stays stable.
- The note pane shows the note title, relative path, clickable frontmatter tag
  chips, Back navigation, and a **View / Edit** toggle.
- The details panel (closed by default) displays metadata, degree counts, and
  neighbors for a selected node; source, target, direction, and supporting
  wiki-links for a selected edge; or vault-wide counts when nothing is selected.

Panel sizes, collapsed state, and layout mode persist in `localStorage`.

## Managing notes and folders

Right-click a folder to create a note or subfolder inside it, or right-click
empty space in the **Files** panel (even in an empty vault) to create a note or
folder at the vault root. You can also use **synora -> New note** (`Cmd+N` /
`Ctrl+N`) for a root note, or **synora -> Reveal in Finder** (or **Show in
folder**) to open the vault in your file manager. Clicking empty space in
**Files** clears the open note selection.

Switch to **Edit** mode to modify raw Markdown, then click **Save** in the
editor footer or press `Cmd+S` / `Ctrl+S`. Saving replaces the file atomically,
updates the graph incrementally, and switches back to **View** mode. Leaving an
unsaved note prompts **Save / Discard / Keep editing**.

To duplicate a note, choose **Duplicate** from its context menu or press
`Cmd+D` / `Ctrl+D` outside text fields; Synora creates `Name copy.md`,
`Name copy 2.md`, and so on without overwriting existing files. To copy a note
into another folder, choose **Copy** (`Cmd+C` / `Ctrl+C` outside text fields
with no text selected) and **Paste** (`Cmd+V` / `Ctrl+V` or via a folder's or
root's context menu). If the note has unsaved edits, Synora asks you to save
before copying or cancel. Copies preserve metadata, links, BOM, and line
endings; links targeting shared `title` or `aliases` may become `ambiguous`,
while filename links continue resolving to the original file.

Renaming a note from the explorer menu runs the engine's `renameNote()` to
rewrite resolved wiki-links across the vault. Renaming is blocked if a note
linking to the target has unsaved edits. Deleting a note or folder asks for
confirmation and moves the item to the system Trash; existing links to deleted
notes remain in text as `unresolved`.

## Note preview, formatting, and snippets

In **View** mode, Synora renders headings, lists, block quotes, Obsidian
callouts (`> [!note]`, `> [!tip]+`, `> [!warning]-`), code blocks, inline
formatting (bold, italic, strikethrough, `==highlight==`), tables, and local
vault images (`![alt](path)`). Remote image URLs are not loaded. Resolved
wiki-links open the target note, unresolved links appear dashed, and ambiguous
links show candidate buttons.

### Built-in snippets (Edit mode)

Type an abbreviation at the start of a line (or after whitespace) and press
`Tab`, or open the searchable snippet menu with `/` or `Cmd+Shift+P` /
`Ctrl+Shift+P`:

| Trigger    | Inserts                                                 | Where it works                    |
| ---------- | ------------------------------------------------------- | --------------------------------- |
| `;note`    | YAML frontmatter (`title`, `aliases`, `tags`) + heading | Empty note only                   |
| `;meta`    | YAML frontmatter only                                   | Top of a note without frontmatter |
| `;link`    | `[[Note]]`                                              | Anywhere outside code             |
| `;todo`    | Two `- [ ] Task` items                                  | Start of a line                   |
| `;code`    | Fenced code block                                       | Start of a line                   |
| `;callout` | `> [!note] Title`                                       | Start of a line                   |

Use `Tab` / `Shift+Tab` to move between snippet placeholders and `Escape` to
exit.

## Keyboard shortcuts

| Shortcut (macOS / Linux & Windows)    | Action                                                                          |
| ------------------------------------- | ------------------------------------------------------------------------------- |
| `Cmd+N` / `Ctrl+N`                    | Create a new note in the vault root                                             |
| `Cmd+S` / `Ctrl+S`                    | Save current note (and return to View mode)                                     |
| `Cmd+D` / `Ctrl+D`                    | Duplicate active note (outside text fields)                                     |
| `Cmd+C` / `Ctrl+C`                    | Copy active note to internal file clipboard (outside text fields, no selection) |
| `Cmd+V` / `Ctrl+V`                    | Paste copied note into selected folder or root (outside text fields)            |
| `Cmd+B` / `Ctrl+B`                    | Bold                                                                            |
| `Cmd+I` / `Ctrl+I`                    | Italic                                                                          |
| `Cmd+E` / `Ctrl+E`                    | Inline code                                                                     |
| `Cmd+Shift+X` / `Ctrl+Shift+X`        | Strikethrough                                                                   |
| `Cmd+Shift+H` / `Ctrl+Shift+H`        | Highlight (`==text==`)                                                          |
| `Cmd+Shift+7` / `Ctrl+Shift+7`        | Ordered list                                                                    |
| `Cmd+Shift+8` / `Ctrl+Shift+8`        | Bullet list                                                                     |
| `Cmd+Shift+9` / `Ctrl+Shift+9`        | Task list (`- [ ]`)                                                             |
| `Cmd+Shift+.` / `Ctrl+Shift+.`        | Block quote                                                                     |
| `Cmd+Shift+P` / `Ctrl+Shift+P` or `/` | Open snippet menu (in Edit mode)                                                |
| `Tab` / `Shift+Tab`                   | Expand snippet / move between snippet fields                                    |
| Arrow keys (on focused splitter)      | Resize adjacent panes                                                           |

## Graph interaction (2D and 3D)

Selected notes appear in dusty rose, incoming neighbors in soft blue, outgoing
neighbors in muted sage, mutual pairs and self-links in lavender, and unrelated
notes in muted gray.

In **Notes** and **Split** modes, clicking a node opens that note. In **Graph**
mode, single-click selects a node and shows its details, while double-click (or
**Open note**) opens it in Split mode. Opening a note centers the camera on its
neighborhood; **Fit** resets the view to the whole graph.

Toggle the tag icon above the graph to overlay dashed amber undirected curves
between notes sharing at least `N` tags (adjustable with `-` / `+`). Up to
3,000 tag relations are displayed at once, with a notice if more exist.

Graphs open in 2D (Cytoscape.js). Switch to **3D** to explore in WebGL
(`react-force-graph-3d` / Three.js): drag to orbit, scroll to zoom, right-drag
to pan. Dragging a node in 3D pins it at the new position; use **Unpin** or
**Reset layout** to release pins. 2D and 3D node positions persist per vault in
`localStorage`, keyed by the vault's resolved real path.

## External changes, conflicts, and file recovery

`fs.watch` triggers a debounced (300 ms) metadata diff against disk and passes
only changed files to `SynoraEngine.update()`. Clean open notes reload
automatically and deleted open notes close.

If an open note changes on disk while you have unsaved edits, Synora keeps your
text, disables normal Save, and displays a conflict banner with **Copy**,
**Reload** (confirmed), and **Overwrite** (confirmed against the observed
on-disk version). If the file was deleted on disk, you can recreate it at the
same path with your editor text.

When opening a vault, Synora checks for hidden leftover files from interrupted
saves (`.synora-tmp`) or case-only renames (`.synora-rename`) and offers
**Restore as note** (writing to a new non-conflicting filename) or **Reveal in
Finder**. Nothing is deleted automatically.

Notes that are non-UTF-8, have mixed line endings, lack write permission, have
extra hard links, or are owned by another user open read-only.

## Current limitations

- No syntax highlighting or autosave in the editor.
- No drag-and-drop moving of notes between folders, no multi-tab view, and no
  full-text vault search.
- YAML frontmatter diagnostics are not shown in the UI (run `synora build` or
  `getDiagnostics()` to inspect them).
- Containers nested deeper than 64 levels render as raw source in preview;
  checkboxes inside block quotes (`> - [ ]`) are not interactive.
- The window close dialog offers **Keep editing** or **Discard changes** (save
  before closing if you want to keep edits).
- Note duplication and copy/paste publish files via hard links to avoid
  overwriting competing files. On filesystems that do not support hard links
  (such as FAT32, exFAT, or some network/FUSE mounts), duplication fails safely
  with an error message without overwriting existing files.
