import type {
  BlockNode,
  DocumentNode,
  InlineNode,
  ListItemNode,
  TableCellNode,
  TableRowNode,
} from '../../../src/markdown/ast.js';

export type AnyNode =
  DocumentNode | BlockNode | ListItemNode | TableRowNode | TableCellNode | InlineNode;

export function childNodes(node: AnyNode): AnyNode[] {
  switch (node.type) {
    case 'table':
      return [node.header, ...node.rows];
    case 'tableRow':
      return node.cells;
    case 'callout':
      return [...(node.title ?? []), ...node.children];
    case 'document':
    case 'paragraph':
    case 'heading':
    case 'list':
    case 'listItem':
    case 'blockQuote':
    case 'tableCell':
    case 'link':
    case 'image':
    case 'emphasis':
    case 'strong':
    case 'strikethrough':
    case 'highlight':
    case 'wikiLink':
      return node.children;
    case 'thematicBreak':
    case 'codeBlock':
    case 'htmlBlock':
    case 'commentBlock':
    case 'text':
    case 'softBreak':
    case 'hardBreak':
    case 'inlineCode':
    case 'escape':
    case 'htmlInline':
    case 'comment':
      return [];
    default: {
      const unexpected: never = node;
      throw new Error(`Unhandled Markdown node: ${JSON.stringify(unexpected)}`);
    }
  }
}

export function descendants(nodes: readonly AnyNode[]): AnyNode[] {
  const found: AnyNode[] = [];
  const pending = [...nodes].reverse();
  for (let node = pending.pop(); node !== undefined; node = pending.pop()) {
    found.push(node);
    const children = childNodes(node);
    for (let index = children.length - 1; index >= 0; index--) {
      pending.push(children[index] as AnyNode);
    }
  }
  return found;
}
