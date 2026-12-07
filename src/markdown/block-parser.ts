import type { BlockNode, DocumentNode, ListItemNode, SourceSpan } from './ast.js';
import { type InlineSegment, parseInlines } from './inline-parser.js';
import { CODE_INDENT, isSpaceOrTab, LineCursor } from './line-cursor.js';

interface ListMarker {
  ordered: boolean;
  symbol: string;
  length: number;
  markerOffset: number;
  padding: number;
}

interface BuilderBase {
  parent: ContainerBuilder | null;
  open: boolean;
  start: number;
  end: number;
}

interface DocumentBuilder extends BuilderBase {
  kind: 'document';
  children: ChildBuilder[];
}

interface ListBuilder extends BuilderBase {
  kind: 'list';
  marker: ListMarker;
  children: ChildBuilder[];
}

interface ItemBuilder extends BuilderBase {
  kind: 'item';
  marker: ListMarker;
  children: ChildBuilder[];
}

interface ParagraphBuilder extends BuilderBase {
  kind: 'paragraph';
  segments: InlineSegment[];
}

interface HeadingBuilder extends BuilderBase {
  kind: 'heading';
  level: 1 | 2 | 3 | 4 | 5 | 6;
  segments: InlineSegment[];
}

interface FencedCodeBuilder extends BuilderBase {
  kind: 'fencedCode';
  fenceChar: string;
  fenceLength: number;
  fenceOffset: number;
  lines: string[];
}

interface IndentedCodeBuilder extends BuilderBase {
  kind: 'indentedCode';
  lines: Array<{ text: string; end: number }>;
}

type ContainerBuilder = DocumentBuilder | ListBuilder | ItemBuilder;
type LineBuilder = ParagraphBuilder | FencedCodeBuilder | IndentedCodeBuilder;
type Builder = ContainerBuilder | LineBuilder | HeadingBuilder;
type ChildBuilder = Exclude<Builder, DocumentBuilder>;
type LeafBuilder = Exclude<ChildBuilder, ListBuilder | ItemBuilder>;
type NewBlock<T extends ChildBuilder> = Omit<T, 'parent' | 'open'>;

interface FrameBase {
  children: readonly ChildBuilder[];
  next: number;
  nodes: BlockNode[];
}

interface RootFrame extends FrameBase {
  kind: 'root';
}

interface NestedFrame extends FrameBase {
  kind: 'nested';
  container: ListBuilder | ItemBuilder;
  parent: ConversionFrame;
}

type ConversionFrame = RootFrame | NestedFrame;

const enum Continuation {
  Matched,
  NotMatched,
  LineConsumed,
}

const enum BlockStart {
  None,
  Container,
  Leaf,
}

