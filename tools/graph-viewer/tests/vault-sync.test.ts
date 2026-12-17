import { comparable } from './comparable-snapshot.js';
import { chmod, lstat, mkdir, mkdtemp, rm, utimes, writeFile } from 'node:fs/promises';
import fc from 'fast-check';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { SynoraEngine } from '../../../src/index.js';
import { parseNote } from '../../../src/knowledge/knowledge-parser.js';
import { runs } from '../../../tests/support/property.js';
import { NoteService } from '../note-service.js';
import { createSnapshot, type GraphSnapshot } from '../src/snapshot.js';

const roots: string[] = [];
const runsAsRoot = process.getuid?.() === 0;

afterEach(async () => {
  for (const root of roots.splice(0)) {
    await chmod(root, 0o755).catch(() => undefined);
    await rm(root, { recursive: true, force: true });
  }
});

let clock = Date.parse('2026-01-01T00:00:00Z') / 1000;

async function put(root: string, path: string, content: string): Promise<void> {
  await mkdir(join(root, path, '..'), { recursive: true });
  await writeFile(join(root, path), content);
  clock += 10;
  await utimes(join(root, path), clock, clock);
}

async function vault(files: Record<string, string>, engine = new SynoraEngine()) {
  const root = await mkdtemp(join(tmpdir(), 'synora-sync-'));
  roots.push(root);
  for (const [path, content] of Object.entries(files)) {
    await put(root, path, content);
  }
  await engine.build(root);
  const service = new NoteService(engine, root, 'vault');
  await service.restamp();
  return { root, engine, service };
}

async function rebuilt(root: string): Promise<GraphSnapshot> {
  const engine = new SynoraEngine();
  await engine.build(root);
  return { ...createSnapshot(engine, 'vault'), vaultId: root };
}

async function matchesBuild(service: NoteService, root: string): Promise<void> {
  expect(comparable(service.snapshot())).toEqual(comparable(await rebuilt(root)));
}

function edgesOf(snapshot: GraphSnapshot): string[] {
  return snapshot.edges.map((edge) => `${edge.source} -> ${edge.target}`).sort();
}

async function opened(service: NoteService, id: string): Promise<string> {
  const result = await service.read(id);
  if (!result.ok) {
    throw new Error(result.message);
  }
  return result.note.baseline;
}

describe('external changes after a failed update (AUD-03)', () => {
  it.skipIf(runsAsRoot)(
    'retries a change that could not be read until the graph matches a fresh build()',
    async () => {
      const { root, service } = await vault({ 'A.md': 'a', 'B.md': 'b' });
      await put(root, 'A.md', 'now [[B]]');
      await chmod(join(root, 'A.md'), 0o000);

      const failed = await service.syncExternal();

      expect(failed?.changes).toEqual({ added: [], modified: ['A.md'], deleted: [] });
      expect(failed?.message).toBe('A.md: unreadable');
      expect(edgesOf(service.snapshot())).toEqual([]);

      await chmod(join(root, 'A.md'), 0o644);
      const retried = await service.syncExternal();

      expect(retried).toEqual({
        changes: { added: [], modified: ['A.md'], deleted: [] },
        snapshot: service.snapshot(),
        folders: [],
        message: null,
      });
      expect(edgesOf(service.snapshot())).toEqual(['A.md -> B.md']);
      await matchesBuild(service, root);
      expect(await service.syncExternal()).toBeNull();
    },
  );

  it.skipIf(runsAsRoot)(
    'applies the readable changes of a batch and keeps retrying only the unreadable one',
    async () => {
      const { root, service } = await vault({ 'A.md': 'a', 'B.md': 'b', 'C.md': 'c' });
      await put(root, 'A.md', '[[C]]');
      await put(root, 'B.md', '[[C]]');
      await put(root, 'D.md', '[[A]]');
      await chmod(join(root, 'B.md'), 0o000);

      const partial = await service.syncExternal();

      expect(partial?.changes).toEqual({
        added: ['D.md'],
        modified: ['A.md', 'B.md'],
        deleted: [],
      });
      expect(partial?.message).toBe('B.md: unreadable');
      expect(edgesOf(service.snapshot())).toEqual(['A.md -> C.md', 'D.md -> A.md']);

      await chmod(join(root, 'B.md'), 0o644);
      const retried = await service.syncExternal();

      expect(retried?.changes).toEqual({ added: [], modified: ['B.md'], deleted: [] });
      expect(retried?.message).toBeNull();
      await matchesBuild(service, root);
    },
  );
});

