# Grading Notes - synora

**Grade:** 100/100

**Graded commit:** `7803a767b1574f62edf58251127b7dedfcc7f3ac` ("Merge pull request #7 from AnnKuts/chore/release-workflow") of 2026-12-14

**Previous report:** early final feedback of 2026-12-08, graded commit `b896c31`

*A Ukrainian translation, made by a large language model (LLM), is attached (`GRADING_NOTES.uk.pdf`); this English version is the primary one.*

**How to read this report.**

- **Section N** is a section of this report; **design doc 4.2** is a section of your design document, version 0.6, in `docs/design/*.md` at the graded commit.
- **The early final report** is our report on `b896c31`; **part N** is its section N, and the numbers of its bugs and sabotages continue here. Its **clusters** are design causes that several findings share, its **action items** (1 to 5) are the tasks of its part 17, and its **mutant classes** are groups of surviving mutants.
- **New since the early final / present at the early final:** the label of a bug. We ran its hypothesis test on `b896c31` twice. A bug that the test shows there is *present at the early final*; any other is *new since the early final*.
- **Sabotage:** a bug we put into a copy of your code on purpose, to see whether your tests catch it (Appendix B). Its **check test** passes on your code and fails on the sabotage. A **hypothesis test** (H3b, H9, H10, …; H3b continues the test H3 of early Bug 3) is a test we wrote for a bug we suspected; it fails on the graded commit (Appendix C; this is not the Hypothesis library).
- **Throwaway change, tried:** a small change on a copy of your code that tests a recommendation; it is not a fix to copy. It keeps `tsc`, the format check and all 1,205 existing tests passing, and passes the hypothesis test of its bug. Advice that we did not try is marked *not tried*.
- **Vault:** the folder of notes that you pass to `build()`.
- **Hub:** a note that links two ways with very many other notes.
- **Error code:** `ENOENT`, `ENAMETOOLONG` (a name over 255 bytes) and `EIO` are error codes of the operating system.
- **Work count:** a test that counts the steps that the code does (for example, the calls of a spy on `indexOf`) instead of measuring time.
- **EXT-04, EXT-05, EXT-06:** the extensions of design doc 2.3 (cycles, PageRank, tag relations); `EXT-04.3` is the third requirement of EXT-04 in `requirements.md`. EXT is the prefix of the extension requirements.

This report does not repeat the early final report: an item that did not change has one row in Section 2.

## 1. Summary

**Grade and reason.** **100/100.** Gaps in the testing cost no points in this report. The rest of the report is feedback.

**Strengths.**

- **The fixes remove the causes (Section 3).** The three entry points agree on every hostile name that we tried. On ordinary input we found no wrong answer; every bug needs an unusual condition, for example a hub of 125,000 or more neighbours.
- **Independent oracles for the new code.** Your own oracle tests compare each new analysis with an independent computation of the expected result (for example Floyd–Warshall for components) on generated graphs and vaults of up to 8 notes. We also compared the analyses with computations of our own on 66,066 graphs (components and cycles), 5,000 graphs (PageRank) and 20,000 vaults (tag relations), and found no difference.

**Weaknesses.** Each theme below says what you test, the gap, what we found, the test that would have found it, and why it costs nothing.

### Failing file system calls in the rename (Bug 3; sabotage 63) (no deduction)

**What you test.** The rollback tests inject failures of `writeFile` and `readFile` (`tests/engine/note-rename.rollback.test.ts:17-33`) and use a read-only link source. The test of the name limit sends file names of 300 bytes (`tests/engine/note-rename.integration.test.ts:308`).

**The gap.** Your tests never make `mkdir`, `unlink`, `rmdir` or `chmod` fail. They never use a middle folder name that is too long (design doc 4.7 requires rejection before any write).

**What we found.** Bug 3's remaining case and sabotage 63.

**Correct testing.** Rename a note to a destination with a middle folder name of 256 bytes under missing parents, and compare the folder tree before and after the call. Also make each file system call of `renameNote` fail in turn, with a mocked `mkdir` that creates its folders before it throws.

**Our earlier report.** Part 1 of our early final advised "destinations that a file system cannot hold". Part 6 (cluster D) printed a design in which the apply step "records each path just before it writes it". Part 9 listed "fault injection (none planned)" among the points with nothing to report, and did not ask for it. Your test of the name limit uses a long file name, not a long folder name, and `RenameJournal.createFolders` records its undo steps after `mkdir -p` has returned (`src/engine/synora-engine.ts:104-116`), so one `mkdir -p` that creates two folders and then fails leaves both. Our advice mentioned the class and not the middle folder; our design sentence speaks of one path at a time. The gap is shared.

**Why no deduction.** Code outside the core. `RenameJournal` is in `src/engine/synora-engine.ts`, which Appendix A does not count as core.

### File system errors that are reported wrongly (Bugs 11–13) (no deduction)

**What you test.** Every refusal of `renameNote` has a test of its reason, `details` and unchanged state, except `unrepresentable`. Only the planner tests reach that reason (`tests/rename/note-rename.planner.test.ts:118,140`), and the property test at `tests/engine/note-rename.property.test.ts:260` expects that it never occurs.

**The gap.** Your tests never make one of three calls fail and check the reason and the path that the error gives (README lines 234, 247 and 296). The calls are the `lstat` of a file in a folder that becomes unreadable, the read of a link source in the final `update()`, and the read of a file whose name is not valid UTF-8.

**What we found.** Bugs 11, 12 and 13.

**Correct testing.** Test a folder that becomes unreadable between two calls, a failed second read of a link source and a file name with a byte `0xFF`, each with a check of the reason and the path.

**Why no deduction.** Code outside the core. The scanner (`src/scanner/markdown-scanner.ts`) and the engine class are not counted as core in Appendix A.

### A hub with very many neighbours is not tested (Bug 10) (no deduction)

**What you test.** A chain and a ring of 20,000 notes (`tests/graph/cycle-analysis.test.ts:47`), a complete graph on 12 notes (`:110`) and oracle tests on graphs of at most 8 notes.

**The gap.** Your tests of the cycle search never use a note with more than 11 neighbours.

**What we found.** Bug 10.

**Correct testing.** Test a hub of 125,000 or more neighbours, with the first two cycles requested.

**Why no deduction.** The documents do not promise this configuration. EXT-04.3 mentions long chains, and the failing size is a hub of 125,000 neighbours.

**The other bugs (no deduction).** We found 6 open bugs (Section 5): Bugs 9 to 13 and the remaining case of Bug 3. Bugs 3 and 10 to 13 are in the themes above. The other one costs nothing, for this reason:

- Bug 9 comes from the queue that our early final proposed, and our advice did not say that `update()` must copy its argument first (Section 3).

**The detailed report follows.** Your grade and the reasons for it are all in Section 1 above. The rest of this report explains the problems that we found, one by one, so that you can understand and fix them; it does not change the grade or add to the reasons for it. You can stop reading here.

## 2. Since the Previous Report

**How the final was graded.** We reran your suite, coverage and mutation testing on the files of your `stryker.config.json`, and every earlier finding and sabotage. Then we searched for new bugs with fresh sabotages and comparisons with independent computations and with commonmark.js (the reference of your Markdown parser), concentrating on the code that you changed. Every bug that we found is reported, labelled present at the early final or new since.

**The scope we graded.** The claimed scope is design doc version 0.6 at the graded commit, including its testing strategy (5.1 to 5.4), plus the extensions built after the early final (design doc 1.3, 2.3, 4.4, 4.7, 4.8):

- **EXT-04:** `getStronglyConnectedComponents()` and `iterateElementaryCycles()` (the second one lists cycles lazily), without call stack overflow on long chains (EXT-04.3).
- **EXT-05:** `getPageRank()` with damping, a tolerance and an iteration limit.
- **EXT-06:** relations between notes that share tags, with a minimum number of shared tags and an incremental update.
- **The rename rollback:** a failed write or a failed update after the writes is undone (the undo itself can fail), including the permission bits and the folders that the call created.
- **The desktop viewer** (`synora open`) is an aid outside the core (design doc 1.3), not a scope extension of the engine.

You did not narrow any goal of the design doc of the early final (version 0.4): we compared every normalised line of `docs/design/*.md` at `b896c31` with the graded commit, and no sentence of a goal is gone. Two limits changed. Writes of several files are still not atomic, but a failed write is now rolled back, and the rollback can itself fail. Mutation testing now covers the 15 globs of `stryker.config.json` (the core files, the engine class and the scanner) instead of only `src/graph`. Version 0.6 adds that `findShortestPath()` and `findCycle()` may return another correct answer after `update()` than after `build()`; AC-07.2 (acceptance criterion 7.2: «один із найкоротших», "one of the shortest") already allowed it for the path.

**What changed.** 113 commits changed 442 lines in 15 of the early final's core files and added four core files (`cycle-analysis.ts`, `page-rank.ts`, `tag-relations.ts`, `note-id.ts`; 317 code lines in Appendix A). The tests grew from 500 in 40 files to 1,205 in 99 files.

