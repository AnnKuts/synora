import type { WikiLinkOccurrence } from '../../../src/knowledge/types.js';
import type { BlockNode, DocumentNode, InlineNode, SourceSpan } from '../../../src/markdown/ast.js';
import type {
  BlockNode as LegacyBlockNode,
  DocumentNode as LegacyDocumentNode,
  InlineNode as LegacyInlineNode,
} from '../../support/legacy-markdown/ast.js';

export interface LegacyComparison {
  content: string;
  bodyStart: number;
  current: readonly WikiLinkOccurrence[];
  currentDocument: DocumentNode;
  legacy: readonly WikiLinkOccurrence[];
  legacyDocument: LegacyDocumentNode;
}

interface Regions {
  comments: SourceSpan[];
  cells: SourceSpan[];
}

const ASCII_PUNCTUATION = /^[!-/:-@[-`{-~]$/;

function shift(span: SourceSpan, offset: number): SourceSpan {
  return { start: span.start + offset, end: span.end + offset };
}

function overlaps(a: SourceSpan, b: SourceSpan): boolean {
  return a.start < b.end && b.start < a.end;
}

function within(inner: SourceSpan, outer: SourceSpan): boolean {
  return inner.start >= outer.start && inner.end <= outer.end;
}

function currentRegions(document: DocumentNode, offset: number): Regions {
  const regions: Regions = { comments: [], cells: [] };
  const inlines: InlineNode[] = [];
  const blocks: BlockNode[] = [...document.children];
  for (let block = blocks.pop(); block !== undefined; block = blocks.pop()) {
    switch (block.type) {
      case 'commentBlock':
        regions.comments.push(shift(block.span, offset));
        break;
      case 'paragraph':
      case 'heading':
        inlines.push(...block.children);
        break;
      case 'list':
        for (const item of block.children) blocks.push(...item.children);
        break;
      case 'blockQuote':
        blocks.push(...block.children);
        break;
      case 'callout':
        inlines.push(...(block.title ?? []));
        blocks.push(...block.children);
        break;
      case 'table':
        for (const row of [block.header, ...block.rows]) {
          for (const cell of row.cells) {
            regions.cells.push(shift(cell.span, offset));
            inlines.push(...cell.children);
          }
        }
        break;
      case 'thematicBreak':
      case 'codeBlock':
      case 'htmlBlock':
        break;
      default: {
        const unexpected: never = block;
        throw new Error(`Unhandled block node: ${JSON.stringify(unexpected)}`);
      }
    }
  }
  for (let node = inlines.pop(); node !== undefined; node = inlines.pop()) {
    switch (node.type) {
      case 'comment':
        regions.comments.push(shift(node.span, offset));
        break;
      case 'link':
      case 'image':
      case 'emphasis':
      case 'strong':
      case 'strikethrough':
      case 'highlight':
      case 'wikiLink':
        inlines.push(...node.children);
        break;
      case 'text':
      case 'escape':
      case 'softBreak':
      case 'hardBreak':
      case 'inlineCode':
      case 'htmlInline':
        break;
      default: {
        const unexpected: never = node;
        throw new Error(`Unhandled inline node: ${JSON.stringify(unexpected)}`);
      }
    }
  }
  return regions;
}

function legacyCodeSpans(document: LegacyDocumentNode, offset: number): SourceSpan[] {
  const spans: SourceSpan[] = [];
  const inlines: LegacyInlineNode[] = [];
  const blocks: LegacyBlockNode[] = [...document.children];
  for (let block = blocks.pop(); block !== undefined; block = blocks.pop()) {
    switch (block.type) {
      case 'codeBlock':
      case 'htmlBlock':
        spans.push(shift(block.span, offset));
        break;
      case 'paragraph':
      case 'heading':
        inlines.push(...block.children);
        break;
      case 'list':
        for (const item of block.children) blocks.push(...item.children);
        break;
      case 'blockQuote':
      case 'callout':
        blocks.push(...block.children);
        break;
      case 'thematicBreak':
        break;
      default: {
        const unexpected: never = block;
        throw new Error(`Unhandled legacy block node: ${JSON.stringify(unexpected)}`);
      }
    }
  }
  for (let node = inlines.pop(); node !== undefined; node = inlines.pop()) {
    switch (node.type) {
      case 'inlineCode':
      case 'htmlInline':
        spans.push(shift(node.span, offset));
        break;
      case 'link':
        inlines.push(...node.children);
        break;
      case 'text':
      case 'escape':
      case 'softBreak':
        break;
      default: {
        const unexpected: never = node;
        throw new Error(`Unhandled legacy inline node: ${JSON.stringify(unexpected)}`);
      }
    }
  }
  return spans;
}

interface Character {
  char: string;
  escaped: boolean;
}

function decode(inner: string): Character[] {
  const characters: Character[] = [];
  for (let index = 0; index < inner.length; index++) {
    const next = inner[index + 1] ?? '';
    if (inner[index] === '\\' && ASCII_PUNCTUATION.test(next)) {
      characters.push({ char: next, escaped: true });
      index += 1;
    } else {
      characters.push({ char: inner[index] as string, escaped: false });
    }
  }
  return characters;
}

function joined(characters: readonly Character[]): string {
  return characters.map((character) => character.char).join('');
}

export function splitInTableCell(
  raw: string,
): Pick<WikiLinkOccurrence, 'target' | 'heading' | 'label'> | null {
  const characters = decode(raw.slice(2, -2));
  const bar = characters.findIndex((character) => character.char === '|');
  const reference = bar === -1 ? characters : characters.slice(0, bar);
  const hash = reference.findIndex((character) => character.char === '#' && !character.escaped);
  const target = hash === -1 ? reference : reference.slice(0, hash);
  if (target.length === 0) return null;
  return {
    target: joined(target),
    heading: hash === -1 ? null : joined(reference.slice(hash + 1)),
    label: bar === -1 ? null : joined(characters.slice(bar + 1)),
  };
}

function hasEscapedPipe(raw: string): boolean {
  return decode(raw.slice(2, -2)).some((character) => character.char === '|' && character.escaped);
}

export function modelledLegacyOccurrences(
  legacy: readonly WikiLinkOccurrence[],
  regions: Regions,
): WikiLinkOccurrence[] {
  return legacy.flatMap((occurrence) => {
    if (regions.comments.some((comment) => overlaps(comment, occurrence.span))) return [];
    if (
      hasEscapedPipe(occurrence.raw) &&
      regions.cells.some((cell) => within(occurrence.span, cell))
    ) {
      const parts = splitInTableCell(occurrence.raw);
      return parts === null ? [] : [{ ...occurrence, ...parts }];
    }
    return [occurrence];
  });
}

function key(span: SourceSpan): string {
  return `${span.start}:${span.end}`;
}

export function modelChanges(comparison: LegacyComparison): {
  comments: number;
  q4Cells: number;
} {
  const regions = currentRegions(comparison.currentDocument, comparison.bodyStart);
  return {
    comments: regions.comments.length,
    q4Cells: comparison.legacy.filter(
      (occurrence) =>
        hasEscapedPipe(occurrence.raw) &&
        regions.cells.some((cell) => within(occurrence.span, cell)),
    ).length,
  };
}

export function legacyModelProblems(comparison: LegacyComparison): string[] {
  const problems: string[] = [];
  const regions = currentRegions(comparison.currentDocument, comparison.bodyStart);
  const expected = modelledLegacyOccurrences(comparison.legacy, regions);
  const legacySpans = new Set(comparison.legacy.map((occurrence) => key(occurrence.span)));
  const expectedSpans = new Set(expected.map((occurrence) => key(occurrence.span)));
  const matched = comparison.current.filter((occurrence) =>
    expectedSpans.has(key(occurrence.span)),
  );
  if (JSON.stringify(matched) !== JSON.stringify(expected)) {
    problems.push(
      `occurrences at legacy positions differ: expected ${JSON.stringify(expected)}, got ${JSON.stringify(matched)}`,
    );
  }
  const code = legacyCodeSpans(comparison.legacyDocument, comparison.bodyStart);
  for (const occurrence of comparison.current) {
    const span = key(occurrence.span);
    if (expectedSpans.has(span)) continue;
    if (legacySpans.has(span)) {
      problems.push(`${occurrence.raw}@${span}: kept although Q-1/Q-4 removes it`);
    } else if (
      regions.comments.length === 0 ||
      regions.comments.some((comment) => overlaps(comment, occurrence.span)) ||
      !code.some((hidden) => within(occurrence.span, hidden))
    ) {
      problems.push(`${occurrence.raw}@${span}: new occurrence not explained by Q-1`);
    }
  }
  return problems;
}
