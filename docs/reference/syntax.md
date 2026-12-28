# Syntax and resolution reference

This document specifies how the synora engine parses Markdown, reads YAML
frontmatter, extracts and resolves `[[wiki-links]]`, and applies Unicode
normalization.

## Quick syntax reference

| Feature         | Supported syntax                                                       | Behavior                                                                                    |
| --------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Basic wiki-link | `[[Note]]`                                                             | Resolves by filename, then `title`, then `aliases` (NFC, case-sensitive)                    |
| Path wiki-link  | `[[Folder/Note]]`                                                      | Any `/` in the target forces root-relative path lookup only (without `.md`)                 |
| Display label   | `[[Note\|Label]]`                                                      | `Label` is stored for display and ignored during resolution                                 |
| Heading anchor  | `[[Note#Heading]]`                                                     | `Heading` is stored but not validated and creates no separate vertex                        |
| Combined link   | `[[Note#Heading\|Label]]`                                              | Splits on first unescaped `\|`, then first unescaped `#`                                    |
| Frontmatter     | `---` YAML 1.2 block on line 1                                         | Reads `title` (`string`), `aliases` (`string[]`), and `tags` (`string[]`)                   |
| Ignored regions | Code, HTML blocks, raw inline HTML, closed `%%comments%%`, link URLs   | Skipped; ordinary text between inline HTML tags (`<span>[[Note]]</span>`) is still searched |
| Formatting      | `**[[Note]]**`, `~~[[Note]]~~`, `==[[Note]]==`, tables, callout titles | Searched; formatting around a link never changes the link                                   |
| Key exceptions  | Whitespace is not trimmed; `.md` is not stripped; case is preserved    | `[[ Note ]]` does not match `Note.md`; `[[Note.md]]` does not strip `.md`                   |

## Standards and compatibility scope

synora builds on four external specifications without claiming full
compatibility with any of them:

