import { chmod, mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  RenameError,
  type RenameErrorReason,
  SynoraEngine,
  UnknownNoteError,
  UnsupportedOperationError,
} from '../../src/index.js';
import { filesOf, stateOf, textOf, vaultWith } from './support/vault-files.js';

const roots: string[] = [];

afterEach(async () => {
  for (const root of roots.splice(0)) {
    await rm(root, { recursive: true, force: true });
  }
});

async function built(files: Record<string, string | Buffer>) {
  const root = await vaultWith(files);
  roots.push(root);
  const engine = new SynoraEngine();
  await engine.build(root);
  return { root, engine };
}

async function expectRebuildEqual(root: string, engine: SynoraEngine): Promise<void> {
  const fresh = new SynoraEngine();
  await fresh.build(root);
  expect(stateOf(engine)).toEqual(stateOf(fresh));
}

async function expectRejected(
  files: Record<string, string | Buffer>,
  from: string,
  to: string,
  reason: RenameErrorReason,
  change?: (root: string) => Promise<void>,
): Promise<RenameError> {
  const { root, engine } = await built(files);
  await change?.(root);
  const bytes = await filesOf(root);
  const state = stateOf(engine);

  const error: unknown = await engine.renameNote(from, to).catch((caught: unknown) => caught);

  expect(error).toBeInstanceOf(RenameError);
  expect((error as RenameError).reason).toBe(reason);
  expect(await filesOf(root)).toEqual(bytes);
  expect(stateOf(engine)).toEqual(state);
  return error as RenameError;
}

describe('SynoraEngine.renameNote() — link rewriting (extension x3)', () => {
  it('rewrites every occurrence that resolved to the note, keeps headings, labels and all other bytes, and matches a fresh build', async () => {
    const { root, engine } = await built({
      'CS/Graph.md':
        '---\ntitle: Graph Theory\naliases: [Graphs]\n---\nSelf [[Graph]] and [[CS/Graph#Top|top]].\n',
      'Index.md':
        'See [[Graph]], [[Graph#Intro|intro]], [[CS/Graph]], [[Graph Theory]], [[Graphs|g]] and [[Graph]] again.\n' +
        '`[[Graph]]` stays.\n\n<!-- [[Graph]] -->\n',
      'Other.md': 'Unrelated [[Index]] and [[Missing]].\n',
    });

    const result = await engine.renameNote('CS/Graph.md', 'Math/Networks.md');

    expect(result).toEqual({
      from: 'CS/Graph.md',
      to: 'Math/Networks.md',
      rewritten: [
        { source: 'Math/Networks.md', before: '[[Graph]]', after: '[[Networks]]' },
        {
          source: 'Math/Networks.md',
          before: '[[CS/Graph#Top|top]]',
          after: '[[Math/Networks#Top|top]]',
        },
        { source: 'Index.md', before: '[[Graph]]', after: '[[Networks]]' },
        { source: 'Index.md', before: '[[Graph#Intro|intro]]', after: '[[Networks#Intro|intro]]' },
        { source: 'Index.md', before: '[[CS/Graph]]', after: '[[Math/Networks]]' },
        { source: 'Index.md', before: '[[Graph]]', after: '[[Networks]]' },
      ],
    });
    expect(textOf(await filesOf(root))).toEqual({
      'Index.md':
        'See [[Networks]], [[Networks#Intro|intro]], [[Math/Networks]], [[Graph Theory]], [[Graphs|g]] and [[Networks]] again.\n' +
        '`[[Graph]]` stays.\n\n<!-- [[Graph]] -->\n',
      'Math/Networks.md':
        '---\ntitle: Graph Theory\naliases: [Graphs]\n---\nSelf [[Networks]] and [[Math/Networks#Top|top]].\n',
      'Other.md': 'Unrelated [[Index]] and [[Missing]].\n',
    });
    expect(
      engine
        .getLinks()
        .filter((link) => link.source === 'Index.md')
        .map((link) => [link.text, link.status === 'resolved' ? link.target : link.status]),
    ).toEqual([
      ['[[Networks]]', 'Math/Networks.md'],
      ['[[Networks#Intro|intro]]', 'Math/Networks.md'],
      ['[[Math/Networks]]', 'Math/Networks.md'],
      ['[[Graph Theory]]', 'Math/Networks.md'],
      ['[[Graphs|g]]', 'Math/Networks.md'],
      ['[[Networks]]', 'Math/Networks.md'],
    ]);
    expect(engine.getOutgoing('Math/Networks.md')).toEqual(['Math/Networks.md']);
    await expectRebuildEqual(root, engine);
  });

  it('keeps a bare name when only the folder changes and rewrites path links', async () => {
    const { root, engine } = await built({
      'A/Note.md': '',
      'Index.md': '[[Note]] [[A/Note|label]]\n',
    });

    await engine.renameNote('A/Note.md', 'B/Note.md');

    expect(textOf(await filesOf(root))).toEqual({
      'B/Note.md': '',
      'Index.md': '[[Note]] [[B/Note|label]]\n',
    });
    await expectRebuildEqual(root, engine);
  });

  it('writes the path when the new file name alone would be ambiguous', async () => {
    const { root, engine } = await built({
      'A/Note.md': '',
      'X/Dup.md': '',
      'Index.md': '[[Note]]\n',
    });

    await engine.renameNote('A/Note.md', 'B/Dup.md');

    expect(textOf(await filesOf(root))['Index.md']).toBe('[[B/Dup]]\n');
    await expectRebuildEqual(root, engine);
  });

  it('escapes inline syntax in the new name and keeps escapes written in headings and labels', async () => {
    const { root, engine } = await built({
      'Gr#aph.md': '',
      'Index.md': '[[Gr\\#aph#H\\|x|L]] and [[Gr\\#aph]]\n',
    });

    await engine.renameNote('Gr#aph.md', 'C# [draft] `v1`.md');

    expect(textOf(await filesOf(root))['Index.md']).toBe(
      '[[C\\# \\[draft\\] \\`v1\\`#H\\|x|L]] and [[C\\# \\[draft\\] \\`v1\\`]]\n',
    );
    expect(engine.getLinks().map((link) => link.status === 'resolved' && link.target)).toEqual([
      'C# [draft] `v1`.md',
      'C# [draft] `v1`.md',
    ]);
    await expectRebuildEqual(root, engine);
  });

  it('preserves a byte order mark and CRLF line endings byte for byte', async () => {
    const { root, engine } = await built({
      'Old.md': '﻿---\r\ntitle: T\r\n---\r\n[[Old]]\r\n',
      'Index.md': '﻿a [[Old]]\r\nb\r\n',
    });

    await engine.renameNote('Old.md', 'New.md');

    const files = await filesOf(root);
    expect(files.get('New.md')).toEqual(Buffer.from('﻿---\r\ntitle: T\r\n---\r\n[[New]]\r\n'));
    expect(files.get('Index.md')).toEqual(Buffer.from('﻿a [[New]]\r\nb\r\n'));
    await expectRebuildEqual(root, engine);
  });
});

