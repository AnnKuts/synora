import fc from 'fast-check';

const LINE = /^(.*?)\.{2,}(\d+(?:\.\d+)?)%$/;

export function reach<T>(
  arbitrary: fc.Arbitrary<T>,
  classify: (value: T) => string | string[],
  parameters: fc.Parameters<T>,
): Map<string, number> {
  const lines: string[] = [];
  fc.statistics(arbitrary, classify, { ...parameters, logger: (line) => lines.push(line) });
  console.log(lines.join('\n'));
  const shares = new Map<string, number>();
  for (const line of lines) {
    const match = LINE.exec(line);
    if (match === null) throw new Error(`unexpected fc.statistics line: ${line}`);
    shares.set(match[1] as string, Number(match[2]));
  }
  return shares;
}

export function share(shares: ReadonlyMap<string, number>, label: string): number {
  return shares.get(label) ?? 0;
}

export function shareOf(shares: ReadonlyMap<string, number>, prefix: string): number {
  let total = 0;
  for (const [label, value] of shares) if (label.startsWith(prefix)) total += value;
  return total;
}
