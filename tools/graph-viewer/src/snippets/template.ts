export interface TabStop {
  index: number;
  start: number;
  end: number;
}

export interface Expansion {
  text: string;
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

export function indentExpansion(expansion: Expansion, prefix: string): Expansion {
  if (prefix === '') {
    return expansion;
  }
  const lines = expansion.text.split('\n');
  const starts: number[] = [];
  let offset = 0;
  for (const line of lines) {
    starts.push(offset);
    offset += line.length + 1;
  }
  const shift = (position: number) => {
    let low = 0;
    let high = starts.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if ((starts[middle] as number) <= position) {
        low = middle;
      } else {
        high = middle - 1;
      }
    }
    return position + low * prefix.length;
  };
  return {
    text: lines.join(`\n${prefix}`),
    stops: expansion.stops.map((stop) => ({
      ...stop,
      start: shift(stop.start),
      end: shift(stop.end),
    })),
  };
}