| Item | Title | Status | Evidence | Now in |
| :--- | :--- | :--- | :--- | :--- |
| Bug 1 | Deep list nesting overflows the stack | Fixed | 126 of 126 parses (to 1,000,000 levels) and 33 of 33 builds (to 300,000 levels) pass | |
| Bugs 2, 6, 7, 8 | HTML tag backtracking; order after `update()`; NUL and lone surrogate destinations | Fixed | Hypothesis tests H2, H6, H7, H8 pass in 3 of 3 runs | |
| Bug 3 | `renameNote` writes before checking | Partly fixed | Hypothesis test H3 passes; a long middle folder name is still rejected after `mkdir -p` created folders (the same promise on fewer inputs) | Section 5, Bug 3 |
| Bug 4 | Concurrent renames corrupt the vault | Fixed | Hypothesis test H4 passes in 3 of 3 runs; Bug 9 follows from the queue that fixed it | Section 5, Bug 9 |
| Bug 5 | Wrong cause for a vanished file | Fixed | Hypothesis test H5 passes; Bug 13 is another wrong cause, for a file name that is not valid UTF-8 | Section 5, Bug 13 |
| Clusters A, B, C | Tree walks that recurse; id rules in several copies; types that allow impossible states | Fixed | Explicit stacks; one owner of the id rules (`src/notes/note-id.ts`); one record per vertex in `GraphModel` | |
| Cluster D | `renameNote` checks, writes and updates in one function | Partly fixed | Plan, apply with a journal, rollback and a queue exist (`synora-engine.ts:99-391`). Two defects of its class remain: Bug 3 and Bug 12 | Section 5, Bugs 3 and 12 |
| Sabotages 1–30, 32–35, 37, 39–41, 43–48 | Caught by the midterm and early final suites | Still caught | 44 of 44 (number 48 repeats midterm sabotage 4); the patches of 21 of all 52 sabotages no longer applied, and we ported them by hand with the same intent (the ports are not printed) | |
| Sabotages 31, 36, 38, 42, 49–52 | Not caught by the early final suite | Fixed | All eight are caught now (sabotage 36 only by the work-count test; see sabotage 78) | Section 5, sabotage 78 |
| PP1 to PP4 | Properties of link extraction, spans, the frontmatter round trip and declared names | Done | PP1 and PP2 pass; PP3 and PP4 are in `frontmatter-roundtrip.property.test.ts` and `declared-names.property.test.ts` | |
| Decisions to write down | Link rules, concurrency, id rule, failed write and five more | Partly fixed | Design doc 3.4 and README lines 234 to 300 state each rule; deep YAML is an accepted limit (README line 297). The stale rule is stated more widely than the code applies it: README line 295 says that `renameNote` refuses a file that was changed, and `NoteRename.plan` compares the parse result (`src/rename/note-rename.ts:75-85`), so an edit that leaves the parse result unchanged is not refused. Part 6 of the early final asked to say what "stale" means | |
| Decisions to write down | Which files are notes | Partly fixed | The README does not state what happens to a file name that is not valid UTF-8 (Bug 13), that hidden folders are scanned, or that `build('')` builds the current directory | Section 5, Bug 13 |
| API design | `NoteId` is a plain `string` | Not taken up | `src/types/api.ts:1` | |
| Code style | Casts; log ids; units of `LineCursor`; `advanceOffset` flag; unnamed algorithm; `CODE_INDENT` | Partly fixed | All fixed except the casts: lines with a cast went from 31 to 40 by the same count at both commits (the early report said 32); the rise is in `page-rank.ts`, `cycle-analysis.ts` and `synora-engine.ts` | |
| Action items 1 (High), 3 (Medium), 4 (Medium), 5 (Low) | Work-count tests; negative tests and lists compared as arrays; mutation testing of the whole core with the checker; a unit test of the planner | Done | `work-counts.test.ts` counts calls of `indexOf`, `lastIndexOf` and `targetKey`; sabotages 31, 36, 38, 42 and 49 to 52 are caught or their cells tested; `stryker.config.json` mutates 15 globs with the checker; `note-rename.planner.test.ts` | Section 5, sabotage 78 |
| Action item 2 (High) | One id rule; check before write; rules for concurrent calls and failed writes | Partly done | Cluster B is in place and Bugs 4, 5, 7, 8 are fixed; Bug 3 (long folder name), Bug 9 (arguments of `update()`) and Bug 12 (file given in `write-failed`) remain | Section 5, Bugs 3, 9, 12 |
| Mutant classes | HTML block tag names and case; nine survivors in the `graph-builder.ts` sort; facts of `RenameError` | Fixed | `html.ts` has 0 survivors and `graph-builder.ts` 1; the negative tests check the reason, `details` and unchanged state of every refusal except `unrepresentable` (Bug 12 is a `write-failed` `details` for a link source, which your tests do not check) | |
| Mutant class | Parser survivors in `block-parser.ts`, `inline-parser.ts`, `line-cursor.ts` | Partly fixed | 94 survivors or mutants without coverage with the TypeScript checker (57, 26, 11), against 117 at the early final without it (the checker removes type-invalid mutants) | |

## 3. Working with Feedback and Quality of Fixes

You used the early final report well.

- **The fixes remove the design causes.** `renameNote` plans every check and read before its first write, except that `mkdir` finds a folder name that is too long (Bug 3). The HTML patterns match each run of whitespace in one way (Bug 2). The neighbouring inputs that we ran for the fixed bugs 1, 2, 4, 5, 6, 7 and 8 pass. The exception is a file name that is not valid UTF-8: it is Bug 13, another wrong cause of the kind that Bug 5 was.
- **Tests are yours and are placed where they belong.** The new tests use your helpers and do not carry any id of our report, except the id of hypothesis test H6 in one title, at `tests/graph/result-order.test.ts:57`. You did not delete any test file or change any expected value to match the output.
- **No new suppressions.** The code has no `as any`, `@ts-ignore` or mutation-ignore comments, and the accepted differences of the CommonMark test are the same; only the lines with a cast grew (Section 2).
- **Comments that explained the linear scans were deleted.** Commit `7cf95e1` removed 13 comment lines in 6 files, including the reasons why `thematicBreakTail` searches once per line and why `htmlCanEnd` caches the last terminator (the bounds of design doc 4.2). We suggest putting them back.
- **Our own earlier advice.** Our advice caused a finding in two cases (Bug 9, sabotage 78), and in Bug 3 it was not taken in full; we found no other case:
  - Bug 9: our early final report proposed the structure behind it (part 6, cluster D, and its last appendix: "`update()` becomes one call of `exclusive`") and did not say that `update()` must copy its argument first. That is our omission, not a defect in your change.
  - Sabotage 78: your work-count test follows the one that our early final printed (part 9, Action: a spy on `String.prototype.indexOf`). The same report warned that a rewrite with `includes` or a regular expression would not change the count that the test reads; sabotage 78 is that rewrite.
  - Bug 3: the early final advised a negative test with destinations that a file system cannot hold (part 1) and printed a journal that "records each path just before it writes it" (part 6). Your test of the name limit (`tests/engine/note-rename.integration.test.ts:308`) uses a long file name, not a long folder name. Section 1 sets both texts against your code.

## 4. Measurements on the New Commit

| Measure | Early final (`b896c31`) | Final (`7803a76`) |
| :--- | :--- | :--- |
| Tests | 500 passed, 40 files | 1,205 passed in 99 files, 0 failed (a few tests skip when they run as root; the grading run did not) |
| Coverage, `src` without the CLI (lines / branches) | 99.5 % / 97.1 % (`src/rename` was not in the configuration) | 99.6 % / 97.4 %; `src/rename` 99.0 % / 100 % |
| Mutation score (our run, the files of `stryker.config.json`) | 89.2 % over 2,933 scored mutants, without the TypeScript checker | 91.2 % over 2,161 scored mutants, with the TypeScript checker (3,409 in all; the checker rejected 1,232) |
| Earlier sabotages caught | 44 of 52 | 52 of 52 |
| New sabotages in the changed code caught | not applicable | 21 of 26 |
| `npm run test:fuzz` | 500 of 500 tests | 1,205 of 1,205 tests in each of 3 runs; the 14 randomized test files that we selected also pass under 50 other seeds (18 test files draw random input; `wiki-links.property.test.ts`, `resolution.property.test.ts`, `normalization.property.test.ts` and `normalization.differential.test.ts` are not in our sweep) |

**Mutation testing.** The score is (killed + timeouts) / (killed + timeouts + survived + without coverage) = 1,971 / 2,161 = 91.2 %. The 16 mutants without coverage count as survivors; the 16 that ended with a runtime error are not scored. The 15 globs include `src/engine/synora-engine.ts` and `src/scanner/markdown-scanner.ts`, which Appendix A does not count as core. The core files alone give (1,634 + 119) / (1,634 + 119 + 150 + 14) = 1,753 / 1,917 = 91.4 %.

Running your `stryker.config.json` in six parts worked (3,409 = 660 + 602 + 736 + 840 + 422 + 149 mutants). Run as one, the 15 globs ended with "Worker exited unexpectedly" at 3,055 of 3,409 mutants, and the Markdown files alone at 694 of 1,411. The machine was busy (load average 40 to 110). The log shows that a mutant makes `tests/knowledge/robustness.property.test.ts` fail inside a worker and that the Stryker process dies. We do not know whether your configuration or the load made this crash a whole-run failure.

Survivors behind our findings:

- the mutant that removes the sort of the invalid ids at `markdown-scanner.ts:117` (sabotage 67);
- the mutant at `synora-engine.ts:342` that replaces the whole condition `link.status === 'resolved' && link.target === from` by `true`, which lets ambiguous links pass as in sabotage 73, and its sibling that replaces only `link.target === from` by `true`.

## 5. New Findings

### Confirmed bugs

