import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('node:crypto', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:crypto')>();
  return { ...actual, randomBytes: () => Buffer.from('000000000000', 'hex') };
});

const { ReplaceError, replaceFile } = await import('../../src/engine/file-replace.js');
const folders: string[] = [];

afterEach(async () => {
  for (const folder of folders.splice(0)) {
    await rm(folder, { recursive: true, force: true });
  }
});

it('never writes over a file that already has the temporary name', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'synora-collision-'));
  folders.push(folder);
  const taken = join(folder, '.A.md.000000000000.synora-tmp');
  await writeFile(join(folder, 'A.md'), 'note');
  await writeFile(taken, 'someone else');

  const error = await replaceFile(join(folder, 'A.md'), 'new').then(
    () => null,
    (caught: unknown) => caught,
  );

  expect(error).toBeInstanceOf(ReplaceError);
  expect([
    (error as InstanceType<typeof ReplaceError>).reason,
    (error as InstanceType<typeof ReplaceError>).path,
  ]).toEqual(['changed', taken]);
  expect(await readFile(join(folder, 'A.md'), 'utf8')).toBe('note');
  expect(await readFile(taken, 'utf8')).toBe('someone else');
  expect((await readdir(folder)).sort()).toEqual(['.A.md.000000000000.synora-tmp', 'A.md']);
});
