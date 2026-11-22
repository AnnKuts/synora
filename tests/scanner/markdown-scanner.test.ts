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

    expect(files).toEqual([
      { fileName: 'inner.md', relativePath: 'folder.md/inner.md', content: 'nested kept' },
      { fileName: 'note.md', relativePath: 'note.md', content: 'kept' },
    ]);
  });

  it('AC-01.4: returns an empty list for an empty directory', async () => {
    expect(await scanMarkdownFiles(root)).toEqual([]);
  });

  it('AC-01.4: returns an empty list when nested folders contain only other file types', async () => {
    await writeFiles({ 'a.txt': 'x', 'sub/b.json': '{}', 'sub/deeper/c.markdown': 'x' });

    expect(await scanMarkdownFiles(root)).toEqual([]);
  });

  it('AC-01.4: rejects a missing directory with a ScanError of reason not-found', async () => {
    const missing = join(root, 'missing');

    const error = await scanError(missing);

    expect(error).toBeInstanceOf(ScanError);
    expect(error).toMatchObject({
      name: 'ScanError',
      reason: 'not-found',
      path: missing,
      message: `Cannot scan ${missing}: not-found`,
    });
  });

  it('AC-01.4: rejects a path that is a file with a ScanError of reason not-a-directory', async () => {
    await writeFiles({ 'note.md': 'x' });
    const file = join(root, 'note.md');

    expect(await scanError(file)).toMatchObject({
      name: 'ScanError',
      reason: 'not-a-directory',
      path: file,
    });
  });

  it.skipIf(runsAsRoot)('AC-01.4: rejects an unreadable root directory', async () => {
    await writeFiles({ 'ok.md': 'x' });
    await chmod(root, 0o000);
    try {
      expect(await scanError(root)).toMatchObject({ reason: 'unreadable', path: root });
    } finally {
      await chmod(root, 0o700);
    }
  });

  it.skipIf(runsAsRoot)(
    'rejects an unreadable nested directory instead of skipping it',
    async () => {
      await writeFiles({ 'ok.md': 'x', 'locked/inner.md': 'x' });
      const locked = join(root, 'locked');
      await chmod(locked, 0o000);
      try {
        expect(await scanError(root)).toMatchObject({ reason: 'unreadable', path: locked });
      } finally {
        await chmod(locked, 0o700);
      }
    },
  );

  it.skipIf(runsAsRoot)('rejects an unreadable Markdown file instead of skipping it', async () => {
    await writeFiles({ 'ok.md': 'x', 'secret.md': 'x' });
    const secret = join(root, 'secret.md');
    await chmod(secret, 0o000);
    try {
      expect(await scanError(root)).toMatchObject({ reason: 'unreadable', path: secret });
    } finally {
      await chmod(secret, 0o600);
    }
  });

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

  it('includes Markdown files in hidden directories', async () => {
    await writeFiles({ '.hidden/h.md': 'hidden' });

    expect(await scanMarkdownFiles(root)).toEqual([
      { fileName: 'h.md', relativePath: '.hidden/h.md', content: 'hidden' },
    ]);
  });

  it('removes a leading UTF-8 byte order mark from the content', async () => {
    await writeFiles({ 'bom.md': '\uFEFF---\ntitle: T\n---\n' });

    expect(await scanMarkdownFiles(root)).toEqual([
      { fileName: 'bom.md', relativePath: 'bom.md', content: '---\ntitle: T\n---\n' },
    ]);
  });

  it('does not follow symbolic links to files or directories', async () => {
    await writeFiles({ 'target/t.md': 'x' });
    await symlink(join(root, 'target'), join(root, 'linked-dir'));
    await symlink(join(root, 'target', 't.md'), join(root, 'linked.md'));

    expect(await scanMarkdownFiles(root)).toEqual([
      { fileName: 't.md', relativePath: 'target/t.md', content: 'x' },
    ]);
  });
});
