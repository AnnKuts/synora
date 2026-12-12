export interface Position2D {
  x: number;
  y: number;
}

export interface Position3DValue {
  x: number;
  y: number;
  z: number;
}

export interface Saved3D {
  positions: Map<string, Position3DValue>;
  pinned: Set<string>;
}

export type PositionStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export type LayoutView = '2d' | '3d';

export const POSITIONS_KEY = 'synora.positions.v1';

export function positionsKey(view: LayoutView, vault: string): string {
  return `${POSITIONS_KEY}.${view}:${vault}`;
}

const round = (value: number) => Math.round(value * 100) / 100;

function numbers(value: unknown, length: number): number[] | null {
  return Array.isArray(value) &&
    value.length === length &&
    value.every((item) => typeof item === 'number' && Number.isFinite(item))
    ? (value as number[])
    : null;
}

function record(text: string | null): Record<string, unknown> | null {
  if (text === null) {
    return null;
  }
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

export function parse2D(text: string | null): Map<string, Position2D> {
  const positions = new Map<string, Position2D>();
  const raw = record(text)?.['positions'];
  if (typeof raw !== 'object' || raw === null) {
    return positions;
  }
  for (const [id, value] of Object.entries(raw)) {
    const [x, y] = numbers(value, 2) ?? [];
    if (x !== undefined && y !== undefined) {
      positions.set(id, { x, y });
    }
  }
  return positions;
}

export function serialize2D(positions: ReadonlyMap<string, Position2D>): string {
  return JSON.stringify({
    positions: Object.fromEntries(
      [...positions].map(([id, { x, y }]) => [id, [round(x), round(y)]]),
    ),
  });
}

export function parse3D(text: string | null): Saved3D {
  const saved: Saved3D = { positions: new Map(), pinned: new Set() };
  const value = record(text);
  const raw = value?.['positions'];
  if (typeof raw === 'object' && raw !== null) {
    for (const [id, position] of Object.entries(raw)) {
      const [x, y, z] = numbers(position, 3) ?? [];
      if (x !== undefined && y !== undefined && z !== undefined) {
        saved.positions.set(id, { x, y, z });
      }
    }
  }
  const pinned = value?.['pinned'];
  if (Array.isArray(pinned)) {
    for (const id of pinned) {
      if (typeof id === 'string' && saved.positions.has(id)) {
        saved.pinned.add(id);
      }
    }
  }
  return saved;
}

export function serialize3D({ positions, pinned }: Saved3D): string {
  return JSON.stringify({
    positions: Object.fromEntries(
      [...positions].map(([id, { x, y, z }]) => [id, [round(x), round(y), round(z)]]),
    ),
    pinned: [...pinned].filter((id) => positions.has(id)).sort(),
  });
}

export function browserStorage(): PositionStorage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

function read(storage: PositionStorage | null, key: string): string | null {
  try {
    return storage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function write(storage: PositionStorage | null, key: string, value: string | null): void {
  try {
    if (value === null) {
      storage?.removeItem(key);
    } else {
      storage?.setItem(key, value);
    }
  } catch {
    return;
  }
}

export function load2D(storage: PositionStorage | null, vault: string): Map<string, Position2D> {
  return parse2D(read(storage, positionsKey('2d', vault)));
}

export function store2D(
  storage: PositionStorage | null,
  vault: string,
  positions: ReadonlyMap<string, Position2D>,
): void {
  write(storage, positionsKey('2d', vault), positions.size === 0 ? null : serialize2D(positions));
}

export function load3D(storage: PositionStorage | null, vault: string): Saved3D {
  return parse3D(read(storage, positionsKey('3d', vault)));
}

export function store3D(storage: PositionStorage | null, vault: string, saved: Saved3D): void {
  write(storage, positionsKey('3d', vault), saved.positions.size === 0 ? null : serialize3D(saved));
}
