import { createHash } from 'node:crypto';
import {
  chmod,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  symlink,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Connect, ViteDevServer } from 'vite';
import { afterAll, describe, expect, it } from 'vitest';
import { SynoraEngine } from '../../../src/index.js';
import { parseNote } from '../../../src/knowledge/knowledge-parser.js';
import type { ScannedFile } from '../../../src/scanner/markdown-scanner.js';
import { NoteService, openVault } from '../note-service.js';
import { snippetByAbbreviation } from '../src/snippets/definitions.js';
import { expandTemplate } from '../src/snippets/template.js';
import { renderedWikiLinks } from '../src/components/MarkdownView.js';
import { parseMarkdown } from '../../../src/markdown/markdown-parser.js';
import type { NoteContent } from '../src/note-source.js';
import type { GraphSnapshot, SnapshotNote } from '../src/snapshot.js';
import { loadSnapshot, synoraGraph } from '../synora-graph.js';

const roots: string[] = [];
const runsAsRoot = process.getuid?.() === 0;

async function directoryWith(files: Record<string, string | Buffer>): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'synora-notes-'));
  roots.push(root);
  for (const [relativePath, content] of Object.entries(files)) {
    await mkdir(join(root, relativePath, '..'), { recursive: true });
    await writeFile(join(root, relativePath), content);
  }
  return root;
}

async function vault(files: Record<string, string | Buffer>, engine = new SynoraEngine()) {
  const root = await directoryWith(files);
  await engine.build(root);
  return { root, engine, service: new NoteService(engine, root, 'vault') };
}

async function opened(service: NoteService, id: string): Promise<NoteContent> {
  const result = await service.read(id);
  if (!result.ok) {
    throw new Error(result.message);
  }
  return result.note;
}

function sha256(bytes: Buffer | string): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function comparable(snapshot: GraphSnapshot): GraphSnapshot {
  const sorted = (note: SnapshotNote): SnapshotNote => ({
    ...note,
    incoming: [...note.incoming].sort(),
    outgoing: [...note.outgoing].sort(),
  });
  return { ...snapshot, notes: snapshot.notes.map(sorted) };
}

afterAll(async () => {
  await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true })));
});

describe('NoteService.read (P-1, P-2, P-5, P-6)', () => {
  it('returns title, relative path, content, body start and a baseline of the bytes on disk', async () => {
    const { service } = await vault({ 'sub/B.md': '---\ntitle: Bee\n---\nBody [[A]]', 'A.md': '' });

    expect(await service.read('sub/B.md')).toEqual({
      ok: true,
      note: {
        id: 'sub/B.md',
        title: 'Bee',
        path: 'sub/B.md',
        content: '---\ntitle: Bee\n---\nBody [[A]]',
        bodyStart: 19,
        readOnly: null,
        baseline: sha256('---\ntitle: Bee\n---\nBody [[A]]'),
      },
    });
  });

  it('strips a byte order mark from the content but hashes the exact bytes', async () => {
    const { service } = await vault({ 'A.md': '﻿# A' });

    const note = await opened(service, 'A.md');

    expect(note.content).toBe('# A');
    expect(note.baseline).toBe(sha256(Buffer.from('﻿# A')));
  });

  it.each(['../outside.md', 'sub\\A.md', '/A.md', 'Nope.md', '', 'sub'])(
    'refuses %j, which is not a note of the vault',
    async (id) => {
      const { service } = await vault({ 'sub/A.md': 'a' });

      expect(await service.read(id)).toEqual({
        ok: false,
        message: `${id} is not a note of this vault`,
      });
    },
  );

  it('refuses an absolute path to a note of the vault', async () => {
    const { root, service } = await vault({ 'A.md': 'a' });

    const result = await service.read(join(root, 'A.md'));

    expect(result).toEqual({
      ok: false,
      message: `${join(root, 'A.md')} is not a note of this vault`,
    });
  });

  it('reports a note deleted after build()', async () => {
    const { root, service } = await vault({ 'A.md': 'a' });
    await unlink(join(root, 'A.md'));

    expect(await service.read('A.md')).toEqual({
      ok: false,
      message: 'Cannot read A.md: not-found',
    });
  });

  it('refuses a note or a folder that became a symbolic link after build()', async () => {
    const outside = await directoryWith({ 'A.md': 'outside', 'sub/N.md': 'outside' });
    const { root, service } = await vault({ 'A.md': 'a', 'sub/N.md': 'n' });
    await unlink(join(root, 'A.md'));
    await symlink(join(outside, 'A.md'), join(root, 'A.md'));
    await rm(join(root, 'sub'), { recursive: true });
    await symlink(join(outside, 'sub'), join(root, 'sub'));

    expect(await service.read('A.md')).toEqual({
      ok: false,
      message: 'A.md is no longer a regular file inside the vault',
    });
    expect(await service.read('sub/N.md')).toEqual({
      ok: false,
      message: 'sub/N.md is no longer a regular file inside the vault',
    });
  });

  it.skipIf(runsAsRoot)('reports an unreadable note', async () => {
    const { root, service } = await vault({ 'A.md': 'a' });
    await chmod(join(root, 'A.md'), 0o000);

    const result = await service.read('A.md');

    expect(result.ok ? '' : result.message).toMatch(/^Cannot read A\.md: EACCES/);
    await chmod(join(root, 'A.md'), 0o644);
  });

  it('marks invalid UTF-8 and mixed line endings as read-only', async () => {
    const { service } = await vault({
      'Bytes.md': Buffer.from([0x41, 0xff, 0x0a]),
      'Mixed.md': 'a\r\nb\nc',
      'LoneCr.md': 'a\rb',
      'Crlf.md': 'a\r\nb\r\n',
      'Lf.md': 'a\nb\n',
    });

    expect((await opened(service, 'Bytes.md')).readOnly).toBe('not-utf8');
    expect((await opened(service, 'Mixed.md')).readOnly).toBe('mixed-line-endings');
    expect((await opened(service, 'LoneCr.md')).readOnly).toBe('mixed-line-endings');
    expect((await opened(service, 'Crlf.md')).readOnly).toBeNull();
    expect((await opened(service, 'Lf.md')).readOnly).toBeNull();
  });
});