| # | Label | Behavior (input → expected vs actual) | Evidence |
| :--- | :--- | :--- | :--- |
| 3 | present at the early final (hypothesis test H3b fails on `b896c31`: a raw `ENAMETOOLONG` error and the same folders) | `renameNote('A.md', 'p/q/' + 'a'×300 + '/r.md')` → expected: `invalid-path` and no new folder; actual: `invalid-path`, and the folders `p` and `p/q` stay (at the early final: a raw `ENAMETOOLONG` error and the same folders) | Hypothesis test H3b |
| 9 | new since the early final (hypothesis test H9 passes on `b896c31`) | `engine.update(pending)`, then `pending.added.length = 0` before the call is awaited → expected: the notes of the first list are added; actual: nothing is added, no error | Hypothesis test H9 |
| 10 | new since the early final (hypothesis test H10 tests a method that did not exist on `b896c31`) | `iterateElementaryCycles()` on a hub with the largest id and 150,000 two-way neighbours → expected: the first two cycles; actual: `RangeError` at the second `next()` | Hypothesis test H10 |
| 11 | new since the early final (hypothesis test H11 tests a diagnostic that `build()` did not give yet on `b896c31`) | `build()` of a vault with `locked/bad\name.md`, `chmod 000 locked`, `update()` of another file → expected: the `invalid-note-id` diagnostic stays, or the call rejects; actual: the diagnostic is gone, no error | Hypothesis test H11 |
| 12 | new since the early final (hypothesis test H12 fails on `b896c31` with a different error, because the rollback did not exist) | `renameNote('A.md', 'Z.md')` when the read of link source `S.md` in the final `update()` fails → expected: `write-failed` with `details` `['S.md']`; actual: `['Z.md']` | Hypothesis test H12 |
| 13 | present at the early final (hypothesis test H13 fails on `b896c31`) | `build()` of a folder with `K<0xFF>k.md`, `A.md` and `B.md` → expected: `ScanError` `unreadable`, or a build that skips or reads the file; actual: `ScanError` `not-found` for the whole folder | Hypothesis test H13 |

At the early final, hypothesis test H9 passes. Hypothesis test H10 tests a method that did not exist, and hypothesis test H11 a diagnostic that `build()` did not give yet. Hypothesis test H12 fails with a different error, because the rollback did not exist, and hypothesis tests H3b and H13 fail there too.

### Bug 3: A rejected rename leaves empty folders behind (remaining case)

**Label:** present at the early final (hypothesis test H3b fails on `b896c31`: a raw `ENAMETOOLONG` error and the same folders).

A rename to `p/q/aaaa…/r.md`, with a middle folder name longer than 255 bytes, is rejected with `invalid-path` but leaves the folders `p` and `p/q` on disk. This is the part of early Bug 3 (`renameNote` writes before it checks) that is still open. Design doc 4.7 says: «Операція відхиляється до будь-якого запису з `RenameError`, якщо шлях некоректний (`invalid-path`)» ("The operation is rejected before any write with a `RenameError` if the path is invalid"). README line 241 says that a rejected `renameNote` «нічого не записує й не змінює граф» ("writes nothing and does not change the graph"), and line 247 that the rollback «видаляє створений файл і створені папки» ("deletes the created file and the created folders").

The cause is `RenameJournal.createFolders` (`synora-engine.ts:104`): it records the undo steps only after `mkdir -p` returns, so a `mkdir -p` that creates `p` and `p/q` and then fails on the long segment leaves no step. The earlier fix (commits `b667fa0`, `6178911`) covers a long file name only.

Apart from this case, a failing call of the rename is undone in every row that we injected, except 12 rows in which the call does its work and then reports an error (Decisions to write down). We made each file system call of a rename fail in turn (13 to 30 calls per rename, five vaults, 113 rows) in three ways.

- Before the call did its work: 113 of 113 rows restored.
- After half of its work (a write puts half of its data, `mkdir -p` creates its first folder only): 112 of 113 restored, and the other row is this bug (`n/m/K.md`: only `n` is created). In the row for `Z/K.md` the first folder is the whole request, so that call has done all of its work: the row repeats the next group.
- After all of its work: 96 of 108 restored. The other 5 rows inject the error into an `lstat` of a path of the destination that does not exist, so they test nothing.

*Tried:* record every missing folder above the destination before `mkdir -p`, with one undo step each, and let an undo step ignore a folder that does not exist (`ENOENT`) or whose name is too long (`ENAMETOOLONG`). This is 22 added and 9 removed lines in `RenameJournal.createFolders`. Every row where a call fails after half of its work is then restored. Recording only the first missing folder is not enough: `p` still holds `p/q`, and the rollback fails with `rollback-failed`.

*How correct testing would have found it:* a negative test of `invalid-path` with a middle folder name of 256 bytes that compares the folder tree before and after the call.

### Bug 9: `update()` reads its argument after it returns

**Label:** new since the early final (hypothesis test H9 passes on `b896c31`).

Bug 9 follows early Bug 4: the queue that fixed Bug 4 runs `update()` later than the call, and `update()` reads the lists of `changes` when its turn comes. Consider a caller (for example, a file watcher that you may add) that keeps one buffer of pending changes and clears it after each call:

```ts
const done = engine.update(pending);
pending.added.length = 0;
await done; // adds no note and raises no error
```

The README (line 291) says «`build()`, `update()` і `renameNote()` одного екземпляра `SynoraEngine` виконуються по одному, у порядку викликів» ("`build()`, `update()` and `renameNote()` of one `SynoraEngine` instance run one at a time, in the order of the calls"). The sentence is new since the early final; it does not say when the arguments are read.

Cause: `update()` passes `changes` to a function that runs when the queue reaches the call (`this.exclusive(() => this.updateNow(changes))`), and `changedPaths(changes)` reads the lists there. At the early final the lists were read before the first `await`.

*Tried:* copy the three lists in `update()` before the call to `exclusive` (6 added lines and 1 removed).

*How correct testing would have found it:* a test that clears the lists right after the call to `update()` and before it awaits the call.

### Bug 10: Stack overflow in the cycle search on a large hub

**Label:** new since the early final (hypothesis test H10 tests a method that did not exist on `b896c31`).

`iterateElementaryCycles()` throws `RangeError: Maximum call stack size exceeded` at its second `next()` on one hub with the largest id and 150,000 neighbours, each linked both ways with the hub. On Node 24.22.2, 125,000 neighbours and more fail and 120,000 pass (the limit depends on the stack size). A vault reaches it when one note links two ways with 125,000 or more other notes and has a larger id than at least one of them. Hypothesis test H10 uses 150,000 neighbours, above the limit that we measured, and calls the graph classes directly to avoid creating 150,000 files.

Requirement EXT-04.3 says: «Обидві операції працюють на довгих ланцюжках без переповнення стека викликів» ("Both operations work on long chains without call stack overflow"). The README (line 243) says that `iterateElementaryCycles()` «ліниво перелічує всі елементарні цикли» ("lists all elementary cycles lazily") and states no size limit. EXT-04.3 mentions chains, not hubs, but its reason holds for a hub: the call stack should not limit the input.

Cause: `unblock` in `cycle-analysis.ts:150` spreads one set into the arguments of a call: `pending.push(...(blockedBy.get(current) ?? []))`. A call with 150,000 arguments exceeds the stack; the rest of the function is iterative. The same spread stands at two other places where the list can be long, and we ran both. At `markdown-scanner.ts:117`, `build()` of a folder with 150,000 files that have invalid names throws the same `RangeError` (120,000 pass). At `note-rename.ts:133`, `renameNote` of a note that one file links 150,000 times throws it in the plan, before any write (120,000 pass). Both inputs are less likely than a hub; they belong to Bug 10.

*Tried:* push the elements in a loop (3 added lines and 1 removed). The same loop at `markdown-scanner.ts:117` lets 150,000 invalid names build; we did not try `note-rename.ts:133`.

*How correct testing would have found it:* a test with a hub of 150,000 neighbours. A hub of 20,000 would not have found the bug: the code passes up to 120,000.

### Bug 11: `update()` drops an invalid-id diagnostic when its folder becomes unreadable

**Label:** new since the early final (hypothesis test H11 tests a diagnostic that `build()` did not give yet on `b896c31`).

After `build()`, a vault has the diagnostic `invalid-note-id` for `locked/bad\name.md`. If `locked` becomes unreadable and the caller calls `update()` for another file, the diagnostic disappears without an error.

README line 296 says: «Файл, шлях якого не є допустимим `NoteId`, пропускається з діагностикою `invalid-note-id`» ("A file whose path is not a valid `NoteId` is skipped with the diagnostic `invalid-note-id`"); design doc 4.4 says the same. `update()` keeps this diagnostic while the file exists: `existingInvalidIds()` (`synora-engine.ts:299`) checks each invalid file with `lstat`, and treats every `lstat` error as "the file is gone".

README lines 239 and 295 describe the diagnostic for `build()` and say that the engine does not watch the folder, so a reader could say that nothing is promised for a file that the caller did not list. We report it because `update()` keeps the diagnostic in every other case and drops it here without a message. It needs a folder that becomes unreadable between two calls.

*Tried:* we recommend keeping the diagnostic when `lstat` fails with an error other than "not found" (1 line changed). Then `update()` does not fail because of a folder that the caller did not ask it to read, as your test `tests/engine/incremental-update.integration.test.ts:135` expects of an unreadable folder of unchanged files. The other change rejects the call with a `ScanError`, as `update()` does for an unreadable note (6 lines added, 1 removed). Hypothesis test H11 accepts either outcome and skips when the tests run as root, because root can read the folder.

