/**
 * Half-open range `[start, end)` of UTF-16 code units into the parsed body (the text after
 * frontmatter). Child spans are ordered, disjoint and inside their parent; side spans
 * (`ListItemNode.task.span`, `CalloutNode.titleSpan`, `TableNode.delimiterSpan`) are inside
 * their node and disjoint from its children. A span is zero-length only for an empty document
 * and for a {@link TableCellNode} without content.
 */
export interface SourceSpan {
  start: number;
  end: number;
}

/** The whole body; `span` is `[0, body.length)`. */
export interface DocumentNode {
  type: 'document';
  span: SourceSpan;
  children: BlockNode[];
}

/**
 * Block structure is resolved before inline syntax; inline nodes never cross a block boundary.
 * List items, table rows and table cells are not block nodes: they appear only inside their
 * list, table and row.
 */
export type BlockNode =
  | ParagraphNode
  | HeadingNode
  | ListNode
  | BlockQuoteNode
  | CalloutNode
  | ThematicBreakNode
  | CodeBlockNode
  | HtmlBlockNode
  | TableNode
  | CommentBlockNode;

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

/**
 * `start` and `tight` are optional only until CP2: MD-02a makes the parser set them on every list
 * and the orchestrator then makes them required (D-081, D-083); `undefined` means a pre-track tree.
 */
export interface ListNode {
  type: 'list';
  ordered: boolean;
  /** Number of the first ordered item; `null` for bullet lists. */
  start?: number | null;
  tight?: boolean;
  span: SourceSpan;
  children: ListItemNode[];
}

/** Task checkbox of a list item. */
export interface TaskMarker {
  checked: boolean;
  /** The `[ ]`, `[x]` or `[X]` marker: exactly 3 code units, before every child. */
  span: SourceSpan;
}

/**
 * A task item's first paragraph starts at its first content character after the marker.
 * `task` is optional only until CP2 (see {@link ListNode}).
 */
export interface ListItemNode {
  type: 'listItem';
  task?: TaskMarker | null;
  span: SourceSpan;
  children: BlockNode[];
}

export interface BlockQuoteNode {
  type: 'blockQuote';
  span: SourceSpan;
  children: BlockNode[];
}

/**
 * Obsidian callout. `title` holds the inlines of the rest of the `[!type]` line (or `null`) and
 * lies inside `titleSpan`; the first child paragraph starts on the line after that line.
 * Until the parser sets `title` and `titleSpan` (MD-02a; required from CP2), the marker line
 * stays text of the first paragraph.
 */
export interface CalloutNode {
  type: 'callout';
  calloutType: string;
  fold: '+' | '-' | null;
  title?: InlineNode[] | null;
  titleSpan?: SourceSpan | null;
  span: SourceSpan;
  children: BlockNode[];
}

export interface ThematicBreakNode {
  type: 'thematicBreak';
  span: SourceSpan;
}

/** `info` and `language` are optional only until CP2 (see {@link ListNode}). */
export interface CodeBlockNode {
  type: 'codeBlock';
  fenced: boolean;
  value: string;
  /** Trimmed info string with escapes decoded; `null` for indented code. */
  info?: string | null;
  /** First word of `info`; `null` when there is none. */
  language?: string | null;
  span: SourceSpan;
}

export interface HtmlBlockNode {
  type: 'htmlBlock';
  value: string;
  span: SourceSpan;
}

/**
 * GFM table. `header` and `rows` are its children in source order; `delimiterSpan` covers the
 * delimiter row. Cell splitting protects code spans and wiki links (an unescaped `|` inside them
 * does not split); `\|` never splits and stays an {@link EscapeNode}.
 */
export interface TableNode {
  type: 'table';
  align: ('left' | 'center' | 'right' | null)[];
  delimiterSpan: SourceSpan;
  header: TableRowNode;
  rows: TableRowNode[];
  span: SourceSpan;
}

