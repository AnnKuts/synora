import { describe, expect, it } from 'vitest';
import { parseNote } from '../../src/knowledge/knowledge-parser.js';
import type { KnowledgeNote } from '../../src/knowledge/types.js';
import { RenameError } from '../../src/rename/errors.js';
import { NoteRename } from '../../src/rename/note-rename.js';
import type { ScannedFile } from '../../src/scanner/markdown-scanner.js';

function file(relativePath: string, content: string): ScannedFile {
  return { relativePath, fileName: relativePath.slice(relativePath.lastIndexOf('/') + 1), content };
}

function planner(
  vault: Record<string, string>,
  from: string,
  to: string,
  sources: string[],
  parse: (scanned: ScannedFile) => KnowledgeNote = parseNote,
) {
  const files = Object.entries(vault).map(([path, content]) => file(path, content));
  const byPath = new Map(files.map((scanned) => [scanned.relativePath, scanned]));
  return new NoteRename({
    notes: files.map(parse),
    renamed: byPath.get(from) as ScannedFile,
    sources: sources.map((path) => byPath.get(path) as ScannedFile),
    to,
    parse,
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

function rewritingLinksTo(
  target: string,
  change: (link: KnowledgeNote['wikiLinks'][number]) => KnowledgeNote['wikiLinks'][number],
) {
  return (scanned: ScannedFile): KnowledgeNote => {
    const parsed = parseNote(scanned);
    return {
      ...parsed,
      wikiLinks: parsed.wikiLinks.map((link) => (link.target === target ? change(link) : link)),
    };
  };
}

describe('MD-F-r P1: NoteRename keeps the suffix after a target with a literal backslash (EXT-03)', () => {
  it('a backslash before a letter is one target character, so the label survives the rewrite', () => {
    const plan = planner({ 'a\\b.md': 'x', 'B.md': 'See [[a\\b|L]].' }, 'a\\b.md', 'K.md', [
      'B.md',
    ]).plan();

    expect(plan.files).toEqual([file('K.md', 'x'), file('B.md', 'See [[K|L]].')]);
    expect(plan.rewritten).toEqual([{ source: 'B.md', before: '[[a\\b|L]]', after: '[[K|L]]' }]);
  });
});

describe('MD-F-r P1: NoteRename.verify() refuses a rewrite that would be read differently (EXT-03)', () => {
  it('refuses as unrepresentable when the rewritten link would be read with another target', () => {
    const parse = rewritingLinksTo('K', (link) => ({ ...link, target: 'K2' }));
    const error = rejection(() =>
      planner({ 'A.md': 'a', 'B.md': 'see [[A]]' }, 'A.md', 'K.md', ['B.md'], parse).plan(),
    );

    expect([error.reason, error.details]).toEqual(['unrepresentable', ['B.md: [[A]] -> [[K]]']]);
  });

  it('refuses as unrepresentable when the rewritten link would be read with another label', () => {
    const parse = rewritingLinksTo('K', (link) => ({ ...link, label: 'other' }));
    const error = rejection(() =>
      planner({ 'A.md': 'a', 'B.md': 'see [[A|x]]' }, 'A.md', 'K.md', ['B.md'], parse).plan(),
    );

    expect([error.reason, error.details]).toEqual([
      'unrepresentable',
      ['B.md: [[A|x]] -> [[K|x]]'],
    ]);
  });

  it('refuses as meaning-changed when a kept target would no longer resolve to the new path', () => {
    const parse = (scanned: ScannedFile): KnowledgeNote => {
      const parsed = parseNote(scanned);
      return scanned.content.includes('[[K]]') ? { ...parsed, title: 'Al' } : parsed;
    };
    const error = rejection(() =>
      planner(
        { 'A.md': '---\naliases: [Al]\n---\n', 'B.md': '[[A]] [[Al]]' },
        'A.md',
        'K.md',
        ['B.md'],
        parse,
      ).plan(),
    );

    expect([error.reason, error.details]).toEqual([
      'meaning-changed',
      ['B.md: [[Al]] resolved to A.md -> resolved to B.md'],
    ]);
  });

  it('refuses as meaning-changed when a link to another note would resolve to the renamed note', () => {
    const error = rejection(() =>
      planner(
        { 'A.md': 'a', 'T.md': '---\ntitle: K\n---\n', 'C.md': '[[K]]' },
        'A.md',
        'K.md',
        [],
      ).plan(),
    );

    expect([error.reason, error.details]).toEqual([
      'meaning-changed',
      ['C.md: [[K]] resolved to T.md -> resolved to K.md'],
    ]);
  });

  it('accepts a rename whose links keep their resolution, including links to other notes by title', () => {
    const plan = planner(
      { 'A.md': 'a', 'T.md': '---\ntitle: Tee\n---\n', 'C.md': '[[Tee]] [[A]]' },
      'A.md',
      'K.md',
      ['C.md'],
    ).plan();

    expect(plan.files).toEqual([file('K.md', 'a'), file('C.md', '[[Tee]] [[K]]')]);
  });
});