*How correct testing would have found it:* a test that builds a vault with an invalid name inside a folder, makes the folder unreadable and calls `update()` for another file.

### Bug 12: `write-failed` gives the wrong file

**Label:** new since the early final (hypothesis test H12 fails on `b896c31` with a different error, because the rollback did not exist).

When the `update()` after the writes of a rename fails on a link source, `write-failed` gives the new path in `details`. Example: the writes of `renameNote('A.md', 'Z.md')` succeed, and the `update()` after them fails on its second read of a link source `S.md` (the first read is in the plan). The call rejects with `write-failed` and `details` `['Z.md']`; `S.md` appears only in `cause`, so a caller that reads `details` looks at the wrong file. The state after the rollback is correct.

The reach is wider than the second read. In our sweep (an `EIO` injected into each call of five renames), 18 rows made a call on a link source fail inside the final `update()` (`lstat`, `realpath` or `readFile`). All 18 give the new path. The cause is `failedPath = to` before the call of `this.commit(...)` in `applyRename` (`synora-engine.ts:380`): every failure of the final `update()` gives the new path, which is right only when the new note itself failed.

The README (line 247) says that after a failure the call is rejected with `write-failed` and that «у `details` — файл, на якому стався збій, у `cause` — початкова помилка» ("`details` holds the file on which the failure happened, `cause` the original error"). Your rollback test (`tests/engine/note-rename.rollback.test.ts`) checks `details` when the final `update()` cannot read the new file; the same rule should hold for a link source.

*Tried:* the `details` of a failure that comes from the `update()` should give the path of its `ScanError`, relative to the vault (`relative(root, error.path)`, because `ScanError.path` is absolute): 3 added lines in the `catch` of `applyRename`. Then all 18 rows of the sweep give a link source.

*How correct testing would have found it:* a test that makes the second read of a link source fail and checks `details`.

### Bug 13: A non-UTF-8 file name makes `build()` fail with `not-found`

**Label:** present at the early final (hypothesis test H13 fails on `b896c31`).

`build()` of a folder that holds a file named `K<0xFF>k.md` rejects with a `ScanError` whose reason is `not-found`, although the file exists, and does not load any note of the folder, including `A.md` and `B.md`. On Linux a file name is a sequence of bytes: `readdir` returns the name with the replacement character `U+FFFD` in place of the byte, `isValidNoteId` accepts it, and `readFile` of that name fails with `ENOENT`.

README line 234 says: «Недоступна чи відсутня директорія або файл, який не вдалося прочитати, — `ScanError`» ("A directory or a file that cannot be read gives a `ScanError`"). The code throws a `ScanError`, but `not-found` states the wrong cause: the file exists. The documents do not say what the engine does with such a name; the rule for invalid ids (README lines 239 and 296) does not apply, because `isValidNoteId` accepts it. The input is possible only on file systems that store arbitrary bytes.

We ask at least for the reason `unreadable`; hypothesis test H13 accepts that, and also a successful build (the test skips itself where the file system refuses the name). We suggest skipping the file with a diagnostic, as for an invalid id, so that one such file does not stop the build; the choice is yours. For that, use `readdir(directory, { withFileTypes: true, encoding: 'buffer' })`, which returns the bytes of each name, and send a name whose bytes are not valid UTF-8 to the list of invalid names.

*Tried:* 11 added lines and 5 removed in `collect` (`markdown-scanner.ts`); `getDiagnostics()` then returns one `invalid-note-id` for that file.

*How correct testing would have found it:* a test that builds a folder with a file whose name contains a byte that is not valid UTF-8.

### Sabotages 53 to 78

The category column names the kind of mistake. We wrote sabotages 53 to 66 from the design doc and the diff, and 67 to 76 from your tests. Sabotages 77 and 78 came from the review of your new tests. The diffs are in Appendix B.

- *State:* a stale index or a wrong order of steps.
- *Spec misreading:* a rule implemented as someone who misread the design doc would implement it.
- *Data-dependent:* correct except for one kind of data (tabs, a locale order, a supplementary-plane character).
- *Bypassed helper:* one caller skips a shared helper.
- *Wiring:* a guard or a step is missing or misplaced.
- *Swapped algorithm:* a plausible variant of a rule.
- *Performance regression:* correct, but the work grows with the wrong quantity.
- *Classic:* the bug that people who know this kind of code expect first.

| # | Category | Target (module / behavior) | Result | Caught by |
| :--- | :--- | :--- | :--- | :--- |
| 53 | Classic | cycle-analysis.ts: low-link updated from every visited target, not only from those on the stack | CAUGHT | 3 tests |
| 54 | State | cycle-analysis.ts: `unblock` releases only the vertex itself, not recursively | CAUGHT | oracle property test only, with the fixed seed (caught in 5 of 5 runs with other seeds) |
| 55 | Spec misreading | cycle-analysis.ts: circuits start at the largest vertex of the component | CAUGHT | 8 tests |
| 56 | Spec misreading | page-rank.ts: stop test uses the largest change, not the sum of absolute changes | CAUGHT | 1 test |
| 57 | Data-dependent | graph-model.ts: self-loop skipped when a note is removed: edge counted twice | CAUGHT | 2 tests |
| 58 | Spec misreading | knowledge-graph.ts: changed names compared by key only, not by (tier, key) | CAUGHT | 3 tests |
| 59 | State | knowledge-graph.ts: deleted notes stay in the tag index | CAUGHT | 2 tests |
| 60 | Spec misreading | tag-relations.ts: tags normalised to NFC before indexing (the spec compares them as written) | CAUGHT | 3 tests |
| 61 | Data-dependent | note-id.ts: only `.md` is refused as an empty name, not `dir/.md` | CAUGHT | 5 tests |
| 62 | Wiring | synora-engine.ts: `chmod` after create removed, so the umask strips bits | CAUGHT | 1 test |
| 63 | State | synora-engine.ts: undo of a deletion registered before `unlink` | NOT CAUGHT | - |
| 64 | Wiring | synora-engine.ts: `renameNote` bypasses the one-at-a-time queue | CAUGHT | 4 tests |
| 65 | Bypassed helper | synora-engine.ts: the renamed note is not removed from the link sources (self-links) | CAUGHT | 10 tests |
| 66 | Data-dependent | block-parser.ts: fence indentation skipped by characters, not columns (tab) | CAUGHT | 1 test |
| 67 | Data-dependent | markdown-scanner.ts: invalid ids not sorted by NoteId (Node sorts by UTF-8 bytes) | NOT CAUGHT | - |
| 68 | Swapped algorithm | graph-analysis.ts: out-neighbours not sorted | CAUGHT | 1 test |
| 69 | Swapped algorithm | graph-analysis.ts: notes not sorted | CAUGHT | 2 tests |
| 70 | State | link-resolver.ts: empty name sets stay in the index | CAUGHT | 11 tests |
| 71 | Performance regression | html.ts: patterns reverted to the ambiguous form of b896c31 | CAUGHT | 1 test |
| 72 | Spec misreading | wiki-links.ts: only the first block of each list item is searched for links | CAUGHT | 6 tests |
| 73 | Bypassed helper | synora-engine.ts: files with an ambiguous link count as link sources | NOT CAUGHT | - |
| 74 | State | knowledge-graph.ts: tags not updated for a changed note without tags | CAUGHT | 2 tests |
| 75 | Swapped algorithm | tag-relations.ts: shared tags sorted with `localeCompare` | CAUGHT | 1 test |
| 76 | Bypassed helper | cli.ts: empty-argument refusal skips the directory argument | CAUGHT | 1 test |
| 77 | Swapped algorithm | tag-relations.ts: related notes ordered with `localeCompare` | NOT CAUGHT | - |
| 78 | Performance regression | inline-parser.ts: terminator searched at every `<` with `String.includes` | NOT CAUGHT | - |

**Sabotage 63 (not caught).** With the sabotage, `RenameJournal.deleteFile` registers the undo of a deletion before it calls `unlink`. When `unlink` fails (for example, the old note is in a read-only folder), the rollback tries to recreate a file that still exists and fails, and the call reports `rollback-failed` instead of `write-failed`. A test that makes the `unlink` of the old note fail and checks for `write-failed` would have caught it.

**Sabotage 67 (not caught).** The README says at the end of line 239: «Ідентифікатори впорядковуються за кодовими одиницями UTF-16» ("Identifiers are ordered by UTF-16 code units"). It does not say how `getDiagnostics()` orders invalid names; say so in the README. The scanner sorts them with `compareNoteIds` (`markdown-scanner.ts:117`). With the sabotage, that list is not sorted, and Node returns names sorted by UTF-8 bytes. Your tests do not check the order for two invalid names that order differently by UTF-8 bytes and by UTF-16 code units, such as one with `U+FF5E` and one with `U+1F600`. Your tests of the order of `NoteId` and of the isolated notes do use ids that sort differently by locale and by UTF-16 code units (`tests/notes/note-id.test.ts:63`, `tests/graph/result-order.test.ts:23`). A test with those two names would have caught it.