/** All source cells of the row, never truncated, no synthetic cells. */
export interface TableRowNode {
  type: 'tableRow';
  span: SourceSpan;
  cells: TableCellNode[];
}

/**
 * `span` is the trimmed cell content without the pipe delimiters. A cell that is empty or holds
 * only spaces and tabs has a zero-length span anchored right after its opening `|`. A cell with
 * index `>= align.length` is an excess cell.
 */
export interface TableCellNode {
  type: 'tableCell';
  span: SourceSpan;
  children: InlineNode[];
}

/** Closed block comment: span from the opening `%%` to the end of the closing `%%`. */
export interface CommentBlockNode {
  type: 'commentBlock';
  /** Source slice between the two `%%`. */
  value: string;
  span: SourceSpan;
}

/**
 * Formatting delimiters may enclose any inline node; a delimiter pair never has one run inside
 * and the other outside a code span, raw HTML, comment, wiki link, link or image.
 */
export type InlineNode =
  | TextNode
  | SoftBreakNode
  | HardBreakNode
  | InlineCodeNode
  | LinkNode
  | ImageNode
  | EscapeNode
  | HtmlInlineNode
  | EmphasisNode
  | StrongNode
  | StrikethroughNode
  | HighlightNode
  | WikiLinkNode
  | CommentNode;

/** `value` equals its source slice and contains no line ending. */
export interface TextNode {
  type: 'text';
  value: string;
  span: SourceSpan;
}

/** Covers the line ending only (`\n`, `\r\n` or `\r`). */
export interface SoftBreakNode {
  type: 'softBreak';
  span: SourceSpan;
}

/** Covers the trailing spaces or the backslash plus the line ending; never at block end. */
export interface HardBreakNode {
  type: 'hardBreak';
  span: SourceSpan;
}

export interface InlineCodeNode {
  type: 'inlineCode';
  value: string;
  span: SourceSpan;
}

/** Never contains another link. `title` is optional only until CP2 (set by MD-01a, D-083). */
export interface LinkNode {
  type: 'link';
  destination: string;
  title?: string | null;
  span: SourceSpan;
  children: InlineNode[];
}

/** `children` are the alt text as inlines; span starts at `!`. */
export interface ImageNode {
  type: 'image';
  destination: string;
  title: string | null;
  span: SourceSpan;
  children: InlineNode[];
}

/** Covers `\` and the escaped character; `value` is the character. */
export interface EscapeNode {
  type: 'escape';
  value: string;
  span: SourceSpan;
}

export interface HtmlInlineNode {
  type: 'htmlInline';
  value: string;
  span: SourceSpan;
}

/** Span includes the delimiters. */
export interface EmphasisNode {
  type: 'emphasis';
  span: SourceSpan;
  children: InlineNode[];
}

/** Span includes the delimiters. */
export interface StrongNode {
  type: 'strong';
  span: SourceSpan;
  children: InlineNode[];
}

/** Exactly `~~` on both sides; span includes the delimiters. */
export interface StrikethroughNode {
  type: 'strikethrough';
  span: SourceSpan;
  children: InlineNode[];
}

/** Exactly `==` on both sides; span includes the delimiters. */
export interface HighlightNode {
  type: 'highlight';
  span: SourceSpan;
  children: InlineNode[];
}

/**
 * Span covers `[[` … `]]`; children cover the text between them. The boundary is recognized by
 * `wiki-link-syntax.ts`; target, heading and label are split in `src/knowledge`, which may still
 * reject the link (empty target). Never inside code, HTML, comments or another wiki link.
 */
export interface WikiLinkNode {
  type: 'wikiLink';
  span: SourceSpan;
  children: (TextNode | EscapeNode)[];
}

/** Closed inline comment: span includes both `%%`; `value` is the slice between them. */
export interface CommentNode {
  type: 'comment';
  value: string;
  span: SourceSpan;
}