describe('own operations do not hide outside changes (AUD-02)', () => {
  const operations: Array<[string, (service: NoteService) => Promise<{ ok: boolean }>]> = [
    ['save', async (service) => service.save('A.md', 'a saved', await opened(service, 'A.md'))],
    ['createNote', (service) => service.createNote('', 'New')],
    ['duplicateNote', (service) => service.duplicateNote('A.md')],
    ['createFolder', (service) => service.createFolder('', 'Folder')],
    ['renameNote', (service) => service.renameNote('A.md', 'Renamed')],
  ];

  it.each(operations)(
    '%s keeps an outside edit of another note for the next sync',
    async (_name, operation) => {
      const { root, service } = await vault({ 'A.md': 'a', 'B.md': 'b' });
      await put(root, 'B.md', 'outside [[A]]');

      expect((await operation(service)).ok).toBe(true);
      const change = await service.syncExternal();

      expect(change?.changes).toEqual({ added: [], modified: ['B.md'], deleted: [] });
      await matchesBuild(service, root);
      expect(await service.syncExternal()).toBeNull();
    },
  );

  it('a deletion keeps an outside edit of another note for the next sync', async () => {
    const { root, service } = await vault({ 'A.md': 'a', 'B.md': 'b' });
    await put(root, 'B.md', 'outside [[A]] [[Gone]]');
    await rm(join(root, 'A.md'));

    expect((await service.removed(['A.md'])).ok).toBe(true);
    const change = await service.syncExternal();

    expect(change?.changes).toEqual({ added: [], modified: ['B.md'], deleted: [] });
    await matchesBuild(service, root);
  });
});

describe('own operations and outside changes in a fixed interleaving', () => {
  it('an outside edit of the saved note made after the engine read it is found by the next sync', async () => {
    const engine = new SynoraEngine();
    const update = engine.update.bind(engine);
    let interfere = false;
    const { root, service } = await vault({ 'A.md': 'a', 'B.md': 'b' }, engine);
    engine.update = async (changes) => {
      await update(changes);
      if (interfere) {
        interfere = false;
        await put(root, 'A.md', 'outside after the read [[B]]');
      }
    };
    const baseline = await opened(service, 'A.md');
    interfere = true;

    expect((await service.save('A.md', 'saved', baseline)).ok).toBe(true);
    expect(edgesOf(service.snapshot())).toEqual([]);
    const change = await service.syncExternal();

    expect(change?.changes).toEqual({ added: [], modified: ['A.md'], deleted: [] });
    expect(edgesOf(service.snapshot())).toEqual(['A.md -> B.md']);
    await matchesBuild(service, root);
  });

  it('a sync requested while a save is updating the graph runs after it and sees the outside edit', async () => {
    const events: string[] = [];
    let release: () => void = () => undefined;
    const waiting = new Promise<void>((resolve) => {
      release = resolve;
    });
    let entered: () => void = () => undefined;
    const inside = new Promise<void>((resolve) => {
      entered = resolve;
    });
    let hold = false;
    const engine = new SynoraEngine({
      parse: (file) => {
        events.push(`parse ${file.relativePath}`);
        return parseNote(file);
      },
    });
    const update = engine.update.bind(engine);
    engine.update = async (changes) => {
      if (hold) {
        hold = false;
        entered();
        await waiting;
      }
      events.push(`update ${JSON.stringify(changes)}`);
      return update(changes);
    };
    const { root, service } = await vault({ 'A.md': 'a', 'B.md': 'b' }, engine);
    const baseline = await opened(service, 'A.md');
    events.length = 0;
    hold = true;

    const saving = service.save('A.md', 'a [[B]]', baseline);
    await inside;
    await put(root, 'B.md', 'outside [[A]]');
    const syncing = service.syncExternal();
    await new Promise((resolve) => setTimeout(resolve, 20));
    events.push('released');
    release();

    expect((await saving).ok).toBe(true);
    const change = await syncing;

    expect(events).toEqual([
      'released',
      'update {"added":[],"modified":["A.md"],"deleted":[]}',
      'parse A.md',
      'update {"added":[],"modified":["B.md"],"deleted":[]}',
      'parse B.md',
    ]);
    expect(change?.changes).toEqual({ added: [], modified: ['B.md'], deleted: [] });
    expect(edgesOf(service.snapshot())).toEqual(['A.md -> B.md', 'B.md -> A.md']);
    await matchesBuild(service, root);
    expect(await service.syncExternal()).toBeNull();
  });

  it('a save requested while a sync is updating the graph waits and keeps both changes', async () => {
    const events: string[] = [];
    let release: () => void = () => undefined;
    const waiting = new Promise<void>((resolve) => {
      release = resolve;
    });
    let entered: () => void = () => undefined;
    const inside = new Promise<void>((resolve) => {
      entered = resolve;
    });
    let hold = false;
    const engine = new SynoraEngine();
    const update = engine.update.bind(engine);
    engine.update = async (changes) => {
      if (hold) {
        hold = false;
        entered();
        await waiting;
      }
      events.push(`update ${JSON.stringify(changes)}`);
      return update(changes);
    };
    const { root, service } = await vault({ 'A.md': 'a', 'B.md': 'b' }, engine);
    const baseline = await opened(service, 'A.md');
    await put(root, 'B.md', 'outside [[A]]');
    hold = true;

    const syncing = service.syncExternal();
    await inside;
    const saving = service.save('A.md', 'a [[B]]', baseline);
    await new Promise((resolve) => setTimeout(resolve, 20));
    events.push('released');
    release();

    expect((await syncing)?.changes).toEqual({ added: [], modified: ['B.md'], deleted: [] });
    expect((await saving).ok).toBe(true);
    expect(events).toEqual([
      'released',
      'update {"added":[],"modified":["B.md"],"deleted":[]}',
      'update {"added":[],"modified":["A.md"],"deleted":[]}',
    ]);
    await matchesBuild(service, root);
    expect(await service.syncExternal()).toBeNull();
  });
});

