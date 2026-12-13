import { describe, expectTypeOf, it } from 'vitest';
import type {
  BlockNode,
  BlockQuoteNode,
  CalloutNode,
  DocumentNode,
  ListItemNode,
  ListNode,
} from '../../src/markdown/ast.js';

describe('Markdown AST: a list item appears only inside a list (syntax 3.2)', () => {
  it('keeps list items out of the block nodes that documents, quotes, callouts and items hold', () => {
    expectTypeOf<ListItemNode>().not.toExtend<BlockNode>();
    expectTypeOf<DocumentNode['children'][number]>().toEqualTypeOf<BlockNode>();
    expectTypeOf<BlockQuoteNode['children'][number]>().toEqualTypeOf<BlockNode>();
    expectTypeOf<CalloutNode['children'][number]>().toEqualTypeOf<BlockNode>();
    expectTypeOf<ListItemNode['children'][number]>().toEqualTypeOf<BlockNode>();
  });

  it('lets a list hold list items only', () => {
    expectTypeOf<ListNode['children'][number]>().toEqualTypeOf<ListItemNode>();
  });
});
