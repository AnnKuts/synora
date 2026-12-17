import { lstat, mkdir, readdir, stat } from 'node:fs/promises';
import { basename, join } from 'node:path';

export async function prepareNewVault(directory: string): Promise<string | null> {
  const name = basename(directory);
  try {
    await mkdir(directory);
    return null;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') {
      return `Cannot create ${name}: ${(error as Error).message}`;
    }
  }
  const stats = await stat(directory);
  if (!stats.isDirectory()) {
    return `${name} already exists and is not a folder`;
  }
  return (await readdir(directory)).length === 0
    ? null
    : `${name} already exists and is not empty; open it instead`;
}

export async function defaultVaultDirectory(documents: string): Promise<string> {
  const directory = join(documents, 'Synora');
  await mkdir(directory, { recursive: true });
  if (!(await lstat(directory)).isDirectory()) {
    throw new Error(`Cannot use ${directory} as a notes folder`);
  }
  return directory;
}
