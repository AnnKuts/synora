import type { NoteId } from '../types/index.js';

/** Two distinct notes that share tags; `notes` is in NoteId order, `sharedTags` sorted and unique. */
export interface TagRelation {
  notes: [NoteId, NoteId];
  sharedTags: string[];
}

export interface TagRelatedNote {
  noteId: NoteId;
  sharedTags: string[];
}

export interface TagRelationOptions {
  /** Least number of shared tags for a relation; an integer of at least 1, default 1. */
  minSharedTags?: number;
}

function byCodeUnits(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function minSharedTags(options: TagRelationOptions = {}): number {
  const value = options.minSharedTags ?? 1;
  if (!Number.isInteger(value) || value < 1) {
    throw new RangeError(`minSharedTags must be an integer of at least 1, got ${value}`);
  }
  return value;
}

/**
 * Inverted index of note tags (tag -> notes) with the tags of each note. Tags compare as stored strings, the same
 * rule as the note metadata. Notes without tags are not stored. `set` and `remove` touch only the given note's
 * entries, so the incremental engine can keep the index current; relations are derived from it on demand.
 */
export class TagIndex {
  private readonly tagsByNote = new Map<NoteId, ReadonlySet<string>>();
  private readonly notesByTag = new Map<string, Set<NoteId>>();

  set(noteId: NoteId, tags: readonly string[]): void {
    this.remove(noteId);
    const unique = new Set(tags);
    if (unique.size === 0) {
      return;
    }
    this.tagsByNote.set(noteId, unique);
    for (const tag of unique) {
      const notes = this.notesByTag.get(tag);
      if (notes === undefined) {
        this.notesByTag.set(tag, new Set([noteId]));
      } else {
        notes.add(noteId);
      }
    }
  }

  remove(noteId: NoteId): void {
    for (const tag of this.tagsByNote.get(noteId) ?? []) {
      const notes = this.notesByTag.get(tag);
      notes?.delete(noteId);
      if (notes?.size === 0) {
        this.notesByTag.delete(tag);
      }
    }
    this.tagsByNote.delete(noteId);
  }

  /** The other notes sharing at least `minShared` tags with the note, in NoteId order. */
  related(noteId: NoteId, minShared: number): TagRelatedNote[] {
    const tags = this.tagsByNote.get(noteId);
    if (tags === undefined) {
      return [];
    }
    const counts = new Map<NoteId, number>();
    for (const tag of tags) {
      for (const other of this.notesByTag.get(tag) ?? []) {
        if (other !== noteId) {
          counts.set(other, (counts.get(other) ?? 0) + 1);
        }
      }
    }
    return [...counts]
      .filter(([, count]) => count >= minShared)
      .map(([other]) => other)
      .sort(byCodeUnits)
      .map((other) => ({ noteId: other, sharedTags: this.shared(noteId, other) }));
  }

  /** Tags of both notes, sorted; empty when either note has none. */
  shared(a: NoteId, b: NoteId): string[] {
    const left = this.tagsByNote.get(a);
    const right = this.tagsByNote.get(b);
    if (left === undefined || right === undefined) {
      return [];
    }
    const [smaller, larger] = left.size <= right.size ? [left, right] : [right, left];
    return [...smaller].filter((tag) => larger.has(tag)).sort(byCodeUnits);
  }

  /** Every relation once, lazily: notes in NoteId order, each paired with the related notes after it. */
  *relations(minShared: number): Generator<TagRelation, void, undefined> {
    for (const noteId of [...this.tagsByNote.keys()].sort(byCodeUnits)) {
      for (const { noteId: other, sharedTags } of this.related(noteId, minShared)) {
        if (other > noteId) {
          yield { notes: [noteId, other], sharedTags };
        }
      }
    }
  }
}
