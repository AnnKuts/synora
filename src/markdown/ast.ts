export interface SourceSpan {
  start: number;
  end: number;
}

export interface DocumentNode {
  type: 'document';
  span: SourceSpan;
  children: BlockNode[];
}

export type BlockNode =
  | ParagraphNode
  | HeadingNode
  | ListNode
  | ListItemNode
  | BlockQuoteNode
  | CalloutNode
  | ThematicBreakNode
  | CodeBlockNode
  | HtmlBlockNode;

export interface ParagraphNode {
  type: 'paragraph';
  span: SourceSpan;
  children: InlineNode[];
}

export interface HeadingNode {
  type: 'heading';
  level: 1 | 2 | 3 | 4 | 5 | 6;
  span: SourceSpan;
  children: InlineNode[];
}

export interface ListNode {
  type: 'list';
  ordered: boolean;
  span: SourceSpan;
  children: ListItemNode[];
}

export interface ListItemNode {
  type: 'listItem';
  span: SourceSpan;
  children: BlockNode[];
}

export interface BlockQuoteNode {
  type: 'blockQuote';
  span: SourceSpan;
  children: BlockNode[];
}

/** A block quote whose first line starts with `[!type]`; the marker stays in the first paragraph. */
export interface CalloutNode {
  type: 'callout';
  calloutType: string;
  fold: '+' | '-' | null;
  span: SourceSpan;
  children: BlockNode[];
}

export interface ThematicBreakNode {
  type: 'thematicBreak';
  span: SourceSpan;
}

export interface CodeBlockNode {
  type: 'codeBlock';
  fenced: boolean;
  value: string;
  span: SourceSpan;
}

export interface HtmlBlockNode {
  type: 'htmlBlock';
  value: string;
  span: SourceSpan;
}

export type InlineNode =
  TextNode | SoftBreakNode | InlineCodeNode | LinkNode | EscapeNode | HtmlInlineNode;

export interface TextNode {
  type: 'text';
  value: string;
  span: SourceSpan;
}

export interface SoftBreakNode {
  type: 'softBreak';
  span: SourceSpan;
}

export interface InlineCodeNode {
  type: 'inlineCode';
  value: string;
  span: SourceSpan;
}

export interface LinkNode {
  type: 'link';
  destination: string;
  span: SourceSpan;
  children: InlineNode[];
}

export interface EscapeNode {
  type: 'escape';
  value: string;
  span: SourceSpan;
}

/** Raw inline HTML: a tag, comment, processing instruction, declaration or CDATA section. */
export interface HtmlInlineNode {
  type: 'htmlInline';
  value: string;
  span: SourceSpan;
}