const MAYBE_SPECIAL = /^[#`~*+\-0-9]/;
const ATX_HEADING = /^#{1,6}(?:[ \t]+|$)/;
const OPENING_FENCE = /^`{3,}(?!.*`)|^~{3,}/;
const CLOSING_FENCE = /^(?:`{3,}|~{3,})(?=[ \t]*$)/;
const BULLET_MARKER = /^[*+-]/;
const ORDERED_MARKER = /^(\d{1,9})([.)])/;
const LINE_ENDING = /\r\n|\n|\r/g;

function isContainer(block: Builder): block is ContainerBuilder {
  return block.kind === 'document' || block.kind === 'list' || block.kind === 'item';
}

function acceptsLines(block: Builder): block is LineBuilder {
  return block.kind === 'paragraph' || block.kind === 'fencedCode' || block.kind === 'indentedCode';
}

function canContain(parent: Builder, child: ChildBuilder['kind']): boolean {
  if (parent.kind === 'list') {
    return child === 'item';
  }
  return (parent.kind === 'document' || parent.kind === 'item') && child !== 'item';
}

function trimEnd(source: string, start: number, end: number): number {
  let position = end;
  while (position > start && isSpaceOrTab(source[position - 1] as string)) {
    position -= 1;
  }
  return position;
}

export class BlockParser {
  private readonly cursor: LineCursor;
  private readonly document: DocumentBuilder;
  private tip: Builder;
  private oldTip: Builder;
  private lastMatchedContainer: Builder;
  private allClosed = true;

  constructor(private readonly source: string) {
    this.cursor = new LineCursor(source);
    this.document = { kind: 'document', parent: null, open: true, start: 0, end: 0, children: [] };
    this.tip = this.document;
    this.oldTip = this.document;
    this.lastMatchedContainer = this.document;
  }

  parse(): DocumentNode {
    this.forEachLine((lineStart, lineEnd, lineEndingEnd) => {
      this.cursor.startLine(lineStart, lineEnd, lineEndingEnd);
      this.incorporateLine();
    });
    while (this.tip !== this.document) {
      this.finalize(this.tip);
    }
    return {
      type: 'document',
      span: { start: 0, end: this.source.length },
      children: this.toNodes(this.document.children),
    };
  }

  private forEachLine(
    visit: (lineStart: number, lineEnd: number, lineEndingEnd: number) => void,
  ): void {
    let lineStart = 0;
    for (const match of this.source.matchAll(LINE_ENDING)) {
      visit(lineStart, match.index, match.index + match[0].length);
      lineStart = match.index + match[0].length;
    }
    if (lineStart < this.source.length) {
      visit(lineStart, this.source.length, this.source.length);
    }
  }

  private incorporateLine(): void {
    this.oldTip = this.tip;
    const container = this.continueOpenBlocks();
    if (container === null) {
      return;
    }
    this.allClosed = container === this.oldTip;
    this.lastMatchedContainer = container;
    const target = this.openNewBlocks(container);
    this.addLineText(target);
  }

  private continueOpenBlocks(): Builder | null {
    let container: Builder = this.document;
    for (
      let child = this.lastOpenChild(container);
      child !== undefined;
      child = this.lastOpenChild(child)
    ) {
      container = child;
      this.cursor.findNextNonspace();
      const result = this.continueBlock(child);
      if (result === Continuation.LineConsumed) {
        return null;
      }
      if (result === Continuation.NotMatched) {
        return child.parent as ContainerBuilder;
      }
    }
    return container;
  }

  private lastOpenChild(block: Builder): ChildBuilder | undefined {
    if (!isContainer(block)) {
      return undefined;
    }
    const last = block.children.at(-1);
    return last?.open ? last : undefined;
  }

  private continueBlock(block: ChildBuilder): Continuation {
    const cursor = this.cursor;
    switch (block.kind) {
      case 'list':
        return Continuation.Matched;
      case 'item':
        if (cursor.blank) {
          if (block.children.length === 0) {
            return Continuation.NotMatched;
          }
          cursor.advanceNextNonspace();
          return Continuation.Matched;
        }
        if (cursor.indent >= block.marker.markerOffset + block.marker.padding) {
          cursor.advanceOffset(block.marker.markerOffset + block.marker.padding, true);
          return Continuation.Matched;
        }
        return Continuation.NotMatched;
      case 'paragraph':
        return cursor.blank ? Continuation.NotMatched : Continuation.Matched;
      case 'heading':
        return Continuation.NotMatched;
      case 'fencedCode':
        return this.continueFencedCode(block);
      case 'indentedCode':
        if (cursor.indented) {
          cursor.advanceOffset(CODE_INDENT, true);
        } else if (cursor.blank) {
          cursor.advanceNextNonspace();
        } else {
          return Continuation.NotMatched;
        }
        return Continuation.Matched;
    }
  }

  private continueFencedCode(block: FencedCodeBuilder): Continuation {
    const cursor = this.cursor;
    const closing =
      cursor.indent <= 3 && cursor.charAt(cursor.nextNonspace) === block.fenceChar
        ? CLOSING_FENCE.exec(cursor.restFromNextNonspace())
        : null;
    if (closing !== null && closing[0].length >= block.fenceLength) {
      block.end = trimEnd(this.source, cursor.nextNonspace, cursor.lineEnd);
      this.finalize(block);
      return Continuation.LineConsumed;
    }
    for (
      let skip = block.fenceOffset;
      skip > 0 && isSpaceOrTab(cursor.charAt(cursor.offset));
      skip--
    ) {
      cursor.advanceOffset(1, true);
    }
    return Continuation.Matched;
  }

  private openNewBlocks(start: Builder): Builder {
    let container = start;
    let matchedLeaf = container.kind !== 'paragraph' && acceptsLines(container);
    while (!matchedLeaf) {
      this.cursor.findNextNonspace();
      if (!this.cursor.indented && !MAYBE_SPECIAL.test(this.cursor.restFromNextNonspace())) {
        this.cursor.advanceNextNonspace();
        break;
      }
      const result = this.tryBlockStarts(container);
      if (result === BlockStart.None) {
        this.cursor.advanceNextNonspace();
        break;
      }
      container = this.tip;
      matchedLeaf = result === BlockStart.Leaf;
    }
    return container;
  }

  private tryBlockStarts(container: Builder): BlockStart {
    for (const start of [
      () => this.startAtxHeading(),
      () => this.startFencedCode(),
      () => this.startListItem(container),
      () => this.startIndentedCode(),
    ]) {
      const result = start();
      if (result !== BlockStart.None) {
        return result;
      }
    }
    return BlockStart.None;
  }

  private startAtxHeading(): BlockStart {
    const cursor = this.cursor;
    const marker = cursor.indented ? null : ATX_HEADING.exec(cursor.restFromNextNonspace());
    if (marker === null) {
      return BlockStart.None;
    }
    cursor.advanceNextNonspace();
    this.closeUnmatchedBlocks();
    const headingStart = cursor.nextNonspace;
    const level = marker[0].trim().length as HeadingBuilder['level'];
    const segments = this.headingContent(headingStart + marker[0].length, cursor.lineEnd);
    this.addChild<HeadingBuilder>({
      kind: 'heading',
      level,
      segments,
      start: headingStart,
      end: trimEnd(this.source, headingStart, cursor.lineEnd),
    });
    cursor.advanceOffset(cursor.lineEnd - cursor.offset, false);
    return BlockStart.Leaf;
  }

  private headingContent(contentStart: number, lineEnd: number): InlineSegment[] {
    const raw = this.source.slice(contentStart, lineEnd);
    const withoutClosing = /^[ \t]*#+[ \t]*$/.test(raw) ? '' : raw.replace(/[ \t]+#+[ \t]*$/, '');
    const leading = withoutClosing.length - withoutClosing.trimStart().length;
    const start = contentStart + leading;
    const end = trimEnd(this.source, start, contentStart + withoutClosing.length);
    return end > start ? [{ start, end, lineEndingEnd: end }] : [];
  }

  private startFencedCode(): BlockStart {
    const cursor = this.cursor;
    const fence = cursor.indented ? null : OPENING_FENCE.exec(cursor.restFromNextNonspace());
    if (fence === null) {
      return BlockStart.None;
    }
    this.closeUnmatchedBlocks();
    this.addChild<FencedCodeBuilder>({
      kind: 'fencedCode',
      fenceChar: fence[0][0] as string,
      fenceLength: fence[0].length,
      fenceOffset: cursor.indent,
      lines: [],
      start: cursor.nextNonspace,
      end: cursor.lineEnd,
    });
    cursor.advanceNextNonspace();
    cursor.advanceOffset(fence[0].length, false);
    return BlockStart.Leaf;
  }

  private startIndentedCode(): BlockStart {
    const cursor = this.cursor;
    if (!cursor.indented || this.tip.kind === 'paragraph' || cursor.blank) {
      return BlockStart.None;
    }
    const start = cursor.offset;
    cursor.advanceOffset(CODE_INDENT, true);
    this.closeUnmatchedBlocks();
    this.addChild<IndentedCodeBuilder>({ kind: 'indentedCode', lines: [], start, end: start });
    return BlockStart.Leaf;
  }

  private startListItem(container: Builder): BlockStart {
    const cursor = this.cursor;
    if (cursor.indented && container.kind !== 'list') {
      return BlockStart.None;
    }
    const markerStart = cursor.nextNonspace;
    const marker = this.parseListMarker(container);
    if (marker === null) {
      return BlockStart.None;
    }
    this.closeUnmatchedBlocks();
    if (this.tip.kind !== 'list' || !sameListType(this.tip.marker, marker)) {
      this.addChild<ListBuilder>({
        kind: 'list',
        marker,
        children: [],
        start: markerStart,
        end: markerStart,
      });
    }
    this.addChild<ItemBuilder>({
      kind: 'item',
      marker,
      children: [],
      start: markerStart,
      end: markerStart + marker.length,
    });
    return BlockStart.Container;
  }

  private parseListMarker(container: Builder): ListMarker | null {
    const cursor = this.cursor;
    if (cursor.indented) {
      return null;
    }
    const rest = cursor.restFromNextNonspace();
    const bullet = BULLET_MARKER.exec(rest);
    const ordered = bullet === null ? ORDERED_MARKER.exec(rest) : null;
    if (
      bullet === null &&
      (ordered === null || (container.kind === 'paragraph' && ordered[1] !== '1'))
    ) {
      return null;
    }
    const markerText = (bullet ?? ordered)?.[0] as string;
    const afterMarker = rest[markerText.length];
    if (afterMarker !== undefined && !isSpaceOrTab(afterMarker)) {
      return null;
    }
    if (container.kind === 'paragraph' && !/[^ \t]/.test(rest.slice(markerText.length))) {
      return null;
    }
    const markerOffset = cursor.indent;
    cursor.advanceNextNonspace();
    cursor.advanceOffset(markerText.length, true);
    const spacesStartColumn = cursor.column;
    const spacesStartOffset = cursor.offset;
    do {
      cursor.advanceOffset(1, true);
    } while (cursor.column - spacesStartColumn < 5 && isSpaceOrTab(cursor.charAt(cursor.offset)));
    const blankItem = cursor.charAt(cursor.offset) === '';
    const spacesAfterMarker = cursor.column - spacesStartColumn;
    let padding: number;
    if (spacesAfterMarker >= 5 || spacesAfterMarker < 1 || blankItem) {
      padding = markerText.length + 1;
      cursor.column = spacesStartColumn;
      cursor.offset = spacesStartOffset;
      cursor.partiallyConsumedTab = false;
      if (isSpaceOrTab(cursor.charAt(cursor.offset))) {
        cursor.advanceOffset(1, true);
      }
    } else {
      padding = markerText.length + spacesAfterMarker;
    }
    return {
      ordered: ordered !== null,
      symbol: ordered === null ? markerText : (ordered[2] as string),
      length: markerText.length,
      markerOffset,
      padding,
    };
  }

  private addLineText(container: Builder): void {
    const cursor = this.cursor;
    if (!this.allClosed && !cursor.blank && this.tip.kind === 'paragraph') {
      this.addLine(this.tip);
      return;
    }
    this.closeUnmatchedBlocks();
    if (acceptsLines(container)) {
      this.addLine(container);
    } else if (cursor.offset < cursor.lineEnd && !cursor.blank) {
      cursor.advanceNextNonspace();
      const paragraph = this.addChild<ParagraphBuilder>({
        kind: 'paragraph',
        segments: [],
        start: cursor.offset,
        end: cursor.offset,
      });
      this.addLine(paragraph);
    }
  }

  private addLine(block: LineBuilder): void {
    const cursor = this.cursor;
    switch (block.kind) {
      case 'paragraph': {
        cursor.findNextNonspace();
        const start = cursor.nextNonspace;
        block.segments.push({ start, end: cursor.lineEnd, lineEndingEnd: cursor.lineEndingEnd });
        if (block.segments.length === 1) {
          block.start = start;
        }
        block.end = trimEnd(this.source, start, cursor.lineEnd);
        break;
      }
      case 'fencedCode':
        block.lines.push(cursor.restOfLineForCode());
        block.end = cursor.lineEnd;
        break;
      case 'indentedCode':
        block.lines.push({ text: cursor.restOfLineForCode(), end: cursor.lineEnd });
        break;
    }
  }

  private addChild<T extends ChildBuilder>(block: NewBlock<T>): T {
    while (!canContain(this.tip, block.kind)) {
      this.finalize(this.tip);
    }
    const parent = this.tip as ContainerBuilder;
    const child = { ...block, parent, open: true } as T;
    parent.children.push(child);
    this.tip = child;
    return child;
  }

  private closeUnmatchedBlocks(): void {
    if (this.allClosed) {
      return;
    }
    while (this.oldTip !== this.lastMatchedContainer) {
      const parent = this.oldTip.parent as ContainerBuilder;
      this.finalize(this.oldTip);
      this.oldTip = parent;
    }
    this.allClosed = true;
  }

  private finalize(block: Builder): void {
    block.open = false;
    if (block.kind === 'indentedCode') {
      while (block.lines.length > 0 && block.lines.at(-1)?.text.trim() === '') {
        block.lines.pop();
      }
      block.end = block.lines.at(-1)?.end ?? block.start;
    }
    if (block.kind === 'paragraph') {
      const last = block.segments.at(-1);
      if (last !== undefined) {
        last.end = trimEnd(this.source, last.start, last.end);
      }
    }
    this.tip = block.parent ?? this.document;
  }

  private toNodes(blocks: readonly ChildBuilder[]): BlockNode[] {
    let frame: ConversionFrame = { kind: 'root', children: blocks, next: 0, nodes: [] };
    for (;;) {
      const child: ChildBuilder | undefined = frame.children[frame.next];
      if (child === undefined) {
        if (frame.kind === 'root') {
          return frame.nodes;
        }
        frame.parent.nodes.push(containerNode(frame.container, frame.nodes));
        frame = frame.parent;
      } else {
        frame.next += 1;
        if (child.kind === 'list' || child.kind === 'item') {
          frame = {
            kind: 'nested',
            container: child,
            parent: frame,
            children: child.children,
            next: 0,
            nodes: [],
          };
        } else {
          frame.nodes.push(this.leafNode(child));
        }
      }
    }
  }

  private leafNode(block: LeafBuilder): BlockNode {
    switch (block.kind) {
      case 'paragraph':
        return {
          type: 'paragraph',
          span: spanOf(block),
          children: parseInlines(this.source, block.segments),
        };
      case 'heading':
        return {
          type: 'heading',
          level: block.level,
          span: spanOf(block),
          children: parseInlines(this.source, block.segments),
        };
      case 'fencedCode':
        return {
          type: 'codeBlock',
          fenced: true,
          value: block.lines
            .slice(1)
            .map((line) => `${line}\n`)
            .join(''),
          span: spanOf(block),
        };
      case 'indentedCode':
        return {
          type: 'codeBlock',
          fenced: false,
          value: block.lines.map((line) => `${line.text}\n`).join(''),
          span: spanOf(block),
        };
    }
  }
}

function containerNode(block: ListBuilder | ItemBuilder, children: BlockNode[]): BlockNode {
  if (block.kind === 'list') {
    const items = children as ListItemNode[];
    return {
      type: 'list',
      ordered: block.marker.ordered,
      span: containerSpan(block, items),
      children: items,
    };
  }
  return { type: 'listItem', span: containerSpan(block, children), children };
}

function sameListType(a: ListMarker, b: ListMarker): boolean {
  return a.ordered === b.ordered && a.symbol === b.symbol;
}

function spanOf(block: Builder): SourceSpan {
  return { start: block.start, end: block.end };
}

function containerSpan(block: Builder, children: readonly BlockNode[]): SourceSpan {
  const lastChild = children.at(-1);
  return { start: block.start, end: Math.max(block.end, lastChild?.span.end ?? block.end) };
}
