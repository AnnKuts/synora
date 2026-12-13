import { describe, expect, it } from 'vitest';
import { parseNote } from '../../src/knowledge/knowledge-parser.js';
import { RenameError } from '../../src/rename/errors.js';
import { NoteRename } from '../../src/rename/note-rename.js';
import type { ScannedFile } from '../../src/scanner/markdown-scanner.js';

function file(relativePath: string, content: string): ScannedFile {
  return { relativePath, fileName: relativePath.slice(relativePath.lastIndexOf('/') + 1), content };
}

function planner(vault: Record<string, string>, from: string, to: string, sources: string[]) {
  const files = Object.entries(vault).map(([path, content]) => file(path, content));
  const byPath = new Map(files.map((scanned) => [scanned.relativePath, scanned]));
  return new NoteRename({
    notes: files.map(parseNote),
    renamed: byPath.get(from) as ScannedFile,
    sources: sources.map((path) => byPath.get(path) as ScannedFile),
    to,
    parse: parseNote,
  });
}

function rejection(run: () => unknown): RenameError {
  try {
    run();
  } catch (caught) {
    expect(caught).toBeInstanceOf(RenameError);
    return caught as RenameError;
  }
  throw new Error('expected a RenameError');
}

describe('NoteRename planner (EXT-03, D-034)', () => {
  it('replaces a bare name with the new file name and keeps headings and labels', () => {
    const plan = planner({ 'A.md': 'a', 'B.md': 'See [[A]] and [[A#H|lbl]].' }, 'A.md', 'K.md', [
      'B.md',
    ]).plan();

    expect(plan.files).toEqual([file('K.md', 'a'), file('B.md', 'See [[K]] and [[K#H|lbl]].')]);
    expect(plan.rewritten).toEqual([
      { source: 'B.md', before: '[[A]]', after: '[[K]]' },
      { source: 'B.md', before: '[[A#H|lbl]]', after: '[[K#H|lbl]]' },
    ]);
  });

  it('keeps a written target that still resolves to the renamed note', () => {
    const plan = planner(
      { 'A.md': '---\ntitle: Alpha\n---\n', 'B.md': 'via [[Alpha]]' },
      'A.md',
      'K.md',
      ['B.md'],
    ).plan();

    expect(plan.files[1]).toEqual(file('B.md', 'via [[Alpha]]'));
    expect(plan.rewritten).toEqual([]);
  });

  it('writes a path-style target as the new path, never as a bare name', () => {
    const plan = planner({ 'CS/A.md': 'a', 'B.md': '[[CS/A]]' }, 'CS/A.md', 'Math/A.md', [
      'B.md',
    ]).plan();

    expect(plan.files).toEqual([file('Math/A.md', 'a'), file('B.md', '[[Math/A]]')]);
  });

  it('falls back to the path when the new file name would be ambiguous', () => {
    const plan = planner({ 'A.md': 'a', 'X.md': 'x', 'B.md': '[[A]]' }, 'A.md', 'dir/X.md', [
      'B.md',
    ]).plan();

    expect(plan.files[1]).toEqual(file('B.md', '[[dir/X]]'));
  });

  it('escapes Markdown syntax of the new target with backslashes', () => {
    const plan = planner({ 'A.md': 'a', 'B.md': '[[A|x]]' }, 'A.md', 'C# [d].md', ['B.md']).plan();

    expect(plan.files[1]).toEqual(file('B.md', '[[C\\# \\[d\\]|x]]'));
  });

  it('changes only the target bytes: line endings and unrelated links stay as they were', () => {
    const plan = planner(
      { 'A.md': 'a', 'Other.md': 'o', 'B.md': 'x\r\n[[A]] [[Other]] [[Gone]]\r\n`[[A]]`\ry' },
      'A.md',
      'K.md',
      ['B.md'],
    ).plan();

    expect(plan.files[1]).toEqual(file('B.md', 'x\r\n[[K]] [[Other]] [[Gone]]\r\n`[[A]]`\ry'));
    expect(plan.rewritten).toEqual([{ source: 'B.md', before: '[[A]]', after: '[[K]]' }]);
  });

  it('refuses a rename that would give an unresolved link a target', () => {
    const error = rejection(() =>
      planner({ 'A.md': 'a', 'C.md': '[[K]]' }, 'A.md', 'K.md', []).plan(),
    );

    expect([error.reason, error.details]).toEqual([
      'meaning-changed',
      ['C.md: [[K]] unresolved -> resolved to K.md'],
    ]);
  });

  it('refuses a plan whose parsed files no longer match the indexed notes', () => {
    const files = [file('A.md', 'a'), file('B.md', '[[A]]')];
    const rename = new NoteRename({
      notes: files.map(parseNote),
      renamed: file('A.md', 'changed on disk: [[B]]'),
      sources: [files[1] as ScannedFile],
      to: 'K.md',
      parse: parseNote,
    });

    const error = rejection(() => rename.plan());

    expect([error.reason, error.details]).toEqual(['stale-note', ['A.md']]);
  });

  it('refuses as unrepresentable when the rewritten text would lose a link, through a parse that drops it', () => {
    const files = [file('A.md', 'a'), file('B.md', 'see [[A]]')];
    const dropsK = (scanned: ScannedFile) => {
      const note = parseNote(scanned);
      return { ...note, wikiLinks: note.wikiLinks.filter((link) => link.target !== 'K') };
    };
    const rename = new NoteRename({
      notes: files.map(dropsK),
      renamed: files[0] as ScannedFile,
      sources: [files[1] as ScannedFile],
      to: 'K.md',
      parse: dropsK,
    });

    const error = rejection(() => rename.plan());

    expect([error.reason, error.details]).toEqual([
      'unrepresentable',
      ['B.md: 1 links would become 0'],
    ]);
  });

  it('refuses as unrepresentable when the rewritten link would be read with another heading', () => {
    const files = [file('A.md', 'a'), file('B.md', 'see [[A#H]]')];
    const movesHeading = (scanned: ScannedFile) => {
      const note = parseNote(scanned);
      return {
        ...note,
        wikiLinks: note.wikiLinks.map((link) =>
          link.target === 'K' ? { ...link, heading: 'Other' } : link,
        ),
      };
    };
    const rename = new NoteRename({
      notes: files.map(movesHeading),
      renamed: files[0] as ScannedFile,
      sources: [files[1] as ScannedFile],
      to: 'K.md',
      parse: movesHeading,
    });

    const error = rejection(() => rename.plan());

    expect([error.reason, error.details]).toEqual([
      'unrepresentable',
      ['B.md: [[A#H]] -> [[K#H]]'],
    ]);
  });
});

describe('RenameError (EXT-03): the facts of the cause', () => {
  it('names the reason and lists the details in the message, and keeps the cause', () => {
    const cause = new Error('disk');
    const error = new RenameError('write-failed', ['B.md', 'C.md'], { cause });

    expect([error.name, error.message, error.reason, error.details, error.cause]).toEqual([
      'RenameError',
      'Cannot rename: write-failed (B.md; C.md)',
      'write-failed',
      ['B.md', 'C.md'],
      cause,
    ]);
  });

  it('leaves the parentheses out when there are no details', () => {
    expect(new RenameError('rollback-failed', []).message).toBe('Cannot rename: rollback-failed');
  });
});
