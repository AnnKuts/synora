# Midterm Feedback - Synora

**Graded commit:** `8e4d81a25d47832906021d152b3ae3f9d46daefc`

*A Ukrainian translation, made by a large language model (LLM), is attached (`MIDTERM_FEEDBACK.uk.pdf`); this English version is the primary one.*

This is midterm feedback on a project that is still in progress. It has no grade. It shows how the final grading will look at your project and where to put your effort before the final. Everything below was measured on the graded commit; the commands and inputs are given next to each finding.

**How to read this report.**

- **Section N** is a section of this report; **design doc 4.2** is a section of your design document.
- **Sabotage:** a bug we put into a copy of your code on purpose, to see whether your tests notice it. The sabotages are numbered (for example, "sabotage 7"); Section 12 lists them, and Appendix B has their diffs. Its **check test** is a test we wrote that catches it (Appendix C).
- **Hypothesis test (H1, H2, …):** a test we wrote for a bug we suspected in your code. It fails on the commit we graded. (This is not the Hypothesis library.) **Bug 1** is the confirmed bug that H1 shows (Section 13).
- **Probe:** a small program or command we ran on your code; its output is saved with our evidence.
- **Throwaway change:** a small change we made on a copy of your code to try a recommendation. It is not a fix we ask you to copy.
- **Tried / not tried:** whether we tried a recommendation on a copy of your code. A "tried" recommendation states what it changed.
- **Cluster (A, B, …):** a group of findings with one design cause (Section 4). Open rules that you decide yourself are under "Decisions to write down", after the clusters.
- **PP1, PP2, …:** property-based tests we propose (Section 8).
- **Mutant classes** (Section 11):
  - *real gap:* behaviour that matters changes, but no test fails;
  - *equivalent:* no input can show the change (we checked this by running the mutant);
  - *defensible:* you can reasonably leave it, for example a shortcut that changes only the amount of work;
  - *type-invalid:* the type checker rejects it with the settings that Stryker's TypeScript checker uses, so it could never ship;
  - *not reviewed:* outside the survivors that we classified.
- **UTF-16 code unit:** the unit in which JavaScript measures string lengths and indexes. Most characters take one; an emoji takes two.

## 1. Executive Summary

| Area | Status | Evidence |
| :--- | :--- | :--- |
| Algorithmic core ≥ 3,000 lines | Needs work | 1,665 core lines today (1,732 if the scanner is counted as core). Not counted: the CLI, the Electron/React viewer, the engine class that only connects the stages for callers, the public types, exception classes. Two MVP components are still planned (Unicode normalisation, incremental engine). The Professor recommends three scope extensions (Section 14) |
| Kinds of tests and their oracles: the right test for each job | On track | Unit, integration (real temporary folders), property-based, differential (commonmark.js, graph oracles), metamorphic and type-level tests (checks of the API types at compile time), as the design doc plans, with independent oracles for the parser and the graph algorithms. Fuzz testing for robustness is only partly there (Bug 1), the planned check of wiki-link extraction against commonmark.js is missing, and the resolver's reference reads `/` like the resolver. File-system failures are tested with real files; there is no fault injection to review (Section 7) |
| Randomized testing (properties, generators, fuzzing) | Needs work | The properties state the right invariants against independent oracles. But the generators never produce some kinds of input (e.g., a link with a title, an emoji before a link, deep nesting), most properties have no fixed seed, and the resolver fuzzing and the wiki-link check that the design doc plans are missing (Section 8) |
| Test readability | On track | Most tests check one behaviour with a full expected value. A few names list many acceptance criteria at once |
| Negative scenarios (bad inputs and failures) | Needs work | The engine tests follow the failure scenarios, but the note syntax lacks negative cases, which let sabotages 7, 8, 9 and 13 and Bug 1 through (Section 10) |
| Mutation testing (your run and ours) | Needs work | Your run: 87.7 % over 195 mutants, `src/graph` only. Ours over the whole core: 90.5 % over 1,663 mutants; some surviving mutants in the parser show real gaps in the tests (Section 11) |
| Injected bugs (sabotage) | On track | 18 of 22 caught |
| Bugs found | On track | 1 confirmed bug (deep list nesting overflows the call stack), plus open link rules to write down (Section 4) |
| Build and setup | On track | `npm ci`, `npm test` and `tsc --noEmit` work as the README describes (316 of 316 tests pass) |

