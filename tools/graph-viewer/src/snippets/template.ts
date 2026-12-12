export interface TabStop {
  index: number;
  start: number;
  end: number;
}

export interface Expansion {
  text: string;
  /** Numbered stops in ascending order, then the final stop ($0, at the end if the body has none). */
  stops: TabStop[];
}

const PLACEHOLDER = /\$\{(\d+)(?::([^}]*))?\}|\$(\d+)/g;

export function expandTemplate(body: string): Expansion {
  let text = '';
  let last = 0;
  const stops: TabStop[] = [];
  for (const match of body.matchAll(PLACEHOLDER)) {
    text += body.slice(last, match.index);
    const value = match[2] ?? '';
    stops.push({
      index: Number(match[1] ?? match[3]),
      start: text.length,
      end: text.length + value.length,
    });
    text += value;
    last = match.index + match[0].length;
  }
  text += body.slice(last);
  if (!stops.some((stop) => stop.index === 0)) {
    stops.push({ index: 0, start: text.length, end: text.length });
  }
  stops.sort((a, b) => (a.index === 0 ? 1 : b.index === 0 ? -1 : a.index - b.index));
  return { text, stops };
}
