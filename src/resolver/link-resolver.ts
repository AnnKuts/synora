import { compareNoteIds, withoutExtension } from '../notes/note-id.js';
import { DuplicateNoteError } from '../graph/errors.js';
import type { KnowledgeNote, WikiLinkOccurrence } from '../knowledge/types.js';
import type {
  AmbiguousLinkInfo,
  LinkInfo,
  NoteId,
  ResolvedLinkInfo,
  UnresolvedLinkInfo,
} from '../types/index.js';
import { type KeyNormalizer, nfcKey } from './key-normalizer.js';

export type LookupTier = 'path' | 'fileName' | 'title' | 'alias';

export type LinkResolution =
  | {
      occurrence: WikiLinkOccurrence;
      link: ResolvedLinkInfo | AmbiguousLinkInfo;
      tier: LookupTier;
    }
  | { occurrence: WikiLinkOccurrence; link: UnresolvedLinkInfo; tier: null };

const NAME_TIERS = ['fileName', 'title', 'alias'] as const;

export class LinkResolver {
  private readonly notes = new Map<NoteId, KnowledgeNote>();
  private readonly indexes: Record<LookupTier, Map<string, Set<NoteId>>> = {
    path: new Map(),
    fileName: new Map(),
    title: new Map(),
    alias: new Map(),
  };

  constructor(
    notes: readonly KnowledgeNote[],
    private readonly normalizeKey: KeyNormalizer = nfcKey,
  ) {
    for (const note of notes) {
      this.addNote(note);
    }
  }

  addNote(note: KnowledgeNote): void {
    if (this.notes.has(note.relativePath)) {
      throw new DuplicateNoteError(note.relativePath);
    }
    this.notes.set(note.relativePath, note);
    for (const [tier, key] of this.names(note)) {
      const notes = this.indexes[tier].get(key);
      if (notes === undefined) {
        this.indexes[tier].set(key, new Set([note.relativePath]));
      } else {
        notes.add(note.relativePath);
      }
    }
  }

  removeNote(note: KnowledgeNote): void {
    this.notes.delete(note.relativePath);
    for (const [tier, key] of this.names(note)) {
      const notes = this.indexes[tier].get(key);
      notes?.delete(note.relativePath);
      if (notes?.size === 0) {
        this.indexes[tier].delete(key);
      }
    }
  }

  names(note: KnowledgeNote): Array<[LookupTier, string]> {
    return [
      ['path', this.normalizeKey(withoutExtension(note.relativePath))],
      ['fileName', this.normalizeKey(withoutExtension(note.fileName))],
      ['title', this.normalizeKey(note.title)],
      ...note.aliases.map((alias): [LookupTier, string] => ['alias', this.normalizeKey(alias)]),
    ];
  }

  targetKey(occurrence: WikiLinkOccurrence): string {
    return this.normalizeKey(occurrence.target);
  }

  resolveAll(): LinkResolution[] {
    return [...this.notes.values()]
      .sort((a, b) => compareNoteIds(a.relativePath, b.relativePath))
      .flatMap((note) => note.wikiLinks.map((occurrence) => this.resolve(occurrence)));
  }

  resolve(occurrence: WikiLinkOccurrence): LinkResolution {
    const key = this.targetKey(occurrence);
    const tiers: readonly LookupTier[] = occurrence.target.includes('/') ? ['path'] : NAME_TIERS;
    const base = { text: occurrence.raw, source: occurrence.source };
    for (const tier of tiers) {
      const candidates = this.indexes[tier].get(key);
      if (candidates === undefined) {
        continue;
      }
      const sorted = [...candidates].sort(compareNoteIds);
      const link: ResolvedLinkInfo | AmbiguousLinkInfo =
        sorted.length === 1
          ? { ...base, status: 'resolved', target: sorted[0] as NoteId }
          : { ...base, status: 'ambiguous', candidates: sorted };
      return { occurrence, link, tier };
    }
    return { occurrence, link: { ...base, status: 'unresolved' }, tier: null };
  }
}

export function problemLinks(resolutions: readonly LinkResolution[]): LinkInfo[] {
  return resolutions
    .map((resolution) => resolution.link)
    .filter((link) => link.status !== 'resolved');
}