describe('NoteService.save (E-2, E-4, E-5)', () => {
  it('writes the text in place and keeps the byte order mark and CRLF line endings', async () => {
    const { root, service } = await vault({ 'A.md': '﻿# A\r\nold\r\n' });
    const note = await opened(service, 'A.md');

    const result = await service.save('A.md', '# A\nnew [[A]]\n', note.baseline);

    expect(result.ok).toBe(true);
    expect(await readFile(join(root, 'A.md'))).toEqual(Buffer.from('﻿# A\r\nnew [[A]]\r\n'));
  });

  it('writes LF files with LF even if the text arrives with CRLF', async () => {
    const { root, service } = await vault({ 'A.md': 'a\n' });
    const note = await opened(service, 'A.md');

    await service.save('A.md', 'b\r\nc\r\n', note.baseline);

    expect(await readFile(join(root, 'A.md'), 'utf8')).toBe('b\nc\n');
  });

  it('keeps the permission bits of the file', async () => {
    const { root, service } = await vault({ 'A.md': 'a' });
    await chmod(join(root, 'A.md'), 0o600);
    const note = await opened(service, 'A.md');

    await service.save('A.md', 'b', note.baseline);

    expect((await stat(join(root, 'A.md'))).mode & 0o777).toBe(0o600);
  });

  it('refuses to overwrite a file that changed on disk after it was opened', async () => {
    const { root, service } = await vault({ 'A.md': 'a' });
    const note = await opened(service, 'A.md');
    await writeFile(join(root, 'A.md'), 'changed elsewhere');

    expect(await service.save('A.md', 'mine', note.baseline)).toEqual({
      ok: false,
      message: 'A.md changed on disk after it was opened',
      conflict: 'changed',
    });
    expect(await readFile(join(root, 'A.md'), 'utf8')).toBe('changed elsewhere');
  });

  it('reports a note deleted on disk as a missing conflict and writes nothing (AUD-04)', async () => {
    const { root, service } = await vault({ 'A.md': 'a', 'B.md': 'b' });
    const note = await opened(service, 'A.md');
    await rm(join(root, 'A.md'));

    expect(await service.save('A.md', 'mine', note.baseline)).toEqual({
      ok: false,
      message: 'A.md is no longer on disk',
      conflict: 'missing',
    });
    expect((await readdir(root)).sort()).toEqual(['B.md']);
  });

  it('refuses read-only notes and ids outside the vault without writing', async () => {
    const bytes = Buffer.from([0x41, 0xff]);
    const { root, service } = await vault({ 'Bytes.md': bytes });
    const note = await opened(service, 'Bytes.md');

    expect(await service.save('Bytes.md', 'A', note.baseline)).toEqual({
      ok: false,
      message: 'Bytes.md is read-only (not-utf8)',
    });
    expect(await readFile(join(root, 'Bytes.md'))).toEqual(bytes);
    expect(await service.save('../x.md', 'A', note.baseline)).toEqual({
      ok: false,
      message: '../x.md is not a note of this vault',
    });
  });

  it('parses only the saved file and returns the same graph as a fresh build()', async () => {
    const parsed: string[] = [];
    const engine = new SynoraEngine({
      parse: (file: ScannedFile) => {
        parsed.push(file.relativePath);
        return parseNote(file);
      },
    });
    const { root, service } = await vault(
      { 'A.md': '[[B]]', 'B.md': 'no links', 'C.md': '[[A]] [[Missing]]' },
      engine,
    );
    parsed.length = 0;
    const note = await opened(service, 'B.md');

    const result = await service.save('B.md', '[[A]] [[C]] [[A]]', note.baseline);

    expect(parsed).toEqual(['B.md']);
    if (!result.ok) throw new Error(result.message);
    expect(result.snapshot.edges).toContainEqual({ source: 'B.md', target: 'C.md' });
    expect(comparable(result.snapshot)).toEqual(
      comparable({ ...(await loadSnapshot(root)), vaultName: 'vault', vaultId: root }),
    );
    expect(result.note.content).toBe('[[A]] [[C]] [[A]]');
    expect(result.note.baseline).toBe(sha256('[[A]] [[C]] [[A]]'));
  });

  it('re-resolves links of other notes when the saved note gets a new title', async () => {
    const { service } = await vault({ 'A.md': 'See [[Bee]].', 'B.md': 'b' });
    const note = await opened(service, 'B.md');

    const result = await service.save('B.md', '---\ntitle: Bee\n---\nb', note.baseline);

    if (!result.ok) throw new Error(result.message);
    expect(result.snapshot.edges).toEqual([{ source: 'A.md', target: 'B.md' }]);
    expect(result.snapshot.notes.find((n) => n.id === 'B.md')?.title).toBe('Bee');
    expect(result.note.title).toBe('Bee');
  });

  it('keeps a note saved with malformed YAML and still extracts its links (AC-02.4)', async () => {
    const { engine, service } = await vault({ 'A.md': 'a', 'B.md': 'b' });
    const note = await opened(service, 'B.md');

    const result = await service.save('B.md', '---\ntitle: [\n---\n[[A]]', note.baseline);

    if (!result.ok) throw new Error(result.message);
    expect(result.snapshot.notes.map((n) => n.id)).toEqual(['A.md', 'B.md']);
    expect(result.snapshot.edges).toEqual([{ source: 'B.md', target: 'A.md' }]);
    expect(engine.getDiagnostics().map((d) => d.source)).toEqual(['B.md']);
  });

  it.skipIf(runsAsRoot)(
    'reports a failed write and leaves the file and the graph unchanged',
    async () => {
      const { root, service } = await vault({ 'A.md': '[[B]]', 'B.md': '' });
      const before = service.snapshot();
      const note = await opened(service, 'A.md');
      await chmod(join(root, 'A.md'), 0o444);

      const result = await service.save('A.md', 'no links', note.baseline);

      expect(result.ok).toBe(false);
      expect(result.ok ? '' : result.message).toMatch(/^Cannot write A\.md: EACCES/);
      expect(await readFile(join(root, 'A.md'), 'utf8')).toBe('[[B]]');
      expect(service.snapshot()).toEqual(before);
      await chmod(join(root, 'A.md'), 0o644);
    },
  );

  it('reports a rejected update(), keeps the previous graph and returns the new baseline', async () => {
    let failing = false;
    const engine = new SynoraEngine({
      parse: (file: ScannedFile) => {
        if (failing) throw new Error('parser stopped');
        return parseNote(file);
      },
    });
    const { root, service } = await vault({ 'A.md': '[[B]]', 'B.md': '' }, engine);
    const before = service.snapshot();
    const note = await opened(service, 'A.md');
    failing = true;

    const result = await service.save('A.md', 'no links', note.baseline);

    expect(result).toEqual({
      ok: false,
      message: 'Saved A.md, but the graph was not updated: parser stopped',
      baseline: sha256('no links'),
    });
    expect(service.snapshot()).toEqual(before);
    failing = false;
    const retry = await service.save('A.md', 'no links', sha256('no links'));
    expect(retry.ok && retry.snapshot.edges).toEqual([]);
    expect(await readFile(join(root, 'A.md'), 'utf8')).toBe('no links');
  });
});