| Area                     | External reference                                                                                                    | What synora implements                                                                                    |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Markdown                 | [CommonMark 0.31.2](https://spec.commonmark.org/0.31.2/)                                                              | Subset listed below: blocks, emphasis, links, images, code, raw HTML (`src/markdown/`).                   |
| GitHub Flavored Markdown | [GFM 0.29-gfm](https://github.github.com/gfm/)                                                                        | Tables, `~~strikethrough~~` and task list items, with the differences listed below.                       |
| YAML frontmatter         | [YAML 1.2](https://yaml.org/spec/1.2.2/)                                                                              | Parsed via the `yaml` package (`version: '1.2'`, `uniqueKeys: true`).                                     |
| Properties & wiki-links  | [Obsidian Properties](https://obsidian.md/help/properties), [Obsidian Internal links](https://help.obsidian.md/links) | Frontmatter placement, callouts (`> [!type]`), `%%comments%%`, `==highlight==`, and `[[...]]` link forms. |
| Unicode normalization    | [Unicode Standard Annex #15](https://www.unicode.org/reports/tr15/) (Unicode 18.0.0)                                  | Custom NFC and NFD from vendored UCD 18.0.0 tables (`src/unicode/`).                                      |

synora resolution and matching rules:

- Resolution priority is filename stem, then frontmatter `title`, then
  frontmatter `aliases` (or path-only when the target contains `/`).
- Matching is case-sensitive after NFC normalization.
- Ambiguity stops resolution at the current tier rather than falling through or
  picking a note arbitrarily.

## Supported Markdown subset

The core parser (`src/markdown/`) runs in two phases (block, then inline) and
produces one internal syntax tree with exact UTF-16 positions. The engine walks
this tree to extract wiki-links, `renameNote()` uses it to rewrite link targets,
and the desktop preview renders the same tree. The core does not render HTML,
and the tree is not part of the public API.

### Block constructs

| Construct            | Syntax                                                                                                                                                                                   | Wiki-link extraction                                                       |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Paragraphs           | Plain text outside other blocks                                                                                                                                                          | Searched                                                                   |
| ATX headings         | `#` through `######`                                                                                                                                                                     | Searched                                                                   |
| Setext headings      | Paragraph underlined with `===` or `---`                                                                                                                                                 | Searched                                                                   |
| Bullet lists         | `-`, `*`, `+` (with nesting; tight and loose lists)                                                                                                                                      | Searched                                                                   |
| Ordered lists        | `1.`, `1)` (with nesting; the start number is kept)                                                                                                                                      | Searched                                                                   |
| Task list items      | `- [ ] todo`, `- [x] done`, `- [X] done` (GFM)                                                                                                                                           | Item text searched; the marker is not text                                 |
| Block quotes         | `> Text`, nested `> >`, lazy continuation                                                                                                                                                | Prose searched; nested code skipped                                        |
| Obsidian callouts    | `> [!note]`, `> [!tip]+ Title`, `> [!warning]-`                                                                                                                                          | Title and body searched separately (see [Callout titles](#callout-titles)) |
| Tables               | GFM pipe tables with a delimiter row (`\|---\|:-:\|`)                                                                                                                                    | Every header and body cell searched (see [Tables](#tables))                |
| Comment blocks       | `%%` on its own line, closed by a later `%%`                                                                                                                                             | Skipped (see [Comments](#comments))                                        |
| Thematic breaks      | `***`, `---`, `___` (including spaced forms like `* * *`)                                                                                                                                | Ends paragraph; indented lines after become code                           |
| Fenced code blocks   | ` ``` ` or `~~~` (3+ chars), optional info string                                                                                                                                        | Skipped                                                                    |
| Indented code blocks | 4+ leading spaces in valid block context                                                                                                                                                 | Skipped                                                                    |
| HTML blocks          | All 7 CommonMark §4.6 start conditions (`<pre>`, `<script>`, `<style>`, `<textarea>`, `<!-- -->`, `<? ?>`, `<!X >`, `<![CDATA[ ]]>`, block tags like `<div>`, single complete tag lines) | Skipped                                                                    |

### Inline constructs

| Construct         | Syntax                                                            | Wiki-link extraction                                                      |
| ----------------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Plain text        | Unmarked text                                                     | Searched                                                                  |
| Wiki-links        | `[[Note]]` and the forms in [Wiki-link syntax](#wiki-link-syntax) | Extracted                                                                 |
| Emphasis, strong  | `*em*`, `_em_`, `**strong**`, `__strong__`                        | Content searched                                                          |
| Strikethrough     | `~~text~~` (exactly two `~`)                                      | Content searched                                                          |
| Highlight         | `==text==` (exactly two `=`)                                      | Content searched                                                          |
| Inline code       | Backtick code spans (`` `code` ``)                                | Skipped                                                                   |
| Markdown links    | `[text](destination "title")`                                     | Link text searched; destination and title skipped                         |
| Images            | `![alt](destination "title")`                                     | Alt text searched; destination and title skipped                          |
| Hard line breaks  | Two or more spaces or `\` before a line ending                    | Ends the line like a soft break                                           |
| Backslash escapes | `\x` before ASCII punctuation                                     | Treated as literal character (not a delimiter)                            |
| Raw inline HTML   | Open/close tags, comments, PIs, declarations, CDATA               | Tag/comment skipped; text between tags (`<span>[[Note]]</span>`) searched |
| Inline comments   | `%%hidden%%` within one paragraph, heading or cell                | Skipped                                                                   |

Invalid syntax (an unmatched delimiter, a malformed image, an invalid table, an
unclosed comment) stays ordinary text, so wiki-links in it are still extracted.

### Precedence

1. Block structure comes first: containers, fences, indented code, HTML blocks,
   comment blocks and tables. Inline syntax never crosses a block boundary, a
   table cell boundary or the end of a callout title line.
2. Nothing is recognized inside code blocks, HTML blocks, code spans, raw HTML
   or comments.
3. The inline scan runs left to right; the first opener wins among a backslash
   escape, a code span, an inline comment `%%` and raw HTML. A comment opener
   therefore also wins over a wiki-link: `[[A%%x%%B]]` is no link, and in
   `[[A %% B]] c %%` the link is inside the comment.
4. Links and images use the CommonMark bracket stack. `[[Note]](x)` is a
   Markdown link with text `[Note]`, not a wiki-link. An image inside link text
   does not cancel the enclosing link: `[[[A]]![](x)](x)` is a link whose text
   holds `[[A]]` (as in `commonmark.js` and cmark-gfm).
5. Within each inline range, wiki-link ranges are found first; `*`, `_`, `~`
   and `=` inside them are literal (`[[x|==y==]]` has label `==y==`). Emphasis
   then follows CommonMark §6.2, including the rule of three. Delimiters never
   pair across a code span, raw HTML, comment, wiki-link or link boundary, but
   may enclose one: `**Read [[Graph Theory]] today**` is strong text around a
   link.

### Wiki-links and the Markdown parser

The Markdown parser recognizes where a wiki-link starts and ends and emits an
opaque wiki-link node. Splitting it into target, heading and label and resolving
it happen in `src/knowledge/`. Wiki-links are found in paragraphs, headings,
list items, quotes, callout titles and bodies, table cells (excess cells
included), link text, image alt text and inside formatting. They are never
found in code, HTML or comments.

### Tables

Table start, rows and termination follow cmark-gfm. A table may interrupt a
paragraph and may appear in list items, quotes and callouts. The header and the
delimiter row need the same number of cells; then no pipe is required. A table
ends at a blank line, a lazy continuation line, indented code, a block quote, a
fence, an ATX heading, a thematic break, a list item, an HTML block start or a
comment block. Any other line is a body row, even
without a `|`. A lone `|` is not a row. Every source cell is kept: missing cells
stay missing and excess cells are kept and searched.

synora differs from GFM in how pipes split cells:

- An unescaped `|` inside a code span or a wiki-link does not split the cell:
  ``| `x|y` | [[A|b]] |`` has two cells, and `[[A|b]]` has target `A` and
  label `b`. GFM would split both.
- Inside a table cell only, `\|` inside a wiki-link is the label separator
  (Obsidian compatibility): `| [[Graph\|graph]] |` has target `Graph` and label
  `graph`. Outside tables the general grammar holds: `[[A\|B]]` has target
  `A|B`.
- Inside raw HTML in a cell, neither a wiki-link nor a backtick protects a `|`.
- Inside a code span in a cell, `\|` contributes `|` to the code text (GFM
  Example 200); positions still point into the original text.
- A callout marker line is never a table header.

`renameNote()` rewrites only the target and keeps `\|` and the label
byte-identical. It refuses a rename as `unrepresentable` when the new target
would change the table, for example when it contains `|` and the link is in a
cell.

### Comments

`%%…%%` comments follow Obsidian with one deliberate exception.

- An inline comment opens at `%%` and closes at the next `%%` in the same
  paragraph, heading, table cell or callout title. It may cross soft line breaks
  but never a block boundary.
- A comment block starts at a line (at most 3 spaces of indentation inside its
  container) that begins with `%%` and has no closing `%%` on the same line. It
  ends at the first `%%` on a later line of the same container. A lazy
  continuation line never continues a comment block.
- A comment block interrupts a paragraph and ends a table only when its closer
  exists.
- Comments pair left to right, so adding or removing one `%%` can change what
  is hidden in the rest of that paragraph. A comment block closes at the first
  `%%` on any later line of its container, however far away.
- Text after the closing `%%` on the same line is visible. It starts a new
  paragraph and is never a block start: after `%%`, `x` on the next line and
  `%% # h` on the line after, the text `# h` is shown as a paragraph.
- **An unclosed `%%` stays ordinary text** (deliberate synora rule). Obsidian
  hides the rest of the note; synora keeps it visible so that an accidental
  `%%` never removes the rest of a note or its links.
- Inside a comment nothing is recognized, including escapes: `%%a\%%` is a
  comment with content `a\`. `\%%` never opens a comment but may close one.
- Closed comments yield no wiki-link and no edge. `renameNote()` leaves comment
  bytes identical, so links inside a comment are not rewritten.
- The desktop app hides comments in View mode and shows them as source text in
  Edit mode.

### Callout titles

The rest of the `[!type]` line (after the marker and the optional `+` or `-`)
is the callout title. It is parsed as its own inline content, and its links are
extracted. The end of the title line is an inline boundary: an inline construct
opened on the title line never continues into the body. The block structure of
the first paragraph (continuation and lazy lines) is unchanged.

### Differences from CommonMark, GFM and Obsidian

| Behaviour                                            | synora                                               | Reference behaviour                                       |
| ---------------------------------------------------- | ---------------------------------------------------- | --------------------------------------------------------- |
| `~text~`                                             | Literal text; only `~~text~~` is strikethrough       | GFM: single `~` is also strikethrough                     |
| Unescaped `\|` in a code span or wiki-link in a cell | Does not split the cell                              | GFM: splits the cell                                      |
| [[A&#92;&#124;B]] in a table cell                    | Target `A`, label `B`                                | GFM: no wiki-links; Obsidian: same as synora              |
| Unclosed `%%`                                        | Ordinary text                                        | Obsidian: hides the rest of the note                      |
| Inline construct opened on a callout title line      | Ends at the end of the line                          | CommonMark: the title line is part of the first paragraph |
| `![[Note]]`                                          | A literal `!` plus a wiki-link (edge kept)           | Obsidian: embed                                           |
| Callout fold markers `+` / `-`                       | Parsed; the preview does not fold                    | Obsidian: folding                                         |
| Reference links, autolinks, character entities       | Not recognized; stay text (entities are not decoded) | CommonMark and GFM: recognized                            |
| Footnotes, block references, LaTeX, Mermaid          | Not recognized; stay text                            | Obsidian: recognized                                      |

Where `commonmark.js` 0.31.2 diverges from the CommonMark 0.31.2 spec, synora
follows the spec: lines like `<pre/>`, `<script/>`, `<style/>`, and
`<textarea/>` do not start an HTML block, tabs are accepted around inline link
destinations, and a trailing lone `\r` is treated as a line ending.

Per CommonMark §4.6, the entire start line of an HTML block belongs to that
block, so `<!-- c --> [[Note]]` produces no wiki-link. An unclosed HTML comment
or `<pre>` suppresses links until the end of its enclosing container or note.

### Changes to extracted links since v0.1.1-beta

The current parser recognizes more syntax than v0.1.1-beta, which read tables,
emphasis, images and `%%` as plain text. Wiki-links are the same as before
except in these cases:

- **Closed comments.** Links inside a closed `%%` comment are no longer
  extracted. Next to a closed comment, the hidden `%%` can change how the rest
  of the paragraph pairs: in ``%%`%% ` [[B]] ` [[C]]`` the comment hides one
  backtick, so `` ` [[B]] ` `` becomes a code span and `[[B]]` disappears, while
  in `` %%`%% [[B]] ` `` `[[B]]` now appears. Links that v0.1.1-beta hid inside a
  link destination or title can appear when a comment hides part of that link
  (`[a %%](u "%%[[B]]")` now yields `[[B]]`). After a closed comment block, the
  following lines are read by the ordinary block rules: an indented line becomes
  code (`%%\nx\n%%\n    [[A]]` yields no link), an HTML tag line starts an HTML
  block, and text after the closer becomes a paragraph or a table header.
- **Escaped pipes in tables.** `[[Graph\|graph]]` in a table cell now resolves
  to `Graph` instead of the unresolved target `Graph|graph`.
- **Callout titles.** A code span, raw HTML or link destination or title opened
  on the `[!type]` line no longer continues into the body, so links may appear
  or disappear in the first paragraph of such a callout.
- **Tables.** Cells are parsed separately, so a code span, raw HTML or link
  that crossed a cell or row boundary no longer hides links (and a backtick can
  now pair inside its cell instead of with a later one).
- **Images inside link text.** v0.1.1-beta read `![…](…)` as a link, which
  cancelled an enclosing link. Now `[[[A]]![](x)](x)` yields `[[A]]` inside the
  link text.

## Frontmatter and metadata

A note may begin on line 1 with a YAML 1.2 block delimited by `---` lines (no
leading blank lines; trailing spaces or tabs on delimiter lines are allowed, and
a leading UTF-8 BOM is stripped before detection):

```yaml
---
title: Graph Theory
aliases:
  - Graphs
  - Теорія графів
tags:
  - algorithms
  - mathematics
---
```

Supported fields:

| Field     | Expected type | Default when absent or invalid |
| --------- | ------------- | ------------------------------ |
| `title`   | `string`      | Filename without `.md`         |
| `aliases` | `string[]`    | `[]`                           |
| `tags`    | `string[]`    | `[]`                           |

Frontmatter rules:

1. All three fields are optional; synora ignores unrecognized fields. An empty
   or comment-only frontmatter block is valid and uses defaults without
   diagnostics.
2. Markdown `# Heading` lines never replace `title`. An explicit empty string
   (`title: ""`) is type-valid and kept as `""`.
3. `aliases` and `tags` must be YAML sequences whose elements are all strings;
   a single string, `null`, or a sequence containing an unquoted number or
   boolean rejects the whole field with an `invalid-field-type` diagnostic while
   keeping other valid fields.
4. Duplicate YAML keys, YAML syntax errors, or unparseable/excessively nested
   YAML blocks record `yaml-syntax-error`. Unterminated opening `---` records
   `unterminated-frontmatter` (the whole file is parsed as Markdown body). A
   non-mapping YAML value (list or scalar) records `metadata-not-a-mapping`.
5. Frontmatter diagnostics never abort a build: the note stays in the graph with
   fallback defaults and its body wiki-links are still extracted. See
   [robustness measurements](../testing/results.md#robustness-and-boundary-measurements)
   for observed YAML nesting depth behavior.

## Wiki-link syntax

The Markdown inline parser finds wiki-links in contiguous runs of plain text
and backslash escapes (`src/markdown/wiki-link-syntax.ts`) before it pairs
emphasis delimiters. A line break, code span, raw HTML, comment, image or
Markdown link boundary ends the run, so wiki-links never span lines and
`[[a [t](u) b]]` is no wiki-link. Emphasis delimiters inside a run are literal:
`[[a **b** c]]` has target `a **b** c`. `src/knowledge/wiki-links.ts` then
splits each wiki-link into target, heading and label.

### Simplified run-level grammar

After the Markdown inline parser resolves backslash escapes, code spans,
comments, links, images and raw HTML, a wiki-link matches the following grammar
within a single contiguous run (no line breaks):

```ebnf
wiki_link         = "[[" , inner , "]]" ;
inner             = reference , [ "|" , label ] ;
reference         = target , [ "#" , heading ] ;

target            = target_char , { target_char } ;   (* non-empty *)
heading           = { ref_char } ;                    (* may be empty *)
label             = { body_char } ;                   (* may be empty *)

target_char       = escaped_char | ( any_char - ( "[" | "]" | "|" | "#" ) ) ;
ref_char          = escaped_char | ( any_char - ( "[" | "]" | "|" ) ) ;
body_char         = escaped_char | ( any_char - ( "[" | "]" ) ) ;
escaped_char      = "\" , ascii_punctuation ;         (* unescaped to literal char *)
any_char          = ? any character in the inline run (excluding CR and LF) ? ;
ascii_punctuation = "!" | '"' | "#" | "$" | "%" | "&" | "'" | "(" | ")"
                  | "*" | "+" | "," | "-" | "." | "/" | ":" | ";" | "<"
                  | "=" | ">" | "?" | "@" | "[" | "\" | "]" | "^" | "_"
                  | "`" | "{" | "|" | "}" | "~" ;
```

When `[[` repeats before a closing `]]` in the same run, the collector resets to
the latest `[[` (so `[[outer [[Inner]]` extracts `[[Inner]]`).

## Link resolution algorithm

`LinkResolver` (`src/resolver/link-resolver.ts`) normalizes every indexed key
and queried target to NFC (Unicode 18.0.0) and compares keys with exact letter
case.

```mermaid
flowchart TD
  Start["Normalize target to NFC"] --> HasSlash{"Target contains '/'?"}
  HasSlash -->|Yes| PathTier["Look up root-relative path index (without .md)"]
  PathTier --> Evaluate

  HasSlash -->|No| FileTier["Tier 1: Look up filename index (without .md)"]
  FileTier --> FileFound{"Any match?"}
  FileFound -->|Yes| Evaluate
  FileFound -->|No| TitleTier["Tier 2: Look up frontmatter title index"]
  TitleTier --> TitleFound{"Any match?"}
  TitleFound -->|Yes| Evaluate
  TitleFound -->|No| AliasTier["Tier 3: Look up frontmatter aliases index"]
  AliasTier --> Evaluate

  Evaluate{"Candidate count at winning tier"}
  Evaluate -->|0| Unresolved["unresolved (no edge)"]
  Evaluate -->|1| Resolved["resolved (adds directed edge)"]
  Evaluate -->|2+| Ambiguous["ambiguous (no edge; sorted candidates)"]
```

Stopping at the first nonempty tier means an `ambiguous` match at a higher tier
(such as two files with the same filename) never falls through to `title` or
`aliases`.

| Status       | Condition                               | Graph effect                                                                                 |
| ------------ | --------------------------------------- | -------------------------------------------------------------------------------------------- |
| `resolved`   | Exactly 1 candidate at the winning tier | Adds directed edge `source -> target` (deduplicated per pair; self-links create a self-loop) |
| `unresolved` | 0 candidates                            | No edge; included in `getProblemLinks()`                                                     |
| `ambiguous`  | 2+ candidates at the winning tier       | No edge; included in `getProblemLinks()` with sorted `candidates`                            |

## Worked example

This five-note vault exercises each resolution tier:

```text
Overview.md
guides/Setup.md
Graph.md
Notes.md
archive/Notes.md
```

`Overview.md`:

```markdown
---
title: Vault Overview
tags:
  - index
---

Start with [[Setup]] or [[guides/Setup|the setup guide]].
Read [[Graph Basics]] and [[DFS Guide#Traversal|DFS]] (also [[DFS Guide]]).
Compare [[Notes]] and [[Missing Topic]].
```

`guides/Setup.md`:

```markdown
---
title: Setup Instructions
---

Back to [[Overview]].
```

`Graph.md`:

```markdown
---
title: Graph Basics
aliases:
  - DFS Guide
---

Core graph concepts.
```

`Notes.md` and `archive/Notes.md` contain plain text with no links.

### Expected link resolution

| Source            | Raw link                            | Winning tier | Status       | Target / candidates            |
| ----------------- | ----------------------------------- | ------------ | ------------ | ------------------------------ |
| `Overview.md`     | `[[Setup]]`                         | Filename     | `resolved`   | `guides/Setup.md`              |
| `Overview.md`     | `[[guides/Setup\|the setup guide]]` | Path         | `resolved`   | `guides/Setup.md`              |
| `Overview.md`     | `[[Graph Basics]]`                  | Title        | `resolved`   | `Graph.md`                     |
| `Overview.md`     | `[[DFS Guide#Traversal\|DFS]]`      | Alias        | `resolved`   | `Graph.md`                     |
| `Overview.md`     | `[[DFS Guide]]`                     | Alias        | `resolved`   | `Graph.md`                     |
| `Overview.md`     | `[[Notes]]`                         | Filename     | `ambiguous`  | `Notes.md`, `archive/Notes.md` |
| `Overview.md`     | `[[Missing Topic]]`                 | None         | `unresolved` | —                              |
| `guides/Setup.md` | `[[Overview]]`                      | Filename     | `resolved`   | `Overview.md`                  |

### Link occurrences vs. graph edges

`getLinks()` returns all 8 occurrences (6 `resolved`, 1 `ambiguous`, 1
`unresolved`). `getEdges()` deduplicates resolved pairs into 3 unique directed
edges:

- `Overview.md -> guides/Setup.md` (supported by 2 resolved links)
- `Overview.md -> Graph.md` (supported by 3 resolved links)
- `guides/Setup.md -> Overview.md` (supported by 1 resolved link)

`Notes.md` and `archive/Notes.md` remain isolated vertices.

```mermaid
graph LR
  Overview["Overview.md"] -->|"2 links, 1 edge"| Setup["guides/Setup.md"]
  Setup -->|"1 link, 1 edge"| Overview
  Overview -->|"3 links, 1 edge"| Graph["Graph.md"]
  Notes["Notes.md"]
  ArchiveNotes["archive/Notes.md"]
```

## Edge cases

### Parsing and extraction edge cases

| Input                                     | Behavior                                                               | Reason                                                                            |
| ----------------------------------------- | ---------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `[[Note \| Label]]`, `[[ Note ]]`         | Target keeps spaces (`"Note "`, `" Note "`)                            | Targets, headings, and labels are not trimmed                                     |
| `[[Note#A#B\|L]]`                         | Target `"Note"`, heading `"A#B"`, label `"L"`                          | Splits on first unescaped `\|`, then first unescaped `#`                          |
| `[[Note\|A#B]]`                           | Target `"Note"`, heading `null`, label `"A#B"`                         | `\|` splits before `#`, so `#` stays inside the label                             |
| `[[A\#B\|C\|D]]`                          | Target `"A#B"`, heading `null`, label `"C\|D"`                         | Escaped `\#` is literal; only the first unescaped `\|` splits                     |
| `\[[Note]]`                               | Not extracted                                                          | First `[` is escaped, so there is no opening `[[` pair                            |
| `[[]]`, `[[#Heading]]`, `[[ \|Label]]`    | `[[]]` and `[[#Heading]]` are ignored; `[[ \|Label]]` has target `" "` | Empty targets are ignored; whitespace is not trimmed                              |
| `[[Note#]]`, `[[Note\|]]`                 | Extracted with target `"Note"` and empty heading or label              | Only `target` must be non-empty                                                   |
| `[[outer [[Inner]]`                       | Extracts `[[Inner]]`                                                   | A second `[[` before `]]` resets the opening position                             |
| `[[Note]](1827)`                          | Not extracted                                                          | CommonMark parses this as a Markdown link with text `[Note]`                      |
| `` `[[Note]]` `` or fenced code block     | Not extracted                                                          | Inline code and code blocks are skipped                                           |
| `<!-- c --> [[Note]]`                     | Not extracted                                                          | Start line of a CommonMark HTML block belongs entirely to the block               |
| `<span>[[Note]]</span>`                   | Extracts `[[Note]]`                                                    | Text between raw inline HTML tags is normal prose                                 |
| `[[AT&amp;T]]`, `[[Note&#124;Label]]`     | Targets `"AT&amp;T"` and `"Note&"`                                     | Character entities are not decoded; `#` in `&#124;` splits like a plain character |
| `a %% [[Note]] %% b`                      | Not extracted                                                          | Closed comments are skipped                                                       |
| `a %% [[Note]]` (no closing `%%`)         | Extracts `[[Note]]`                                                    | An unclosed `%%` stays ordinary text                                              |
| \| [[Note&#92;&#124;Label]] \| in a table | Target `"Note"`, label `"Label"`                                       | Inside a table cell, an escaped pipe in a wiki-link is the label separator        |
| `**[[Note]]**`, `~~[[Note]]~~`            | Extracts `[[Note]]`                                                    | Formatting around a wiki-link does not change it                                  |
| `![[Note]]`                               | Extracts `[[Note]]`                                                    | Embeds are not supported; the `!` is literal text                                 |

### Resolution and Unicode edge cases

| Input / vault state                                                      | Behavior                                                             | Reason                                                                                                                                                  |
| ------------------------------------------------------------------------ | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `[[note]]` with `Note.md`                                                | `unresolved` (unless a note has `note` as filename, title, or alias) | Matching is case-sensitive after NFC normalization                                                                                                      |
| `[[Note.md]]` with only `Note.md`                                        | Does not match `Note.md`                                             | `.md` is not stripped; however, it matches a note whose literal stem, `title`, or alias is `Note.md` (for example, `Note.md.md` or `title: Note.md`)    |
| `[[/CS/Note]]`                                                           | `unresolved`                                                         | Contains `/`, so it uses path lookup; valid `NoteId`s never start with `/`                                                                              |
| `title: TCP/IP` or alias `TCP/IP`                                        | Cannot match via title or alias lookup                               | Any `/` in a target selects path-only lookup and skips filename, `title`, and `aliases` (the note remains linkable by filename, path, or another alias) |
| `[[Note\|either/or]]`, `[[Note#A/B]]`                                    | Matches `Note.md` normally                                           | `/` inside `#Heading` or `\|Label` is outside the target                                                                                                |
| `Notes.md` and `archive/Notes.md`                                        | `[[Notes]]` is `ambiguous`; `[[archive/Notes]]` is `resolved`        | Duplicate filenames tie at Tier 1; use a path target to disambiguate                                                                                    |
| `Caf\u00E9.md` (NFC, `U+00E9`) + `[[Cafe\u0301]]` (NFD, `U+0065 U+0301`) | `resolved`                                                           | Both sides normalize to NFC (Unicode 18.0.0) before lookup                                                                                              |
| Two distinct files whose names collide after NFC                         | Both stay separate vertices; links to that name are `ambiguous`      | Original `NoteId`s are preserved without merging vertices                                                                                               |

## Unicode normalization

Before matching, synora normalizes filenames, relative paths, `title`,
`aliases`, and wiki-link targets to NFC (Unicode 18.0.0, UAX #15):

- Canonically equivalent sequences match regardless of whether they were written
  precomposed (NFC) or decomposed (NFD).
- Normalization preserves letter case and never modifies original filenames,
  file bytes, or metadata values.
- Compatibility forms (NFKC and NFKD) are not used.
- Shared-tag relations compare `tags` as exact raw strings without Unicode
  normalization or case folding.
