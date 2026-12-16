import { describe, expectTypeOf, it } from 'vitest';
import type {
  AmbiguousLinkInfo,
  DegreeInfo,
  FileChanges,
  GraphEdge,
  LinkInfo,
  LinkStatus,
  NoteId,
  NoteInfo,
  ResolvedLinkInfo,
  SynoraApi,
  SynoraEngineOptions,
  UnresolvedLinkInfo,
} from '../../src/index.js';
import type { SynoraEngine } from '../../src/index.js';

describe('public API contract (architecture §4.4)', () => {
  it('declares the build and update operations with the specified signatures', () => {
    expectTypeOf<SynoraApi['build']>().toEqualTypeOf<(directory: string) => Promise<void>>();
    expectTypeOf<SynoraApi['update']>().toEqualTypeOf<(changes: FileChanges) => Promise<void>>();
  });

  it('describes FileChanges as lists of added, modified and deleted file paths', () => {
    expectTypeOf<FileChanges>().toEqualTypeOf<{
      added: string[];
      modified: string[];
      deleted: string[];
    }>();
  });

  it('declares the query operations with the specified signatures', () => {
    expectTypeOf<SynoraApi['getNotes']>().toEqualTypeOf<() => NoteInfo[]>();
    expectTypeOf<SynoraApi['getEdges']>().toEqualTypeOf<() => GraphEdge[]>();
    expectTypeOf<SynoraApi['getLinks']>().toEqualTypeOf<() => LinkInfo[]>();
    expectTypeOf<SynoraApi['getProblemLinks']>().toEqualTypeOf<() => LinkInfo[]>();
    expectTypeOf<SynoraApi['getIncoming']>().toEqualTypeOf<(noteId: NoteId) => NoteId[]>();
    expectTypeOf<SynoraApi['getOutgoing']>().toEqualTypeOf<(noteId: NoteId) => NoteId[]>();
    expectTypeOf<SynoraApi['getDegree']>().toEqualTypeOf<(noteId: NoteId) => DegreeInfo>();
    expectTypeOf<DegreeInfo>().toEqualTypeOf<{ inDegree: number; outDegree: number }>();
  });

  it('declares the analysis operations with the specified signatures', () => {
    expectTypeOf<SynoraApi['findShortestPath']>().toEqualTypeOf<
      (from: NoteId, to: NoteId) => NoteId[] | null
    >();
    expectTypeOf<SynoraApi['getIsolatedNotes']>().toEqualTypeOf<() => NoteId[]>();
    expectTypeOf<SynoraApi['getWeaklyConnectedComponents']>().toEqualTypeOf<() => NoteId[][]>();
    expectTypeOf<SynoraApi['findCycle']>().toEqualTypeOf<() => NoteId[] | null>();
  });
});

describe('LinkInfo resolution states (architecture §4.4, syntax §3.4)', () => {
  it('limits the status to resolved, unresolved and ambiguous', () => {
    expectTypeOf<LinkStatus>().toEqualTypeOf<'resolved' | 'unresolved' | 'ambiguous'>();
    expectTypeOf<LinkInfo['status']>().toEqualTypeOf<LinkStatus>();
    expectTypeOf<LinkInfo>().toEqualTypeOf<
      ResolvedLinkInfo | UnresolvedLinkInfo | AmbiguousLinkInfo
    >();
  });

  it('gives a resolved link exactly one target note', () => {
    expectTypeOf<Extract<LinkInfo, { status: 'resolved' }>>().toEqualTypeOf<{
      text: string;
      source: NoteId;
      status: 'resolved';
      target: NoteId;
    }>();
  });

  it('gives an unresolved link neither a target nor candidates', () => {
    expectTypeOf<Extract<LinkInfo, { status: 'unresolved' }>>().toEqualTypeOf<{
      text: string;
      source: NoteId;
      status: 'unresolved';
    }>();
  });

  it('gives an ambiguous link a candidate list instead of a target', () => {
    expectTypeOf<Extract<LinkInfo, { status: 'ambiguous' }>>().toEqualTypeOf<{
      text: string;
      source: NoteId;
      status: 'ambiguous';
      candidates: NoteId[];
    }>();
  });

  it('exposes target and candidates only after narrowing by status', () => {
    expectTypeOf<LinkInfo>().not.toHaveProperty('target');
    expectTypeOf<LinkInfo>().not.toHaveProperty('candidates');
  });
});

describe('engine options', () => {
  it('accepts an optional list of excluded folder names; none are excluded by default (AC-01.1)', () => {
    expectTypeOf<SynoraEngineOptions['excludedDirectories']>().toEqualTypeOf<
      readonly string[] | undefined
    >();
    expectTypeOf<ConstructorParameters<typeof SynoraEngine>>().toEqualTypeOf<
      [options?: SynoraEngineOptions]
    >();
  });
});
