const factor = Number(process.env['SYNORA_TIMEOUT_FACTOR'] ?? '1');

export function scaled(milliseconds: number): number {
  return Number.isFinite(factor) && factor > 1 ? milliseconds * factor : milliseconds;
}