describe('SynoraEngine.renameNote() — rejected renames leave files and graph intact', () => {
  it('rejects a destination that is already a note', async () => {
    await expectRejected(
      { 'A.md': '[[B]]', 'B.md': '[[A]]' },
      'A.md',
      'B.md',
      'destination-exists',
    );
  });

  it('rejects a destination that exists on disk without being a note, or lies under a file', async () => {
    await expectRejected(
      { 'A.md': '', 'Folder.md/x.txt': '' },
      'A.md',
      'Folder.md',
      'destination-exists',
    );
    await expectRejected(
      { 'A.md': '', 'Dir/B.md': '' },
      'A.md',
      'Dir/B.md/C.md',
      'destination-excluded',
    );
  });

  it('rejects a rename that would make an unresolved link resolve, and names the link', async () => {
    const error = await expectRejected(
      { 'Old.md': '', 'Index.md': '[[Old]] [[New]]\n' },
      'Old.md',
      'New.md',
      'meaning-changed',
    );

    expect(error.details).toEqual(['Index.md: [[New]] unresolved -> resolved to New.md']);
  });

  it('rejects a rename that would remove a candidate from an ambiguous link or make another link ambiguous', async () => {
    await expectRejected(
      { 'A/Note.md': '', 'B/Note.md': '', 'Index.md': '[[Note]]\n' },
      'A/Note.md',
      'A/Other.md',
      'meaning-changed',
    );
    await expectRejected(
      { 'A/Note.md': '', 'X/Dup.md': '', 'Index.md': '[[Note]] [[Dup]]\n' },
      'A/Note.md',
      'B/Dup.md',
      'meaning-changed',
    );
  });

  it('rejects a rename when a file changed on disk after the last build or update', async () => {
    await expectRejected(
      { 'Old.md': '', 'Index.md': '[[Old]]\n' },
      'Old.md',
      'New.md',
      'stale-note',
      (root) => writeFile(join(root, 'Index.md'), 'edited [[Old]]\n'),
    );
  });

  it('rejects a file that is not valid UTF-8, because rewriting it could not keep its bytes', async () => {
    await expectRejected(
      { 'Old.md': '', 'Index.md': Buffer.from([0x5b, 0x5b, 0x4f, 0x6c, 0x64, 0x5d, 0x5d, 0xff]) },
      'Old.md',
      'New.md',
      'not-utf8',
    );
  });

  it('rejects invalid and unchanged destination paths', async () => {
    for (const to of ['New.txt', '../New.md', 'a//New.md', './New.md', 'a\\New.md', 'New\n.md']) {
      await expectRejected({ 'Old.md': '' }, 'Old.md', to, 'invalid-path');
    }
    await expectRejected({ 'Old.md': '' }, 'Old.md', 'Old.md', 'same-path');
  });

  it('rejects an unknown note and a rename before the first build', async () => {
    const { engine } = await built({ 'A.md': '' });

    await expect(engine.renameNote('Missing.md', 'B.md')).rejects.toBeInstanceOf(UnknownNoteError);
    await expect(new SynoraEngine().renameNote('A.md', 'B.md')).rejects.toBeInstanceOf(
      UnsupportedOperationError,
    );
  });

  it('creates missing folders for the destination', async () => {
    const { root, engine } = await built({ 'A.md': '[[A]]' });
    await mkdir(join(root, 'empty'));

    await engine.renameNote('A.md', 'deep/er/B.md');

    expect(textOf(await filesOf(root))).toEqual({ 'deep/er/B.md': '[[B]]' });
    await expectRebuildEqual(root, engine);
  });
});