**Sabotage 73 (not caught).** Design doc 4.7, step 1, finds «всі входження wiki-посилань зі статусом resolved і ціллю `from`» ("all occurrences of wiki links with the status resolved and the target `from`"); a file with at least one such occurrence is a link source. With the sabotage, a file whose link to the renamed note is ambiguous counts as a link source, so a change of that file on disk blocks the rename with `stale-note`. Your tests do not rename one candidate of an ambiguous link while the file with that link has changed; the refusal with `stale-note` and the rename of one candidate of an ambiguous link are each tested alone (`tests/engine/note-rename.integration.test.ts:207` and `:442`). Such a test would have caught it.

**Sabotage 77 (not caught).** README line 245 says that tag relations come «у порядку `NoteId`» ("in the order of `NoteId`"), that is, by UTF-16 code units. With the sabotage, `TagIndex.related()` orders the related notes with `localeCompare`, and `relations()` calls `related()`, so `getTagRelatedNotes()` and `iterateTagRelations()` both change. Your tag-relation tests do not use ids such as `B.md` and `a.md` in the same vault, for which the locale order and the order of NoteId differ. Your tag-relation tests use the ids `A.md` to `G.md` (`tests/graph/tag-relations.test.ts:58-64`). A test of either call with those two ids, as in our check test, would have caught it.

**Sabotage 78 (not caught).** With the sabotage, `htmlCanEnd` searches the terminator at every `<` with `String.includes` instead of caching it. Your work-count test spies on `indexOf` and `lastIndexOf`, so the same quadratic scan passes (Section 3). Our check test would have caught it: it spies on `indexOf`, `includes` and `search`. It does not count `lastIndexOf`, `match`, `startsWith` or a regular expression, so a test must give the search call that the code uses; the early final report said the same.

### Test gaps in the new tests

- **Make each file system call fail in turn.** When we made `mkdir`, `unlink`, `rmdir` and `chmod` fail, the code handled those failures (apart from Bug 3 and the 12 rows of the last decision below). A test of this kind (we ran one, see Bug 3) wraps the mocked calls of `node:fs/promises` with a counter and throws at the n-th call. It must let a mocked `mkdir` create its folders before it throws, and tell a failure of the plan (correct: a `ScanError` before any write) from one of the apply step.
- **The update differential test does not compare EXT-04 to EXT-06.** `tests/engine/update-differential.test.ts` compares notes, links, edges, diagnostics, weakly connected components, shortest paths and `findCycle()` with a rebuild, not strongly connected components, elementary cycles, PageRank or tag relations, which EXT-04.3, EXT-05.3 and EXT-06.4 require to be equal after an update. Adding them to the compared record catches sabotage 69 but not sabotages 59 and 74, because `render` in `tests/engine/support/change-sequences.ts` never writes `tags`. With one more line that writes `tags`, they fail too, and the 169 engine tests pass.
- **Negative scenarios without a test.** These have no test: the EXT-04 to EXT-06 queries before the first `build()` (expected: empty results, and `UnknownNoteError` from `getTagRelatedNotes()` and `getSharedTags()`). `getPageRank` with invalid options through the engine and a failure of the final `update()` on a link source (Bug 12) have none either. Two more cells need a test: `renameNote` with an empty destination (expected: `invalid-path` and an unchanged state) and a renamed note that is not UTF-8 (expected: `not-utf8` and an unchanged state). We ran both: the code is correct.

### Decisions to write down

- **PageRank convergence flag.** With the defaults (damping 0.85, tolerance 1e-10, 100 iterations), `converged` is `false` for 143 of 5,000 random graphs of up to 10 notes. Choose defaults that fit each other, or say so in the README.
- **The empty tag.** `tags: [""]` counts as a tag and relates two notes. EXT-06.2 says «коректних тегів» ("valid tags") without defining them. Say whether an empty tag is valid.
- **A link destination with `U+007F`.** `tests/markdown/block-rules-more.test.ts:41` expects `[a](b<DEL>c)`, where `<DEL>` stands for `U+007F`, not to be a link, "by spec 6.3". The test is right: the spec 0.31.2 says that a link destination does not include ASCII control characters, and `U+007F` is one; commonmark.js 0.31.2 makes it a link, against its own spec. The README lists one difference from commonmark.js, for `<pre/>` (line 292). Add this case with its reason, and keep the test.
- **A new invalid file name after `build()`.** In our runs of `update()` against a rebuild, 4,775 rows differed in `getDiagnostics()` and in nothing else. A file with an invalid id (for example `bad\name.md`) that appears after `build()` is reported only by `build()`: `update()` rejects the path with a `TypeError` (README line 239), so a caller cannot pass such a file name to `update()`. Say in the README that only `build()` reports it.
- **A file system call that takes effect and then reports an error.** Our sweep (Bug 3) has 12 rows of this kind that are not restored; a network file system can do this, a local one seldom does. README line 247 says that the rollback reverts «вже виконані кроки» ("the steps already done") and does not say whether a step that reported an error counts. Say what the rollback promises then.

## Appendix A: Core Classification

Command: `cloc --by-file --quiet src` (code lines). The data files under `data/ucd` and the viewer under `tools/graph-viewer` are not counted. The files counted as core total 3,018 code lines (requirement ≥ 3,000).

| File | Code lines | Counted as core? |
| :--- | ---: | :--- |
| `src/cli.ts` | 6 | no |
| `src/cli/cli.ts` | 237 | no |
| `src/cli/visualize.ts` | 98 | no |
| `src/engine/knowledge-graph.ts` | 173 | yes |
| `src/engine/synora-engine.ts` | 443 | no |
| `src/graph/cycle-analysis.ts` | 142 | yes |
| `src/graph/errors.ts` | 17 | no |
| `src/graph/graph-analysis.ts` | 147 | yes |
| `src/graph/graph-builder.ts` | 20 | yes |
| `src/graph/graph-model.ts` | 109 | yes |
| `src/graph/page-rank.ts` | 67 | yes |
| `src/graph/tag-relations.ts` | 87 | yes |
| `src/index.ts` | 19 | no |
| `src/knowledge/frontmatter.ts` | 140 | yes |
| `src/knowledge/knowledge-parser.ts` | 19 | yes |
| `src/knowledge/types.ts` | 25 | yes |
| `src/knowledge/wiki-links.ts` | 161 | yes |
| `src/markdown/ast.ts` | 99 | yes |
| `src/markdown/block-parser.ts` | 774 | yes |
| `src/markdown/html.ts` | 40 | yes |
| `src/markdown/inline-parser.ts` | 351 | yes |
| `src/markdown/line-cursor.ts` | 91 | yes |
| `src/markdown/markdown-parser.ts` | 5 | yes |
| `src/notes/note-id.ts` | 21 | yes |
| `src/rename/errors.ts` | 25 | no |
| `src/rename/note-rename.ts` | 195 | yes |
| `src/resolver/key-normalizer.ts` | 3 | yes |
| `src/resolver/link-resolver.ts` | 100 | yes |
| `src/scanner/markdown-scanner.ts` | 107 | no |
| `src/types/api.ts` | 54 | no |
| `src/types/index.ts` | 13 | no |
| `src/unicode/normalization.ts` | 129 | yes |
| `src/unicode/ucd-reader.ts` | 120 | yes |

## Appendix B: Sabotage Diffs

Each diff printed here (53 to 78) applies to `7803a76` with `git apply`. The diffs of sabotages 1 to 52 are in the early final report (Appendix B) and in the midterm report; 21 of them no longer apply to `7803a76` (Section 2).

### Sabotage 53: stronglyConnectedComponents

```diff
diff --git a/src/graph/cycle-analysis.ts b/src/graph/cycle-analysis.ts
index 33ce4f7..821b8f8 100644
--- a/src/graph/cycle-analysis.ts
+++ b/src/graph/cycle-analysis.ts
@@ -59,7 +59,7 @@ export function stronglyConnectedComponents(adjacency: Adjacency): NoteId[][] {
         }
       } else if (targetOrder === undefined) {
         enter(target, frames);
-      } else if (onStack.has(target)) {
+      } else {
         frame.low = Math.min(frame.low, targetOrder);
       }
     }
```

### Sabotage 54: unblock

```diff
diff --git a/src/graph/cycle-analysis.ts b/src/graph/cycle-analysis.ts
index 33ce4f7..f78692c 100644
--- a/src/graph/cycle-analysis.ts
+++ b/src/graph/cycle-analysis.ts
@@ -147,7 +147,9 @@ function unblock(id: NoteId, blocked: Set<NoteId>, blockedBy: Map<NoteId, Set<No
     if (!blocked.delete(current)) {
       continue;
     }
-    pending.push(...(blockedBy.get(current) ?? []));
+    if (current === id) {
+      pending.push(...(blockedBy.get(current) ?? []));
+    }
     blockedBy.delete(current);
   }
 }
```

### Sabotage 55: elementaryCycles

```diff
diff --git a/src/graph/cycle-analysis.ts b/src/graph/cycle-analysis.ts
index 33ce4f7..774c9ad 100644
--- a/src/graph/cycle-analysis.ts
+++ b/src/graph/cycle-analysis.ts
@@ -73,7 +73,8 @@ export function* elementaryCycles(adjacency: Adjacency): Generator<NoteId[], voi
   ];
   for (let item = pending.pop(); item !== undefined; item = pending.pop()) {
     if (item.cyclic) {
-      const [start, ...rest] = item.members;
+      const start = item.members.at(-1);
+      const rest = item.members.slice(0, -1);
       if (start !== undefined) {
         yield* circuitsFrom(adjacency, start, new Set(item.members));
         pending.push({ members: rest, cyclic: false });
```

### Sabotage 56: pageRank

