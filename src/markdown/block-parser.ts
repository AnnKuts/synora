// Block structure follows the two-phase algorithm of commonmark.js (blocks.js): open containers are
// matched line by line, then the line's new blocks are started; names such as closeUnmatchedBlocks and
// lastMatchedContainer are kept from there. commonmark.js, Copyright (c) 2014 John MacFarlane, BSD-2-Clause
// (see THIRD_PARTY_NOTICES.md). CommonMark 0.31.2, https://spec.commonmark.org/0.31.2/
import type {
  BlockNode,
  CalloutNode,
  DocumentNode,
  ListItemNode,
  SourceSpan,
  TaskMarker,
} from './ast.js';
import { HTML_BLOCK_END, HTML_BLOCK_START, LAST_CONDITION_WITH_END } from './html.js';
import { type InlineSegment, parseInlines } from './inline-parser.js';
import { CODE_INDENT, isSpaceOrTab, LineCursor } from './line-cursor.js';

interface ListMarker {
  ordered: boolean;
  start: number | null;
  symbol: string;
  length: number;
  markerColumn: number;
  padding: number;
}

interface BuilderBase {
  parent: ContainerBuilder | null;
  open: boolean;
  start: number;
  end: number;
  startLine: number;
  endLine: number;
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
  task: TaskMarker | null;
  children: ChildBuilder[];
}

interface CalloutMarker {
  calloutType: string;
  fold: '+' | '-' | null;
  title: InlineSegment | null;
}

