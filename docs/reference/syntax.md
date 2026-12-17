# Syntax and resolution reference

This document specifies the Markdown subset, YAML frontmatter rules, wiki-link
syntax, link resolution priority, and Unicode normalization rules implemented by
the Synora engine.

## Standards used

| Aspect                  | Specification                                                                                                | Role in Synora                                                               |
| ----------------------- | ------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| Markdown                | [CommonMark 0.31.2](https://spec.commonmark.org/0.31.2/)                                                     | Structural parsing to distinguish prose from code and HTML.                  |
| YAML frontmatter        | [YAML 1.2](https://yaml.org/spec/1.2.2/)                                                                     | Frontmatter syntax and scalar/sequence types.                                |
| Note properties & links | [Obsidian Properties](https://obsidian.md/help/properties), [Internal links](https://obsidian.md/help/links) | Frontmatter placement (`title`, `aliases`, `tags`) and `[[...]]` link forms. |
| Unicode normalization   | [Unicode Standard Annex #15](https://www.unicode.org/reports/tr15/) (Unicode 18.0.0)                         | NFC and NFD normalization for name and link matching.                        |

Resolution priorities, `title` matching, and case sensitivity are Synora's own
rules and do not aim to mirror Obsidian verbatim.

## Supported Markdown subset

Synora's core parser (`src/markdown/`) parses documents in two passes (block,
then inline) to locate text eligible for wiki-link extraction and skip code and
HTML.

### Block constructs

| Construct            | Syntax                                                                                                                                                                                   | Wiki-link extraction                             |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| Paragraphs           | Plain text outside other blocks                                                                                                                                                          | Searched                                         |
| ATX headings         | `#` through `######`                                                                                                                                                                     | Searched                                         |
| Setext headings      | Paragraph underlined with `===` or `---`                                                                                                                                                 | Searched                                         |
| Bullet lists         | `-`, `*`, `+` (with nesting)                                                                                                                                                             | Searched                                         |
| Ordered lists        | `1.`, `1)` (with nesting)                                                                                                                                                                | Searched                                         |
| Block quotes         | `> Text`, nested `> >`, lazy continuation                                                                                                                                                | Text searched; nested code skipped               |
| Obsidian callouts    | `> [!note]`, `> [!tip]+ Title`, `> [!warning]-`                                                                                                                                          | Marker stays in first paragraph; text searched   |
| Thematic breaks      | `***`, `---`, `___` (including spaced forms like `* * *`)                                                                                                                                | Ends paragraph; indented lines after become code |
| Fenced code blocks   | ` ``` ` or `~~~` (3+ chars)                                                                                                                                                              | Skipped                                          |
| Indented code blocks | 4+ leading spaces in valid block context                                                                                                                                                 | Skipped                                          |
| HTML blocks          | All 7 CommonMark §4.6 start conditions (`<pre>`, `<script>`, `<style>`, `<textarea>`, `<!-- -->`, `<? ?>`, `<!X >`, `<![CDATA[ ]]>`, block tags like `<div>`, single complete tag lines) | Skipped                                          |

### Inline constructs

| Construct         | Syntax                                              | Wiki-link extraction                                                      |
| ----------------- | --------------------------------------------------- | ------------------------------------------------------------------------- |
| Plain text        | Unmarked text                                       | Searched                                                                  |
| Inline code       | Backtick code spans (`` `code` ``)                  | Skipped                                                                   |
| Markdown links    | `[text](destination)`                               | Link text searched; destination skipped                                   |
| Backslash escapes | `\x` before ASCII punctuation                       | Unescaped char treated as literal text                                    |
| Raw inline HTML   | Open/close tags, comments, PIs, declarations, CDATA | Tag/comment skipped; text between tags (`<span>[[Note]]</span>`) searched |

### Parser notes and edge cases

- Tables, emphasis (`*em*`, `**strong**`), strikethrough, images, character
  entities (`&amp;`), autolinks, and reference links remain plain text in the
  core parser, so wiki-links inside them are still extracted. The desktop app's
  preview layer separately uses `markdown-it` and `markdown-it-mark` to render
  emphasis, strikethrough, `==highlight==`, and tables.
- Per CommonMark, the entire start line of an HTML block belongs to the block,
  so `<!-- c --> [[Note]]` yields no wiki-link. An unclosed HTML comment or
  `<pre>` suppresses links until the end of its enclosing container or note.
- Lines like `<pre/>` (and `<script/>`, `<style/>`, `<textarea/>`) do not start
  an HTML block per CommonMark 0.31.2, even though `commonmark.js` 0.31.2 treats
  them differently. Tabs around inline link destinations are accepted per the
  spec.

## Frontmatter and metadata

A note may start on line 1 with a YAML 1.2 block delimited by `---` lines (no
leading blank lines; a UTF-8 BOM is stripped before detection):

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

Validation rules:

1. All three fields are optional; unrecognized fields are ignored.
2. Markdown `# Heading` lines never replace `title`.
3. If `aliases` or `tags` contains a non-string element (for example, an
   unquoted YAML number or boolean), the entire field is ignored and an
   `invalid-field-type` diagnostic is recorded.
4. If the frontmatter block has a YAML syntax error, is unterminated, or is not
   a YAML mapping, a diagnostic is recorded (`yaml-syntax-error`,
   `unterminated-frontmatter`, or `metadata-not-a-mapping`), metadata falls back
   to defaults, and the note body is still parsed for wiki-links.
5. YAML nesting up to ~500 levels parses normally; around 1,000 levels, the
   `yaml` library reports `yaml-syntax-error` without crashing the engine.

## Wiki-links and link resolution

### Supported formats

| Format             | Example                     | Meaning                                                                     |
| ------------------ | --------------------------- | --------------------------------------------------------------------------- |
| `[[Note]]`         | `[[Algorithms]]`            | Link by filename, `title`, or `alias`                                       |
| `[[Folder/Note]]`  | `[[CS/Algorithms]]`         | Link by root-relative path without `.md`                                    |
| `[[Note\|Label]]`  | `[[Algorithms\|Алгоритми]]` | Custom display label (ignored during resolution)                            |
| `[[Note#Heading]]` | `[[Algorithms#Sorting]]`    | Heading anchor (recorded, not validated, does not create a separate vertex) |

### Parsing rules

- Targets, headings, and labels are taken verbatim without whitespace trimming.
  `[[Note | Label]]`, `[[Note #Heading]]`, and `[[ Note ]]` keep their spaces
  and remain `unresolved` for `Note.md`.
- Links split on the first unescaped `|` (label), then the first unescaped `#`
  (heading), so `[[Note#A#B|L]]` has target `Note`, heading `A#B`, and label
  `L`. Escaped `\|` and `\#` do not split the link.
- A soft break, inline code span, or inline HTML ends the text run, so
  wiki-links never span lines. Empty targets (`[[]]`, `[[|L]]`, `[[#H]]`) and
  unescaped `[` or `]` inside a target are not extracted.
- `[[Note]](1827)` is parsed as a CommonMark inline link with text `[Note]`, not
  a wiki-link.
- Character references stay literal: `[[AT&amp;T]]` has target `AT&amp;T`, and
  `#` or `|` inside a numeric entity splits like a normal character
  (`[[Note&#124;Label]]` produces target `Note&`).

### Resolution priority

1. If the target contains `/` (in the target itself, not in `#Heading` or
   `|Label`), look up **only** by root-relative path without `.md`.
   - Consequence: a `title` or `alias` containing `/` (such as `TCP/IP`) cannot
     be matched by any wiki-link.
   - Written `.md` extensions and leading slashes are not stripped:
     `[[Note.md]]` and `[[/CS/Note]]` remain `unresolved`.
2. Otherwise, check tiers in order and **stop at the first tier with at least
   one match**:
   1. Filename without `.md`
   2. Frontmatter `title`
   3. Frontmatter `aliases`

Outcome statuses:

| Status       | Condition                               | Graph effect                                                                                 |
| ------------ | --------------------------------------- | -------------------------------------------------------------------------------------------- |
| `resolved`   | Exactly 1 candidate at the winning tier | Adds directed edge `source -> target` (deduplicated per pair; self-links create a self-loop) |
| `unresolved` | 0 candidates                            | No edge; included in `getProblemLinks()`                                                     |
| `ambiguous`  | 2+ candidates at the winning tier       | No edge; included in `getProblemLinks()` with sorted `candidates`                            |

## Unicode normalization

Before matching, Synora normalizes filenames, relative paths, `title`,
`aliases`, and wiki-link targets to NFC (Unicode 18.0.0, UAX #15):

- Canonically equivalent sequences match (for example, `Café.md` using `U+00E9`
  matches `[[Café]]` using `U+0065 U+0301`).
- Matching remains case-sensitive (`Note` and `note` are distinct).
- Original filenames, file contents, and metadata values are never modified.
- If two distinct files collide after NFC normalization at the same tier, both
  stay separate vertices and links to that name become `ambiguous`.
- Compatibility forms (NFKC, NFKD) are not used.
- Shared-tag relations (`EXT-06`) compare tags as exact raw strings without
  Unicode normalization or case folding.
