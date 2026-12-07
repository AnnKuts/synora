export function fromHex(sequence: string): string {
  return sequence
    .trim()
    .split(/\s+/)
    .filter((part) => part !== '')
    .map((part) => String.fromCodePoint(Number.parseInt(part, 16)))
    .join('');
}

export function toHex(value: string): string {
  const parts: string[] = [];
  for (let index = 0; index < value.length;) {
    const point = value.codePointAt(index) ?? 0;
    parts.push(point.toString(16).toUpperCase().padStart(4, '0'));
    index += point > 0xffff ? 2 : 1;
  }
  return parts.join(' ');
}