const NAMES = ['A', 'B', 'C', 'Ж', 'x y'];
const target = fc.constantFrom(...NAMES, 'A copy', 'Missing');
const links = fc
  .array(target, { maxLength: 3 })
  .map((targets) => targets.map((name) => `[[${name}]]`).join(' '));
const frontmatter = fc.oneof(
  fc.constant(''),
  fc
    .record({
      title: fc.option(fc.constantFrom(...NAMES, 'Shared'), { nil: undefined }),
      alias: fc.option(fc.constantFrom(...NAMES, 'Alias'), { nil: undefined }),
    })
    .map(({ title, alias }) => {
      const lines = [
        ...(title === undefined ? [] : [`title: "${title}"`]),
        ...(alias === undefined ? [] : [`aliases: ["${alias}"]`]),
      ];
      return lines.length === 0 ? '' : `---\n${lines.join('\n')}\n---\n`;
    }),
);
const body = fc.tuple(frontmatter, links).map(([head, text]) => `${head}${text}`);

type Step =
  | { kind: 'outside-write'; name: string; body: string }
  | { kind: 'outside-delete'; name: string }
  | { kind: 'save'; name: string; body: string }
  | { kind: 'create'; name: string }
  | { kind: 'duplicate'; name: string }
  | { kind: 'rename'; name: string; to: string }
  | { kind: 'delete'; name: string }
  | { kind: 'sync' };

const name = fc.constantFrom(...NAMES);
const step: fc.Arbitrary<Step> = fc.oneof(
  fc.record({ kind: fc.constant('outside-write' as const), name, body }),
  fc.record({ kind: fc.constant('outside-delete' as const), name }),
  fc.record({ kind: fc.constant('save' as const), name, body }),
  fc.record({ kind: fc.constant('create' as const), name }),
  fc.record({ kind: fc.constant('duplicate' as const), name }),
  fc.record({ kind: fc.constant('rename' as const), name, to: name }),
  fc.record({ kind: fc.constant('delete' as const), name }),
  fc.constant({ kind: 'sync' as const }),
);

async function exists(root: string, path: string): Promise<boolean> {
  return lstat(join(root, path)).then(
    () => true,
    () => false,
  );
}

async function perform(root: string, service: NoteService, action: Step): Promise<void> {
  switch (action.kind) {
    case 'outside-write':
      await put(root, `${action.name}.md`, action.body);
      return;
    case 'outside-delete':
      await rm(join(root, `${action.name}.md`), { force: true });
      return;
    case 'save': {
      const read = await service.read(`${action.name}.md`);
      if (read.ok) {
        await service.save(read.note.id, action.body, read.note.baseline);
      }
      return;
    }
    case 'create':
      await service.createNote('', action.name);
      return;
    case 'duplicate':
      await service.duplicateNote(`${action.name}.md`);
      return;
    case 'rename':
      await service.renameNote(`${action.name}.md`, action.to);
      return;
    case 'delete': {
      const id = `${action.name}.md`;
      if (service.snapshot().notes.some((note) => note.id === id) && (await exists(root, id))) {
        await rm(join(root, id));
        await service.removed([id]);
      }
      return;
    }
    case 'sync': {
      const change = await service.syncExternal();
      if (change !== null) {
        expect(change.message).toBeNull();
        await matchesBuild(service, root);
      }
      return;
    }
  }
}

describe('own operations mixed with outside changes, differential against build()', () => {
  it('after any sequence and a final sync the graph equals a fresh build() and nothing is pending', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(step, { minLength: 1, maxLength: 14, size: 'max' }),
        async (steps) => {
          const { root, service } = await vault({
            'A.md': '[[B]]',
            'B.md': '[[C]] [[Ж]]',
            'C.md': '',
          });
          try {
            for (const action of steps) {
              await perform(root, service, action);
            }
            await service.syncExternal();
            await matchesBuild(service, root);
            expect(await service.syncExternal()).toBeNull();
          } finally {
            await rm(root, { recursive: true, force: true });
          }
        },
      ),
      runs(20261214, 60),
    );
  }, 120_000);
});

describe('renaming a note by changing only its letter case (AUD-06)', () => {
  it('works through the desktop service and leaves nothing for the next sync', async () => {
    const { root, service } = await vault({ 'note.md': 'n', 'Index.md': '[[note]]' });
    const insensitive = await lstat(join(root, 'NOTE.md')).then(
      () => true,
      () => false,
    );

    const result = await service.renameNote('note.md', 'Note');

    expect(result.ok).toBe(true);
    expect(result.ok && [result.from, result.note.id]).toEqual(['note.md', 'Note.md']);
    expect(edgesOf(service.snapshot())).toEqual(['Index.md -> Note.md']);
    await matchesBuild(service, root);
    expect(await service.syncExternal()).toBeNull();
    expect(insensitive || (await exists(root, 'note.md')) === false).toBe(true);
  });
});
