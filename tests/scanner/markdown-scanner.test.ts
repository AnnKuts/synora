import { chmod, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ScanError, scanMarkdownFiles } from '../../src/scanner/markdown-scanner.js';

const runsAsRoot = process.getuid?.() === 0;
let root: string;

async function writeFiles(files: Record<string, string>): Promise<void> {
  for (const [relativePath, content] of Object.entries(files)) {
    const path = join(root, relativePath);
    await mkdir(join(path, '..'), { recursive: true });
    await writeFile(path, content);
  }
}

async function scanError(path: string): Promise<ScanError> {
  try {
    await scanMarkdownFiles(path);
  } catch (error) {
    return error as ScanError;
  }
  throw new Error('Expected scanMarkdownFiles to reject');
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'synora-scan-'));
});

afterEach(async () => {
  await chmod(root, 0o700).catch(() => undefined);
  await rm(root, { recursive: true, force: true });
});

describe('Markdown Notes Scanner', () => {
  it('AC-01.1, AC-01.2: finds .md files in nested folders and returns file name, root-relative path and content', async () => {
    await writeFiles({
      'Index.md': '# Index',
      'cs/Algorithms.md': 'See [[Graphs]]',
      'cs/graphs/Graph Theory.md': 'Теорія графів',
    });

    const files = await scanMarkdownFiles(root);

    expect(files).toEqual([
      { fileName: 'Index.md', relativePath: 'Index.md', content: '# Index' },
      { fileName: 'Algorithms.md', relativePath: 'cs/Algorithms.md', content: 'See [[Graphs]]' },
      {
        fileName: 'Graph Theory.md',
        relativePath: 'cs/graphs/Graph Theory.md',
        content: 'Теорія графів',
      },
    ]);
  });

  it('AC-01.3: ignores other extensions, upper-case .MD and directories whose name ends in .md', async () => {
    await writeFiles({
      'note.md': 'kept',
      'notes.txt': 'x',
      'readme.markdown': 'x',
      'UPPER.MD': 'x',
      'image.md.png': 'x',
      'folder.md/inner.md': 'nested kept',
    });

    const files = await scanMarkdownFiles(root);

    expect(files.map((file) => file.relativePath)).toEqual(['folder.md/inner.md', 'note.md']);
  });

  it('AC-01.4: returns an empty list for an empty directory and for one without Markdown files', async () => {
    expect(await scanMarkdownFiles(root)).toEqual([]);

    await writeFiles({ 'a.txt': 'x', 'sub/b.json': '{}' });

    expect(await scanMarkdownFiles(root)).toEqual([]);
  });

  it('AC-01.4: rejects a missing directory and a file path with a ScanError naming the path', async () => {
    await writeFiles({ 'note.md': 'x' });
    const missing = join(root, 'missing');
    const file = join(root, 'note.md');

    const missingError = await scanError(missing);
    const fileError = await scanError(file);

    expect(missingError).toBeInstanceOf(ScanError);
    expect(missingError).toMatchObject({ reason: 'not-found', path: missing });
    expect(fileError).toMatchObject({ name: 'ScanError', reason: 'not-a-directory', path: file });
  });

  it.skipIf(runsAsRoot)(
    'AC-01.4: rejects an unreadable root, nested directory or file instead of skipping it',
    async () => {
      await writeFiles({ 'ok.md': 'x', 'locked/inner.md': 'x', 'secret.md': 'x' });
      const locked = join(root, 'locked');
      const secret = join(root, 'secret.md');

      await chmod(locked, 0o000);
      expect(await scanError(root)).toMatchObject({ reason: 'unreadable', path: locked });
      await chmod(locked, 0o700);

      await chmod(secret, 0o000);
      expect(await scanError(root)).toMatchObject({ reason: 'unreadable', path: secret });
      await chmod(secret, 0o600);

      await chmod(root, 0o000);
      expect(await scanError(root)).toMatchObject({ reason: 'unreadable', path: root });
    },
  );

  it('returns files sorted by relative path, identically on repeated scans', async () => {
    await writeFiles({ 'b.md': '', 'a/z.md': '', 'Z.md': '', 'a.md': '', 'a/b/c.md': '' });

    const first = await scanMarkdownFiles(root);
    const second = await scanMarkdownFiles(root);

    expect(first.map((file) => file.relativePath)).toEqual([
      'Z.md',
      'a.md',
      'a/b/c.md',
      'a/z.md',
      'b.md',
    ]);
    expect(second).toEqual(first);
  });

  it('includes hidden directories, removes a UTF-8 byte order mark and does not follow symbolic links', async () => {
    await writeFiles({
      '.hidden/h.md': 'hidden',
      'bom.md': '﻿---\ntitle: T\n---\n',
      'target/t.md': 'x',
    });
    await symlink(join(root, 'target'), join(root, 'linked-dir'));
    await symlink(join(root, 'bom.md'), join(root, 'linked.md'));

    const files = await scanMarkdownFiles(root);

    expect(files.map((file) => file.relativePath)).toEqual([
      '.hidden/h.md',
      'bom.md',
      'target/t.md',
    ]);
    expect(files.find((file) => file.relativePath === 'bom.md')?.content).toBe(
      '---\ntitle: T\n---\n',
    );
  });
});
