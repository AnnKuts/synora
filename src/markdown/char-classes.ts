const PUNCTUATION = /^[\p{P}\p{S}]$/u;
const SPACE_SEPARATOR = /^\p{Zs}$/u;

export function codePointBefore(text: string, index: number): number | null {
  if (index <= 0) {
    return null;
  }
  const last = text.charCodeAt(index - 1);
  if (last >= 0xdc00 && last <= 0xdfff && index >= 2) {
    const lead = text.charCodeAt(index - 2);
    if (lead >= 0xd800 && lead <= 0xdbff) {
      return (lead - 0xd800) * 0x400 + (last - 0xdc00) + 0x10000;
    }
  }
  return last;
}

export function codePointFrom(text: string, index: number): number | null {
  return index < text.length ? (text.codePointAt(index) as number) : null;
}

export function isUnicodeWhitespace(codePoint: number): boolean {
  return (
    codePoint === 0x09 ||
    codePoint === 0x0a ||
    codePoint === 0x0c ||
    codePoint === 0x0d ||
    SPACE_SEPARATOR.test(String.fromCodePoint(codePoint))
  );
}

export function isUnicodePunctuation(codePoint: number): boolean {
  return PUNCTUATION.test(String.fromCodePoint(codePoint));
}