describe('browser preview endpoint (P-7)', () => {
  async function request(root: string, method: string, url: string) {
    let handler: Connect.NextHandleFunction | undefined;
    const server = {
      middlewares: {
        use: (path: string, handle: Connect.NextHandleFunction) => {
          expect(path).toBe('/__synora/note');
          handler = handle;
        },
      },
    } as unknown as ViteDevServer;
    (synoraGraph(root).configureServer as (server: ViteDevServer) => void)(server);
    return new Promise<{ status: number; body: string }>((resolve) => {
      const response = {
        statusCode: 200,
        setHeader: () => undefined,
        end(body = '') {
          resolve({ status: response.statusCode, body });
        },
      };
      handler?.({ method, url } as Connect.IncomingMessage, response as never, () => undefined);
    });
  }

  it('answers GET with the note and refuses other methods', async () => {
    const root = await directoryWith({ 'A.md': '# A' });

    const read = await request(root, 'GET', '/?id=A.md');
    const unknown = await request(root, 'GET', '/?id=..%2FA.md');
    const post = await request(root, 'POST', '/?id=A.md');

    expect(read.status).toBe(200);
    expect(JSON.parse(read.body)).toMatchObject({ ok: true, note: { id: 'A.md', content: '# A' } });
    expect(JSON.parse(unknown.body)).toEqual({
      ok: false,
      message: '../A.md is not a note of this vault',
    });
    expect(post).toEqual({ status: 405, body: '' });
  });
});

