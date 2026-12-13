# Early Final Feedback - Synora

**Graded commit:** `b896c3167a85c3112ed42f88b20970771bd10bf9` ("Merge pull request #3 from AnnKuts/dev") of 2026-12-08

**Previous report:** midterm feedback, graded commit `8e4d81a` of 2026-11-23

*A Ukrainian translation, made by a large language model (LLM), is attached (`EARLY_FINAL_FEEDBACK.uk.pdf`); this English version is the primary one.*

This is an early final report. It grades the project as the final grading would, and it gives an estimated grade. You can accept the estimate, or improve the project and submit again by the final deadline. Every finding below was measured on the graded commit, and a recommendation that we did not try says so. The commands and inputs are next to each finding.

**How to read this report.**

- **Section N** is a section of this report; **design doc 4.2** is a section of your design document in the Markdown files of the graded commit (version 0.4).
- **Sabotage:** a bug we put into a copy of your code on purpose, to see whether your tests notice it. The sabotages are numbered (for example, "sabotage 31"); Section 14 lists them, and Appendix B has their diffs. The **check test** of a sabotage that your tests did not catch is a test that we wrote: it passes on your code and fails on that sabotage (Appendix C).
- **Hypothesis test (H1, H2, …):** a test we wrote for a bug we suspected in your code. It fails on the commit we graded. (This is not the Hypothesis library.) **Bug 2** is the confirmed bug that hypothesis test H2 shows (Section 15).
- **Probe:** a small program or command we ran on your code; its output is shown next to the finding.
- **Mutant:** a small automatic change to your code (for example, `<` becomes `<=`). A mutant is *killed* when a test fails, and it *survives* when all tests still pass (Section 13).
- **Oracle:** an independent source of the expected answer for a test: a reference implementation, an official test file or a simpler model.
- **Differential test:** a test that gives the same input to your code and to an oracle, and compares the results.
- **Throwaway change:** a small change we made on a copy of your code to try a recommendation. It is not a fix we ask you to copy.
- **Tried / not tried:** whether we tried a recommendation on a copy of your code. A "tried" recommendation states what it changed.
- **Cluster (A, B, …):** a group of findings with one design cause (Section 6).
- **Vault:** the folder of Markdown notes that you pass to `build()`.
- **Lookup tier:** a level at which the resolver looks for the target of a link: path, file name, title or alias.
- **Support of an edge:** the number of links that make one edge of the graph.
- **Items of the midterm report:** its five priorities are numbered *Priority 1* to *Priority 5*, and its four proposed properties are named *PP1* to *PP4* (Section 2 gives the status of each).
- **Mutant classes** (Section 13): *real gap:* behaviour that matters changes, but no test fails; *equivalent (unverified):* we expect that no input can show the change, but we did not check it by running the mutant; *defensible:* you can reasonably leave it; *not reviewed:* outside the survivors that we classified.
- **Line endings and special characters:**
  - *CRLF* (carriage return and line feed) is the Windows line ending, *LF* (line feed) is the Unix one, and *CR* (carriage return) alone is the old Mac one.
  - *BOM* (byte order mark) is the character `U+FEFF` at the start of a file.
  - The null character (*NUL*) has the code 0, and `U+FFFD` is the replacement character for invalid bytes.
  - A *lone surrogate* is one half of a UTF-16 surrogate pair (a code unit from `U+D800` to `U+DFFF`) without the other half. A JavaScript string can hold it, but it is not valid text, and a file system cannot store it.
- **Unicode terms:** *NFD* and *NFC* are the normalisation forms D (decomposed) and C (composed). The Unicode Standard Annex (*UAX*) #15 defines them. The *BMP* is the Basic Multilingual Plane, the code points up to `U+FFFF`; emoji are outside it.
- **Design doc ids:** a user story (*US*) has an id such as *US-11*, an acceptance criterion (*AC*) has an id such as *AC-11.8*, and an extension (*EXT*) has an id such as *EXT-01*. All three are ids of your design doc.
- **Invariant, invariant check:** an invariant is a rule that must hold after every operation (for example, that two maps hold the same keys). An invariant check is code or a test that checks it.
- **Work count:** a test that counts how many times the code does a step (for example, how many keys the resolver normalises) instead of measuring time.
- **Backtracking:** the way a regular expression engine tries one way to match a text and, after a failure, tries the other ways; with an ambiguous pattern, the number of ways can double with every word.

## 1. Executive Summary

- **Core size:** 2,678 lines in core files (requirement ≥ 3,000). Appendix A lists every file of `src` and says whether it is counted.
- **Mutation score (grader-run):** 89.2 % over 2,933 mutants in the whole core, without the TypeScript checker (2,479 killed, 137 timeouts, 290 survived, 27 without coverage). Stryker ran 19 more mutants that ended with a runtime error, and the score leaves them out. Your own configuration (`src/graph` only) gives 88.0 % over 200 mutants (Section 13).
- **Manual sabotage:** 21 of 29 new sabotages caught (numbers 23 to 52; number 48 repeats a midterm sabotage and is not counted). Every sabotage of the midterm report is caught now, including the four that were not caught then.
- **Confirmed bugs:** 7 new (Bugs 2 to 8). The midterm bug (Bug 1) is fixed.
- **Summary:** You did most of what the midterm report asked for.
  - Still open: mutation testing on the whole core, one owner for note ids, the frontmatter property PP3 and the code-style points.
  - Done in part: the tests of the written rules and of the negative scenarios (Section 2).
  - Done: you built the three recommended extensions (block quotes with callouts, HTML, and note renaming) and the two planned components (incremental update and Unicode normalisation). You also wrote down the open link rules and fixed the deep-nesting bug at its design cause.
  - Done in the tests: every property now has a fixed seed, most array generators have `size: 'max'`, and the resolver fuzz test and the wiki-link comparison with commonmark.js exist.

  The oracles are independent where it matters. commonmark.js checks the parser on 347 official examples and on generated documents. The official `NormalizationTest.txt` (20,171 lines) checks the normalisation. A fresh `build()` after every step checks the incremental update and the rename. In our own runs we compared 287,102 generated documents with commonmark.js, 41,304 incremental updates with a rebuild, and 4,884 renames with a rebuild and with the original bytes. We did not find a wrong result on ordinary input, except the order of two lists after `update()` (Bug 6).

  The findings are in edge cases and error paths. There are seven bugs:

  - Bug 2: one note can freeze `build()` for the whole folder. An HTML open tag whose attributes are separated by two spaces makes the regular expression backtrack exponentially.
  - Bug 3: `renameNote` writes files before it checks everything that the follow-up step needs.
  - Bug 4: `renameNote` corrupts the vault when two calls run at once.
  - Bug 5: `renameNote` reports a vanished file with the wrong cause.
  - Bug 6: after `update()`, the isolated notes and the components come in a different order than after `build()`, although the README states the order.
  - Bug 7: `renameNote` refuses a destination with a NUL character with the wrong error.
  - Bug 8: `renameNote` accepts a destination with a lone surrogate and then differs from a rebuild.

  Eight of our 29 new sabotages were not caught (Section 14). One of them breaks the rule of design doc 4.5 that the work of an update does not depend on the number of notes. Another breaks the rule of design doc 4.2 that unclosed HTML constructs are not scanned again and again. The mutation run is still limited to `src/graph`.

### Estimated grade

If we assigned the grade today, it would be about **85–90**. Your tests are strong and most midterm advice was taken. Two promises of the design doc do not hold yet: linear work for inline HTML, which a regular expression breaks, and a bounded amount of work in `update()`, which no test checks. The rename failure paths are also untested at their edges.

The range is deliberately approximate: the final grade is set at the end of the course, on the same scale for every project, and may differ. It rests on these considerations:

- **Bug 2 and sabotages 31 and 36** (Section 15, Section 14): a regular expression for HTML open tags backtracks exponentially, and your tests do not count the work that the design doc says is small. A 77-character note takes seconds, and one such note stops `build()` for the folder. The time grows about 4 times with every 2 more words.
  - Neither sabotage was caught. Sabotage 31 makes the update path rebuild its reverse index, and sabotage 36 makes the inline parser search for the HTML terminator again at every `<`.
  - The design doc says that the work is small in both places (Section 9, "Performance and resource limits").
  - Correct testing: a fuzz test whose generator builds tags with many attributes and different whitespace, with a time budget per parse, and a work-count test for each step whose work the design doc bounds.
- **Bugs 3, 5, 7 and 8, and sabotages 42, 50, 51 and 52** (Section 15, Section 14): `renameNote` has error and edge paths that your tests do not reach.
  - Examples: a file name that `build()` accepts and `update()` rejects, a file name that `update()` accepts and `renameNote` rejects, and a vanished source file.
  - More examples: a destination with a NUL character or a lone surrogate, a destination below a symbolic link, the wrong id in an error, the renamed note changed on disk, and `<` in a new name.
  - Correct testing: widen the rename property to the names that `build()` accepts, and add one test for each rename failure that the design doc lists, with destinations that a file system cannot hold.
- **Bug 4** (Section 15): two calls of `renameNote` at the same time corrupt the vault. Correct testing: one test that starts two operations together with `Promise.allSettled` and accepts a rejection of one call, and a written rule for concurrent calls.
- **Bug 6** (Section 15): after `update()`, `getIsolatedNotes()` and `getWeaklyConnectedComponents()` list the notes in the order in which they were added, and the README says `NoteId` order. Your update differential test sorts these lists before it compares them (Section 9, "The comparison layer"). Correct testing: compare the lists as arrays, as the midterm report advised.
- **Sabotage 49** (Section 14): the error for two unknown notes in `findShortestPath` names the wrong one, although the README states the rule. Correct testing: a negative test that checks the id in the message.
- **Sabotage 38** (Section 14): diagnostic positions of a frontmatter block with CRLF line endings are not checked against the text. Correct testing: a negative scenario for frontmatter errors with each line ending.
- **Test architecture** (Sections 9, 10, 12, 13): the rename planner has no unit test of its own. The rename generator never produces the inputs of Bugs 3, 7 and 8, and the Markdown generator never produces the input of Bug 2. Your engine and rename tests check the error of an unknown note by its class only. Mutation testing still covers only `src/graph`.
- **Strengths** (Section 16): the independent oracles, the comparison of `update()` and `renameNote` with a fresh `build()`, the seeded properties with `size: 'max'`, and the work you did on the midterm items.

What the estimate is for: a direction for improving the project beyond the listed findings. The final grading runs the whole process again: fresh sabotages, a new search for bugs, mutation testing and comparisons with the reference on new inputs. Fixing only the listed findings is therefore not enough. You can run the same kinds of checks yourself, with LLM help if you like, before the final submission.

## 2. Since the Previous Report

**The scope we graded.** The claimed scope is design doc version 0.4 as committed in `docs/design/*.md` at the graded commit, including its testing strategy (5.1 to 5.4), plus the extensions built after the midterm report. We understood the extensions (EXT-01 to EXT-03) as follows (design doc 1.3, 2.3, 3.2, 4.7):

- **EXT-01:** block quotes with lazy continuation, Obsidian callouts (`> [!note]+`), thematic breaks and setext headings. Wiki links in code inside quotes, and in an indented line after a thematic break or a setext heading, are ignored.
- **EXT-02:** HTML blocks of the seven CommonMark start conditions and raw inline HTML (tags, comments, processing instructions, declarations, CDATA). Wiki links inside them are ignored.
- **EXT-03:** `renameNote(from, to)`, which moves a note file and rewrites every wiki link that resolved to it, with checks before any write.
- The planned minimum viable product (MVP) components US-11 (incremental `update()`) and US-12 (own NFC and NFD normalisation from the Unicode 18.0.0 files, and name matching after NFC).
- Also in 0.4: the clarified link rules (design doc 3.4), `getDiagnostics()`, and a "state of the implementation" part in design doc 5.4.

Compared with the first committed Markdown version of the design doc (version 0.3, from 2026-11-10), every sentence is still there. That version agrees with the original 0.2.2 documents (`docs/design/original/`) except for the title page and two sentences that the Markdown turned into list items. Version 0.4 differs from version 0.3 in the version row, the date row and one link line that was extended, and it adds the new content listed above. So no goal of the first version was narrowed or weakened. Design doc 5.4 states openly that mutation testing covers only `src/graph` (Section 13).

One consequence concerns the Markdown subset. The midterm accepted as a trade-off that code inside constructs outside the subset reads as text. That trade-off now covers fewer constructs: block quotes, thematic breaks, setext headings and HTML are inside the subset. The constructs that stay outside are tables, emphasis, images, hard line breaks, character references, autolinks and link reference definitions (design doc 3.2).

| Item | Title | Status | Evidence | Now in |
| :--- | :--- | :--- | :--- | :--- |
| Bug 1 | Deep list nesting overflows the stack and `build()` rejects | Fixed | Hypothesis test H1 passes (3,000 levels). Lists, quotes and mixed nesting from 3,000 to 300,000 levels, and 18 other classes of repeated input up to 1,000,000, parse and build without error through the library and the command-line interface (CLI) | |
| Cluster A | Two tree walks recurse once per level | Fixed | The block parser's tree conversion and the link collector use explicit stacks (`wiki-links.ts:visitBlocks`); the collector's `switch` now ends in a `never` check, so a new node type fails to compile | |
| Cluster B | Rules for note ids and their order exist in several copies | Not fixed | The code-unit order is still written four times (`byCodeUnits` in `link-resolver.ts:17` and `knowledge-graph.ts:14`, an inline comparator in `graph-builder.ts:10` and `markdown-scanner.ts:95`). The midterm's check for the `.md` pattern still finds nothing in two of its three copies (Section 6). The scanner, `update()` and `renameNote` apply three different rules for a valid note path (Bug 3) | Section 6, cluster B |
| Cluster C | Types allow states that the program never builds | Not taken up | `GraphModel` still keeps four maps that must agree, `tier` is still next to `link`, and `ListItemNode` is still in `BlockNode`. The invariant check that we suggested was added for `KnowledgeGraph` (`tests/engine/support/consistency.ts`, 18 calls in tests) | Section 6, cluster C |
| Sabotages 1–6, 10–12, 14–22 | Sabotages that the midterm suite caught | Still caught | 18 of 18 caught on the graded commit. 9 of the 22 midterm patches no longer apply because the code moved; we ported them by hand with the same intent | |
| Sabotages 7, 8, 9, 13 | Emoji offsets, heading split at the last `#`, links in a broken YAML block, `/` in a label | Fixed | All four are caught now (wiki-links emoji and heading tests, the frontmatter test, the resolver test) | |
| PP1 | Wiki-link extraction compared with commonmark.js | Done | `robustness.property.test.ts` compares the collector with the text runs of the commonmark.js tree; 14 % of generated documents are skipped for escaped delimiters (Section 8) | |
| PP2 | Span property with emoji, headings, labels | Done | `wiki-links.property.test.ts`: 96 % of generated links have characters outside the Basic Multilingual Plane (BMP) | |
| PP3 | Frontmatter written by the `yaml` library reads back unchanged | Not done | Not in `tests/`. We ran it once: 2,000 generated records, 0 mismatches | |
| PP4 | Every declared name is reachable by a link | Partly done | The `/` rule is decided and tested, and one hand-written rename test covers escaped hostile names. The resolver fuzz draws hostile names but gives the resolver their raw targets, so it does not write them as escaped link text, which PP4 describes | Section 9 |
| Decisions to write down | Whitespace, `/`, `(`, character references, `build()` errors, unknown ids | Done | Design doc 3.4 "Уточнення правил" and README state each rule; the unknown-ids rule of `findShortestPath` is stated but not tested (Section 12) | |
| API design: `NoteId`, positions, order of results | Plain strings for ids; undocumented order | Not taken up | `NoteId` is still `string`; the order of notes and links is now documented, but two lists do not follow it after `update()` (Bug 6); the order of edges and neighbours is declared outside the contract | Section 6, "API design"; Section 15, Bug 6 |
| Code style (midterm Section 5) | Casts; ids of a log that is not in the repository; the units of the `LineCursor` fields; the borrowed parsing algorithm that no comment names; literals that repeat `CODE_INDENT` | Not fixed | None of the five points changed. 32 lines of `src` contain a cast (about 30 at the midterm), and 14 mentions of `D-0xx` ids remain. `markerOffset` and `fenceOffset` still hold columns, `advanceOffset(count, countColumns)` (`line-cursor.ts:68`) still takes a boolean, and no comment names the algorithm of `BlockParser`. `cursor.indent <= 3` (`block-parser.ts:294`) still repeats `CODE_INDENT` | Section 7 (casts, ids) |
| Priority 1 | Finish US-11 and US-12, choose an extension | Done | Both components and all three recommended extensions are implemented and tested | |
| Priority 2 | Write down the open decisions | Partly done | Each open rule is in design doc 3.4 ("Уточнення правил") and in the README. What Synora does with the constructs outside the Markdown subset, the third item of the priority, is in design doc 3.2 (the limits of the extensions). The priority also asked for a test of each rule, and the rule for two unknown ids in `findShortestPath` is stated but not tested (Section 12) | Section 12 |
| Priority 3 | Make the tests reach the inputs that matter | Partly done | Fixed seeds on 30 of 30 properties, `size: 'max'`, deep inputs up to 12,000 levels, resolver fuzz, one negative test for most cells of the midterm matrix | Sections 10 and 12 |
| Priority 4 | Mutation testing on the whole core, with the TypeScript checker | Not done | `stryker.config.json` still mutates `src/graph` only; design doc 5.4 says so | Section 13 |
| Priority 5 | One owner for ids and order; global consistency check | Partly done | The consistency check exists at the `KnowledgeGraph` level; no id module | Section 6, cluster B |
| Mutant class | 9 survivors in the `graph-builder.ts` sort | Not fixed | Your own run still shows 9 survivors there (55 % for the file) | Section 13 |
| Mutant class | Parser survivors that the differential test distinguished | Partly fixed | The closing-fence and fence-indentation mutants are killed now, and so are the frontmatter mutants (`frontmatter.ts:18`, `:118`) and the bracket check (`wiki-links.ts:35`) that the midterm named. `block-parser.ts`, `inline-parser.ts` and `line-cursor.ts` still have 117 survivors (survived or without coverage) (indented-code trailing blanks, link destination and title parsing, tab flags); only the work-only and boundary groups are defensible | Section 13 |
| Strengths | Independent oracles; iterative graph algorithms | Kept | Floyd–Warshall, Kahn and union-find oracles on 400 seeded graphs; the graph algorithms still run on 200,000-node chains without recursion | |

## 3. Working with Feedback and Quality of Fixes

You used the midterm report well. Most of what we measured is in your favour.

- **The fix removed the design cause.** The deep-nesting bug is fixed in the two places that recursed (the tree conversion of the block parser and the link collector), not by a special case for our example. Neighbouring inputs also pass: quotes, mixed quotes and lists, and ordered lists, up to 300,000 levels. Your new parser fuzz goes up to 12,000 levels and also covers callouts.
- **Tests are yours and placed where they belong.** For each of our check tests, you wrote a test in the right file with your own helpers (for example `expected(content, '[[Note#Part#Sub]]', …)` in `wiki-links.test.ts`), and none of them carries our ids. You did not delete any test file. Two things changed in the existing tests:
  - Five test names are gone: two tested the state "deferred" or "pending" of features that are now implemented (`update()` and NFC matching), one tested the old HTML behaviour, and two were renamed.
  - One test changed its expected value: wiki-like text inside HTML comments formerly expected "extracted". That behaviour became a feature on purpose (EXT-02), and the new test asserts the new rule.

  We did not find any other expected value that was changed to match the output.
- **No new suppressions.** The code has no `as any`, no `@ts-ignore`, no `@ts-expect-error` and no mutation-ignore comments. The list of accepted differences of the CommonMark differential test grew, each entry with a reason (Section 8).
- **Advice you acted on.** You set `size: 'max'` on the arrays. You put a fixed seed on every property through one helper (`tests/support/property.ts`). You added the `npm run test:fuzz` script, which repeats the properties with new seeds and ten times the runs. You made the collector's `switch` exhaustive. You extended the differential test to 347 official examples (from 198).
- **Our own earlier advice.** The scope extensions that you built are the ones the project supervisor recommended. Your decision to keep the Markdown subset and to extend it only with these constructs follows our advice, so we do not count it as a deficit. We advised extending mutation testing to the whole core with the TypeScript checker (priority 4); you did not, and design doc 5.4 says so. That advice stays open (Section 13).
- **The order of results.** The midterm offered two options for the order of results: the graph model owns the order, or the links of a note keep their text order. You chose a third: the order of edges and neighbours is outside the contract (README). That is a legitimate choice, and we do not count it as a defect.
- **What did not carry over.** The new code has the same kind of duplicated rule that cluster B described. A note path is valid in three different ways in the scanner, in `update()` and in `renameNote`, and that is one cause of Bug 3. The other is the order of the steps of `renameNote` (cluster D).

## 4. Quantitative Metrics

