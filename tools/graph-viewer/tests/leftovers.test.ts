import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { leftoverOf } from '../../../src/engine/file-replace.js';
import { excludedDirectories } from '../../../src/scanner/markdown-scanner.js';
import { findLeftovers } from '../leftovers.js';
import { openVault } from '../note-service.js';
import { SERVICE_DIRECTORIES } from '../vault-policy.js';

const roots: string[] = [];

afterEach(async () => {
  for (const root of roots.splice(0)) {
    await rm(root, { recursive: true, force: true });
  }
});

async function folder(files: Record<string, string>): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'synora-leftovers-'));
  roots.push(root);
  for (const [path, content] of Object.entries(files)) {
    await mkdir(join(root, path, '..'), { recursive: true });
    await writeFile(join(root, path), content);
  }
  return root;
}

const SAVE = '.A.md.0123456789ab.synora-tmp';
const PARKED = '.note.md.fedcba987654.synora-rename';

describe('names of files left by an interrupted save or rename', () => {
  it.each([
    [SAVE, { original: 'A.md', kind: 'save' }],
    [PARKED, { original: 'note.md', kind: 'rename' }],
    ['.x.y.md.000000000000.synora-tmp', { original: 'x.y.md', kind: 'save' }],
    ['A.md.0123456789ab.synora-tmp', null],
    ['.A.md.0123456789a.synora-tmp', null],
    ['.A.md.0123456789AB.synora-tmp', null],
    ['.A.md.0123456789ab.synora-tmpx', null],
    ['.A.md', null],
  ])('%s', (name, expected) => {
    expect(leftoverOf(name)).toEqual(expected);
  });
});

describe('finding left-over files when a vault opens', () => {
  it('lists them in every folder, skips excluded folders and symbolic links', async () => {
    const root = await folder({
      'A.md': 'a',
      [SAVE]: 'unsaved text',
      [`sub/${PARKED}`]: 'parked note',
      [`.trash/${SAVE}`]: 'in an excluded folder',
      'sub/.B.md.0123456789ab.synora-tmpx': 'not ours',
    });
    await symlink(join(root, SAVE), join(root, '.C.md.0123456789ab.synora-tmp'));

    expect(await findLeftovers(root, excludedDirectories(SERVICE_DIRECTORIES))).toEqual([
      { path: SAVE, kind: 'save', note: 'A.md' },
      { path: `sub/${PARKED}`, kind: 'rename', note: 'sub/note.md' },
    ]);
  });
});

describe('recovering a left-over file from the desktop service', () => {
  it('lists the left-overs of the opened vault', async () => {
    const root = await folder({ 'A.md': 'a', [SAVE]: 'unsaved text' });
    const service = await openVault(root);

    expect(await service.leftovers()).toEqual([{ path: SAVE, kind: 'save', note: 'A.md' }]);
  });

  it('restores a parked note at its own path when that path is free and keeps the hidden file', async () => {
    const root = await folder({ 'Index.md': '[[note]]', [PARKED]: '# parked\n' });
    const service = await openVault(root);

    const result = await service.recoverLeftover(PARKED);

    expect(result.ok && [result.note.id, result.note.content]).toEqual(['note.md', '# parked\n']);
    expect(result.ok && result.leftovers).toEqual([
      { path: PARKED, kind: 'rename', note: 'note.md' },
    ]);
    expect((await readdir(root)).sort()).toEqual([PARKED, 'Index.md', 'note.md']);
    expect(service.snapshot().edges).toEqual([{ source: 'Index.md', target: 'note.md' }]);
  });

  it('restores an unsaved copy next to its note under a new name, never over an existing file', async () => {
    const root = await folder({
      'A.md': 'saved text',
      'A (recovered).md': 'an earlier recovery',
      [SAVE]: 'unsaved text',
    });
    const service = await openVault(root);

    const result = await service.recoverLeftover(SAVE);

    expect(result.ok && result.note.id).toBe('A (recovered 2).md');
    expect(await readFile(join(root, 'A (recovered 2).md'), 'utf8')).toBe('unsaved text');
    expect(await readFile(join(root, 'A.md'), 'utf8')).toBe('saved text');
    expect(await readFile(join(root, 'A (recovered).md'), 'utf8')).toBe('an earlier recovery');
    expect(await readFile(join(root, SAVE), 'utf8')).toBe('unsaved text');
  });

  it.each(['A.md', '../outside.synora-tmp', `x/${SAVE}`, '.A.md.0123456789ab.synora-tmpx'])(
    'refuses %j, which is not a left-over file of this vault',
    async (path) => {
      const root = await folder({ 'A.md': 'a', [SAVE]: 'unsaved text' });
      const service = await openVault(root);

      expect(await service.recoverLeftover(path)).toEqual({
        ok: false,
        message: `${path} is not a left-over file of this vault`,
      });
      expect((await readdir(root)).sort()).toEqual([SAVE, 'A.md']);
    },
  );

  it('refuses to recover into a folder that became a symbolic link after the listing', async () => {
    const root = await folder({ 'A.md': 'a' });
    const outside = await folder({ [SAVE]: 'outside text' });
    await symlink(outside, join(root, 'linked'));
    const service = await openVault(root);
    service.leftovers = async () => [{ path: `linked/${SAVE}`, kind: 'save', note: 'linked/A.md' }];

    expect(await service.recoverLeftover(`linked/${SAVE}`)).toEqual({
      ok: false,
      message: 'linked is not a folder inside the vault',
    });
    expect((await readdir(outside)).sort()).toEqual([SAVE]);
    expect(service.snapshot().notes.map((note) => note.id)).toEqual(['A.md']);
  });

  it('recovers a left-over file inside a real subfolder', async () => {
    const root = await folder({ 'sub/A.md': 'a', [`sub/${SAVE}`]: 'unsaved text' });
    const service = await openVault(root);

    const result = await service.recoverLeftover(`sub/${SAVE}`);

    expect(result.ok && result.note.id).toBe('sub/A (recovered).md');
    expect(await readFile(join(root, 'sub/A (recovered).md'), 'utf8')).toBe('unsaved text');
  });

  it('reveals a left-over file, and only one of this vault', async () => {
    const root = await folder({ 'A.md': 'a', [SAVE]: 'unsaved text' });
    const service = await openVault(root);

    expect(await service.revealPath(SAVE)).toBe(join(root, SAVE));
    expect(await service.revealPath('.Z.md.0123456789ab.synora-tmp')).toBeNull();
  });
});