- **Core size:** 1,665 lines against the final target of 3,000. The Professor recommends three scope extensions: block quotes and callouts, HTML blocks, and note renaming (Section 14, "Scope extension: suggestions").
- **Mutation score (ours):** 90.5 % over 1,663 mutants of the whole core. Your own configuration mutates only `src/graph` (87.7 % over 195 mutants).
- **Manual sabotage:** 18 of 22 caught.
- **Confirmed bugs:** 1.
- **Summary:** Synora is a well-built library at this stage. The Markdown parser follows CommonMark 0.31.2 closely. In our own differential run against commonmark.js, we generated 60,000 random documents; the 54,704 that stay inside your supported subset all gave the same tree. A second run of 60,000 documents compared the wiki links of 57,499 of them, and all agreed. The rest use constructs outside the subset. The graph algorithms are checked against independent oracles (Floyd–Warshall, Kahn's algorithm, union-find), and 18 of our 22 injected bugs were caught. The design document names its standards and their editions.

  The main weaknesses are where the tests stop. The generators leave out some kinds of input, and most properties have no fixed seed (Section 8). Some edge cases of the link syntax, and inputs that a rule must ignore, are untested (Section 10). The planned wiki-link check is missing (Section 8), and your mutation run leaves out the parser (Section 11). Some link rules are still open decisions (Section 4). The most important work before the final is to finish the two planned components with the testing approach you already designed, and to agree on a scope extension with the Professor.

## 2. Quantitative Metrics

- **Core files:** the Markdown parser (`src/markdown`), the knowledge syntax parser (`src/knowledge`), the link resolver (`src/resolver`) and the graph model, builder and analysis (`src/graph`, without the exception classes). Whether the scanner is core is not clear-cut, so we give both numbers. The full table is in Appendix A.
- **Core LOC (code lines):** 1,665 (1,732 with the scanner). Command: `cloc --quiet src/markdown src/knowledge src/resolver src/graph/graph-model.ts src/graph/graph-analysis.ts src/graph/graph-builder.ts`.
- **Production code (total) and test code:** 2,241 lines of production code in `src`, plus 536 TypeScript lines in the viewer (`tools/graph-viewer`, without its tests). Test code: 4,748 lines.
- **Tests (runner-reported):** 316 executed, 316 passed, 0 failed, 0 skipped (Vitest 4.1.12, Node 24.22.2; 9 of them are type-level tests).
- **Coverage (core with the scanner, measured by Vitest with its V8 provider):** 100 % of lines (830 of 830) and 98.4 % of branches (435 of 442). The lowest branch figures are the scanner (90 %) and the graph builder (83 %). Coverage is high everywhere, so the gaps below are about what the tests check, not about what they run.

## 3. What the Project Does and How It Is Tested

- **What it does / core algorithms:** `SynoraEngine.build(directory)` scans a folder for `.md` files and splits each note into YAML frontmatter and a Markdown body. Your own parser turns the body into a tree of blocks and inlines. The wiki-link collector walks that tree and extracts `[[...]]` links only from text outside code. The resolver gives every link a status: `resolved`, `unresolved` or `ambiguous`. A target that contains `/` is looked up by path only. Any other target is looked up by file name, then by title, then by alias, and the search stops at the first of these levels that has a candidate. The graph model keeps one directed edge per resolved pair of notes, with a count of the links that support it. The analysis answers shortest-path queries (breadth-first search), weakly connected components and cycle detection (an iterative depth-first search that recovers the cycle).

  The design doc decides that Synora is a library (overview 1.2); the CLI and the viewer demonstrate it.

- **Features without tests:** US-11 (incremental update) and US-12 (Unicode) are not implemented yet, so they have no tests. This is expected at the midterm. Inside the implemented scope, every acceptance criterion has a test. The gaps that we found are kinds of input that no test tries (Sections 8 and 10).
- **Standards and editions:** the design doc names CommonMark 0.31.2, YAML 1.2 (it links revision 1.2.2), and Unicode 18.0.0 with Unicode Standard Annex #15 (UAX #15, "Unicode Normalization Forms"), revision 58. These are the latest editions.

  One practical point for the planned normalisation tests. The two normalisation forms that your design doc uses are NFC (Normalization Form C, the composed form) and NFD (Normalization Form D, the decomposed form). Node 24 implements Unicode 17.0 in `String.prototype.normalize`. We compared it with `NormalizationTest-18.0.0.txt` (20,171 test lines), and it gives a different NFC or NFD result on 66 lines, all of them about characters that are new in 18.0 (e.g., U+05C8 HEBREW POINT SHEVA NA MUDGASH).

  Your design doc already says that the test file is the primary oracle and that the runtime's version must be checked. Make that check part of the test: the comparison with `String.normalize()` should skip the characters that did not exist yet in the Unicode version of the runtime. The file `DerivedAge.txt` lists the Unicode version in which each character was added. Then data from the Unicode files explains the 66 differences, and you do not need a hand-written list of characters to skip.
- **Multiple implementations / dead code:** none. Every core module is reached from `SynoraEngine.build()`.

## 4. Architecture Review

Each cluster below (A to C) has one cause in the design. Clusters A and B are classes of bugs that the design allows: for each, we name the design decision and give two remedies, a design change that removes the class and an invariant check that would detect it. Cluster C is a design that works today but will cost you later. The proposed invariants are suggestions based on the code and the design doc as they are now. You know where the design is going, and you may choose differently.

### A. Deep nesting makes the whole build fail, because two tree walks recurse once per level

Put this one line (about 4 KB) into a note in a folder of otherwise ordinary notes:

```text
- - - - - … (the marker "- " 2,000 times) see [[Deep]]
```

Expected: the link `[[Deep]]` is extracted, as commonmark.js parses the 2,000 nested lists. Actual: `build()` rejects with `RangeError: Maximum call stack size exceeded`, and no new graph is built for any note of the folder (Bug 1, Section 13).

This is not limited to this input: any list nesting that is deep enough hits the same limit. The cause is that two tree walks recurse once per nesting level, while the block parser itself is iterative and accepts any depth. `BlockParser.toNode` (`src/markdown/block-parser.ts:549-560`) converts the parser's internal tree of builders to the abstract syntax tree (AST) and calls itself once per level; `WikiLinkCollector.visitBlocks` (`src/knowledge/wiki-links.ts:67-82`) walks the AST recursively in the same way. You already know this failure mode. Your graph analysis is iterative, and two of your tests check this. One is "finds a path through a long chain without recursion limits" (`tests/graph/graph-analysis.test.ts:124`); the other does the same for cycles (line 347). The recursive tree walks in the Markdown code are not written in this iterative way.

**Design change.** Either convert the tree with an explicit stack (like your cycle search, `src/graph/graph-analysis.ts:92-122`), or set a documented nesting limit at which the parser stops nesting and keeps the rest as text, with a diagnostic. Both are reasonable. The first keeps CommonMark semantics; the second limits memory and time for input that is built to attack the parser. Also decide what `build()` does when one note cannot be processed (see "Error contract of `build()`" under "API design"). The parser itself should not throw on any input.

**Invariant check.** Add a robustness property: "for every generated document, parsing should terminate with a tree, and every wiki link of the document should be found". The generator must produce deep nesting (hundreds to thousands of levels of lists), very long lines and very long paragraphs, not only short random strings. This is the fuzz testing that design doc 5.1 plans for the parser.

### B. The rules for note ids and their order exist in several copies, and no test notices when one copy changes

Drop the `$` from the regular expression `/\.md$/` in `knowledge-parser.ts:7`, so that it removes the first `.md` anywhere in a file name. Expected: a test fails, because a file `a.mdx.md` now gets the default title `ax.md` instead of `a.mdx`. Actual: your 316 tests still pass. The same change in the second copy, `link-resolver.ts:14`, makes the link `[[x.md/Note]]` to the note `x.md/Note.md` `unresolved`, and again no test fails.

This is not limited to the `.md` suffix: every rule for how note ids are formed or ordered exists in several copies. A change (for example, NFC or case rules for ids) has to be made in every copy at once, and nothing checks that it was.

The copies are these.

The order of notes is established three times with the same comparator: `scanMarkdownFiles` sorts (`src/scanner/markdown-scanner.ts:73-75`), `LinkResolver` sorts again (`src/resolver/link-resolver.ts:17-19, 34`), and `buildGraph` sorts a third time (`src/graph/graph-builder.ts:10-12`). Your tests contain more copies (e.g., in `referenceResolveAll` in the resolver property test). The `.md` suffix is removed by its own regular expression in `knowledge-parser.ts:7` and `link-resolver.ts:14`, it is tested with `endsWith` in the scanner, and it is removed again in the test fixtures.

For example, the resolver fixture repeats the production rule for the default title (`fileName.replace(/\.md$/, '')` in `tests/resolver/fixtures.ts`), so only the pipeline tests would see a change to that rule. The uniqueness of ids is checked twice too, in the resolver and in the graph model, and the resolver imports `DuplicateNoteError` from the graph module (`link-resolver.ts:1`) for it. The graph builder's sort leaves 9 surviving mutants (a mutation score of 55 %); why your tests cannot see them is a matter of the comparison (Section 7, "The comparison layer").

**Design change.** Make one small module that owns note ids: building an id from a path, the name without `.md`, the comparison that defines the order, and uniqueness with its error, so that the resolver no longer imports from the graph module. Make the graph model the one owner of the order of results, so that the builder and the engine stop sorting ("Order of results" under "API design"; we tried this). A `NoteId` type that only the id module can create (see "API design") makes the compiler check that every id comes from it.

**Invariant check.** Until there is one owner, test each copy with names that only a correct copy handles, such as `a.mdx.md` and a folder `x.md/`, and compare results as arrays in the stated order (Section 7, "The comparison layer"). At the engine level, the order can be checked once the engine can be given its files in a chosen order (Section 7, "Engine-level tests").

### C. Types that allow states the program never builds: parallel maps, a `tier` outside the union, list items outside lists

This design causes no bug today; it costs you guards, mutants to review, and risk when the incremental engine starts to update the maps in place. `GraphModel` keeps three maps that must always have the same keys (`notes`, `outgoing`, `incoming`) and a fourth map (`edgeSupport`) that must agree with the adjacency sets. Nothing in the types says that the maps agree, so every lookup in one of them can return `undefined`. Most lookups go through `requireAdjacency` (`src/graph/graph-model.ts:123-129`), which throws. The others are guarded with `?.` or an `=== undefined` check against a state that the class never builds (for example, lines 36 and 40).

Seven of the surviving mutants in `graph-model.ts` remove exactly these guards. For example, one changes `targets === undefined || sources === undefined` to `&&` at line 36, and another removes the `?.` from `this.incoming.get(target)?.delete(id)` at line 40. Your own `tsc` settings reject all seven, so they are type-invalid mutants (Section 11); we checked each one. The guards exist only because the data structure allows a state that the program never creates.

Similarly, `LinkResolution` (`src/resolver/link-resolver.ts:8-12`) has a field `tier: LookupTier | null` next to `link: LinkInfo`. The tier is the lookup level that found the target (path, file name, title or alias). Here `null` means "unresolved", so the two fields must agree. `LinkInfo` itself is already a well-designed discriminated union: one field (the status) decides which other fields exist. The tree type of the parser has the same kind of looseness: `BlockNode` includes `ListItemNode` (`src/markdown/ast.ts:12`), so the type allows a list item directly in a document or inside another item, although `ListNode.children` already says where items belong.

**Design change.** Keep one record per vertex, for example `Map<NoteId, { note, outgoing, incoming }>`. Then a note without adjacency sets cannot be constructed, and the guards and their mutants disappear. Put `tier` inside the `resolved` and `ambiguous` variants, so that an unresolved link cannot have a tier.

**Invariant check.** This one applies to the incremental engine, which will update these structures in place (US-11). You already have the right tool: the model-based property test in `tests/graph/graph.property.test.ts` compares random sequences of operations with a simple model. Add an internal consistency check to it after every operation: every key appears in all three maps, `edgeSupport` has exactly the keys of the adjacency pairs, and `incoming` contains exactly the edges of `outgoing`, reversed.

### Decisions to write down

Some behaviour is left open by the design doc, or was chosen on purpose as a trade-off. None of it is a defect: each rule is your decision. The finding is that the design doc, the README, the code and the tests must state the same rule.

**Link formats.** The design doc defines the link formats with examples (`[[Note]]`, `[[Folder/Note]]`, `[[Note|Label]]`, `[[Note#Heading]]`). But it does not say what happens with small variations of them: spaces around `|` or `#`, spaces inside the brackets, a target that ends in `.md`, or a title that contains `/`. The code decides each case, the result is always `unresolved`, and no diagnostic tells the user. The design doc mentions none of these cases. The README covers the last two rows, and your tests cover the `/` rule and `.md` in a path target (see below):

| Link | Note that exists | Result | Why |
| :--- | :--- | :--- | :--- |
| `[[Note | Label]]` | `Note.md` | unresolved | the target is `Note` followed by a space |
| `[[Note #Heading]]` | `Note.md` | unresolved | the target is `Note` followed by a space |
| `[[ Note ]]` | `Note.md` | unresolved | the target is `Note` with a space on each side |
| `[[Note.md]]` | `Note.md` | unresolved | the extension is not removed from a bare name |
| `[[TCP/IP]]` | a note with `title: TCP/IP` | unresolved | any `/` selects the path lookup |

- *The `.md` suffix* is documented. Your README lists a target with an extension (`[[CS/Note.md]]`) as a known limitation, and a test checks it for path targets (`tests/resolver/link-resolver.test.ts:30`). The Obsidian help page that your design doc names as the source of the link formats treats `[[Note]]` and `[[Note.md]]` as the same link. Write the rule into syntax 3.4 as well, and add a test for a bare name such as `[[Note.md]]`.
- *Titles with `/`.* This is also a decision that you made and tested. The test "AC-04.3: does not fall back to file name, title or aliases when the path lookup fails" (`tests/resolver/link-resolver.test.ts:20`) uses a note whose title and alias are `Lib/Graphs`. The README states the rule: "якщо ціль містить `/`" ("if the target contains `/`"). The design doc says something slightly different: "Якщо посилання містить шлях, пошук виконується за відносним шляхом" ("if the link contains a path, the search is by the relative path"). Which rule to keep is your decision; write it into syntax 3.4 so that all four state the same rule.

  Also document its consequence: with the current rule, a title or alias that contains `/` can never be reached by any link. Alternatively, report such notes with a diagnostic. Today the consequence is not written anywhere, no diagnostic tells the user about such a note, and the API does not report it either.
- *Whitespace* is the most common of these cases in real notes. Neither the design doc nor the Obsidian help page that it names says what happens to spaces around `|` or `#` or inside the brackets. Decide the rule, write it into the design doc, and make the README, the code and the tests agree with it. Your tests already fix one detail. The wiki-link property tests generate targets that may end with spaces (the generator at `tests/knowledge/wiki-links.property.test.ts:5`), and they expect `target` to keep those spaces (lines 41 and 54). So if you decide to trim, either trim where the lookup key is built, or change these tests together with the rule.
- *A wiki link followed directly by `(`.* In `Introduced in [[Ohm's law]](1827).`, the text `[Ohm's law]` followed by `(1827)` is a Markdown link, so no wiki link is extracted, and no diagnostic tells the user. commonmark.js reads it the same way, so your parser follows CommonMark. But the design doc does not say which syntax wins when the two share brackets, and no test has a wiki link directly followed by `(`. Decide the rule, write it into syntax 3.4, and test it; if you keep the CommonMark reading, consider a diagnostic for such links.
- *Character references.* Synora keeps them as text: `[[AT&amp;T]]` has the target `AT&amp;T`, not `AT&T`. In `[[Note&#124;Label]]`, the link is split at the `#` inside `&#124;`, which gives the target `Note&`. Keeping references as text is a reasonable choice for notes, but no test and no document says so. Write it down, together with the rule for a `#` or `|` inside a reference, and test it.

Whatever you decide, put the step that turns the raw link text into a lookup key into one function, and write a specification for it. This step covers trimming, the `.md` suffix, and later NFC normalisation. `KeyNormalizer` (`src/resolver/key-normalizer.ts`) is already the right place: both the index and the lookup call it. If every key goes through this one function, the index and the lookup always produce the same key. The note-id module of cluster B builds the names that a note declares; `KeyNormalizer` turns both those names and the link text into keys, so the index and the lookup apply the same rules.

Once you have decided, a reachability property can check the rules; today it fails only for names with `/` (Section 8, PP4).

**Unknown ids in `findShortestPath`.** When both ids are unknown, the error names the first one (`from`). Removing the check of `from` at `graph-analysis.ts:15` makes `findShortestPath('X.md', 'Y.md')` throw `UnknownNoteError` for `Y.md` instead of `X.md`, and your suite still passes. No document or test says which id the error names. Decide whether this is part of the contract; if it is, test it.

**The Markdown subset.** Your subset is an accepted trade-off, not a defect. The design doc should still state what Synora does with each construct outside it, for example "text in a block quote is searched as plain text". The effect of the subset on links, and its most natural extension, are in Section 14 (the first scope suggestion).

### API design

The library's interface is already careful in several ways. `LinkInfo` is a discriminated union: the status decides whether there is a `target` or `candidates`. The getters return copies (tested), `ScanError` has a `reason` field that takes one of a fixed list of values, and `tests/foundation/api-contract.test-d.ts` checks the signatures of design doc 4.4 at the type level. The points below are mostly discussion points with reasonable alternatives.

- **Note ids are plain strings.** Every query accepts any string and fails at run time with `UnknownNoteError`. `NoteInfo` has both `id` and `path`, which are always equal. Decide whether ids will stay paths. Rename support, one of your nice-to-haves, would make them different. One option is a type that the compiler keeps distinct from a plain string and that only the engine can produce (from `getNotes()`), so that callers cannot pass an arbitrary string. This is usually called a "branded type". A wrong id then becomes a compile error for typed callers. The same value also has five names: `relativePath`, `path`, `id`, `source` and `noteId`. Inside the parser, `source` means the text being parsed, and `WikiLinkOccurrence.source` is typed `string`, not `NoteId` (`src/knowledge/types.ts:12`).
- **Information the engine has but does not give.** `WikiLinkOccurrence` knows the heading, the label and the position of every link, but `LinkInfo` exposes only `text`, `source` and the result. US-05 says that the list of problem links exists so that the user can fix them, and the user needs the position for that. `getDiagnostics()` does expose positions, so the two lists of "problems in your notes" are inconsistent.
- **Positions without a stated unit or origin.** Every position is a plain `number` in a `SourceSpan` (`src/markdown/ast.ts:1-4`), and nothing says what it counts or where it counts from. The unit is UTF-16 code units with an exclusive end, which is exactly the rule that sabotage 7 broke without a test noticing. In our probe, in a note that starts with an emoji, a space and `[[B]]`, the link has the span 3 to 8. Worse, one type has two origins. The spans of the tree count from the start of the Markdown body, because the parser gets `content.slice(bodyStart)` (`src/knowledge/knowledge-parser.ts:11`). The spans of wiki links and of diagnostics count from the start of the file (after the byte order mark that the scanner removes); the collector converts them at `wiki-links.ts:129-130`.

  In our probe, for a note with three lines of frontmatter before `See [[B]] here.`, the paragraph's span is 0 to 15, which in the file is the frontmatter, while the link's span 21 to 26 is `[[B]]`. Inside the inline parser there is a third index space: positions into the joined text of a paragraph, converted to source offsets in one place (`SegmentedText`). A span taken from the tree and put into a diagnostic or a link is therefore wrong by the length of the frontmatter, and the compiler accepts it. Two changes in this report do exactly that: a nesting-limit diagnostic from the parser (cluster A), and link positions in `LinkInfo` ("Information the engine has but does not give").

  Options, for you to choose:
  - *State the unit and the origin* in a doc comment on `SourceSpan` and on the inline parser's positions: code units, an exclusive end, and counting from the start of the file after the byte order mark. This is the cheapest, but the compiler still cannot tell the origins apart.
  - *Use one origin:* let the parser take the whole file text and the offset where the body starts, so that every span counts from the start of the file; the conversion in the collector then disappears. The cost is a second parameter (default 0, so the parser tests need not change). We tried this, with the doc comment, on a copy of your commit: `tsc`, your 316 tests and our check tests for sabotages 7 and 8 pass. The paragraph's span becomes 17 to 32, which is `See [[B]] here.` in the file.
  - *Two span types that the compiler keeps apart,* one per origin. This keeps two origins and needs a function that creates each type; it helps less than one origin.
- **The interface and the class differ.** `getDiagnostics()` exists on `SynoraEngine` but not on `SynoraApi`, so code written against the interface cannot reach the diagnostics. Your README says that you added `getDiagnostics()` on purpose, beyond the API of design doc 4.4. Then put it into design doc 4.4 and into `SynoraApi` too, so that the two descriptions of the API agree. `update()` is in the interface but always rejects; that is fine while US-11 is in progress.
- **Error contract of `build()`.** The README documents `ScanError` for an unreadable folder. Any other exception from parsing reaches the caller unchanged (Bug 1 shows a `RangeError`), and no new graph is built for the whole folder. Decide which failures are errors of the call and which are diagnostics about a note, and write it down. One more case belongs here. Take a file that the folder listing returns but that is gone when it is read, such as an editor's temporary file. It makes the whole build reject with `ScanError` and the reason `not-found`, the same as a missing folder (Section 7, "Engine-level tests").

  AC-02.4 already says that a note with broken YAML stays in the graph with a diagnostic; if the same rule should hold for other content problems, write that in the design doc. File content comes from outside the program, so catching a failure for each note at that point is input validation, not defensive code against your own callers. One error type for the whole library would also be a valid design. A smaller point of the same contract is under "Decisions to write down": which id the error names when both ids passed to `findShortestPath` are unknown.
- **Order of results.** The results are deterministic, but they follow two different orders, and neither the design doc, the README nor `SynoraApi` says which. Notes, links, incoming neighbours, components and the candidates of an ambiguous link come in path order (compared in UTF-16 code units). Outgoing neighbours and the edges of one note come in the order of the first link to each target in the note's text, and the engine test compares them as a set (`tests/engine/synora-engine.integration.test.ts:185`). That second order also decides which shortest path and which cycle you get when there are several. In our probe, `A.md` links to `C.md` and then to `B.md`, both of which link to `D.md`: `findShortestPath('A.md', 'D.md')` returned `["A.md","C.md","D.md"]`, and after swapping the two links it returned `["A.md","B.md","D.md"]`; `findCycle()` changed the same way.

  The cause is that every list is returned in the order in which `GraphModel` happened to fill its internal map and sets (`graph-model.ts:61-63, 98-114`). That is a detail of its storage, and callers see it: the abstraction leaks. It will cost you in US-11. We ran two incremental-style steps on the model, as design doc 4.5 plans: `A.md` modified (its edge to `B.md` removed and added again), then `Missing.md` added, so that the first link of `X.md` (`[[Missing]] then [[B]]`) now resolves. The note ids came out as `A, B, C, X, Missing` instead of a rebuild's `A, B, C, Missing, X`, and the outgoing neighbours of `X.md` as `B, Missing` instead of `Missing, B`. The lists agree as sets, not as arrays, so the comparison of update with rebuild that design doc 5.2 plans either compares sets or fails.

  The choice is yours, and both options are reasonable.
  - *The model owns the order:* its getters return each list in one documented order (for example, path order), whatever the order of operations, and the builder and the engine stop sorting. We tried this on a copy of your commit: the two steps above then agree as arrays, `tsc` and your 316 tests pass, and the builder's sort can be deleted, with its 9 surviving mutants. The cost is that outgoing neighbours follow path order, so the cycle in your README's `cycles` example becomes `CS/Algorithms.md -> Graph.md -> CS/Algorithms.md`, and a sort per call.
  - *Text order for the links of a note:* one model operation replaces all outgoing edges of a note, in the order of its resolved links, and both build and update use it. We have not tried this, because US-11 has yet to define the operations.

  Either way, state the order in a doc comment on each `SynoraApi` method whose result is a list. Compare lists as arrays in your model-based property, too. It compares them as sets today (`tests/graph/graph.property.test.ts:103-133`); with arrays, it fails on the two operations "add `b`, add `a`".
- **New kinds of diagnostics.** Cluster A and the link decisions above suggest new diagnostics (for example, for a nesting limit or for a name that no link can reach). Each one adds a variant to the `kind` union of `Diagnostic`. Callers that `switch` on `kind` will then either fail to compile or silently skip the new kind. Say in the design doc whether the list of kinds may grow, so that callers know to handle unknown kinds. Today the public `Diagnostic` is the knowledge parser's own type (`src/index.ts:2`), so a kind added inside the parser changes the public API without any test noticing: we added one, and `tsc` and your 316 tests passed. Define the public diagnostic type in `src/types/api.ts` next to `LinkInfo`, convert in `getDiagnostics()`, and add its `kind` to your type-level contract test; we tried that check, and it fails on the added kind.
- **Mutable result types.** The result types use mutable arrays (`NoteId[]`, `string[]`). The engine returns copies, so this is safe today. The copies stop callers from changing the engine's arrays, but only at run time. With `readonly` types, the compiler would also reject such changes. This is a minor point.

## 5. Code Style & Idioms

The syntax and the types are consistent and idiomatic TypeScript: discriminated unions for the tree, the builders, `LinkInfo` and `Diagnostic`, named regular expressions and constants, and the strictest compiler options (`noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`). Keep that. What a reader misses is the meaning behind the values: `src` has no comments at all, so units, conventions and the borrowed parsing algorithm are stated nowhere. The positions are the most costly case (Section 4, "API design"). These points are worth your time:

- **Casts that silence the compiler's own checks.** A cast is not a matter of taste: it turns off the check that would catch, for example, a list builder that receives a paragraph after a refactoring. There are about 30 casts in `src`:
  - **After a bounds check.** Most of them only silence the errors that `noUncheckedIndexedAccess` reports. For example, `queue[head] as NoteId` (`src/graph/graph-analysis.ts:27`), `sorted[0] as NoteId` (`src/resolver/link-resolver.ts:68`, right after a check of `sorted.length`) and `node.value[index] as string` (`src/knowledge/wiki-links.ts:90`).

    **Action:** use a read that already has the right type. For a character of a string, use `charAt(index)`, which returns the same UTF-16 code unit with the type `string`. Keep that loop index-based: the index is the UTF-16 offset of the character, and a `for … of` loop over the string would count code points instead, which is exactly the mistake of sabotage 7. 

    For the two breadth-first queues (`graph-analysis.ts:27` and `:61`), loop over the array itself with `for … of`, which also visits the elements pushed during the loop; the cost is that the head index, which some readers find clearer, disappears. For `sorted[0]`, take the first element by destructuring and test it for `undefined` together with the length, so that the compiler knows its type. We made each of these changes on a copy of your commit: `tsc` and your 316 tests pass, and so do our check tests for sabotages 7 and 8.
  - **Design assumptions.** A few casts hide a design assumption. In `this.toNode(child) as ListItemNode` (`src/markdown/block-parser.ts:550`), the builder type of a list allows any child, although the parser only ever puts items in a list. `graph.getNote(id) as KnowledgeNote` (`src/engine/synora-engine.ts:40`) assumes that every id has a note. In `src/knowledge/frontmatter.ts:51-55`, a cast reads the `yaml` library's node `range` as a three-number tuple and drops the `null` that the library's own `Range | null` type allows; the indexes `range[0]` and `range[1]` do not say which ends they are.

    **Action:** change the types, so that the cast has nothing left to assume. We tried the first two on a copy of your commit; `tsc` and your 316 tests pass.
    - *The list builder:* give `ListBuilder` children of type `ItemBuilder`, give the document and the items a child type without items, and convert items with their own method that returns `ListItemNode`. The cast at line 550 then disappears. The cost is that `addChild` has to add an item to a list separately from other blocks. If you also take `ListItemNode` out of `BlockNode` (cluster C), the compiler points at every walk that must change: the collector (`wiki-links.ts:75`), `containerSpan` and four test helpers.
    - *The frontmatter range:* narrow with the library's `isNode`, handle `null`, and take the start and end of the tuple under names. We checked this too: `tsc` and the tests pass.
    - *The notes of the graph:* either let `GraphModel` return its notes in order (a `getNotes()` next to `getNoteIds()`), so that no lookup is needed, or use a lookup that throws when the note is missing. The first removes the assumption; the second keeps it but checks it in one place.
  - **In the tests.** The tests also contain casts through `unknown`, for example to replace `inlineParser.spnl` inside commonmark.js (`tests/markdown/support/commonmark-reference.ts:54`). That patch is needed because commonmark.js and the CommonMark specification disagree about tabs around link destinations. Your tests document this difference as a known divergence of the reference (`tests/markdown/commonmark-differential.test.ts:60`), and we call it "the tab divergence" below. The parser tests also cast nodes to their type 19 times, for example `(children[0] as ParagraphNode)` at `tests/markdown/markdown-parser.test.ts:58`.

    **Action:** keep the commonmark.js patch in this one place, with the reason next to it, as it is now. For the node casts, choose one of three options. Your helper `only` (lines 17-21) asserts the type first, but it fits only a document with one block. Or write a small helper that takes the list and an index, checks the node's type with an `if` and throws otherwise. The compiler then narrows the type without a cast; we replaced the cast at line 58 this way, and `tsc` and the tests pass. Or compare whole nodes with `toEqual`, which needs no cast but makes each test longer, because the spans must be written out.
- **References to a log that is not in the repository.** Test names, messages and the README refer to "D-018, open", "task 06" and "task 07" (for example, `tests/knowledge/wiki-links.test.ts:129` and `src/engine/synora-engine.ts:60`). A reader of the repository cannot look them up: the ids appear nowhere else in it.

  **Action:** choose one of two options. Commit the decision log (for example, under `docs/`) and keep the ids; this keeps the history of each decision, at the cost of a second document to keep current. Or replace each id with the decision itself in the design doc and refer to its section; this leaves one source of truth. For example, D-018 belongs to the limitations of syntax 3.2, and tasks 06 and 07 are US-12 and US-11.

- **The block parser mixes columns and code units without saying which is which.** `LineCursor` keeps positions in two units without saying so (`src/markdown/line-cursor.ts:8-18`): `offset`, `lineEnd` and `nextNonspace` are code-unit offsets into the text, while `column`, `nextNonspaceColumn` and `indent` are visual columns with tabs expanded. Two names hide which is which. `ListMarker.markerOffset` and `FencedCodeBuilder.fenceOffset` (`block-parser.ts:9, 52`) hold indentation widths in columns, under the word that the cursor uses for code units. `advanceOffset(count, countColumns)` takes a boolean that decides the unit of `count`, and at its call sites `true` and `false` do not say which (e.g., `block-parser.ts:208`). Tab handling is the classic bug source of a CommonMark block parser (sabotage 3), and all these values are `number`.

  **Action:** choose one of two options; both document the unit of each field where it is declared. Rename the fields so that the name says the unit (e.g., `markerIndent`, `fenceIndent`), document the two units on `LineCursor`, and replace the boolean with two methods, one that advances by columns and one by characters. We tried this on a copy of your commit: `tsc` and your 316 tests pass. The cost is that your names then differ from commonmark.js, whose source uses exactly `markerOffset`, `fenceOffset` and `advanceOffset(count, columns)` (`lib/blocks.js:129, 563, 710` in version 0.31.2). Or keep the commonmark.js names, say so in the class comment (see "The parsing algorithm is borrowed, but not named"), and still state the unit of each field.
- **The parsing algorithm is borrowed, but not named.** `BlockParser` follows the strategy of the CommonMark specification ("Appendix: A parsing strategy") and of commonmark.js, with the same state: `tip`, `oldTip`, `lastMatchedContainer` and `allClosed` (`block-parser.ts:113-116`; in commonmark.js's source, `lib/blocks.js:200-207, 816`). Neither the code, the design doc nor the README names the algorithm, and no field says what it means. `allClosed` does not mean "all blocks are closed": it means that the blocks this line did not continue have already been closed, and it is false during a lazy continuation of a paragraph. `SegmentedText` (`inline-parser.ts:27-52`) exists because the lines of a paragraph are not contiguous in the source, and nothing says so either. The machinery is needed: when we forced `allClosed` to stay true, 24 of your 316 tests failed. Only its reason is missing.

  **Action:** add one comment at `BlockParser` that names the strategy and the reference implementation, and one line per state field, with the rule for `allClosed` in words. Add a comment on `SegmentedText` that says why the text is joined and which positions index it. We checked that such comments compile and change no test. This matters because clusters A and B ask you to change this parser.
- **Literals that repeat a named constant.** Three places repeat a rule that already has a name. `cursor.indent <= 3` (`block-parser.ts:233`) is the code-indent rule that `cursor.indented` derives from `CODE_INDENT`. The `5` at `block-parser.ts:409` and `:413` is the CommonMark rule that five or more columns after a list marker start indented code, that is `CODE_INDENT + 1`. `end: 3` (`frontmatter.ts:142`) is the length of the `---` delimiter, which also appears in the regular expressions at lines 17-18. If the rule changes, or a reader searches for every use of `CODE_INDENT`, these places are missed.

  **Action:** use `cursor.indented` at line 233, give the `5` a name derived from `CODE_INDENT` and use it in both places, and take the delimiter length from a named constant. We checked this on a copy of your commit: `tsc` and your 316 tests pass.

A few smaller conventions are also stated nowhere, and a doc comment at each declaration would settle them. For example, the first entry of `FencedCodeBuilder.lines` is the rest of the opening fence line, not code (`block-parser.ts:53`, dropped by `.slice(1)` at line 537), and `ListMarker.symbol` holds the bullet for a bullet list but the delimiter for an ordered list.

## 6. What the Tests Skip, and Whether Your Claims Hold

| Skip / exclusion | In claimed scope? | Documented? | Fails if un-skipped? |
| :--- | :--- | :--- | :--- |
| `it.skipIf(runsAsRoot)` in three permission tests (`tests/scanner/markdown-scanner.test.ts:110,120,134`) | Yes (AC-01.4) | Yes (root can read everything) | They ran here and passed (not root) |
| `isInSupportedSubset` drops spec examples and generated documents with constructs outside the subset, entities, autolinks, reference definitions, a carriage return (CR) at the very end of the document, a NUL character (`tests/markdown/support/commonmark-reference.ts:42`), or the tab divergence | No: outside the subset that you chose, an accepted trade-off (Section 4, "Decisions to write down") | Yes (design doc 5.2, README), except the NUL filter, which only the code shows | In our run, about 9 % of documents from a generator that may produce such constructs gave different links (Section 14, first scope suggestion) |
| Stryker `mutate: ["src/graph/**/*.ts"]` | No: the parser, the knowledge parser, the resolver and the scanner are in scope | Yes (README: "лише `src/graph`") | Our run on the whole core: 156 survivors, including real gaps (Section 11) |
| Coverage `include` list | Matches the source folders | Yes | — |

| Claim (source) | Claimed | Measured | Verdict |
| :--- | :--- | :--- | :--- |
| Own parser for a subset of CommonMark 0.31.2 (design doc 3.2, README) | Same structure as commonmark.js on the subset | 198 in-scope spec examples pass. Our run: of 60,000 generated documents, the 54,704 inside the subset all gave the same tree | Confirmed |
| Graph analysis checked against independent oracles (README) | Floyd–Warshall, Kahn, union-find | Present (`tests/graph/graph-analysis.oracle.test.ts`); caught sabotages 19 and 20 | Confirmed |
| Link resolver checked against a linear-search reference (README) | Differential | Present, seeded. It uses the same interpretation of the `/` rule as the resolver, so it cannot catch a wrong interpretation | Confirmed, with that limit |
| Metamorphic tests: renaming, permutation, edge reversal, line endings, adding code with wiki-like text (README) | Present | Present | Confirmed |
| Design-doc examples: parser (4.2), frontmatter (3.3), link formats (3.4), adding a note (4.5) | Documented results | Same results; 4.5 run with a full rebuild, because `update()` is not implemented yet; the `Café` example (3.5) stays `unresolved`, as your README says | Confirmed |
| CLI output examples (README) | As printed | Identical | Confirmed |
| "If `build()` fails, the graph of the last successful build stays" (README) | — | True for a missing folder (tested; sabotage 22 caught); for a parse failure the state is not replaced either | Confirmed |
| "Fuzz testing limited to parser property tests on arbitrary strings" (README) | Partial | Partial; deep nesting not reached (Bug 1) | Accurate |
| US-11 and US-12 "не реалізовано" (not implemented) (README) | — | `update()` rejects; the key normaliser returns its input unchanged | Accurate |

## 7. Kinds of Tests and Their Oracles

The suite is built around independent oracles, and this is its main strength: the graph algorithms are checked by different algorithms that compute the same answer, and the parser by the reference implementation that the design doc names. Every kind of test that design doc 5.1 plans exists for the components that exist (counts as Vitest reports them per file, 316 in total), but three planned tests are missing or weak. The parser's fuzz testing never builds deep documents (cluster A). The resolver has no fuzz testing, and the wiki-link check of design doc 5.2 is missing (both in Section 8). The differentials that 5.2 plans for the planned components are planned work.

| Kind of test | Planned (design doc) | Present (files, counts) | Oracle (independent?) | What it must catch here |
| :--- | :--- | :--- | :--- | :--- |
| Unit | 5.1: Parser, Resolver, Graph Model, Graph Analysis | 8 files, 159 tests: parser 35, wiki links 14, frontmatter 16, resolver 24, graph model 18, analysis 28, builder 11, scanner 13 | Hand-written expected trees, links and values, positions included (independent) | Each rule of syntax 3.2 to 3.4 and each algorithm, including edge cases (Section 10) |
| Integration | 5.1: from scanning to the graph | 3 files, 23 tests: `knowledge/pipeline` 2, `resolver/pipeline` 5, `engine` 16; real wiring from real temporary folders | Hand-written expected results for a small folder of notes on disk (independent) | The wiring between the stages, through `build()` |
| End-to-end (CLI and API contract) | Not planned (Synora is a library) | `cli.test.ts` 22, `compiled-cli.test.ts` 3 (also compiled); type-level API contract `api-contract.test-d.ts` 9 | Expected output text; the signatures of design doc 4.4 (independent) | The documented examples and the public API as callers use it; we ran the design-doc and README examples (Section 6) |
| CommonMark spec suite and commonmark.js differential | 5.2 | `commonmark-differential.test.ts`: 20 tests over the 198 in-scope spec examples | commonmark.js 0.31.2 on the official spec examples (independent); the tab divergence is documented and tested both ways | The structure of the supported subset; the planned wiki-link check is missing (Section 8) |
| Property-based and fuzzing | 5.1 (fast-check; fuzzing for Parser and Resolver) | 4 files, 14 tests: `markdown-parser.property` 3, `wiki-links.property` 2, `resolution.property` 4, `graph.property` 5; seeded oracle corpus `graph-analysis.oracle` 4 | commonmark.js on generated documents and span properties (independent); a linear-search reference for the resolver (partly: it reads `/` like the resolver); Floyd–Warshall, Kahn, union-find and a model of the graph (independent) | Section 8; resolver fuzzing is missing |
| Metamorphic | 5.1 | `graph.metamorphic.test.ts` 6, and the two wiki-link relations above | Relations between runs: renaming, reversal, repeated links, line endings, code around links (independent) | Analysis results with several correct answers |
| Fault handling | Not planned | 6 tests with real files and permissions (`markdown-scanner.test.ts:85-134`, `synora-engine.integration.test.ts:320`), inside the unit and integration counts; no fault injection harness, which suits a library that only reads files | Hand-written expected errors and the state after them (independent) | Unreadable or missing input, a failed rebuild that keeps the previous graph, and a note that cannot be parsed |
| Performance and resource limits | None (5.3 lists test time only as a metric) | 3 graph tests inside the unit count: long chains (`graph-analysis.test.ts:124, 347`) and a ladder of 40 diamonds with 2^40 paths (line 358); none on the Markdown side | Completion with the expected path or cycle result (independent) | Deep or path-heavy input without stack overflow or blow-up (Bug 1, cluster A) |
| Mutation and coverage | 5.1 mutation (StrykerJS); 5.3 coverage and mutation score | Stryker on `src/graph` only; Vitest coverage | — (they measure the other tests) | Section 11 and Section 2 |
| Viewer (outside the core) | Not in the MVP | `visualize.test.ts` 25, viewer tests 31 | Hand-written expected values (independent) | The demonstration layer only |

### Unit

Sabotage 4 (a lone carriage return no longer ends a line) was caught only by the parser's property tests, which have no fixed seed. They caught it on 100 of 100 seeds that we tried, so the catch is reliable today, but no example test checks the rule. Add one example test for lone carriage returns at the parser level, so that the rule does not depend on what a generator happens to produce.

### Fault handling

No test has a note that cannot be parsed. Once you have decided the error contract of `build()` (Section 4, "API design"), add an integration test with such a note, for example the deep list of Bug 1. It should check what the contract says: an error of the call, or a diagnostic for that note while the rest of the graph is built.

### Engine-level tests

No test gives the engine its files in a chosen order, or a file that disappears during a build, because `build()` reads the folder itself (`src/engine/synora-engine.ts:51-54`). Three things cannot be tested at the engine level without more work today. The order of results for files listed in any order (cluster B). A file that the listing returns but that is gone when it is read: we could produce it only by replacing the `node:fs/promises` module in a test, and then the whole build rejected with `ScanError`, reason `not-found`, and no notes. And the comparison of update with rebuild that design doc 5.2 plans for US-11, which with real files has to write, edit and delete files at every step.

These tests can be written today: with real temporary folders, and by replacing the file-system module where a listing order or a vanishing file is needed (Vitest's `vi.mock`). The cost is slower tests and a mock that knows which functions the scanner calls.

The design option is a seam: a place where a test can give the engine another source of files. Pass the engine, in its constructor, a source that lists the Markdown files of a folder (and, for US-11, reads one file). Today's scanner is the default, and an in-memory source goes in a shared test file. We tried the listing half on a copy of your commit (about ten changed lines): `tsc` and your 316 tests pass. An engine-level property that gives the same files in every order then kills the same sort mutants as the order-sensitive comparison (see "The comparison layer" below), now at the level of the public contract. The cost is one more parameter in the engine's interface.

### Oracles

The resolver's reference (`referenceResolve`, `tests/resolver/resolution.property.test.ts:41-46`) chooses the path lookup with `target.includes('/')`, exactly like the resolver. So it checks the resolver against a second copy of the same reading of the `/` rule, and it cannot catch a misreading of that rule. Its names never contain `/` either (`G`, `H`, `g`). Once you have decided the `/` rule (Section 4, "Decisions to write down"), test it with expected results written by hand from syntax 3.4. Include a title or alias with `/`, and a `/` in a label or a heading (sabotage 13). A reference is independent only if it is written from the specification, not from the code.

### The comparison layer

The parser comparison (`shapeOf` and `referenceShapeOf`) compares node types, levels, values and destinations, but not positions. Positions are checked by a separate property ("text and escapes equal to their source slices"), which is a good split. The positions that the wiki-link collector computes are checked only by a property whose generator never produces emoji (Section 8, "Generator reach").

No test compares the order of the graph's lists. Your property "the input order of notes changes neither the resolutions nor the graph" (`tests/resolver/resolution.property.test.ts:109`) does pass shuffled notes to `buildGraph`, but it compares the note ids as a set and the edges after sorting them (lines 118-119). That comparison discards exactly the order that the builder's sort produces, so the 9 surviving mutants of that sort (`graph-builder.ts:10-11`, cluster B) are invisible to it. In the pipeline, the scanner has already sorted the input as well.

In our probe, the same property with an order-sensitive comparison (`getNoteIds()` and `getEdges()` compared as arrays) killed 4 of the 9 mutants, for example the one that removes the sort. One of the four, the comparator `() => undefined`, does not type-check either (Section 11), so three are real gaps that only the comparison hides. The other 5 gave the same order as your code, so with unique paths they are equivalent. Compare lists as arrays, in the order that the contract states ("Order of results" in Section 4).

### Global invariant checks

There is no check that runs on every engine state. A cheap one would assert, after every `build()` in every integration test, that the edges are exactly the distinct resolved pairs, that every link's source is a note, and that `incoming` contains exactly the edges of `outgoing`, reversed. Your resolver property "AC-03.2, AC-03.3, AC-03.6: graph edges are exactly the unique resolved pairs …" (`tests/resolver/resolution.property.test.ts:125`) already states the first rule; this check would apply it to every folder of notes that the tests build. It becomes essential for the incremental engine (cluster C and Section 14).

The same idea works one level down, and it already holds. We ran your span property on all 652 spec examples, including the ones your differential skips, with each of the three line endings (a line feed, a carriage return and a line feed, and a lone carriage return). We added checks that no link contains a link, that list children are items, and that every extracted wiki link's `raw` text is the source text at its span and lies outside code. None of these checks failed. Running them in the suite on the spec examples costs little and covers inputs that your generators never produce.

Also checked, nothing to report: test doubles, determinism apart from the seeds (Section 8), concurrency (the library has none), and traceability. The core is tested without mocks, with real temporary folders, and the CLI tests replace Electron and the child process, which suits a demonstration layer. The permission tests skip only when run as root, with the reason stated. Test names carry the acceptance-criterion numbers, and the exclusions in `isInSupportedSubset` are documented and match your subset.

## 8. Randomized Testing (Property-Based Tests and Fuzzing)

### What the properties state

Your differential test on generated documents (`AC-02.5: generated documents in the supported subset have the same structure as commonmark.js`) is the right test. The graph properties compare the analysis with independent oracles, and the resolver property compares every resolution with a linear-search reference (Section 7).

*The wiki-link span property.* The collector computes its own offsets character by character (`src/knowledge/wiki-links.ts:86-94`). One of your properties checks these offsets. Its name uses the usual abbreviations for line endings: LF (line feed), CRLF (carriage return and line feed) and CR (a lone carriage return). The property is "changing LF to CRLF or CR keeps the targets and every span still covers the raw link text" (`tests/knowledge/wiki-links.property.test.ts:47`). It already states the right invariant: `content.slice(span.start, span.end)` equals `raw`, and `raw` is rebuilt from the target.

The wiki-link check against commonmark.js that design doc 5.2 plans is missing (PP1 below).

### Generator reach

Your generators decide what your property tests can find, and they leave out several kinds of input.

*The Markdown generator.* The generator of your differential test builds each document by joining pieces of text, called tokens, from a fixed list (`tests/markdown/markdown-parser.property.test.ts:7-45`). That list decides what the test can find. The list has `[x](y)` and `[x](<y z>)` as whole tokens, so the generator never builds a link with a title, spaces inside the parentheses, or parentheses inside a title. Several real gaps from our mutation run are exactly these kinds of input (Section 11).

We verified this on a copy of the graded commit. We added six tokens to your list. Two of them are about code: a line that starts with three backticks and also ends with backticks, and a code span opener followed by a longer run of backticks. Four are links: one with spaces around its destination, one with a space after its title, one with a title in single quotes that contains `(`, and one with a title that contains an escaped quote. The property still passes on your code. In each of our runs (15 of 15), it now fails on three surviving mutants that it could not see before: the title mutants in Appendix D.

*Size.* Your generators are also much smaller than their settings say. fast-check generates arrays and strings with its default size, "small", and then `maxLength` is only an upper bound: in practice an array gets at most about ten elements. We sampled the token generator of your differential test (`maxLength: 30`, `tests/markdown/markdown-parser.property.test.ts:46`) 60,000 times. No document had more than 10 tokens; the average was about 5 tokens (13 characters), and none had more than 7 lines. Your arbitrary strings (`maxLength: 60`) reached 20 characters, and the graph operation sequences (`maxLength: 40`) have the same limit of about ten. With `size: "max"`, the same token generator reaches 30 tokens.

This matters for the bugs that the differential can find. We ran your property with 10 fixed seeds against two surviving mutants. The mutant that removes the `^` of the closing-fence pattern (`block-parser.ts:82`) made it fail for 3 of 10 seeds at the default size and for 10 of 10 with `size: "max"`. The mutant at `block-parser.ts:246`, which removes the fence indentation from a line that starts with a tab in the wrong way, went from 0 of 10 to 7 of 10. Choose the size on purpose: set the `size` option of each generator (for example, `"max"` on `fc.array`), or set a base size for all generators with `fc.configureGlobal` (its `baseSize` option). We checked both: the token generator then reaches 30 tokens. Look at what a generator produces before you rely on it (`fc.sample` and `fc.statistics` show it).

*The wiki-link generator.* The generator of the span property (line 5) never produces a character outside the Basic Multilingual Plane (BMP), such as an emoji. In JavaScript strings, each such character takes two UTF-16 code units. It also never produces links with a heading or a label, or tabs, and the property runs only with CRLF and lone CR line endings, not with LF. The parser test "measures spans in UTF-16 code units" (`tests/markdown/markdown-parser.test.ts:416`) checks the parser's spans, not the collector's. So sabotage 7, which counted characters instead of code units in the collector, was not caught (Section 12).

### Reproducibility

Most of your property tests have no fixed seed: the parser, wiki-link, graph model and metamorphic properties. They set only the number of runs (for example, `{ numRuns: 3000 }`). Only the resolver properties and the oracle corpus are seeded. A failure prints its seed, but nothing keeps the failing input as a regular test. The result is that some bugs are caught in some runs only. For example, sabotage 19 was caught by the seeded Floyd–Warshall oracle in every run, but by the unseeded metamorphic tests on only 68 of 100 seeds (Section 12).

The mutant that removes the `^` anchor of the closing-fence pattern (`block-parser.ts:82`) survived our Stryker run. However, your differential test on generated documents catches it in about half of the runs (7 of 11 and 7 of 15 in two replays). It survived our Stryker run because of the random seed of that run and the small size of its documents ("Generator reach"). Run the properties with a fixed seed in the regular suite, run them with new seeds and more cases separately, and add every failing input as an example test.

### Fuzzing

Design doc 5.1 plans fuzz testing for "Parser та Resolver" (`docs/design/test-strategy.md:24`). For the parser, the fuzz testing consists of property tests on arbitrary strings. These properties never produce large or deeply nested inputs (Bug 1, cluster A). Cluster A describes the robustness property that would find it.

For the resolver, there is none. Its property tests draw note names and link targets from fixed lists (`tests/resolver/resolution.property.test.ts:14-15`: names `G`, `H` and `g`, and eight targets). A generator of names would add spaces (also at the start and the end), `/`, `#`, `|`, brackets, non-ASCII letters, `.md` inside a name, and deeper folders. The generator of PP4 below is such a generator.

### Properties we propose

These are suggestions, in words only. We number them PP1 to PP4 (property proposals), and we wrote and ran each on a copy of the graded commit. Each item names what it caught there and what it needs from the generator.

- **PP1: wiki links agree with the reference tree.** Design doc 5.2 already plans this check: "Додатково перевіряється правильність витягування wiki-посилань із текстових фрагментів та їх ігнорування всередині коду" ("in addition, the correct extraction of wiki links from text fragments, and their being ignored inside code, is checked"). No test does it: only `commonmark-differential.test.ts` and `markdown-parser.property.test.ts` use commonmark.js, and both compare trees only.

  The property: for every generated document in the subset, the list of link targets should equal the targets found in the text of the commonmark.js tree, outside code spans and code blocks. Use the same bracket rule on both sides, so that the property checks only the Markdown decisions: which text is code, and where a run of text ends. A run of text is a sequence of text nodes that the collector searches for links as one string. The generator needs headings, lists, fences, code spans, links with titles, and wiki links next to all of them. This would have caught sabotage 5 directly at the level of links, and it kills the surviving title mutant in `inline-parser.ts:289`.
- **PP2: every extracted link matches its source text.** This extends your span property ("What the properties state"). Extend the generator with the inputs listed under "Generator reach", and rebuild `raw` from `target`, `heading` and `label` (when there are no escapes). Our own version of this property, with such a generator, fails on sabotage 7.
- **PP3: frontmatter written by an independent YAML writer reads back unchanged.** Take a generated record of `title`, `aliases` and `tags`, print it with the `yaml` library's `stringify`, and wrap it in `---` lines. Reading it back should give the same values and no diagnostics. The strings must contain `-`, `---`, `:`, `#`, quotes and brackets. This kills the surviving mutant that removes the `^` anchor of the closing-delimiter pattern (`frontmatter.ts:18`). The other two mutants of that pattern need example tests (Section 10), because `stringify` never writes the lines that they change.
- **PP4: every declared name is reachable** (Section 4, "Decisions to write down"). The generator builds folders of notes. For every name that a note declares (the file name without `.md`, the title and each alias), write the link `[[name]]` with every ASCII punctuation character escaped by a backslash. The property: this link should not be `unresolved`, and if it is `resolved`, its target should declare that name at the level where the search stopped. The generator must produce names with spaces, `/`, `#`, `|` and leading or trailing whitespace. We wrote this property and ran it on a copy of the graded commit, with 500 generated folders per run. Its result depends on your two decisions:

  - With `/` allowed in names, it fails on the graded commit: a note with the alias `/a` cannot be reached by `[[\/a]]`. An escaped `/` is still a `/` in the target, so the path lookup is chosen; in the same way, a note with `title: TCP/IP` is not reached by `[[TCP\/IP]]`. If you choose instead to report unreachable names as diagnostics, the property becomes "every name that no link can reach has a diagnostic". That version would fail today too, because Synora has no such diagnostic.
  - Without `/` in names, it passes, including names with `#`, `|`, brackets, backslashes, backticks and leading or trailing spaces. Today nothing is trimmed, so a title with a leading or trailing space is reachable. For example, a note whose title is the word `Lead` with one space before it is reached by the link `[[ Lead]]`, which has the same space. If you decide to trim the link text, the index keys must be trimmed by the same function. Otherwise such names become unreachable.

## 9. Test Readability

The tests are easy to read: most check one behaviour against a full expected value, with the input written next to it. With a simple heuristic we found 16 of 273 test bodies that act, assert and act again. In most of them, the order of the steps is what the test checks (for example, support counts going down after each removal). For such tests, the act-assert-act structure is the right one.

### Names that list many criteria

Some integration tests are named after a list of acceptance criteria, for example "AC-02.2, AC-02.6, AC-04.1 … AC-04.4: getLinks returns every occurrence outside code with its status, target or candidates" (`tests/engine/synora-engine.integration.test.ts:161`). The body is one comparison with the expected result for a whole folder of notes (`VAULT_LINKS`, defined at the top of the file). When it fails, the reader gets a large diff and has to work out which criterion broke. This is acceptable for an integration test, because each criterion also has its own unit test. Keep the long name lists for the integration level only.

### Weak checks inside a strong test

"AC-02.4: records a YAML syntax error …" (`tests/knowledge/frontmatter.test.ts:67`) compares the note with `expect.any(String)` and `expect.any(Object)` for the diagnostic and then checks only that the span lies inside the YAML block. This is reasonable, because the message text comes from the `yaml` library. Its input is the weaker part: the broken block has no wiki link inside (Section 10).

### What to do instead

Keep the style you have. For edge cases, add one small test per case with its own name, as you did for the parser.

## 10. Negative Scenarios

We built a matrix of the public operations against classes of bad input and failure, from the design doc (AC-01.4, AC-02.4, syntax 3.3 and 3.4) and the API, and checked every cell against your tests. It has two levels: the engine's API, and the syntax of notes.

### Engine API: the tests follow the scenarios

Through the engine, the tests cover a missing folder, an empty folder, unknown note ids, queries before the first build, a second build, `update()`, and a failed rebuild that keeps the previous graph. A file instead of a folder and unreadable folders and files are tested in the scanner. These tests follow the specification (AC-01.4 and non-functional requirement 10), not the code paths, and sabotages 15, 21 and 22 in this area were caught. The missing cells:

- `build()` with a note that cannot be parsed (Bug 1), and with a file that is listed but gone when it is read (Section 7, "Engine-level tests");
- `build()` with a file instead of a folder, or with an unreadable folder or file: tested only in the scanner, not through `build()`;
- `findShortestPath` with both ids unknown, which decides which id the error names (Section 4, "Decisions to write down").

### The syntax of notes: the tests follow the code paths

Key: "tested"; "partly" (some cases tested, the one named is missing); "missing" (with the sabotage, bug or surviving mutant that confirms it); "—" (does not apply).

| Operation | Malformed | Wrong type or shape | Limits | Variants the rules leave open | Content a rule must ignore |
| :--- | :--- | :--- | :--- | :--- | :--- |
| frontmatter block | tested | partly: a single scalar (mutant `frontmatter.ts:118`) | partly: `---` with trailing spaces, `----` (mutants `frontmatter.ts:18`) | tested | missing (sabotage 9) |
| frontmatter fields | — | tested | tested | tested | — |
| wiki-link syntax | partly: `]` inside a target (mutant `wiki-links.ts:35`) | — | missing (sabotage 7; Bug 1) | missing (sabotage 8) | tested |
| link resolution | tested | — | tested | partly: `/` in a label or heading (sabotage 13) | partly (sabotage 13) |
| `parseMarkdown` | tested | — | partly: deep nesting (Bug 1) | tested | — |

The missing frontmatter cells are the inputs that a rule must ignore or reject at its edges: none of the tests with a broken YAML block has a wiki link inside the block. That holds for "AC-02.4: records a YAML syntax error …" (`tests/knowledge/frontmatter.test.ts:67`) and the duplicate-key and alias-expansion tests next to it (lines 91 and 100). It also holds for the pipeline and engine tests with a broken note (`tests/knowledge/pipeline.integration.test.ts:36`, `tests/engine/synora-engine.integration.test.ts:39`). So sabotage 9, which read the broken block as Markdown, was not caught (Section 12).

For links, "limits" means an emoji before a link and deep nesting. The open variants include a heading with two `#` signs, spaces around `|` or `#` (Section 4, "Decisions to write down"), a wiki link followed directly by `(`, and character references. Your test at `tests/knowledge/wiki-links.test.ts:117` has `[[[x]]]`, an opening bracket inside a target, but no test has a closing one, such as `[[a]b]]`; with the surviving mutant, `[[a]b]]` becomes a link.

### What to do instead

Mutation testing could not have shown sabotages 7, 8, 9 and 13: each replaces a correct rule with a different rule, so only tests written from the specification (syntax 3.3 and 3.4) find them. Write one test per missing or partly tested cell, through each public entry point that accepts the input:

- frontmatter, through `parseNote`: a broken block that contains a wiki link, where only the body's link should be found; a block that is a single scalar. Also a closing line `---` followed by spaces, which should close the block, and a line `----`, which should not;
- wiki links, through `parseNote`: an emoji before a link, with the span and `raw` in UTF-16 code units; a target with a closing bracket inside; a heading with two `#` signs. Once you have decided the rules, also spaces around `|` or `#`, a link followed directly by `(`, and a character reference;
- link resolution, through `LinkResolver` and `build()`: a `/` in a label and in a heading (the target should still be looked up by name);
- the parser and the engine: a deeply nested list (Bug 1, H1);
- the engine, through `build()`: a file instead of a folder, an unreadable folder and file, a note that cannot be parsed, and a file that disappears during the build, each checking the error and that the previous graph stays.

Share one small helper that runs the operation and checks the expected error, then the state, and use a table-driven test only where the cells share a setup, such as one frontmatter rule over several invalid blocks.

## 11. Mutation Testing

- **Tool / scope / duration / selection:** StrykerJS 9.6.1 with the Vitest runner and per-test coverage. Your configuration mutates `src/graph/**` only: 195 mutants in 38 s. Our run mutates the whole core (`src/markdown`, `src/knowledge`, `src/resolver`, `src/graph`, `src/scanner`) with your Vitest configuration: 1,663 mutants in 6 minutes on 4 workers.
- **Killed / survived / no-coverage / timeout / excluded-equivalent:** your run: 158 killed, 13 timeouts, 24 survived, 0 without coverage, which gives 87.7 %. Our run: 1,385 killed, 120 timeouts, 156 survived, 2 without coverage, which gives 90.5 %. Timeouts count as killed, and mutants without coverage count as survived. By folder: `graph` 87.7 %, `knowledge` 91.3 %, `markdown` 91.3 %, `resolver` 89.9 %, `scanner` 82.8 %.
- **How we checked the survivors in the parser and the wiki-link collector:** there were 105. We replayed each of them against a differential test with commonmark.js. The test generates 6,000 documents. On the 5,510 of them that are inside the subset, it compares the tree and the extracted links. Of the 105 survivors, 19 do not compile under your `tsc` settings: 17 have type errors (see below), and 2 are rejected only for an unused name, which does not matter for behaviour. Nine give a different result from commonmark.js, which makes them real gaps. The other 77 gave no difference.

  Three of those 77 are still real gaps, shown by other inputs. The first two are the title mutants at `inline-parser.ts:294` and `:298`: the six extra generator tokens in Section 8 make your property fail on them. The third is the bracket check at `wiki-links.ts:35` (Section 10).

  To check how often this differential test notices a real change, we replayed 40 randomly chosen killed mutants from the same files in the same way. 22 of them compile, and the differential distinguished 19 of those 22. So "no difference" is good, but not perfect, evidence that a mutant is equivalent. We checked the survivors in the graph, the resolver and the scanner with probes, small test batteries and `tsc`, as each group below says.
- **Untested behaviour revealed by survivors** (real gaps):
  - *Lines that end with a fence inside a fenced block:* the mutant removes the `^` anchor of `CLOSING_FENCE` (`block-parser.ts:82`). It closes a block at a line such as `` ``` js``` ``, so the rest of the code is read as Markdown. Your suite catches it only in some runs (Section 8, "Reproducibility").
  - *Indentation of fenced and indented code:* how the parser removes the fence's indentation from a content line that starts with a tab (`block-parser.ts:246`). Also, how it treats a last line that has only spaces at the end of an indented code block (`block-parser.ts:503`). No test checks either case.
  - *Link titles and destinations:* any character accepted as a title opener (`inline-parser.ts:289`), `(` inside a quoted title (`inline-parser.ts:298`), a backslash escape inside a title (`inline-parser.ts:294`), and unbalanced parentheses in a destination (`inline-parser.ts:279`). This matters for wiki links, because the collector searches each run of text between Markdown links separately. A wrong end of a Markdown link therefore changes which wiki links are found. Your generator never builds these links (Section 8).
  - *Edge cases of the frontmatter* (`frontmatter.ts:18`, `:118`) and *brackets inside a wiki-link target* (`wiki-links.ts:35`): see Section 10.
  - *Names with `.md` inside* (`knowledge-parser.ts:7`, `link-resolver.ts:14`) and *order lost in the comparison* (three sort mutants in `graph-builder.ts:10-11`): see cluster B and Section 7, "The comparison layer".
- **A decision to document:** the two mutants of the `from` check at `graph-analysis.ts:15` are observable (Section 4, "Decisions to write down").
- **Causes of equivalent survivors.** We sorted the other survivors into groups by their cause in the code, and we name the Architecture Review cluster for each group. We checked every group below by running its mutants (with the differential test, a probe or a small test battery), unless the group says otherwise:
  - *Guards against states the program never builds:* `canContain`'s `child !== 'item'` (`block-parser.ts:99`; differential test), and the check `position > start` in `trimEnd` (`block-parser.ts:104`). Every caller of `trimEnd` passes a start at a character that is not a space, or discards an end below the start. Removing the check changed no tree in a battery of 20,026 inputs, including an empty heading (a `#` followed only by spaces).
  - *The same order established several times:* five of the comparator mutants in each of `graph-builder.ts:11`, `markdown-scanner.ts:74` and `link-resolver.ts:18` change the comparator only for equal paths or in ways that the sort does not use. With 20,000 random arrays of unique strings, they gave the same order as your comparator. The sort of candidates (`link-resolver.ts:65`) gets candidates that are already in order; the mutant survives your resolver property, which compares every resolution, candidates in order, with a reference on folders with ambiguous links. Cluster B.
  - *A check repeated by the callee:* `startListItem` rejects indented lines (`block-parser.ts:352`), and so does `parseListMarker`. In the collector, the reset of `openedAt` after a link is redundant with the bracket check in `linkParts` (`wiki-links.ts:118`). Both were checked with the differential test.
  - *Optimisation flags and fast paths with no observable effect:* `allClosed` (`block-parser.ts:116, 160, 489, 497`) and `MAYBE_SPECIAL` (`block-parser.ts:79, 256`), checked with the differential test and, for the mutant that turns off the fast path at line 256, with the same battery. These are defensible, because commonmark.js has the same flags in its source (`allClosed` and `reMaybeSpecial`, `lib/blocks.js:38, 200`). In the graph analysis, the mutants at `graph-analysis.ts:24, 81, 93` change only the amount of work; the battery of random graphs gave the same results.
  - *An over-general tool:* `ASCII_PUNCTUATION` is a regular expression with anchors that is only ever applied to one character (`inline-parser.ts:20`; differential test).
  - *Type-invalid mutants:* 17 in the parser and the collector, the seven guard mutants in `graph-model.ts` (cluster C), and `graph-analysis.ts:73`. Your `tsc` settings reject each of them. They are artefacts of running Stryker without its TypeScript checker. Add the checker (`@stryker-mutator/typescript-checker`, the same version as your Stryker core, with `"checkers": ["typescript"]` and `"tsconfigFile": "tsconfig.json"`). We ran this setup on a copy of the graded commit, over the whole core, and it took about 9 minutes. These 25 mutants become compile errors and leave the survivors. So do two more: `graph-analysis.ts:24` (`[from, from]` → `[]`) and the comparator `() => undefined` in `graph-builder.ts:10`.

    Expect a lower score, not a higher one: the checker also removes about 540 type-invalid mutants that your tests were credited with killing, so 90.5 % becomes 88.4 %. That score is the more honest one. Two survivors, at `block-parser.ts:104` and `:256`, are rejected by your `tsc` only for an unused name (`noUnusedLocals`), which the checker turns off on purpose. They stay, and we classified them above as equivalent.
  - *Not reviewed:* we did not classify the remaining survivors in the scanner and the frontmatter reader (for example, `markdown-scanner.ts:30`, which turns the error code `ENOTDIR` into a reason). Review them when you extend your mutation scope.

Your mutation tool showed you the 24 graph survivors. Ten of them are type-invalid: the guards of cluster C, `graph-analysis.ts:73`, `graph-analysis.ts:24` (`[from, from]` → `[]`) and the comparator `() => undefined` in `graph-builder.ts:10`. Nine are equivalent. We checked both groups by running them or with the TypeScript checker (Appendix D). The other five need a test or a decision: three sort mutants in the graph builder (cluster B) and the two mutants of the `from` check at `graph-analysis.ts:15`. For the equivalent ones, a short note for each group (for example, in the README) that says why the mutants survive would be enough.

The larger issue is the scope. The parser and the collector are about two thirds of the core and hold most of the real gaps above, and your run does not look at them. Our run on the whole core took 6 minutes, so cost is not a reason to leave them out.

## 12. Sabotage Log

Each sabotage is a plausible bug that we injected by hand. We then ran your full suite. The diffs are in Appendix B.

The Category column names the kind of mistake:

- *Spec misreading:* a rule implemented the way someone who misread the specification would implement it.
- *Consistent error:* the same mistake in two places that the tests compare, so that the two places still agree.
- *Swapped variant* or *swapped algorithm:* a different but plausible variant, such as a stack instead of a queue.
- *Data-dependent:* correct except for one kind of data, such as an emoji or a lone carriage return.
- *Bypassed helper* or *bypassed rule:* one caller skips a shared helper or a rule that the other callers apply.
- *Wiring:* a mistake where one component uses the output of another: the wrong field, the wrong offset, or a status that is not checked.
- *State* and *lifecycle:* a stale value left behind after a change, or a wrong order of steps when an operation fails.
- *Classic:* the bug that people who know this kind of code expect to see first. "(classic)" after another category means that the sabotage is also such a bug.

| # | Category | Target (module / behavior) | Result | Caught by |
| :--- | :--- | :--- | :--- | :--- |
| 1 | Spec misreading | Inline parser: backslash escapes honoured inside code spans | CAUGHT | Spec differential ("Code spans"), differential on generated documents |
| 2 | Swapped variant (classic) | Inline parser: code span closed by the first backtick of a longer run | CAUGHT | Spec differential, `markdown-parser.test.ts` |
| 3 | Consistent error | Line cursor: a tab counts as 4 columns in both column functions | CAUGHT | Spec differential ("Tabs") |
| 4 | Data-dependent | Block parser: a lone carriage return is not a line ending | CAUGHT | Parser properties only, on 100 of 100 seeds |
| 5 | Bypassed helper (classic) | Block parser: heading text skips the inline parser, so code spans in headings are not code | CAUGHT | Spec differential ("ATX headings") |
| 6 | Bypassed rule | Collector: escaped brackets act as wiki-link syntax | CAUGHT | `wiki-links.test.ts` |
| 7 | Data-dependent (Unicode) | Collector: offsets counted in code points instead of UTF-16 code units | NOT CAUGHT | — |
| 8 | Spec misreading | Collector: target and heading split at the last `#` instead of the first | NOT CAUGHT | — |
| 9 | Wiring | Frontmatter: after a YAML syntax error the whole file is read as Markdown | NOT CAUGHT | — |
| 10 | Spec misreading | Frontmatter: a list with a non-string item keeps its strings instead of being rejected | CAUGHT | `frontmatter.test.ts` |
| 11 | Spec misreading | Resolver: candidates of all levels merged instead of stopping at the first level with a hit | CAUGHT | `link-resolver.test.ts`, resolver property |
| 12 | Consistent error | Resolver: index keys and lookup keys both lower-cased | CAUGHT | "matches case-sensitively", resolver property |
| 13 | Wiring | Resolver: the path lookup is chosen by a `/` anywhere in the raw link, not in the target | NOT CAUGHT | — |
| 14 | Consistent error | Scanner, resolver and builder: locale-aware order in all three sorts | CAUGHT | Scanner tests, pipeline test |
| 15 | Data-dependent | Scanner: paths below the second folder level lose their parent folders | CAUGHT | Scanner tests |
| 16 | Wiring | Builder: an ambiguous link adds an edge to every candidate | CAUGHT | Builder tests, CLI tests |
| 17 | Classic | Graph model: `getEdges()` returns one entry per supporting link | CAUGHT | Model, builder, metamorphic tests |
| 18 | State | Graph model: removing a note leaves the support counts of its incoming edges | CAUGHT | `graph-model.test.ts` |
| 19 | Swapped algorithm (classic) | Analysis: the breadth-first queue becomes a stack | CAUGHT | Floyd–Warshall oracle (seeded, every run); unseeded metamorphic tests on 68 of 100 seeds, graph properties on 4 of 100 |
| 20 | Classic | Analysis: a finished vertex stays "on the current path", so an acyclic diamond is reported as a cycle | CAUGHT | Unit tests, Kahn oracle, properties |
| 21 | State | Engine: `getNotes()` returns the internal `aliases` and `tags` arrays | CAUGHT | Engine "returns copies" test |
| 22 | Lifecycle | Engine: a failed `build()` first clears the previous graph | CAUGHT | Engine lifecycle test |

Sabotage 19 is worth a look. It turns the breadth-first search into a depth-first search, and your example tests for shortest paths all still passed; only the oracle and the unseeded tests caught it. Without the oracle, the metamorphic tests would behave as a flaky test: about one run in three passes, so a failure could easily be dismissed or retried. The oracle's fixed corpus is the deterministic test for this rule. This is a good illustration of why an independent oracle is worth more than many examples.

**Sabotage 7 (not caught).** The collector iterated over the text by code points (`[...node.value]`) while it still used the index as a UTF-16 offset. After any emoji in a paragraph, every later link gets a `raw` text and span shifted by one code unit per emoji. For the text `\u{1F600} [[Note]]` (an emoji, a space and a link), `raw` became a space followed by `[[Note]` (without the last bracket) instead of `[[Note]]`, and `LinkInfo.text` shows this to the user. A test with an emoji before a link, at the level of `parseNote`, would have caught it. So would your existing property that compares each span with `raw`, once its generator produces emoji (Section 8, PP2).

**Sabotage 8 (not caught).** Splitting at the last `#` changes `[[Note#Part#Sub]]` from the target `Note` to the target `Note#Part`, so the link becomes unresolved. The Obsidian page that your design doc names as the source of the link formats documents such links to subheadings (`[[Note#H1#H2]]`). An edge-case test of the heading format with two `#` signs would have caught it.

**Sabotage 9 (not caught).** Rule 4 of syntax 3.3 says that the metadata of a broken block is ignored and that links in the *main text* are still found. The sabotage also extracted links from inside the broken YAML block. Your AC-02.4 tests use broken blocks without wiki links, so they pass either way. A negative test whose broken block contains a link would have caught it.

**Sabotage 13 (not caught).** With the path lookup chosen by a `/` anywhere in the raw link, a link with the label `either/or` or the heading `A/B` becomes `unresolved`, for example `[[Algorithms#A/B]]`. Syntax 3.4 says that the label does not take part in the choice of the target: "частина Label є лише текстом відображення та не впливає на визначення цільової нотатки" ("the Label part is only display text and does not affect the choice of the target note"). For the heading, it says that the system first extracts the name or the path of the target note ("система виділяє назву або шлях до цільової нотатки") and then looks it up. Your README states the rule in terms of the target too (Section 4, "Decisions to write down"). An edge-case test with a `/` in the label or the heading would have caught it.

For each of these four sabotages, we wrote a check test. It passes on your code and fails on the sabotage, so it shows that the sabotage is detectable. The check tests are in Appendix C.

## 13. Confirmed Bugs

| # | Behavior (input → expected vs actual) | Evidence |
| :--- | :--- | :--- |
| 1 | A list nested 3,000 levels on one line (a `-` and a space, repeated 3,000 times, then `see [[Deep]]`) → expected: the link `[[Deep]]` is extracted (commonmark.js parses the nesting); actual: `RangeError: Maximum call stack size exceeded`. In a folder with this note, `build()` rejects and builds no new graph (the graph of an earlier successful build stays, Section 6); the CLI prints an uncaught stack trace | Hypothesis test H1 (Appendix C); the limit is between 1,000 and 2,000 levels |

Measurements of the nesting depth:

| Nesting depth (one line of `-` markers, each followed by a space) | Synora | commonmark.js 0.31.2 |
| :--- | :--- | :--- |
| 1,000 | parses (13 ms) | parses (18 ms) |
| 2,000 | `RangeError` | parses (30 ms) |
| 32,000 | `RangeError` | parses (4.8 s) |

One note can stop the whole build. A fuzz test whose generator builds Markdown structure (for example, nested lists), as design doc 5.1 plans, would have found it with its first deep input. This is a classic failure mode of tree-building parsers: any recursion whose depth comes from the input.

## 14. Findings in Detail & Feedback

### Findings in detail

- **Bug 1: deep nesting overflows the stack** (Section 13; the fix is in cluster A).
- **The generators' reach and missing seeds.** The Markdown generator never builds links with titles and never reaches its declared size, the wiki-link generator never produces emoji (sabotage 7), and most properties have no fixed seed (Section 8).
- **Edge cases of the link format:** sabotages 8 and 13, and a closing bracket inside a target (Section 10; Section 12).
- **Negative cases of the note syntax:** inputs that a rule must ignore (sabotage 9) and frontmatter edge cases (Section 10; Section 12).
- **Fuzz testing of the resolver,** which design doc 5.1 plans, is missing (Section 8, "Fuzzing").
- **The check of wiki links that design doc 5.2 plans** is missing (Section 8, "Properties we propose").
- **Mutation scope:** your run leaves out the parser, where most real gaps are (Section 11).
- **One owner for note ids and their order** (cluster B), and an order-sensitive comparison in your order property (Section 7, "The comparison layer").
- **One record per vertex, and `tier` inside the union** (cluster C).
- **Types and names that state the invariants:** casts that follow a design assumption, and units, conventions and the borrowed parsing algorithm stated nowhere (Section 5); the API points on ids, positions and the interface (Section 4, "API design").
- **Decisions to write down:** the link-format rules (including a wiki link followed by `(` and character references), the error contract of `build()`, the error of `findShortestPath` for unknown ids, and the Markdown subset (Section 4).

### Further feedback

- **Positive:** the parser is close to CommonMark, and you checked this in the way the design doc promised. You found a real divergence between commonmark.js and the specification (tabs around link destinations), documented it in your tests, and tested both sides of it. The graph algorithms are iterative and checked against three independent oracles. The tests use full expected values and carry the acceptance-criterion numbers. The README is honest about what is not done yet, and every claim we checked in it was accurate.
- **Improvement:** so far, your tests mostly check that the code does what it was written to do. Next, list the inputs that a user can write, and test each of them: the negative-scenario matrix (Section 10) and the generators (Section 8) are the tools for this.

### Planned work: what to test

- **Unicode normalisation (US-12).** `NormalizationTest.txt` 18.0.0 is the right primary oracle; make the comparison with `String.normalize()` version-aware (Section 3). The tables built from the Unicode Character Database files are data and do not count as core. The code that reads them is core, and so are the algorithms of UAX #15. Examples are the canonical ordering of combining marks, and the composition and decomposition of Hangul syllables.

  Add properties that hold for any string, not only for the strings in the test file. NFC and NFD are idempotent: normalising a string twice gives the same result as normalising it once. Also, NFC(NFD(s)) = NFC(s), and the result does not depend on whether the input was first normalised to the other form. These properties are suggestions for code that does not exist yet, so we have not run them. Then test the resolver with names that differ only in their form (AC-12.3 to AC-12.5).
- **Incremental engine (US-11).** Your plan to compare `update()` with a full rebuild after every step is the strongest oracle in the project; keep it. Three additions. (1) Count work, not time, for AC-11.5 and AC-11.8: make the parser and the resolver injectable, count how often each is called, and assert that unchanged files are not parsed again. (2) The generator of change sequences must produce the cases where incremental logic usually fails. Examples are a title or alias change that moves a link to another level of the lookup, a new note that makes a resolved link ambiguous, and the deletion of a note that was the only candidate. Renames as deletion plus addition (AC-11.7) and repeated links belong there too. (3) Run the global consistency check (Section 7) after every step.

### Scope extension: suggestions

The core has 1,665 lines today. The Professor recommends the first three suggestions (marked "recommended"); the other two are further options. You may still take a subset or propose something else, and you agree on the extension with the Professor by updating the design doc.

- **Block quotes and Obsidian callouts in the parser** (recommended). Your Markdown subset is a reasonable decision, and this is its most natural extension. In CommonMark, some constructs outside the subset decide whether the next lines are code. A thematic break (`***` on its own line) or a setext underline (`---` under a line of text) ends a paragraph, and an indented line after it starts an indented code block. A block quote (lines that start with `>`) can contain fenced or indented code. Obsidian uses block quotes for callouts: highlighted boxes that start with a line such as `> [!note]`. Today your parser reads all of these as ordinary paragraph text, as your subset says, so a wiki link inside such code is extracted and becomes an edge.

  In the Input column of the table below, a comma separates the lines of the note, and `····` stands for four spaces at the start of a line:

  | Input | Synora | commonmark.js 0.31.2 |
  | :--- | :--- | :--- |
  | `Text`, blank line, `***`, `····[[InCode]]` | extracts `[[InCode]]` | code block `[[InCode]]` |
  | `Title`, `---`, `····[[InCode]]` | extracts `[[InCode]]` | code block `[[InCode]]` |
  | `> [!note]`, `> ~~~`, `> [[InCode]]`, `> ~~~` | extracts `[[InCode]]` | code block `[[InCode]]` |
  | `>·····[[InCode]]` (`>` and five spaces) | extracts `[[InCode]]` | code block `[[InCode]]` |

  With backtick fences instead of tildes, the link in the same callout is not extracted, but only because the inline parser reads the two fences as one code span. We measured the effect with a differential test of the wiki links. It compares the links that Synora extracts with the links in the text outside code in the commonmark.js tree. We generated 40,000 documents that may contain constructs outside the subset (two seeds of 20,000) and compared 39,393 of them. Of these, 3,572 (about 9 %) gave different links. Most differences come from HTML blocks (the next suggestion), then from block quotes, thematic breaks and link reference definitions.

  The extension: parse block quotes as a container block, with their own rules for continuation lines. CommonMark also has lazy continuation lines: lines that continue a paragraph inside the quote without the `>` marker. Recognise thematic breaks and setext underlines as paragraph ends. Callouts (`> [!note]`) as real nodes of the tree would also matter for Obsidian notes.

  **Prior work in the collector.** The wiki-link collector (`src/knowledge/wiki-links.ts:67-108`) chooses what to do by node type, with a `switch` that has no default branch and a chain of `if` statements. So it skips a new node type, such as a block quote, without any error, and `tsc` does not report it. Whoever adds block quotes must first make the collector handle every node type explicitly, so that the compiler rejects a node type that the collector does not handle. We checked this on a copy of your commit. We gave both walks of the collector a `default` branch that assigns the node to a variable of type `never`. Adding a block-quote node and an emphasis node to the tree types then made `tsc` report both places in the collector; today it reports only two test helpers.

  **Cost:** about 250 to 400 lines in the block parser and the collector.

  **Tests:** the official spec sections "Block quotes", "Thematic breaks" and "Setext headings" in your existing differential test. Also the differential test of wiki links described above, with these constructs in the generator. Keep an explicit list of accepted differences, with a reason for each (for example, "HTML comments: not in the MVP"). Any difference that is not on the list should fail the test, so that new differences are found instead of being filtered out.

- **HTML blocks and raw inline HTML** (recommended). Implement the seven start conditions of CommonMark HTML blocks and inline raw HTML, so that HTML comments and `<pre>` blocks hide their contents from the link search. This closes the known limitation in your README.

  **Cost:** about 200 to 300 lines.

  **Tests:** the spec sections "HTML blocks" and "Raw HTML" in the differential, plus link-level cases such as `<!-- [[x]] -->`.

- **Note renaming with link rewriting** (recommended; a nice-to-have in your design doc). Rename a note and rewrite every wiki link that resolves to it, keeping the label and heading, using the link positions. This needs the resolver to work in reverse ("which links resolve to this note?") and a text edit that changes nothing outside the rewritten links.

  **Cost:** about 250 to 400 lines.

  **Tests:** properties over generated folders of notes. After a rename, every link that resolved to the old note resolves to the new one, all other resolutions are unchanged, and the files are byte-for-byte unchanged outside the rewritten links. Also compare the result with a full rebuild of the renamed folder.

- **Strongly connected components and all elementary cycles.** Extend US-10 from "one cycle" to the groups of mutually reachable notes (Tarjan's algorithm, iterative) and, optionally, the list of all elementary cycles (Johnson's algorithm). An elementary cycle visits each note at most once.

  **Cost:** about 150 to 250 lines.

  **Tests:** an oracle from the transitive closure that you already compute with Floyd–Warshall: two notes are in the same component exactly when each reaches the other. Johnson's output compared with brute-force enumeration on small graphs.

- **PageRank** (a nice-to-have in your design doc). Compute PageRank by the power method: repeat one update of all ranks until the ranks change by less than a tolerance. The update uses a damping factor (the probability that a reader follows a link instead of jumping to a random note) and needs a rule for notes without outgoing links.

  **Cost:** about 100 to 150 lines.

  **Tests:** an independent oracle that solves the PageRank linear system directly on small graphs, plus properties: the ranks sum to 1, and renaming notes does not change them.

Each of these extensions also tests the architecture of your code and tests. The existing code may make an extension hard to add. Examples are the block parser's builder types, and the resolver's indexes that work in one direction only. In that case, refactor the code instead of forcing the extension into it.

## 15. Top priorities before the final

1. **Finish US-11 and US-12 with the testing approach you designed, and agree on a scope extension.** Use the oracles from design doc 5.2 and the additions in Section 14 ("Planned work: what to test"). Choose from the three recommended extensions in Section 14 (block quotes and callouts, HTML blocks, note renaming), or propose your own, and agree on it with the Professor in the design doc.
2. **Write down the open decisions** (Section 4, "Decisions to write down" and "API design"). They are the link-format rules for whitespace, names with `/`, a wiki link followed by `(`, and character references, the error contract of `build()`, the error for unknown ids, and what Synora does with constructs outside the Markdown subset. Make the README, the code and the tests agree with the design doc, and test each rule, including the inputs that it must ignore.
3. **Make the tests reach the inputs that matter** (Sections 8 and 10). Add the wiki-link check that design doc 5.2 plans and the resolver fuzz testing that design doc 5.1 plans. Add the missing kinds of input to the generators, set their size on purpose, and add fixed seeds, deep and long inputs (Bug 1), and one test per missing cell of the negative-scenario matrix (Section 10).
4. **Extend mutation testing to the whole core and enable the TypeScript checker** (Section 11). Then review the parser's survivors with the groups of causes in Section 11 in mind.
5. **Give each rule and each invariant one owner** (clusters B and C). Let one module own note ids and their order, and keep one record per vertex in the graph model. Add the global consistency check before the incremental engine starts to update these structures in place.

## Appendix A: Core Classification

Code lines from `cloc` (code only).

| File | Lines | Core? | Reason |
| :--- | ---: | :--- | :--- |
| `src/markdown/block-parser.ts` | 534 | yes | CommonMark block structure: continuation of containers, list item indentation and padding, fenced and indented code, ATX headings |
| `src/markdown/inline-parser.ts` | 310 | yes | Code spans, inline links with destinations and titles (bracket stack), backslash escapes, mapping to source positions |
| `src/markdown/line-cursor.ts` | 94 | yes | Column arithmetic with tab stops and partly consumed tabs |
| `src/markdown/ast.ts` | 64 | yes | The tree types that the parser builds |
| `src/markdown/markdown-parser.ts` | 5 | yes | Entry point of the parser |
| `src/knowledge/wiki-links.ts` | 136 | yes | Link extraction from text outside code; splitting into target, heading and label with escapes; positions |
| `src/knowledge/frontmatter.ts` | 140 | yes | Frontmatter detection, YAML 1.2 parsing through the `yaml` library, field rules of syntax 3.3, diagnostics with positions |
| `src/knowledge/knowledge-parser.ts` | 19 | yes | Combines the parts into the note model; default title |
| `src/knowledge/types.ts` | 24 | yes | Note model and diagnostics built by this component |
| `src/resolver/link-resolver.ts` | 80 | yes | Lookup by path for targets with `/`, otherwise by file name, title and alias, with an index per level and ambiguity |
| `src/resolver/key-normalizer.ts` | 2 | yes | Placeholder for the planned NFC normalisation |
| `src/graph/graph-model.ts` | 111 | yes | Directed graph with support counts and both adjacency directions |
| `src/graph/graph-analysis.ts` | 125 | yes | Breadth-first shortest path, weak components, iterative cycle search with path recovery |
| `src/graph/graph-builder.ts` | 21 | yes | Vertices per note, edges per resolved link |
| `src/scanner/markdown-scanner.ts` | 67 | not clear-cut | Recursive folder walk, order, byte order mark, error classification; little algorithm, but an MVP component |
| `src/graph/errors.ts` | 17 | no | Exception classes |
| `src/engine/synora-engine.ts` | 104 | no (for now) | API class that only connects the pipeline stages; the incremental engine will be core |
| `src/types/api.ts`, `src/types/index.ts`, `src/index.ts` | 76 | no | Public types and exports |
| `src/cli.ts`, `src/cli/cli.ts`, `src/cli/visualize.ts` | 312 | no | CLI and Electron launcher |
| `tools/graph-viewer` (without tests) | 536 | no | User interface |

Core: 1,665 lines (1,732 with the scanner).

## Appendix B: Sabotage Diffs

Each diff applies to the graded commit with `git apply`.

### Sabotage 1: escapes inside code spans

```diff
--- a/src/markdown/inline-parser.ts
+++ b/src/markdown/inline-parser.ts
@@ -153,6 +153,10 @@
     const contentStart = this.position + openingLength;
     let search = contentStart;
     while (search < value.length) {
+      if (value[search] === '\\') {
+        search += 2;
+        continue;
+      }
       if (value[search] !== '`') {
         search += 1;
         continue;
```

### Sabotage 2: code span closed by part of a longer run

```diff
--- a/src/markdown/inline-parser.ts
+++ b/src/markdown/inline-parser.ts
@@ -151,24 +151,16 @@
     const value = this.text.value;
     const openingLength = this.runLength(this.position);
     const contentStart = this.position + openingLength;
-    let search = contentStart;
-    while (search < value.length) {
-      if (value[search] !== '`') {
-        search += 1;
-        continue;
-      }
-      const closingLength = this.runLength(search);
-      if (closingLength === openingLength) {
-        this.flushText(this.position);
-        this.nodes.push({
-          type: 'inlineCode',
-          value: codeSpanContent(value.slice(contentStart, search)),
-          span: this.text.span(this.position, search + closingLength),
-        });
-        this.continueAfter(search + closingLength);
-        return;
-      }
-      search += closingLength;
+    const search = value.indexOf('`'.repeat(openingLength), contentStart);
+    if (search !== -1) {
+      this.flushText(this.position);
+      this.nodes.push({
+        type: 'inlineCode',
+        value: codeSpanContent(value.slice(contentStart, search)),
+        span: this.text.span(this.position, search + openingLength),
+      });
+      this.continueAfter(search + openingLength);
+      return;
     }
     this.position = contentStart;
   }
```

### Sabotage 3: a tab counts as four columns

```diff
--- a/src/markdown/line-cursor.ts
+++ b/src/markdown/line-cursor.ts
@@ -47,7 +47,7 @@
       if (char === ' ') {
         column += 1;
       } else if (char === '\t') {
-        column += TAB_STOP - (column % TAB_STOP);
+        column += TAB_STOP;
       } else {
         break;
       }
@@ -73,7 +73,7 @@
       char = this.charAt(this.offset)
     ) {
       if (char === '\t') {
-        const columnsToTab = TAB_STOP - (this.column % TAB_STOP);
+        const columnsToTab = TAB_STOP;
         if (countColumns) {
           this.partiallyConsumedTab = columnsToTab > remaining;
           const advance = Math.min(columnsToTab, remaining);
```

### Sabotage 4: a lone CR is not a line ending

```diff
--- a/src/markdown/block-parser.ts
+++ b/src/markdown/block-parser.ts
@@ -82,7 +82,7 @@
 const CLOSING_FENCE = /^(?:`{3,}|~{3,})(?=[ \t]*$)/;
 const BULLET_MARKER = /^[*+-]/;
 const ORDERED_MARKER = /^(\d{1,9})([.)])/;
-const LINE_ENDING = /\r\n|\n|\r/g;
+const LINE_ENDING = /\r?\n/g;
 
 function isContainer(block: Builder): block is ContainerBuilder {
   return block.kind === 'document' || block.kind === 'list' || block.kind === 'item';
```

### Sabotage 5: heading text skips the inline parser

```diff
--- a/src/markdown/block-parser.ts
+++ b/src/markdown/block-parser.ts
@@ -527,7 +527,11 @@
           type: 'heading',
           level: block.level,
           span: spanOf(block),
-          children: parseInlines(this.source, block.segments),
+          children: block.segments.map((segment) => ({
+            type: 'text' as const,
+            value: this.source.slice(segment.start, segment.end),
+            span: { start: segment.start, end: segment.end },
+          })),
         };
       case 'fencedCode':
         return {
```

### Sabotage 6: escaped brackets act as link syntax

```diff
--- a/src/knowledge/wiki-links.ts
+++ b/src/knowledge/wiki-links.ts
@@ -84,7 +84,7 @@
   private visitInlines(nodes: readonly InlineNode[]): void {
     let run: RunCharacter[] = [];
     for (const node of nodes) {
-      if (node.type === 'text') {
+      if (node.type === 'text' || node.type === 'escape') {
         for (let index = 0; index < node.value.length; index++) {
           run.push({
             char: node.value[index] as string,
@@ -94,10 +94,6 @@
         }
         continue;
       }
-      if (node.type === 'escape') {
-        run.push({ char: node.value, offset: node.span.start + 1, escaped: true });
-        continue;
-      }
       this.collectFromRun(run);
       run = [];
       if (node.type === 'link') {
```

### Sabotage 7: offsets in code points (not caught)

```diff
--- a/src/knowledge/wiki-links.ts
+++ b/src/knowledge/wiki-links.ts
@@ -85,13 +85,9 @@
     let run: RunCharacter[] = [];
     for (const node of nodes) {
       if (node.type === 'text') {
-        for (let index = 0; index < node.value.length; index++) {
-          run.push({
-            char: node.value[index] as string,
-            offset: node.span.start + index,
-            escaped: false,
-          });
-        }
+        [...node.value].forEach((char, index) => {
+          run.push({ char, offset: node.span.start + index, escaped: false });
+        });
         continue;
       }
       if (node.type === 'escape') {
```

### Sabotage 8: heading split at the last `#` (not caught)

```diff
--- a/src/knowledge/wiki-links.ts
+++ b/src/knowledge/wiki-links.ts
@@ -38,7 +38,14 @@ function linkParts(inner: readonly RunCharacter[]): LinkParts | null {
     return null;
   }
   const [reference, label] = splitAt(inner, '|');
-  const [target, heading] = splitAt(reference, '#');
+  let lastHash = -1;
+  reference.forEach((character, index) => {
+    if (character.char === '#' && !character.escaped) lastHash = index;
+  });
+  const [target, heading] =
+    lastHash === -1
+      ? [[...reference], null]
+      : [reference.slice(0, lastHash), reference.slice(lastHash + 1)];
   if (target.length === 0) {
     return null;
   }
```

### Sabotage 9: a broken YAML block is read as Markdown (not caught)

```diff
--- a/src/knowledge/frontmatter.ts
+++ b/src/knowledge/frontmatter.ts
@@ -146,5 +146,6 @@
   }
   const diagnostics: Diagnostic[] = [];
   const metadata = readYaml(content, block, diagnostics);
-  return { metadata, bodyStart: block.bodyStart, diagnostics };
+  const failed = diagnostics.some((diagnostic) => diagnostic.kind === 'yaml-syntax-error');
+  return { metadata, bodyStart: failed ? 0 : block.bodyStart, diagnostics };
 }
```

### Sabotage 10: a mixed list keeps its strings

```diff
--- a/src/knowledge/frontmatter.ts
+++ b/src/knowledge/frontmatter.ts
@@ -42,9 +42,7 @@
 }
 
 function stringList(value: unknown): string[] | undefined {
-  return Array.isArray(value) && value.every((item) => typeof item === 'string')
-    ? value
-    : undefined;
+  return Array.isArray(value) ? value.filter((item) => typeof item === 'string') : undefined;
 }
 
 function valueSpan(document: Document, field: MetadataField, yamlStart: number): SourceSpan {
```

### Sabotage 11: candidates of all levels merged

```diff
--- a/src/resolver/link-resolver.ts
+++ b/src/resolver/link-resolver.ts
@@ -57,11 +57,15 @@
     const key = this.normalizeKey(occurrence.target);
     const tiers: readonly LookupTier[] = occurrence.target.includes('/') ? ['path'] : NAME_TIERS;
     const base = { text: occurrence.raw, source: occurrence.source };
-    for (const tier of tiers) {
-      const candidates = this.indexes[tier].get(key);
-      if (candidates === undefined) {
-        continue;
+    const candidates = new Set<NoteId>();
+    let tier: LookupTier | null = null;
+    for (const each of tiers) {
+      for (const id of this.indexes[each].get(key) ?? []) {
+        candidates.add(id);
+        tier ??= each;
       }
+    }
+    if (tier !== null) {
       const sorted = [...candidates].sort(byCodeUnits);
       const link: LinkInfo =
         sorted.length === 1
```

### Sabotage 12: keys lower-cased on both sides

```diff
--- a/src/resolver/key-normalizer.ts
+++ b/src/resolver/key-normalizer.ts
@@ -1,3 +1,3 @@
 export type KeyNormalizer = (key: string) => string;
 
-export const exactKey: KeyNormalizer = (key) => key;
+export const exactKey: KeyNormalizer = (key) => key.toLowerCase();
```

### Sabotage 13: path lookup chosen by the raw link (not caught)

```diff
--- a/src/resolver/link-resolver.ts
+++ b/src/resolver/link-resolver.ts
@@ -55,7 +55,7 @@ export class LinkResolver {
 
   resolve(occurrence: WikiLinkOccurrence): LinkResolution {
     const key = this.normalizeKey(occurrence.target);
-    const tiers: readonly LookupTier[] = occurrence.target.includes('/') ? ['path'] : NAME_TIERS;
+    const tiers: readonly LookupTier[] = occurrence.raw.includes('/') ? ['path'] : NAME_TIERS;
     const base = { text: occurrence.raw, source: occurrence.source };
     for (const tier of tiers) {
       const candidates = this.indexes[tier].get(key);
```

### Sabotage 14: locale-aware order in three places

```diff
--- a/src/graph/graph-builder.ts
+++ b/src/graph/graph-builder.ts
@@ -7,9 +7,7 @@ export function buildGraph(
   resolutions: readonly LinkResolution[],
 ): GraphModel<KnowledgeNote> {
   const graph = new GraphModel<KnowledgeNote>();
-  const ordered = [...notes].sort((a, b) =>
-    a.relativePath < b.relativePath ? -1 : a.relativePath > b.relativePath ? 1 : 0,
-  );
+  const ordered = [...notes].sort((a, b) => a.relativePath.localeCompare(b.relativePath));
   for (const note of ordered) {
     graph.addNote(note.relativePath, note);
   }
--- a/src/resolver/link-resolver.ts
+++ b/src/resolver/link-resolver.ts
@@ -15,7 +15,7 @@ const MARKDOWN_EXTENSION = /\.md$/;
 const NAME_TIERS = ['fileName', 'title', 'alias'] as const;
 
 function byCodeUnits(a: string, b: string): number {
-  return a < b ? -1 : a > b ? 1 : 0;
+  return a.localeCompare(b);
 }
 
 export class LinkResolver {
--- a/src/scanner/markdown-scanner.ts
+++ b/src/scanner/markdown-scanner.ts
@@ -70,7 +70,5 @@ export async function scanMarkdownFiles(root: string): Promise<ScannedFile[]> {
   }
   const files: ScannedFile[] = [];
   await collect(root, '', files);
-  return files.sort((a, b) =>
-    a.relativePath < b.relativePath ? -1 : a.relativePath > b.relativePath ? 1 : 0,
-  );
+  return files.sort((a, b) => a.relativePath.localeCompare(b.relativePath));
 }
```

### Sabotage 15: nested folders lose their parents

```diff
--- a/src/scanner/markdown-scanner.ts
+++ b/src/scanner/markdown-scanner.ts
@@ -50,7 +50,7 @@
     const relativePath =
       relativeDirectory === '' ? entry.name : `${relativeDirectory}/${entry.name}`;
     if (entry.isDirectory()) {
-      await collect(root, relativePath, files);
+      await collect(join(root, relativeDirectory), entry.name, files);
     } else if (entry.isFile() && entry.name.endsWith(MARKDOWN_EXTENSION)) {
       const path = join(root, relativePath);
       const content = await attempt(path, () => readFile(path, 'utf8'));
```

### Sabotage 16: ambiguous links add edges

```diff
--- a/src/graph/graph-builder.ts
+++ b/src/graph/graph-builder.ts
@@ -16,6 +16,10 @@
   for (const { link } of resolutions) {
     if (link.status === 'resolved') {
       graph.addEdge(link.source, link.target);
+    } else if (link.status === 'ambiguous') {
+      for (const candidate of link.candidates) {
+        graph.addEdge(link.source, candidate);
+      }
     }
   }
   return graph;
```

### Sabotage 17: one edge entry per supporting link

```diff
--- a/src/graph/graph-model.ts
+++ b/src/graph/graph-model.ts
@@ -99,7 +99,9 @@
     const edges: GraphEdge[] = [];
     for (const [from, targets] of this.outgoing) {
       for (const to of targets) {
-        edges.push({ from, to });
+        for (let copy = this.getEdgeSupport(from, to); copy > 0; copy--) {
+          edges.push({ from, to });
+        }
       }
     }
     return edges;
```

### Sabotage 18: stale support counts after removing a note

```diff
--- a/src/graph/graph-model.ts
+++ b/src/graph/graph-model.ts
@@ -42,7 +42,6 @@ export class GraphModel<TNote> {
     }
     for (const source of sources) {
       this.outgoing.get(source)?.delete(id);
-      this.edgeSupport.delete(edgeKey(source, id));
     }
     this.outgoing.delete(id);
     this.incoming.delete(id);
```

### Sabotage 19: breadth-first queue becomes a stack

```diff
--- a/src/graph/graph-analysis.ts
+++ b/src/graph/graph-analysis.ts
@@ -23,8 +23,8 @@
     }
     const previous = new Map<NoteId, NoteId>([[from, from]]);
     const queue: NoteId[] = [from];
-    for (let head = 0; head < queue.length; head++) {
-      const current = queue[head] as NoteId;
+    while (queue.length > 0) {
+      const current = queue.pop() as NoteId;
       for (const target of this.graph.getOutgoing(current)) {
         if (previous.has(target)) {
           continue;
```

### Sabotage 20: a finished vertex stays on the path

```diff
--- a/src/graph/graph-analysis.ts
+++ b/src/graph/graph-analysis.ts
@@ -104,7 +104,6 @@
       const target = frame.targets[frame.next++];
       if (target === undefined) {
         finished.add(frame.id);
-        positionOnPath.delete(frame.id);
         path.pop();
         stack.pop();
       } else {
```

### Sabotage 21: internal arrays returned

```diff
--- a/src/engine/synora-engine.ts
+++ b/src/engine/synora-engine.ts
@@ -68,8 +68,8 @@
       path: note.relativePath,
       fileName: note.fileName,
       title: note.title,
-      aliases: [...note.aliases],
-      tags: [...note.tags],
+      aliases: note.aliases,
+      tags: note.tags,
     }));
   }
 
```

### Sabotage 22: a failed build clears the previous graph

```diff
--- a/src/engine/synora-engine.ts
+++ b/src/engine/synora-engine.ts
@@ -49,6 +49,7 @@
   private state: EngineState = createState([]);
 
   async build(directory: string): Promise<void> {
+    this.state = createState([]);
     const files = await scanMarkdownFiles(directory);
     this.state = createState(files.map(parseNote));
   }
```

## Appendix C: Hypothesis and Check Tests

These tests use your own helpers and were added next to related tests in the same files. The hypothesis test H1 fails on the graded commit because of Bug 1. Each check test passes on the graded commit and fails on the sabotage named in it.

In `tests/knowledge/wiki-links.test.ts` (helpers `links` and `expected` from that file):

```ts
  it('[grading H1] extracts a link from a list item nested 3,000 levels deep instead of overflowing the stack', () => {
    const content = `${'- '.repeat(3000)}see [[Deep]]\n`;

    expect(links(content)).toEqual([expected(content, '[[Deep]]', { target: 'Deep' })]);
  });

  it('[grading check 07] gives raw text and span in UTF-16 code units after an emoji (two code units)', () => {
    const content = '\u{1F600} [[Note]]';

    expect(links(content)).toEqual([expected(content, '[[Note]]', { target: 'Note' })]);
  });

  it('[grading check 08] splits the heading at the first # and keeps later # signs in the heading', () => {
    const content = '[[Note#Part#Sub]]';

    expect(links(content)).toEqual([
      expected(content, '[[Note#Part#Sub]]', { target: 'Note', heading: 'Part#Sub' }),
    ]);
  });
```

On the graded commit, H1 fails with:

```text
RangeError: Maximum call stack size exceeded
```

In `tests/knowledge/frontmatter.test.ts` (helpers `note` and `link` from that file):

```ts
  it('[grading check 09] does not extract links from a frontmatter block with a YAML syntax error', () => {
    const content = '---\ntitle: [unclosed\nsee: "[[InYaml]]"\n---\nBody [[Kept]]\n';

    expect(note(content).wikiLinks).toEqual([link(content, '[[Kept]]', 'Kept')]);
  });
```

In `tests/resolver/link-resolver.test.ts` (helpers `note` and `resolved` from `tests/resolver/fixtures.ts`):

```ts
  it('[grading check 13] resolves by name when only the label or the heading contains "/"', () => {
    const index = note('Index.md', {
      links: [
        { target: 'Algorithms', label: 'either/or' },
        { target: 'Algorithms', heading: 'A/B' },
      ],
    });
    const algorithms = note('CS/Algorithms.md');
    const resolver = new LinkResolver([index, algorithms]);

    expect(index.wikiLinks.map((occurrence) => resolver.resolve(occurrence))).toEqual(
      index.wikiLinks.map((occurrence) => resolved(occurrence, 'CS/Algorithms.md', 'fileName')),
    );
  });
```

## Appendix D: Mutants Behind the Findings

Surviving mutants from our run over the whole core that are real gaps. The column "Six tokens" shows whether your differential test on generated documents, with the six extra tokens of Section 8, fails on the mutant. "Not checked" means that we did not run the extended test against that mutant. "—" means that this test cannot reach the file, because it calls only the Markdown parser.

| File:line | Original | Mutant | Six tokens |
| :--- | :--- | :--- | :--- |
| `block-parser.ts:82` | `` /^(?:`{3,}|~{3,})(?=[ \t]*$)/ `` | the same without `^` | caught in some runs, with or without them |
| `block-parser.ts:246` | `cursor.advanceOffset(1, true)` | `cursor.advanceOffset(1, false)` | not checked |
| `block-parser.ts:503` | `block.lines.at(-1)?.text.trim() === ''` | `block.lines.at(-1)?.text === ''` | not checked |
| `inline-parser.ts:279` | `position === from || depth !== 0` | `false`, and three variants | not checked |
| `inline-parser.ts:289` | `opening !== '"' && opening !== "'" && opening !== '('` | `false` | fails in each of our runs (15 of 15) |
| `inline-parser.ts:294` | `char === '\\' && isAsciiPunctuation(value[position + 1])` | `false` | fails in each of our runs (15 of 15) |
| `inline-parser.ts:298` | `opening === '(' && char === '('` | `true && char === '('` | fails in each of our runs (15 of 15) |
| `frontmatter.ts:18` | `/^---[ \t]*$/` | without `^`; without `$`; `[^ \t]*` | — |
| `frontmatter.ts:118` | `typeof value !== 'object'` | `false` | — |
| `wiki-links.ts:35` | `character.char === ']'` | `false` | — |
| `knowledge-parser.ts:7`, `link-resolver.ts:14` | `/\.md$/` | `/\.md/` | — |
| `graph-builder.ts:10-11` | `[...notes].sort((a, b) => …)` | no sort; first condition `false`; `-1` → `+1` | — |

Example for `block-parser.ts:82`. In CommonMark, a closing fence cannot have text after it. So the line `` ``` js``` `` is content of the code block, and the whole note below is code, with no links. With the mutant, that line closes the block, and `[[B]]` is extracted:

`````markdown
```
[[A]]
``` js```
[[B]]
```
`````

The 24 graph survivors of your own configuration fall into these groups (Section 11). We checked each group by running its mutants (an order probe, a battery of 3,000 random graphs) or with your `tsc` settings:

- type-invalid: the guards against states the program never builds, `graph-model.ts:36, 40, 44, 85, 86` (seven mutants) and `graph-analysis.ts:73`, and also `graph-analysis.ts:24` (`[from, from]` → `[]`) and the comparator `() => undefined` at `graph-builder.ts:10`;
- equivalent, because the same order is established several times: five of the nine sort mutants at `graph-builder.ts:10-11` (all five are comparator mutants at line 11). Three others are real gaps of the comparison (table above), and the ninth is type-invalid;
- equivalent, because they change only the amount of work: the four mutants at `graph-analysis.ts:24, 81, 93`. They change the first entry of the map of predecessors, the step that skips roots that are already finished, and the first value of the path array;
- real gap that needs a decision first: the two mutants of the check `hasNote(from)` at `graph-analysis.ts:15`. When both ids are unknown, `UnknownNoteError` then names the second id instead of the first.
