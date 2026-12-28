import { describe, expect, it } from 'vitest';
import { parseNote } from '../../src/knowledge/knowledge-parser.js';
import { RenameError } from '../../src/rename/errors.js';
import { NoteRename } from '../../src/rename/note-rename.js';
import type { ScannedFile } from '../../src/scanner/markdown-scanner.js';

function file(relativePath: string, content: string): ScannedFile {
  return { relativePath, fileName: relativePath.slice(relativePath.lastIndexOf('/') + 1), content };
}

function plan(vault: Record<string, string>, from: string, to: string) {
  const files = Object.entries(vault).map(([path, content]) => file(path, content));
  return new NoteRename({
    notes: files.map(parseNote),
    renamed: files.find((scanned) => scanned.relativePath === from) as ScannedFile,
    sources: files.filter((scanned) => scanned.relativePath !== from),
    to,
    parse: parseNote,
  }).plan();
}

describe('MD-02b scope 5 [Q-4]: renameNote finds the target end of a cell link with the cell rule', () => {
  it('rewrites only "T" of [[T\\|label]] and [[T#h\\|l]] in cells and keeps the rest byte-identical', () => {
    const content = '| a | b |\n|---|---|\n| [[T\\|label]] | [[T#h\\|l]] |\n';
    const result = plan({ 'T.md': 't', 'B.md': content }, 'T.md', 'U.md');

    expect(result.files[1]).toEqual(
      file('B.md', '| a | b |\n|---|---|\n| [[U\\|label]] | [[U#h\\|l]] |\n'),
    );
    expect(result.rewritten).toEqual([
      { source: 'B.md', before: '[[T\\|label]]', after: '[[U\\|label]]' },
      { source: 'B.md', before: '[[T#h\\|l]]', after: '[[U#h\\|l]]' },
    ]);
  });

  it('leaves the same text outside a table untouched: there its target is "T|label", not T', () => {
    const content = '[[T\\|label]]\n\n| [[T\\|label]] |\n|---|\n';
    const result = plan({ 'T.md': 't', 'B.md': content }, 'T.md', 'U.md');

    expect(result.files[1]).toEqual(file('B.md', '[[T\\|label]]\n\n| [[U\\|label]] |\n|---|\n'));
  });

  it('keeps a decoded escape inside the target: only the escaped target bytes are replaced', () => {
    const content = '| [[A\\#1\\|x]] |\n|---|\n';
    const result = plan({ 'A#1.md': 'a', 'B.md': content }, 'A#1.md', 'C.md');

    expect(result.files[1]).toEqual(file('B.md', '| [[C\\|x]] |\n|---|\n'));
  });

  it('refuses a new target with "|" for a cell link (it would become the label separator), but writes it outside a table', () => {
    const inCell = '| [[T\\|label]] |\n|---|\n';
    let caught: unknown;
    try {
      plan({ 'T.md': 't', 'B.md': inCell }, 'T.md', 'P|Q.md');
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(RenameError);
    expect([(caught as RenameError).reason, (caught as RenameError).details]).toEqual([
      'unrepresentable',
      ['B.md: [[T\\|label]] -> [[P\\|Q\\|label]]'],
    ]);

    const outside = plan({ 'T.md': 't', 'B.md': 'see [[T|label]]' }, 'T.md', 'P|Q.md');
    expect(outside.files[1]).toEqual(file('B.md', 'see [[P\\|Q|label]]'));
  });
});

describe('MD-02b.14 [Q-4] a target with "|" for an unlabelled cell link is refused', () => {
  it('refuses | [[T]] | renamed to P|Q as unrepresentable', () => {
    let caught: unknown;
    try {
      plan({ 'T.md': 't', 'B.md': '| [[T]] |\n|---|\n' }, 'T.md', 'P|Q.md');
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(RenameError);
    expect([(caught as RenameError).reason, (caught as RenameError).details]).toEqual([
      'unrepresentable',
      ['B.md: [[T]] -> [[P\\|Q]]'],
    ]);
  });
});
