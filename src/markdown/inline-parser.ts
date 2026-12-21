// Links use the bracket stack of the CommonMark 0.31.2 appendix "An algorithm for parsing nested emphasis
// and links", https://spec.commonmark.org/0.31.2/#phase-2-inline-structure
import type { EscapeNode, InlineNode, SourceSpan, TextNode } from './ast.js';
import {
  codePointBefore,
  codePointFrom,
  isUnicodePunctuation,
  isUnicodeWhitespace,
} from './char-classes.js';
import { backtickRunLength, codeSpanContent, matchCodeSpan } from './code-span-syntax.js';
import { HTML_INLINE } from './html.js';
import { findWikiLinkRanges, type WikiLinkCharacter } from './wiki-link-syntax.js';

export interface InlineSegment {
  start: number;
  end: number;
  lineEndingEnd: number;
}

interface Bracket {
  nodeIndex: number;
  position: number;
  image: boolean;
}

interface LinkTail {
  destination: string;
  title: string | null;
  end: number;
}

interface RunCharacter extends WikiLinkCharacter {
  node: number;
  at: number;
}

export type DelimiterChar = '*' | '_' | '~' | '=';

interface DelimiterRun {
  char: DelimiterChar;
  length: number;
  canOpen: boolean;
  canClose: boolean;
}

export interface Delimiter {
  item: number;
  char: DelimiterChar;
  count: number;
  original: number;
  canOpen: boolean;
  canClose: boolean;
  previous: number;
  next: number;
  start: number;
  end: number;
}

interface Wrapper {
  type: 'emphasis' | 'strong' | 'strikethrough' | 'highlight';
  span: SourceSpan;
  first: number;
}

