import { vaultImagePath } from '../src/vault-image.js';
import { filesOf, textOf, stateOf } from '../../../tests/engine/support/vault-files.js';
import { SERVICE_DIRECTORIES } from '../vault-policy.js';
import { comparable } from './comparable-snapshot.js';
import { chmod, readFile, lstat, mkdir, mkdtemp, rm, utimes, writeFile } from 'node:fs/promises';
import fc from 'fast-check';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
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

const NAMES = ['A', 'B', 'C', 'Ж', 'x y', '📚', 'résumé', 'a copy'];
const target = fc.constantFrom(...NAMES, 'A copy', 'Missing');
const links = fc
  .array(target, { maxLength: 3, size: 'max' })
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
            let synchronized = true;
            for (const action of steps) {
              await perform(root, service, action);
              if (action.kind === 'outside-write' || action.kind === 'outside-delete')
                synchronized = false;
              if (action.kind === 'sync') synchronized = true;
              if (synchronized) await matchesBuild(service, root);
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

// Each run exercises every operation. The scratch note is always a valid
// rename target. Only Index links to it, so its exact rewrite is known.
const scenario = fc.record({
  folders: fc.array(fc.constantFrom('курс', '📚', 'two words', '子'), {
    minLength: 1,
    maxLength: 4,
    size: 'max',
  }),
  stem: fc.oneof(
    fc.constantFrom(
      'Café',
      'Cafe\u0301',
      'Ж',
      '🌱',
      'a copy',
      'a copy 2',
      'notes.md',
      'x'.repeat(180),
    ),
    fc.stringMatching(/^[a-z]{1,12}$/).map((s) => 'file-' + s),
  ),
  bom: fc.boolean(),
  eol: fc.constantFrom('\n', '\r\n', 'mixed'),
  padding: fc.constantFrom(0, 1, 255, 4096, 16384),
  occupied: fc.integer({ min: 0, max: 3 }),
  actions: fc.shuffledSubarray(
    ['create', 'save', 'rename', 'duplicate', 'paste', 'delete', 'external', 'reject'] as const,
    { minLength: 8, maxLength: 8 },
  ),
});

it('checks a byte model and fresh desktop build after every synchronized step', async () => {
  await fc.assert(
    fc.asyncProperty(scenario, async ({ folders, stem, bom, eol, padding, occupied, actions }) => {
      const folder = folders.join('/');
      const source = folder + '/' + stem + '.md';
      const lines = [
        '---',
        'title: Shared',
        'aliases: [Alias]',
        'tags: [course]',
        '---',
        '[[' + stem + ']] [[Missing]] ![diagram](./a.png) [doc](../other.md)',
        'x'.repeat(padding),
      ];
      const content =
        (bom ? '\uFEFF' : '') +
        lines.join(eol === 'mixed' ? '\r\n' : eol) +
        (eol === 'mixed' ? '\n' : '');
      let draft = 'Draft';
      const index = () => '[[Shared]] [[Alias]] [[Missing]] [[Index]] [[' + draft + ']]';
      const files: Record<string, string> = {
        [source]: content,
        [folder + '/a.png']: 'attachment',
        'Index.md': index(),
        'Draft.md': 'draft',
        'Discard.md': 'discard',
        '.trash/Ignored.md': '[[Shared]]',
        'a.png': 'different',
        [stem + '.md']: 'collision',
      };
      for (let i = 1; i <= occupied; i++)
        files[folder + '/' + stem + ' copy' + (i === 1 ? '' : ' ' + i) + '.md'] = 'unrelated ' + i;
      const model = new Map(
        Object.entries(files).map(([path, value]) => [path, Buffer.from(value)]),
      );
      const engine = new SynoraEngine({ excludedDirectories: SERVICE_DIRECTORIES });
      const { root, service } = await vault(files, engine);
      const verify = async (
        result: { ok: boolean; snapshot?: GraphSnapshot; note?: { id: string } },
        id?: string,
      ) => {
        expect(result.ok).toBe(true);
        if (id) expect(result.note?.id).toBe(id);
        expect(await filesOf(root)).toEqual(model);
        const fresh = new SynoraEngine({ excludedDirectories: SERVICE_DIRECTORIES });
        await fresh.build(root);
        expect(stateOf(engine)).toEqual(stateOf(fresh));
        expect(engine.getIsolatedNotes()).toEqual(fresh.getIsolatedNotes());
        expect(engine.getWeaklyConnectedComponents()).toEqual(fresh.getWeaklyConnectedComponents());
        expect(engine.getProblemLinks()).toEqual(fresh.getProblemLinks());
        expect(engine.findCycle() !== null).toBe(fresh.findCycle() !== null);
        expect(comparable(service.snapshot())).toEqual(
          comparable({ ...createSnapshot(fresh, 'vault'), vaultId: root }),
        );
        expect(result.snapshot).toEqual(service.snapshot());
      };
      try {
        for (const action of actions) {
          switch (action) {
            case 'create': {
              model.set(folder + '/Fresh.md', Buffer.alloc(0));
              await verify(await service.createNote(folder, 'Fresh'), folder + '/Fresh.md');
              break;
            }
            case 'save': {
              const id = draft + '.md';
              model.set(id, Buffer.from('edited [[Shared]]'));
              await verify(
                await service.save(id, 'edited [[Shared]]', await opened(service, id)),
                id,
              );
              break;
            }
            case 'rename': {
              const original = draft + '.md';
              draft = 'Moved';
              model.set('Moved.md', model.get(original)!);
              model.delete(original);
              model.set('Index.md', Buffer.from(index()));
              await verify(await service.renameNote(original, draft), 'Moved.md');
              break;
            }
            case 'duplicate':
            case 'paste': {
              const paste = action === 'paste';
              const expected = paste
                ? stem + ' 2.md'
                : folder +
                  '/' +
                  stem +
                  ' copy' +
                  (occupied === 0 ? '' : ' ' + (occupied + 1)) +
                  '.md';
              model.set(expected, Buffer.from(content));
              await verify(await service.duplicateNote(source, paste ? '' : undefined), expected);
              break;
            }
            case 'delete': {
              await rm(join(root, 'Discard.md'));
              model.delete('Discard.md');
              await verify(await service.removed(['Discard.md']));
              break;
            }
            case 'external': {
              const before = service.snapshot();
              await put(root, 'Missing.md', '[[Alias]]');
              model.set('Missing.md', Buffer.from('[[Alias]]'));
              expect(service.snapshot()).toEqual(before);
              const delta = await service.syncExternal();
              if (!delta || delta.message) throw Error('external write not indexed');
              await verify({ ok: true, snapshot: delta.snapshot });
              break;
            }
            case 'reject': {
              expect((await service.duplicateNote(source, '.trash')).ok).toBe(false);
              await verify({ ok: true, snapshot: service.snapshot() });
              break;
            }
          }
        }
        expect(await service.syncExternal()).toBeNull();
      } finally {
        await rm(root, { recursive: true, force: true });
      }
    }),
    runs(171217, 24),
  );
}, 120000);

describe('copy operations in the service queue', () => {
  it('serializes competing mutations even while the first copy is waiting for indexing', async () => {
    const { root, service, engine } = await vault({ 'A.md': 'old', 'Gone.md': 'gone' });
    const baseline = await opened(service, 'A.md');
    const update = engine.update.bind(engine);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let enter!: () => void;
    const started = new Promise<void>((resolve) => {
      enter = resolve;
    });
    const events: string[] = [];
    engine.update = async (changes) => {
      events.push(...changes.added, ...changes.modified, ...changes.deleted);
      if (changes.added.includes('A copy.md')) {
        enter();
        await gate;
      }
      return update(changes);
    };
    const first = service.duplicateNote('A.md');
    await started;
    try {
      await rm(join(root, 'Gone.md'));
      await put(root, 'External.md', '[[A copy]]');
      const queued = Promise.allSettled([
        first,
        service.createNote('', 'A copy'),
        service.duplicateNote('A.md'),
        service.save('A.md', 'new', baseline),
        service.duplicateNote('A.md'),
        service.renameNote('A.md', 'Moved'),
        service.duplicateNote('Moved.md'),
        service.removed(['Gone.md']),
        service.syncExternal(),
      ] as const);
      release();
      const results = await queued;
      expect(results.map((r) => r.status)).toEqual(Array(9).fill('fulfilled'));
      const values = results.map((r) => {
        if (r.status === 'rejected') throw r.reason;
        return r.value;
      });
      expect(values[0]).toMatchObject({ ok: true, note: { id: 'A copy.md', content: 'old' } });
      expect(values[1]).toMatchObject({ ok: false, message: 'A copy.md already exists' });
      expect(values[2]).toMatchObject({ ok: true, note: { id: 'A copy 2.md', content: 'old' } });
      expect(values[3]).toMatchObject({ ok: true });
      expect(values[4]).toMatchObject({ ok: true, note: { id: 'A copy 3.md', content: 'new' } });
      expect(values[5]).toMatchObject({ ok: true, from: 'A.md' });
      expect(values[6]).toMatchObject({ ok: true, note: { id: 'Moved copy.md', content: 'new' } });
      expect(values[7]).toMatchObject({ ok: true, deleted: ['Gone.md'] });
      expect(values[8]).toMatchObject({
        changes: { added: ['External.md'], modified: [], deleted: [] },
      });
      expect(events[0]).toBe('A copy.md');
      expect(textOf(await filesOf(root))).toEqual({
        'A copy.md': 'old',
        'A copy 2.md': 'old',
        'A copy 3.md': 'new',
        'Moved.md': 'new',
        'Moved copy.md': 'new',
        'External.md': '[[A copy]]',
      });
      await matchesBuild(service, root);
      expect(await service.syncExternal()).toBeNull();
    } finally {
      release();
    }
  });

  it('continues after a rejected queue entry', async () => {
    const { service, root } = await vault({ 'A.md': 'kept' });
    const failed = vi.spyOn(service, 'folders').mockRejectedValueOnce(Error('folder read failed'));
    const [first, second] = await Promise.allSettled([
      service.duplicateNote('A.md'),
      service.duplicateNote('A.md'),
    ]);
    failed.mockRestore();
    expect(first).toMatchObject({ status: 'rejected', reason: Error('folder read failed') });
    expect(second).toMatchObject({
      status: 'fulfilled',
      value: { ok: true, note: { id: 'A copy 2.md' } },
    });
    await matchesBuild(service, root);
    expect(textOf(await filesOf(root))).toEqual({
      'A.md': 'kept',
      'A copy.md': 'kept',
      'A copy 2.md': 'kept',
    });
  });
});

describe('copy relations on real vaults', () => {
  it('same-folder paste equals duplicate, unrelated copies commute and removal restores resolution', async () => {
    const content = '\ufeff---\r\ntitle: T\r\naliases: [Alias]\r\n---\r\n[[A]]\r\n';
    const start = { 'f/A.md': content, 'B.md': 'body', 'I.md': '[[T]] [[Alias]] [[Missing]]' };
    const left = await vault(start);
    const right = await vault(start);
    const initial = await filesOf(left.root);
    const original = left.service.snapshot();
    const links = () => left.engine.getLinks().filter((l) => l.source === 'I.md');
    expect(links().map((l) => l.status)).toEqual(['resolved', 'resolved', 'unresolved']);
    const copy = await left.service.duplicateNote('f/A.md');
    if (!copy.ok) throw Error(copy.message);
    expect(links().slice(0, 2)).toMatchObject(
      ['T', 'Alias'].map(() => ({ status: 'ambiguous', candidates: ['f/A copy.md', 'f/A.md'] })),
    );
    expect((await left.service.duplicateNote('B.md')).ok).toBe(true);
    expect((await right.service.duplicateNote('B.md', '')).ok).toBe(true);
    expect((await right.service.duplicateNote('f/A.md', 'f')).ok).toBe(true);
    expect(await filesOf(right.root)).toEqual(await filesOf(left.root));
    expect(stateOf(right.engine)).toEqual(stateOf(left.engine));
    expect((await left.service.save(copy.note.id, 'edited\ncopy', copy.note.baseline)).ok).toBe(
      true,
    );
    expect(await readFile(join(left.root, 'f/A.md'), 'utf8')).toBe(content);
    expect(await readFile(join(left.root, 'f/A copy.md'), 'utf8')).toBe('\ufeffedited\r\ncopy');
    expect(links().map((l) => l.status)).toEqual(['resolved', 'resolved', 'unresolved']);
    for (const v of [left, right]) {
      for (const id of ['f/A copy.md', 'B copy.md']) {
        await rm(join(v.root, id));
        expect((await v.service.removed([id])).ok).toBe(true);
        await matchesBuild(v.service, v.root);
      }
      expect(await filesOf(v.root)).toEqual(initial);
      expect(comparable(v.service.snapshot())).toEqual(
        comparable({ ...original, vaultId: v.root }),
      );
    }
  });
  it('preserves the entire stem and resolves unchanged attachment text relative to the destination', async () => {
    const text = '![photo](./p.png) [doc](../ref.md) [[ref]]';
    const { service, root } = await vault({
      'src/notes.md.md': text,
      'dst/notes.md.md': 'keep',
      'src/p.png': 'one',
      'dst/p.png': 'two',
      'ref.md': '',
    });
    const result = await service.duplicateNote('src/notes.md.md', 'dst');
    if (!result.ok) throw Error(result.message);
    expect(result.note.id).toBe('dst/notes.md 2.md');
    expect(result.note.content).toBe(text);
    expect(vaultImagePath(result.note.id, './p.png')).toBe('dst/p.png');
    expect(textOf(await filesOf(root))).toEqual({
      'src/notes.md.md': text,
      'dst/notes.md.md': 'keep',
      'src/p.png': 'one',
      'dst/p.png': 'two',
      'ref.md': '',
      'dst/notes.md 2.md': text,
    });
    expect(edgesOf(result.snapshot)).toEqual([
      'dst/notes.md 2.md -> ref.md',
      'src/notes.md.md -> ref.md',
    ]);
  });
});
