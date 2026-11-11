export const CODE_INDENT = 4;
const TAB_STOP = 4;

export function isSpaceOrTab(char: string): boolean {
  return char === ' ' || char === '\t';
}

export class LineCursor {
  lineStart = 0;
  lineEnd = 0;
  lineEndingEnd = 0;
  offset = 0;
  column = 0;
  partiallyConsumedTab = false;
  nextNonspace = 0;
  nextNonspaceColumn = 0;
  indent = 0;
  blank = false;

  constructor(readonly source: string) {}

  startLine(lineStart: number, lineEnd: number, lineEndingEnd: number): void {
    this.lineStart = lineStart;
    this.lineEnd = lineEnd;
    this.lineEndingEnd = lineEndingEnd;
    this.offset = lineStart;
    this.column = 0;
    this.partiallyConsumedTab = false;
  }

  get indented(): boolean {
    return this.indent >= CODE_INDENT;
  }

  charAt(position: number): string {
    return position < this.lineEnd ? (this.source[position] as string) : '';
  }

  restFromNextNonspace(): string {
    return this.source.slice(this.nextNonspace, this.lineEnd);
  }

  findNextNonspace(): void {
    let position = this.offset;
    let column = this.column;
    for (let char = this.charAt(position); char !== ''; char = this.charAt(position)) {
      if (char === ' ') {
        column += 1;
      } else if (char === '\t') {
        column += TAB_STOP - (column % TAB_STOP);
      } else {
        break;
      }
      position += 1;
    }
    this.blank = position >= this.lineEnd;
    this.nextNonspace = position;
    this.nextNonspaceColumn = column;
    this.indent = column - this.column;
  }

  advanceNextNonspace(): void {
    this.offset = this.nextNonspace;
    this.column = this.nextNonspaceColumn;
    this.partiallyConsumedTab = false;
  }

  advanceOffset(count: number, countColumns: boolean): void {
    let remaining = count;
    for (
      let char = this.charAt(this.offset);
      remaining > 0 && char !== '';
      char = this.charAt(this.offset)
    ) {
      if (char === '\t') {
        const columnsToTab = TAB_STOP - (this.column % TAB_STOP);
        if (countColumns) {
          this.partiallyConsumedTab = columnsToTab > remaining;
          const advance = Math.min(columnsToTab, remaining);
          this.column += advance;
          this.offset += this.partiallyConsumedTab ? 0 : 1;
          remaining -= advance;
        } else {
          this.partiallyConsumedTab = false;
          this.column += columnsToTab;
          this.offset += 1;
          remaining -= 1;
        }
      } else {
        this.partiallyConsumedTab = false;
        this.offset += 1;
        this.column += 1;
        remaining -= 1;
      }
    }
  }

  restOfLineForCode(): string {
    if (!this.partiallyConsumedTab) {
      return this.source.slice(this.offset, this.lineEnd);
    }
    const columnsToTab = TAB_STOP - (this.column % TAB_STOP);
    return ' '.repeat(columnsToTab) + this.source.slice(this.offset + 1, this.lineEnd);
  }
}
