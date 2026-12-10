import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { ScanError, SynoraEngine } from '../../src/index.js';
import { readFrontmatter } from '../../src/knowledge/frontmatter.js';
import { isSelectedFile } from '../../src/scanner/markdown-scanner.js';
import type { NoteContent, NoteReadResult, NoteSaveResult } from './src/note-source.js';
import { createSnapshot, type GraphSnapshot } from './src/snapshot.js';

const BYTE_ORDER_MARK = '﻿';

interface NoteFile {
  note: NoteContent;
  byteOrderMark: string;
  crlf: boolean;
}

function hash(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function lineEndings(text: string): 'lf' | 'crlf' | 'mixed' {
  const cr = text.match(/\r/g)?.length ?? 0;
  if (cr === 0) {
    return 'lf';
  }
  const crlf = text.match(/\r\n/g)?.length ?? 0;
  const lf = text.match(/\n/g)?.length ?? 0;
  return crlf === cr && crlf === lf ? 'crlf' : 'mixed';
}

function reasonOf(error: unknown): string {
  return error instanceof ScanError ? error.reason : (error as Error).message;
}

export class NoteService {
  constructor(
    private readonly engine: SynoraEngine,
    private readonly root: string,
    private readonly vaultName: string,
  ) {}

  snapshot(): GraphSnapshot {
    return createSnapshot(this.engine, this.vaultName);
  }

  async read(id: string): Promise<NoteReadResult> {
    const file = await this.load(id);
    return typeof file === 'string' ? { ok: false, message: file } : { ok: true, note: file.note };
  }

  async save(id: string, text: string, baseline: string): Promise<NoteSaveResult> {
    const file = await this.load(id);
    if (typeof file === 'string') {
      return { ok: false, message: file };
    }
    if (file.note.readOnly !== null) {
      return { ok: false, message: `${id} is read-only (${file.note.readOnly})` };
    }
    if (file.note.baseline !== baseline) {
      return { ok: false, message: `${id} changed on disk after it was opened; reopen it first` };
    }
    const lf = text.replace(/\r\n?/g, '\n');
    const bytes = Buffer.from(file.byteOrderMark + (file.crlf ? lf.replace(/\n/g, '\r\n') : lf));
    try {
      await writeFile(join(this.root, id), bytes);
    } catch (error) {
      return { ok: false, message: `Cannot write ${id}: ${reasonOf(error)}` };
    }
    try {
      await this.engine.update({ added: [], modified: [id], deleted: [] });
    } catch (error) {
      return {
        ok: false,
        message: `Saved ${id}, but the graph was not updated: ${reasonOf(error)}`,
        baseline: hash(bytes),
      };
    }
    const saved = await this.read(id);
    return saved.ok ? { ok: true, note: saved.note, snapshot: this.snapshot() } : saved;
  }

  private async load(id: string): Promise<NoteFile | string> {
    const info = this.engine.getNotes().find((note) => note.id === id);
    if (info === undefined) {
      return `${id} is not a note of this vault`;
    }
    let bytes: Buffer;
    try {
      if (!(await isSelectedFile(this.root, id))) {
        return `${id} is no longer a regular file inside the vault`;
      }
      bytes = await readFile(join(this.root, id));
    } catch (error) {
      return `Cannot read ${id}: ${reasonOf(error)}`;
    }
    const text = bytes.toString('utf8');
    const byteOrderMark = text.startsWith(BYTE_ORDER_MARK) ? BYTE_ORDER_MARK : '';
    const content = text.slice(byteOrderMark.length);
    const endings = lineEndings(content);
    const utf8 = Buffer.from(text, 'utf8').equals(bytes);
    return {
      note: {
        id,
        title: info.title,
        path: info.path,
        content,
        bodyStart: readFrontmatter(content).bodyStart,
        readOnly: !utf8 ? 'not-utf8' : endings === 'mixed' ? 'mixed-line-endings' : null,
        baseline: hash(bytes),
      },
      byteOrderMark,
      crlf: endings === 'crlf',
    };
  }
}

export async function openVault(directory: string): Promise<NoteService> {
  const root = resolve(directory);
  const engine = new SynoraEngine();
  await engine.build(root);
  return new NoteService(engine, root, basename(root));
}
