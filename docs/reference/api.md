# TypeScript API reference

Synora exports its public engine, types, and error classes from `src/index.ts`
(compiled to `dist/index.js` and `dist/index.d.ts`).

```ts
import {
  SynoraEngine,
  ScanError,
  UnknownNoteError,
  RenameError,
  UnsupportedOperationError,
  PAGE_RANK_DEFAULTS,
} from 'synora';
```

## `SynoraEngine`

### Constructor

```ts
new SynoraEngine(options?: SynoraEngineOptions)
```

```ts
interface SynoraEngineOptions {
  parse?: (file: ScannedFile) => KnowledgeNote;
  excludedDirectories?: readonly string[];
}
```

- `excludedDirectories`: optional list of exact, case-sensitive folder names
  (single segment, no `/`, `\`, NUL, `.`, or `..`; invalid names throw
  `TypeError`). Matching directories at any depth are skipped by `build()`,
  treated as absent by `update()`, and rejected by `renameNote()` with
  `destination-excluded`. When omitted, all directories (including hidden ones)
  are scanned.
- `parse`: optional parser override primarily used for testing.

### Lifecycle and mutations

All three mutating methods on a single `SynoraEngine` instance are serialized in
call order. A rejected call does not block subsequent calls. Synchronous read
methods do not wait on the queue and observe the last completed state.

| Method       | Signature                                             | Description                                                                                                                                                                                                                                                                                                     |
| ------------ | ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `build`      | `(directory: string) => Promise<void>`                | Scans `directory`, parses all `.md` files, resolves links, and replaces the engine state. On `ScanError`, the previous graph stays intact.                                                                                                                                                                      |
| `update`     | `(changes: FileChanges) => Promise<void>`             | Incrementally applies `{ added, modified, deleted }` root-relative `.md` paths. Reads and parses only changed files once. Throws `UnsupportedOperationError` before the first successful `build()`, `TypeError` on invalid or duplicate paths, and `ScanError` on unreadable files (preserving previous state). |
| `renameNote` | `(from: NoteId, to: NoteId) => Promise<RenameResult>` | Moves `from` to `to`, rewrites all `resolved` wiki-links targeting `from`, and updates the graph incrementally. Validates before writing and rolls back on failure.                                                                                                                                             |

### Graph and metadata queries

Query methods never mutate the graph and return defensive copies. Querying an
unknown `NoteId` throws `UnknownNoteError` (if both arguments to
`findShortestPath(from, to)` are unknown, the error names `from`).

| Method                           | Signature                                                            | Description                                                                                                                     |
| -------------------------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `getNotes`                       | `() => NoteInfo[]`                                                   | All indexed notes, sorted by `NoteId` (UTF-16 code-unit order).                                                                 |
| `getEdges`                       | `() => GraphEdge[]`                                                  | All unique directed edges `{ from, to }`. Insertion order (not a contract).                                                     |
| `getLinks`                       | `() => LinkInfo[]`                                                   | Every wiki-link occurrence, ordered by `NoteId` then document order.                                                            |
| `getProblemLinks`                | `() => LinkInfo[]`                                                   | All `unresolved` and `ambiguous` occurrences.                                                                                   |
| `getDiagnostics`                 | `() => NoteDiagnostic[]`                                             | YAML frontmatter diagnostics and `invalid-note-id` entries.                                                                     |
| `getIncoming`                    | `(noteId: NoteId) => NoteId[]`                                       | Notes with a directed edge into `noteId`.                                                                                       |
| `getOutgoing`                    | `(noteId: NoteId) => NoteId[]`                                       | Notes with a directed edge from `noteId`.                                                                                       |
| `getDegree`                      | `(noteId: NoteId) => DegreeInfo`                                     | `{ inDegree, outDegree }` counting unique directed edges.                                                                       |
| `findShortestPath`               | `(from: NoteId, to: NoteId) => NoteId[] \| null`                     | Minimum-edge directed path (`[from]` if `from === to`), or `null`.                                                              |
| `getIsolatedNotes`               | `() => NoteId[]`                                                     | Notes with `inDegree === 0` and `outDegree === 0`.                                                                              |
| `getWeaklyConnectedComponents`   | `() => NoteId[][]`                                                   | Undirected connected components.                                                                                                |
| `findCycle`                      | `() => NoteId[] \| null`                                             | One directed cycle in closed form (`[a, ..., a]`, self-loop `[a, a]`), or `null`.                                               |
| `getStronglyConnectedComponents` | `() => NoteId[][]`                                                   | Strongly connected components (iterative Tarjan), sorted by `NoteId`.                                                           |
| `iterateElementaryCycles`        | `() => Generator<NoteId[]>`                                          | Lazily yields all elementary directed cycles (iterative Johnson), each once in closed form starting from its smallest `NoteId`. |
| `getPageRank`                    | `(options?: PageRankOptions) => PageRankResult`                      | Power-iteration PageRank over unique directed edges. Invalid options throw `RangeError`.                                        |
| `iterateTagRelations`            | `(options?: TagRelationOptions) => Generator<TagRelation>`           | Lazily yields unordered note pairs sharing at least `minSharedTags` tags (default `1`). Separate from wiki-link edges.          |
| `getTagRelatedNotes`             | `(noteId: NoteId, options?: TagRelationOptions) => TagRelatedNote[]` | Notes sharing tags with `noteId`.                                                                                               |
| `getSharedTags`                  | `(a: NoteId, b: NoteId) => string[]`                                 | Sorted, deduplicated tags shared by `a` and `b`.                                                                                |

## Core types

```ts
type NoteId = string; // root-relative path with "/" separators and ".md"

interface NoteInfo {
  id: NoteId;
  path: string;
  fileName: string;
  title: string;
  aliases: string[];
  tags: string[];
}

interface GraphEdge {
  from: NoteId;
  to: NoteId;
}

type LinkStatus = 'resolved' | 'unresolved' | 'ambiguous';

type LinkInfo =
  | { text: string; source: NoteId; status: 'resolved'; target: NoteId }
  | { text: string; source: NoteId; status: 'unresolved' }
  | { text: string; source: NoteId; status: 'ambiguous'; candidates: NoteId[] };

interface FileChanges {
  added: string[];
  modified: string[];
  deleted: string[];
}

interface DegreeInfo {
  inDegree: number;
  outDegree: number;
}

interface RenameResult {
  from: NoteId;
  to: NoteId;
  rewritten: Array<{ source: NoteId; before: string; after: string }>;
}

interface PageRankOptions {
  damping?: number; // default 0.85, must be in [0, 1]
  tolerance?: number; // default 1e-10, must be > 0 and finite
  maxIterations?: number; // default 100, positive integer
}

interface PageRankResult {
  ranks: Array<{ noteId: NoteId; rank: number }>;
  iterations: number;
  converged: boolean;
}

interface TagRelationOptions {
  minSharedTags?: number; // default 1, integer >= 1
}

interface TagRelation {
  notes: [NoteId, NoteId];
  sharedTags: string[];
}

interface TagRelatedNote {
  noteId: NoteId;
  sharedTags: string[];
}
```

### Diagnostics

`getDiagnostics()` returns `NoteDiagnostic[]` (`Diagnostic & { source: NoteId }`).
Current `kind` values:

- `'yaml-syntax-error'`
- `'unterminated-frontmatter'`
- `'metadata-not-a-mapping'`
- `'invalid-field-type'` (includes `field: 'title' | 'aliases' | 'tags'`)
- `'invalid-note-id'` (with `span: { start: 0, end: 0 }`)

The set of `kind` values may expand in future releases; callers should handle
unknown kinds gracefully.

## Error classes

| Error class                 | Properties                                                                          | When thrown                                                                         |
| --------------------------- | ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `ScanError`                 | `path: string`, `reason: 'not-found' \| 'not-a-directory' \| 'unreadable'`, `cause` | Directory or file cannot be read during `build()`, `update()`, or `renameNote()`.   |
| `UnknownNoteError`          | `noteId: NoteId`                                                                    | Note-specific query or `renameNote()` receives a `NoteId` not in the current graph. |
| `UnsupportedOperationError` | `operation: string`                                                                 | `update()` or `renameNote()` is called before the first successful `build()`.       |
| `RenameError`               | `reason: RenameErrorReason`, `details: readonly string[]`, `cause?`                 | `renameNote()` rejects before writing or fails during write/rollback.               |

`RenameErrorReason` values:

- Pre-write validation (no files modified): `'invalid-path'`, `'same-path'`,
  `'destination-exists'`, `'destination-excluded'`, `'stale-note'`,
  `'not-utf8'`, `'unaddressable'`, `'unrepresentable'`, `'meaning-changed'`.
- Write / rollback failures: `'write-failed'` (rollback succeeded; graph matches
  restored disk state), `'rollback-failed'` (`details` lists paths that could
  not be restored; inspect the directory manually and run `build()`).

## `NoteId` validation rules

Every `NoteId` accepted by `build()`, `update()`, and `renameNote()` must:

- Be relative to the vault root, using `/` separators and ending with `.md`
- Have a non-empty stem before `.md`
- Contain no `\`, CR (`\r`), LF (`\n`), NUL (`\0`), lone UTF-16 surrogates,
  empty segments, `.`, or `..`

Files failing this rule during `build()` are skipped and reported as
`invalid-note-id` diagnostics.

## Example

```ts
import { SynoraEngine } from 'synora';

const engine = new SynoraEngine({
  excludedDirectories: ['.git', '.obsidian', '.trash'],
});

await engine.build('./my-vault');

// Query graph structure
const isolated = engine.getIsolatedNotes();
const sccs = engine.getStronglyConnectedComponents();
const { ranks } = engine.getPageRank({ damping: 0.85 });

// Incremental update after editing a file on disk
await engine.update({
  added: [],
  modified: ['CS/Algorithms.md'],
  deleted: [],
});

// Rename a note and rewrite incoming/self wiki-links
const result = await engine.renameNote('CS/Graph.md', 'Math/Networks.md');
console.log(`Rewrote ${result.rewritten.length} links.`);
```
