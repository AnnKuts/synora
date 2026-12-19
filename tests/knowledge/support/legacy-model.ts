import type { WikiLinkOccurrence } from '../../../src/knowledge/types.js';
import type { BlockNode, DocumentNode, InlineNode, SourceSpan } from '../../../src/markdown/ast.js';
import type {
  BlockNode as LegacyBlockNode,
  CalloutNode as LegacyCalloutNode,
  DocumentNode as LegacyDocumentNode,
  InlineNode as LegacyInlineNode,
  ParagraphNode as LegacyParagraphNode,
} from '../../support/legacy-markdown/ast.js';
import {
  type InlineSegment,
  parseInlines as legacyParseInlines,
} from '../../support/legacy-markdown/inline-parser.js';
import { parseMarkdown as legacyParseMarkdown } from '../../support/legacy-markdown/markdown-parser.js';
import { extractWikiLinks as legacyExtractWikiLinks } from '../../support/legacy-markdown/wiki-links.js';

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
  q3Changes: number;
} {
  const regions = currentRegions(comparison.currentDocument, comparison.bodyStart);
  return {
    comments: regions.comments.length,
    q4Cells: comparison.legacy.filter(
      (occurrence) =>
        hasEscapedPipe(occurrence.raw) &&
        regions.cells.some((cell) => within(occurrence.span, cell)),
    ).length,
    q3Changes: q3Model(comparison).changes,
  };
}

export function legacyModelProblems(comparison: LegacyComparison): string[] {
  const q3 = q3Model(comparison);
  const problems: string[] = [...q3.problems];
  const regions = currentRegions(comparison.currentDocument, comparison.bodyStart);
  const expected = modelledLegacyOccurrences(q3.occurrences, regions);
  const legacySpans = new Set(q3.occurrences.map((occurrence) => key(occurrence.span)));
  const preTrackSpans = new Set(comparison.legacy.map((occurrence) => key(occurrence.span)));
  const expectedSpans = new Set(expected.map((occurrence) => key(occurrence.span)));
  const matched = comparison.current.filter((occurrence) =>
    expectedSpans.has(key(occurrence.span)),
  );
  if (JSON.stringify(matched) !== JSON.stringify(expected)) {
    problems.push(
      `occurrences at legacy positions differ: expected ${JSON.stringify(expected)}, got ${JSON.stringify(matched)}`,
    );
  }
  for (const occurrence of comparison.current) {
    const span = key(occurrence.span);
    if (expectedSpans.has(span)) continue;
    if (legacySpans.has(span)) {
      problems.push(`${occurrence.raw}@${span}: kept although Q-1/Q-4 removes it`);
    } else if (preTrackSpans.has(span)) {
      problems.push(`${occurrence.raw}@${span}: kept although Q-3 removes it`);
    } else if (
      regions.comments.length === 0 ||
      regions.comments.some((comment) => overlaps(comment, occurrence.span)) ||
      !q3.code.some((hidden) => within(occurrence.span, hidden))
    ) {
      problems.push(`${occurrence.raw}@${span}: new occurrence not explained by Q-1`);
    }
  }
  return problems;
}

export const Q3_MASKED_CHARACTERS: ReadonlySet<string> = new Set(['`', '<', '[', ']', '\\', '!']);
const MASK = 'a';
const Q3_MARKER = /^\[![^\]\s]+\][+-]?(?![^ \t\r\n])/;
const LINE_ENDINGS = /\r\n|\n|\r/g;

export interface Q3Callout {
  callout: LegacyCalloutNode;
  paragraph: LegacyParagraphNode;
}

export interface Q3Segments {
  title: InlineSegment[];
  body: InlineSegment[];
  titleSpan: SourceSpan | null;
}

export interface Q3Model {
  occurrences: WikiLinkOccurrence[];
  code: SourceSpan[];
  changes: number;
  problems: string[];
}

function legacyBlocks(document: LegacyDocumentNode): LegacyBlockNode[] {
  const found: LegacyBlockNode[] = [];
  const pending: LegacyBlockNode[] = [...document.children].reverse();
  for (let block = pending.pop(); block !== undefined; block = pending.pop()) {
    found.push(block);
    const children =
      block.type === 'list'
        ? block.children.flatMap((item) => item.children)
        : block.type === 'blockQuote' || block.type === 'callout'
          ? block.children
          : [];
    for (let index = children.length - 1; index >= 0; index--) {
      pending.push(children[index] as LegacyBlockNode);
    }
  }
  return found;
}

export function q3Callouts(document: LegacyDocumentNode): Q3Callout[] {
  return legacyBlocks(document).flatMap((block) => {
    if (block.type !== 'callout') return [];
    const [first] = block.children;
    if (first?.type !== 'paragraph') {
      throw new Error(`legacy callout at ${block.span.start} has no first paragraph`);
    }
    return [{ callout: block, paragraph: first }];
  });
}