interface BlockQuoteBuilder extends BuilderBase {
  kind: 'blockQuote';
  callout: CalloutMarker | null;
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

interface ThematicBreakBuilder extends BuilderBase {
  kind: 'thematicBreak';
}

interface FencedCodeBuilder extends BuilderBase {
  kind: 'fencedCode';
  fenceChar: string;
  fenceLength: number;
  fenceColumn: number;
  info: string;
  lines: string[];
}

interface HtmlBlockBuilder extends BuilderBase {
  kind: 'htmlBlock';
  condition: number;
  lines: string[];
}

interface IndentedCodeBuilder extends BuilderBase {
  kind: 'indentedCode';
  lines: Array<{ text: string; end: number }>;
}

type ContainerBuilder = DocumentBuilder | ListBuilder | ItemBuilder | BlockQuoteBuilder;
type NestedBuilder = Exclude<ContainerBuilder, DocumentBuilder>;
type LineBuilder = ParagraphBuilder | FencedCodeBuilder | IndentedCodeBuilder | HtmlBlockBuilder;
type Builder = ContainerBuilder | LineBuilder | HeadingBuilder | ThematicBreakBuilder;
type ChildBuilder = Exclude<Builder, DocumentBuilder>;
type LeafBuilder = Exclude<ChildBuilder, NestedBuilder>;
type NewBlock<T extends ChildBuilder> = Omit<T, 'parent' | 'open' | 'startLine' | 'endLine'> & {
  startLine?: number;
};

type ConvertedNode = BlockNode | ListItemNode;

interface FrameBase {
  children: readonly ChildBuilder[];
  next: number;
  nodes: ConvertedNode[];
}

interface RootFrame extends FrameBase {
  kind: 'root';
}

interface NestedFrame extends FrameBase {
  kind: 'nested';
  container: NestedBuilder;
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

const MAYBE_SPECIAL = /^[#`~*+_=<>\-0-9]/;
const ATX_HEADING = /^#{1,6}(?:[ \t]+|$)/;
const OPENING_FENCE = /^`{3,}(?!.*`)|^~{3,}/;
const CLOSING_FENCE = /^(?:`{3,}|~{3,})(?=[ \t]*$)/;
const THEMATIC_BREAK = /^(?:(?:\*[ \t]*){3,}|(?:_[ \t]*){3,}|(?:-[ \t]*){3,})$/;
const SETEXT_UNDERLINE = /^(?:=+|-+)[ \t]*$/;
const CALLOUT_MARKER = /^\[!([^\]\s]+)\]([+-])?(?![^ \t])/;
const BULLET_MARKER = /^[*+-]/;
const ORDERED_MARKER = /^(\d{1,9})([.)])/;
const LINE_ENDING = /\r\n|\n|\r/g;
const TASK_MARKER = /^\[([ xX])\][ \t]/;
const ESCAPED_PUNCTUATION = /\\([!-/:-@[-`{-~])/g;
const FIRST_WORD = /^[^ \t]+/;

function isContainer(block: Builder): block is ContainerBuilder {
  return (
    block.kind === 'document' ||
    block.kind === 'list' ||
    block.kind === 'item' ||
    block.kind === 'blockQuote'
  );
}

function acceptsLines(block: Builder): block is LineBuilder {
  return (
    block.kind === 'paragraph' ||
    block.kind === 'fencedCode' ||
    block.kind === 'indentedCode' ||
    block.kind === 'htmlBlock'
  );
}

function canContain(parent: Builder, child: ChildBuilder['kind']): boolean {
  if (parent.kind === 'list') {
    return child === 'item';
  }
  return (
    (parent.kind === 'document' || parent.kind === 'item' || parent.kind === 'blockQuote') &&
    child !== 'item'
  );
}

function trimEnd(source: string, start: number, end: number): number {
  let position = end;
  while (position > start && isSpaceOrTab(source[position - 1] as string)) {
    position -= 1;
  }
  return position;
}

function skipSpaces(source: string, start: number, end: number): number {
  let position = start;
  while (position < end && isSpaceOrTab(source[position] as string)) {
    position += 1;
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
  private breakTailLine = -1;
  private breakTailStart = 0;
  private lineNumber = -1;

  constructor(private readonly source: string) {
    this.cursor = new LineCursor(source);
    this.document = {
      kind: 'document',
      parent: null,
      open: true,
      start: 0,
      end: 0,
      startLine: 0,
      endLine: 0,
      children: [],
    };
    this.tip = this.document;
    this.oldTip = this.document;
    this.lastMatchedContainer = this.document;
  }

  parse(): DocumentNode {
    this.forEachLine((lineStart, lineEnd, lineEndingEnd) => {
      this.lineNumber += 1;
      this.cursor.startLine(lineStart, lineEnd, lineEndingEnd);
      this.incorporateLine();
    });
    while (this.tip !== this.document) {
      this.finalize(this.tip, this.lineNumber);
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
      case 'blockQuote':
        return this.consumeQuoteMarker() ? Continuation.Matched : Continuation.NotMatched;
      case 'item':
        if (cursor.blank) {
          if (block.children.length === 0) {
            return Continuation.NotMatched;
          }
          cursor.advanceNextNonspace();
          return Continuation.Matched;
        }
        if (cursor.indent >= block.marker.markerColumn + block.marker.padding) {
          cursor.advanceColumns(block.marker.markerColumn + block.marker.padding);
          return Continuation.Matched;
        }
        return Continuation.NotMatched;
      case 'paragraph':
        return cursor.blank ? Continuation.NotMatched : Continuation.Matched;
      case 'heading':
      case 'thematicBreak':
        return Continuation.NotMatched;
      case 'fencedCode':
        return this.continueFencedCode(block);
      case 'htmlBlock':
        return cursor.blank && block.condition > LAST_CONDITION_WITH_END
          ? Continuation.NotMatched
          : Continuation.Matched;
      case 'indentedCode':
        if (cursor.indented) {
          cursor.advanceColumns(CODE_INDENT);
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
      cursor.indent < CODE_INDENT && cursor.charAt(cursor.nextNonspace) === block.fenceChar
        ? CLOSING_FENCE.exec(cursor.restFromNextNonspace())
        : null;
    if (closing !== null && closing[0].length >= block.fenceLength) {
      block.end = trimEnd(this.source, cursor.nextNonspace, cursor.lineEnd);
      this.finalize(block, this.lineNumber);
      return Continuation.LineConsumed;
    }
    for (
      let skip = block.fenceColumn;
      skip > 0 && isSpaceOrTab(cursor.charAt(cursor.offset));
      skip--
    ) {
      cursor.advanceColumns(1);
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
      () => this.startBlockQuote(),
      () => this.startAtxHeading(),
      () => this.startFencedCode(),
      () => this.startHtmlBlock(container),
      () => this.startSetextHeading(container),
      () => this.startThematicBreak(),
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

  private consumeQuoteMarker(): boolean {
    const cursor = this.cursor;
    if (cursor.indented || cursor.charAt(cursor.nextNonspace) !== '>') {
      return false;
    }
    cursor.advanceNextNonspace();
    cursor.advanceCharacters(1);
    if (isSpaceOrTab(cursor.charAt(cursor.offset))) {
      cursor.advanceColumns(1);
    }
    return true;
  }

  private startBlockQuote(): BlockStart {
    const start = this.cursor.nextNonspace;
    if (!this.consumeQuoteMarker()) {
      return BlockStart.None;
    }
    this.closeUnmatchedBlocks();
    this.addChild<BlockQuoteBuilder>({
      kind: 'blockQuote',
      callout: null,
      children: [],
      start,
      end: start + 1,
    });
    return BlockStart.Container;
  }

  private startSetextHeading(container: Builder): BlockStart {
    const cursor = this.cursor;
    if (container.kind !== 'paragraph' || container.parent === null || cursor.indented) {
      return BlockStart.None;
    }
    const underline = SETEXT_UNDERLINE.exec(cursor.restFromNextNonspace());
    if (underline === null) {
      return BlockStart.None;
    }
    this.closeUnmatchedBlocks();
    this.finalize(container, this.lineNumber);
    container.parent.children.pop();
    this.addChild<HeadingBuilder>({
      kind: 'heading',
      level: underline[0].startsWith('=') ? 1 : 2,
      segments: container.segments,
      start: container.start,
      startLine: container.startLine,
      end: trimEnd(this.source, cursor.nextNonspace, cursor.lineEnd),
    });
    cursor.advanceCharacters(cursor.lineEnd - cursor.offset);
    return BlockStart.Leaf;
  }

  private startThematicBreak(): BlockStart {
    const cursor = this.cursor;
    if (
      cursor.indented ||
      cursor.nextNonspace < this.thematicBreakTail() ||
      !THEMATIC_BREAK.test(cursor.restFromNextNonspace())
    ) {
      return BlockStart.None;
    }
    this.closeUnmatchedBlocks();
    this.addChild<ThematicBreakBuilder>({
      kind: 'thematicBreak',
      start: cursor.nextNonspace,
      end: trimEnd(this.source, cursor.nextNonspace, cursor.lineEnd),
    });
    cursor.advanceCharacters(cursor.lineEnd - cursor.offset);
    return BlockStart.Leaf;
  }

  private thematicBreakTail(): number {
    const cursor = this.cursor;
    if (this.breakTailLine !== cursor.lineStart) {
      this.breakTailLine = cursor.lineStart;
      let marker = '';
      let start = cursor.lineEnd;
      for (let position = cursor.lineEnd - 1; position >= cursor.lineStart; position--) {
        const char = cursor.charAt(position);
        if (!isSpaceOrTab(char)) {
          if (marker === '' && '*-_'.includes(char)) {
            marker = char;
          } else if (char !== marker) {
            break;
          }
        }
        start = position;
      }
      this.breakTailStart = start;
    }
    return this.breakTailStart;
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
    cursor.advanceCharacters(cursor.lineEnd - cursor.offset);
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
    const infoStart = skipSpaces(
      this.source,
      cursor.nextNonspace + fence[0].length,
      cursor.lineEnd,
    );
    const infoEnd = trimEnd(this.source, infoStart, cursor.lineEnd);
    this.addChild<FencedCodeBuilder>({
      kind: 'fencedCode',
      fenceChar: fence[0][0] as string,
      fenceLength: fence[0].length,
      fenceColumn: cursor.indent,
      info: this.source.slice(infoStart, infoEnd).replace(ESCAPED_PUNCTUATION, '$1'),
      lines: [],
      start: cursor.nextNonspace,
      end: cursor.lineEnd,
    });
    cursor.advanceNextNonspace();
    cursor.advanceCharacters(fence[0].length);
    return BlockStart.Leaf;
  }

  private startHtmlBlock(container: Builder): BlockStart {
    const cursor = this.cursor;
    if (cursor.indented || cursor.charAt(cursor.nextNonspace) !== '<') {
      return BlockStart.None;
    }
    const rest = cursor.restFromNextNonspace();
    const lazy = !this.allClosed && this.tip.kind === 'paragraph';
    const interruptsParagraph = container.kind === 'paragraph' || lazy;
    const condition =
      HTML_BLOCK_START.findIndex(
        (start, index) =>
          start.test(rest) && (index < HTML_BLOCK_START.length - 1 || !interruptsParagraph),
      ) + 1;
    if (condition === 0) {
      return BlockStart.None;
    }
    this.closeUnmatchedBlocks();
    this.addChild<HtmlBlockBuilder>({
      kind: 'htmlBlock',
      condition,
      lines: [],
      start: cursor.offset,
      end: cursor.lineEnd,
    });
    return BlockStart.Leaf;
  }

  private startIndentedCode(): BlockStart {
    const cursor = this.cursor;
    if (!cursor.indented || this.tip.kind === 'paragraph' || cursor.blank) {
      return BlockStart.None;
    }
    const start = cursor.offset;
    cursor.advanceColumns(CODE_INDENT);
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
      task: null,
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
    const markerColumn = cursor.indent;
    cursor.advanceNextNonspace();
    cursor.advanceColumns(markerText.length);
    const spacesStartColumn = cursor.column;
    const spacesStartOffset = cursor.offset;
    do {
      cursor.advanceColumns(1);
    } while (
      cursor.column - spacesStartColumn <= CODE_INDENT &&
      isSpaceOrTab(cursor.charAt(cursor.offset))
    );
    const blankItem = cursor.charAt(cursor.offset) === '';
    const spacesAfterMarker = cursor.column - spacesStartColumn;
    let padding: number;
    if (spacesAfterMarker > CODE_INDENT || spacesAfterMarker < 1 || blankItem) {
      padding = markerText.length + 1;
      cursor.column = spacesStartColumn;
      cursor.offset = spacesStartOffset;
      cursor.partiallyConsumedTab = false;
      if (isSpaceOrTab(cursor.charAt(cursor.offset))) {
        cursor.advanceColumns(1);
      }
    } else {
      padding = markerText.length + spacesAfterMarker;
    }
    return {
      ordered: ordered !== null,
      start: ordered === null ? null : Number(ordered[1]),
      symbol: ordered === null ? markerText : (ordered[2] as string),
      length: markerText.length,
      markerColumn,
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
      if (
        container.kind === 'htmlBlock' &&
        HTML_BLOCK_END[container.condition - 1]?.test(container.lines.at(-1) ?? '') === true
      ) {
        this.finalize(container, this.lineNumber);
      }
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
      case 'htmlBlock':
        block.lines.push(cursor.restOfLineForCode());
        block.end = cursor.lineEnd;
        break;
    }
  }

  private addChild<T extends ChildBuilder>(block: NewBlock<T>): T {
    while (!canContain(this.tip, block.kind)) {
      this.finalize(this.tip, this.lineNumber - 1);
    }
    const parent = this.tip as ContainerBuilder;
    const child = {
      startLine: this.lineNumber,
      ...block,
      endLine: this.lineNumber,
      parent,
      open: true,
    } as T;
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
      this.finalize(this.oldTip, this.lineNumber - 1);
      this.oldTip = parent;
    }
    this.allClosed = true;
  }

  private finalize(block: Builder, endLine: number): void {
    block.open = false;
    block.endLine = endLine;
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
    if (block.kind === 'list') {
      block.endLine = (block.children.at(-1) as ChildBuilder).endLine;
    }
    if (block.kind === 'item') {
      block.endLine = block.children.at(-1)?.endLine ?? block.startLine;
      block.task = this.taskMarker(block);
    }
    if (block.kind === 'blockQuote') {
      block.callout = this.calloutMarker(block);
    }
    this.tip = block.parent ?? this.document;
  }

  private taskMarker(block: ItemBuilder): TaskMarker | null {
    const first = block.children[0];
    const line = first?.kind === 'paragraph' ? first.segments[0] : undefined;
    if (first?.kind !== 'paragraph' || line === undefined) {
      return null;
    }
    const marker = TASK_MARKER.exec(
      this.source.slice(line.start, Math.min(line.end, line.start + 4)),
    );
    if (marker === null) {
      return null;
    }
    const contentStart = skipSpaces(this.source, line.start + 4, line.end);
    if (contentStart < line.end) {
      line.start = contentStart;
    } else {
      first.segments.shift();
    }
    const markerStart = first.start;
    first.start = (first.segments[0] as InlineSegment).start;
    return {
      checked: marker[1] !== ' ',
      span: { start: markerStart, end: markerStart + 3 },
    };
  }

  private calloutMarker(block: BlockQuoteBuilder): CalloutMarker | null {
    const first = block.children[0];
    const line = first?.kind === 'paragraph' ? first.segments[0] : undefined;
    if (
      first?.kind !== 'paragraph' ||
      line === undefined ||
      /[\r\n]/.test(this.source.slice(block.start, line.start))
    ) {
      return null;
    }
    const marker = CALLOUT_MARKER.exec(this.source.slice(line.start, line.end));
    if (marker === null) {
      return null;
    }
    const [text, calloutType, fold] = marker as unknown as [string, string, string | undefined];
    const titleStart = skipSpaces(this.source, line.start + text.length, line.end);
    const titleEnd = trimEnd(this.source, titleStart, line.end);
    block.end = Math.max(block.end, trimEnd(this.source, line.start, line.end));
    first.segments.shift();
    const next = first.segments[0];
    if (next === undefined) {
      block.children.shift();
    } else {
      first.start = next.start;
    }
    return {
      calloutType,
      fold: fold === '+' || fold === '-' ? fold : null,
      title:
        titleEnd > titleStart
          ? { start: titleStart, end: titleEnd, lineEndingEnd: titleEnd }
          : null,
    };
  }

  private toNodes(blocks: readonly ChildBuilder[]): BlockNode[] {
    let frame: ConversionFrame = { kind: 'root', children: blocks, next: 0, nodes: [] };
    for (;;) {
      const child: ChildBuilder | undefined = frame.children[frame.next];
      if (child === undefined) {
        if (frame.kind === 'root') {
          return frame.nodes.filter(isBlockNode);
        }
        frame.parent.nodes.push(this.containerNode(frame.container, frame.nodes));
        frame = frame.parent;
      } else {
        frame.next += 1;
        if (child.kind === 'list' || child.kind === 'item' || child.kind === 'blockQuote') {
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
      case 'thematicBreak':
        return { type: 'thematicBreak', span: spanOf(block) };
      case 'fencedCode':
        return {
          type: 'codeBlock',
          fenced: true,
          value: block.lines
            .slice(1)
            .map((line) => `${line}\n`)
            .join(''),
          info: block.info,
          language: FIRST_WORD.exec(block.info)?.[0] ?? null,
          span: spanOf(block),
        };
      case 'htmlBlock':
        return { type: 'htmlBlock', value: block.lines.join('\n'), span: spanOf(block) };
      case 'indentedCode':
        return {
          type: 'codeBlock',
          fenced: false,
          value: block.lines.map((line) => `${line.text}\n`).join(''),
          info: null,
          language: null,
          span: spanOf(block),
        };
    }
  }

  private containerNode(block: NestedBuilder, children: ConvertedNode[]): ConvertedNode {
    const span = containerSpan(block, children);
    switch (block.kind) {
      case 'list': {
        const items = children.filter(isListItem);
        return {
          type: 'list',
          ordered: block.marker.ordered,
          start: block.marker.start,
          tight: isTight(block),
          span,
          children: items,
        };
      }
      case 'item':
        return { type: 'listItem', task: block.task, span, children: children.filter(isBlockNode) };
      case 'blockQuote': {
        const blocks = children.filter(isBlockNode);
        return block.callout === null
          ? { type: 'blockQuote', span, children: blocks }
          : { ...this.calloutNode(block.callout), span, children: blocks };
      }
    }
  }

  private calloutNode(
    callout: CalloutMarker,
  ): Pick<CalloutNode, 'type' | 'calloutType' | 'fold' | 'title' | 'titleSpan'> {
    const { calloutType, fold, title } = callout;
    return {
      type: 'callout',
      calloutType,
      fold,
      title: title === null ? null : parseInlines(this.source, [title]),
      titleSpan: title === null ? null : { start: title.start, end: title.end },
    };
  }
}

function endsWithBlankLine(block: ChildBuilder, next: ChildBuilder | undefined): boolean {
  return next !== undefined && block.endLine !== next.startLine - 1;
}

function isTight(list: ListBuilder): boolean {
  return list.children.every(
    (item, index) =>
      !endsWithBlankLine(item, list.children[index + 1]) &&
      (item.kind !== 'item' ||
        item.children.every(
          (child, childIndex) => !endsWithBlankLine(child, item.children[childIndex + 1]),
        )),
  );
}

function sameListType(a: ListMarker, b: ListMarker): boolean {
  return a.ordered === b.ordered && a.symbol === b.symbol;
}

function spanOf(block: Builder): SourceSpan {
  return { start: block.start, end: block.end };
}

function isListItem(node: ConvertedNode): node is ListItemNode {
  return node.type === 'listItem';
}

function isBlockNode(node: ConvertedNode): node is BlockNode {
  return node.type !== 'listItem';
}

function containerSpan(block: Builder, children: readonly ConvertedNode[]): SourceSpan {
  const lastChild = children.at(-1);
  return { start: block.start, end: Math.max(block.end, lastChild?.span.end ?? block.end) };
}
