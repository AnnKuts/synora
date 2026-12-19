import { describe, expectTypeOf, it } from 'vitest';
import type {
  BlockNode,
  BlockQuoteNode,
  CalloutNode,
  CodeBlockNode,
  CommentBlockNode,
  CommentNode,
  DocumentNode,
  EmphasisNode,
  EscapeNode,
  HeadingNode,
  HighlightNode,
  ImageNode,
  InlineNode,
  LinkNode,
  ListItemNode,
  ListNode,
  ParagraphNode,
  SourceSpan,
  StrikethroughNode,
  StrongNode,
  TableCellNode,
  TableNode,
  TableRowNode,
  TaskMarker,
  TextNode,
  WikiLinkNode,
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

describe('Markdown AST contract (D-074): tables, wiki links and inline/block separation', () => {
  it('keeps table rows inside tables and table cells inside rows', () => {
    expectTypeOf<TableRowNode>().not.toExtend<BlockNode>();
    expectTypeOf<TableRowNode>().not.toExtend<InlineNode>();
    expectTypeOf<TableCellNode>().not.toExtend<BlockNode>();
    expectTypeOf<TableCellNode>().not.toExtend<InlineNode>();
    expectTypeOf<TableNode['header']>().toEqualTypeOf<TableRowNode>();
    expectTypeOf<TableNode['rows'][number]>().toEqualTypeOf<TableRowNode>();
    expectTypeOf<TableRowNode['cells'][number]>().toEqualTypeOf<TableCellNode>();
    expectTypeOf<TableCellNode['children'][number]>().toEqualTypeOf<InlineNode>();
    expectTypeOf<TableNode>().toExtend<BlockNode>();
    expectTypeOf<TableNode>().not.toHaveProperty('children');
  });

  it('lets a wiki link hold only text and escape nodes', () => {
    expectTypeOf<WikiLinkNode['children'][number]>().toEqualTypeOf<TextNode | EscapeNode>();
  });

  it('keeps inline and block node types disjoint', () => {
    expectTypeOf<Extract<InlineNode['type'], BlockNode['type']>>().toBeNever();
    expectTypeOf<InlineNode>().not.toExtend<BlockNode>();
    expectTypeOf<ParagraphNode['children'][number]>().toEqualTypeOf<InlineNode>();
    expectTypeOf<HeadingNode['children'][number]>().toEqualTypeOf<InlineNode>();
  });

  it('lets formatting, links and images hold only inline nodes, and comments hold none', () => {
    expectTypeOf<EmphasisNode['children'][number]>().toEqualTypeOf<InlineNode>();
    expectTypeOf<StrongNode['children'][number]>().toEqualTypeOf<InlineNode>();
    expectTypeOf<StrikethroughNode['children'][number]>().toEqualTypeOf<InlineNode>();
    expectTypeOf<HighlightNode['children'][number]>().toEqualTypeOf<InlineNode>();
    expectTypeOf<LinkNode['children'][number]>().toEqualTypeOf<InlineNode>();
    expectTypeOf<ImageNode['children'][number]>().toEqualTypeOf<InlineNode>();
    expectTypeOf<CommentNode>().not.toHaveProperty('children');
    expectTypeOf<CommentBlockNode>().not.toHaveProperty('children');
    expectTypeOf<CommentBlockNode>().toExtend<BlockNode>();
    expectTypeOf<CommentNode>().toExtend<InlineNode>();
  });

  it('types the block attributes, side spans and callout title of the contract', () => {
    expectTypeOf<ListNode['start']>().toEqualTypeOf<number | null | undefined>();
    expectTypeOf<ListNode['tight']>().toEqualTypeOf<boolean | undefined>();
    expectTypeOf<ListItemNode['task']>().toEqualTypeOf<TaskMarker | null | undefined>();
    expectTypeOf<TaskMarker>().toEqualTypeOf<{ checked: boolean; span: SourceSpan }>();
    expectTypeOf<CodeBlockNode['info']>().toEqualTypeOf<string | null | undefined>();
    expectTypeOf<CodeBlockNode['language']>().toEqualTypeOf<string | null | undefined>();
    expectTypeOf<CalloutNode['title']>().toEqualTypeOf<InlineNode[] | null | undefined>();
    expectTypeOf<CalloutNode['titleSpan']>().toEqualTypeOf<SourceSpan | null | undefined>();
    expectTypeOf<LinkNode['title']>().toEqualTypeOf<string | null | undefined>();
    expectTypeOf<ImageNode['title']>().toEqualTypeOf<string | null>();
    expectTypeOf<TableNode['align'][number]>().toEqualTypeOf<'left' | 'center' | 'right' | null>();
    expectTypeOf<TableNode['delimiterSpan']>().toEqualTypeOf<SourceSpan>();
  });
});