function currentCallouts(document: DocumentNode): Array<BlockNode & { type: 'callout' }> {
  const found: Array<BlockNode & { type: 'callout' }> = [];
  const pending: BlockNode[] = [...document.children].reverse();
  for (let block = pending.pop(); block !== undefined; block = pending.pop()) {
    if (block.type === 'callout') found.push(block);
    const children =
      block.type === 'list'
        ? block.children.flatMap((item) => item.children)
        : block.type === 'blockQuote' || block.type === 'callout'
          ? block.children
          : [];
    for (let index = children.length - 1; index >= 0; index--) {
      pending.push(children[index] as BlockNode);
    }
  }
  return found;
}

export function maskCalloutParagraphs(
  body: string,
  callouts: readonly Q3Callout[],
  masked: ReadonlySet<string> = Q3_MASKED_CHARACTERS,
): string {
  const units = body.split('');
  for (const { paragraph } of callouts) {
    const marker = Q3_MARKER.exec(body.slice(paragraph.span.start, paragraph.span.end));
    const from = paragraph.span.start + (marker?.[0].length ?? 0);
    for (let index = from; index < paragraph.span.end; index++) {
      if (masked.has(units[index] as string)) units[index] = MASK;
    }
  }
  return units.join('');
}

function skeleton(document: LegacyDocumentNode): unknown[] {
  return legacyBlocks(document).map((block) => {
    switch (block.type) {
      case 'paragraph':
      case 'thematicBreak':
        return [block.type, block.span];
      case 'heading':
        return [block.type, block.span, block.level];
      case 'list':
        return [
          block.type,
          block.span,
          block.ordered,
          block.children.map((item) => [item.span, item.children.length]),
        ];
      case 'blockQuote':
        return [block.type, block.span, block.children.length];
      case 'callout':
        return [block.type, block.span, block.calloutType, block.fold, block.children.length];
      case 'codeBlock':
        return [block.type, block.span, block.fenced, block.value];
      case 'htmlBlock':
        return [block.type, block.span, block.value];
      default: {
        const unexpected: never = block;
        throw new Error(`Unhandled legacy block node: ${JSON.stringify(unexpected)}`);
      }
    }
  });
}

export function maskedTreeProblems(
  legacyDocument: LegacyDocumentNode,
  maskedDocument: LegacyDocumentNode,
): string[] {
  return JSON.stringify(skeleton(legacyDocument)) === JSON.stringify(skeleton(maskedDocument))
    ? []
    : ['(a) the masked legacy block tree differs from the unmasked one'];
}

export function softBreakProblems(body: string, masked: LegacyParagraphNode): string[] {
  const where = `paragraph@${masked.span.start}`;
  const problems: string[] = [];
  if (masked.children.some((child) => child.type !== 'text' && child.type !== 'softBreak')) {
    problems.push(`(b) ${where}: masked paragraph holds more than text and soft breaks`);
  }
  const lineEndings = body.slice(masked.span.start, masked.span.end).match(LINE_ENDINGS) ?? [];
  const softBreaks = masked.children.filter((child) => child.type === 'softBreak');
  if (softBreaks.length !== lineEndings.length) {
    problems.push(
      `(b) ${where}: ${softBreaks.length} soft breaks for ${lineEndings.length} line endings`,
    );
  }
  return problems;
}

export function segmentsOf(masked: LegacyParagraphNode): InlineSegment[] {
  const segments: InlineSegment[] = [];
  let start: number | null = masked.span.start;
  for (const child of masked.children) {
    if (child.type === 'softBreak') {
      segments.push({
        start: start ?? child.span.start,
        end: child.span.start,
        lineEndingEnd: child.span.end,
      });
      start = null;
    } else if (start === null) {
      start = child.span.start;
    }
  }
  const end = masked.span.end;
  segments.push({ start: start ?? end, end, lineEndingEnd: end });
  return segments;
}

export function reconstructionProblems(
  body: string,
  segments: readonly InlineSegment[],
  paragraph: LegacyParagraphNode,
): string[] {
  return JSON.stringify(legacyParseInlines(body, segments)) === JSON.stringify(paragraph.children)
    ? []
    : [`(c) paragraph@${paragraph.span.start}: segments do not rebuild the legacy inline content`];
}

export function splitTitle(body: string, segments: readonly InlineSegment[]): Q3Segments {
  const [first, ...rest] = segments;
  const line = first as InlineSegment;
  const marker = Q3_MARKER.exec(body.slice(line.start, line.end));
  let start = line.start + (marker?.[0].length ?? 0);
  while (start < line.end && (body[start] === ' ' || body[start] === '\t')) start += 1;
  let end = line.end;
  while (end > start && (body[end - 1] === ' ' || body[end - 1] === '\t')) end -= 1;
  return end > start
    ? { title: [{ start, end, lineEndingEnd: end }], body: rest, titleSpan: { start, end } }
    : { title: [], body: rest, titleSpan: null };
}