- **Core files:** summary here; full table in Appendix A. The viewer in `tools/graph-viewer` (823 lines) and the CLI are not core.
- **Core LOC (code lines):** 2,678 — command: `cloc --by-file --quiet src` (code lines, no blanks or comments), summed over the files that Appendix A marks as counted.
- **Production code (total) / test code:** 3,448 lines in `src` plus 823 in the viewer / 8,268 lines in `tests` and the viewer's tests.
- **Tests (runner-reported):** 500 executed, 500 passed, 0 failed, 0 skipped, across 40 files (`npx vitest run`; of the 500 tests, 9 are type-level tests and 31 are viewer tests). The suite takes about 5 seconds.
- **Coverage (core):** all modules of `src` except `src/rename` and the CLI (the core files, the scanner, the engine class and the error classes) have 99.5 % lines and 97.1 % branches. `src/rename` has 95.2 % lines and 94.4 % branches; it is not in the coverage configuration (Section 8). The whole configured set has 96.86 % lines and 95.19 % branches (`npx vitest run --coverage`). Lines and branches per module:
  - `markdown`: 100 % and 99.0 %
  - `knowledge`: 97.6 % and 96.3 %
  - `resolver`: 100 % and 94.1 %
  - `graph`: 100 % and 98.0 %
  - `scanner`: 100 % and 91.7 %
  - `engine`: 98.0 % and 93.1 %
  - `unicode`: 100 % and 95.1 %

## 5. What the Project Does and How It Is Tested

- **What it does / core algorithms:** Synora builds a directed graph from a folder of Markdown notes. The core algorithms are:
  - the CommonMark block and inline parser (containers, lazy lines, quotes and callouts, setext headings, the seven HTML block conditions);
  - the wiki-link collector and the tiered link resolver;
  - the graph model and its analysis (shortest path, weak components, cycle);
  - the incremental update of the indexes (dependent links are re-resolved by changed name keys);
  - the rename planner (reverse resolution, choice of a new link target, rewriting by span, verification by re-parsing);
  - the Unicode normalisation (NFD, NFC, Hangul arithmetic, canonical ordering, composition with blocking) and the reader of the data files.
