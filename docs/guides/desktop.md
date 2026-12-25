# Desktop application guide

The synora desktop app reads and edits local `.md` files offline. It runs on
macOS (Apple Silicon) and, from v0.2.0-beta.0, on Linux (`.deb` for amd64 and
arm64); see [Getting started](getting-started.md#install-the-desktop-app) for
installation. This guide shows `dev` with the
[`examples/atlas`](https://github.com/AnnKuts/synora/tree/main/examples/atlas)
demo vault. The
[v0.1.1-beta release](../releases/v0.1.1-beta.md) adds conflict handling and
recovery to v0.1.0. Duplicate, Copy and Paste for notes, the expanded snippets,
the WebGL 2 check and the Linux build are on `dev` and planned for
v0.2.0-beta.0; they are not in a published build yet.

## Opening and creating vaults

When you launch synora without a directory argument, the welcome screen offers
**Open existing vault** (any folder where you have read/write access) and
**Create new vault** (a new empty folder or an existing empty folder).

### Starting the app from the CLI

With the [`synora` CLI](../reference/cli.md), open a vault from the terminal:

```sh
synora open .
synora open "$HOME/Documents/My Notes"
synora visualize "$HOME/Documents/My Notes"
```

`synora open` opens the vault in the layout you used last; `synora visualize`
opens it in **Graph** for this launch only and does not change the saved
layout. If synora is already running, the running window takes the request: it
comes to the front, asks about unsaved changes as usual and then opens the
folder. A request for the vault that is already open only switches the view and
keeps your unsaved edits, selection and history. The command returns as soon
as the app has started or received the request. See
[Launching the desktop app](../reference/cli.md#launching-the-desktop-app) for
how the CLI finds the app, and what it does when the app is missing or too old.

synora skips `.git`, `.obsidian`, `.synora` and `.trash` in the desktop app.
This keeps deleted copies in Obsidian's Trash from competing with live notes
when synora resolves a link.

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

synora remembers panel sizes, collapsed panels and the last layout mode.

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
`Cmd+D` / `Ctrl+D` outside text fields. synora creates `Name copy.md`,
`Name copy 2.md`, and so on without overwriting existing files. To copy a note
into another folder, choose **Copy** (`Cmd+C` / `Ctrl+C` outside text fields
with no text selected) and **Paste** (`Cmd+V` / `Ctrl+V` or via a folder's or
root's context menu). If the note has unsaved edits, synora asks you to save
before copying or cancel. Copies preserve metadata, links, BOM, and line
endings. Links targeting shared `title` or `aliases` may become `ambiguous`,
while filename links continue resolving to the original file.

Renaming a note from the explorer menu updates resolved wiki-links across the vault. Renaming is blocked if a note
linking to the target has unsaved edits. Deleting a note or folder asks for
confirmation and moves the item to the system Trash. Existing links to deleted
notes remain in text as `unresolved`.

## Note preview, formatting, and snippets

In **View** mode, synora renders headings, lists, task lists, block quotes,
Obsidian callouts (`> [!note]`, `> [!tip]+ Title`, `> [!warning]-`), code
blocks, inline formatting (bold, italic, `~~strikethrough~~`, `==highlight==`),
tables, Markdown links, and local vault images (`![alt](path)`). Resolved
wiki-links open the target note, unresolved links appear dashed, and ambiguous
links show candidate buttons. The preview renders the same syntax tree the
engine uses for links, so it finds exactly the same wiki-links as the graph.
See the [syntax reference](../reference/syntax.md#supported-markdown-subset)
for the supported Markdown.

- A single line break shows as a line break; a blank line starts a new
  paragraph.
- `%%comments%%` are hidden in **View** mode (no delimiters, no placeholder) and
  shown as plain source text in **Edit** mode, in both the **Notes** and the
  **Split** layout. Links inside comments are not part of the graph. An
  unclosed `%%` stays visible text.
- Clicking a task checkbox (`- [ ]`, `- [x]`) saves the note with exactly one
  character changed, also inside quotes and callouts.

The preview has these limits:

- Markdown links (`[text](https://…)`) are not clickable. Hover over the link
  text to see the address.
- Images load only from files inside the vault. A web address, or a file that
  cannot be loaded, shows the alt text (or the address when the alt text is
  empty).
- A wiki-link to a heading (`[[Note#Heading]]`) opens the note but does not
  scroll to the heading.
- Callout fold markers (`+`, `-`) are accepted, but callouts do not fold.

![Editing Dijkstra’s algorithm with Markdown headings, wiki-links and a Python code block](../assets/desktop-editor.png)

### Built-in snippets (Edit mode)

Type an abbreviation and press `Tab`, or open the searchable snippet menu with
`/` (at the start of a line or after a space or tab) or `Cmd+Shift+P` /
`Ctrl+Shift+P`. Abbreviations work at the start of a line or after a space or
tab; snippets are never inserted inside code, closed frontmatter or closed
comments.

| Abbreviation | Name                   | Where it works                                    | Inserts                                                          |
| ------------ | ---------------------- | ------------------------------------------------- | ---------------------------------------------------------------- |
| `;note`      | Note template          | Empty note only                                   | YAML frontmatter (`title`, `aliases`, `tags`) and a `#` heading  |
| `;meta`      | Frontmatter            | Very start of a note without frontmatter          | YAML frontmatter (`title`, `aliases`, `tags`)                    |
| `;link`      | Wiki link              | Anywhere                                          | `[[Note]]`                                                       |
| `;alias`     | Wiki link with label   | Anywhere                                          | `[[Note\|Label]]`                                                |
| `;anchor`    | Wiki link to a heading | Anywhere                                          | `[[Note#Heading]]`                                               |
| `;url`       | External link          | Anywhere                                          | `[text](https://example.com)`                                    |
| `;img`       | Image                  | Anywhere                                          | `![alt](image.png)`                                              |
| `;mark`      | Highlight              | Anywhere                                          | `==text==`                                                       |
| `;comment`   | Comment                | Anywhere                                          | `%%comment%%`                                                    |
| `;h`         | Heading                | Start of a line                                   | `## Heading`                                                     |
| `;todo`      | Checklist              | Start of a line                                   | Two `- [ ] Task` items                                           |
| `;callout`   | Callout                | Start of a line                                   | `> [!note] Title` and a `> Text` line                            |
| `;hidden`    | Comment block          | Start of a line                                   | A `%%` line, a comment line and a closing `%%` line              |
| `;hr`        | Divider                | Start of a line                                   | `***` and a blank line                                           |
| `;code`      | Code block             | Start of a line, also inside a quote or list item | A fenced code block with a language placeholder                  |
| `;table`     | Table                  | Start of a line, also inside a quote or list item | A two-column table with a header, a `--- \| ---` row and one row |
| `;quote`     | Quote                  | Start of a line, also inside a quote or list item | `> Quote`                                                        |
| `;ol`        | Numbered list          | Start of a line, also inside a quote or list item | `1. Item` and `2. Item`                                          |

"Anywhere" means anywhere outside code, frontmatter and comments. Inside a quote
or list item (after `> `, `- `, `* `, `+ ` or `1.`), `;code`, `;table`,
`;quote` and `;ol` continue every inserted line with the same prefix, so the
result stays inside the container. `;hr` inserts `***` rather than `---`, which
would turn the line above into a heading.

After inserting, `Tab` / `Shift+Tab` move between the placeholders and
`Escape` exits. In the snippet menu:

- type to search; abbreviations that start with your text come first;
- arrow keys, `Home`, `End`, `PageUp` and `PageDown` move between available
  entries, and `Enter`, `Tab` or a click inserts the active one;
- an entry that does not fit the current place is dimmed; choosing it shows
  the reason (for example "Only for an empty note.");
- `Escape` closes the menu and removes the `/` that opened it; `Shift+Tab`
  closes it and keeps the `/`.

The menu opens above the caret when there is not enough room below and stays
inside the editor, also when the window or the editor is resized. An inserted
snippet is one undo step.

![The snippet menu opened with a slash on an empty line, with Note template and Frontmatter dimmed because the note already has text and frontmatter](../assets/desktop-snippets.png)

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

Drag nodes in 2D to arrange related topics. In the screenshot below the notes
were arranged into topic groups and the layout was saved. The arrows follow
links in the notes.

![2D graph with Graph Theory selected between algorithms, networks and databases](../assets/desktop-graph-2d.png)

Switch to **3D** to orbit the graph by dragging. Scroll to zoom or right-drag
to pan. Dragging a node pins it in place. Use **Unpin** for one node or
**Reset layout** to release all pins. synora remembers each vault's 2D and
3D layouts separately.

### 3D needs WebGL 2

On `dev`, the 3D view is offered only where WebGL 2 works. Without it the
**3D** button is disabled and its tooltip says why (for example that WebGL 2 is
unavailable, disabled for this hardware or driver, or not available with
software rendering); the 2D graph works normally. If the 3D view cannot start,
or loses its graphics context while you use it, synora switches to 2D, shows a
short notice and keeps the graph state, your place and your unsaved edits. 3D
then stays off until you open a vault again.

## External changes, conflicts, and file recovery

When another app changes a note, synora updates the graph and reloads the
open note if you have no unsaved edits. If the other app deletes the note,
synora closes it.

The following recovery options are available in v0.1.1-beta and on `dev`.

If an open note changes on disk while you have unsaved edits, synora keeps your
text, disables normal Save, and displays a conflict banner with **Copy**,
**Reload** (confirmed), and **Overwrite** (confirmed against the observed
on-disk version). If the file was deleted on disk, you can recreate it at the
same path with your editor text.

When opening a vault, synora checks for hidden leftover files from interrupted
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
- See [the preview limits](#note-preview-formatting-and-snippets) for links,
  images, heading links and callout folding.
- The window close dialog offers **Keep editing** or **Discard changes** (save
  before closing if you want to keep edits).
- On `dev`, duplicating or pasting notes requires hard links. On unsupported volumes
  (such as FAT32, exFAT, or some network/FUSE mounts), synora reports an error and leaves existing files intact.