describe('SynoraEngine.renameNote() — a link that cannot address the new path', () => {
  it('rejects a move to the root when another file has the same name, because no link text resolves to it', async () => {
    const error = await expectRejected(
      { 'f/A.md': '', 'Old.md': '', 'Index.md': '[[Old]]\n' },
      'Old.md',
      'A.md',
      'unaddressable',
    );

    expect(error.details).toEqual(['Index.md: [[Old]]']);
  });
});

const runsAsRoot = typeof process.getuid === 'function' && process.getuid() === 0;

describe('SynoraEngine.renameNote() — permission bits', () => {
  it('keeps the permission bits of the renamed note: 0600 stays 0600', async () => {
    const { root, engine } = await built({ 'A.md': 'Private [[A]]\n', 'Link.md': '[[A]]\n' });
    await chmod(join(root, 'A.md'), 0o600);

    await engine.renameNote('A.md', 'B.md');

    expect((await stat(join(root, 'B.md'))).mode & 0o7777).toBe(0o600);
    expect(textOf(await filesOf(root))).toEqual({
      'B.md': 'Private [[B]]\n',
      'Link.md': '[[B]]\n',
    });
  });

  it('keeps permission bits that umask would strip: 0666 stays 0666', async () => {
    const { root, engine } = await built({ 'A.md': 'Shared [[A]]\n', 'Link.md': '[[A]]\n' });
    await chmod(join(root, 'A.md'), 0o666);

    await engine.renameNote('A.md', 'B.md');

    expect((await stat(join(root, 'B.md'))).mode & 0o7777).toBe(0o666);
  });
});

describe('SynoraEngine.renameNote() — filesystem filename limits', () => {
  it.each([`${'a'.repeat(300)}.md`, `sub/${'a'.repeat(300)}.md`])(
    'rejects %s with RenameError write-failed and preserves files and graph',
    async (tooLong) => {
      const { root, engine } = await built({ 'A.md': 'Note A\n', 'Link.md': 'See [[A]].\n' });
      const bytes = await filesOf(root);
      const entries = (await readdir(root)).sort();
      const state = stateOf(engine);

      const error: unknown = await engine
        .renameNote('A.md', tooLong)
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(RenameError);
      expect([(error as RenameError).reason, (error as RenameError).details]).toEqual([
        'write-failed',
        [tooLong],
      ]);
      expect((error as RenameError).cause).toMatchObject({ code: 'ENAMETOOLONG' });
      expect(await filesOf(root)).toEqual(bytes);
      expect((await readdir(root)).sort()).toEqual(entries);
      expect(stateOf(engine)).toEqual(state);
      await expectRebuildEqual(root, engine);
    },
  );
});

