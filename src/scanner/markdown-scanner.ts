import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';

export interface ScannedFile {
  fileName: string;
  relativePath: string;
  content: string;
}

export type ScanErrorReason = 'not-found' | 'not-a-directory' | 'unreadable';

export class ScanError extends Error {
  readonly path: string;
  readonly reason: ScanErrorReason;

  constructor(path: string, reason: ScanErrorReason, cause: unknown) {
    super(`Cannot scan ${path}: ${reason}`, { cause });
    this.name = 'ScanError';
    this.path = path;
    this.reason = reason;
  }
}

const MARKDOWN_EXTENSION = '.md';
const BYTE_ORDER_MARK = '﻿';

function reasonFor(error: unknown): ScanErrorReason {
  const code = (error as NodeJS.ErrnoException).code;
  if (code === 'ENOENT') return 'not-found';
  if (code === 'ENOTDIR') return 'not-a-directory';
  return 'unreadable';
}

async function attempt<T>(path: string, operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    throw new ScanError(path, reasonFor(error), error);
  }
}

async function collect(
  root: string,
  relativeDirectory: string,
  files: ScannedFile[],
): Promise<void> {
  const directory = join(root, relativeDirectory);
  const entries = await attempt(directory, () => readdir(directory, { withFileTypes: true }));
  for (const entry of entries) {
    const relativePath =
      relativeDirectory === '' ? entry.name : `${relativeDirectory}/${entry.name}`;
    if (entry.isDirectory()) {
      await collect(root, relativePath, files);
    } else if (entry.isFile() && entry.name.endsWith(MARKDOWN_EXTENSION)) {
      const path = join(root, relativePath);
      const content = await attempt(path, () => readFile(path, 'utf8'));
      files.push({
        fileName: entry.name,
        relativePath,
        content: content.startsWith(BYTE_ORDER_MARK) ? content.slice(1) : content,
      });
    }
  }
}

export async function scanMarkdownFiles(root: string): Promise<ScannedFile[]> {
  const rootStats = await attempt(root, () => stat(root));
  if (!rootStats.isDirectory()) {
    throw new ScanError(root, 'not-a-directory', undefined);
  }
  const files: ScannedFile[] = [];
  await collect(root, '', files);
  return files.sort((a, b) =>
    a.relativePath < b.relativePath ? -1 : a.relativePath > b.relativePath ? 1 : 0,
  );
}
