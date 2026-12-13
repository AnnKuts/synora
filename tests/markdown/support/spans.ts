import { expect } from 'vitest';
import type {
  BlockNode,
  DocumentNode,
  InlineNode,
  ListItemNode,
  SourceSpan,
} from '../../../src/markdown/ast.js';

type Node = DocumentNode | BlockNode | ListItemNode | InlineNode;

function childrenOf(node: Node): Node[] {
  return 'children' in node ? node.children : [];
}

export function expectWellFormedSpans(source: string, node: Node, parent: SourceSpan): void {
  const { start, end } = node.span;
  expect(start).toBeGreaterThanOrEqual(parent.start);
  expect(end).toBeLessThanOrEqual(parent.end);
  expect(start).toBeLessThanOrEqual(end);
  const slice = source.slice(start, end);
  switch (node.type) {
    case 'text':
      expect(slice).toBe(node.value);
      expect(node.value).not.toMatch(/[\r\n]/);
      break;
    case 'escape':
      expect(slice).toBe(`\\${node.value}`);
      break;
    case 'softBreak':
      expect(['\n', '\r\n', '\r']).toContain(slice);
      break;
    case 'inlineCode':
      expect(slice.startsWith('`') && slice.endsWith('`')).toBe(true);
      break;
    case 'link':
      expect(slice.startsWith('[') && slice.endsWith(')')).toBe(true);
      break;
    case 'htmlInline':
      expect(slice.startsWith('<') && slice.endsWith('>')).toBe(true);
      break;
  }
  let previousEnd = start;
  for (const child of childrenOf(node)) {
    expect(child.span.start).toBeGreaterThanOrEqual(previousEnd);
    expectWellFormedSpans(source, child, node.span);
    previousEnd = child.span.end;
  }
}
