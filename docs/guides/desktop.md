# Desktop application guide

Synora reads and edits local `.md` files offline. This guide shows `dev`
with an adapted example vault. The [beta](../releases/v0.1.1-beta.md) adds
conflict handling and recovery to v0.1.0. Duplicate, Copy and Paste for notes
are available only on `dev`.

## Opening and creating vaults

When you launch Synora without a directory argument, the welcome screen offers
**Open existing vault** (any folder where you have read/write access) and
**Create new vault** (a new empty folder or an existing empty folder).

After [linking the CLI](../reference/cli.md#setup), open the current folder or specify a vault path.

```sh
synora open .
synora open "$HOME/Documents/My Notes"
```

Synora skips `.git`, `.obsidian`, `.synora` and `.trash` in the desktop app.
This keeps deleted copies in Obsidian's Trash from competing with live notes
when Synora resolves a link.

## Workspace layout and modes

Choose **Notes** to read or edit, **Split** to keep the graph beside a note,
or **Graph** to explore the whole vault. In **Split**, the note pane sits next
to the graph and shows the note in **View** or **Edit** mode, as in **Notes**.
Drag the dividers to resize the panes.

In **Files**, folders appear first, followed by notes in alphabetical order.
A dot marks unsaved changes. Collapse the sidebar to give the note more room.
Use **Tags** to search tags or sort them by name or note count. Click a tag
in the sidebar or the note header to dim unrelated notes in the tree and graph.
Click the same tag again or clear the filter to reset it.

The note header shows the title, relative path, tags, **Back** and **View / Edit**.
Open the details panel from the toolbar to inspect the selection. For a node,
you'll see metadata, incoming and outgoing counts and neighbors. For an edge,
you'll see its direction, endpoints and the wiki-links behind it. Clear the
selection for vault totals.

Synora remembers panel sizes, collapsed panels and the last layout mode.

## Managing notes and folders

Right-click a folder in **Files** to create a note or subfolder there.
Right-click empty space to create one at the vault root. To locate an entry
on disk, right-click it and choose **Reveal in Finder** or **Show in folder**.

On `dev`, the **synora** menu also lets you create a root note or folder
and reveal the vault itself. Press `Cmd+N` / `Ctrl+N` to create a root note.
Click empty space in **Files** to clear the selection.

Choose **Edit** to change the Markdown. Press `Cmd+S` / `Ctrl+S` or click
**Save** in the note header on published builds or the editor footer on `dev`.
Saving updates the file and graph and returns you to **View**. If you leave
an unsaved note, choose **Save**, **Discard** or **Keep editing**.

![Dijkstra’s note menu with Rename, Duplicate, Copy and Delete actions on dev](../assets/desktop-file-explorer.png)

On `dev`, choose **Duplicate** from a note’s context menu or press
`Cmd+D` / `Ctrl+D` outside text fields. Synora creates `Name copy.md`,
`Name copy 2.md`, and so on without overwriting existing files. To copy a note
into another folder, choose **Copy** (`Cmd+C` / `Ctrl+C` outside text fields
with no text selected) and **Paste** (`Cmd+V` / `Ctrl+V` or via a folder's or
root's context menu). If the note has unsaved edits, Synora asks you to save
before copying or cancel. Copies preserve metadata, links, BOM, and line
endings. Links targeting shared `title` or `aliases` may become `ambiguous`,
while filename links continue resolving to the original file.

Renaming a note from the explorer menu updates resolved wiki-links across the vault. Renaming is blocked if a note
linking to the target has unsaved edits. Deleting a note or folder asks for
confirmation and moves the item to the system Trash. Existing links to deleted
notes remain in text as `unresolved`.

## Note preview, formatting, and snippets

In **View** mode, Synora renders headings, lists, task lists, block quotes,
Obsidian callouts (`> [!note]`, `> [!tip]+ Title`, `> [!warning]-`), code
blocks, inline formatting (bold, italic, `~~strikethrough~~`, `==highlight==`),
tables, links, and local vault images (`![alt](path)`). Remote image URLs are
not loaded. Resolved wiki-links open the target note, unresolved links appear
dashed, and ambiguous links show candidate buttons. The preview renders the
same syntax tree the engine uses for links, so it finds exactly the same
wiki-links as the graph. See the [syntax reference](../reference/syntax.md#supported-markdown-subset)
for the supported Markdown.

- A single line break shows as a line break; a blank line starts a new
  paragraph.
- `%%comments%%` are hidden in **View** mode (no delimiters, no placeholder) and
  shown as plain source text in **Edit** mode, in both the **Notes** and the
  **Split** layout. Links inside comments are not part of the graph. An
  unclosed `%%` stays visible text.
- Clicking a task checkbox (`- [ ]`, `- [x]`) saves the note with exactly one
  character changed, also inside quotes and callouts.

![Editing Dijkstra’s algorithm with Markdown headings, wiki-links and a Python code block](../assets/desktop-editor.png)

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

Search for `c` and choose **Code block** to insert a fenced example.

![Snippet search showing Checklist, Code block and Callout](../assets/desktop-snippets.png)

## Keyboard shortcuts

The table describes `dev`. The new note, duplicate, copy and paste shortcuts
for files are unavailable in the published builds.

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
mode, single-click selects a node, while double-click (or
**Open note**) opens it in Split mode. Opening a note centers the camera on its
neighborhood; **Fit** resets the view to the whole graph.

Toggle the tag icon above the graph to overlay dashed amber undirected curves
between notes sharing at least `N` tags (adjustable with `-` / `+`). Up to
3,000 tag relations are displayed at once, with a notice if more exist.

Drag nodes in 2D to arrange related topics. The groups below were arranged
by hand. The arrows follow links in the notes.

![2D graph with Graph Theory selected between algorithms, networks and databases](../assets/desktop-graph-2d.png)

Switch to **3D** to orbit the graph by dragging. Scroll to zoom or right-drag
to pan. Dragging a node pins it in place. Use **Unpin** for one node or
**Reset layout** to release all pins. Synora remembers each vault's 2D and
3D layouts separately.

## External changes, conflicts, and file recovery

When another app changes a note, Synora updates the graph and reloads the
open note if you have no unsaved edits. If the other app deletes the note,
Synora closes it.

The following recovery options are available in v0.1.1-beta and on `dev`.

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
- The UI omits YAML frontmatter diagnostics. Run `synora build .` in the vault
  to see the diagnostic count or use [getDiagnostics()](../reference/api.md#getdiagnostics) for details.
- Containers nested deeper than 64 levels render as raw source in preview.
- A list item that holds only a comment shows an empty bullet in View mode.
- Callout fold markers (`+`, `-`) are accepted but callouts do not fold.
- The window close dialog offers **Keep editing** or **Discard changes** (save
  before closing if you want to keep edits).
- On `dev`, duplicating or pasting notes requires hard links. On unsupported volumes
  (such as FAT32, exFAT, or some network/FUSE mounts), Synora reports an error and leaves existing files intact.
