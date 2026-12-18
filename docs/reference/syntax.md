# Syntax and resolution reference

This document specifies how the Synora engine parses Markdown, reads YAML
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
| Ignored regions | Fenced/indented code, inline code, HTML blocks, raw inline HTML tokens | Skipped; ordinary text between inline HTML tags (`<span>[[Note]]</span>`) is still searched |
| Key exceptions  | Whitespace is not trimmed; `.md` is not stripped; case is preserved    | `[[ Note ]]` does not match `Note.md`; `[[Note.md]]` does not strip `.md`                   |

## Standards and compatibility scope

Synora builds on four external specifications without claiming full
compatibility with any of them:

| Area                    | External reference                                                                                                    | What Synora implements                                                                |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Markdown                | [CommonMark 0.31.2](https://spec.commonmark.org/0.31.2/)                                                              | Structural subset needed to separate prose from code and HTML (`src/markdown/`).      |
| YAML frontmatter        | [YAML 1.2](https://yaml.org/spec/1.2.2/)                                                                              | Parsed via the `yaml` package (`version: '1.2'`, `uniqueKeys: true`).                 |
| Properties & wiki-links | [Obsidian Properties](https://obsidian.md/help/properties), [Obsidian Internal links](https://help.obsidian.md/links) | Frontmatter placement, callout marker syntax (`> [!type]`), and `[[...]]` link forms. |
| Unicode normalization   | [Unicode Standard Annex #15](https://www.unicode.org/reports/tr15/) (Unicode 18.0.0)                                  | Custom NFC and NFD from vendored UCD 18.0.0 tables (`src/unicode/`).                  |

Synora resolution and matching rules:

- Resolution priority is filename stem, then frontmatter `title`, then
  frontmatter `aliases` (or path-only when the target contains `/`).
- Matching is case-sensitive after NFC normalization.
- Ambiguity stops resolution at the current tier rather than falling through or
  picking a note arbitrarily.

## Supported Markdown subset

The core parser (`src/markdown/`) runs in two passes (block, then inline) to
find text eligible for wiki-link extraction and skip code and HTML. It does not
render Markdown to HTML.

### Block constructs

| Construct            | Syntax                                                                                                                                                                                   | Wiki-link extraction                                             |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| Paragraphs           | Plain text outside other blocks                                                                                                                                                          | Searched                                                         |
| ATX headings         | `#` through `######`                                                                                                                                                                     | Searched                                                         |
| Setext headings      | Paragraph underlined with `===` or `---`                                                                                                                                                 | Searched                                                         |
| Bullet lists         | `-`, `*`, `+` (with nesting)                                                                                                                                                             | Searched                                                         |
| Ordered lists        | `1.`, `1)` (with nesting)                                                                                                                                                                | Searched                                                         |
| Block quotes         | `> Text`, nested `> >`, lazy continuation                                                                                                                                                | Prose searched; nested code skipped                              |
| Obsidian callouts    | `> [!note]`, `> [!tip]+ Title`, `> [!warning]-`                                                                                                                                          | Synora AST node; marker stays in first paragraph and is searched |
| Thematic breaks      | `***`, `---`, `___` (including spaced forms like `* * *`)                                                                                                                                | Ends paragraph; indented lines after become code                 |
| Fenced code blocks   | ` ``` ` or `~~~` (3+ chars)                                                                                                                                                              | Skipped                                                          |
| Indented code blocks | 4+ leading spaces in valid block context                                                                                                                                                 | Skipped                                                          |
| HTML blocks          | All 7 CommonMark §4.6 start conditions (`<pre>`, `<script>`, `<style>`, `<textarea>`, `<!-- -->`, `<? ?>`, `<!X >`, `<![CDATA[ ]]>`, block tags like `<div>`, single complete tag lines) | Skipped                                                          |

### Inline constructs

| Construct         | Syntax                                              | Wiki-link extraction                                                      |
| ----------------- | --------------------------------------------------- | ------------------------------------------------------------------------- |
| Plain text        | Unmarked text                                       | Searched                                                                  |
| Inline code       | Backtick code spans (`` `code` ``)                  | Skipped                                                                   |
| Markdown links    | `[text](destination)`                               | Link text searched; destination skipped                                   |
| Backslash escapes | `\x` before ASCII punctuation                       | Treated as literal character (not a delimiter)                            |
| Raw inline HTML   | Open/close tags, comments, PIs, declarations, CDATA | Tag/comment skipped; text between tags (`<span>[[Note]]</span>`) searched |

### Intentional limitations and spec notes

- Tables, emphasis (`*em*`, `**strong**`), strikethrough, images, character
  entities (`&amp;`), autolinks, and reference links are intentionally outside
  the core parser subset and remain plain text, so wiki-links inside them are
  still extracted. In the desktop app, `markdown-it` and `markdown-it-mark`
  render emphasis, strikethrough, `==highlight==`, and tables in the preview
  layer only.
- Per CommonMark §4.6, the entire start line of an HTML block belongs to that
  block, so `<!-- c --> [[Note]]` produces no wiki-link. An unclosed HTML
  comment or `<pre>` suppresses links until the end of its enclosing container
  or note.
- Where `commonmark.js` 0.31.2 diverges from the CommonMark 0.31.2 spec, Synora
  follows the spec: lines like `<pre/>`, `<script/>`, `<style/>`, and
  `<textarea/>` do not start an HTML block, tabs are accepted around inline link
  destinations, and a trailing lone `\r` is treated as a line ending.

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

1. All three fields are optional; Synora ignores unrecognized fields. An empty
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

Wiki-links are extracted from contiguous runs of `text` and `escape` inline
nodes (`src/knowledge/wiki-links.ts`). A soft break, inline code span, inline
HTML node, or Markdown link boundary ends the run, so wiki-links never span
lines.

### Simplified run-level grammar

After the Markdown inline parser resolves backslash escapes, inline code, links,
and inline HTML into tokens, `extractWikiLinks()` matches the following grammar
within a single contiguous run of `text` and `escape` nodes (no line breaks):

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

| Input                                  | Behavior                                                               | Reason                                                                            |
| -------------------------------------- | ---------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `[[Note \| Label]]`, `[[ Note ]]`      | Target keeps spaces (`"Note "`, `" Note "`)                            | Targets, headings, and labels are not trimmed                                     |
| `[[Note#A#B\|L]]`                      | Target `"Note"`, heading `"A#B"`, label `"L"`                          | Splits on first unescaped `\|`, then first unescaped `#`                          |
| `[[Note\|A#B]]`                        | Target `"Note"`, heading `null`, label `"A#B"`                         | `\|` splits before `#`, so `#` stays inside the label                             |
| `[[A\#B\|C\|D]]`                       | Target `"A#B"`, heading `null`, label `"C\|D"`                         | Escaped `\#` is literal; only the first unescaped `\|` splits                     |
| `\[[Note]]`                            | Not extracted                                                          | First `[` is escaped, so there is no opening `[[` pair                            |
| `[[]]`, `[[#Heading]]`, `[[ \|Label]]` | `[[]]` and `[[#Heading]]` are ignored; `[[ \|Label]]` has target `" "` | Empty targets are ignored; whitespace is not trimmed                              |
| `[[Note#]]`, `[[Note\|]]`              | Extracted with target `"Note"` and empty heading or label              | Only `target` must be non-empty                                                   |
| `[[outer [[Inner]]`                    | Extracts `[[Inner]]`                                                   | A second `[[` before `]]` resets the opening position                             |
| `[[Note]](1827)`                       | Not extracted                                                          | CommonMark parses this as a Markdown link with text `[Note]`                      |
| `` `[[Note]]` `` or fenced code block  | Not extracted                                                          | Inline code and code blocks are skipped                                           |
| `<!-- c --> [[Note]]`                  | Not extracted                                                          | Start line of a CommonMark HTML block belongs entirely to the block               |
| `<span>[[Note]]</span>`                | Extracts `[[Note]]`                                                    | Text between raw inline HTML tags is normal prose                                 |
| `[[AT&amp;T]]`, `[[Note&#124;Label]]`  | Targets `"AT&amp;T"` and `"Note&"`                                     | Character entities are not decoded; `#` in `&#124;` splits like a plain character |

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

Before matching, Synora normalizes filenames, relative paths, `title`,
`aliases`, and wiki-link targets to NFC (Unicode 18.0.0, UAX #15):

- Canonically equivalent sequences match regardless of whether they were written
  precomposed (NFC) or decomposed (NFD).
- Normalization preserves letter case and never modifies original filenames,
  file bytes, or metadata values.
- Compatibility forms (NFKC and NFKD) are not used.
- Shared-tag relations compare `tags` as exact raw strings without Unicode
  normalization or case folding.
