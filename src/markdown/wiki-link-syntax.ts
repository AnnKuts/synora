export interface WikiLinkCharacter {
  readonly char: string;
  readonly escaped: boolean;
}

export interface WikiLinkRange {
  readonly start: number;
  readonly end: number;
}

function isPair(run: readonly WikiLinkCharacter[], index: number, char: string): boolean {
  const first = run[index];
  const second = run[index + 1];
  return first?.char === char && !first.escaped && second?.char === char && !second.escaped;
}

function hasUnescapedBracket(run: readonly WikiLinkCharacter[], from: number, to: number): boolean {
  for (let index = from; index < to; index++) {
    const character = run[index] as WikiLinkCharacter;
    if ((character.char === '[' || character.char === ']') && !character.escaped) {
      return true;
    }
  }
  return false;
}

export function findWikiLinkRanges(run: readonly WikiLinkCharacter[]): WikiLinkRange[] {
  const ranges: WikiLinkRange[] = [];
  let openedAt = -1;
  for (let index = 0; index < run.length - 1; index++) {
    if (isPair(run, index, '[')) {
      openedAt = index;
      index += 1;
    } else if (openedAt !== -1 && isPair(run, index, ']')) {
      if (!hasUnescapedBracket(run, openedAt + 2, index)) {
        ranges.push({ start: openedAt, end: index + 2 });
      }
      openedAt = -1;
      index += 1;
    }
  }
  return ranges;
}
