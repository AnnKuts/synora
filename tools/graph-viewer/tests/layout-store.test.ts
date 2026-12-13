import { describe, expect, it } from 'vitest';
import {
  load2D,
  load3D,
  parse2D,
  parse3D,
  type PositionStorage,
  positionsKey,
  serialize2D,
  serialize3D,
  store2D,
  store3D,
} from '../src/layout-store.js';

function memoryStorage(): PositionStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  };
}

describe('node position persistence', () => {
  it('round-trips 2D positions, rounded to hundredths', () => {
    const positions = new Map([
      ['A.md', { x: 1.23456, y: -7 }],
      ['dir/B.md', { x: 0, y: 99.999 }],
    ]);

    expect(parse2D(serialize2D(positions))).toEqual(
      new Map([
        ['A.md', { x: 1.23, y: -7 }],
        ['dir/B.md', { x: 0, y: 100 }],
      ]),
    );
  });

  it('round-trips 3D positions and keeps only pins that have a position', () => {
    const saved = parse3D(
      serialize3D({
        positions: new Map([
          ['A.md', { x: 1, y: 2, z: 3 }],
          ['B.md', { x: -1.005, y: 0, z: 4.5 }],
        ]),
        pinned: new Set(['B.md', 'Gone.md']),
      }),
    );

    expect(saved.positions.get('A.md')).toEqual({ x: 1, y: 2, z: 3 });
    expect(saved.positions.get('B.md')?.z).toBe(4.5);
    expect(saved.pinned).toEqual(new Set(['B.md']));
  });

  it('ignores missing, malformed and partly invalid data', () => {
    expect(parse2D(null).size).toBe(0);
    expect(parse2D('not json').size).toBe(0);
    expect(parse2D('[1,2]').size).toBe(0);
    expect(
      parse2D(
        JSON.stringify({ positions: { ok: [1, 2], short: [1], text: ['1', 2], nan: [null, 2] } }),
      ),
    ).toEqual(new Map([['ok', { x: 1, y: 2 }]]));
    expect(parse3D(JSON.stringify({ positions: { a: [1, 2] }, pinned: ['a'] }))).toEqual({
      positions: new Map(),
      pinned: new Set(),
    });
  });

  it('keeps vaults and the 2D and 3D layouts apart', () => {
    const storage = memoryStorage();
    store2D(storage, 'notes', new Map([['A.md', { x: 1, y: 1 }]]));
    store2D(storage, 'other', new Map([['A.md', { x: 9, y: 9 }]]));
    store3D(storage, 'notes', {
      positions: new Map([['A.md', { x: 5, y: 5, z: 5 }]]),
      pinned: new Set(['A.md']),
    });

    expect(load2D(storage, 'notes').get('A.md')).toEqual({ x: 1, y: 1 });
    expect(load2D(storage, 'other').get('A.md')).toEqual({ x: 9, y: 9 });
    expect(load3D(storage, 'notes').positions.get('A.md')).toEqual({ x: 5, y: 5, z: 5 });
    expect(load3D(storage, 'other').positions.size).toBe(0);
    expect([...storage.data.keys()].sort()).toEqual([
      positionsKey('2d', 'notes'),
      positionsKey('2d', 'other'),
      positionsKey('3d', 'notes'),
    ]);
  });

  it('removes the entry when a layout is reset to nothing', () => {
    const storage = memoryStorage();
    store3D(storage, 'v', { positions: new Map([['A', { x: 1, y: 1, z: 1 }]]), pinned: new Set() });
    store3D(storage, 'v', { positions: new Map(), pinned: new Set() });
    store2D(storage, 'v', new Map());

    expect(storage.data.size).toBe(0);
  });

  it('survives storage that is missing or throws', () => {
    const broken: PositionStorage = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('quota');
      },
      removeItem: () => {
        throw new Error('denied');
      },
    };

    expect(load2D(broken, 'v').size).toBe(0);
    expect(load3D(null, 'v').pinned.size).toBe(0);
    expect(() => store2D(broken, 'v', new Map([['A', { x: 1, y: 1 }]]))).not.toThrow();
    expect(() => store3D(null, 'v', { positions: new Map(), pinned: new Set() })).not.toThrow();
  });
});