const ASCII_PUNCTUATION = /^[!-/:-@[-`{-~]$/;
const ESCAPED_PUNCTUATION = /\\([!-/:-@[-`{-~])/g;

function isAsciiPunctuation(char: string | undefined): char is string {
  return char !== undefined && ASCII_PUNCTUATION.test(char);
}

class SegmentedText {
  readonly value: string;
  private readonly sourceStart: number[] = [];
  private readonly sourceEnd: number[] = [];

  constructor(
    readonly source: string,
    segments: readonly InlineSegment[],
  ) {
    let value = '';
    segments.forEach((segment, index) => {
      for (let position = segment.start; position < segment.end; position++) {
        value += source[position];
        this.sourceStart.push(position);
        this.sourceEnd.push(position + 1);
      }
      if (index < segments.length - 1) {
        value += '\n';
        this.sourceStart.push(segment.end);
        this.sourceEnd.push(segment.lineEndingEnd);
      }
    });
    this.value = value;
  }

  span(from: number, to: number): SourceSpan {
    return { start: this.sourceStart[from] as number, end: this.sourceEnd[to - 1] as number };
  }
}

function decodeEscapes(value: string): string {
  return value.replace(ESCAPED_PUNCTUATION, '$1');
}

export class TextMerger {
  private parts: string[] = [];
  private start = 0;
  private end = 0;

  constructor(private readonly out: InlineNode[]) {}

  push(node: InlineNode): void {
    if (node.type === 'text') {
      if (this.parts.length > 0 && this.end === node.span.start) {
        this.parts.push(node.value);
        this.end = node.span.end;
        return;
      }
      this.flush();
      this.parts.push(node.value);
      this.start = node.span.start;
      this.end = node.span.end;
      return;
    }
    this.flush();
    this.out.push(node);
  }

  flush(): void {
    if (this.parts.length === 0) {
      return;
    }
    this.out.push({
      type: 'text',
      value: this.parts.length === 1 ? (this.parts[0] as string) : this.parts.join(''),
      span: { start: this.start, end: this.end },
    });
    this.parts = [];
  }
}

function mergeAdjacentText(
  nodes: readonly InlineNode[],
  delimiters: ReadonlyMap<TextNode, DelimiterRun>,
): InlineNode[] {
  const merged: InlineNode[] = [];
  const merger = new TextMerger(merged);
  for (const node of nodes) {
    if (node.type === 'text' && delimiters.has(node)) {
      merger.flush();
      merged.push(node);
    } else {
      merger.push(node);
    }
  }
  merger.flush();
  return merged;
}

function mergedPieces(pieces: readonly (TextNode | EscapeNode)[]): (TextNode | EscapeNode)[] {
  const merged: InlineNode[] = [];
  const merger = new TextMerger(merged);
  for (const piece of pieces) {
    merger.push(piece);
  }
  merger.flush();
  return merged as (TextNode | EscapeNode)[];
}

function runCharacters(run: readonly (TextNode | EscapeNode)[]): RunCharacter[] {
  const characters: RunCharacter[] = [];
  run.forEach((node, index) => {
    if (node.type === 'escape') {
      characters.push({ char: node.value, escaped: true, node: index, at: 0 });
      return;
    }
    for (let at = 0; at < node.value.length; at++) {
      characters.push({ char: node.value[at] as string, escaped: false, node: index, at });
    }
  });
  return characters;
}

function pushRunSlice(
  run: readonly (TextNode | EscapeNode)[],
  characters: readonly RunCharacter[],
  from: number,
  to: number,
  out: InlineNode[] | (TextNode | EscapeNode)[],
): void {
  let index = from;
  while (index < to) {
    const character = characters[index] as RunCharacter;
    const node = run[character.node] as TextNode | EscapeNode;
    if (node.type === 'escape') {
      out.push(node);
      index += 1;
      continue;
    }
    const length = Math.min(to - index, node.value.length - character.at);
    if (length === node.value.length) {
      out.push(node);
      index += length;
      continue;
    }
    const start = node.span.start + character.at;
    out.push({
      type: 'text',
      value: node.value.slice(character.at, character.at + length),
      span: { start, end: start + length },
    });
    index += length;
  }
}

function pushRunWithWikiLinks(run: readonly (TextNode | EscapeNode)[], out: InlineNode[]): void {
  const characters = runCharacters(run);
  const ranges = findWikiLinkRanges(characters);
  if (ranges.length === 0) {
    for (const node of run) {
      out.push(node);
    }
    return;
  }
  let done = 0;
  for (const range of ranges) {
    pushRunSlice(run, characters, done, range.start, out);
    const pieces: (TextNode | EscapeNode)[] = [];
    pushRunSlice(run, characters, range.start + 2, range.end - 2, pieces);
    const first = characters[range.start] as RunCharacter;
    const last = characters[range.end - 1] as RunCharacter;
    const firstNode = run[first.node] as TextNode;
    const lastNode = run[last.node] as TextNode;
    out.push({
      type: 'wikiLink',
      span: {
        start: firstNode.span.start + first.at,
        end: lastNode.span.start + last.at + 1,
      },
      children: mergedPieces(pieces),
    });
    done = range.end;
  }
  pushRunSlice(run, characters, done, characters.length, out);
}

function emitWikiLinks(
  nodes: readonly InlineNode[],
  delimiters: ReadonlyMap<TextNode, DelimiterRun>,
): InlineNode[] {
  const finished: InlineNode[] = [];
  let run: (TextNode | EscapeNode)[] = [];
  for (const node of mergeAdjacentText(nodes, delimiters)) {
    if (node.type === 'text' || node.type === 'escape') {
      run.push(node);
      continue;
    }
    if (run.length > 0) {
      pushRunWithWikiLinks(run, finished);
      run = [];
    }
    finished.push(node);
  }
  if (run.length > 0) {
    pushRunWithWikiLinks(run, finished);
  }
  return finished;
}

export function delimiterFlanking(
  char: DelimiterChar,
  before: number | null,
  after: number | null,
): { canOpen: boolean; canClose: boolean } {
  const beforeWhitespace = before === null || isUnicodeWhitespace(before);
  const afterWhitespace = after === null || isUnicodeWhitespace(after);
  const beforePunctuation = before !== null && isUnicodePunctuation(before);
  const afterPunctuation = after !== null && isUnicodePunctuation(after);
  const left = !afterWhitespace && (!afterPunctuation || beforeWhitespace || beforePunctuation);
  const right = !beforeWhitespace && (!beforePunctuation || afterWhitespace || afterPunctuation);
  if (char === '_') {
    return {
      canOpen: left && (!right || beforePunctuation),
      canClose: right && (!left || afterPunctuation),
    };
  }
  return { canOpen: left, canClose: right };
}

const FORMATTING_TYPE = {
  '~': 'strikethrough',
  '=': 'highlight',
} as const;

const BOTTOM_SLOT_BASE: Readonly<Record<DelimiterChar, number>> = {
  '*': 0,
  _: 6,
  '~': 12,
  '=': 13,
};

export class EmphasisResolver {
  private readonly next: number[] = [];
  private readonly previous: number[] = [];
  private readonly nodes: (InlineNode | null)[] = [];
  private readonly wrappers: (Wrapper | null)[] = [];
  private readonly itemDelimiter: number[] = [];
  private readonly delimiters: Delimiter[] = [];
  private head: number;

  constructor(nodes: readonly InlineNode[], runs: ReadonlyMap<TextNode, DelimiterRun>) {
    nodes.forEach((node, index) => {
      this.next.push(index + 1 < nodes.length ? index + 1 : -1);
      this.previous.push(index - 1);
      this.nodes.push(node);
      this.wrappers.push(null);
      const run = node.type === 'text' ? runs.get(node) : undefined;
      if (run === undefined) {
        this.itemDelimiter.push(-1);
        return;
      }
      const id = this.delimiters.length;
      this.itemDelimiter.push(id);
      this.delimiters.push({
        item: index,
        char: run.char,
        count: run.length,
        original: run.length,
        canOpen: run.canOpen,
        canClose: run.canClose,
        previous: id - 1,
        next: -1,
        start: node.span.start,
        end: node.span.end,
      });
      if (id > 0) {
        (this.delimiters[id - 1] as Delimiter).next = id;
      }
    });
    this.head = 0;
  }

  resolve(): InlineNode[] {
    const bottoms = new Array<number>(14).fill(-1);
    let closer = 0;
    while (closer !== -1) {
      const closing = this.delimiters[closer] as Delimiter;
      if (!closing.canClose) {
        closer = closing.next;
        continue;
      }
      const slot = this.bottomSlot(closing);
      const bottom = bottoms[slot] as number;
      let opener = closing.previous;
      while (opener > bottom && !this.isOpenerFor(this.delimiters[opener] as Delimiter, closing)) {
        opener = (this.delimiters[opener] as Delimiter).previous;
      }
      if (opener > bottom) {
        this.wrap(opener, closer);
        if (closing.count === 0) {
          const following = closing.next;
          this.unlinkItem(closing.item);
          this.removeDelimiter(closer);
          closer = following;
        }
        continue;
      }
      bottoms[slot] = closing.previous;
      const following = closing.next;
      if (!closing.canOpen) {
        this.removeDelimiter(closer);
      }
      closer = following;
    }
    return this.toNodes();
  }

  isOpenerFor(opener: Delimiter, closer: Delimiter): boolean {
    if (opener.char !== closer.char || !opener.canOpen) {
      return false;
    }
    if (closer.char === '~' || closer.char === '=') {
      return true;
    }
    const oddMatch =
      (closer.canOpen || opener.canClose) &&
      closer.original % 3 !== 0 &&
      (opener.original + closer.original) % 3 === 0;
    return !oddMatch;
  }

  removeDelimiter(id: number): void {
    const delimiter = this.delimiters[id] as Delimiter;
    if (delimiter.previous !== -1) {
      (this.delimiters[delimiter.previous] as Delimiter).next = delimiter.next;
    }
    if (delimiter.next !== -1) {
      (this.delimiters[delimiter.next] as Delimiter).previous = delimiter.previous;
    }
  }

  private bottomSlot(closer: Delimiter): number {
    const base = BOTTOM_SLOT_BASE[closer.char];
    if (closer.char === '~' || closer.char === '=') {
      return base;
    }
    return base + (closer.canOpen ? 3 : 0) + (closer.original % 3);
  }

  private wrap(openerId: number, closerId: number): void {
    const opener = this.delimiters[openerId] as Delimiter;
    const closer = this.delimiters[closerId] as Delimiter;
    const strong = closer.count >= 2 && opener.count >= 2;
    const used = closer.char === '~' || closer.char === '=' || strong ? 2 : 1;
    const type: Wrapper['type'] =
      closer.char === '~' || closer.char === '='
        ? FORMATTING_TYPE[closer.char]
        : used === 2
          ? 'strong'
          : 'emphasis';
    opener.count -= used;
    opener.end -= used;
    closer.count -= used;
    closer.start += used;
    const first = this.next[opener.item] as number;
    const last = this.previous[closer.item] as number;
    const item = this.nodes.length;
    this.nodes.push(null);
    this.itemDelimiter.push(-1);
    this.wrappers.push({
      type,
      span: { start: opener.end, end: closer.start },
      first,
    });
    this.previous[first] = -1;
    this.next[last] = -1;
    this.next[opener.item] = item;
    this.previous.push(opener.item);
    this.next.push(closer.item);
    this.previous[closer.item] = item;
    let between = opener.next;
    while (between !== closerId) {
      const following = (this.delimiters[between] as Delimiter).next;
      this.removeDelimiter(between);
      between = following;
    }
    if (opener.count === 0) {
      this.unlinkItem(opener.item);
      this.removeDelimiter(openerId);
    }
  }

  private unlinkItem(item: number): void {
    const before = this.previous[item] as number;
    const after = this.next[item] as number;
    if (before === -1) {
      this.head = after;
    } else {
      this.next[before] = after;
    }
    if (after !== -1) {
      this.previous[after] = before;
    }
  }

  private nodeOf(item: number): InlineNode {
    const id = this.itemDelimiter[item] as number;
    if (id === -1) {
      return this.nodes[item] as InlineNode;
    }
    const delimiter = this.delimiters[id] as Delimiter;
    return {
      type: 'text',
      value: delimiter.char.repeat(delimiter.count),
      span: { start: delimiter.start, end: delimiter.end },
    };
  }

  private toNodes(): InlineNode[] {
    const root: InlineNode[] = [];
    const frames: { merger: TextMerger; item: number }[] = [
      { merger: new TextMerger(root), item: this.head },
    ];
    while (frames.length > 0) {
      const frame = frames[frames.length - 1] as { merger: TextMerger; item: number };
      if (frame.item === -1) {
        frame.merger.flush();
        frames.pop();
        continue;
      }
      const item = frame.item;
      frame.item = this.next[item] as number;
      const wrapper = this.wrappers[item];
      if (wrapper === null || wrapper === undefined) {
        frame.merger.push(this.nodeOf(item));
        continue;
      }
      const children: InlineNode[] = [];
      frame.merger.push({ type: wrapper.type, span: wrapper.span, children });
      frames.push({ merger: new TextMerger(children), item: wrapper.first });
    }
    return root;
  }
}

export interface DestinationScan {
  valueStart: number;
  valueEnd: number;
  end: number;
}

interface ParenIndex {
  depth: Int32Array;
  stopAt: Int32Array;
  lowerAt: Int32Array;
}

export class ScanSource {
  readonly #value: string;
  readonly length: number;

  constructor(value: string) {
    this.#value = value;
    this.length = value.length;
  }

  read(position: number): string | undefined {
    return this.#value[position];
  }
}

export class LinkScanner {
  private index: ParenIndex | null = null;

  constructor(private readonly source: ScanSource) {}

  destination(from: number): DestinationScan | null {
    if (this.source.read(from) === '<') {
      return this.angleDestination(from);
    }
    const index = this.parenIndex();
    const stop = index.stopAt[from] as number;
    const close = (index.lowerAt[from] as number) - 1;
    const end = close < stop ? close : index.depth[stop] === index.depth[from] ? stop : from;
    return end === from ? null : { valueStart: from, valueEnd: end, end };
  }

  private parenIndex(): ParenIndex {
    if (this.index !== null) {
      return this.index;
    }
    const length = this.source.length;
    const depth = new Int32Array(length + 1);
    const stopAt = new Int32Array(length + 1).fill(length);
    let unresolved = 0;
    let position = 0;
    while (position < length) {
      const char = this.source.read(position) as string;
      const code = char.charCodeAt(0);
      if (char === '\\' && isAsciiPunctuation(this.source.read(position + 1))) {
        depth[position + 1] = depth[position] as number;
        depth[position + 2] = depth[position] as number;
        position += 2;
        continue;
      }
      if (code <= 0x20 || code === 0x7f) {
        stopAt.fill(position, unresolved, position + 1);
        unresolved = position + 1;
      }
      depth[position + 1] =
        (depth[position] as number) + (char === '(' ? 1 : char === ')' ? -1 : 0);
      position += 1;
    }
    const lowerAt = new Int32Array(length + 1);
    const nearest = new Int32Array(2 * length + 3).fill(length + 1);
    for (let at = length; at >= 0; at--) {
      const level = (depth[at] as number) + length + 1;
      lowerAt[at] = nearest[level - 1] as number;
      nearest[level] = at;
    }
    this.index = { depth, stopAt, lowerAt };
    return this.index;
  }

  private angleDestination(from: number): DestinationScan | null {
    for (let position = from + 1; position < this.source.length; position++) {
      const char = this.source.read(position);
      if (char === '\\' && isAsciiPunctuation(this.source.read(position + 1))) {
        position += 1;
      } else if (char === '>') {
        return { valueStart: from + 1, valueEnd: position, end: position + 1 };
      } else if (char === '<' || char === '\n') {
        return null;
      }
    }
    return null;
  }

  title(from: number): number | null {
    const opening = this.source.read(from);
    const closing = opening === '(' ? ')' : opening;
    if (opening !== '"' && opening !== "'" && opening !== '(') {
      return null;
    }
    for (let position = from + 1; position < this.source.length; position++) {
      const char = this.source.read(position);
      if (char === '\\' && isAsciiPunctuation(this.source.read(position + 1))) {
        position += 1;
      } else if (char === closing) {
        return position + 1;
      } else if (opening === '(' && char === '(') {
        return null;
      }
    }
    return null;
  }
}

class InlineParser {
  private readonly nodes: InlineNode[] = [];
  private readonly brackets: Bracket[] = [];
  private inactiveBelow = 0;
  private position = 0;
  private textStart = 0;
  private readonly lastTerminator = new Map<string, number>();
  private readonly delimiterRuns = new Map<TextNode, DelimiterRun>();
  private readonly scanner: LinkScanner;

  constructor(private readonly text: SegmentedText) {
    this.scanner = new LinkScanner(new ScanSource(text.value));
  }

  parse(): InlineNode[] {
    const value = this.text.value;
    while (this.position < value.length) {
      switch (value[this.position]) {
        case '\n':
          this.lineBreak();
          break;
        case '\\':
          this.backslash();
          break;
        case '`':
          this.backtickRun();
          break;
        case '[':
          this.openBracket(this.position, false);
          break;
        case '!':
          if (value[this.position + 1] === '[') {
            this.openBracket(this.position, true);
          } else {
            this.position += 1;
          }
          break;
        case ']':
          this.closeBracket();
          break;
        case '<':
          this.rawHtml();
          break;
        case '%':
          this.percent();
          break;
        case '*':
        case '_':
        case '~':
        case '=':
          this.delimiterRun(value[this.position] as DelimiterChar);
          break;
        default:
          this.position += 1;
      }
    }
    this.flushText(this.position);
    return this.finishRange(this.nodes);
  }

  private finishRange(nodes: readonly InlineNode[]): InlineNode[] {
    const withWikiLinks = emitWikiLinks(nodes, this.delimiterRuns);
    if (!withWikiLinks.some((node) => node.type === 'text' && this.delimiterRuns.has(node))) {
      return withWikiLinks;
    }
    return new EmphasisResolver(withWikiLinks, this.delimiterRuns).resolve();
  }

  private delimiterRun(char: DelimiterChar): void {
    const value = this.text.value;
    const start = this.position;
    let end = start + 1;
    while (value[end] === char) {
      end += 1;
    }
    this.position = end;
    if ((char === '~' || char === '=') && end - start !== 2) {
      return;
    }
    const { canOpen, canClose } = delimiterFlanking(
      char,
      codePointBefore(value, start),
      codePointFrom(value, end),
    );
    if (!canOpen && !canClose) {
      return;
    }
    this.flushText(start);
    const node = this.textNode(start, end);
    this.nodes.push(node);
    this.delimiterRuns.set(node, { char, length: end - start, canOpen, canClose });
    this.continueAfter(end);
  }

  private flushText(end: number): void {
    if (end > this.textStart) {
      this.nodes.push(this.textNode(this.textStart, end));
    }
  }

  private textNode(from: number, to: number): TextNode {
    return { type: 'text', value: this.text.value.slice(from, to), span: this.text.span(from, to) };
  }

  private continueAfter(position: number): void {
    this.position = position;
    this.textStart = position;
  }

  private lineBreak(): void {
    let textEnd = this.position;
    while (textEnd > this.textStart && this.text.value[textEnd - 1] === ' ') {
      textEnd -= 1;
    }
    this.flushText(textEnd);
    this.nodes.push(
      this.position - textEnd >= 2
        ? { type: 'hardBreak', span: this.text.span(textEnd, this.position + 1) }
        : { type: 'softBreak', span: this.text.span(this.position, this.position + 1) },
    );
    this.continueAfter(this.position + 1);
  }

  private backslash(): void {
    const next = this.text.value[this.position + 1];
    if (next === '\n') {
      this.flushText(this.position);
      this.nodes.push({
        type: 'hardBreak',
        span: this.text.span(this.position, this.position + 2),
      });
      this.continueAfter(this.position + 2);
      return;
    }
    if (!isAsciiPunctuation(next)) {
      this.position += 1;
      return;
    }
    this.flushText(this.position);
    this.nodes.push({
      type: 'escape',
      value: next,
      span: this.text.span(this.position, this.position + 2),
    });
    this.continueAfter(this.position + 2);
  }

  private backtickRun(): void {
    const value = this.text.value;
    const match = matchCodeSpan(value, this.position);
    if (match === null) {
      this.position += backtickRunLength(value, this.position);
      return;
    }
    this.flushText(this.position);
    this.nodes.push({
      type: 'inlineCode',
      value: codeSpanContent(value.slice(match.contentStart, match.contentEnd)),
      span: this.text.span(this.position, match.end),
    });
    this.continueAfter(match.end);
  }

  private percent(): void {
    if (this.text.value[this.position + 1] !== '%') {
      this.position += 1;
      return;
    }
    const closer = this.text.value.indexOf('%%', this.position + 2);
    if (closer === -1) {
      this.position += 2;
      return;
    }
    const span = this.text.span(this.position, closer + 2);
    this.flushText(this.position);
    this.nodes.push({
      type: 'comment',
      value: this.text.source.slice(span.start + 2, span.end - 2),
      span,
    });
    this.continueAfter(closer + 2);
  }

  private rawHtml(): void {
    if (!this.htmlCanEnd()) {
      this.position += 1;
      return;
    }
    HTML_INLINE.lastIndex = this.position;
    const match = HTML_INLINE.exec(this.text.value);
    if (match === null) {
      this.position += 1;
      return;
    }
    const end = this.position + match[0].length;
    this.flushText(this.position);
    this.nodes.push({
      type: 'htmlInline',
      value: match[0],
      span: this.text.span(this.position, end),
    });
    this.continueAfter(end);
  }

  private htmlCanEnd(): boolean {
    const value = this.text.value;
    const terminator = value.startsWith('<!--', this.position)
      ? '-->'
      : value.startsWith('<?', this.position)
        ? '?>'
        : value.startsWith('<![CDATA[', this.position)
          ? ']]>'
          : '>';
    let last = this.lastTerminator.get(terminator);
    if (last === undefined) {
      last = value.lastIndexOf(terminator);
      this.lastTerminator.set(terminator, last);
    }
    return last > this.position;
  }

  private openBracket(position: number, image: boolean): void {
    const end = image ? position + 2 : position + 1;
    this.flushText(position);
    this.nodes.push(this.textNode(position, end));
    this.brackets.push({ nodeIndex: this.nodes.length - 1, position, image });
    this.continueAfter(end);
  }

  private popBracket(): void {
    this.brackets.pop();
    this.inactiveBelow = Math.min(this.inactiveBelow, this.brackets.length);
  }

  private closeBracket(): void {
    this.flushText(this.position);
    const opener = this.brackets.at(-1);
    const active =
      opener !== undefined && (opener.image || this.brackets.length > this.inactiveBelow);
    const tail = active ? this.linkTail(this.position + 1) : null;
    if (opener === undefined || tail === null) {
      this.popBracket();
      this.nodes.push(this.textNode(this.position, this.position + 1));
      this.continueAfter(this.position + 1);
      return;
    }
    const children = this.finishRange(this.nodes.slice(opener.nodeIndex + 1));
    this.nodes.length = opener.nodeIndex;
    this.nodes.push({
      type: opener.image ? 'image' : 'link',
      destination: tail.destination,
      title: tail.title,
      span: this.text.span(opener.position, tail.end),
      children,
    });
    this.popBracket();
    if (!opener.image) {
      this.inactiveBelow = this.brackets.length;
    }
    this.continueAfter(tail.end);
  }

  private linkTail(from: number): LinkTail | null {
    const value = this.text.value;
    if (value[from] !== '(') {
      return null;
    }
    let position = this.skipWhitespace(from + 1);
    if (value[position] === ')') {
      return { destination: '', title: null, end: position + 1 };
    }
    const destination = this.scanner.destination(position);
    if (destination === null) {
      return null;
    }
    position = destination.end;
    let titleEnd: number | null = null;
    const afterSpace = this.skipWhitespace(position);
    if (afterSpace > position) {
      titleEnd = this.scanner.title(afterSpace);
      position = this.skipWhitespace(titleEnd ?? afterSpace);
    }
    if (value[position] !== ')') {
      return null;
    }
    return {
      destination: decodeEscapes(value.slice(destination.valueStart, destination.valueEnd)),
      title: titleEnd === null ? null : decodeEscapes(value.slice(afterSpace + 1, titleEnd - 1)),
      end: position + 1,
    };
  }

  private skipWhitespace(from: number): number {
    const value = this.text.value;
    let position = from;
    let lineEndings = 0;
    while (position < value.length) {
      const char = value[position];
      if (char === '\n' && lineEndings === 0) {
        lineEndings += 1;
      } else if (char !== ' ' && char !== '\t') {
        break;
      }
      position += 1;
    }
    return position;
  }
}

export function parseInlines(source: string, segments: readonly InlineSegment[]): InlineNode[] {
  return new InlineParser(new SegmentedText(source, segments)).parse();
}
