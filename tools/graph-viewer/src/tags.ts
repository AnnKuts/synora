export interface TagEntry {
  tag: string;
  noteIds: string[];
}

export type TagSort = 'name' | 'count';

function byCodeUnits(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Every tag of the vault with the notes that carry it, a note once per tag, in note order; sorted by name. */
export function tagIndex(notes: readonly { id: string; tags: readonly string[] }[]): TagEntry[] {
  const index = new Map<string, Set<string>>();
  for (const { id, tags } of notes) {
    for (const tag of tags) {
      const ids = index.get(tag) ?? new Set<string>();
      ids.add(id);
      index.set(tag, ids);
    }
  }
  return [...index]
    .map(([tag, ids]) => ({ tag, noteIds: [...ids] }))
    .sort((a, b) => byCodeUnits(a.tag, b.tag));
}

export function sortTags(entries: readonly TagEntry[], sort: TagSort): TagEntry[] {
  return [...entries].sort((a, b) =>
    sort === 'count'
      ? b.noteIds.length - a.noteIds.length || byCodeUnits(a.tag, b.tag)
      : byCodeUnits(a.tag, b.tag),
  );
}

export function searchTags(entries: readonly TagEntry[], query: string): TagEntry[] {
  const needle = query.trim().toLowerCase();
  return needle === ''
    ? [...entries]
    : entries.filter(({ tag }) => tag.toLowerCase().includes(needle));
}

/**
 * How many chips fit in one row of the given width. If all of them fit, all are shown; otherwise as many as fit
 * together with the «+N more» button, but always at least one.
 */
export function fitChips(
  widths: readonly number[],
  available: number,
  moreWidth: number,
  gap: number,
): number {
  const rowWidth = (count: number) =>
    widths.slice(0, count).reduce((sum, width) => sum + width, 0) + gap * Math.max(0, count - 1);
  if (rowWidth(widths.length) <= available) {
    return widths.length;
  }
  for (let count = widths.length - 1; count > 1; count -= 1) {
    if (rowWidth(count) + gap + moreWidth <= available) {
      return count;
    }
  }
  return Math.min(1, widths.length);
}