describe('SynoraEngine.renameNote() — a failed write is rolled back', () => {
  async function expectRolledBack(
    files: Record<string, string>,
    readOnly: string,
    to: string,
  ): Promise<RenameError> {
    const { root, engine } = await built(files);
    await chmod(join(root, readOnly), 0o444);
    const bytes = await filesOf(root);
    const entries = (await readdir(root)).sort();
    const state = stateOf(engine);

    const error: unknown = await engine.renameNote('A.md', to).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(RenameError);
    expect([(error as RenameError).reason, (error as RenameError).details]).toEqual([
      'write-failed',
      [readOnly],
    ]);
    expect((error as RenameError).cause).toMatchObject({ code: 'EACCES' });
    expect(await filesOf(root)).toEqual(bytes);
    expect((await readdir(root)).sort()).toEqual(entries);
    expect((await stat(join(root, readOnly))).mode & 0o777).toBe(0o444);
    expect(stateOf(engine)).toEqual(state);
    await expectRebuildEqual(root, engine);
    return error as RenameError;
  }

  it.skipIf(runsAsRoot)(
    'removes the new file when a read-only referencing file cannot be rewritten',
    async () => {
      await expectRolledBack({ 'A.md': 'Note A\n', 'Link.md': 'See [[A]].\n' }, 'Link.md', 'B.md');
    },
  );

  it.skipIf(runsAsRoot)(
    'restores a referencing file that was already rewritten and removes created folders',
    async () => {
      await expectRolledBack(
        {
          'A.md': '[[A]] self\n',
          'Link1.md': 'First [[A]] and [[A|again]].\n',
          'Link2.md': 'Second [[A#H]].\n',
          'Other.md': '[[Link1]]\n',
        },
        'Link2.md',
        'new/deep/B.md',
      );
    },
  );
});

describe('SynoraEngine.renameNote() — what a refusal names, and ambiguity kept as it was (EXT-03)', () => {
  it('names the path in the details of each refusal', async () => {
    const exists = await expectRejected(
      { 'A.md': '', 'B.md': '' },
      'A.md',
      'B.md',
      'destination-exists',
    );
    const onDisk = await expectRejected(
      { 'A.md': '', 'F.md/x.txt': '' },
      'A.md',
      'F.md',
      'destination-exists',
    );
    const same = await expectRejected({ 'Old.md': '' }, 'Old.md', 'Old.md', 'same-path');
    const binary = await expectRejected(
      { 'Old.md': '', 'Index.md': Buffer.from([0x5b, 0x5b, 0x4f, 0x6c, 0x64, 0x5d, 0x5d, 0xff]) },
      'Old.md',
      'New.md',
      'not-utf8',
    );

    expect([exists.details, onDisk.details, same.details, binary.details]).toEqual([
      ['B.md'],
      ['F.md'],
      ['Old.md'],
      ['Index.md'],
    ]);
  });

  it('names the ambiguous link whose candidates would change', async () => {
    const error = await expectRejected(
      { 'A/Note.md': '', 'B/Note.md': '', 'Index.md': '[[Note]]\n' },
      'A/Note.md',
      'A/Other.md',
      'meaning-changed',
    );

    expect(error.details).toEqual([
      'Index.md: [[Note]] ambiguous between A/Note.md, B/Note.md -> resolved to B/Note.md',
    ]);
  });

  it('rejects a rename that adds a candidate to a link that stays ambiguous', async () => {
    const error = await expectRejected(
      { 'A/Note.md': '', 'B/Note.md': '', 'C/Other.md': '', 'Index.md': '[[Note]]\n' },
      'C/Other.md',
      'C/Note.md',
      'meaning-changed',
    );

    expect(error.details).toEqual([
      'Index.md: [[Note]] ambiguous between A/Note.md, B/Note.md -> ambiguous between A/Note.md, B/Note.md, C/Note.md',
    ]);
  });

  it('moves one candidate of an ambiguous link and keeps the link ambiguous between the same notes', async () => {
    const { root, engine } = await built({
      'A/Note.md': '',
      'B/Note.md': '',
      'Index.md': '[[Note]]\n',
    });

    await engine.renameNote('A/Note.md', 'C/Note.md');

    expect(textOf(await filesOf(root))['Index.md']).toBe('[[Note]]\n');
    expect(
      engine
        .getLinks()
        .map((link) => [link.status, link.status === 'ambiguous' ? link.candidates : []]),
    ).toEqual([['ambiguous', ['B/Note.md', 'C/Note.md']]]);
    await expectRebuildEqual(root, engine);
  });

  it('says why update and renameNote need a build first', async () => {
    const engine = new SynoraEngine();

    expect(
      await engine
        .update({ added: [], modified: [], deleted: [] })
        .catch((caught: unknown) => caught),
    ).toEqual(new UnsupportedOperationError('update', 'build() must succeed before update()'));
    expect(
      String(
        await engine
          .update({ added: [], modified: [], deleted: [] })
          .catch((caught: unknown) => caught),
      ),
    ).toBe(
      'UnsupportedOperationError: update is not supported: build() must succeed before update()',
    );
    expect(
      String(await engine.renameNote('A.md', 'B.md').catch((caught: unknown) => caught)),
    ).toMatch(
      /^UnsupportedOperationError: renameNote is not supported: build\(\) must succeed before /,
    );
  });
});
