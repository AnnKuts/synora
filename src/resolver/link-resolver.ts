import { DuplicateNoteError } from '../graph/errors.js';
import type { KnowledgeNote, WikiLinkOccurrence } from '../knowledge/types.js';
import type { LinkInfo, NoteId } from '../types/index.js';
import { exactKey, type KeyNormalizer } from './key-normalizer.js';

export type LookupTier = 'path' | 'fileName' | 'title' | 'alias';

export interface LinkResolution {
  occurrence: WikiLinkOccurrence;
  link: LinkInfo;
  tier: LookupTier | null;
}

const MARKDOWN_EXTENSION = /\.md$/;
const NAME_TIERS = ['fileName', 'title', 'alias'] as const;

function byCodeUnits(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export class LinkResolver {
  private readonly notes: KnowledgeNote[];
  private readonly indexes: Record<LookupTier, Map<string, Set<NoteId>>> = {
    path: new Map(),
    fileName: new Map(),
    title: new Map(),
    alias: new Map(),
  };

  constructor(
    notes: readonly KnowledgeNote[],
    private readonly normalizeKey: KeyNormalizer = exactKey,
  ) {
    this.notes = [...notes].sort((a, b) => byCodeUnits(a.relativePath, b.relativePath));
    const seen = new Set<NoteId>();
    for (const note of this.notes) {
      if (seen.has(note.relativePath)) {
        throw new DuplicateNoteError(note.relativePath);
      }
      seen.add(note.relativePath);
      this.index('path', note.relativePath.replace(MARKDOWN_EXTENSION, ''), note.relativePath);
      this.index('fileName', note.fileName.replace(MARKDOWN_EXTENSION, ''), note.relativePath);
      this.index('title', note.title, note.relativePath);
      for (const alias of note.aliases) {
        this.index('alias', alias, note.relativePath);
      }
    }
  }

  resolveAll(): LinkResolution[] {
    return this.notes.flatMap((note) =>
      note.wikiLinks.map((occurrence) => this.resolve(occurrence)),
    );
  }

  resolve(occurrence: WikiLinkOccurrence): LinkResolution {
    const key = this.normalizeKey(occurrence.target);
    const tiers: readonly LookupTier[] = occurrence.target.includes('/') ? ['path'] : NAME_TIERS;
    const base = { text: occurrence.raw, source: occurrence.source };
    for (const tier of tiers) {
      const candidates = this.indexes[tier].get(key);
      if (candidates === undefined) {
        continue;
      }
      const sorted = [...candidates].sort(byCodeUnits);
      const link: LinkInfo =
        sorted.length === 1
          ? { ...base, status: 'resolved', target: sorted[0] as NoteId }
          : { ...base, status: 'ambiguous', candidates: sorted };
      return { occurrence, link, tier };
    }
    return { occurrence, link: { ...base, status: 'unresolved' }, tier: null };
  }

  private index(tier: LookupTier, key: string, noteId: NoteId): void {
    const normalized = this.normalizeKey(key);
    const notes = this.indexes[tier].get(normalized);
    if (notes === undefined) {
      this.indexes[tier].set(normalized, new Set([noteId]));
    } else {
      notes.add(noteId);
    }
  }
}

export function problemLinks(resolutions: readonly LinkResolution[]): LinkInfo[] {
  return resolutions
    .map((resolution) => resolution.link)
    .filter((link) => link.status !== 'resolved');
}