export function calloutPairingProblems(
  currentDocument: DocumentNode,
  legacyDocument: LegacyDocumentNode,
): string[] {
  const own = currentCallouts(currentDocument).map((callout) => [
    callout.span.start,
    callout.calloutType,
    callout.fold,
  ]);
  const legacy = q3Callouts(legacyDocument).map(({ callout }) => [
    callout.span.start,
    callout.calloutType,
    callout.fold,
  ]);
  return JSON.stringify(own) === JSON.stringify(legacy)
    ? []
    : [`(d) callouts differ: current ${JSON.stringify(own)}, legacy ${JSON.stringify(legacy)}`];
}

function regionInlines(body: string, segments: readonly InlineSegment[]): LegacyInlineNode[] {
  return segments.length === 0 ? [] : legacyParseInlines(body, segments);
}

function hiddenSpans(nodes: readonly LegacyInlineNode[], offset: number): SourceSpan[] {
  const spans: SourceSpan[] = [];
  const pending = [...nodes];
  for (let node = pending.pop(); node !== undefined; node = pending.pop()) {
    if (node.type === 'inlineCode' || node.type === 'htmlInline')
      spans.push(shift(node.span, offset));
    if (node.type === 'link') pending.push(...node.children);
  }
  return spans;
}

function occurrenceKey(occurrence: WikiLinkOccurrence): string {
  return JSON.stringify(occurrence);
}

export function q3Model(comparison: LegacyComparison): Q3Model {
  const { content, bodyStart, legacyDocument, currentDocument } = comparison;
  const legacyCode = legacyCodeSpans(legacyDocument, bodyStart);
  const problems = calloutPairingProblems(currentDocument, legacyDocument);
  const callouts = q3Callouts(legacyDocument);
  if (callouts.length === 0) {
    return { occurrences: [...comparison.legacy], code: legacyCode, changes: 0, problems };
  }
  const body = content.slice(bodyStart);
  const maskedDocument = legacyParseMarkdown(maskCalloutParagraphs(body, callouts));
  problems.push(...maskedTreeProblems(legacyDocument, maskedDocument));
  const maskedParagraphs = new Map(
    q3Callouts(maskedDocument).map(({ paragraph }) => [paragraph.span.start, paragraph]),
  );
  const titleSpans = new Map(
    currentCallouts(currentDocument).map((callout) => [callout.span.start, callout.titleSpan]),
  );
  const source = comparison.current[0]?.source ?? comparison.legacy[0]?.source ?? '';
  const regions: SourceSpan[] = [];
  const modelled: WikiLinkOccurrence[] = [];
  const code: SourceSpan[] = [];
  for (const { callout, paragraph } of callouts) {
    const region = shift(paragraph.span, bodyStart);
    regions.push(region);
    const masked = maskedParagraphs.get(paragraph.span.start);
    if (masked === undefined) {
      problems.push(`(a) paragraph@${paragraph.span.start}: no masked callout paragraph`);
      continue;
    }
    const breaks = softBreakProblems(body, masked);
    problems.push(...breaks);
    if (breaks.length > 0) continue;
    const segments = segmentsOf(masked);
    problems.push(...reconstructionProblems(body, segments, paragraph));
    const split = splitTitle(body, segments);
    const titleSpan = titleSpans.get(callout.span.start);
    if (
      titleSpan !== undefined &&
      JSON.stringify(titleSpan ?? null) !== JSON.stringify(split.titleSpan)
    ) {
      problems.push(
        `(d) callout@${callout.span.start}: titleSpan ${JSON.stringify(titleSpan)}, model ${JSON.stringify(split.titleSpan)}`,
      );
    }
    const title = regionInlines(body, split.title);
    const rest = regionInlines(body, split.body);
    const paragraphs: LegacyBlockNode[] = [title, rest].map((children) => ({
      type: 'paragraph',
      span: paragraph.span,
      children,
    }));
    modelled.push(
      ...legacyExtractWikiLinks(
        { type: 'document', span: { start: 0, end: body.length }, children: paragraphs },
        content,
        bodyStart,
        source,
      ),
    );
    code.push(...hiddenSpans([...title, ...rest], bodyStart));
  }
  const inRegion = (span: SourceSpan) => regions.some((region) => within(span, region));
  const kept = comparison.legacy.filter((occurrence) => !inRegion(occurrence.span));
  const occurrences = [...kept, ...modelled].sort((a, b) => a.span.start - b.span.start);
  const before = new Set(comparison.legacy.filter((o) => inRegion(o.span)).map(occurrenceKey));
  const after = new Set(modelled.map(occurrenceKey));
  const changes =
    [...after].filter((entry) => !before.has(entry)).length +
    [...before].filter((entry) => !after.has(entry)).length;
  return {
    occurrences,
    code: [...legacyCode.filter((span) => !inRegion(span)), ...code],
    changes,
    problems,
  };
}
