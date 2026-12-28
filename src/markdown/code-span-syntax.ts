export interface CodeSpanMatch {
  readonly contentStart: number;
  readonly contentEnd: number;
  readonly end: number;
}

export function backtickRunLength(text: string, from: number): number {
  let to = from;
  while (text[to] === '`') {
    to += 1;
  }
  return to - from;
}

export function matchCodeSpan(text: string, start: number): CodeSpanMatch | null {
  const openingLength = backtickRunLength(text, start);
  const contentStart = start + openingLength;
  let search = text.indexOf('`', contentStart);
  while (search !== -1) {
    const closingLength = backtickRunLength(text, search);
    if (closingLength === openingLength) {
      return { contentStart, contentEnd: search, end: search + closingLength };
    }
    search = text.indexOf('`', search + closingLength);
  }
  return null;
}

export function codeSpanContent(raw: string): string {
  const content = raw.replace(/\n/g, ' ');
  if (
    content.length >= 2 &&
    content.startsWith(' ') &&
    content.endsWith(' ') &&
    /[^ ]/.test(content)
  ) {
    return content.slice(1, -1);
  }
  return content;
}
