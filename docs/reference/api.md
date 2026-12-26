# TypeScript API reference

The TypeScript API exposes the core engine (`SynoraEngine`) to your own tools.
It ships in the `synora` npm package together with the CLI; the desktop app is
not part of it.

## Installation

The npm package is planned for v0.2.0-beta.0 and is not published yet; it
follows the v0.2.0-beta.0 desktop prerelease on GitHub Releases as
`synora@beta`. Once it is published, install it in your project:

```sh
npm install synora@beta
```

- Node.js 22.12 or newer (`engines.node` is `>=22.12.0`). CI checks the package
  on Node.js 22.12.0, 22 and 24.
- The package is ESM with type declarations.
  `import { SynoraEngine } from 'synora'` works from ESM and from TypeScript
  with `NodeNext` or `Bundler` module resolution; `require('synora')` returns the same exports through
  Node's `require(esm)`. `synora/package.json` is exported too.
- Its only runtime dependency is `yaml`. Installing it never installs Electron,
  React or the graph libraries, and it runs no install scripts.
- The engine is Node-only: it reads the vault with `node:fs`. It loads the
  Unicode 18.0.0 tables from `data/ucd/18.0.0/` (`UnicodeData.txt`,
  `DerivedNormalizationProps.txt`), searching upwards from the directory of the
  compiled module. If you bundle synora into another file, copy `data/ucd/`
  into a directory at or above the bundled module, or the first normalization
  fails with `Unicode 18.0.0 data (data/ucd/18.0.0) not found above <dir>`.

Until the package is published, build a checkout as shown below, or run
`npm link` in the built checkout and `npm link synora` in your project.

## Stability

synora is 0.x. A minor version (for example 0.2 to 0.3) may change the public
API. The public API is what `src/index.ts` exports and the types reachable from
it. `SynoraEngineOptions.parse` and the internal types reachable through it
(`ScannedFile`, `KnowledgeNote` and the parser output types) are experimental
and may change in any 0.x release. The Markdown syntax tree is internal and not
exported.

## Quick start

From the root of a synora checkout, run `npm ci` and `npm run build` with
Node.js 22.12 or later. Save this example as `quick-start.mjs` in the repository
root and run `node quick-start.mjs`. With the npm package installed, the same
code runs in any project (use your own vault path).

<!-- doc-example id=quick-start output -->

```js
import { SynoraEngine } from 'synora';

const engine = new SynoraEngine();
await engine.build('./examples/notes');

console.log(engine.getNotes().length); // 7
console.log(engine.getProblemLinks().length); // 2
console.log(engine.findShortestPath('Graph.md', 'Index.md'));
// ['Graph.md', 'CS/Algorithms.md', 'Index.md']
```

Within the checkout, Node resolves `'synora'` through the package's `exports`
entry to `dist/index.js`, and TypeScript reads `dist/index.d.ts`. You can also
run [the existing example](../../examples/quick-start.mjs) with
`node examples/quick-start.mjs`, which imports the build by relative path.

The `update` and `renameNote` examples are standalone `.mjs` files. Every other
snippet is independent of earlier sections and assumes only the `engine` built
on `./examples/notes` above (or builds its own engine on `./examples/cs-vault`
when shown). To run any TypeScript snippet, paste it into `demo.mts` after the
quick start, then compile and run:

```sh
npx tsc --strict --target ES2022 --module NodeNext --rootDir . demo.mts
node demo.mjs
```

A checkout already has TypeScript. In your own project, run
`npm install --save-dev typescript` first; without it, `npx tsc` offers to
install the unrelated, deprecated `tsc` package.

