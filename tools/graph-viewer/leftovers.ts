import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { leftoverOf } from '../../src/engine/file-replace.js';
import type { ExcludedDirectories } from '../../src/scanner/markdown-scanner.js';
import type { Leftover } from './src/note-source.js';

export async function findLeftovers(
  root: string,
  excluded: ExcludedDirectories,
): Promise<Leftover[]> {
  const found: Leftover[] = [];
  const pending = [''];
  for (let folder = pending.pop(); folder !== undefined; folder = pending.pop()) {
    let entries;
    try {
      entries = await readdir(join(root, folder), { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const path = folder === '' ? entry.name : `${folder}/${entry.name}`;
      if (entry.isDirectory()) {
        if (!excluded.has(entry.name)) {
          pending.push(path);
        }
        continue;
      }
      const leftover = entry.isFile() ? leftoverOf(entry.name) : null;
      if (leftover !== null) {
        const note = folder === '' ? leftover.original : `${folder}/${leftover.original}`;
        found.push({ path, kind: leftover.kind, note });
      }
    }
  }
  return found.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}
