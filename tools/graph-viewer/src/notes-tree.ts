export interface TreeFolder {
  kind: 'folder';
  name: string;
  path: string;
  children: TreeNode[];
}

export interface TreeFile {
  kind: 'file';
  name: string;
  id: string;
}

export type TreeNode = TreeFolder | TreeFile;

export interface TreeRow {
  node: TreeNode;
  depth: number;
}

const MARKDOWN_EXTENSION = /\.md$/;

function byName(a: TreeNode, b: TreeNode): number {
  if (a.kind !== b.kind) {
    return a.kind === 'folder' ? -1 : 1;
  }
  const left = a.kind === 'file' ? a.id.slice(a.id.lastIndexOf('/') + 1) : a.name;
  const right = b.kind === 'file' ? b.id.slice(b.id.lastIndexOf('/') + 1) : b.name;
  return left < right ? -1 : left > right ? 1 : 0;
}

function sortTree(nodes: TreeNode[]): TreeNode[] {
  for (const node of nodes) {
    if (node.kind === 'folder') {
      sortTree(node.children);
    }
  }
  return nodes.sort(byName);
}

export function buildTree(
  notes: readonly { id: string }[],
  emptyFolders: readonly string[] = [],
): TreeNode[] {
  const root: TreeNode[] = [];
  const folders = new Map<string, TreeFolder>();
  const folderChildren = (segments: readonly string[]): TreeNode[] => {
    let children = root;
    for (let index = 0; index < segments.length; index += 1) {
      const path = segments.slice(0, index + 1).join('/');
      let folder = folders.get(path);
      if (folder === undefined) {
        folder = { kind: 'folder', name: segments[index] ?? '', path, children: [] };
        folders.set(path, folder);
        children.push(folder);
      }
      children = folder.children;
    }
    return children;
  };
  for (const path of emptyFolders) {
    folderChildren(path.split('/'));
  }
  for (const { id } of notes) {
    const segments = id.split('/');
    const children = folderChildren(segments.slice(0, -1));
    children.push({
      kind: 'file',
      name: (segments.at(-1) ?? id).replace(MARKDOWN_EXTENSION, ''),
      id,
    });
  }
  return sortTree(root);
}

export function ancestorFolders(id: string): string[] {
  const segments = id.split('/');
  return segments.slice(0, -1).map((_, index) => segments.slice(0, index + 1).join('/'));
}

export function visibleRows(nodes: readonly TreeNode[], collapsed: ReadonlySet<string>): TreeRow[] {
  const rows: TreeRow[] = [];
  const pending: TreeRow[] = nodes.map((node) => ({ node, depth: 0 })).reverse();
  for (let row = pending.pop(); row !== undefined; row = pending.pop()) {
    rows.push(row);
    const { node, depth } = row;
    if (node.kind === 'folder' && !collapsed.has(node.path)) {
      for (let index = node.children.length - 1; index >= 0; index -= 1) {
        pending.push({ node: node.children[index] as TreeNode, depth: depth + 1 });
      }
    }
  }
  return rows;
}
