import { compareNoteIds, fileNameOf, isValidNoteId } from '../notes/note-id.js';
import { lstat, readdir, readFile, realpath, stat } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';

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
const FOLDER_NAME = /^(?!\.{1,2}$)[^/\\\0]+$/;

export type ExcludedDirectories = ReadonlySet<string>;

export const NO_EXCLUDED_DIRECTORIES: ExcludedDirectories = new Set();

export function excludedDirectories(names: readonly string[]): ExcludedDirectories {
  for (const name of names) {
    if (!FOLDER_NAME.test(name)) {
      throw new TypeError(`Invalid excluded directory "${name}": expected one folder name`);
    }
  }
  return new Set(names);
}

export function inExcludedDirectory(relativePath: string, excluded: ExcludedDirectories): boolean {
  return relativePath
    .split('/')
    .slice(0, -1)
    .some((folder) => excluded.has(folder));
}
const BYTE_ORDER_MARK = '﻿';

export function reasonFor(error: unknown): ScanErrorReason {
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

export async function readMarkdownFile(root: string, relativePath: string): Promise<ScannedFile> {
  const path = join(root, relativePath);
  const content = await attempt(path, () => readFile(path, 'utf8'));
  return {
    fileName: fileNameOf(relativePath),
    relativePath,
    content: content.startsWith(BYTE_ORDER_MARK) ? content.slice(1) : content,
  };
}

export async function isSelectedFile(
  root: string,
  relativePath: string,
  excluded: ExcludedDirectories = NO_EXCLUDED_DIRECTORIES,
): Promise<boolean> {
  if (inExcludedDirectory(relativePath, excluded)) {
    return false;
  }
  const segments = relativePath.split('/');
  let path = root;
  for (const [index, segment] of segments.entries()) {
    path = join(path, segment);
    const current = path;
    const stats = await attempt(current, () => lstat(current));
    const included = index === segments.length - 1 ? stats.isFile() : stats.isDirectory();
    if (!included) {
      return false;
    }
  }
  const [realRoot, realPath] = await Promise.all([
    attempt(root, () => realpath(root)),
    attempt(path, () => realpath(path)),
  ]);
  const actual = relative(realRoot, realPath).split(sep).join('/');
  if (actual !== relativePath) {
    throw new ScanError(path, 'not-found', undefined);
  }
  return true;
}

export async function readSelectedMarkdownFile(
  root: string,
  relativePath: string,
  excluded: ExcludedDirectories = NO_EXCLUDED_DIRECTORIES,
): Promise<ScannedFile | null> {
  return (await isSelectedFile(root, relativePath, excluded))
    ? readMarkdownFile(root, relativePath)
    : null;
}

async function collect(
  root: string,
  relativeDirectory: string,
  files: ScannedFile[],
  invalid: string[],
  excluded: ExcludedDirectories,
): Promise<void> {
  const directory = join(root, relativeDirectory);
  const entries = await attempt(directory, () => readdir(directory, { withFileTypes: true }));
  for (const entry of entries) {
    const relativePath =
      relativeDirectory === '' ? entry.name : `${relativeDirectory}/${entry.name}`;
    if (entry.isDirectory()) {
      if (!excluded.has(entry.name)) {
        await collect(root, relativePath, files, invalid, excluded);
      }
    } else if (entry.isFile() && entry.name.endsWith(MARKDOWN_EXTENSION)) {
      if (isValidNoteId(relativePath)) {
        files.push(await readMarkdownFile(root, relativePath));
      } else {
        invalid.push(relativePath);
      }
    }
  }
}

export async function scanMarkdownFiles(
  root: string,
  invalid: string[] = [],
  excluded: ExcludedDirectories = NO_EXCLUDED_DIRECTORIES,
): Promise<ScannedFile[]> {
  const rootStats = await attempt(root, () => stat(root));
  if (!rootStats.isDirectory()) {
    throw new ScanError(root, 'not-a-directory', undefined);
  }
  const files: ScannedFile[] = [];
  const skipped: string[] = [];
  await collect(root, '', files, skipped, excluded);
  invalid.push(...skipped.sort(compareNoteIds));
  return files.sort((a, b) => compareNoteIds(a.relativePath, b.relativePath));
}