```diff
diff --git a/src/graph/page-rank.ts b/src/graph/page-rank.ts
index e8420e7..701dbfe 100644
--- a/src/graph/page-rank.ts
+++ b/src/graph/page-rank.ts
@@ -59,7 +59,7 @@ export function pageRank(adjacency: Adjacency, options: PageRankOptions = {}): P
       }
     }
     const change = next.reduce(
-      (sum, rank, index) => sum + Math.abs(rank - (ranks[index] as number)),
+      (largest, rank, index) => Math.max(largest, Math.abs(rank - (ranks[index] as number))),
       0,
     );
     ranks = next;
```

### Sabotage 57: removeNote

```diff
diff --git a/src/graph/graph-model.ts b/src/graph/graph-model.ts
index ed8f8d6..fda40a2 100644
--- a/src/graph/graph-model.ts
+++ b/src/graph/graph-model.ts
@@ -32,7 +32,9 @@ export class GraphModel<TNote> {
       return false;
     }
     for (const target of vertex.outgoing.keys()) {
-      this.vertices.get(target)?.incoming.delete(id);
+      if (target !== id) {
+        this.vertices.get(target)?.incoming.delete(id);
+      }
     }
     this.edges -= vertex.outgoing.size;
     for (const source of vertex.incoming) {
```

### Sabotage 58: nameKeys

```diff
diff --git a/src/engine/knowledge-graph.ts b/src/engine/knowledge-graph.ts
index 6473049..6c06ac8 100644
--- a/src/engine/knowledge-graph.ts
+++ b/src/engine/knowledge-graph.ts
@@ -116,7 +116,7 @@ export class KnowledgeGraph {
 
   private nameKeys(note: KnowledgeNote | undefined): Map<string, string> {
     const names = note === undefined ? [] : this.resolver.names(note);
-    return new Map(names.map(([tier, key]) => [JSON.stringify([tier, key]), key]));
+    return new Map(names.map(([, key]) => [key, key]));
   }
 
   private collectNames(
```

### Sabotage 59: apply

```diff
diff --git a/src/engine/knowledge-graph.ts b/src/engine/knowledge-graph.ts
index 6473049..d3a59c8 100644
--- a/src/engine/knowledge-graph.ts
+++ b/src/engine/knowledge-graph.ts
@@ -81,7 +81,6 @@ export class KnowledgeGraph {
       this.removeLinksOf(id);
       this.resolver.removeNote(note);
       this.graph.removeNote(id);
-      this.tags.remove(id);
       this.collectNames(changedNames, note, undefined);
     }
     const ordered = [...changed].sort((a, b) => compareNoteIds(a.relativePath, b.relativePath));
```

### Sabotage 60: set

```diff
diff --git a/src/graph/tag-relations.ts b/src/graph/tag-relations.ts
index 8dfc1a8..5be4adf 100644
--- a/src/graph/tag-relations.ts
+++ b/src/graph/tag-relations.ts
@@ -29,7 +29,7 @@ export class TagIndex {
 
   set(noteId: NoteId, tags: readonly string[]): void {
     this.remove(noteId);
-    const unique = new Set(tags);
+    const unique = new Set(tags.map((tag) => tag.normalize('NFC')));
     if (unique.size === 0) {
       return;
     }
```

### Sabotage 61: isValidNoteId

```diff
diff --git a/src/notes/note-id.ts b/src/notes/note-id.ts
index b9b7dd3..d5f2b1b 100644
--- a/src/notes/note-id.ts
+++ b/src/notes/note-id.ts
@@ -7,7 +7,7 @@ const FORBIDDEN =
 export function isValidNoteId(path: string): boolean {
   return (
     path.endsWith(MARKDOWN_EXTENSION) &&
-    fileNameOf(path) !== MARKDOWN_EXTENSION &&
+    path !== MARKDOWN_EXTENSION &&
     !FORBIDDEN.test(path) &&
     path.split('/').every((segment) => segment !== '' && segment !== '.' && segment !== '..')
   );
```

### Sabotage 62: RenameJournal.createFile

```diff
diff --git a/src/engine/synora-engine.ts b/src/engine/synora-engine.ts
index a1f6201..a5165b9 100644
--- a/src/engine/synora-engine.ts
+++ b/src/engine/synora-engine.ts
@@ -122,7 +122,6 @@ class RenameJournal {
     this.undo.push({ path: relativePath, run: () => unlink(path) });
     try {
       await handle.writeFile(content);
-      await handle.chmod(mode);
     } finally {
       await handle.close();
     }
```

### Sabotage 63: RenameJournal.deleteFile

```diff
diff --git a/src/engine/synora-engine.ts b/src/engine/synora-engine.ts
index a1f6201..a3adcbb 100644
--- a/src/engine/synora-engine.ts
+++ b/src/engine/synora-engine.ts
@@ -143,7 +143,6 @@ class RenameJournal {
 
   async deleteFile(original: OriginalFile): Promise<void> {
     const path = join(this.root, original.file.relativePath);
-    await unlink(path);
     this.undo.push({
       path: original.file.relativePath,
       run: async () => {
@@ -151,6 +150,7 @@ class RenameJournal {
         await chmod(path, original.mode);
       },
     });
+    await unlink(path);
   }
 
   async rollback(): Promise<string[]> {
```

### Sabotage 64: renameNote

```diff
diff --git a/src/engine/synora-engine.ts b/src/engine/synora-engine.ts
index a1f6201..7d381f6 100644
--- a/src/engine/synora-engine.ts
+++ b/src/engine/synora-engine.ts
@@ -244,7 +244,7 @@ export class SynoraEngine implements SynoraApi {
   }
 
   renameNote(from: NoteId, to: NoteId): Promise<RenameResult> {
-    return this.exclusive(() => this.renameNow(from, to));
+    return this.renameNow(from, to);
   }
 
   private exclusive<T>(operation: () => Promise<T>): Promise<T> {
```

### Sabotage 65: planRename

```diff
diff --git a/src/engine/synora-engine.ts b/src/engine/synora-engine.ts
index a1f6201..16cfd41 100644
--- a/src/engine/synora-engine.ts
+++ b/src/engine/synora-engine.ts
@@ -340,8 +340,7 @@ export class SynoraEngine implements SynoraApi {
         this.state
           .links()
           .filter(({ link }) => link.status === 'resolved' && link.target === from)
-          .map(({ occurrence }) => occurrence.source)
-          .filter((source) => source !== from),
+          .map(({ occurrence }) => occurrence.source),
       ),
     ];
     const invalid = [from, ...sourcePaths].filter((path) => !isValidNoteId(path));
```

### Sabotage 66: continueFencedCode

```diff
diff --git a/src/markdown/block-parser.ts b/src/markdown/block-parser.ts
index 3dbf5d7..229da52 100644
--- a/src/markdown/block-parser.ts
+++ b/src/markdown/block-parser.ts
@@ -310,7 +310,7 @@ export class BlockParser {
       skip > 0 && isSpaceOrTab(cursor.charAt(cursor.offset));
       skip--
     ) {
-      cursor.advanceColumns(1);
+      cursor.advanceCharacters(1);
     }
     return Continuation.Matched;
   }
```

### Sabotage 67: scanMarkdownFiles

```diff
diff --git a/src/scanner/markdown-scanner.ts b/src/scanner/markdown-scanner.ts
index a2860f9..bc1e509 100644
--- a/src/scanner/markdown-scanner.ts
+++ b/src/scanner/markdown-scanner.ts
@@ -114,6 +114,6 @@ export async function scanMarkdownFiles(
   const files: ScannedFile[] = [];
   const skipped: string[] = [];
   await collect(root, '', files, skipped);
-  invalid.push(...skipped.sort(compareNoteIds));
+  invalid.push(...skipped);
   return files.sort((a, b) => compareNoteIds(a.relativePath, b.relativePath));
 }
```

### Sabotage 68: adjacency

```diff
diff --git a/src/graph/graph-analysis.ts b/src/graph/graph-analysis.ts
index 628bd83..49c5f69 100644
--- a/src/graph/graph-analysis.ts
+++ b/src/graph/graph-analysis.ts
@@ -108,7 +108,7 @@ export class GraphAnalysis {
     return new Map(
       [...this.graph.getNoteIds()]
         .sort(compareNoteIds)
-        .map((id) => [id, this.graph.getOutgoing(id).sort(compareNoteIds)]),
+        .map((id) => [id, this.graph.getOutgoing(id)]),
     );
   }
 
```

### Sabotage 69: adjacency

```diff
diff --git a/src/graph/graph-analysis.ts b/src/graph/graph-analysis.ts
index 628bd83..657009b 100644
--- a/src/graph/graph-analysis.ts
+++ b/src/graph/graph-analysis.ts
@@ -106,9 +106,10 @@ export class GraphAnalysis {
 
   private adjacency(): Map<NoteId, NoteId[]> {
     return new Map(
-      [...this.graph.getNoteIds()]
-        .sort(compareNoteIds)
-        .map((id) => [id, this.graph.getOutgoing(id).sort(compareNoteIds)]),
+      [...this.graph.getNoteIds()].map((id) => [
+        id,
+        this.graph.getOutgoing(id).sort(compareNoteIds),
+      ]),
     );
   }
 
```

### Sabotage 70: removeNote

