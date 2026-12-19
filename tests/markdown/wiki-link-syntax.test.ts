import { describe, expect, it } from 'vitest';
import { findWikiLinkRanges, type WikiLinkCharacter } from '../../src/markdown/wiki-link-syntax.js';

function run(source: string): WikiLinkCharacter[] {
  const characters: WikiLinkCharacter[] = [];
  for (let index = 0; index < source.length; index++) {
    if (source[index] === '\\' && index + 1 < source.length) {
      characters.push({ char: source[index + 1] as string, escaped: true });
      index += 1;
    } else {
      characters.push({ char: source[index] as string, escaped: false });
    }
  }
  return characters;
}

describe('wiki-link boundary recognizer (shared by the collector and the parser, D-074 Q-2)', () => {
  it('finds every [[…]] range of a run in order, as run indices', () => {
    expect(findWikiLinkRanges(run('[[A]]'))).toEqual([{ start: 0, end: 5 }]);
    expect(findWikiLinkRanges(run('x [[A]] y [[B|c]]'))).toEqual([
      { start: 2, end: 7 },
      { start: 10, end: 17 },
    ]);
  });

  it('keeps "|", "#" and other punctuation inside a range; splitting is not its job', () => {
    expect(findWikiLinkRanges(run('[[A|B#c*_~=%]]'))).toEqual([{ start: 0, end: 14 }]);
    expect(findWikiLinkRanges(run('[[]]'))).toEqual([{ start: 0, end: 4 }]);
    expect(findWikiLinkRanges(run('[[|x]]'))).toEqual([{ start: 0, end: 6 }]);
  });

  it('rejects a candidate with an unescaped "[" or "]" inside and accepts escaped ones', () => {
    expect(findWikiLinkRanges(run('[[A[B]]'))).toEqual([]);
    expect(findWikiLinkRanges(run('[[A]B]]'))).toEqual([]);
    expect(findWikiLinkRanges(run('[[[A]]'))).toEqual([]);
    expect(findWikiLinkRanges(run('[[A\\[B]]'))).toEqual([{ start: 0, end: 7 }]);
    expect(findWikiLinkRanges(run('[[A\\]]]'))).toEqual([{ start: 0, end: 6 }]);
  });

  it('lets a later "[[" replace an open one and resets after any "]]", accepted or not', () => {
    expect(findWikiLinkRanges(run('[[a [[B]]'))).toEqual([{ start: 4, end: 9 }]);
    expect(findWikiLinkRanges(run('[[a[b]] c]]'))).toEqual([]);
    expect(findWikiLinkRanges(run('[[a[b]] [[C]]'))).toEqual([{ start: 8, end: 13 }]);
    expect(findWikiLinkRanges(run(']] [[A]]'))).toEqual([{ start: 3, end: 8 }]);
  });

  it('never opens or closes on escaped brackets', () => {
    expect(findWikiLinkRanges(run('\\[[A]]'))).toEqual([]);
    expect(findWikiLinkRanges(run('[\\[A]]'))).toEqual([]);
    expect(findWikiLinkRanges(run('[[A]\\]'))).toEqual([]);
    expect(findWikiLinkRanges(run('[[A\\]\\]'))).toEqual([]);
  });

  it('returns nothing for empty and one-character runs', () => {
    expect(findWikiLinkRanges([])).toEqual([]);
    expect(findWikiLinkRanges(run('['))).toEqual([]);
    expect(findWikiLinkRanges(run('[['))).toEqual([]);
  });

  it('counts surrogate pairs as two run characters, like UTF-16 offsets', () => {
    expect(findWikiLinkRanges(run('😀[[é]]'))).toEqual([{ start: 2, end: 7 }]);
  });
});