describe('wiki links in View mode against the real engine (W-1 … W-4)', () => {
  it('gives every link of examples/notes the status the engine resolved, in document order', async () => {
    const service = await openVault(
      join(import.meta.dirname, '..', '..', '..', 'examples', 'notes'),
    );
    const snapshot = service.snapshot();
    const shown: string[] = [];
    for (const note of snapshot.notes) {
      const content = await opened(service, note.id);
      const body = content.content.slice(content.bodyStart);
      const links = renderedWikiLinks(parseMarkdown(body), body, note.id, note.links);
      expect(links.map((link) => link.state.status)).toEqual(note.links.map((link) => link.status));
      shown.push(...links.map((link) => `${note.id}: ${link.text} (${link.state.status})`));
    }

    expect(shown).toContain('Index.md: Missing Note (unresolved)');
    expect(shown).toContain('Index.md: quicksort (ambiguous)');
    expect(shown).toContain('Index.md: Graph Theory (resolved)');
    expect(shown.some((line) => line.includes('Ignored inside code'))).toBe(false);
    expect(shown.some((line) => line.includes('[['))).toBe(false);
  });
});

describe('a note started from the ;note snippet (x7)', () => {
  it('saves through the normal path and appears in the snapshot with its title, aliases and tags', async () => {
    const { service } = await vault({ 'A.md': '', 'B.md': 'b' });
    const note = await opened(service, 'A.md');
    const body = snippetByAbbreviation(';note')?.body ?? '';
    const text = expandTemplate(body)
      .text.replace('title: "Note title"', 'title: "Alpha"')
      .replace('aliases: []', 'aliases: ["First"]')
      .replace('tags: []', 'tags: ["draft", "67"]')
      .concat('See [[B]].');

    const result = await service.save('A.md', text, note.baseline);

    if (!result.ok) throw new Error(result.message);
    expect(result.snapshot.notes.find((n) => n.id === 'A.md')).toMatchObject({
      title: 'Alpha',
      aliases: ['First'],
      tags: ['draft', '67'],
    });
    expect(result.snapshot.edges).toEqual([{ source: 'A.md', target: 'B.md' }]);
  });
});