- **Features without tests:** none. Every acceptance criterion AC-01.1 to AC-12.6 (63 criteria) is named in a test or a `describe` block. The extension tests are named "extension x1/x2/x3" instead of EXT-01 to EXT-03 (Section 11).
- **Standards and editions:** CommonMark 0.31.2 and Unicode 18.0.0 (UAX #15, with `NormalizationTest.txt` of 18.0.0) are named in design doc 3.2, 5.2 and in the README. Node's `String.prototype.normalize` implements Unicode 17.0 on the machine we used; your differential test accounts for this with `DerivedAge.txt` (136 lines of `NormalizationTest.txt` are skipped for code points added in version 18).
- **Multiple implementations / dead code:** none found. `SynoraEngine` calls `KnowledgeGraph`, `NoteRename` and the Unicode normaliser. The only second reading of a rule is the test-side reference resolver, which is a test oracle (Section 9).

## 6. Architecture Review

**Layering for testability.** The structure helps testing. We measured the imports of the core: only `src/scanner`, `src/engine/synora-engine.ts` and `src/unicode/ucd-reader.ts` touch the file system. The parser, the collector, the resolver, the graph model and analysis, `KnowledgeGraph` and the rename planner take plain data and return plain data. The rename planner (`NoteRename`) also takes the parse function as a parameter.

Dependencies point one way (the engine depends on `rename`, and `knowledge` depends on `markdown`), with one small cycle between `graph` and `resolver`. `link-resolver.ts` imports `DuplicateNoteError` from `graph/errors.ts`, and `graph-builder.ts` imports a type from `link-resolver.ts`.

A unit test of the rename planner does not need files on disk. We wrote one (26 lines, 7 of them setup) that renames `A.md` to `K.md` and checks the rewritten text. Your rename tests build a vault on disk for each case (`built()` in `note-rename.integration.test.ts`), so the planner has no test of its own (Section 9, "Unit"). The one hidden effect is the loading of the Unicode data: `toNFC` reads the data files from disk on first use and keeps them in module state, so the resolver's key normaliser depends on the file system without a parameter.

### B. Rules for note ids exist in several copies and disagree

**What the code does.** The three entry points of the engine each decide for themselves what a valid note id is, so a file name that one accepts another can reject. Design doc 4.4 (already in the first committed version) promises «Кожному Markdown-файлу відповідає окрема вершина з унікальним ідентифікатором» ("every Markdown file has its own vertex with a unique identifier"). A file that `build()` makes a vertex, and `update()` then refuses as an id, breaks it.

The design doc does not say which ids are valid, so each entry point wrote its own rule. A note id is the path of a note file relative to the vault, for example `notes/A.md`. The entry points are `build()`, which scans the folder, `update()`, which takes paths from the caller, and `renameNote`, which moves a file. The scanner accepts every file name that ends in `.md`. `validChangePath` (`synora-engine.ts:101`) rejects `\`, empty segments, `.` and `..`. `renameNote` also rejects line breaks (`synora-engine.ts:175`), and `update()` does not.

Two smaller rules are copied too. The `.md` suffix is removed by a pattern in three files, and the file name is cut from the path in three places. The order of ids is the order of their UTF-16 code units, which is the order that `<` gives for JavaScript strings. It is written four times, as two functions named `byCodeUnits` and two inline comparators. Appendix E lists every place.

None of these copies is there for speed. Each entry point brought its own check when it was written: the scanner in commit `7a6e307`, `update()` in `8af6917` and `renameNote` in `18b9395`. The repeated sorts are deliberate: every stage sorts its own output, so no stage depends on the order of the stage before it. That is a safety and not a cache. Only the copies of the comparator are an accident, because the default `sort()` gives the same order.

**Why it matters.** Consider a vault with a file `we\ird.md`. `build()` accepts the file as a note, and `update({ added: ['we\ird.md'], modified: [], deleted: [] })` rejects the same id with `TypeError: Invalid changed path`. A rename in a vault where `we\ird.md` links to the renamed note meets this rule after its writes (Bug 3; cluster D tells what happens then).

A name with a line break fails the other way round: `build()` and `update()` accept `a<LF>b.md`, and `renameNote` refuses it. Your tests never give the three entry points the same input, so a name that one accepts and another rejects goes unnoticed.

A change to the `.md` pattern also goes unnoticed in two of its three copies. Dropping the `$` of `/\.md$/` in `knowledge-parser.ts:7` or in `note-rename.ts:26` passes all 500 tests; the same change in `link-resolver.ts:14` fails one test, the resolver fuzz test. Your tests do not use a name such as `a.mdx.md`, which the midterm named. The four comparators agree today; the risk is a fifth copy with another order.

**What changed since the midterm.** The midterm asked for one module that owns note ids. It was not written, and the copies grew: `update()` and `renameNote` each added their own validity check, file-name function and comparator. Your new check `expectConsistent` (`tests/engine/support/consistency.ts`) runs on the notes that the graph already holds, so a name that the scanner accepts and `update()` rejects never reaches it. Giving each entry point its own copy of the rules is the mechanism that failed.

**Design change.** Put each rule in one module that is its only place, and make the three entry points call it. The class of bug goes away only when a second copy of a rule cannot exist.

*The structure.* Create one module, for example `src/notes/note-id.ts`, that imports only the `NoteId` type. It has four functions:

- `isValidNoteId(path)` is the one rule for a valid id. It requires the ending `.md`, and it rejects `\`, line breaks, and empty, `.` and `..` segments. It replaces `validChangePath` and the line-break check.
- `fileNameOf(id)` returns the part after the last `/`.
- `withoutExtension(name)` removes a final `.md` and nothing else.
- `compareNoteIds(a, b)` orders ids by UTF-16 code units.

*The order of the work.* Run the tests after each step. Appendix E lists the places that change and the code that each place loses.

1. Write the module with its table test.
2. Replace the copies of the suffix, the file name and the order, one file at a time. No behaviour changes.
3. Make the choice of the rule below, and replace the three validity checks (the scanner's `endsWith`, `validChangePath` and the line-break check) in one commit, because this step changes behaviour.
4. Add the entry-point test and the wider generator.

*What it costs on the common path.* The module does the same work as the copies that it replaces. On a throwaway change, scanning, building, applying changes and reading took 0.87 to 1.01 of the time of the graded commit: no measurable change (Appendix E).

*The choice of the rule.* Choose one of three ways to use `isValidNoteId`, and record it with its reason in design doc 4.4. Appendix E gives the cost and the test of each.

- *Option 1:* the scanner drops (or reports) files whose names are not valid ids, and `update()` and `renameNote` call the same function. A folder can then hold a file that the engine does not have.
- *Option 2:* the scanner stays, and `renameNote` checks the renamed note and every link source with the shared function before it writes. A note that `build()` accepts then cannot be renamed.
- *Option 3:* the shared rule accepts `\`. This changes the rule of design doc 4.4, and two existing tests that check that `\` is invalid fail.

*The order of ids.* Choose one owner, and record the choice in the design doc. The steps above assume option A.

- *Option A:* one comparator, `compareNoteIds`, that every sort calls. It costs nothing on the common path, but a new sort can still use another order.
- *Option B:* the graph model owns the order, so that `GraphModel.getNoteIds()` returns ids in order and the builder and `KnowledgeGraph` stop sorting. It moves the cost of the sort from every read to every insert. We measured only a model of it, and did not try the change. On the model, inserts took 6.4 times as long, and a read with the sort took 7.0 to 75 times as long as a read without it.

**Invariant check.** The check has three parts, and you write each once.

- *A table test of the module.* List ids that only a correct function handles: `a.mdx.md`, `x.md/Note.md`, `we\ird.md`, `a\nb.md` (with a real line break), `a//b.md` and `a.txt`. For the order, add a name that starts with the emoji U+1F600 and one that starts with U+FF21, because their UTF-16 order differs from their code point order. Assert the exact result for each id.
- *A test that the entry points agree.* For each name of a list, run three calls on a vault: `build()` on a folder that holds the file, `update({ added: [name] })` after the file was written, and `renameNote('A.md', name)`. With option 1 or 3, assert that all three accept the name or that all three reject it. With option 2, assert that `build()` accepts the name and `renameNote` refuses it with a `RenameError` that leaves disk and engine unchanged. Our list had 8 names (Appendix E).
- *Wider generators.* Add the name `we\ird` to `NAMES` in `note-rename.property.test.ts`, and run the update property over the same names (not tried).

**What we tried.** Each try ran on a fresh clone of the graded commit, as a throwaway change that is not a fix for you to copy. With the module, option 1 of the rule and one comparator, `tsc` is clean and 500 of 500 tests pass (504 with the 4 tests of the module). The entry-point test fails for 2 of its 8 names on the graded commit and passes for all 8 with the change. Dropping the `$` from the one `.md` pattern fails 2 of 504 tests, and `localeCompare` in the one comparator fails 8. Appendix E lists every try.

### C. Types that allow states the program never builds (not taken up)

**What the code does.** The types allow states that the program never builds (four maps that must agree, a tier next to a status), so a change to the model can leave them out of agreement and still compile. Four places hold one fact twice, or let a type say more than the program builds:

- *The graph model.* `GraphModel` keeps four maps (`notes`, `outgoing`, `incoming` and `edgeSupport`, `graph-model.ts:11-14`) that must always hold the same keys, and the types do not say so. `incoming` is the reverse of `outgoing`, and `edgeSupport` counts the links behind each edge.
- *The links.* `KnowledgeGraph` stores each link three times: in `resolutions` under a string id (`JSON.stringify([source, index])`, `knowledge-graph.ts:10-12`) and as that id in `linksBySource` and `linksByTarget`.
- *The tier.* `LinkResolution.tier` is `LookupTier | null` (`link-resolver.ts:11`), and it is `null` exactly when the link's status is `'unresolved'`. The type allows the other combinations.
- *The list item.* The parser builds a `ListItemNode` only inside a list (`ListNode.children`, `ast.ts:40`), but `BlockNode` also allows an item as a child of the document, a quote or another item (`ast.ts:16`).

Part of this is deliberate. `incoming` is a reverse index that answers "who links to this note" without a scan (design doc 4.4). `linksBySource` and `linksByTarget` are indexes too, so that an update works only on the changed notes (design doc 4.5). The rest is not for speed. The count in `edgeSupport` sits in a separate map under a `JSON.stringify` key, which is slower than a count next to the edge. The string link id follows the `LinkId` of the design doc. `tier` and the status say one fact twice, and `ListItemNode` in `BlockNode` costs nothing at run time.

**Why it matters.** Because the types allow wrong states, the code guards against them (a guard is a check for a state that cannot occur). Seven survivors of the mutation run in `graph-model.ts` are such guards (Section 13), and `requireLink` (`knowledge-graph.ts:183`) throws for a link id that cannot be missing. Every method that changes the model must also write four maps in step by hand: `removeNote` deletes from all four, and a method that forgets one of them still compiles.

We did not find any inconsistency in 41,304 incremental steps through the engine, so this cluster is a cost for later and not a bug. The incremental engine now updates five related structures in place (`resolutions`, `linksBySource`, `linksByTarget`, the graph's maps and the resolver's indexes), so there are more places where a new method can break their agreement.

**What changed since the midterm.** The midterm raised all four. You added the invariant check that we suggested: `expectConsistent` runs after every step of the `KnowledgeGraph` differential test (400 runs). The types did not change, so the guards stay. A check that runs afterwards finds a disagreement only in the states that the tests reach, and does not make one impossible to write.

**Design change.** Replace each fact that is stored twice, and each type that allows more than the program builds, with a structure that cannot hold the wrong state. The four parts keep both indexes that design doc 4.4 and 4.5 ask for.

*Part 1, the graph model.* `GraphModel` should keep one map from note id to a vertex record (a vertex is a note in the graph). A record holds the note, the vertices that it links to with the number of links that support each edge (`outgoing`, a map from vertex to count), and the vertices that link to it (`incoming`, a set). The map `edgeSupport`, the function `edgeKey` and its `JSON.stringify` of an id pair then disappear, because each count is stored with its edge. Keep the records private to the module, so that only the methods of `GraphModel` write them. A note that is in one map and missing from another can then no longer be written.

One pair stays on purpose, the reverse index: each edge is in the `outgoing` of its source and in the `incoming` of its target. Only `addEdge`, `removeEdge` and `removeNote` write it, and the invariant check covers it.

*Part 2, the links of `KnowledgeGraph`.* Replace the string ids with one entry per link, `{ occurrence, resolution }`. `linksBySource` should hold lists of entries and `linksByTarget` sets of entries. Both indexes then share each entry, so `reresolve` must change `entry.resolution` in place and never replace the entry. `requireLink` is then not needed.

*Parts 3 and 4, the tier and the list item.* Replace `LinkResolution` with a union (a type that is either of two types): `MatchedLink`, with a `LookupTier`, and `UnmatchedLink`, without the field `tier` (`resolve` builds one of them at its two returns, `link-resolver.ts:98`, `:100`). Remove `ListItemNode` from `BlockNode`, so that a list holds items and an item holds blocks.

*The order of the work.* Run `tsc` and the tests after each step. Appendix E lists the places that change. Part 1 comes first, in three steps (note methods, edge methods, queries); the public methods keep their signatures, so the existing tests stay as they are. Part 2 follows. Parts 3 and 4 come in either order: change the type, and let `tsc` list the places.

*The choice in part 1: what a record holds for its neighbours.* We recommend neighbour ids: `outgoing` maps an id to a count and `incoming` is a set of ids. The reads keep their speed (0.93 for neighbour reads, 1.20 for shortest paths), and the cost is that two `?.` guards stay in `removeNote`. Neighbour records, in which a record holds the neighbour records themselves, remove the guards, but they make neighbour reads 2.44 times and the graph algorithms 1.26 to 1.39 times as long.

*The other choices.* In part 2, keep the string ids only if a link id must leave `KnowledgeGraph`. In part 3, the union costs some work in tests, so do it when you change `LinkResolution` anyway. Record part 1 in design doc 4.4, and parts 2 and 3 in 4.5. Appendix E gives the details.

*What it costs on the common path.* Storing the count with its edge removes the `JSON.stringify` key: the edge methods and `removeNote` took 0.38 to 0.62 of the time of the graded commit, and `KnowledgeGraph` with entries 0.88 to 0.95 (Appendix E). Parts 3 and 4 change types only, so we did not measure them.

**Invariant check.** Most of the check exists already, and the compiler adds the rest.

- *The model-based test of the graph model* (`graph.property.test.ts:102`) runs random sequences of `addNote`, `removeNote`, `addEdge` and `removeEdge` on the model and on a simple reference, and compares their state after each step. Run it unchanged after each step of part 1, and add `replaceNote` to its operations (not tried), because only a unit test covers it today.
- *`expectConsistent`* stays. After part 1, its comparison of `getOutgoing` with `getIncoming` (`consistency.ts:16-20`) checks the one pair that can still disagree.
- *The update differential test* (`update-differential.test.ts`) compares `KnowledgeGraph.apply` with a fresh build after every step. It is the oracle of parts 2 and 3.
- *The compiler, for parts 3 and 4.* Delete the tests of the impossible state, such as the check of list children (`spec-invariants.test.ts:35`), but keep one runtime check while the converter keeps its casts: an item is never a child of another block.

**What we tried.** Each try ran on a fresh clone of the graded commit, as a throwaway change that is not a fix for you to copy. With all four parts, `tsc` is clean and 500 of 500 tests pass. The mutants of `graph-model.ts` go from 63 killed and 7 survived to 65 and 2 with neighbour ids (the two `?.` in `removeNote`), and to 72 and 1 with neighbour records. The midterm said that the guards would disappear; that holds for neighbour records only. Appendix E lists every try.

### D. `renameNote` checks, writes and updates the engine in one function

**What the code does.** `renameNote` writes files before it has checked everything that the engine update needs, so a failure in between leaves the disk and the engine different. Your README promises the opposite order: «`renameNote` перевіряє все до запису, але самі записи не атомарні» ("`renameNote` checks everything before the write, but the writes themselves are not atomic"). Design doc 4.7 (version 0.4) says the same: «Лише після успішних перевірок створюється новий файл (без перезапису наявного), записуються змінені файли, видаляється старий файл, а граф оновлюється через `update()`» ("Only after successful checks is the new file created (without overwriting an existing one), are the changed files written, is the old file deleted, and is the graph updated through `update()`").

The function (`synora-engine.ts:166`, 57 lines) does five jobs in one body. It checks the arguments, reads the files, plans the new text with `NoteRename`, writes the files (creates `to`, rewrites the link sources, deletes `from`), and calls `update()` to bring the engine to the new state. The jobs are not separate steps. The check of `update()` for a valid path runs after the writes, and the engine changes only in the last call. The engine does not stop a second call from running at the same time.

None of this is there for speed. `readOriginal` reads bytes and not text, so that the byte order mark stays and invalid UTF-8 is found, which is a reason of correctness. The final `update()` reads the written files again. The remedy below keeps that read, because it makes the engine equal to the disk. A rename is rare, so the read does not matter.

**Why it matters.** A rename is several writes and then one change of the engine. When anything fails between them, the disk and the engine differ, and the next call starts from a state that no `build()` would give. Four failures come from this one structure:

- Bug 3: the vault `A.md`, `we\ird.md` (`[[A]]`) and `renameNote('A.md', 'K.md')`. The call writes `K.md` and `we\ird.md`, and then `update()` throws `TypeError`. The engine still lists `A.md`.
- Bug 4: two calls at the same time, `Promise.allSettled([renameNote('A.md','A1.md'), renameNote('B.md','B1.md')])`. The second call reads `B.md` before the first call has finished, and `B.md` reappears next to `B1.md`.
- Bug 5: a link source deleted after `build()`. `readOriginal` reports `unreadable` where the scanner reports `not-found`, because the function has its own copy of the mapping from file errors to reasons.
- A failed write: with a read-only link source, `renameNote` rejects with `EACCES` after it has written `K.md`, and the engine still lists `A.md` (Section 6, "API design"). A second call then fails with `destination-exists`.

Bugs 7 and 8 come from the rule for a valid path, not from this structure (cluster B).

**Design change.** Split the function into a plan, one apply step and one commit of the engine, and run the operations of the engine one at a time. A write can then not come before a check, and the engine is brought to the state of the disk after every write, also after a failed one.

*The structure.* Four private methods of `SynoraEngine`:

- `planRename(from, to)` does every check and every read, and returns the plan: the text of the moved note, the new text of each link source, and the rewritten links. It writes nothing and does not change the engine. It checks every path that the apply step will write (`to`, the link sources and `from`) with the rule of `update()`, and refuses a path that fails with a `RenameError` (Bug 3). It reads each file with the error mapping of the scanner (`reasonFor`, exported from `markdown-scanner.ts`), so that a vanished file is `not-found` (Bug 5).
- `applyRename(plan)` is the only place that writes. It creates the folder, writes `to` (flag `wx`), rewrites each source and deletes `from`. It records each path just before it writes it.
- `commit(changes)` is the body of `update()`: it reads the listed files, parses them and calls `state.apply`. `applyRename` calls it once with the recorded paths, and also in a `catch` block after a failed write, before it throws the original error. An error of that commit must not replace the original error.
- `exclusive(operation)` is a promise chain. `build()`, `update()` and `renameNote()` run through it, one at a time (Bug 4). They call `commit` and not the public `update()`, so that `renameNote` does not wait for itself (the deadlock in Section 6, "Decisions to write down").

*The order of the work.* Run the tests after each step. Appendix E lists the places that change.

1. Move the body of `update()` into `commit`. No behaviour changes.
2. Move every check and read of `renameNote` into `planRename`, and every write into `applyRename`. No behaviour changes.
3. Move the `update()` call of `renameNote` into `applyRename`, and add the `catch` block. This ends the state of the failed write.
4. Add the check of the paths of the plan, and replace the own reason of `readOriginal` by `reasonFor`. This changes behaviour (Bugs 3 and 5).
5. Add `exclusive` (Bug 4).

*Other options.* Each costs less and leaves part of the class.

- Call `update()` in a `finally` block of the present function. This ends the failed-write state, and Bugs 3 and 4 stay, because the checks still come after the writes.
- Write the new text to temporary names first, and rename them in a second pass. This leaves fewer half-written files. It needs the plan and the apply step as well, and it adds one more file operation for each changed file (not tried).
- Document that calls must not overlap, and drop `exclusive`. Bug 4 is then a documented limit.

*What it costs on the common path.* A rename is rare, and the plan adds only a check of each path. The queue adds one promise step to every `build()` and `update()`. On a throwaway change, 1,500 calls of `update()` for one note each took 1.07 of the time of the graded commit, and `build()` took 1.01. The runs differed by 13 % to 15 % of the median, so this is no measurable change (Appendix E).

**Invariant check.** One test file with five cases, each on a small vault (Appendix E). The invariant has two parts. First, a new engine that builds the folder holds the same notes, links, edges and diagnostics as the engine that renamed, whether the call succeeded or failed. Second, a `RenameError` leaves the files byte for byte as they were.

- The cases are the two vaults of Bug 3, the two calls of Bug 4 (the folder must hold each note once), and the read-only link source.
- A fifth case compares the reason of the error for the vanished link source with the reason that `update()` gives for the same file (Bug 5).
- The invariant accepts both a refusal and a success, so it does not depend on the choice of the rule in cluster B.
- The read-only case needs a file system that enforces permissions (not Windows, and not a process that runs as root).

**What we tried.** Each try ran on a fresh clone of the graded commit, as a throwaway change that is not a fix for you to copy. With the five steps, `tsc` is clean and 500 of 500 tests pass. The invariant test fails in 5 of 5 cases on the graded commit and passes in 5 of 5 with the change (505 tests in all). Hypothesis tests H3 (the first), H4 and H5 pass with the change. Appendix E lists every try.

### Decisions to write down

These are behaviours that design doc 0.4 leaves open. Each is your decision, and the finding is that the design doc, the README, the code and the tests should say the same.

- **Calls at the same time.** Two operations that run together corrupt the shared state (Bug 4). Either document that the caller must wait for each operation, or serialise the operations in the engine with a promise chain. Both are reasonable, but the second needs more than a promise field and a wrapper around each public method.
  - A plain wrapper around the public methods deadlocks (waits forever), because `renameNote` calls `update()` at its end, and that call waits in the same queue behind `renameNote` itself.
  - Each public method must call a private method that does not wait.
  - We tried this on a scratch copy: hypothesis test H4 passes, the 500 tests pass, and about 22 lines change.
- **What "stale" means for `renameNote`.** The check compares the parse result of the renamed note and of its link sources with the engine's state. A text edit that keeps the links, title, aliases and diagnostics is not rejected. A note that was added on disk after the last `build()` and links to the renamed note is not found, so its link breaks silently. Say what the caller must do (call `update()` first), and list this rule with the reasons in design doc 4.7.
- **Which files are notes.** Decide which files are notes and write the rule in the design doc, because today habit decides. Symbolic links and `.MD` files are skipped without a message, hidden folders are scanned, a file named `.md` becomes a note with an empty title, and `build('')` builds the current directory. Invalid UTF-8 is accepted with `U+FFFD` and without a diagnostic, while `renameNote` refuses such a file (`not-utf8`).
- **The error reasons.** `RenameError` has the reason `unrepresentable`, which is neither in the README nor in design doc 4.7, and your tests do not reach it (`note-rename.ts:174`, `:186`, `:199`). A destination named `.md` raises it with the message "N links would become M". Either document it, or remove the case. Removing the case needs a rule that rejects a destination with the base name `.md` as `invalid-path` first, because a destination named `.md` raises `unrepresentable` today.
- **Deep YAML.** Valid frontmatter nested about 1,000 levels deep is reported with the kind `yaml-syntax-error` and the message "Maximum call stack size exceeded". The limit comes from the `yaml` library and is an accepted limit. The kind says that the YAML has a syntax error, but the YAML is valid, and the message names the stack of the library. Say so in a sentence of design doc 3.3.
- **Normalisation of very long runs of combining marks.** `toNFC` takes quadratic time on a long run of combining marks, so decide whether a note name of that length needs a sentence in design doc 4.3. It orders combining marks with an insertion sort (`reorder` in `normalization.ts`). For a string of `a` followed by n combining marks that need reordering, the time grows with the square of n: 16,000 marks to 64,000 marks (4 times the input) took 16.6 times as long. The output is correct.

### API design

- **A failed write leaves the engine and the disk out of sync.** The README says that the writes of `renameNote` are not atomic. It does not say what the engine holds afterwards. Cluster D (Section 6) gives the example and a design change that brings the engine to the state of the disk after a failed write. Record the choice in design doc 4.7. If you keep the code as it is, document that the caller must call `build()` after any error that is not a `RenameError`.
- **Preconditions left to the caller.** `update(changes)` does not check the three lists against the disk (it treats `added` and `modified` alike and ignores an unknown `deleted` path), and the engine does not detect a changed file that the caller did not list. `renameNote` checks the files it reads. This is a reasonable design; say in the README that an unlisted change is not detected.
- **`NoteId` is still a plain string** (midterm point). A type that the compiler keeps distinct from a plain string, and that only the id module can create (a branded type), would make the compiler check that every id went through the same function. This matters because three entry points check ids differently (cluster B). The midterm offered the type as an option, so it is a discussion point.

  We did not apply this type across the code. A probe of the type alone gives 322 compile errors: 33 in `src` and 289 in `tests`, mostly tests that pass a literal such as `'A.md'`. The tests would need a helper that creates ids.
- **What works well.** `RenameError` carries a typed `reason` and the affected items, so a caller can react to each failure. The read methods return copies. `UnknownNoteError` is thrown for every unknown id, and the rule for two unknown ids is written down.

## 7. Code Style & Idioms

The code is idiomatic and consistent: strict `tsc` settings, no `as any` and no suppressions, short functions (the longest is 70 lines), and doc comments where a reader could go wrong. Two points of the midterm report are still open, and we found one new point. The three other style points of the midterm are unchanged too (Section 2).

- **Planning identifiers from a log that is not in the repository (a midterm point, still open).** Seven files mention decision ids (`D-017`, `D-018`, `D-021`, `D-022`, `D-028`, `D-033` and others, 14 mentions), for example `wiki-links.test.ts:130` ("extension x2, D-033") and `commonmark-reference.ts:182` ("commonmark.js quirk (D-017)"). The log is not in the repository, so a reader cannot look them up.

  **Action:** choose one of two options. Commit the decision log (for example, under `docs/`) and keep the ids; this keeps the history of each decision, at the cost of a second document to keep current. Or replace each id with the rule in words, or with a pointer to the design doc section (for example "design doc 3.2"); this leaves one source of truth. With either option, name the extension tests by the design doc id (`EXT-02`).
- **Casts that restate an invariant (a midterm point, still open).** 32 lines of `src` contain a cast with `as` (the midterm counted about 30 casts). Most only silence `noUncheckedIndexedAccess` after a bounds check, for example `queue[head] as NoteId` (`graph-analysis.ts:27`), `sorted[0] as NoteId` (`link-resolver.ts:96`) and `node.value[index] as string` (`wiki-links.ts:104`). Others restate the shape of the builder tree: `block-parser.ts:234`, `:672` and `:684` cast `parent` or `tip` to `ContainerBuilder`. They are correct today, but a change to the builder tree would not be caught by the compiler.

  **Action:** for a character of a string, read it with `charAt(index)`, which returns the same UTF-16 code unit with the type `string`, so that `wiki-links.ts:104` needs no cast. (Not tried.) For the builder casts, do not give `tip` a container type: a leaf can be the tip (`block-parser.ts:498`, `:521` and `:616` test `this.tip.kind === 'paragraph'`). Remove the cast at `:672` instead, with a loop that narrows `tip` through the existing `isContainer` function (`:126`). We tried it: `tsc` is clean and 500 of 500 tests pass. The casts at `:234` and `:684` remove `| null` from `parent`, so they need `parent` typed as non-null for every builder except the document. (Not tried.)
- **One function that mixes file writes and checks.** `SynoraEngine.renameNote` (`synora-engine.ts:166`, 57 lines) checks, reads, writes and updates the engine in one body. Cluster D (Section 6) gives the cause and the design change.

## 8. What the Tests Skip, and Whether Your Claims Hold

| Skip / exclusion | In claimed scope? | Documented? | Fails if un-skipped? |
| :--- | :--- | :--- | :--- |
| Spec sections Entity references, Link reference definitions, Emphasis, Images, Autolinks, Hard line breaks (232 of the 652 examples) | No (outside the subset) | Yes (design doc 3.2, README) | Not applicable |
| 73 examples inside the 20 compared sections that contain emphasis, images, hard breaks, character references, autolinks or link reference definitions (44 of them link reference definitions) | No | Yes (`ACCEPTED_DIFFERENCES`, each with a reason) | We compared the block structure of the 120 examples that the filter drops as "outside the supported subset" with commonmark.js: no difference. These 120 examples come from all sections of the specification, and 21 of them are in the compared sections |
| 11 of these 73 examples (8 HTML block, 3 setext) dropped only because they contain emphasis such as `*foo*` | Block structure: yes; emphasis: no | Yes (same list) | The 11 examples have no block difference, but the test could not see a block bug in them |
| Tab around a link destination, self-closing `<pre/>`, NUL, final lone CR | Yes | Yes (reasons: commonmark.js differs from the spec) | Both sides are tested |
| Documents with a backslash before `[`, `]`, `\|` or `#` in the wiki-link comparison (14 % of its documents) | Yes | Yes (`ACCEPTED_WIKI_LINK_DIFFERENCES`) | Escapes are covered by example tests only |
| 8 `it.skipIf` (7 for `root`, 1 for worker threads) | Yes | Yes (in the code) | They ran here (0 skipped) |
| Coverage configuration without `src/rename` | Yes (EXT-03 core code) | Yes (README, design doc 5.4) | We measured it: 95.2 % lines, 94.4 % branches; uncovered are the `unrepresentable` path (`note-rename.ts:174-175`, `:186`, `:199`), the last line of `targetEnd` (`note-rename.ts:56`) and one branch at `errors.ts:17`. **Action:** add `src/rename/**/*.ts` to `coverage.include` in `vitest.config.ts` (tried: the run works) |
| Mutation configuration for `src/graph` only | Yes | Yes (README, design doc 5.4) | Section 13 |

| Claim (source) | Claimed | Measured | Verdict |
| :--- | :--- | :--- | :--- |
| 500 tests in 40 files pass (README, design doc 5.4) | 500 / 40 | 500 passed in 40 files, 0 skipped | Holds |
| Coverage 96.86 % lines and 95.19 % branches without `src/rename` (README) | 96.86 / 95.19 | 96.86 / 95.19 | Holds |
| 347 official CommonMark examples are compared (design doc 3.2) | 347 | 347 in 20 sections | Holds |
| Every AC-01.1 to AC-12.6 is named in a test (design doc 2) | all | 63 of 63 | Holds |
| Fuzz on lists and quotes up to 12,000 levels (README) | 12,000 | `robustness.property.test.ts` reaches 12,000 | Holds |
| `update()` reads and parses only changed files, once each (README) | yes | Counted with the parse option: an update of 2 files parses 2; a delete parses 0 | Holds |
| Every README CLI example prints the shown output | yes | All examples reproduce exactly | Holds |
| Fixed seeds on the properties; `npm run test:fuzz` with new seeds (design doc 5.4) | yes | 30 of 30 properties seeded; the fuzz run with 10 times the runs (`SYNORA_FUZZ_FACTOR=10`, the documented value) passes in 19 seconds; with 50 times the runs, the update differential test fails on its own 60-second timeout, not on a counterexample | Holds at the documented factor |
| «тому незакриті конструкції не спричиняють повторного сканування» ("so unclosed constructs do not cause repeated scanning"; design doc 4.2, row "Вбудований HTML") | linear | The guard checks that a `>` exists later; an open tag with double-spaced attributes still backtracks (Bug 2) | Does not hold for tags |
| The work of `update()` does not depend on the total number of notes (design doc 4.5) | yes | Sabotage 31 makes it proportional to all links, and your tests do not notice it | Holds on the graded commit; untested |
| Mutation score for 0.4 | "not measured" | Section 13 | Consistent |

The committed coverage figures in the README go stale with every change. Print the figures with `npx vitest run --coverage` instead of committing them.

## 9. Kinds of Tests and Their Oracles

| Kind of test | Planned (design doc) | Present (files, counts) | Oracle (independent?) | What it must catch here |
| :--- | :--- | :--- | :--- | :--- |
| Unit | Parser, Resolver, Graph Model, Graph Analysis | 263 tests in 12 files; the rename planner has none | Hand-written values (yes) | One rule at a time (a heading level, a tab, a tier) |
| Integration | Scan to graph | 70 tests on real folders in 5 files; CLI 22 in process and 3 compiled | Hand-written values and a fresh `build()` | The real wiring; file errors |
| Differential test, parser | commonmark.js 0.31.2 | 25 tests, 347 examples, one generated-document property, a wiki-link property | commonmark.js (yes) | Block and inline structure; links outside code |
| Differential test, Unicode | `NormalizationTest.txt`, `String.normalize()` | 4 + 3 tests, 20,171 lines | The official file (yes); `String.normalize()` (yes, with the version rule) | Decomposition, ordering, composition, Hangul |
| Differential test, update | `update()` against a rebuild | 2 properties (400 and 30 runs), 25 integration tests | A real `build()` after every step (yes) | Stale indexes, dependent links |
| Property-based | Graph, parser, normalisation | 30 calls of `fc.assert` (the property runner of the `fast-check` library) in 11 files, all seeded | Models, oracles (Floyd–Warshall, Kahn, union-find) | Invariants on generated inputs |
| Metamorphic | Renames, order, repeated links | 9 tests | Relations between runs | Order and name independence |
| Fuzz | Parser and resolver robustness | `robustness.property` (deep and long), `resolver-fuzz`, `test:fuzz` | Termination and equal results | Crashes, wrong resolution on hostile names |
| Rename | Not a separate kind in the plan | 15 integration tests, 1 property (150 runs) | Hand-written text, a fresh `build()`, byte equality | Rewrite, rejection before any write |
| Type-level | API types | 9 tests | The compiler | Public types |
| Mutation | StrykerJS | `src/graph` only | The mutation score | Weak assertions |

The strongest part is the choice of oracles: the parser, the normalisation, the graph analysis, the update and the rename each have one that does not share your reading of the rules. The resolver is the exception: both of its reference implementations (`resolution.property.test.ts:47` and `resolver-fuzz.property.test.ts:21`) read the `/` rule as `target.includes('/')`, as the code does, and the hand-written tests of design doc 3.4 cover that rule. The balance is off in two places, in the rename planner and in the performance claims.

### Unit: the rename planner and four rules without a unit test

The rename planner has no unit test. All 16 rename tests go through `SynoraEngine` on temporary folders, so a failure shows as a mismatch of a whole vault and does not point at the planning step. The planner is a pure function of plain data, and a test needs 7 setup lines (we wrote one, and it passes).

Sabotages 25, 32, 33 and 35 are caught only by the NormalizationTest vector, the spec-example differential test or a seeded property. They break the blocked-composition rule of NFC, the optional space after `>` counted in columns, a tab in the thematic-break scan, and lazy continuation under a list item. The catch is deterministic because every property is seeded, but a failure of a general oracle does not name the broken rule.

**Action:** add one unit test per rule. The diffs in Appendix B do not show a small input, so here are four that we tried. Each makes one test pass on your code and fail on its sabotage, and nothing else fails. `<TAB>` stands for one tab character.

- Sabotage 25: `toNFC` of the four code points `U+0061 U+0302 U+0300 U+0327` is `U+1EA7 U+0327`. With the sabotage, it is `U+00E2 U+0327 U+0300`.
- Sabotage 32: the input below gives two blocks, a `list` and a `thematicBreak`. With the sabotage, it gives two lists.

  ```markdown
  - a
  *<TAB>*<TAB>*
  ```

- Sabotage 33: the input below gives a block quote with one block, an indented code block whose value is two spaces, `foo` and a line feed. With the sabotage, the value is `foo` and a line feed.

  ```markdown
  ><TAB><TAB>foo
  ```

- Sabotage 35: the input below gives one block, a `list`, because the lazy line cannot start an HTML block of condition 7. With the sabotage, it gives a `list` and an `htmlBlock`.

  ```markdown
  - a
  <x>
  ```

### Performance and resource limits

The work bounds that design doc 4.2 and 4.5 state are not tested where the work happens, so sabotages 31 and 36 pass all 500 tests.

Design doc 4.2 says that the tail of a thematic-break line is computed once per line, and that the closing marker of an inline HTML construct is looked up before the check. Design doc 4.5 says «Обсяг роботи під час оновлення залежить від кількості змінених даних і знайдених залежностей, а не від загальної кількості нотаток у базі знань» ("the amount of work during an update depends on the amount of changed data and of found dependencies, not on the total number of notes").

You test the update claim by counting calls of `LinkResolver.resolve`, which is the right kind of check, but it does not see everything. Sabotage 31 makes `apply()` rebuild the whole reverse index at every update, and sabotage 36 makes the inline parser search for the HTML terminator again at every `<`. All 500 tests pass on both (Section 14 has the numbers).

Your parser tests do not count their work, and the same missing test is why Bug 2 was not found.

**Action:** add a work-count test for each step whose work the design doc bounds: a spy on `String.prototype.indexOf` for the terminator search, and a spy on `targetKey` for the update. Appendix C shows both in the form that we ran.

The test for sabotage 36 is tied to the primitive that the search uses. Your code searches with `lastIndexOf` and the sabotage with `indexOf`. A rewrite of the search with `includes` or a regular expression would not change the count that the test reads, so write the counter that fits your code.

### The comparison layer

The CommonMark differential test maps `callout` and `blockQuote` to one shape and merges `text` and `escape` nodes, so the callout marker and an escape are checked only by unit tests (`commonmark-reference.ts`). Both are accepted trade-offs, now written down.

The update differential test sorts the edge and neighbour lists, which the README declares outside the contract. It also sorts `isolated` and canonicalises the components (`update-differential.test.ts:63-64`), and the README states the `NoteId` order for notes. The comparison therefore never checks the order of those two lists, which is why Bug 6 passes. The midterm report advised comparing lists as arrays. The resolver properties (`resolution.property.test.ts:119`) still compare note ids as a set.

Also checked, nothing to report: test doubles (only `vi.spyOn` on the resolver for call counts, and Electron mocks in the viewer tests), determinism (no clocks, no locale), fault injection (none planned).

## 10. Randomized Testing (Property-Based Tests and Fuzzing)

### What the properties state

The 30 calls of `fc.assert` in 11 files state the right invariants:

- the model-based graph test, the oracle comparisons and the metamorphic relations;
- the span property (`raw` equals the text at its span, for every generated document);
- the wiki-link comparison with commonmark.js;
- NFC and NFD idempotence and `NFC(NFD(s)) = NFC(s)`;
- `update()` against a rebuild after every step, and rename against a rebuild.

All 30 use a fixed seed through `runs(seed, n)`.

### Generator reach

We sampled each generator 3,000 times (fixed sampling seeds).

- **Markdown documents** (`markdownLike`): median 57 characters, maximum 171, at most 7 lines. A nested list occurs in 5.9 % of the documents, a list item with two or more blocks in 0.2 %, a callout in 2.8 %, and an HTML block in 20.5 %. Inline delimiter runs and HTML tags with several attributes are never generated. That is why the parser property does not fail on Bug 2.

  **Action:** add a generator that builds one tag with 20 to 30 attributes. Separate the attributes by one space, two spaces, a tab and a space, or a line break, and end the tag with a character that cannot continue it (for example `!>` after a space). Give each parse a time budget.

  Tokens for a tag with three or more attributes are not enough. Three attributes separated by two spaces give only 8 ways (2 to the power 3) to match, and the exponent needs about 20 attributes in one tag.

  We tried both on a scratch copy, with a budget of 250 ms per parse and seed 20261201. With the tag tokens (3,000 runs), the test passes and Bug 2 is not found. With a generator of up to 40 attributes (300 runs), the test fails after 220 runs, and the counterexample shrinks to a tag with 20 attributes.

  Every failing parse takes seconds, so the failing run took more than half a minute: cap the number of attributes near 30. With the two whitespace patterns of Bug 2 changed (Section 15), both tests pass in under a second.
- **Change sequences** (`change-sequences.ts`): 7 fixed paths, 5 titles, bodies that are only lists of links. Names outside the 7 paths, deeper folders, CRLF or BOM files and bodies with code or quotes are never produced. The test "the generator reaches Unicode collisions, tier changes, renames, deletion of the only target and broken YAML" checks that the generator reaches 10 situations: the five in its name, the four lookup tiers, and a link that becomes ambiguous. This is a good practice.
- **Rename vaults** (`note-rename.property.test.ts:10`): 7 names, 3 folders. The property reaches `destination-exists` and `meaning-changed`, but never `invalid-path`, `destination-excluded`, `stale-note`, `not-utf8` or `unaddressable` (the example tests cover them), and the names do not include a backslash.

  **Action:** add `'we\\ird'` to `NAMES`. We tried it: the property fails after 4 tests, on Bug 3.
- **Deep and long inputs** (`robustDocument`): up to 12,000 levels and 5,000 words, 40 runs per property (400 in fuzz).

### Reproducibility

Every seed is fixed, so a catch is the same on every run. A counterexample that a fuzz run finds with a fresh seed is not kept as a regression case.

**Action:** put each counterexample that `test:fuzz` prints into the `examples` option, which belongs to the second argument of `fc.assert` (the parameters of the run). Each entry is a tuple of the arguments of the property. We tried it with the counterexample of Bug 3: the property fails at once on the graded commit, and passes with the second option of cluster B.

### Fuzzing

`npm run test:fuzz` repeats the properties with new seeds and ten times the runs (500 of 500 passed in 19 seconds here). The timeouts that are written in the tests (`update-differential.test.ts`: 60 s) override `--testTimeout` of the script, so runs with a larger `SYNORA_FUZZ_FACTOR` (the multiplier of the number of runs) fail on the timeout.

## 11. Test Readability

The tests are readable: full expected values, rule numbers in the names, and no generic names. The problems are small and few.

### Names that list several criteria, and ids from a missing log

59 of the 500 test names list several acceptance criteria or several behaviours, the longest with 202 characters (`resolution.property.test.ts:126`). The extension tests are named "extension x1/x2/x3" and 14 mentions of `D-0xx` ids point to a log outside the repository (Section 7).

### Multi-phase tests and index lookups

Three rename tests run several scenarios in one body, so a failure does not name the destination (see below). A script of ours found 388 test bodies in `tests/`, and 25 of them (6.4 %) have several steps of setup and checking. Three cases:

- **Order of steps:** in most of the 25, the order of the steps is the behaviour under test (apply, check, apply again). The worst are `markdown-parser.test.ts` (4: lines 148, 468, 537, 718) and `dependent-resolution.test.ts` (3 of 11).
- **Several scenarios in one body:** three rename tests run several scenarios in one body (`note-rename.integration.test.ts:181`, `:207`, `:241`, six destinations in a loop).
- **Index lookups:** a few tests read links by position (`engine.getLinks()[5]` in `synora-engine.integration.test.ts:247`, `at(4)` in `resolver-fuzz`), so a reader must count.

### What to do instead

Use `it.each` for the loop over six destinations, so that each destination is a named case. Where a test reads a link by position, find it by its text. (Not tried.)

## 12. Negative Scenarios

### Engine API: the tests follow the scenarios

`build` and `update` have tests for each class of bad input and failure, and they check the state after the failure by comparing a full snapshot (notes, links, edges, diagnostics) before and after. `renameNote` rejects each reason that your tests reach with byte-equal files and an equal engine snapshot. That is the strongest part of your negative tests.

### Negative scenarios of `renameNote` and the error contract are only partly tested

| Operation | Unknown or invalid id | One bad item among many | Malformed input | Limits | API use and order | State after failure |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `build(directory)` | tested | tested | partly | tested | partly | tested |
| `update(changes)` | tested | tested | partly | tested | partly | tested |
| `renameNote(from, to)` | partly | partly | partly | partly | partly | partly |
| `getIncoming`, `getOutgoing`, `getDegree` | partly | — | — | tested | partly | tested |
| `findShortestPath(from, to)` | partly | — | — | tested | missing | — |

Key: *tested*: a test names the case and checks the cause; *partly*: some cases are tested, or the test checks only the class of the error; *missing*: no test; *—*: the class does not apply.

The cells that matter:

- The engine tests and the `renameNote` test check `UnknownNoteError` by its class only; the graph tests check the id too (`graph-model.test.ts:151`), which is the form to copy. Sabotage 50 (`renameNote` names the destination instead of the unknown note) is not caught. Sabotage 49 (`findShortestPath` tests the second argument first) is not caught either, so two unknown ids name the wrong one, against the README.
- `renameNote` has no test for the renamed note changed on disk (sabotage 51) or for a vanished or unreadable file (Bug 5). It has no test for a destination with a NUL character or a lone surrogate (Bugs 7 and 8), or for a file with a name that the entry points treat differently (Bug 3). Only a stale link source is tested. The test of `invalid-path` (`note-rename.integration.test.ts:243`) tries six destinations. None of them has a NUL character or a lone surrogate. A name with `<` is not generated (sabotage 52). The reason `unrepresentable` is never reached.
- A failed write (read-only link source) and two calls at once are untested (Section 6, cluster D).
- Sabotage 38 (CRLF frontmatter positions) and sabotage 42 (symbolic link destination) are the negative-scenario cells that your tests do not cover.

### What to do instead

Write one test per missing cell, through the public entry point, that checks the cause as well as the class: `toBeInstanceOf(UnknownNoteError)` plus the id, and both `reason` and `details` of `RenameError`. A shared helper `expectRejected` (you have one) can run the operation, check the error and compare disk and engine afterwards. Mutation testing showed only part of these gaps (the facts of an error, Section 13); it cannot show a scenario that no test sets up, such as a vanished file.

## 13. Mutation Testing

- **Tool / scope / duration / selection:** StrykerJS 9.6.1 with the Vitest runner, `coverageAnalysis: perTest`. Your configuration mutates `src/graph` only; we ran it as documented (25 seconds). We also ran our own configuration over the whole core (`src/markdown`, `knowledge`, `resolver`, `graph`, `scanner`, `engine`, `rename` and `unicode`): 2,952 mutants, 72 minutes at concurrency 6, with a timeout of 30 seconds per mutant. We did not remove any exclusion, because the code has no `Stryker disable` comment. A mutant that Stryker could not run (19 mutants with a runtime error) is left out of the score.
- **The TypeScript checker:** our run is without it, and the midterm advised it (Priority 4). The checker rejects the mutants that your `tsc` settings would reject. Without it, Stryker counts such a mutant as killed or as a survivor. At the midterm, the checker removed about 540 mutants and lowered the score from 90.5 % to 88.4 %, so expect a score below 89.19 % with it. We did not run it here, because its package is not in the grading copy. At the midterm it took about 9 minutes over the whole core.

  The recipe is the one of the midterm (not tried on this commit): add `@stryker-mutator/typescript-checker`, in the same version as `@stryker-mutator/core`, and add `"checkers": ["typescript"]` and `"tsconfigFile": "tsconfig.json"` to `stryker.config.json`.
- **Killed / survived / no-coverage / timeout / excluded-equivalent:** whole core: 2,479 killed, 137 timeouts, 290 survived, 27 without coverage, 19 runtime errors (left out): score 89.19 %. Your `src/graph` run: 162 killed, 14 timeouts, 24 survived, 0 without coverage: 88.00 %. The 24 survivors are the same as at the midterm: 9 in the sort of `graph-builder.ts` (55 %), 7 in `graph-model.ts` and 8 in `graph-analysis.ts`.
- **Score by file:** the other files are at 90 % or above.

  | File | Score |
  | :--- | ---: |
  | `rename/errors.ts` | 10 % |
  | `graph-builder.ts` | 55 % |
  | `note-rename.ts` | 82 % |
  | `html.ts` | 83 % |
  | `knowledge-graph.ts` | 84 % |
  | `ucd-reader.ts` | 85 % |
  | `synora-engine.ts` | 86 % |
  | `markdown-scanner.ts` | 86 % |

- **A committed score:** it goes stale with every change, and design doc 5.4 correctly says that the 0.4 score was not measured.
- **Untested behaviour revealed by survivors:** two groups of real gaps, listed with their mutants in Appendix D.
  - *HTML block tag names:* most names in the list of start condition 6 and the case-insensitivity of tag names are not tested. We removed 29 of the 62 names and the case flag (a throwaway change), and all 500 tests still pass. With this change, each of the two inputs below extracts the link `[[x]]`. The original code treats the second line of each input as the start of an HTML block, so it extracts no link.

    ```markdown
    para
    <aside>[[x]]
    ```

    ```markdown
    para
    <DIV>[[x]]
    ```

    A table-driven test over the names of the CommonMark list, in lower and upper case, would catch it (not tried).
  - *The facts of an error:* the message of `RenameError` and the `details` of most of its reasons are not checked (`new RenameError('destination-exists', [to])` can lose `[to]`), and neither is the name or the message of `UnsupportedOperationError`. These are the facts that identify the cause (Section 12).
- **Causes of equivalent survivors** (structural groups, with the cluster in the Architecture Review): we did not run the equivalence check of every survivor. The groups below are "equivalent (unverified)" or "defensible"; 117 of the survivors (survived or without coverage) are in `block-parser.ts`, `inline-parser.ts` and `line-cursor.ts`, and 19 in the Unicode reader (`ucd-reader.ts`), and Appendix D lists the remaining survivors as "not reviewed". Without the checker, this report has no class "type-invalid". The seven survivors in `graph-model.ts` are the guards that the midterm found type-invalid, and they belong to the group of guards below.
  - *The same order made in several places* (28 survivors in the sorts of `knowledge-graph.ts`, `link-resolver.ts`, `graph-builder.ts`, `markdown-scanner.ts` and `note-rename.ts`): the order of notes is made in each place, so each copy is redundant. Cluster B; the design change there (one owner of the order) makes these mutants disappear. (Not tried.)
  - *Guards against states that the structure excludes:* 19 survivors. Most are `?.` on maps that always hold the key, and two are `throw` statements that execution cannot reach. The seven in `graph-model.ts` belong to cluster C. The others guard the index maps of `KnowledgeGraph` and `LinkResolver` (`knowledge-graph.ts:29-30`, `:185-194`, `link-resolver.ts:58-59`). The guard at `knowledge-graph.ts:185-194` (`requireLink`) is part 2 of cluster C.
  - *Work-only mutants:* 24 survivors in the cached tail of the thematic-break line and in `htmlCanEnd`. They change only the amount of work, so they are defensible as mutants, but they show the missing work-count test (Section 9).
  - *A check made twice:* 25 survivors in two places. `renameNote` checks the destination against the engine's notes (`synora-engine.ts:181`, 5 survivors) and again on the disk. The `verify` step of `note-rename.ts` (`:173-199`, 20 survivors) fires only when the planner has a bug. The second check can stay as a safety net. To test it, break the planner on purpose through the `parse` parameter of its constructor. `chooseTarget` is private, but a parse function that loses the link of a rewritten file makes `plan()` throw `RenameError` with the reason `unrepresentable`. We tried this on a scratch copy, and it works.
  - *A loop bound checked twice* (for example `index <= values.length` at `normalization.ts:73` and `position <= value.length` at `inline-parser.ts:291`): the body ignores the extra step. We did not count this group; its survivors are among the "not reviewed" ones of Appendix D.

## 14. Sabotage Log

The Category column names the kind of mistake. We wrote sabotages 23 to 48 from the design doc and the code, without reading your tests. Sabotage 48 is the same change as midterm sabotage 4 (a lone CR); we list it, but do not count it as new. We wrote sabotages 49 to 52 afterwards, for error cases that the negative-scenario check (Section 12) found untested. The diffs are in Appendix B.

- *Swapped algorithm*, *Swapped variant:* a different but plausible variant of a rule.
- *Spec misreading:* a rule implemented the way someone who misread the specification would implement it.
- *Consistent error:* the same mistake in two places that the tests compare.
- *Data-dependent:* correct except for one kind of data, such as CRLF, tabs or a range in a data file.
- *Bypassed helper:* one caller skips a shared helper that the other callers use.
- *Wiring:* a guard or a step in the update path is missing or in the wrong order.
- *State:* a stale index or a wrong order of steps.
- *Performance regression:* still correct, but the work grows with the wrong quantity.
- *Classic:* the bug that people who know this kind of code expect to see first.

| # | Category | Target (module / behavior) | Result | Caught by |
| :--- | :--- | :--- | :--- | :--- |
| 23 | Swapped algorithm | Unicode: marks of equal class reordered by code point | CAUGHT | NormalizationTest vector, differential test, unit tests |
| 24 | Data-dependent | Unicode data: exclusion ranges keep only endpoints | CAUGHT | Vector, differential test, `ucd-reader.test.ts` |
| 25 | Classic | Unicode: a composed mark makes later marks look blocked | CAUGHT | Vector and differential test only |
| 26 | Bypassed helper | Resolver: path targets skip the NFC key | CAUGHT | `link-resolver.test.ts`, resolver fuzz |
| 27 | Spec misreading | Resolver: an ambiguous tier falls through | CAUGHT | 14 tests in 6 files |
| 28 | Data-dependent | Resolver: candidates sorted by locale | CAUGHT | `link-resolver.test.ts`, resolution property |
| 29 | State | Update: names that a note lost are not re-resolved | CAUGHT | `dependent-resolution`, update differential test |
| 30 | Wiring | Update: links resolved before the batch is indexed | CAUGHT | Incremental, rename and differential tests |
| 31 | Performance regression | Update: the whole reverse index rebuilt each time | NOT CAUGHT | — |
| 32 | Data-dependent | Parser: tabs ignored in the thematic-break pre-scan | CAUGHT | Spec differential test, parser property only |
| 33 | Classic | Parser: the space after `>` counted in characters | CAUGHT | Spec differential test, parser property only |
| 34 | Data-dependent | HTML: end condition 1 is case-sensitive | CAUGHT | `markdown-parser.test.ts` |
| 35 | Classic | Parser: lazy continuation not under list items | CAUGHT | Seeded properties only (20 of 20 seeds with fresh seeds) |
| 36 | Performance regression | Inline parser: terminator search at every `<` | NOT CAUGHT | — |
| 37 | Spec misreading | Collector: the first `[[` kept | CAUGHT | `wiki-links.test.ts`, robustness property |
| 38 | Data-dependent | Frontmatter: CRLF shortened before YAML | NOT CAUGHT | — |
| 39 | Data-dependent | Frontmatter: numbers accepted in aliases | CAUGHT | `frontmatter.test.ts` |
| 40 | Spec misreading | Rename: path links also try the bare name | CAUGHT | Rename integration |
| 41 | Data-dependent | Rename: `#` not escaped | CAUGHT | Rename integration and property |
| 42 | Wiring | Rename: destination check follows symbolic links | NOT CAUGHT | — |
| 43 | Spec misreading | Graph: degree counts support | CAUGHT | 10 tests in 8 files |
| 44 | Swapped variant | Analysis: weak components follow outgoing edges only | CAUGHT | 9 tests in 6 files |
| 45 | State | Update: deletions after additions | CAUGHT | `knowledge-graph`, rename, differential test |
| 46 | Consistent error | Resolver: `.md` stripped from link targets | CAUGHT | `link-resolver.test.ts`, properties |
| 47 | Classic | Inline parser: unmatched backtick run rescanned | CAUGHT | Parser tests, spec differential test, robustness |
| 48 | Data-dependent | Parser: lone CR is not a line ending (the same change as midterm sabotage 4) | CAUGHT | `markdown-parser.test.ts`, span invariants |
| 49 | Spec misreading | Analysis: `findShortestPath` checks the end note first | NOT CAUGHT | — |
| 50 | Wiring | Engine: `renameNote` names the destination in the unknown-note error | NOT CAUGHT | — |
| 51 | Bypassed helper | Rename: the stale check skips the renamed note | NOT CAUGHT | — |
| 52 | Data-dependent | Rename: `<` is not escaped in the new target | NOT CAUGHT | — |

For each of the eight sabotages that were not caught, we wrote a check test. It passes on your code and fails on the sabotage (Appendix C).

**Sabotage 31 (not caught).** With the sabotage, `KnowledgeGraph.apply` rebuilds the index of links by target from all links at every update. The result is the same, and the work grows with the vault. Design doc 4.5 and AC-11.8 state that an update avoids work on unaffected data. A test that counts the calls of `LinkResolver.targetKey` after a text-only change in 300 notes that each link to the next one, and the last to the first, would have caught it (303 calls against 10 or fewer).

**Sabotage 36 (not caught).** With the sabotage, `htmlCanEnd` searches for the terminator again at every `<`, so a paragraph of 2,000 unclosed `<` does 2,000 searches, where the check test allows at most 5. A test that counts calls of `String.prototype.indexOf('>')` would have caught it. A time limit would not catch it: with the sabotage, 150,000 `<` still parse in under a second on our machine.

**Sabotage 38 (not caught).** With the sabotage, the CRLF line endings of frontmatter are changed to LF before YAML parsing. The span of a diagnostic then starts on the line break instead of the text; for `tags: 5` it covers a space and not `5`. A negative test for frontmatter errors that repeats each case with CRLF and CR, and compares `text.slice(span)` with the offending text, would have caught it.

**Sabotage 42 (not caught).** With the sabotage, the destination check uses `stat` instead of `lstat`, so `renameNote('A.md', 'Linked/B.md')` with `Linked` a symbolic link to a folder outside the vault writes `B.md` outside the vault. Your code refuses this destination with `destination-excluded`, because `lstat` (`synora-engine.ts:81`) does not follow the link. Design doc 4.7 refuses a destination whose path goes through a file, and it does not mention symbolic links. A test with a symbolic link as a destination folder would have caught it.

**Sabotages 49 and 50 (not caught).** With two unknown notes, `findShortestPath` should name the start note. Your README states this rule: «якщо у `findShortestPath(from, to)` невідомі обидві нотатки, помилка називає `from`» ("if both notes are unknown, the error names `from`"). With sabotage 49 it names the end note, and with sabotage 50 `renameNote` names the destination for an unknown source. Your engine and rename tests check only the class (`toThrow(UnknownNoteError)` at `synora-engine.integration.test.ts:238-240`, `toBeInstanceOf(UnknownNoteError)` at `note-rename.integration.test.ts:251`), and no test calls `findShortestPath` with two unknown notes (`graph-analysis.test.ts:120-121` has one unknown note each). A test that compares the error with `new UnknownNoteError('Start.md')` would have caught both.

**Sabotage 51 (not caught).** With the sabotage, the stale check no longer compares the renamed note with the engine's state. The one stale test edits a link source (`Index.md`). A second test that edits the renamed note itself would have caught it.

**Sabotage 52 (not caught).** With the sabotage, `<` is not escaped in a rewritten target. For a new name `x<b>y.md`, the link becomes `[[x<b>y]]`, and the inline tag `<b>` splits it. Your tests and generators never use `<` in a name. A rename test with a new name that contains each character of the escape set would have caught it.

Sabotage 35 is caught only by seeded properties. The catch is the same on every run, because the seed is fixed; with 20 fresh seeds it was caught in 20 of 20. A unit test of the rule would make the failure name the rule.

## 15. Confirmed Bugs

| # | Behavior (input → expected vs actual) | Evidence |
| :--- | :--- | :--- |
| 2 | A paragraph `<a` + 24 times `··b` (two spaces, then `b`) + ` !>` (77 characters) → expected: parsed at once, no links (commonmark.js: 0.1 ms); actual: seconds on our machine, and the time grows about 4 times with every 2 more words (83 characters take 235 times as long as 59). In a folder, `build()` is blocked for that time | Hypothesis test H2 |
| 3 | A vault with `A.md` and `we\ird.md` (`[[A]]`) → `renameNote('A.md', 'K.md')` expected: success, or a `RenameError` that leaves disk and engine unchanged; actual: `K.md` is written and `we\ird.md` rewritten, then `TypeError: Invalid changed path "we\ird.md"`; the engine still shows `A.md`. Second input: the destination `a<LF>b.md` (with a real line break) → `update()` accepts such a path, and `renameNote` refuses it with `RenameError` `invalid-path` | Hypothesis test H3 (two tests) |
| 4 | `A.md`, `B.md` (`[[A]] [[B]]`), `C.md` (`[[A]]`); `Promise.allSettled([renameNote('A.md','A1.md'), renameNote('B.md','B1.md')])` → expected: both succeed, or one rejects, and the folder equals a rebuild; actual: both succeed, `B.md` reappears next to `B1.md`, and `B1.md` keeps `[[A]]`, which is unresolved after a rebuild (20 of 20 runs) | Hypothesis test H4 |
| 5 | `renameNote('A.md', 'K.md')` when the link source `B.md` was deleted after `build()` → expected: `ScanError` with reason `not-found` (as `update()` gives for a vanished file); actual: reason `unreadable`, message "Cannot scan …/B.md: unreadable" | Hypothesis test H5 |
| 6 | `B.md` and `K.md` in a folder; `build()`; then `A.md` is written and `update({ added: ['A.md'], modified: [], deleted: [] })` → `getIsolatedNotes()` expected: `["A.md","B.md","K.md"]` (the order of a fresh `build()`, and the README order); actual: `["B.md","K.md","A.md"]`; `getWeaklyConnectedComponents()` expected `[["A.md"],["B.md"],["K.md"]]`; actual `[["B.md"],["K.md"],["A.md"]]` | Hypothesis test H6 |
| 7 | `A.md` = `a`, `B.md` = `[[A]]`; `renameNote('A.md', 'K\u0000k.md')` (a NUL character in the destination) → expected: `RenameError` with the reason `invalid-path`; actual: `ScanError` with the reason `unreadable` ("Cannot scan …/K\u0000k.md: unreadable"); the disk is unchanged | Hypothesis test H7 |
| 8 | The same vault; `renameNote('A.md', 'K\ud800k.md')` (a lone surrogate in the destination) → expected: a refusal that changes nothing, or an engine that equals a rebuild; actual: the call succeeds, the engine holds the id `K\ud800k.md` and the link of `B.md` is unresolved; a rebuild holds `K\ufffdk.md` and the link is resolved | Hypothesis test H8 |

### Bug 2: A regular expression for HTML open tags backtracks exponentially

Design doc 4.2 promises «Перед перевіркою визначається, чи далі в абзаці є відповідний завершальний маркер, тому незакриті конструкції не спричиняють повторного сканування» ("before the check, the code determines whether a matching closing marker follows in the paragraph, so unclosed constructs do not cause repeated scanning"). A tag that never closes breaks it: `parseNote` takes seconds on a paragraph of 77 characters. Example: the paragraph `<a  b  b  b  b … !>`. In this input, two spaces separate the words, then comes a character that cannot continue a tag, and a `>` follows later. Your inline parser checks that a `>` exists (`inline-parser.ts:204`), then tries the open-tag pattern. The whitespace pattern `SPACE` in `html.ts:2` has the branch `[ \t]+\n?[ \t]*`, which can split a run of two spaces in two ways, and `ATTRIBUTE` (`html.ts:5`), which starts with this pattern, is repeated by `(?:ATTRIBUTE)*` (`html.ts:6`). The same pattern is used for start condition 7 of HTML blocks (`html.ts:33`).

| Words (k) | Length | Time of `parseNote` against the row for 18 words | commonmark.js |
| :--- | :--- | :--- | :--- |
| 18 | 59 | 1 | under 3 ms |
| 20 | 65 | 3.9 | under 1 ms |
| 22 | 71 | 22 | under 1 ms |
| 24 | 77 | 61 | under 1 ms |
| 26 | 83 | 235 | under 1 ms |

The machine was busy during the run, so only the ratios are the finding. A note like this stops `build()` for the whole folder, and the CLI too. Three inputs have the same cause:

| Input | Time |
| :--- | :--- |
| Words separated by two spaces, from 18 to 26 words (the table) | grows 235 times, about 4 times with every 2 more words |
| A prose paragraph of 215 characters with words separated by two spaces; its form is `Write <b` + the words + `(really).  Compare 2 > 1. [[Target]]` | takes seconds; 26 words take about 4 times as long as 24 words |
| A quadratic form: `<a` followed by n spaces and `!>` | 4 times as long for 2 times the spaces (4,000, 8,000 and 16,000 spaces), where commonmark.js stays under 1 ms |

The promise of design doc 4.2 does not hold for tags: the look-up proves only that a `>` exists later. Your fuzz generators build HTML from fixed short tokens, so they never make a tag with a long attribute list, and a time budget is not part of the parser property.

**How correct testing would have found it.** A fuzz test whose generator builds tags with many attributes and every kind of whitespace, and a work or time budget per parse. Backtracking in a regular expression is a classic failure mode of regex-based parsers.

**Check test.** Hypothesis test H2 (Appendix C) uses a time limit because the work of a regular expression cannot be counted; we set it at one second, and the input is 77 characters.

**A fix that works.** The cause is a pattern that can match a run of spaces in more than one way. A pattern in which every run of spaces has one way to match removes it. In `html.ts`, the whitespace patterns `SPACE` and `OPTIONAL_SPACE` need one changed line each, and the same change fixes start condition 7 of HTML blocks (`html.ts:33`). We tried it on a scratch copy: the 77-character input is parsed in under 1 ms, `<a` followed by 32,000 spaces and `!>` in under 5 ms, and all 500 tests pass, together with hypothesis test H2. A scanner of about 55 lines that reads the tag once, from left to right, also works; it is larger and riskier.

### Bug 3: `renameNote` writes files before it checks paths

`renameNote('A.md', 'K.md')` in a vault that also holds `we\ird.md` with the link `[[A]]` writes `K.md`, rewrites `we\ird.md`, and then throws `TypeError: Invalid changed path "we\ird.md"`; the engine still lists `A.md`. Two causes meet here: the three rules for a valid path (cluster B) and the order of the steps of `renameNote` (cluster D). Both clusters (Section 6) give the design change.

The README and design doc 4.7 both say that the checks come before the writes (both quotes are in cluster D, Section 6). With a note named `we\ird.md`, the check of `update()` comes after the writes, and the message `Invalid changed path "we\ird.md"` names a path that the caller never passed.

After the failure, the engine still lists `A.md` and the disk holds `K.md`, so a second call fails, and how it fails depends on the vault:

| Vault | Second call | Result |
| :--- | :--- | :--- |
| `A.md` = `a`, `we\ird.md` = `[[A]]` (the vault of the table) | `renameNote('we\ird.md', 'Q.md')` | `RenameError` with the reason `stale-note` |
| `A.md` = `x [[we\\ird]]`, `we\ird.md` = `x [[A]]` (`A.md` also links to the backslash note) | `renameNote('we\ird.md', 'Q.md')` | `ScanError` with the reason `unreadable`: "Cannot scan …/A.md: unreadable", because `A.md` no longer exists |

If the renamed note itself has a backslash in its name, the first call fails in the same way. Take `we\ird.md` = `a` and `B.md` = `[[we\\ird]]`. Then `renameNote('we\ird.md', 'K.md')` throws the same `TypeError`, `B.md` is rewritten to `[[K]]`, and the engine still lists `we\ird.md`.

A second input of the same cause is a name with a line break (`<LF>` stands for a real line break in a file name). Take the vault with `A.md` = `a`.

- A file `a<LF>b.md` is accepted by `build()`, and `update({ added: ['a<LF>b.md'], … })` accepts it too.
- `renameNote('A.md', 'a<LF>b.md')` is refused with `RenameError` and the reason `invalid-path`, because of a line-break check that only `renameNote` has (`synora-engine.ts:175`).
- The entry-point test of cluster B (Section 6) gives the same result for this name: `update()` accepts it and `renameNote` rejects it.

The README promises an `invalid-path` rejection for an incorrect path, and it does not say that a path which `update()` takes can be incorrect for `renameNote`.

We tried one added line in `validChangePath` (no line break in a path) on a scratch copy: `update()` then refuses the name too, the second test of hypothesis test H3 passes, `tsc` is clean and all 500 tests pass.

What the correct result is for such a name is your decision (cluster B gives the options). Hypothesis test H3 accepts both outcomes that the invariant of cluster B allows: a rename that equals a fresh `build()`, or a `RenameError` that leaves disk and engine unchanged. The second test of H3, the one with the line break, accepts either rule as long as `update()` and `renameNote` agree on the path: both take it, or both refuse it.

**How correct testing would have found it.** A rename property whose names include every character that a file name can hold; one name, `we\ird`, is enough (Section 10).

### Bug 4: Two `renameNote` calls at the same time corrupt the vault

In the vault of the table, `Promise.allSettled` over `renameNote('A.md','A1.md')` and `renameNote('B.md','B1.md')` leaves `B.md` next to `B1.md`, and `B1.md` keeps `[[A]]`. The README does not say whether calls may overlap, and the engine does not queue them. Rename 1 reads and rewrites `B.md` after rename 2 has already moved it, so the old `B.md` is created again. Public methods that return promises are used with `Promise.all` in ordinary code, so this is reachable through the public API (decision in Section 6, "Decisions to write down"). Cluster D (Section 6) gives the design change.

**How correct testing would have found it.** One test that starts two operations together and compares disk and engine with a fresh `build()`; the project has no concurrency test (Section 12).

### Bug 5: A vanished file is reported with the wrong cause

Neither the README nor the design doc names the reasons of a `ScanError`, so the rule here is that one engine should give one reason for one vanished file. Take the vault `A.md` = `a` and `B.md` = `[[A]]`, call `build()`, and delete `B.md`. Then `renameNote('A.md', 'K.md')` rejects with a `ScanError` whose reason is `unreadable` ("Cannot scan …/B.md: unreadable"). The reason should be `not-found`, as `update()` gives for the same deleted file. The cause is `readOriginal` in `synora-engine.ts:57`, which always reports `unreadable`, although the scanner and `update()` report `not-found` when the error code is `ENOENT` (file not found). Cluster D (Section 6) gives the design change.

**How correct testing would have found it.** A negative test per failure of `renameNote` that checks the error reason, as your `update()` tests do (`incremental-update.integration.test.ts:173`).

### Bug 6: Notes come in another order after `update()` than after `build()`

Take a folder with `B.md` and `K.md`, call `build()`, write `A.md`, and call `update({ added: ['A.md'], modified: [], deleted: [] })`. Then `getIsolatedNotes()` returns `["B.md","K.md","A.md"]` and `getWeaklyConnectedComponents()` returns `[["B.md"],["K.md"],["A.md"]]`. A new `build()` of the same folder returns `["A.md","B.md","K.md"]` and `[["A.md"],["B.md"],["K.md"]]`.

The README says (line 190): «Порядок результатів: нотатки за `NoteId` (порівняння кодових одиниць UTF-16), посилання — за нотатками, а всередині нотатки в порядку тексту» ("Order of results: notes by `NoteId` (comparison by UTF-16 code units), links by note, and inside a note in the order of the text"). Design doc 4.4 says «Нотатки повертаються в порядку `NoteId`» ("Notes are returned in the order of `NoteId`"). Both lists are lists of notes. The README declares only the order of edges and neighbours outside the contract.

Your update differential test sorts `isolated` and canonicalises the components before it compares them (`update-differential.test.ts:63-64`), so it cannot see the order. The midterm report advised comparing lists as arrays. After `build()`, `GraphModel` fills its map in `NoteId` order, so the order is right there. `update()` adds the new note at the end.

**What fixes it.** Sorting the ids in `GraphModel.getNoteIds` by code units (one line) makes both lists follow `NoteId` order. We tried it on a scratch copy: hypothesis test H6 passes, `tsc` is clean and all 500 tests pass.

**How correct testing would have found it.** A comparison of the lists of isolated notes and components as arrays, in the stated order, after each step of the update differential test.

### Bug 7: `renameNote` gives the wrong error for a NUL character

Take the vault `A.md` = `a` and `B.md` = `[[A]]`. The call `renameNote('A.md', 'K\u0000k.md')` (a NUL character in the destination) rejects with a `ScanError` whose reason is `unreadable` and whose message is "Cannot scan …/K\u0000k.md: unreadable". Expected: a `RenameError` with the reason `invalid-path`, which the call gives for `New.txt`, `../New.md` and a name with a line break. The disk and the engine are unchanged. A caller that handles `RenameError` for a bad path does not catch this error, and the message names a scan of a file that never existed.

Your README (line 195) says: «`renameNote` нічого не записує й не змінює граф, якщо відхиляє перейменування з `RenameError` (`reason`, `details`): шлях неправильний чи той самий (`invalid-path`, `same-path`)» ("`renameNote` writes nothing and does not change the graph if it rejects the rename with a `RenameError` (`reason`, `details`): the path is incorrect or the same (`invalid-path`, `same-path`)"). Design doc 4.7 (version 0.4) says: «Операція відхиляється до будь-якого запису, якщо шлях некоректний або збігається зі старим» ("The operation is rejected before any write if the path is incorrect or equals the old one").

The cause is two functions in `synora-engine.ts`. The path rule `validChangePath` (line 101) has no rule for a NUL character, so the check passes. Then `checkDestination` asks the file system about the path, the file system refuses the NUL character, and the function reports every error other than "not found" as `ScanError` with `unreadable` (line 86). Hypothesis test H7 (Appendix C) checks for the `RenameError` and for an unchanged disk and engine, and it fails on the graded commit because the error is a `ScanError`.

**How correct testing would have found it.** The test of `invalid-path` (`note-rename.integration.test.ts:243`) loops over six destinations. A seventh, with a NUL character, finds it. The same list should hold the destinations that a file system cannot store.

**What fixes it.** The path rule needs one more condition: no NUL character. We tried one added line in `validChangePath` on a scratch copy: hypothesis test H7 passes, `tsc` is clean and all 500 tests pass.

### Bug 8: `renameNote` accepts a lone surrogate and differs from a rebuild

Take the same vault. The call `renameNote('A.md', 'K\ud800k.md')` succeeds without an error. A lone surrogate is easy to produce, for example when a caller shortens a name with `slice` in the middle of an emoji. The file system cannot store it, and it writes the name with `U+FFFD` in its place. Afterwards the disk holds `K\ufffdk.md`, but the engine holds the id `K\ud800k.md`, and the link of `B.md` is unresolved. A new `build()` of the same folder holds `K\ufffdk.md` with the link resolved. Expected: a refusal that changes nothing, or an engine that equals a rebuild.

Requirement EXT-03.5 of your design doc (version 0.4) says: «Після перейменування граф оновлюється інкрементально, а його вершини, ребра, метадані й статуси посилань еквівалентні результату повної перебудови» ("After the rename the graph is updated incrementally, and its vertices, edges, metadata and link statuses are equivalent to the result of a full rebuild"). The README (line 194) says the same: the result equals a full rebuild.

The cause is the same path rule as in Bug 7: `validChangePath` accepts every string, and the engine keeps the string as given, while the file system changes it. Hypothesis test H8 accepts both outcomes (a `RenameError` that changes nothing, or an engine equal to a rebuild). It fails on the graded commit because the engine differs from the rebuild in the id, the link status and the edges.

**How correct testing would have found it.** A negative test that renames to a destination which a file system cannot store, and compares the engine with a rebuild afterwards. It belongs next to the NUL case of Bug 7. The rename property cannot find it: it draws names from a list of 7 (Section 10) and never reaches `invalid-path`.

**What fixes it.** The same path rule: refuse a lone surrogate. We tried one added line in `validChangePath` on a scratch copy: hypothesis test H8 passes, `tsc` is clean and all 500 tests pass.

## 16. Further Feedback

### Positive

- **Independent oracles for every large group,** with their limits stated. The Unicode test applies the official vector to all six columns and uses `String.normalize()` only where the runtime knows the code points (`DerivedAge.txt`). We ran the official file ourselves. We compared 1,101,105 code points and 300,000 random strings of combining marks, Hangul and exclusions with `String.normalize()`, and checked the other 13,007 code points (new in Unicode 18) for the normalisation identities: no difference.
- **Comparison with a fresh `build()` after every step.** In our own runs, 41,304 incremental checks and 4,884 renames did not find any difference in content between `update()` and a rebuild. Only the order of two lists differs (Bug 6).
- **The rename design.** The rename plans first, verifies by re-parsing every changed file, and writes only after the checks pass. Every rejection reason that we reached left the disk and the engine unchanged. In our rename runs, no byte outside a rewritten link changed, including the BOM and the line endings.
- **A written account of the state.** Design doc 5.4 and the README state what is tested and what is not (the mutation scope, the coverage list, the open rules). Every README claim in the table of Section 8 held; Bugs 3, 6, 7 and 8 are about other README statements.

### Improvement

- **Test performance bounds, not only results.** The three missing tests of this report (Bug 2, sabotage 31, sabotage 36) have one cause. The design doc states what the work depends on, and the tests check the answer only.
- **Test the failures of the new operations as you tested the old ones.** `build` and `update` have a test for each failure. `renameNote` has the same failures with fewer tests (Section 12).

## 17. Action Items

- **High: put the bounded-work rules of design doc 4.2 and 4.5 under test.** Add a work-count test for the update path and for the HTML terminator search, and a fuzz test with tag attributes (Section 9, Section 15, Bug 2).
- **High: make `build()`, `update()` and `renameNote` agree on what a note id is.** Start with one module that owns the id rules (Section 6, cluster B). Make `renameNote` check everything before it writes (cluster D gives the plan, the apply step and the commit), and handle a destination with a NUL character or a lone surrogate. Decide the rule for concurrent calls and for a failed write (Section 6, clusters B and D, "API design", Bugs 3 to 5, 7 and 8).
- **Medium: add the missing negative tests, and compare lists as arrays.** Cover sabotages 38 and 42, the error cause of `UnknownNoteError` and the rename failures (Section 12). Compare the isolated notes and the components after `update()` as arrays, and fix the order (Bug 6).
- **Medium: run mutation testing on the whole core with the TypeScript checker, and read the survivors** (Section 13; the recipe is there).
- **Low: add a unit test for the rename planner, and one example per rule that only a differential test catches** (Section 9).
- **Look for problems beyond this report before your final submission:** this report is a direction for improving the project, not a list to work through. The final grading runs the whole process again: fresh sabotages, a new search for bugs, mutation testing and comparisons with the reference on new inputs. Fixing only the findings listed here is therefore not enough. Run the same kinds of checks yourself, with LLM help if you like.

The algorithmic core must have at least 3,000 lines at the final submission. Section 1 gives the current figure, and Appendix A lists the files that count.

## Appendix A: Core Classification

Counted with `cloc --by-file --quiet src` (code lines). The table lists all 29 files of `src`, one row for each. The files that are counted add up to 2,678 lines.

| File | Code lines | Counted as core | What the file does |
| :--- | ---: | :--- | :--- |
| `src/markdown/block-parser.ts` | 763 | yes | CommonMark block structure, containers, lazy lines, quotes and callouts, setext headings, HTML block conditions |
| `src/markdown/inline-parser.ts` | 351 | yes | Code spans, escapes, links, raw inline HTML |
| `src/markdown/line-cursor.ts` | 94 | yes | Column and tab arithmetic |
| `src/markdown/html.ts` | 40 | yes | Start and end conditions of HTML blocks and inline HTML |
| `src/markdown/ast.ts` | 100 | yes | Node types of the parser |
| `src/markdown/markdown-parser.ts` | 5 | yes | Entry point of the parser |
| `src/knowledge/wiki-links.ts` | 156 | yes | Link extraction from the tree |
| `src/knowledge/frontmatter.ts` | 140 | yes | Block detection and field rules around the `yaml` library |
| `src/knowledge/knowledge-parser.ts` | 19 | yes | Composes frontmatter, parser and collector |
| `src/knowledge/types.ts` | 24 | yes | Note and link records |
| `src/resolver/link-resolver.ts` | 95 | yes | Tiered lookup, ambiguity, index maintenance |
| `src/resolver/key-normalizer.ts` | 3 | yes | NFC key |
| `src/graph/graph-model.ts` | 117 | yes | Directed graph with edge support |
| `src/graph/graph-builder.ts` | 21 | yes | Graph from resolutions |
| `src/graph/graph-analysis.ts` | 125 | yes | Shortest path, weak components, cycle |
| `src/engine/knowledge-graph.ts` | 180 | yes | Incremental update of the indexes |
| `src/rename/note-rename.ts` | 196 | yes | Rename planning and verification |
| `src/unicode/normalization.ts` | 129 | yes | NFD, NFC, Hangul, ordering, composition |
| `src/unicode/ucd-reader.ts` | 120 | yes | Reader of the data files and tables |
| `src/scanner/markdown-scanner.ts` | 87 | no | Recursive walk, ordering, error classes |
| `src/engine/synora-engine.ts` | 255 | no | The public class: wiring and file operations |
| `src/graph/errors.ts` | 17 | no | Exception classes |
| `src/rename/errors.ts` | 20 | no | Exception class and reason union |
| `src/types/api.ts` | 54 | no | Public types |
| `src/types/index.ts` | 13 | no | Public types |
| `src/index.ts` | 12 | no | Exports |
| `src/cli.ts` | 6 | no | CLI |
| `src/cli/cli.ts` | 210 | no | CLI |
| `src/cli/visualize.ts` | 96 | no | CLI |

The data files under `data/ucd` (Unicode 18.0.0) are data and are not counted.

## Appendix B: Sabotage Diffs

Each diff is the change that we made on a copy of your code. The patch files apply to the graded commit.

### Sabotage 23: canonical reordering loses the order of equal-class marks

```diff
diff --git a/src/unicode/normalization.ts b/src/unicode/normalization.ts
index 343f188..9c0a31f 100644
--- a/src/unicode/normalization.ts
+++ b/src/unicode/normalization.ts
@@ -70,23 +70,21 @@ function combiningClass(value: number, classes: Map<number, number>): number {
 }
 
 function reorder(values: number[], classes: Map<number, number>): void {
-  for (let index = 1; index < values.length; index++) {
-    const value = values[index] ?? 0;
-    const ccc = combiningClass(value, classes);
-    if (ccc === 0) {
+  let index = 0;
+  while (index < values.length) {
+    if (combiningClass(values[index] ?? 0, classes) === 0) {
+      index += 1;
       continue;
     }
-    let position = index;
-    while (position > 0) {
-      const previous = values[position - 1] ?? 0;
-      const previousClass = combiningClass(previous, classes);
-      if (previousClass <= ccc) {
-        break;
-      }
-      values[position] = previous;
-      position -= 1;
+    let end = index;
+    while (end < values.length && combiningClass(values[end] ?? 0, classes) !== 0) {
+      end += 1;
     }
-    values[position] = value;
+    const run = values
+      .slice(index, end)
+      .sort((a, b) => combiningClass(a, classes) - combiningClass(b, classes) || a - b);
+    values.splice(index, run.length, ...run);
+    index = end;
   }
 }
 
```

### Sabotage 24: composition-exclusion ranges keep only their endpoints

```diff
diff --git a/src/unicode/ucd-reader.ts b/src/unicode/ucd-reader.ts
index 0bc0af8..61b3dba 100644
--- a/src/unicode/ucd-reader.ts
+++ b/src/unicode/ucd-reader.ts
@@ -63,9 +63,8 @@ export function parseCompositionExclusions(text: string): Set<number> {
     }
     const first = codePoint(match[1] ?? '');
     const last = match[2] === undefined ? first : codePoint(match[2]);
-    for (let value = first; value <= last; value++) {
-      exclusions.add(value);
-    }
+    exclusions.add(first);
+    exclusions.add(last);
   }
   return exclusions;
 }
```

### Sabotage 25: a composed mark makes later marks look blocked

```diff
diff --git a/src/unicode/normalization.ts b/src/unicode/normalization.ts
index 343f188..614bdf5 100644
--- a/src/unicode/normalization.ts
+++ b/src/unicode/normalization.ts
@@ -120,6 +120,7 @@ function compose(values: readonly number[]): number[] {
           compositions.get(compositionKey(starterValue, value));
         if (composite !== undefined) {
           result[starter] = composite;
+          lastClass = ccc;
           continue;
         }
       }
```

### Sabotage 26: path-style targets skip the NFC key

```diff
diff --git a/src/resolver/link-resolver.ts b/src/resolver/link-resolver.ts
index 9dfd5f0..75872d0 100644
--- a/src/resolver/link-resolver.ts
+++ b/src/resolver/link-resolver.ts
@@ -82,8 +82,9 @@ export class LinkResolver {
   }
 
   resolve(occurrence: WikiLinkOccurrence): LinkResolution {
-    const key = this.targetKey(occurrence);
-    const tiers: readonly LookupTier[] = occurrence.target.includes('/') ? ['path'] : NAME_TIERS;
+    const byPath = occurrence.target.includes('/');
+    const key = byPath ? occurrence.target : this.targetKey(occurrence);
+    const tiers: readonly LookupTier[] = byPath ? ['path'] : NAME_TIERS;
     const base = { text: occurrence.raw, source: occurrence.source };
     for (const tier of tiers) {
       const candidates = this.indexes[tier].get(key);
```

### Sabotage 27: an ambiguous name tier falls through to the next tier

```diff
diff --git a/src/resolver/link-resolver.ts b/src/resolver/link-resolver.ts
index 9dfd5f0..57584f3 100644
--- a/src/resolver/link-resolver.ts
+++ b/src/resolver/link-resolver.ts
@@ -85,18 +85,24 @@ export class LinkResolver {
     const key = this.targetKey(occurrence);
     const tiers: readonly LookupTier[] = occurrence.target.includes('/') ? ['path'] : NAME_TIERS;
     const base = { text: occurrence.raw, source: occurrence.source };
+    let ambiguous: LinkResolution | null = null;
     for (const tier of tiers) {
       const candidates = this.indexes[tier].get(key);
       if (candidates === undefined) {
         continue;
       }
       const sorted = [...candidates].sort(byCodeUnits);
-      const link: LinkInfo =
-        sorted.length === 1
-          ? { ...base, status: 'resolved', target: sorted[0] as NoteId }
-          : { ...base, status: 'ambiguous', candidates: sorted };
+      if (sorted.length > 1) {
+        // an ambiguous level may still be settled by a lower-priority level
+        ambiguous ??= { occurrence, link: { ...base, status: 'ambiguous', candidates: sorted }, tier };
+        continue;
+      }
+      const link: LinkInfo = { ...base, status: 'resolved', target: sorted[0] as NoteId };
       return { occurrence, link, tier };
     }
+    if (ambiguous !== null) {
+      return ambiguous;
+    }
     return { occurrence, link: { ...base, status: 'unresolved' }, tier: null };
   }
 }
```

### Sabotage 28: ambiguous candidates sorted by locale

```diff
diff --git a/src/resolver/link-resolver.ts b/src/resolver/link-resolver.ts
index 9dfd5f0..4904547 100644
--- a/src/resolver/link-resolver.ts
+++ b/src/resolver/link-resolver.ts
@@ -90,7 +90,7 @@ export class LinkResolver {
       if (candidates === undefined) {
         continue;
       }
-      const sorted = [...candidates].sort(byCodeUnits);
+      const sorted = [...candidates].sort((a, b) => a.localeCompare(b));
       const link: LinkInfo =
         sorted.length === 1
           ? { ...base, status: 'resolved', target: sorted[0] as NoteId }
```

### Sabotage 29: a modified note re-resolves dependents only for its new names

```diff
diff --git a/src/engine/knowledge-graph.ts b/src/engine/knowledge-graph.ts
index 601d00d..256239c 100644
--- a/src/engine/knowledge-graph.ts
+++ b/src/engine/knowledge-graph.ts
@@ -127,7 +127,7 @@ export class KnowledgeGraph {
     const before = this.nameKeys(previous);
     const after = this.nameKeys(next);
     for (const [name, key] of before) {
-      if (!after.has(name)) {
+      if (!after.has(name) && next === undefined) {
         changedNames.add(key);
       }
     }
```

### Sabotage 30: links resolved before the batch is indexed

```diff
diff --git a/src/engine/knowledge-graph.ts b/src/engine/knowledge-graph.ts
index 601d00d..fc4e876 100644
--- a/src/engine/knowledge-graph.ts
+++ b/src/engine/knowledge-graph.ts
@@ -97,8 +97,6 @@ export class KnowledgeGraph {
       }
       this.resolver.addNote(note);
       this.collectNames(changedNames, previous, note);
-    }
-    for (const note of ordered) {
       this.addLinksOf(note);
     }
     const dependents = new Set<LinkId>();
```

### Sabotage 31: the whole reverse index rebuilt at every update (not caught)

```diff
diff --git a/src/engine/knowledge-graph.ts b/src/engine/knowledge-graph.ts
index 601d00d..ceebc0a 100644
--- a/src/engine/knowledge-graph.ts
+++ b/src/engine/knowledge-graph.ts
@@ -102,6 +102,10 @@ export class KnowledgeGraph {
       this.addLinksOf(note);
     }
     const dependents = new Set<LinkId>();
+    this.linksByTarget.clear();
+    for (const [link, resolution] of this.resolutions) {
+      addTo(this.linksByTarget, this.resolver.targetKey(resolution.occurrence), link);
+    }
     for (const key of changedNames) {
       for (const link of this.linksByTarget.get(key) ?? []) {
         if (!changedSources.has(this.requireLink(link).occurrence.source)) {
```

### Sabotage 32: tabs ignored in the thematic-break pre-scan

```diff
diff --git a/src/markdown/block-parser.ts b/src/markdown/block-parser.ts
index 1d2f2a5..e3b4f41 100644
--- a/src/markdown/block-parser.ts
+++ b/src/markdown/block-parser.ts
@@ -423,7 +423,7 @@ export class BlockParser {
       let start = cursor.lineEnd;
       for (let position = cursor.lineEnd - 1; position >= cursor.lineStart; position--) {
         const char = cursor.charAt(position);
-        if (!isSpaceOrTab(char)) {
+        if (char !== ' ') {
           if (marker === '' && '*-_'.includes(char)) {
             marker = char;
           } else if (char !== marker) {
```

### Sabotage 33: the space after `>` consumed by characters, not columns

```diff
diff --git a/src/markdown/block-parser.ts b/src/markdown/block-parser.ts
index 1d2f2a5..20b7350 100644
--- a/src/markdown/block-parser.ts
+++ b/src/markdown/block-parser.ts
@@ -356,7 +356,7 @@ export class BlockParser {
     cursor.advanceNextNonspace();
     cursor.advanceOffset(1, false);
     if (isSpaceOrTab(cursor.charAt(cursor.offset))) {
-      cursor.advanceOffset(1, true);
+      cursor.advanceOffset(1, false);
     }
     return true;
   }
```

### Sabotage 34: HTML block end condition 1 is case-sensitive

```diff
diff --git a/src/markdown/html.ts b/src/markdown/html.ts
index d0bce47..4d8f64c 100644
--- a/src/markdown/html.ts
+++ b/src/markdown/html.ts
@@ -37,7 +37,7 @@ export const HTML_BLOCK_START: readonly RegExp[] = [
 
 // End conditions 1-5; conditions 6 and 7 end at a blank line.
 export const HTML_BLOCK_END: readonly RegExp[] = [
-  /<\/(?:pre|script|style|textarea)>/i,
+  /<\/(?:pre|script|style|textarea)>/,
   /-->/,
   /\?>/,
   />/,
```

### Sabotage 35: lazy continuation only under block quotes, not list items

```diff
diff --git a/src/markdown/block-parser.ts b/src/markdown/block-parser.ts
index 1d2f2a5..1865e1e 100644
--- a/src/markdown/block-parser.ts
+++ b/src/markdown/block-parser.ts
@@ -495,7 +495,8 @@ export class BlockParser {
       return BlockStart.None;
     }
     const rest = cursor.restFromNextNonspace();
-    const lazy = !this.allClosed && this.tip.kind === 'paragraph';
+    const lazy =
+      !this.allClosed && this.tip.kind === 'paragraph' && this.lastMatchedContainer.kind === 'blockQuote';
     const interruptsParagraph = container.kind === 'paragraph' || lazy;
     const condition =
       HTML_BLOCK_START.findIndex(
```

### Sabotage 36: the terminator search repeated at every `<` (not caught)

```diff
diff --git a/src/markdown/inline-parser.ts b/src/markdown/inline-parser.ts
index 1838030..2b82232 100644
--- a/src/markdown/inline-parser.ts
+++ b/src/markdown/inline-parser.ts
@@ -78,7 +78,6 @@ class InlineParser {
   private readonly brackets: Bracket[] = [];
   private position = 0;
   private textStart = 0;
-  private readonly lastTerminator = new Map<string, number>();
 
   constructor(private readonly text: SegmentedText) {}
 
@@ -210,12 +209,7 @@ class InlineParser {
         : value.startsWith('<![CDATA[', this.position)
           ? ']]>'
           : '>';
-    let last = this.lastTerminator.get(terminator);
-    if (last === undefined) {
-      last = value.lastIndexOf(terminator);
-      this.lastTerminator.set(terminator, last);
-    }
-    return last > this.position;
+    return value.indexOf(terminator, this.position + 1) !== -1;
   }
 
   private runLength(from: number): number {
```

### Sabotage 37: the first `[[` kept when a second one follows

```diff
diff --git a/src/knowledge/wiki-links.ts b/src/knowledge/wiki-links.ts
index 063f499..c62c59a 100644
--- a/src/knowledge/wiki-links.ts
+++ b/src/knowledge/wiki-links.ts
@@ -132,7 +132,9 @@ class WikiLinkCollector {
     let openedAt = -1;
     for (let index = 0; index < run.length - 1; index++) {
       if (isPair(run, index, '[')) {
-        openedAt = index;
+        if (openedAt === -1) {
+          openedAt = index;
+        }
         index += 1;
       } else if (openedAt !== -1 && isPair(run, index, ']')) {
         this.record(run, openedAt, index + 1);
```

### Sabotage 38: CRLF shortened to LF before YAML parsing (not caught)

```diff
diff --git a/src/knowledge/frontmatter.ts b/src/knowledge/frontmatter.ts
index 3da9a9e..c793875 100644
--- a/src/knowledge/frontmatter.ts
+++ b/src/knowledge/frontmatter.ts
@@ -87,7 +87,7 @@ function readFields(
 
 function readYaml(content: string, block: Block, diagnostics: Diagnostic[]): Metadata {
   const span = { start: block.yamlStart, end: block.yamlEnd };
-  const yaml = content.slice(block.yamlStart, block.yamlEnd).replace(/\r(?!\n)/g, '\n');
+  const yaml = content.slice(block.yamlStart, block.yamlEnd).replace(/\r\n?/g, '\n');
   const document = parseDocument(yaml, {
     version: '1.2',
     uniqueKeys: true,
```

### Sabotage 39: numbers accepted in aliases and tags

```diff
diff --git a/src/knowledge/frontmatter.ts b/src/knowledge/frontmatter.ts
index 3da9a9e..1a35f65 100644
--- a/src/knowledge/frontmatter.ts
+++ b/src/knowledge/frontmatter.ts
@@ -42,8 +42,9 @@ function findBlock(content: string): Block | 'unterminated' | null {
 }
 
 function stringList(value: unknown): string[] | undefined {
-  return Array.isArray(value) && value.every((item) => typeof item === 'string')
-    ? value
+  return Array.isArray(value) &&
+    value.every((item) => typeof item === 'string' || typeof item === 'number')
+    ? value.map(String)
     : undefined;
 }
 
```

### Sabotage 40: path links also try the bare name when rewriting

```diff
diff --git a/src/rename/note-rename.ts b/src/rename/note-rename.ts
index 94a8fd6..28df0cf 100644
--- a/src/rename/note-rename.ts
+++ b/src/rename/note-rename.ts
@@ -145,9 +145,7 @@ export class NoteRename {
     const to = this.request.to;
     const path = to.replace(MARKDOWN_EXTENSION, '');
     const name = fileNameOf(path);
-    const options = occurrence.target.includes('/')
-      ? [occurrence.target, path]
-      : [occurrence.target, name, path];
+    const options = [occurrence.target, name, path];
     return (
       options.find((target) => {
         const { link } = provisional.resolve({ ...occurrence, target });
```

### Sabotage 41: `#` not escaped in a rewritten target

```diff
diff --git a/src/rename/note-rename.ts b/src/rename/note-rename.ts
index 94a8fd6..bca530c 100644
--- a/src/rename/note-rename.ts
+++ b/src/rename/note-rename.ts
@@ -25,7 +25,7 @@ export interface RenamePlan {
 
 const MARKDOWN_EXTENSION = /\.md$/;
 const ASCII_PUNCTUATION = /[!-/:-@[-`{-~]/;
-const INLINE_SYNTAX = /[\\`[\]|#<]/g;
+const INLINE_SYNTAX = /[\\`[\]|<]/g;
 
 function fileNameOf(path: string): string {
   return path.slice(path.lastIndexOf('/') + 1);
```

### Sabotage 42: rename destination check follows symbolic links (not caught)

```diff
diff --git a/src/engine/synora-engine.ts b/src/engine/synora-engine.ts
index c407b22..9340bb3 100644
--- a/src/engine/synora-engine.ts
+++ b/src/engine/synora-engine.ts
@@ -1,4 +1,4 @@
-import { lstat, mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
+import { mkdir, readFile, stat, unlink, writeFile } from 'node:fs/promises';
 import { dirname, join, resolve } from 'node:path';
 import { UnknownNoteError } from '../graph/errors.js';
 import { parseNote } from '../knowledge/knowledge-parser.js';
@@ -78,7 +78,7 @@ async function checkDestination(root: string, to: NoteId): Promise<void> {
     path = join(path, segment);
     let isDirectory: boolean;
     try {
-      isDirectory = (await lstat(path)).isDirectory();
+      isDirectory = (await stat(path)).isDirectory();
     } catch (error) {
       if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
         return;
```

### Sabotage 43: degree counts supporting links, not neighbours

```diff
diff --git a/src/graph/graph-model.ts b/src/graph/graph-model.ts
index b0f22fb..bd3b7cd 100644
--- a/src/graph/graph-model.ts
+++ b/src/graph/graph-model.ts
@@ -121,10 +121,15 @@ export class GraphModel<TNote> {
   }
 
   getDegree(id: NoteId): DegreeInfo {
-    return {
-      inDegree: this.requireAdjacency(this.incoming, id).size,
-      outDegree: this.requireAdjacency(this.outgoing, id).size,
-    };
+    let inDegree = 0;
+    for (const source of this.requireAdjacency(this.incoming, id)) {
+      inDegree += this.getEdgeSupport(source, id);
+    }
+    let outDegree = 0;
+    for (const target of this.requireAdjacency(this.outgoing, id)) {
+      outDegree += this.getEdgeSupport(id, target);
+    }
+    return { inDegree, outDegree };
   }
 
   private requireAdjacency(index: Map<NoteId, Set<NoteId>>, id: NoteId): Set<NoteId> {
```

### Sabotage 44: weak components follow outgoing edges only

```diff
diff --git a/src/graph/graph-analysis.ts b/src/graph/graph-analysis.ts
index a315565..1f944b5 100644
--- a/src/graph/graph-analysis.ts
+++ b/src/graph/graph-analysis.ts
@@ -59,7 +59,7 @@ export class GraphAnalysis {
       const queue: NoteId[] = [start];
       for (let head = 0; head < queue.length; head++) {
         const current = queue[head] as NoteId;
-        const neighbours = [...this.graph.getOutgoing(current), ...this.graph.getIncoming(current)];
+        const neighbours = this.graph.getOutgoing(current);
         for (const neighbour of neighbours) {
           if (!componentOf.has(neighbour)) {
             componentOf.set(neighbour, component);
```

### Sabotage 45: deletions applied after additions

```diff
diff --git a/src/engine/knowledge-graph.ts b/src/engine/knowledge-graph.ts
index 601d00d..3e41d70 100644
--- a/src/engine/knowledge-graph.ts
+++ b/src/engine/knowledge-graph.ts
@@ -75,16 +75,6 @@ export class KnowledgeGraph {
   apply(changed: readonly KnowledgeNote[], deleted: readonly NoteId[]): void {
     const changedNames = new Set<string>();
     const changedSources = new Set(changed.map((note) => note.relativePath));
-    for (const id of deleted) {
-      const note = this.graph.getNote(id);
-      if (note === undefined) {
-        continue;
-      }
-      this.removeLinksOf(id);
-      this.resolver.removeNote(note);
-      this.graph.removeNote(id);
-      this.collectNames(changedNames, note, undefined);
-    }
     const ordered = [...changed].sort((a, b) => byCodeUnits(a.relativePath, b.relativePath));
     for (const note of ordered) {
       const previous = this.graph.getNote(note.relativePath);
@@ -101,6 +91,16 @@ export class KnowledgeGraph {
     for (const note of ordered) {
       this.addLinksOf(note);
     }
+    for (const id of deleted) {
+      const note = this.graph.getNote(id);
+      if (note === undefined) {
+        continue;
+      }
+      this.removeLinksOf(id);
+      this.resolver.removeNote(note);
+      this.graph.removeNote(id);
+      this.collectNames(changedNames, note, undefined);
+    }
     const dependents = new Set<LinkId>();
     for (const key of changedNames) {
       for (const link of this.linksByTarget.get(key) ?? []) {
```

### Sabotage 46: `.md` stripped from link targets

```diff
diff --git a/src/resolver/link-resolver.ts b/src/resolver/link-resolver.ts
index 9dfd5f0..79db085 100644
--- a/src/resolver/link-resolver.ts
+++ b/src/resolver/link-resolver.ts
@@ -72,7 +72,7 @@ export class LinkResolver {
   }
 
   targetKey(occurrence: WikiLinkOccurrence): string {
-    return this.normalizeKey(occurrence.target);
+    return this.normalizeKey(occurrence.target.replace(MARKDOWN_EXTENSION, ''));
   }
 
   resolveAll(): LinkResolution[] {
```

### Sabotage 47: an unmatched backtick run rescanned one backtick later

```diff
diff --git a/src/markdown/inline-parser.ts b/src/markdown/inline-parser.ts
index 1838030..fb7dd1c 100644
--- a/src/markdown/inline-parser.ts
+++ b/src/markdown/inline-parser.ts
@@ -175,7 +175,7 @@ class InlineParser {
       }
       search += closingLength;
     }
-    this.position = contentStart;
+    this.position += 1;
   }
 
   private rawHtml(): void {
```

### Sabotage 48: a lone CR is not a line ending

```diff
diff --git a/src/markdown/block-parser.ts b/src/markdown/block-parser.ts
index 1d2f2a5..daf6dc9 100644
--- a/src/markdown/block-parser.ts
+++ b/src/markdown/block-parser.ts
@@ -121,7 +121,7 @@ const SETEXT_UNDERLINE = /^(?:=+|-+)[ \t]*$/;
 const CALLOUT_MARKER = /^\[!([^\]\s]+)\]([+-])?(?![^ \t])/;
 const BULLET_MARKER = /^[*+-]/;
 const ORDERED_MARKER = /^(\d{1,9})([.)])/;
-const LINE_ENDING = /\r\n|\n|\r/g;
+const LINE_ENDING = /\r\n|\n/g;
 
 function isContainer(block: Builder): block is ContainerBuilder {
   return (
```

### Sabotage 49: the end note checked before the start note (not caught)

```diff
diff --git a/src/graph/graph-analysis.ts b/src/graph/graph-analysis.ts
index a315565..811fb55 100644
--- a/src/graph/graph-analysis.ts
+++ b/src/graph/graph-analysis.ts
@@ -12,12 +12,12 @@ export class GraphAnalysis {
   constructor(private readonly graph: GraphModel<unknown>) {}
 
   findShortestPath(from: NoteId, to: NoteId): NoteId[] | null {
-    if (!this.graph.hasNote(from)) {
-      throw new UnknownNoteError(from);
-    }
     if (!this.graph.hasNote(to)) {
       throw new UnknownNoteError(to);
     }
+    if (!this.graph.hasNote(from)) {
+      throw new UnknownNoteError(from);
+    }
     if (from === to) {
       return [from];
     }
```

### Sabotage 50: renameNote names the destination in the unknown-note error (not caught)

```diff
diff --git a/src/engine/synora-engine.ts b/src/engine/synora-engine.ts
index c407b22..40cf1cd 100644
--- a/src/engine/synora-engine.ts
+++ b/src/engine/synora-engine.ts
@@ -170,7 +170,7 @@ export class SynoraEngine implements SynoraApi {
     }
     const notes = this.state.notes();
     if (!notes.some((note) => note.relativePath === from)) {
-      throw new UnknownNoteError(from);
+      throw new UnknownNoteError(to);
     }
     if (!validChangePath(to) || /[\r\n]/.test(to)) {
       throw new RenameError('invalid-path', [to]);
```

### Sabotage 51: the stale check skips the renamed note (not caught)

```diff
diff --git a/src/rename/note-rename.ts b/src/rename/note-rename.ts
index 94a8fd6..675534d 100644
--- a/src/rename/note-rename.ts
+++ b/src/rename/note-rename.ts
@@ -80,7 +80,7 @@ export class NoteRename {
   plan(): RenamePlan {
     const { notes, renamed, sources, parse } = this.request;
     const current = new Map(notes.map((note) => [note.relativePath, note]));
-    const stale = [renamed, ...sources]
+    const stale = [...sources]
       .filter(
         (file) => JSON.stringify(parse(file)) !== JSON.stringify(current.get(file.relativePath)),
       )
```

### Sabotage 52: `<` not escaped in a rewritten target (not caught)

```diff
diff --git a/src/rename/note-rename.ts b/src/rename/note-rename.ts
index 94a8fd6..1fea8c4 100644
--- a/src/rename/note-rename.ts
+++ b/src/rename/note-rename.ts
@@ -25,7 +25,7 @@ export interface RenamePlan {
 
 const MARKDOWN_EXTENSION = /\.md$/;
 const ASCII_PUNCTUATION = /[!-/:-@[-`{-~]/;
-const INLINE_SYNTAX = /[\\`[\]|#<]/g;
+const INLINE_SYNTAX = /[\\`[\]|#]/g;
 
 function fileNameOf(path: string): string {
   return path.slice(path.lastIndexOf('/') + 1);
```

## Appendix C: Hypothesis and Check Tests

Our tests carry our ids (`H2`, `check 31`) in their names. When you keep a test, rename it by what it checks and drop our id. Move each test next to the tests of the same module; the relative imports assume a subfolder of `tests/`.

The hypothesis tests H2 to H8 fail on the graded commit. The check tests pass on the graded commit and fail on the sabotage that their heading names. The time limit of hypothesis test H2 is one second because the work of a regular expression cannot be counted.

Hypothesis test H3 has two tests. The first accepts two outcomes: a rename that equals a fresh `build()`, or a `RenameError` that leaves disk and engine unchanged. It fails because `renameNote` throws a `TypeError` after it has written files. The second test uses a destination with a line break and accepts either rule, as long as `update()` and `renameNote` agree on the path: both take it, or both refuse it. It fails because `update()` takes the path and `renameNote` refuses it.

Hypothesis test H4 accepts the two outcomes of the Bug 4 row: both renames succeed, or one of them is rejected. In both cases the vault must equal a rebuild. It fails because both renames succeed and `B.md` is created again next to `B1.md`.

Hypothesis test H7 expects a `RenameError` with the reason `invalid-path` for a destination with a NUL character, and an unchanged disk and engine. It fails because the call gives a `ScanError`. Hypothesis test H8 accepts two outcomes for a destination with a lone surrogate: a `RenameError` that changes nothing, or an engine that equals a rebuild. It fails because the call succeeds and the engine differs from the rebuild.

### Hypothesis tests H2 to H8

```ts
import { describe, expect, it } from 'vitest';
import { rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { RenameError, ScanError, SynoraEngine } from '../../src/index.js';
import { parseNote } from '../../src/knowledge/knowledge-parser.js';
import { filesOf, stateOf, vaultWith } from '../engine/support/vault-files.js';

describe('hypothesis tests of the early final', () => {
  it('H2: a paragraph with a "<a" followed by double-spaced words and a later ">" is parsed in linear time', () => {
    const content = `<a${'  b'.repeat(24)} !>`;
    const started = performance.now();
    const note = parseNote({ relativePath: 'Slow.md', fileName: 'Slow.md', content });
    const elapsed = performance.now() - started;

    expect(note.wikiLinks).toEqual([]);
    expect(elapsed).toBeLessThan(1000);
  });

  it('H3: renameNote in a vault with a backslash in a file name renames, or refuses and changes nothing', async () => {
    const root = await vaultWith({ 'A.md': 'a', 'we\\ird.md': '[[A]]' });
    try {
      const engine = new SynoraEngine();
      await engine.build(root);
      const before = await filesOf(root);

      const outcome: unknown = await engine
        .renameNote('A.md', 'K.md')
        .then(() => undefined, (caught: unknown) => caught);

      if (outcome !== undefined) {
        expect(outcome).toBeInstanceOf(RenameError);
        expect(await filesOf(root)).toEqual(before);
      }
      const rebuilt = new SynoraEngine();
      await rebuilt.build(root);
      expect(stateOf(engine)).toEqual(stateOf(rebuilt));
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('H3: renameNote accepts a destination with a line break exactly when update() accepts such a path', async () => {
    const name = 'a\nb.md';
    const updated = await vaultWith({ 'A.md': 'a' });
    const renamed = await vaultWith({ 'A.md': 'a' });
    try {
      const updater = new SynoraEngine();
      await updater.build(updated);
      await writeFile(join(updated, name), 'b');
      const updateAccepts = await updater.update({ added: [name], modified: [], deleted: [] }).then(
        () => true,
        (caught: unknown) => {
          expect(caught).toBeInstanceOf(TypeError);
          return false;
        },
      );

      const renamer = new SynoraEngine();
      await renamer.build(renamed);
      const renameAccepts = await renamer.renameNote('A.md', name).then(
        () => true,
        (caught: unknown) => {
          expect(caught).toBeInstanceOf(RenameError);
          return false;
        },
      );

      expect(renameAccepts).toBe(updateAccepts);
    } finally {
      await rm(updated, { recursive: true, force: true });
      await rm(renamed, { recursive: true, force: true });
    }
  });

  it('H4: two renames started together both succeed, or one is rejected, and the vault equals a rebuild', async () => {
    const root = await vaultWith({ 'A.md': 'a', 'B.md': '[[A]] [[B]]', 'C.md': '[[A]]' });
    try {
      const engine = new SynoraEngine();
      await engine.build(root);

      const outcomes = await Promise.allSettled([
        engine.renameNote('A.md', 'A1.md'),
        engine.renameNote('B.md', 'B1.md'),
      ]);

      const renamed = outcomes.map((outcome) => outcome.status === 'fulfilled');
      expect(renamed).not.toEqual([false, false]);
      expect([...(await filesOf(root)).keys()]).toEqual([
        renamed[0] ? 'A1.md' : 'A.md',
        renamed[1] ? 'B1.md' : 'B.md',
        'C.md',
      ]);
      const rebuilt = new SynoraEngine();
      await rebuilt.build(root);
      expect(rebuilt.getProblemLinks()).toEqual([]);
      expect(engine.getNotes()).toEqual(rebuilt.getNotes());
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('H5: renameNote reports a vanished link source as not-found, as update() does', async () => {
    const root = await vaultWith({ 'A.md': 'a', 'B.md': '[[A]]' });
    try {
      const engine = new SynoraEngine();
      await engine.build(root);
      await rm(join(root, 'B.md'));

      const error: unknown = await engine
        .renameNote('A.md', 'K.md')
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(ScanError);
      expect(error).toMatchObject({ reason: 'not-found' });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('H6: after update() the notes come in NoteId order, as after a rebuild', async () => {
    const root = await vaultWith({ 'B.md': 'b', 'K.md': 'k' });
    try {
      const engine = new SynoraEngine();
      await engine.build(root);
      await writeFile(join(root, 'A.md'), 'a');
      await engine.update({ added: ['A.md'], modified: [], deleted: [] });

      const rebuilt = new SynoraEngine();
      await rebuilt.build(root);
      expect(rebuilt.getIsolatedNotes()).toEqual(['A.md', 'B.md', 'K.md']);
      expect(engine.getIsolatedNotes()).toEqual(['A.md', 'B.md', 'K.md']);
      expect(engine.getWeaklyConnectedComponents()).toEqual([['A.md'], ['B.md'], ['K.md']]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('H7: renameNote refuses a destination with a NUL character as invalid-path, and changes nothing', async () => {
    const root = await vaultWith({ 'A.md': 'a', 'B.md': '[[A]]' });
    try {
      const engine = new SynoraEngine();
      await engine.build(root);
      const before = await filesOf(root);

      const error: unknown = await engine
        .renameNote('A.md', 'K\u0000k.md')
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(RenameError);
      expect(error).toMatchObject({ reason: 'invalid-path' });
      expect(await filesOf(root)).toEqual(before);
      const rebuilt = new SynoraEngine();
      await rebuilt.build(root);
      expect(stateOf(engine)).toEqual(stateOf(rebuilt));
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('H8: renameNote with a lone surrogate in the destination refuses and changes nothing, or equals a rebuild', async () => {
    const root = await vaultWith({ 'A.md': 'a', 'B.md': '[[A]]' });
    try {
      const engine = new SynoraEngine();
      await engine.build(root);
      const before = await filesOf(root);

      const outcome: unknown = await engine
        .renameNote('A.md', 'K\ud800k.md')
        .then(() => undefined, (caught: unknown) => caught);

      if (outcome !== undefined) {
        expect(outcome).toBeInstanceOf(RenameError);
        expect(await filesOf(root)).toEqual(before);
      }
      const rebuilt = new SynoraEngine();
      await rebuilt.build(root);
      expect(stateOf(engine)).toEqual(stateOf(rebuilt));
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
```

### Check test for sabotage 31

```ts
import { describe, expect, it, vi } from 'vitest';
import { KnowledgeGraph } from '../../src/engine/knowledge-graph.js';
import { parseNote } from '../../src/knowledge/knowledge-parser.js';
import { LinkResolver } from '../../src/resolver/link-resolver.js';

function note(name: string, content: string) {
  return parseNote({ relativePath: `${name}.md`, fileName: `${name}.md`, content });
}

describe('check-31: update work does not depend on the number of unrelated links', () => {
  it('a text-only change normalizes only the keys of the changed note, not every link in the vault', () => {
    const count = 300;
    const notes = Array.from({ length: count }, (_, i) => note(`N${i}`, `[[N${(i + 1) % count}]]`));
    const graph = new KnowledgeGraph(notes);
    const spy = vi.spyOn(LinkResolver.prototype, 'targetKey');
    graph.apply([note('N0', '[[N1]] and more text')], []);
    const calls = spy.mock.calls.length;
    spy.mockRestore();
    expect(calls).toBeLessThanOrEqual(10);
  });
});
```

### Check test for sabotage 36

```ts
import { describe, expect, it, vi } from 'vitest';
import { parseMarkdown } from '../../src/markdown/markdown-parser.js';

describe('check-36: unclosed "<" in a paragraph stays linear', () => {
  it('scans for the terminator once per kind, not once per "<"', () => {
    const spy = vi.spyOn(String.prototype, 'indexOf');
    parseMarkdown('<'.repeat(2000));
    const scans = spy.mock.calls.filter((args) => args[0] === '>').length;
    spy.mockRestore();
    expect(scans).toBeLessThanOrEqual(5);
  });
});
```

### Check test for sabotage 38

```ts
import { describe, expect, it } from 'vitest';
import { readFrontmatter } from '../../src/knowledge/frontmatter.js';

describe('check-38: frontmatter diagnostics of a CRLF file point at the same text as for the LF file', () => {
  it('yaml syntax error span covers the same source text with CRLF and LF', () => {
    const lf = '---\ntitle: ok\naliases: [a, b\ntags: x\n---\nbody\n';
    const crlf = lf.replace(/\n/g, '\r\n');
    const a = readFrontmatter(lf).diagnostics[0];
    const b = readFrontmatter(crlf).diagnostics[0];
    expect(a?.kind).toBe('yaml-syntax-error');
    expect(b?.kind).toBe('yaml-syntax-error');
    const textA = lf.slice(a?.span.start, a?.span.end);
    const textB = crlf.slice(b?.span.start, b?.span.end);
    expect(textB.replace(/\r\n/g, '\n')).toBe(textA);
    const carriageReturnsBeforeError = 3;
    expect(b?.span.start).toBe((a?.span.start ?? 0) + carriageReturnsBeforeError);
  });
  it('invalid-field-type span covers the same value with CRLF', () => {
    const lf = '---\ntitle: ok\ntags: 5\n---\n';
    const crlf = lf.replace(/\n/g, '\r\n');
    const b = readFrontmatter(crlf).diagnostics[0];
    expect(b?.kind).toBe('invalid-field-type');
    expect(crlf.slice(b?.span.start, b?.span.end)).toBe('5');
  });
});
```

### Check test for sabotage 42

```ts
import { mkdir, mkdtemp, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { RenameError, SynoraEngine } from '../../src/index.js';

describe('check-42: rename may not write through a symbolic link directory', () => {
  it('rejects a destination below a symlinked directory with destination-excluded and writes nothing', async () => {
    const base = await mkdtemp(join(tmpdir(), 'check42-'));
    try {
      const root = join(base, 'vault');
      const outside = join(base, 'outside');
      await mkdir(root);
      await mkdir(outside);
      await writeFile(join(root, 'A.md'), 'a\n');
      await symlink(outside, join(root, 'Linked'));
      const engine = new SynoraEngine();
      await engine.build(root);
      const error: unknown = await engine
        .renameNote('A.md', 'Linked/B.md')
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(RenameError);
      expect(error).toMatchObject({ reason: 'destination-excluded' });
      expect(await readdir(outside)).toEqual([]);
      expect(await readdir(root)).toContain('A.md');
    } finally {
      await rm(base, { recursive: true, force: true });
    }
  });
});
```

### Check tests for sabotages 49, 50, 51 and 52

```ts
import { rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { RenameError, SynoraEngine, UnknownNoteError } from '../../src/index.js';
import { filesOf, textOf, vaultWith } from '../engine/support/vault-files.js';

async function built(files: Record<string, string>) {
  const root = await vaultWith(files);
  const engine = new SynoraEngine();
  await engine.build(root);
  return { root, engine };
}

describe('check tests of sabotages 49 to 52', () => {
  it('check 49: findShortestPath with two unknown notes names the start note', async () => {
    const { root, engine } = await built({ 'A.md': 'a' });
    try {
      expect(() => engine.findShortestPath('Start.md', 'End.md')).toThrow(
        new UnknownNoteError('Start.md'),
      );
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('check 50: renameNote of an unknown note names that note', async () => {
    const { root, engine } = await built({ 'A.md': 'a' });
    try {
      await expect(engine.renameNote('Missing.md', 'K.md')).rejects.toThrow(
        new UnknownNoteError('Missing.md'),
      );
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('check 51: renameNote rejects a renamed note that changed on disk after the build', async () => {
    const { root, engine } = await built({ 'A.md': 'a', 'B.md': '[[A]]' });
    try {
      await writeFile(join(root, 'A.md'), '---\ntitle: Changed\n---\na');
      const error: unknown = await engine
        .renameNote('A.md', 'K.md')
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(RenameError);
      expect(error).toMatchObject({ reason: 'stale-note' });
      expect([...(await filesOf(root)).keys()]).toEqual(['A.md', 'B.md']);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('check 52: renameNote escapes "<" in a new name that would start an HTML tag', async () => {
    const { root, engine } = await built({ 'A.md': 'a', 'B.md': 'see [[A]]' });
    try {
      await engine.renameNote('A.md', 'x<b>y.md');

      expect(textOf(await filesOf(root))['B.md']).toBe('see [[x\\<b>y]]');
      expect(engine.getEdges()).toEqual([{ from: 'B.md', to: 'x<b>y.md' }]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
```

## Appendix D: Mutants Behind the Findings

The mutants below come from our run over the whole core (Section 13). Each row gives a group of survivors, its class, its number of survivors, and examples (`file:line` and the change that Stryker made). The full list of survivors is not reproduced here; the group counts in Section 13 are from it.

| Group | Class | Survivors | Examples (file:line, mutation) |
| :--- | :--- | ---: | :--- |
| HTML block tag names and case | real gap | 4 | `html.ts:14` the string `'address|article|…|details|'` becomes `""`; `html.ts:16` the string `'hr|html|…|param|'` becomes `""`; `html.ts:31` the `'i'` flag becomes `""`; `html.ts:34` the same flag for start condition 7 |
| Facts of an error | real gap | 21 | `rename/errors.ts:17` the message pieces and `details.length > 0`; `synora-engine.ts:61`, `:89`, `:92`, `:176`, `:179`, `:182` the list `[to]` becomes `[]`; `:32`, `:33`, `:148`, `:169` the message and name of `UnsupportedOperationError` become `""` |
| The same order made in several places | equivalent (unverified) | 28 | `knowledge-graph.ts:15` and `:88`, `link-resolver.ts:18`, `graph-builder.ts:10-11`, `markdown-scanner.ts:96`, `note-rename.ts:211`: comparison operators, `() => undefined`, the sort removed |
| Guards against excluded states | defensible | 19 | `graph-model.ts:36`, `:40`, `:44`, `:92`, `:93`; `link-resolver.ts:58-59`; `knowledge-graph.ts:29-30`, `:185-186`, `:193-194` |
| Work-only | defensible | 24 | `block-parser.ts:418-429` (cached thematic-break tail: `this.breakTailLine !== cursor.lineStart` becomes `false`, `true` or `===`); `inline-parser.ts:182`, `:205-218` (`htmlCanEnd`) |
| A check made twice | defensible | 25 | `synora-engine.ts:181` (destination exists: `notes.some(...)` becomes `false`); `note-rename.ts:173-199` (`verify`: `unrepresentable`) |
| Not reviewed | not reviewed | 196 | parser tab flags and boundaries (`block-parser.ts:307`, `:357`, `:488`, `:585`, `:589`, `:598`), link destinations and titles (`inline-parser.ts:275-370`), the Unicode reader (`ucd-reader.ts:15-17`, `:35`, `:101-103`), `wiki-links.ts`, `frontmatter.ts`; the filter of link sources (`synora-engine.ts:186-188`) and `sameMeaning` (`note-rename.ts:207`, `:210`, `:212`) |

The counts add up to 317 (290 survived and 27 without coverage).

### The HTML block names, as one throwaway change

With these three changes together, all 500 tests pass. The patch removes 29 of the 62 block tag names and the case flag.

```diff
diff --git a/src/markdown/html.ts b/src/markdown/html.ts
index d0bce47..8e3b3f6 100644
--- a/src/markdown/html.ts
+++ b/src/markdown/html.ts
@@ -11,9 +11,9 @@ const DECLARATION = '<![A-Za-z][^>]*>';
 const CDATA = '<!\\[CDATA\\[[\\s\\S]*?\\]\\]>';
 
 const BLOCK_TAG_NAMES =
-  'address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|' +
+  '' +
   'dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h[1-6]|head|header|' +
-  'hr|html|iframe|legend|li|link|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|param|' +
+  '' +
   'search|section|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul';
 
 export const HTML_INLINE = new RegExp(
@@ -28,7 +28,7 @@ export const HTML_BLOCK_START: readonly RegExp[] = [
   /^<\?/,
   /^<![A-Za-z]/,
   /^<!\[CDATA\[/,
-  new RegExp(`^</?(?:${BLOCK_TAG_NAMES})(?:[ \\t]|/?>|$)`, 'i'),
+  new RegExp(`^</?(?:${BLOCK_TAG_NAMES})(?:[ \\t]|/?>|$)`, ''),
   new RegExp(
     `^(?!<(?:pre|script|style|textarea)(?![A-Za-z0-9-]))(?:${OPEN_TAG}|${CLOSING_TAG})[ \\t]*$`,
     'i',
```

## Appendix E: Evidence for the Clusters of Section 6

This appendix holds the long evidence behind clusters B, C and D of Section 6, one subsection per cluster, in the same order. Each subsection has the places that change, the options of the design change, the costs on the common path, and every try. Each remedy was applied as a throwaway change on a fresh clone of the graded commit, and it is not a fix for you to copy. The line numbers are those of the graded commit.

### Cluster B: note ids

**The places that change.** Each row is a place that you change, with the code that it loses and what replaces it.

| Deleted | Replaced by |
| :--- | :--- |
| `MARKDOWN_EXTENSION` and its use in `parseNote` (`knowledge-parser.ts:7`, `:15`) | `withoutExtension` |
| `MARKDOWN_EXTENSION` in `LinkResolver.names` (`link-resolver.ts:14`, `:67`, `:68`), `byCodeUnits` (`:17`) and its uses in `resolveAll` and `resolve` (`:80`, `:93`) | `withoutExtension`, `compareNoteIds` |
| the inline comparator in `buildGraph` (`graph-builder.ts:10`) | `compareNoteIds` |
| `byCodeUnits` (`knowledge-graph.ts:14`) and its uses in `notes`, `links` and `apply` (`:64`, `:71`, `:88`) | `compareNoteIds` |
| `MARKDOWN_EXTENSION` and `fileNameOf` of the planner (`note-rename.ts:26`, `:30`) and their uses (`:109`, `:146`, `:147`) | `withoutExtension`, `fileNameOf` |
| `MARKDOWN_EXTENSION`, the file-name `slice` and the inline comparator of the scanner (`markdown-scanner.ts:24`, `:46`, `:95`), and the `endsWith` check in `collect` (`:82`) | `fileNameOf`, `compareNoteIds`, `isValidNoteId` |
| `validChangePath` (`synora-engine.ts:101`), its uses in `changedPaths` (`:112`) and `renameNote` (`:175`), the file-name `slice` in `readOriginal` (`:67`) | `isValidNoteId`, `fileNameOf` |

The order of ids is written as `byCodeUnits` in `link-resolver.ts:17` and `knowledge-graph.ts:14`, and as an inline comparator in `graph-builder.ts:10` and `markdown-scanner.ts:95`.

If you choose a `NoteId` type that the compiler keeps distinct from a plain string (a branded type, see "API design"), `isValidNoteId` should be the only function that creates it.

**The choice of the rule.** There are three reasonable ways to use `isValidNoteId`. Choose one, and record the choice and its reason in design doc 4.4.

- *Option 1: the scanner drops (or reports) files whose names are not valid ids, and `update()` and `renameNote` call the same function.*
  - Cost: a folder can hold a file that is not in the engine, so the scanner should report it.
  - Test: a scanner test with a folder that holds `we\ird.md`. The rename property then needs a generator that draws only names that the scanner accepts, because with `we\ird` in `NAMES` the scanner drops the note.
- *Option 2: the scanner stays as it is, and `renameNote` checks the renamed note and every link source with the shared function before it reads or writes anything.*
  - Cost: a note that `build()` accepts cannot be renamed, and the reason `invalid-path` would name a link source and not an argument.
  - Test: the rename property with `we\ird` ends in a `RenameError` that leaves disk and engine unchanged.
- *Option 3: the shared rule accepts `\`, so `update()` and `renameNote` work for every name that the scanner accepts.*
  - Cost: this changes the rule of design doc 4.4, and two existing tests fail because they check that `\` is invalid (`incremental-update.integration.test.ts:207` and `note-rename.integration.test.ts:241`).
  - Test: the rename and update properties draw names with a backslash.

**The order of ids.** There are two reasonable owners. Choose one, and record the choice in the design doc.

- *Option A: one comparator, used by every sort.* Each sort of ids calls `compareNoteIds`. The default `sort()` at `note-rename.ts:211` already gives the same order.
  - Cost: a new sort can still use another order. The common path pays nothing (the ratios below).
  - Test: the table test of the comparator.
- *Option B: the graph model owns the order.* `GraphModel.getNoteIds()` should return ids in order, and the builder, `KnowledgeGraph.notes` and `KnowledgeGraph.links` stop sorting.
  - Cost: the model must keep its ids ordered, and the resolver still sorts the candidates of a link (`link-resolver.ts:93`). On the common path, the sort moves from every read to every `addNote`. So option B pays when reads are more frequent than additions (a measured model, not the change: see the second table below).
  - Test: one test of `getNoteIds()` after every kind of change. (Not tried.)

**The entry-point test.** Our list had 8 names: `plain.md`, `a.mdx.md`, `x.md/Note.md`, `we\ird.md`, a name with a line break, `.md`, `é.md` and `a b.md`. With option 1 or 3 of the rule, assert that all three entry points accept the name and the engine lists it, or that all three reject it (a dropped file, a `TypeError` or a `RenameError`). With option 2, assert that `build()` accepts the name and `renameNote` refuses it with a `RenameError` that leaves disk and engine unchanged.

**Costs on the common path.** A ratio is the time of the changed code divided by the time of the graded code, so 0.50 means half the time and 2.00 means twice. Each ratio is the median of 9 runs. The runs of the two versions alternated, and each run was one process on the compiled code. The machine was loaded (load average 4.5 to 9 on 32 cores), so only ratios are shown. For the measures of cluster B, the largest and the smallest of the 9 runs differed by 11 % to 38 % of the median, and for the shortest measures of cluster C by up to 68 %. A ratio between 0.8 and 1.25 therefore says "no measurable change". The table is the throwaway change of option 1 of the rule and one comparator.

| Measure | Workload | Ratio |
| :--- | :--- | ---: |
| Scan | `scanMarkdownFiles` on 4,000 files in 350 folders | 1.01 |
| Build | `new KnowledgeGraph` from 5,000 notes with 6 links each | 1.01 |
| Update | `apply` of 200 changed notes, ten times | 0.95 |
| Read | `notes()` and `links()`, 20 times each | 0.87 |
| Validity | 200,000 paths: `isValidNoteId` against the rule of `validChangePath` | 0.90 |
| Order | sort of 200,000 paths with `compareNoteIds` against the inline comparator | 0.99 |

Option B of the order, where the graph model owns the order: we did not build the change. We measured a model of it, with 20,000 ids and medians of 7 runs.

| Measure | Ratio |
| :--- | ---: |
| Read the ids and sort them (the present design), against reading without the sort: ids already in order | 7.0 |
| The same, ids in random order | 75 |
| 20,000 inserts into a map and a sorted array (binary search and `splice`), against inserts into the map alone | 6.4 |

**What we tried.**

- The module, steps 1 and 2 of the work, option 1 of the rule and one comparator: the module has 25 lines, and the seven files that it changes shrink by 22 lines in total. `tsc` is clean, and 500 of 500 tests pass (504 with the 4 tests of the module).
- Options 2 and 3 of the rule: with option 2, `tsc` is clean and 500 of 500 tests pass. With option 3, `tsc` is clean and the rename property with `we\ird` passes.
- The entry-point test with the 8 names: on the graded commit 2 fail (`we\ird.md`, and the name with a line break), and with the throwaway change all 8 agree.
- The `$` dropped from the one `.md` pattern: 2 of 504 tests fail (the resolver fuzz test and a test of the module).
- The one comparator replaced by `localeCompare`: 8 tests fail, 7 of them existing tests and 1 a test of the module.
- `we\ird` added to `NAMES` on the graded commit: the rename property fails after 4 tests, with the notes `A.md` and `we\ird.md`, the link `[[A]]` and the rename `A.md` to `Dup.md`.
- Not tried: option B of the order.

### Cluster C: types that allow more than the program builds

**The places that change.** Each row is a place that you change, with the code that it loses and what replaces it.

| Deleted | Replaced by |
| :--- | :--- |
| `notes`, `outgoing`, `incoming`, `edgeSupport` (`graph-model.ts:11-14`), `edgeKey` (`:6-8`) and `requireAdjacency` (`:130`) | one map of vertex records, and `requireVertex` |
| `LinkId`, `linkId` (`knowledge-graph.ts:8-12`), `resolutions` (`:39`), `requireLink` (`:183`) and their uses in `links`, `apply`, `addLinksOf`, `removeLinksOf`, `reresolve` and `record` | `LinkEntry` |
| `LinkResolution` (`link-resolver.ts:8-12`) and the two returns of `resolve` (`:98`, `:100`) | `MatchedLink`, `UnmatchedLink` |
| the reads of `tier` in tests (`dependent-resolution.test.ts:17`, `update-differential.test.ts:36`, `:163`, `:175`, `resolution.property.test.ts:85`, `pipeline.integration.test.ts:91`) and `tier: null` in `fixtures.ts:61` | one helper that returns the tier of a resolution, or `null` |
| `\| ListItemNode` in `BlockNode` (`ast.ts:16`) and the case `'listItem'` of the collector (`wiki-links.ts:80`) | the case `'list'` walks the children of each item |
| the case `'listItem'` in `commonmark-reference.ts:318` and `spec-invariants.test.ts:38`, and the check of list children at `spec-invariants.test.ts:35` | the same walks, over items |
| the tables of design doc 4.4 (graph structures) and 4.5 (indexes) | the new structures |

**The parts in detail.**

- *Part 1.* A record is the note, `outgoing` (a map from vertex to count) and `incoming` (a set). Only the methods of `GraphModel` write the records, because the records are private to the module. A note that is in one map and missing from another, and a count for an edge that does not exist, can then no longer be written. The map `edgeSupport`, the function `edgeKey` and its `JSON.stringify` of an id pair disappear. Without the reverse index, each `getIncoming` would cost a scan of all vertices.
- *Part 3.* `MatchedLink` is a resolved or ambiguous link, and `UnmatchedLink` is an unresolved link. Only tests read `tier`; no file of `src` does.
- *Part 4.* A walk over blocks then has no case for an item that cannot occur, and a walk that visits a list goes through its items.
- *The order of the work.* Part 1 in three steps: the record with `addNote`, `getNote`, `getNoteIds`, `replaceNote` and `hasNote`; then the edge methods; then the queries. The model-based test and the differential test are the oracle. Part 2 uses only the public methods of `GraphModel`, so it can follow part 1 at once. For parts 3 and 4, change the type first and let `tsc` list the places.

**The choices.** Three choices are yours. Record each choice and its reason in the design doc: part 1 in 4.4, parts 2 and 3 in 4.5.

- *Part 1: what a record holds for its neighbours.* The model-based test checks either choice.
  - With *neighbour ids*, `outgoing` maps an id to a count and `incoming` is a set of ids. A record is plain data, and it is easy to print and to compare. Cost: `removeNote` finds each neighbour by id, and the type cannot say that the neighbour exists, so two `?.` guards stay. It is not slower than the graded commit (the ratios below).
  - With *neighbour records*, a record holds the neighbour records themselves, and `removeNote` loops over records without a lookup, so the guards go. Cost: records refer to each other in cycles, so `JSON.stringify` of a record fails, every result must read the id from the record, and the neighbour reads and the graph algorithms are slower (the ratios below). Our throwaway also computes `edgeCount` as a sum over all vertices; keep a counter if the call is frequent.
- *Part 2: entries or ids.* An entry is one object that two indexes share, so `reresolve` must change it in place and never replace it. Keep the string ids only if a link id must leave `KnowledgeGraph` (for example, a later API that names a link).
- *Part 3: keep the field, or use the union.* The union gives a compile-time proof. The property test of the resolver already compares every resolution, `tier` included, with a reference implementation (`resolution.property.test.ts:104`). So the union costs some work in tests and adds only the proof. Do it when you change `LinkResolution` anyway.

**The invariant check in detail.** The model-based test of the graph model (`graph.property.test.ts:102`) runs its random sequences on the model and on a reference that holds a set of notes and a count per edge. After each step it compares the notes, edges, support counts, adjacency and degrees. The update differential test compares `KnowledgeGraph.apply` with a fresh build after every step, with links, tiers and edges. The runtime check that stays while the converter keeps its casts says that an item is never a child of the document, a quote, a callout or another item.

**Costs on the common path.** The ratios are defined in the subsection of cluster B. Storing the count with its edge removes the `JSON.stringify` key, so `addEdge`, `hasEdge`, `removeEdge` and `removeNote` took 0.38 to 0.62 of the time. Reading the neighbours of every note took 0.93 with neighbour ids and 2.44 with neighbour records, because each call turns records back into ids. The shortest-path search took 1.20 and 1.39 of the time with the two choices of part 1, and `KnowledgeGraph` with entries 0.88 to 0.95 for building and for applying changes. Parts 3 and 4 change types only, so we did not measure them, because types do not exist at run time.

The graph model, with neighbour ids and with neighbour records (part 1 of the design change; the throwaway change also holds parts 2 to 4):

| Measure | Workload | Ids | Records |
| :--- | :--- | ---: | ---: |
| `addNote` | 20,000 notes | 0.73 | 0.79 |
| `addEdge` | 100,000 edges, some of them repeated | 0.46 | 0.49 |
| `hasEdge` and `getEdgeSupport` | the same 100,000 pairs | 0.45 | 0.55 |
| `removeEdge` | 50,000 edges | 0.62 | 0.56 |
| `removeNote` | 3,000 notes | 0.52 | 0.38 |
| `getIncoming`, `getOutgoing`, `getDegree` | every note | 0.93 | 2.44 |
| shortest path | 20 searches, 20,000 notes and 60,000 edges | 1.20 | 1.39 |
| weak components | 20,000 notes and 60,000 edges | 1.00 | 1.26 |
| isolated notes | the same graph | 0.65 | 0.96 |
| cycle search | the same graph | 0.94 | 1.02 |

`KnowledgeGraph` with entries instead of link ids (part 2, together with part 1 in the two forms):

| Measure | Workload | Ids | Records |
| :--- | :--- | ---: | ---: |
| Build | 5,000 notes with 6 links each | 0.88 | 0.89 |
| Update | `apply` of 200 changed notes, ten times | 0.95 | 0.89 |
| Read | `notes()` and `links()`, 20 times each | 0.59 | 0.56 |

**What we tried.** Stryker is the mutation tool; we ran it on single files with your Vitest configuration.

- All four parts together: `tsc` is clean and 500 of 500 tests pass.
- Part 1 with neighbour records: `graph-model.ts` goes from 137 to 127 lines (`wc -l`), and its mutants go from 63 killed and 7 survived (the seven guards of Section 13) to 72 killed and 1 survived. The survivor is equivalent: in `getEdgeSupport`, the test for an unknown target gives the same answer as `Map.get(undefined)`.
- Part 1 with neighbour ids: 125 lines, 65 mutants killed and 2 survived (the two `?.` in `removeNote`). The midterm said that the guards would disappear; that holds for neighbour records only.
- Part 2: `knowledge-graph.ts` goes from 198 to 184 lines, and its mutants from 107 killed, 16 survived and 4 without coverage to 103, 15 and 2. The three mutants of `requireLink` are gone, and those of `requireNote` (`:191`) and `removeFrom` (`:27-33`) stay.
- Part 3: `tsc` reports no error in `src` and 8 errors in 5 test files that read `tier` from every resolution. A helper in the tests settles them.
- Part 4: `tsc` first reports 12 errors, 4 in `src` (the collector and the converter in `block-parser.ts`) and 8 in 4 test files. The converter keeps one frame type for all containers, so `containerNode` and `toNodes` need two casts to `BlockNode[]`, next to the existing cast to `ListItemNode[]` (`block-parser.ts:783`). The change moves the invariant into one function and does not remove the casts.
- Not tried: typed frames and a split of the builder tree (a list builder holds item builders, the other containers hold blocks), which would remove the casts but rewrites the builder tree; `replaceNote` in the model-based test.

### Cluster D: `renameNote` in one function

**The places that change.** Each row is a place that you change, with the code that it loses and what replaces it. The line numbers are those of the graded commit. In the throwaway change, `synora-engine.ts` grows from 284 to 337 lines, and `markdown-scanner.ts` changes one line (`reasonFor` is exported).

| Deleted | Replaced by |
| :--- | :--- |
| the checks, the reads and the plan inside `renameNote` (`synora-engine.ts:166-200`) | `planRename` |
| the `mkdir`, the writes and the `unlink` inside `renameNote` (`:203-215`) | `applyRename` |
| the call `this.update(...)` at the end of `renameNote` (`:216`) | the commit of `applyRename`, in the normal path and in a `catch` block |
| the body of `update()` (`:145-164`) | `commit`; `update()` becomes one call of `exclusive` |
| the body of `build()` (`:138-143`) | the same body inside `exclusive` |
| the reason `'unreadable'` of `readOriginal` (`:57`) | `reasonFor` of the scanner (`markdown-scanner.ts:26`, exported) |
| the check of `validChangePath` on the plan's paths: it is new, and runs in `planRename` before the first read | a `RenameError` with the reason `invalid-path` |

**The test in detail.** We wrote the file `tests/engine/rename-invariant.test.ts` on the scratch copy. A helper builds an engine on a vault, runs the calls, and then compares `stateOf(engine)` with `stateOf` of a new engine that builds the same folder (`stateOf` and `filesOf` are the helpers of `tests/engine/support/vault-files.ts`). If a call was rejected with a `RenameError`, it also compares `filesOf(root)` with the files before the call.

```ts
async function expectEngineEqualsDisk(
  files: Record<string, string>,
  run: (engine: SynoraEngine, root: string) => Promise<readonly PromiseSettledResult<unknown>[]>,
  prepare: (root: string) => Promise<void> = async () => undefined,
): Promise<void> {
  const root = await vaultWith(files);
  try {
    const engine = new SynoraEngine();
    await engine.build(root);
    await prepare(root);
    const before = await filesOf(root);
    const outcomes = await run(engine, root);
    for (const outcome of outcomes) {
      if (outcome.status === 'rejected' && outcome.reason instanceof RenameError) {
        expect(await filesOf(root)).toEqual(before);
      }
    }
    const rebuilt = new SynoraEngine();
    await rebuilt.build(root);
    expect(stateOf(engine)).toEqual(stateOf(rebuilt));
  } finally {
    await chmod(join(root, 'B.md'), 0o644).catch(() => undefined);
    await rm(root, { recursive: true, force: true });
  }
}
```

The five cases:

| Case | Vault and call | Graded commit | With the change |
| :--- | :--- | :--- | :--- |
| Bug 3, link source | `A.md`, `we\ird.md` (`[[A]]`); `renameNote('A.md', 'K.md')` | engine lists `A.md`, disk holds `K.md` | refused with `RenameError`, folder unchanged |
| Bug 3, renamed note | `we\ird.md`, `B.md` (`[[we\\ird]]`); `renameNote('we\ird.md', 'K.md')` | engine lists `we\ird.md`, disk holds `K.md` | refused with `RenameError`, folder unchanged |
| Bug 4 | `A.md`, `B.md` (`[[A]] [[B]]`), `C.md` (`[[A]]`); two calls with `Promise.allSettled` | the folder holds 4 files | the folder holds 3 files, engine equals a rebuild |
| Failed write | `A.md`, `B.md` (`[[A]]`), `C.md` (`[[A]]`); `B.md` read-only (`chmod 0o444`); `renameNote('A.md', 'K.md')` | the engine has 3 notes, a rebuild has 4 (`K.md` is missing in the engine) | the call still rejects with `EACCES`; engine equals a rebuild |
| Bug 5 | `B.md` deleted after `build()`; the reason of the rejection of `renameNote` against the reason of `update({ modified: ['B.md'] })` | `unreadable` against `not-found` | `not-found` in both |

**Costs on the common path.** The ratios are defined in the subsection of cluster B (the median of 9 runs, runs of the two versions in turn, compiled code). The workload is a folder of 300 notes with 2 links each. `build()` ran 5 times in each run, and `update()` ran 1,500 times for one note each. The load average was 1.9 to 2.1 on 32 cores. The runs differed by 15 % (`build()`) and 13 % to 15 % (`update()`) of the median.

| Measure | Ratio |
| :--- | ---: |
| `build()` of 300 notes | 1.01 |
| 1,500 calls of `update()` | 1.07 |

We did not measure `renameNote`, because a rename is rare, and its work grows only by the check of each path.

**What we tried.**

- The five steps on a fresh clone of the graded commit: `tsc` is clean, and 500 of 500 tests pass (505 with the five tests above). The invariant test fails in 5 of 5 cases on the graded commit.
- Hypothesis tests on the changed clone: H3 (the first test, the backslash), H4 and H5 pass. H2, the second test of H3 (the line break), H6, H7 and H8 still fail, because their causes are another (the regular expression, the path rule and the order of two lists).
- Earlier, a smaller form on a scratch copy: the validation of every path before the first read or write (the second option of cluster B), with `tsc` clean and 500 of 500 tests passing. The `update()` call of `renameNote` inside a `finally` block: with a read-only link source, the call still rejects with the raw `EACCES` error, and the engine's notes and links equal a fresh `build()`. A second `renameNote('A.md', …)` then fails with `destination-exists`, which is right, because the disk holds `A.md` and `K.md`. The 500 tests pass. An error that this `update()` throws would hide the original error, so the throwaway change keeps the original.
- Serialised calls with a private update that does not wait: hypothesis test H4 passes, the 500 tests pass, and about 22 lines change (Section 6, "Decisions to write down").
- Not tried: temporary names with a second pass of renames, and the documented limit without the queue.
