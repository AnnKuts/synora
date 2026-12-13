import { describe, expect, it } from 'vitest';
import { ancestorFolders, buildTree, visibleRows } from '../src/notes-tree.js';

const ids = (...values: string[]) => values.map((id) => ({ id }));

function labels(rows: ReturnType<typeof visibleRows>): string[] {
  return rows.map(({ node, depth }) => `${'  '.repeat(depth)}${node.name}`);
}

describe('notes tree (U-1, U-2)', () => {
  it('nests notes in folders, folders first, then files, each by name in code-unit order', () => {
    const tree = buildTree(
      ids('b.md', 'Z.md', 'a/x.md', 'B/y.md', 'a/c/d.md', 'Ä.md', 'é.md', 'e.md', 'a/b.md'),
    );

    expect(labels(visibleRows(tree, new Set()))).toEqual([
      'B',
      '  y',
      'a',
      '  c',
      '    d',
      '  b',
      '  x',
      'Z',
      'b',
      'e',
      'Ä',
      'é',
    ]);
  });

  it('keeps same-named notes in different folders apart and keeps their ids', () => {
    const rows = visibleRows(buildTree(ids('x/Graph.md', 'y/Graph.md', 'Graph.md')), new Set());

    expect(rows.flatMap(({ node }) => (node.kind === 'file' ? [node.id] : [node.path]))).toEqual([
      'x',
      'x/Graph.md',
      'y',
      'y/Graph.md',
      'Graph.md',
    ]);
  });

  it('contains every note it is given, linked or not, and nothing else', () => {
    const notes = ids('Alone.md', 'Index.md', 'CS/Algorithms.md');
    const files = visibleRows(buildTree(notes), new Set()).flatMap(({ node }) =>
      node.kind === 'file' ? [node.id] : [],
    );

    expect(files.sort()).toEqual(['Alone.md', 'CS/Algorithms.md', 'Index.md']);
    expect(buildTree([])).toEqual([]);
  });

  it('hides the contents of collapsed folders, at any depth', () => {
    const tree = buildTree(ids('a/b/c.md', 'a/d.md', 'e.md'));

    expect(labels(visibleRows(tree, new Set(['a/b'])))).toEqual(['a', '  b', '  d', 'e']);
    expect(labels(visibleRows(tree, new Set(['a'])))).toEqual(['a', 'e']);
  });

  it('lists the ancestor folders of a note, outermost first', () => {
    expect(ancestorFolders('a/b/c.md')).toEqual(['a', 'a/b']);
    expect(ancestorFolders('root.md')).toEqual([]);
  });
});
