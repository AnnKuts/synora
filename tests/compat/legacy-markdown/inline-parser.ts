// Frozen at edaa358, test-only legacy oracle (D-079); remove in MD-F after preserving its regression cases.
// Links use the bracket stack of the CommonMark 0.31.2 appendix "An algorithm for parsing nested emphasis
// and links", https://spec.commonmark.org/0.31.2/#phase-2-inline-structure
import type { InlineNode, SourceSpan, TextNode } from './ast.js';
import { HTML_INLINE } from './html.js';

export interface InlineSegment {
  start: number;
  end: number;
  lineEndingEnd: number;
}

interface Bracket {
  nodeIndex: number;
  position: number;
  active: boolean;
  image: boolean;
}

let imageBrackets = false;

export function withImageBrackets<T>(run: () => T): T {
  const previous = imageBrackets;
  imageBrackets = true;
  try {
    return run();
  } finally {
    imageBrackets = previous;
  }
}

interface LinkTail {
  destination: string;
  end: number;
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

function mergeAdjacentText(nodes: InlineNode[]): InlineNode[] {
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

class InlineParser {
  private readonly nodes: InlineNode[] = [];
  private readonly brackets: Bracket[] = [];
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
          this.openBracket();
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
    return mergeAdjacentText(this.nodes);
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
    this.nodes.push({ type: 'softBreak', span: this.text.span(this.position, this.position + 1) });
    this.continueAfter(this.position + 1);
  }

  private backslash(): void {
    const next = this.text.value[this.position + 1];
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
    const openingLength = this.runLength(this.position);
    const contentStart = this.position + openingLength;
    let search = contentStart;
    while (search < value.length) {
      if (value[search] !== '`') {
        search += 1;
        continue;
      }
      const closingLength = this.runLength(search);
      if (closingLength === openingLength) {
        this.flushText(this.position);
        this.nodes.push({
          type: 'inlineCode',
          value: codeSpanContent(value.slice(contentStart, search)),
          span: this.text.span(this.position, search + closingLength),
        });
        this.continueAfter(search + closingLength);
        return;
      }
      search += closingLength;
    }
    this.position = contentStart;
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

  private runLength(from: number): number {
    let to = from;
    while (this.text.value[to] === '`') {
      to += 1;
    }
    return to - from;
  }

  private openBracket(): void {
    const image =
      imageBrackets && this.textStart < this.position && this.text.value[this.position - 1] === '!';
    this.flushText(this.position);
    this.nodes.push(this.textNode(this.position, this.position + 1));
    this.brackets.push({
      nodeIndex: this.nodes.length - 1,
      position: this.position,
      active: true,
      image,
    });
    this.continueAfter(this.position + 1);
  }

  private closeBracket(): void {
    this.flushText(this.position);
    const opener = this.brackets.at(-1);
    const tail = opener?.active ? this.linkTail(this.position + 1) : null;
    if (opener === undefined || tail === null) {
      this.brackets.pop();
      this.nodes.push(this.textNode(this.position, this.position + 1));
      this.continueAfter(this.position + 1);
      return;
    }
    const children = this.nodes.splice(opener.nodeIndex).slice(1);
    this.nodes.push({
      type: 'link',
      destination: tail.destination,
      span: this.text.span(opener.position, tail.end),
      children: mergeAdjacentText(children),
    });
    this.brackets.pop();
    if (!opener.image) {
      for (const earlier of this.brackets) {
        if (!earlier.image) earlier.active = false;
      }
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
      return { destination: '', end: position + 1 };
    }
    const destination = this.linkDestination(position);
    if (destination === null) {
      return null;
    }
    position = destination.end;
    const afterSpace = this.skipWhitespace(position);
    if (afterSpace > position) {
      const titleEnd = this.linkTitle(afterSpace);
      position = this.skipWhitespace(titleEnd ?? afterSpace);
    }
    if (value[position] !== ')') {
      return null;
    }
    return {
      destination: destination.value.replace(ESCAPED_PUNCTUATION, '$1'),
      end: position + 1,
    };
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

function codeSpanContent(raw: string): string {
  const content = raw.replace(/\n/g, ' ');
  if (
    content.length >= 2 &&
    content.startsWith(' ') &&
    content.endsWith(' ') &&
    /[^ ]/.test(content)
  ) {
    return content.slice(1, -1);
  }
  return content;
}

export function parseInlines(source: string, segments: readonly InlineSegment[]): InlineNode[] {
  return new InlineParser(new SegmentedText(source, segments)).parse();
}