```diff
diff --git a/src/resolver/link-resolver.ts b/src/resolver/link-resolver.ts
index 7f981fe..f71ce92 100644
--- a/src/resolver/link-resolver.ts
+++ b/src/resolver/link-resolver.ts
@@ -60,9 +60,6 @@ export class LinkResolver {
     for (const [tier, key] of this.names(note)) {
       const notes = this.indexes[tier].get(key);
       notes?.delete(note.relativePath);
-      if (notes?.size === 0) {
-        this.indexes[tier].delete(key);
-      }
     }
   }
 
```

### Sabotage 71: SPACE, OPTIONAL_SPACE

```diff
diff --git a/src/markdown/html.ts b/src/markdown/html.ts
index 15a6aa0..0fdc28b 100644
--- a/src/markdown/html.ts
+++ b/src/markdown/html.ts
@@ -1,6 +1,6 @@
 const TAG_NAME = '[A-Za-z][A-Za-z0-9-]*';
-const SPACE = '(?:[ \\t]+(?:\\n[ \\t]*)?|\\n[ \\t]*)';
-const OPTIONAL_SPACE = '[ \\t]*(?:\\n[ \\t]*)?';
+const SPACE = '(?:[ \\t]+\\n?[ \\t]*|\\n[ \\t]*)';
+const OPTIONAL_SPACE = '[ \\t]*\\n?[ \\t]*';
 const ATTRIBUTE_VALUE = `(?:[^"'=<>\`\\x00-\\x20]+|'[^']*'|"[^"]*")`;
 const ATTRIBUTE = `${SPACE}[A-Za-z_:][A-Za-z0-9_.:-]*(?:${OPTIONAL_SPACE}=${OPTIONAL_SPACE}${ATTRIBUTE_VALUE})?`;
 const OPEN_TAG = `<${TAG_NAME}(?:${ATTRIBUTE})*${OPTIONAL_SPACE}/?>`;
```

### Sabotage 72: collector

```diff
diff --git a/src/knowledge/wiki-links.ts b/src/knowledge/wiki-links.ts
index d88d27e..b91b003 100644
--- a/src/knowledge/wiki-links.ts
+++ b/src/knowledge/wiki-links.ts
@@ -78,8 +78,9 @@ class WikiLinkCollector {
           break;
         case 'list':
           for (const item of [...block.children].reverse()) {
-            for (const child of [...item.children].reverse()) {
-              pending.push(child);
+            const first = item.children[0];
+            if (first !== undefined) {
+              pending.push(first);
             }
           }
           break;
```

### Sabotage 73: planRename

```diff
diff --git a/src/engine/synora-engine.ts b/src/engine/synora-engine.ts
index a1f6201..975b6cd 100644
--- a/src/engine/synora-engine.ts
+++ b/src/engine/synora-engine.ts
@@ -339,7 +339,11 @@ export class SynoraEngine implements SynoraApi {
       ...new Set(
         this.state
           .links()
-          .filter(({ link }) => link.status === 'resolved' && link.target === from)
+          .filter(({ link }) =>
+            link.status === 'resolved'
+              ? link.target === from
+              : link.status === 'ambiguous' && link.candidates.includes(from),
+          )
           .map(({ occurrence }) => occurrence.source)
           .filter((source) => source !== from),
       ),
```

### Sabotage 74: apply

```diff
diff --git a/src/engine/knowledge-graph.ts b/src/engine/knowledge-graph.ts
index 6473049..ea723b8 100644
--- a/src/engine/knowledge-graph.ts
+++ b/src/engine/knowledge-graph.ts
@@ -95,7 +95,9 @@ export class KnowledgeGraph {
         this.graph.replaceNote(note.relativePath, note);
       }
       this.resolver.addNote(note);
-      this.tags.set(note.relativePath, note.tags);
+      if (note.tags.length > 0) {
+        this.tags.set(note.relativePath, note.tags);
+      }
       this.collectNames(changedNames, previous, note);
     }
     for (const note of ordered) {
```

### Sabotage 75: shared

```diff
diff --git a/src/graph/tag-relations.ts b/src/graph/tag-relations.ts
index 8dfc1a8..197a14c 100644
--- a/src/graph/tag-relations.ts
+++ b/src/graph/tag-relations.ts
@@ -82,7 +82,7 @@ export class TagIndex {
       return [];
     }
     const [smaller, larger] = left.size <= right.size ? [left, right] : [right, left];
-    return [...smaller].filter((tag) => larger.has(tag)).sort(compareNoteIds);
+    return [...smaller].filter((tag) => larger.has(tag)).sort((x, y) => x.localeCompare(y));
   }
 
   *relations(minShared: number): Generator<TagRelation, void, undefined> {
```

### Sabotage 76: runCli

```diff
diff --git a/src/cli/cli.ts b/src/cli/cli.ts
index 69b441d..8079279 100644
--- a/src/cli/cli.ts
+++ b/src/cli/cli.ts
@@ -193,7 +193,7 @@ export async function runCli(
     output.out(HELP);
     return help ? EXIT_OK : EXIT_USAGE;
   }
-  if (dir === '' || positionals.slice(1).some((value) => value === '')) {
+  if (dir === '' || positionals.slice(2).some((value) => value === '')) {
     return usageError(output, 'a directory or note argument must not be empty');
   }
   if (name === 'open') {
```

### Sabotage 77: TagIndex.related

```diff
diff --git a/src/graph/tag-relations.ts b/src/graph/tag-relations.ts
index 8dfc1a8..07f9f2e 100644
--- a/src/graph/tag-relations.ts
+++ b/src/graph/tag-relations.ts
@@ -71,7 +71,7 @@ export class TagIndex {
     return [...counts]
       .filter(([, count]) => count >= minShared)
       .map(([other]) => other)
-      .sort(compareNoteIds)
+      .sort((a, b) => a.localeCompare(b))
       .map((other) => ({ noteId: other, sharedTags: this.shared(noteId, other) }));
   }
 
```

### Sabotage 78: htmlCanEnd

```diff
diff --git a/src/markdown/inline-parser.ts b/src/markdown/inline-parser.ts
index 6f19a98..54982a3 100644
--- a/src/markdown/inline-parser.ts
+++ b/src/markdown/inline-parser.ts
@@ -80,7 +80,6 @@ class InlineParser {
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
+    return value.includes(terminator, this.position + 1);
   }
 
   private runLength(from: number): number {
```

## Appendix C: Hypothesis and Check Tests

Every hypothesis test fails on the graded commit for the reason that the finding states (hypothesis tests H11 and H13 skip in the cases that Bugs 11 and 13 describe). Every check test passes on the graded commit and fails on its sabotage. Our ids are in the file names and in the titles of the check tests: when you keep a test, name it by what it checks and drop our id. To run a test, copy its file into `tests/` and run `npx vitest run tests/<file>`.

### Hypothesis test H3b (Bug 3): `tests/h03b-rejected-rename-leaves-no-folders.test.ts`

```ts
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { RenameError, SynoraEngine } from '../src/index.js';

it('a rename that is rejected for a folder name that is too long leaves the folder tree as it was', async () => {
  const root = await mkdtemp(join(tmpdir(), 'synora-h3b-'));
  try {
    await writeFile(join(root, 'A.md'), 'a\n');
    await writeFile(join(root, 'B.md'), '[[A]]\n');
    const engine = new SynoraEngine();
    await engine.build(root);
    const before = (await readdir(root, { recursive: true })).sort();

    const rename = engine.renameNote('A.md', `p/q/${'a'.repeat(300)}/r.md`);

    await expect(rename).rejects.toMatchObject({ reason: 'invalid-path' });
    await expect(rename).rejects.toBeInstanceOf(RenameError);
    expect((await readdir(root, { recursive: true })).sort()).toEqual(before);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
```

### Hypothesis test H9 (Bug 9): `tests/h09-update-argument-snapshot.test.ts`

```ts
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { SynoraEngine } from '../src/index.js';
import type { FileChanges } from '../src/index.js';

let directory = '';

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'synora-h9-'));
  await writeFile(join(directory, 'A.md'), 'a');
});

afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

it('update() applies the changes that were listed when it was called', async () => {
  const engine = new SynoraEngine();
  await engine.build(directory);
  await writeFile(join(directory, 'B.md'), '[[A]]');
  const pending: FileChanges = { added: ['B.md'], modified: [], deleted: [] };

  const done = engine.update(pending);
  pending.added.length = 0;
  await done;

  expect(engine.getNotes().map((note) => note.id)).toEqual(['A.md', 'B.md']);
});
```

### Hypothesis test H10 (Bug 10): `tests/h10-elementary-cycles-large-hub.test.ts`

```ts
import { expect, it } from 'vitest';
import { GraphAnalysis } from '../src/graph/graph-analysis.js';
import { GraphModel } from '../src/graph/graph-model.js';

it('iterateElementaryCycles() lists the first two cycles of a hub with 150,000 two-way neighbours', () => {
  const graph = new GraphModel<null>();
  graph.addNote('z-hub.md', null);
  for (let index = 0; index < 150_000; index++) {
    const id = `s${String(index).padStart(7, '0')}.md`;
    graph.addNote(id, null);
    graph.addEdge(id, 'z-hub.md');
    graph.addEdge('z-hub.md', id);
  }

  const cycles = new GraphAnalysis(graph).iterateElementaryCycles();

  expect(cycles.next().value).toEqual(['s0000000.md', 'z-hub.md', 's0000000.md']);
  expect(cycles.next().value).toEqual(['s0000001.md', 'z-hub.md', 's0000001.md']);
});
```

### Hypothesis test H11 (Bug 11): `tests/h11-update-keeps-invalid-id-diagnostic.test.ts`

```ts
import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { SynoraEngine } from '../src/index.js';

const runsAsRoot = process.getuid?.() === 0;

it.skipIf(runsAsRoot)(
  'update() keeps the invalid-note-id diagnostic of a file that still exists, or rejects',
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'synora-h11-'));
    try {
      await mkdir(join(root, 'locked'));
      await writeFile(join(root, 'A.md'), 'a');
      await writeFile(join(root, 'locked', 'bad\\name.md'), 'x');
      const engine = new SynoraEngine();
      await engine.build(root);
      expect(engine.getDiagnostics().map((diagnostic) => diagnostic.kind)).toEqual([
        'invalid-note-id',
      ]);
      await chmod(join(root, 'locked'), 0o000);
      await writeFile(join(root, 'A.md'), 'a2');

      let rejected = false;
      try {
        await engine.update({ added: [], modified: ['A.md'], deleted: [] });
      } catch {
        rejected = true;
      }

      if (!rejected) {
        expect(engine.getDiagnostics().map((diagnostic) => diagnostic.kind)).toEqual([
          'invalid-note-id',
        ]);
      }
    } finally {
      await chmod(join(root, 'locked'), 0o755).catch(() => undefined);
      await rm(root, { recursive: true, force: true });
    }
  },
);
```

### Hypothesis test H12 (Bug 12): `tests/h12-write-failed-names-the-failed-file.test.ts`

```ts
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { RenameError, SynoraEngine } from '../src/index.js';

const reads = vi.hoisted(() => ({ counts: new Map<string, number>(), armed: false }));

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  return {
    ...actual,
    readFile: async (...args: Parameters<typeof actual.readFile>) => {
      const path = String(args[0]);
      const count = (reads.counts.get(path) ?? 0) + 1;
      reads.counts.set(path, count);
      if (reads.armed && path.endsWith('S.md') && count === 2) {
        throw Object.assign(new Error('injected read failure'), { code: 'EIO' });
      }
      return actual.readFile(...args);
    },
  };
});

it('details of write-failed name the file on which the update after the writes failed', async () => {
  const root = await mkdtemp(join(tmpdir(), 'synora-h12-'));
  try {
    await writeFile(join(root, 'A.md'), 'a\n');
    await writeFile(join(root, 'S.md'), '[[A]]\n');
    const engine = new SynoraEngine();
    await engine.build(root);
    reads.counts.clear();
    reads.armed = true;

    const rename = engine.renameNote('A.md', 'Z.md');
    await expect(rename).rejects.toBeInstanceOf(RenameError);
    await expect(rename).rejects.toMatchObject({ reason: 'write-failed', details: ['S.md'] });
  } finally {
    reads.armed = false;
    await rm(root, { recursive: true, force: true });
  }
});
```

### Hypothesis test H13 (Bug 13): `tests/h13-build-with-a-name-that-is-not-utf8.test.ts`

```ts
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { ScanError, SynoraEngine } from '../src/index.js';

it('build() of a folder with a file name that is not valid UTF-8 does not report not-found', async ({
  skip,
}) => {
  const directory = mkdtempSync(join(tmpdir(), 'synora-h13-'));
  try {
    writeFileSync(join(directory, 'A.md'), 'a');
    writeFileSync(join(directory, 'B.md'), '[[A]]');
    try {
      const name = Buffer.concat([
        Buffer.from(`${directory}/K`),
        Buffer.from([0xff]),
        Buffer.from('k.md'),
      ]);
      writeFileSync(name, 'x [[A]]');
    } catch {
      skip('this file system refuses a file name that is not valid UTF-8');
    }
    const engine = new SynoraEngine();

    const outcome = await engine.build(directory).then(
      () => 'built',
      (error: unknown) => (error instanceof ScanError ? error.reason : 'other error'),
    );

    expect(outcome).toMatch(/^(built|unreadable)$/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
```

### Check test for sabotage 63: `tests/check-63.test.ts`

```ts
import { chmod, rm } from 'node:fs/promises';
import { afterEach, describe, expect, it } from 'vitest';
import { RenameError, SynoraEngine } from '../src/index.js';
import { filesOf, stateOf, vaultWith } from './engine/support/vault-files.js';

const roots: string[] = [];
const runsAsRoot = process.getuid?.() === 0;

afterEach(async () => {
  for (const root of roots.splice(0)) {
    await chmod(root, 0o755).catch(() => undefined);
    await rm(root, { recursive: true, force: true });
  }
});

describe('check 63: the undo step of deleteFile exists only if the deletion happened', () => {
  it.skipIf(runsAsRoot)(
    'a failed deletion of the old note reports write-failed, not rollback-failed',
    async () => {
      const root = await vaultWith({
        'A.md': 'Note A\n',
        'Link.md': 'See [[A]].\n',
        'sub/.keep.md': 'x\n',
      });
      roots.push(root);
      const engine = new SynoraEngine();
      await engine.build(root);
      const bytes = await filesOf(root);
      const state = stateOf(engine);
      await chmod(root, 0o555);

      const error: unknown = await engine
        .renameNote('A.md', 'sub/B.md')
        .catch((caught: unknown) => caught);
      await chmod(root, 0o755);

      expect(error).toBeInstanceOf(RenameError);
      expect(error).toMatchObject({ reason: 'write-failed', details: ['A.md'] });
      expect(await filesOf(root)).toEqual(bytes);
      expect(stateOf(engine)).toEqual(state);
    },
  );
});
```

### Check test for sabotage 67: `tests/check-67.test.ts`

```ts
import { rm } from 'node:fs/promises';
import { afterEach, expect, it } from 'vitest';
import { SynoraEngine } from '../src/index.js';
import { vaultWith } from './engine/support/vault-files.js';

const roots: string[] = [];
afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

// The directory listing of Node is sorted by UTF-8 bytes, NoteId order is by UTF-16 code units: a name with a
// supplementary-plane character (U+1F600, UTF-16 D83D DE00) sorts BEFORE one with U+FF5E in NoteId order,
// but AFTER it in the listing. Names with a backslash are invalid ids.
it('check 67: invalid-note-id diagnostics are in NoteId (UTF-16 code unit) order, not in directory-listing order', async () => {
  const root = await vaultWith({
    'Ok.md': 'ok\n',
    'a\\\uFF5E.md': 'x\n',
    'a\\\u{1F600}.md': 'x\n',
  });
  roots.push(root);
  const engine = new SynoraEngine();
  await engine.build(root);
  const sources = engine
    .getDiagnostics()
    .filter((d) => d.kind === 'invalid-note-id')
    .map((d) => d.source);
  expect(sources).toEqual(['a\\\u{1F600}.md', 'a\\\uFF5E.md']);
});
```

### Check test for sabotage 73: `tests/check-73.test.ts`

```ts
import { rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { SynoraEngine } from '../src/index.js';
import { vaultWith } from './engine/support/vault-files.js';

const roots: string[] = [];
afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

it('check 73: a file whose link is ambiguous is not a link source of the renamed note, so its change on disk does not block the rename', async () => {
  const root = await vaultWith({
    'x/A.md': 'first A\n',
    'z/A.md': 'second A\n',
    'C.md': 'ambiguous [[A]]\n',
  });
  roots.push(root);
  const engine = new SynoraEngine();
  await engine.build(root);
  expect(engine.getLinks()[0]?.status).toBe('ambiguous');
  await writeFile(join(root, 'C.md'), 'changed after the build [[A]]\n');

  const result = await engine.renameNote('x/A.md', 'y/A.md');

  expect(result.rewritten).toEqual([]);
  expect(engine.getNotes().map((n) => n.id)).toEqual(['C.md', 'y/A.md', 'z/A.md']);
});
```

### Check test for sabotage 77: `tests/check-77.test.ts`

```ts
import { describe, expect, it } from 'vitest';
import { TagIndex } from '../src/graph/tag-relations.js';

describe('check-77: related notes come in NoteId order (UTF-16 code units)', () => {
  it('lists B.md before a.md', () => {
    const index = new TagIndex();
    index.set('c.md', ['t']);
    index.set('a.md', ['t']);
    index.set('B.md', ['t']);
    expect(index.related('c.md', 1).map((related) => related.noteId)).toEqual(['B.md', 'a.md']);
    expect([...index.relations(1)].map((relation) => relation.notes)).toEqual([
      ['B.md', 'a.md'],
      ['B.md', 'c.md'],
      ['a.md', 'c.md'],
    ]);
  });
});
```

### Check test for sabotage 78: `tests/check-78.test.ts`

```ts
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseMarkdown } from '../src/markdown/markdown-parser.js';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('check-78: an unclosed "<" in a paragraph does not start a new search for its terminator', () => {
  it('calls indexOf, includes and search for ">" at most 5 times in 2,000 "<"', () => {
    const spies = [
      vi.spyOn(String.prototype, 'indexOf'),
      vi.spyOn(String.prototype, 'includes'),
      vi.spyOn(String.prototype, 'search'),
    ];
    parseMarkdown('<'.repeat(2000));
    const scans = spies.reduce(
      (sum, spy) => sum + spy.mock.calls.filter((args) => args[0] === '>').length,
      0,
    );
    // the code searches for '>' once, with lastIndexOf, which this test does not count; a search at each '<' would give 2,000 calls, so at most 5 leaves slack
    expect(scans).toBeLessThanOrEqual(5);
  });
});
```