Examples assume the [repository vaults](../guides/getting-started.md#example-vaults)
are unchanged.

## API overview

[`SynoraApi`](../../src/types/api.ts) defines the interface for the first
column; use it as a parameter type when a function needs only those operations.
[`SynoraEngine`](../../src/engine/synora-engine.ts) implements `SynoraApi` and
adds the members in the second column. Import types with `import type`. The
[package entry point](../../src/index.ts) lists all public exports.

| `SynoraApi`                                                                                                                                                          | Additional `SynoraEngine` members                                                                                       |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| [build](#build), [update](#update)                                                                                                                                   | [constructor and excludedDirectories](#constructor-and-configuration), [renameNote](#renamenote)                        |
| [getNotes](#getnotes), [getLinks](#getlinks), [getProblemLinks](#getproblemlinks)                                                                                    | [getDiagnostics](#getdiagnostics)                                                                                       |
| [getEdges](#getedges), [getIncoming](#getincoming), [getOutgoing](#getoutgoing), [getDegree](#getdegree)                                                             | [getPageRank](#getpagerank)                                                                                             |
| [findShortestPath](#findshortestpath), [getIsolatedNotes](#getisolatednotes), [getWeaklyConnectedComponents](#getweaklyconnectedcomponents), [findCycle](#findcycle) | [getStronglyConnectedComponents](#getstronglyconnectedcomponents), [iterateElementaryCycles](#iterateelementarycycles)  |
|                                                                                                                                                                      | [iterateTagRelations](#iteratetagrelations), [getTagRelatedNotes](#gettagrelatednotes), [getSharedTags](#getsharedtags) |

[Public types](#public-types) · [Constants](#constants) ·
[Errors and diagnostics](#errors-and-diagnostics) ·
[Behavioral guarantees and limitations](#behavioral-guarantees-and-limitations)

For example, a function that lists notes with no backlinks can accept
any implementation of `SynoraApi`. Calling `getPageRank()` inside it would
require a wider type such as `SynoraEngine`.

<!-- doc-example after=quick-start output -->

```ts
import type { NoteId, SynoraApi } from 'synora';

function withoutBacklinks(api: SynoraApi): NoteId[] {
  return api
    .getNotes()
    .filter(({ id }) => api.getDegree(id).inDegree === 0)
    .map(({ id }) => id);
}

console.log(withoutBacklinks(engine).length); // 4
```

## Core concepts

### NoteId

A `NoteId` is a string such as `CS/Algorithms.md`. Pass the exact `id` returned
by [getNotes](#getnotes) to query methods; a title, alias, or absolute path will
not match. While the resolver normalizes wiki-link targets for matching, query
methods compare IDs exactly, including letter case and Unicode spelling.

IDs are relative to the vault root, with `/` path separators and a lowercase
`.md` extension after a nonempty stem. Empty segments, `.`, `..`, backslashes,
CR, LF, NUL, and unpaired UTF-16 surrogates are invalid. Sorted IDs use
ascending UTF-16 code-unit order throughout this reference.

### Links and edges

Each wiki-link occurrence has a source and a resolution status. Only
resolved links create edges. For example, if `A.md` contains `[[B]]`,
`[[B|details]]` and `[[Missing]]`, and only `B.md` exists alongside it,
`getLinks()` returns three entries and `getEdges()` returns one.

```mermaid
graph LR
  A["A.md"] -->|"2 resolved links, 1 edge"| B["B.md"]
```

A path can follow that edge from A to B. A path back requires a link in
the other direction or a route through other notes. [Tag relations](#tag-relations)
don't contribute edges. See [syntax and resolution](syntax.md) for matching rules.

### Before the first build

A new engine starts with an empty graph: collection queries return empty arrays,
both generators yield nothing, `findCycle()` returns `null`, and
[PageRank](#getpagerank) reports convergence in zero iterations. Queries
requiring an ID throw `UnknownNoteError`, and options are still validated. A
successful build of an empty directory produces the same query results while
enabling updates and renames.

## Constructor and configuration

`new SynoraEngine(options?: SynoraEngineOptions)`

Construction performs no file I/O. Options apply to every vault you build
on this instance.

| `SynoraEngineOptions` field                    | Default         | Behavior                                                                                                                                     |
| ---------------------------------------------- | --------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `excludedDirectories?: readonly string[]`      | `[]`            | Skip exact, case-sensitive directory names at any depth. Hidden directories are included by default.                                         |
| `parse?: (file: ScannedFile) => KnowledgeNote` | Built-in parser | Experimental (see [Stability](#stability)). Synchronous override, primarily for tests. It also runs during rename planning and verification. |

An exclusion must be a single nonempty name other than `.` or `..` and contain
no slash, backslash, or NUL; invalid names throw `TypeError` during
construction. The `engine.excludedDirectories` getter exposes the engine's
internal set as `ReadonlySet<string>`, so treat it as read-only.

<!-- doc-example after=quick-start output -->

```ts
const filtered = new SynoraEngine({ excludedDirectories: ['.git', '.trash'] });
console.log(filtered.excludedDirectories.has('.trash')); // true
```

`ScannedFile`, `KnowledgeNote` and the getter alias `ExcludedDirectories`
are internal declaration names. Derive the callback type from the public
option if you need it.

<!-- doc-example -->

```ts
import type { SynoraEngineOptions } from 'synora';

type Parser = NonNullable<SynoraEngineOptions['parse']>;
type ParserInput = Parameters<Parser>[0];
type ParserOutput = ReturnType<Parser>;
```

The input contains `relativePath`, `fileName` and decoded `content`.
Keep the path and filename intact and return the title, aliases, tags,
wiki-link occurrences and diagnostics described by the
[parser types](../../src/knowledge/types.ts). Use a deterministic parser
and keep its returned objects unchanged.

## Building and updating

The following methods return promises. Await each one before reading its
results. [Queue behavior](#behavioral-guarantees-and-limitations) matters
if you start another operation before the first finishes.

### build

`build(directory: string): Promise<void>`

Index a directory recursively. Relative paths resolve against the process
working directory. The scanner reads regular `.md` files as UTF-8, removes
a leading byte order mark (BOM) from parser input and skips symbolic links
inside the tree. A root that points to a directory through a symlink is
accepted. Invalid Markdown paths produce [diagnostics](#getdiagnostics).

Success replaces the previous root and graph. A scan failure rejects with
`ScanError` and leaves the previous state intact. Exceptions from a custom parser also reject
the build. The engine doesn't watch for later changes.

### update

`update(changes: FileChanges): Promise<void>`

Report changes **after** writing them to disk. Supply all three arrays,
using empty arrays for categories with no changes. The method only
changes the in-memory index.

| `FileChanges` field  | How the engine applies it                                                              |
| -------------------- | -------------------------------------------------------------------------------------- |
| `added: string[]`    | Read and index each supplied ID, replacing an existing entry if present.               |
| `modified: string[]` | Same handling as `added`, including indexing a previously unknown file.                |
| `deleted: string[]`  | Drop the ID without deleting or checking the file on disk. Unknown IDs have no effect. |

The engine parses each selected added or modified file once and rechecks
dependent links from memory. Report an external move as a deletion and
an addition. To rewrite links on disk, use [renameNote](#renamenote).

- Before a successful build, the promise rejects with `UnsupportedOperationError`.
- Invalid IDs and duplicates within or across arrays reject with `TypeError`
  before any reads.
- A missing or unreadable changed file rejects with `ScanError`. Use the
  actual spelling on disk, even on a case-insensitive volume. Failed reads
  leave the previous graph intact.
- Excluded paths, symlinks and non-file entries count as absent. An existing
  entry for such a path drops out of the index.

The engine reads `changes` when the queued operation starts rather than
snapshotting the arrays at the call site, so even a synchronous
`changes.deleted.push(id)` right after `update(changes)` can affect that update.
Keep the object and arrays unchanged until the promise settles, or pass copies
such as `engine.update(structuredClone(changes))` if a watcher reuses a buffer.
Do not rely on when `update()` reads `changes`.

This standalone example modifies a temporary copy. It adds a second link
to an existing target. The link count increases while the edge count stays
the same.

<!-- doc-example output -->

```js
import { appendFile, cp, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SynoraEngine } from 'synora';

const root = await mkdtemp(join(tmpdir(), 'synora-update-'));
try {
  await cp('./examples/notes', root, { recursive: true });
  const engine = new SynoraEngine();
  await engine.build(root);
  await appendFile(join(root, 'Index.md'), '\nSee also [[Algorithms]].\n');
  await engine.update({ added: [], modified: ['Index.md'], deleted: [] });
  console.log(engine.getLinks().length, engine.getEdges().length); // 8 5
} finally {
  await rm(root, { recursive: true, force: true });
}
```

### renameNote

`renameNote(from: NoteId, to: NoteId): Promise<RenameResult>`

Move an indexed file and update references across the vault. Unlike
`update()`, this operation **writes to disk**. Back up important files
and pause other writers. The engine requires a successful build and
checks the source ID before validating the destination.

1. Read the original and the indexed notes linking to it. Compare their
   parsed state with the index and simulate resolution after the move.
   An existing target spelling stays intact if it still resolves to the
   moved note. Otherwise the engine tries a new name or relative path,
   keeping the heading and label. This includes self-links.
2. Reject a plan that would change the meaning of other links, even if it
   would fix a missing link or change the candidates of an ambiguous one.
3. Create missing parent directories and the destination file, replace
   referring files, remove the original and update the index. For a
   case-only rename on a case-insensitive filesystem, the engine can park
   the original under a temporary name in the same folder.

The destination keeps the original permission bits, UTF-8 BOM, and line endings.
Referring files are replaced individually, including files whose link text stays
unchanged. Because the destination is created exclusively and written afterward,
another reader can observe a partially written file, and the move as a whole is
not atomic.

[`RenameResult`](#rename-results) lists only occurrences whose text changed.
For self-links, `source` is the new ID. The following standalone example
moves a copy of `CS/Algorithms.md`. It leaves the temporary vault available
for inspection if the operation fails.

<!-- doc-example output -->

```js
import { cp, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { RenameError, SynoraEngine } from 'synora';

const root = await mkdtemp(join(tmpdir(), 'synora-rename-'));
await cp('./examples/notes', root, { recursive: true });
const engine = new SynoraEngine();
await engine.build(root);

try {
  const result = await engine.renameNote('CS/Algorithms.md', 'Topics/Methods.md');
  console.log(result.rewritten.length); // 2
  console.log(engine.findShortestPath('Graph.md', 'Index.md'));
  // ['Graph.md', 'Topics/Methods.md', 'Index.md']
} catch (error) {
  console.error('Inspect the copy at', root);
  if (error instanceof RenameError) {
    console.error(error.reason, error.details);
  }
  throw error;
}
await rm(root, { recursive: true, force: true });
```

The two edits are `[[CS/Algorithms]]` → `[[Topics/Methods]]` in `Graph.md`
and `[[Algorithms]]` → `[[Methods]]` in `Index.md`.

#### Recover from a failed rename

The promise can reject with `UnsupportedOperationError`, `UnknownNoteError`,
`ScanError`, or [RenameError](#renameerror). After a write or indexing failure,
the engine attempts to undo recorded steps in reverse order. Even after a
successful rollback, the index can be stale if another program edited a file.

If `reason === 'rollback-failed'`, the in-memory index may disagree with the
vault. Stop issuing mutations, save `details` and `cause`, back up the affected
files, and inspect both paths, the referring notes, and any hidden
`.synora-rename` files (the destination or a parked file may hold the only
surviving copy). Reconcile the files on disk first, then run
`await engine.build(root)` and check [getProblemLinks](#getproblemlinks).
Rebuilding indexes what is on disk and cannot restore lost content; a process
crash can also interrupt the move before rollback runs.

## Notes and links

### getNotes

`getNotes(): NoteInfo[]`

List every indexed note, including isolated notes, sorted by ID.
`id` and `path` contain the same root-relative string. `fileName` includes
the extension. The title defaults to the filename without `.md` when
there's no valid frontmatter title.

<!-- doc-example after=quick-start output -->

```ts
for (const { id, title } of engine.getNotes()) {
  console.log(id, title);
}
// Includes: Graph.md Graph Theory
```

### getLinks

`getLinks(): LinkInfo[]`

Return every occurrence, ordered by source ID and then document position.
`text` contains the original brackets, heading and label. Narrow
[LinkInfo](#link-types) by `status` before reading `target` or `candidates`.

### getProblemLinks

`getProblemLinks(): LinkInfo[]`

Return only ambiguous and unresolved occurrences, in the same order as
`getLinks()`. The declared return type still includes the resolved variant.

<!-- doc-example after=quick-start output -->

```ts
for (const link of engine.getProblemLinks()) {
  if (link.status === 'ambiguous') {
    console.log(link.source, link.text, link.candidates);
  } else if (link.status === 'unresolved') {
    console.log(link.source, link.text);
  }
}
// Index.md [[Sorting#Quicksort|quicksort]] ['CS/Sorting.md', 'Sorting.md']
// Index.md [[Missing Note]]
```

### getDiagnostics

`getDiagnostics(): NoteDiagnostic[]`

Read nonfatal [metadata and path diagnostics](#diagnostic-types).
Entries for indexed notes come first, grouped by source ID. Skipped paths
follow in ID order. A later update rechecks previously skipped paths.
Run `build()` to discover new invalid paths. Broken wiki-links appear in
`getProblemLinks()` instead.

## Graph queries

Methods taking IDs throw [UnknownNoteError](#error-classes) for a missing
note. With two IDs, the first is checked first. Sort edge and neighbor
lists yourself if you need repeatable display order.

### getEdges

`getEdges(): GraphEdge[]`

Return one `{ from, to }` per directed pair, including self-links.
Insertion order can change after an update.

### getIncoming

`getIncoming(noteId: NoteId): NoteId[]`

Return distinct sources linking to the note. For example,
`engine.getIncoming('Index.md')` returns `['CS/Algorithms.md']`.

### getOutgoing

`getOutgoing(noteId: NoteId): NoteId[]`

Return distinct resolved targets. For example,
`engine.getOutgoing('Index.md').sort()` returns `['CS/Algorithms.md', 'Graph.md']`.

### getDegree

`getDegree(noteId: NoteId): DegreeInfo`

Count distinct incoming and outgoing edges. A self-link contributes one
to each count. `engine.getDegree('Index.md')` returns
`{ inDegree: 1, outDegree: 2 }`.

### findShortestPath

`findShortestPath(from: NoteId, to: NoteId): NoteId[] | null`

Find a directed path with the fewest edges using breadth-first search.
The result includes both endpoints. Equal known IDs return `[from]`, and
unreachable destinations return `null`. Do not depend on which path wins a tie.

In `./examples/notes`, `Graph.md` reaches `Index.md` in two edges through
`CS/Algorithms.md`, the reverse path `Index.md -> Graph.md` takes one edge, and
`Sorting.md` has no incoming edges (`null`):

```mermaid
graph LR
  Graph["Graph.md"] --> Alg["CS/Algorithms.md"]
  Alg --> Index["Index.md"]
  Alg --> Graph
  Index --> Alg
  Index --> Graph
  Sorting["Sorting.md"]
```

<!-- doc-example after=quick-start output values -->

```ts
engine.findShortestPath('Graph.md', 'Index.md');
// ['Graph.md', 'CS/Algorithms.md', 'Index.md']
engine.findShortestPath('Index.md', 'Graph.md');
// ['Index.md', 'Graph.md']
engine.findShortestPath('Index.md', 'Sorting.md');
// null
```

## Graph analysis

### getIsolatedNotes

`getIsolatedNotes(): NoteId[]`

Return IDs with zero incoming and outgoing degree, sorted by ID. A note
with only unresolved links and no backlinks qualifies. A self-loop
prevents isolation. The small vault has four isolated notes.

### getWeaklyConnectedComponents

`getWeaklyConnectedComponents(): NoteId[][]`

Group notes connected by paths when you ignore direction. Each isolated
note forms a singleton. Both component methods sort members by ID and
order groups by their smallest member.

### getStronglyConnectedComponents

`getStronglyConnectedComponents(): NoteId[][]`

Group notes that can reach each other along directed paths using iterative
Tarjan traversal. A singleton doesn't necessarily have a self-loop.
For the small vault, both component methods return five groups. The first
is `['CS/Algorithms.md', 'Graph.md', 'Index.md']`.

### findCycle

`findCycle(): NoteId[] | null`

Return one directed cycle or `null` if none exists. The first ID repeats at the
end, so a self-loop is `[id, id]`. The returned cycle does not have to be the
shortest or start at the smallest ID.

<!-- doc-example after=quick-start -->

```ts
const cycle = engine.findCycle();
if (cycle) console.log(cycle.join(' -> '));
// One possible result: CS/Algorithms.md -> Index.md -> CS/Algorithms.md
```

### iterateElementaryCycles

`iterateElementaryCycles(): Generator<NoteId[], void, undefined>`

The call takes a sorted adjacency snapshot. Advancing the synchronous
generator runs an iterative Johnson-style search. Each directed cycle
appears once, starting and ending at its smallest ID, with no repeated
interior vertices. Reverse directions count separately when they form
distinct cycles. Later updates don't change this iterator's snapshot.

The number of cycles can grow exponentially. Stop early to cap the number
of results you consume. A single `next()` can still take substantial time.

<!-- doc-example after=quick-start -->

```ts
let shown = 0;
for (const ids of engine.iterateElementaryCycles()) {
  console.log(ids.join(' -> '));
  if (++shown === 2) break;
}
```

### getPageRank

`getPageRank(options?: PageRankOptions): PageRankResult`

Compute ranks over unique directed edges, starting with uniform scores.
Each step spreads a note's contribution equally over its outgoing edges.
Notes with no outgoing edges redistribute their rank uniformly to all notes.

| `PageRankOptions` field  | Default | Accepted values                                        |
| ------------------------ | ------: | ------------------------------------------------------ |
| `damping?: number`       |  `0.85` | Probability of following a link, from 0 to 1 inclusive |
| `tolerance?: number`     | `1e-10` | Finite number greater than zero                        |
| `maxIterations?: number` |   `100` | Integer of at least 1                                  |

Invalid numeric options throw `RangeError`, even on an empty graph.
Omit unused fields. Explicit `undefined` overwrites a default during
option merging and fails validation. In JavaScript, validate incoming
types yourself. The current damping check can coerce nonnumeric inputs
such as `null` instead of rejecting them. Only numbers are supported.

`iterations` counts completed steps. `converged` becomes true when the sum
of absolute score changes is **strictly less than** `tolerance`. If the
limit is reached first, you get the last scores and `converged: false`.
An empty graph returns `{ ranks: [], iterations: 0, converged: true }`.

`ranks` follows ID order. Sort by descending score to show the highest
ranked notes first.

<!-- doc-example after=quick-start output -->

```ts
const { ranks, iterations, converged } = engine.getPageRank();
const top = ranks.sort((a, b) => b.rank - a.rank).slice(0, 3);
console.log(iterations, converged); // 32 true
console.log(top.map(({ noteId }) => noteId));
// ['CS/Algorithms.md', 'Graph.md', 'Index.md']
```

## Tag relations

These queries compare frontmatter tag strings exactly and count each
distinct tag once. Shared tags are sorted by UTF-16 code unit. Relations
are symmetric and independent of wiki-links.

`TagRelationOptions` has one field, `minSharedTags?: number`. It defaults
to `1` and must be an integer of at least 1. Both methods accepting this
option throw `RangeError` synchronously for an invalid threshold, before
checking a note ID or returning a generator.

### iterateTagRelations

`iterateTagRelations(options?: TagRelationOptions): Generator<TagRelation, void, undefined>`

Yield each qualifying pair of distinct IDs once, smaller ID first.
Pairs follow lexicographic order by first ID, then second ID. The generator
computes related notes one source at a time. Stop with `break` to avoid
collecting every pair when a common tag connects many notes.

Unlike the cycle iterator, this generator retains a reference to the tag
index. An intervening `update()` or `renameNote()` can mix already computed
pairs with new results. Finish iterating before mutating the engine or
start a fresh iterator afterward.

<!-- doc-example after=quick-start output -->

```ts
const cs = new SynoraEngine();
await cs.build('./examples/cs-vault');

for (const { notes, sharedTags } of cs.iterateTagRelations({ minSharedTags: 2 })) {
  console.log(notes, sharedTags);
  break;
}
// ['Algorithms/Divide and Conquer.md', 'Algorithms/Dynamic Programming.md']
// ['algorithms', 'paradigms']
```

### getTagRelatedNotes

`getTagRelatedNotes(noteId: NoteId, options?: TagRelationOptions): TagRelatedNote[]`

Return other qualifying notes in ID order, each with all shared tags.
An untagged note returns `[]`, and an unknown ID throws `UnknownNoteError`.

<!-- doc-example after=quick-start output -->

```ts
const cs = new SynoraEngine();
await cs.build('./examples/cs-vault');

const bfs = 'Graphs/Breadth-First Search.md';
const related = cs.getTagRelatedNotes(bfs, { minSharedTags: 2 });
console.log(related.map(({ noteId }) => noteId));
// ['Graphs/Depth-First Search.md', 'Graphs/Topological Sort.md']
```

### getSharedTags

`getSharedTags(a: NoteId, b: NoteId): string[]`

Return the sorted intersection for two distinct notes. Equal known IDs
return `[]` even when the note has tags. An unknown ID throws
`UnknownNoteError` before this equality check. To read a note's own tags,
use [getNotes](#getnotes).

<!-- doc-example after=quick-start output -->

```ts
const cs = new SynoraEngine();
await cs.build('./examples/cs-vault');

const bfs = 'Graphs/Breadth-First Search.md';
console.log(cs.getSharedTags(bfs, 'Graphs/Depth-First Search.md')); // ['graphs', 'traversal']
console.log(cs.getSharedTags(bfs, bfs)); // []
```

## Public types

The [method index](#api-overview) lists the members of `SynoraApi`.
See [NoteId](#noteid), [SynoraEngineOptions](#constructor-and-configuration),
[FileChanges](#update), [PageRankOptions](#getpagerank) and
[TagRelationOptions](#tag-relations) for input types and validation.

### Notes and edges

| Interface    | Fields                                                                                                   |
| ------------ | -------------------------------------------------------------------------------------------------------- |
| `NoteInfo`   | `id: NoteId`, `path: string`, `fileName: string`, `title: string`, `aliases: string[]`, `tags: string[]` |
| `GraphEdge`  | `from: NoteId`, `to: NoteId`                                                                             |
| `DegreeInfo` | `inDegree: number`, `outDegree: number`                                                                  |

Missing or invalid alias and tag lists default to `[]`. The built-in parser
preserves list order and duplicates in `NoteInfo`. Tag queries deduplicate
the values separately.

### Link types

`LinkInfo` is the union of the three interfaces below. Each includes
`source: NoteId` and `text: string`. `LinkStatus` is the union of the
three string literals in the middle column.

| Interface            | `status`       | Additional fields                                                  |
| -------------------- | -------------- | ------------------------------------------------------------------ |
| `ResolvedLinkInfo`   | `'resolved'`   | `target: NoteId`                                                   |
| `UnresolvedLinkInfo` | `'unresolved'` | None                                                               |
| `AmbiguousLinkInfo`  | `'ambiguous'`  | `candidates: NoteId[]` sorted by ID at the winning resolution tier |

### Rename results

| Interface       | Fields                                                     |
| --------------- | ---------------------------------------------------------- |
| `RenameResult`  | `from: NoteId`, `to: NoteId`, `rewritten: RewrittenLink[]` |
| `RewrittenLink` | `source: NoteId`, `before: string`, `after: string`        |

`before` and `after` include the complete wiki-link markup. Count entries
for occurrences, or distinct `source` values for notes with text edits.

### Analysis results

| Interface        | Fields                                                          |
| ---------------- | --------------------------------------------------------------- |
| `NoteRank`       | `noteId: NoteId`, `rank: number`                                |
| `PageRankResult` | `ranks: NoteRank[]`, `iterations: number`, `converged: boolean` |
| `TagRelation`    | `notes: [NoteId, NoteId]`, `sharedTags: string[]`               |
| `TagRelatedNote` | `noteId: NoteId`, `sharedTags: string[]`                        |

## Constants

`PAGE_RANK_DEFAULTS` is the exported defaults object for [getPageRank](#getpagerank).
TypeScript infers readonly literal properties. The object isn't frozen at
runtime. Spread it into a new object to override a value locally.

<!-- doc-example after=quick-start output -->

```ts
import { PAGE_RANK_DEFAULTS } from 'synora';

const estimate = engine.getPageRank({ ...PAGE_RANK_DEFAULTS, maxIterations: 1 });
console.log(estimate.iterations, estimate.converged); // 1 false
```

## Errors and diagnostics

### Diagnostic types

`NoteDiagnostic` is `Diagnostic & { source: NoteId }`. Each `Diagnostic`
has a `kind`, a `message: string` and a `span: { start: number; end: number }`.
Offsets count UTF-16 code units in the decoded text after BOM removal,
with a zero-based start and exclusive end. Use `text.slice(start, end)`
on that same text.

| `kind`                       | Meaning                                                                                                            |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `'yaml-syntax-error'`        | The YAML block couldn't be parsed or converted.                                                                    |
| `'unterminated-frontmatter'` | The opening delimiter has no closing line. The parser treats the file as body text.                                |
| `'metadata-not-a-mapping'`   | Frontmatter doesn't provide a mapping.                                                                             |
| `'invalid-field-type'`       | `field: MetadataField` identifies the rejected field. Other valid fields remain available.                         |
| `'invalid-note-id'`          | `source` contains the skipped relative path, even though it isn't a usable ID. The span is `{ start: 0, end: 0 }`. |

`MetadataField` is `'title' | 'aliases' | 'tags'`. Only the invalid-field
variant includes `field`. Use `kind` for branching and `message` for display.

### Error classes

Each of the four error classes extends `Error`. Use `instanceof` and the fields below
to handle errors. Synchronous queries throw directly. Catch mutation
failures around the `await` expression.

| Constructor                                                                                      | Readonly fields and meaning                                                                                                        |
| ------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| `new ScanError(path: string, reason: ScanErrorReason, cause: unknown)`                           | `path` and `reason` identify a scan or read failure. Inspect the inherited `cause` when available.                                 |
| `new UnknownNoteError(noteId: NoteId)`                                                           | `noteId` identifies the missing note in a query or rename source.                                                                  |
| `new UnsupportedOperationError(operation: string, reason: string)`                               | `operation` is `'update'` or `'renameNote'` when no build has succeeded. The reason appears in the message.                        |
| `new RenameError(reason: RenameErrorReason, details: readonly string[], options?: ErrorOptions)` | `reason` classifies the failure. `details` can include paths, links or recovery instructions. `cause` may hold the original error. |

`ScanErrorReason` is `'not-found' | 'not-a-directory' | 'unreadable'`.
The last value covers other filesystem errors. Before a rename, a missing
indexed source file can therefore produce `ScanError` even though its ID
is known.

### RenameError

`RenameErrorReason` has the following values. Some checks run again during
writes. A reason alone doesn't establish whether a write was attempted.

| Reason                   | Meaning                                                                                      |
| ------------------------ | -------------------------------------------------------------------------------------------- |
| `'invalid-path'`         | Invalid destination ID or a path the filesystem reports as too long.                         |
| `'same-path'`            | Source and destination IDs are identical.                                                    |
| `'destination-exists'`   | The target is indexed or occupied on disk.                                                   |
| `'destination-excluded'` | The path enters an excluded directory or a parent isn't a real directory.                    |
| `'stale-note'`           | A parsed note differs from the index or a referring file changed during replacement.         |
| `'not-utf8'`             | A file to move or rewrite can't round-trip through UTF-8.                                    |
| `'unaddressable'`        | No attempted spelling uniquely resolves to the moved note.                                   |
| `'unrepresentable'`      | Re-parsing an edit would change the occurrence count, target, heading or label unexpectedly. |
| `'meaning-changed'`      | A link would change resolution status, target or candidate set beyond the intended move.     |
| `'write-failed'`         | A write or final index update failed and recorded rollback steps reported no failures.       |
| `'rollback-failed'`      | At least one undo step failed. Follow the [recovery steps](#recover-from-a-failed-rename).   |

## Behavioral guarantees and limitations

- Each instance queues `build()`, `update()` and `renameNote()` in call order.
  Preconditions apply when an operation starts. You can queue an update
  behind a build. A rejection doesn't cancel later work, so a failed
  rebuild can leave a queued update targeting the previous vault.
- Synchronous reads don't wait for that queue. They see the last committed
  graph, even while a rename has already changed files on disk. Await the
  mutation to query its result. Separate engines don't coordinate writes.
- Query results are defensive copies, including nested arrays and diagnostic
  spans. Editing them doesn't change the index or files. This guarantee
  doesn't turn a [tag iterator](#iteratetagrelations) into a snapshot or
  freeze configuration objects.
- Rename checks compare parsed state during planning and recheck referring
  files during replacement, without locking the vault or rechecking every byte
  of the original immediately before deletion. Avoid concurrent edits. Referring
  files that are read-only, have extra hard links, or are owned by another user
  can prevent replacement. See
  [note renaming, atomic replacement, and rollback](../design/architecture.md#note-renaming-atomic-replacement-and-rollback)
  for implementation details.
