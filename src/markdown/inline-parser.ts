// Links use the bracket stack of the CommonMark 0.31.2 appendix "An algorithm for parsing nested emphasis
// and links", https://spec.commonmark.org/0.31.2/#phase-2-inline-structure
import type { EscapeNode, InlineNode, SourceSpan, TextNode } from './ast.js';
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

const ASCII_PUNCTUATION = /^[!-/:-@[-`{-~]$/;
const ESCAPED_PUNCTUATION = /\\([!-/:-@[-`{-~])/g;

function isAsciiPunctuation(char: string | undefined): char is string {
  return char !== undefined && ASCII_PUNCTUATION.test(char);
}

class SegmentedText {
  readonly value: string;
  private readonly sourceStart: number[] = [];
  private readonly sourceEnd: number[] = [];

  constructor(source: string, segments: readonly InlineSegment[]) {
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

function mergeAdjacentText(nodes: readonly InlineNode[]): InlineNode[] {
  const merged: InlineNode[] = [];
  for (const node of nodes) {
    const previous = merged.at(-1);
    if (
      node.type === 'text' &&
      previous?.type === 'text' &&
      previous.span.end === node.span.start
    ) {
      merged[merged.length - 1] = {
        type: 'text',
        value: previous.value + node.value,
        span: { start: previous.span.start, end: node.span.end },
      };
    } else {
      merged.push(node);
    }
  }
  return merged;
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
      children: pieces,
    });
    done = range.end;
  }
  pushRunSlice(run, characters, done, characters.length, out);
}

function finishRange(nodes: readonly InlineNode[]): InlineNode[] {
  const finished: InlineNode[] = [];
  let run: (TextNode | EscapeNode)[] = [];
  for (const node of mergeAdjacentText(nodes)) {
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

class InlineParser {
  private readonly nodes: InlineNode[] = [];
  private readonly brackets: Bracket[] = [];
  private inactiveBelow = 0;
  private position = 0;
  private textStart = 0;
  private readonly lastTerminator = new Map<string, number>();

  constructor(private readonly text: SegmentedText) {}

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
        default:
          this.position += 1;
      }
    }
    this.flushText(this.position);
    return finishRange(this.nodes);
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
    const children = finishRange(this.nodes.slice(opener.nodeIndex + 1));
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
    const destination = this.linkDestination(position);
    if (destination === null) {
      return null;
    }
    position = destination.end;
    let title: string | null = null;
    const afterSpace = this.skipWhitespace(position);
    if (afterSpace > position) {
      const titleEnd = this.linkTitle(afterSpace);
      if (titleEnd !== null) {
        title = decodeEscapes(value.slice(afterSpace + 1, titleEnd - 1));
      }
      position = this.skipWhitespace(titleEnd ?? afterSpace);
    }
    if (value[position] !== ')') {
      return null;
    }
    return { destination: decodeEscapes(destination.value), title, end: position + 1 };
  }

  private linkDestination(from: number): { value: string; end: number } | null {
    const value = this.text.value;
    if (value[from] === '<') {
      for (let position = from + 1; position < value.length; position++) {
        const char = value[position];
        if (char === '\\' && isAsciiPunctuation(value[position + 1])) {
          position += 1;
        } else if (char === '>') {
          return { value: value.slice(from + 1, position), end: position + 1 };
        } else if (char === '<' || char === '\n') {
          return null;
        }
      }
      return null;
    }
    let depth = 0;
    let position = from;
    while (position < value.length) {
      const char = value[position] as string;
      if (char === '\\' && isAsciiPunctuation(value[position + 1])) {
        position += 2;
        continue;
      }
      if (char.charCodeAt(0) <= 0x20 || char.charCodeAt(0) === 0x7f) {
        break;
      }
      if (char === '(') {
        depth += 1;
      } else if (char === ')') {
        if (depth === 0) {
          break;
        }
        depth -= 1;
      }
      position += 1;
    }
    if (position === from || depth !== 0) {
      return null;
    }
    return { value: value.slice(from, position), end: position };
  }

  private linkTitle(from: number): number | null {
    const value = this.text.value;
    const opening = value[from];
    const closing = opening === '(' ? ')' : opening;
    if (opening !== '"' && opening !== "'" && opening !== '(') {
      return null;
    }
    for (let position = from + 1; position < value.length; position++) {
      const char = value[position];
      if (char === '\\' && isAsciiPunctuation(value[position + 1])) {
        position += 1;
      } else if (char === closing) {
        return position + 1;
      } else if (opening === '(' && char === '(') {
        return null;
      }
    }
    return null;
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
