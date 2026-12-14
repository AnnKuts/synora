import { type FSWatcher, watch } from 'node:fs';
import { lstat, readdir } from 'node:fs/promises';
import { join, sep } from 'node:path';
import type { FileChanges } from '../../src/types/index.js';
import { isValidNoteId } from '../../src/notes/note-id.js';
import { isSelectedFile, isServiceDirectory } from '../../src/scanner/markdown-scanner.js';

export type Stamps = Map<string, string>;

export async function stampNotes(root: string): Promise<Stamps> {
  const stamps: Stamps = new Map();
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
        if (!isServiceDirectory(entry.name)) {
          pending.push(path);
        }
      } else if (entry.isFile() && entry.name.endsWith('.md') && isValidNoteId(path)) {
        try {
          const stats = await lstat(join(root, path));
          stamps.set(path, `${stats.mtimeMs}:${stats.size}`);
        } catch {
          continue;
        }
      }
    }
  }
  return stamps;
}

export async function stampPaths(root: string, paths: readonly string[]): Promise<Stamps> {
  const stamps: Stamps = new Map();
  for (const path of paths) {
    try {
      if (await isSelectedFile(root, path)) {
        const stats = await lstat(join(root, path));
        stamps.set(path, `${stats.mtimeMs}:${stats.size}`);
      }
    } catch {
      continue;
    }
  }
  return stamps;
}

export function changesBetween(before: Stamps, after: Stamps): FileChanges | null {
  const added: string[] = [];
  const modified: string[] = [];
  const deleted: string[] = [];
  for (const [path, stamp] of after) {
    const previous = before.get(path);
    if (previous === undefined) {
      added.push(path);
    } else if (previous !== stamp) {
      modified.push(path);
    }
  }
  for (const path of before.keys()) {
    if (!after.has(path)) {
      deleted.push(path);
    }
  }
  return added.length + modified.length + deleted.length === 0
    ? null
    : { added: added.sort(), modified: modified.sort(), deleted: deleted.sort() };
}

export interface WatchOptions {
  onError?: (message: string) => void;
  retryMs?: number;
  open?: typeof watch;
}

export function watchFolder(
  root: string,
  onChange: () => void,
  delayMs = 300,
  { onError = () => undefined, retryMs = 2000, open = watch }: WatchOptions = {},
): () => void {
  let timer: NodeJS.Timeout | undefined;
  let retry: NodeJS.Timeout | undefined;
  let watcher: FSWatcher | undefined;
  let stopped = false;
  const start = (): boolean => {
    try {
      const current = open(root, { recursive: true }, (_event, name) => {
        if (name !== null && name.split(sep).some(isServiceDirectory)) {
          return;
        }
        clearTimeout(timer);
        timer = setTimeout(onChange, delayMs);
      });
      current.on('error', (error: Error) => {
        current.close();
        if (watcher === current && !stopped) {
          watcher = undefined;
          onError(error.message);
          retry = setTimeout(restart, retryMs);
        }
      });
      watcher = current;
      return true;
    } catch (error) {
      onError((error as Error).message);
      return false;
    }
  };
  const restart = () => {
    if (!stopped && start()) {
      onChange();
    } else if (!stopped) {
      retry = setTimeout(restart, retryMs);
    }
  };
  start();
  return () => {
    stopped = true;
    clearTimeout(timer);
    clearTimeout(retry);
    watcher?.close();
  };
}
