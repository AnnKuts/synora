import { describe, expect, it } from 'vitest';
import { fitChips, searchTags, sortTags, tagIndex } from '../src/tags.js';

const notes = [
  { id: 'A.md', tags: ['graphs', 'cs'] },
  { id: 'B.md', tags: ['graphs', 'graphs'] },
  { id: 'C.md', tags: [] },
  { id: 'D.md', tags: ['Maths', 'cs', 'graphs'] },
  { id: 'E.md', tags: ['ärger'] },
];

describe('tag index (TG-4)', () => {
  it('lists every tag once with its notes, a note once per tag, in note order; notes without tags add nothing', () => {
    expect(tagIndex(notes)).toEqual([
      { tag: 'Maths', noteIds: ['D.md'] },
      { tag: 'cs', noteIds: ['A.md', 'D.md'] },
      { tag: 'graphs', noteIds: ['A.md', 'B.md', 'D.md'] },
      { tag: 'ärger', noteIds: ['E.md'] },
    ]);
    expect(tagIndex([])).toEqual([]);
  });

  it('sorts by name (code units) or by count with ties by name', () => {
    const index = tagIndex(notes);

    expect(sortTags(index, 'name').map((entry) => entry.tag)).toEqual([
      'Maths',
      'cs',
      'graphs',
      'ärger',
    ]);
    expect(sortTags(index, 'count').map((entry) => entry.tag)).toEqual([
      'graphs',
      'cs',
      'Maths',
      'ärger',
    ]);
  });

  it('searches case-insensitively by substring; an empty or blank query lists everything', () => {
    const index = tagIndex(notes);

    expect(searchTags(index, 'MAT').map((entry) => entry.tag)).toEqual(['Maths']);
    expect(searchTags(index, ' ph ').map((entry) => entry.tag)).toEqual(['graphs']);
    expect(searchTags(index, 'zzz')).toEqual([]);
    expect(searchTags(index, '   ')).toHaveLength(4);
  });
});

describe('chip overflow (TG-1)', () => {
  it('shows every chip when they all fit, gaps included', () => {
    expect(fitChips([40, 50, 30], 128, 60, 4)).toBe(3);
    expect(fitChips([40, 50, 30], 127, 60, 4)).toBe(1);
  });

  it('leaves room for the «+N more» button when not all fit', () => {
    expect(fitChips([40, 50, 30, 30], 162, 20, 4)).toBe(4);
    expect(fitChips([40, 50, 30, 30], 160, 20, 4)).toBe(3);
    expect(fitChips([40, 50, 30, 30], 150, 20, 4)).toBe(2);
    expect(fitChips([40, 50, 30, 30], 160, 60, 4)).toBe(2);
  });

  it('always keeps at least one chip, and nothing for no tags', () => {
    expect(fitChips([300, 20], 100, 50, 4)).toBe(1);
    expect(fitChips([30, 30], 0, 50, 4)).toBe(1);
    expect(fitChips([], 100, 50, 4)).toBe(0);
  });
});
