import { describe, expect, it } from 'vitest';
import {
  compareNoteIds,
  fileNameOf,
  isValidNoteId,
  withoutExtension,
} from '../../src/notes/note-id.js';

describe('note ids: the one rule for a valid id (US-01, US-03, US-11; D-047)', () => {
  it.each([
    ['A.md', true],
    ['notes/A.md', true],
    ['x.md/Note.md', true],
    ['a.mdx.md', true],
    ['tab\there.md', true],
    ['space here.md', true],
    ['\u{1F600} emoji.md', true],
    ['Ａ.md', true],
    ['.hidden/h.md', true],
    ['..md', true],
    ['we\\ird.md', false],
    ['a\nb.md', false],
    ['a\rb.md', false],
    ['a\0b.md', false],
    ['\uD800.md', false],
    ['\uDC00.md', false],
    ['a\uD83D.md', false],
    ['\uDE00b.md', false],
    ['a//b.md', false],
    ['./a.md', false],
    ['../a.md', false],
    ['a/./b.md', false],
    ['a/../b.md', false],
    ['/abs.md', false],
    ['a.md/', false],
    ['a.txt', false],
    ['a.MD', false],
    ['a.md.txt', false],
    ['.md', false],
    ['dir/.md', false],
    ['', false],
  ])('isValidNoteId(%j) is %s', (path, valid) => {
    expect(isValidNoteId(path)).toBe(valid);
  });
});

describe('note ids: file name, final ".md" and order', () => {
  it('takes the part after the last "/" as the file name', () => {
    expect(fileNameOf('x.md/Note.md')).toBe('Note.md');
    expect(fileNameOf('a/b/c.md')).toBe('c.md');
    expect(fileNameOf('Top.md')).toBe('Top.md');
  });

  it('removes only a final ".md"', () => {
    expect(withoutExtension('a.mdx.md')).toBe('a.mdx');
    expect(withoutExtension('x.md/Note.md')).toBe('x.md/Note');
    expect(withoutExtension('a.md.txt')).toBe('a.md.txt');
    expect(withoutExtension('a.mdx')).toBe('a.mdx');
    expect(withoutExtension('a.MD')).toBe('a.MD');
    expect(withoutExtension('..md')).toBe('.');
  });

  it('orders ids by UTF-16 code units, not by code points or locale', () => {
    const ids = ['Ａ.md', '\u{1F600}.md', 'b.md', 'B.md', 'a.md', 'é.md'];

    expect([...ids].sort(compareNoteIds)).toEqual([
      'B.md',
      'a.md',
      'b.md',
      'é.md',
      '\u{1F600}.md',
      'Ａ.md',
    ]);
    expect(compareNoteIds('a.md', 'a.md')).toBe(0);
    expect(compareNoteIds('a.md', 'a.md/b.md')).toBeLessThan(0);
    expect(compareNoteIds('a.md/b.md', 'a.md')).toBeGreaterThan(0);
    expect(compareNoteIds('b.md', 'B.md')).toBe(1);
  });
});
