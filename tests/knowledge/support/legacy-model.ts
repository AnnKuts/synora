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
  tableChanges: number;
} {
  const regions = currentRegions(comparison.currentDocument, comparison.bodyStart);
  const model = combinedModel(comparison);
  return {
    comments: regions.comments.length,
    q4Cells: model.occurrences.filter(
      (occurrence) =>
        hasEscapedPipe(occurrence.raw) &&
        regions.cells.some((cell) => within(occurrence.span, cell)),
    ).length,
    q3Changes: model.q3Changes,
    tableChanges: model.tableChanges,
  };
}

export function legacyModelProblems(
  comparison: LegacyComparison,
  options: TableModelOptions = {},
): string[] {
  const model = combinedModel(comparison, options);
  const problems: string[] = [...model.problems];
  const regions = currentRegions(comparison.currentDocument, comparison.bodyStart);
  const expected = modelledLegacyOccurrences(model.occurrences, regions);
  const legacySpans = new Set(model.occurrences.map((occurrence) => key(occurrence.span)));
  const afterTableSpans = new Set(model.afterTables.map((occurrence) => key(occurrence.span)));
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
    } else if (afterTableSpans.has(span)) {
      problems.push(`${occurrence.raw}@${span}: kept although Q-3 removes it`);
    } else if (preTrackSpans.has(span)) {
      problems.push(`${occurrence.raw}@${span}: kept although D-090 removes it`);
    } else if (
      regions.comments.length === 0 ||
      regions.comments.some((comment) => overlaps(comment, occurrence.span)) ||
      !model.code.some((hidden) => within(occurrence.span, hidden))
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

export interface ModelTable {
  span: SourceSpan;
  rows: SourceSpan[];
  cells: SourceSpan[][];
}

export interface TableModel {
  body: string;
  tables: ModelTable[];
  regions: SourceSpan[];
  problems: string[];
}

export interface TableModelOptions {
  terminationRules?: boolean;
  itemNineRegions?: boolean;
  masked?: ReadonlySet<string>;
}

type LegacyUnit = LegacyParagraphNode | (LegacyBlockNode & { type: 'heading' });

interface UnitEntry {
  unit: LegacyUnit;
  path: string;
  calloutFirst: boolean;
}

const DELIMITER_ROW = /^\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?$/;
const ORDERED_MARKER = /^\d{1,9}[.)](?:[ \t]|$)/;
const EMPTY_BULLET = /^[-+*][ \t]*$/;
const ATTRIBUTE = String.raw`[ \t]+[A-Za-z_:][A-Za-z0-9_.:-]*(?:[ \t]*=[ \t]*(?:[^ \t"'=<>\x60]+|'[^']*'|"[^"]*"))?`;
const NOT_RAW_TEXT = '(?!(?:script|style|pre|textarea)(?![A-Za-z0-9-]))';
const CONDITION_7 = new RegExp(
  String.raw`^(?:<${NOT_RAW_TEXT}[A-Za-z][A-Za-z0-9-]*(?:${ATTRIBUTE})*[ \t]*\/?>|<\/${NOT_RAW_TEXT}[A-Za-z][A-Za-z0-9-]*[ \t]*>)[ \t]*$`,
  'i',
);

function isSetextHeading(body: string, block: LegacyBlockNode): boolean {
  return block.type === 'heading' && /[\r\n]/.test(body.slice(block.span.start, block.span.end));
}

function unitEntries(body: string, document: LegacyDocumentNode): UnitEntry[] {
  const entries: UnitEntry[] = [];
  const pending: Array<{ block: LegacyBlockNode; path: string; calloutFirst: boolean }> = [];
  const push = (children: readonly LegacyBlockNode[], path: string, callout: boolean) => {
    for (let index = children.length - 1; index >= 0; index--) {
      pending.push({
        block: children[index] as LegacyBlockNode,
        path,
        calloutFirst: callout && index === 0,
      });
    }
  };
  push(document.children, '', false);
  for (let entry = pending.pop(); entry !== undefined; entry = pending.pop()) {
    const { block, path } = entry;
    if (block.type === 'paragraph' || isSetextHeading(body, block)) {
      entries.push({ unit: block as LegacyUnit, path, calloutFirst: entry.calloutFirst });
    } else if (block.type === 'list') {
      for (let index = block.children.length - 1; index >= 0; index--) {
        const item = block.children[index] as { span: SourceSpan; children: LegacyBlockNode[] };
        const itemPath = `${path}/list@${block.span.start}/item@${item.span.start}`;
        for (let child = item.children.length - 1; child >= 0; child--) {
          pending.push({
            block: item.children[child] as LegacyBlockNode,
            path: itemPath,
            calloutFirst: false,
          });
        }
      }
    } else if (block.type === 'blockQuote' || block.type === 'callout') {
      push(block.children, `${path}/${block.type}@${block.span.start}`, block.type === 'callout');
    }
  }
  return entries;
}

function blockPaths(document: LegacyDocumentNode): Map<number, Array<[string, string]>> {
  const found = new Map<number, Array<[string, string]>>();
  const pending: Array<{ block: LegacyBlockNode; path: string }> = [...document.children]
    .reverse()
    .map((block) => ({ block, path: '' }));
  for (let entry = pending.pop(); entry !== undefined; entry = pending.pop()) {
    const { block, path } = entry;
    found.set(block.span.start, [...(found.get(block.span.start) ?? []), [block.type, path]]);
    if (block.type === 'list') {
      for (let index = block.children.length - 1; index >= 0; index--) {
        const item = block.children[index] as { span: SourceSpan; children: LegacyBlockNode[] };
        const itemPath = `${path}/list@${block.span.start}/item@${item.span.start}`;
        for (let child = item.children.length - 1; child >= 0; child--) {
          pending.push({ block: item.children[child] as LegacyBlockNode, path: itemPath });
        }
      }
    } else if (block.type === 'blockQuote' || block.type === 'callout') {
      const inner = `${path}/${block.type}@${block.span.start}`;
      for (let index = block.children.length - 1; index >= 0; index--) {
        pending.push({ block: block.children[index] as LegacyBlockNode, path: inner });
      }
    }
  }
  return found;
}

function trimmedEnd(body: string, start: number, end: number): number {
  let position = end;
  while (position > start && (body[position - 1] === ' ' || body[position - 1] === '\t')) {
    position -= 1;
  }
  return position;
}

function lineText(body: string, segment: InlineSegment): string {
  return body.slice(segment.start, trimmedEnd(body, segment.start, segment.end));
}

export function unitSegments(masked: LegacyUnit): InlineSegment[] {
  const segments = segmentsOf({ ...masked, type: 'paragraph' });
  const last = segments[segments.length - 1] as InlineSegment;
  const end = masked.children.at(-1)?.span.end ?? masked.span.start;
  segments[segments.length - 1] = { ...last, end, lineEndingEnd: end };
  return segments;
}

export function unitSoftBreakProblems(body: string, masked: LegacyUnit): string[] {
  const where = `${masked.type}@${masked.span.start}`;
  const problems: string[] = [];
  if (masked.children.some((child) => child.type !== 'text' && child.type !== 'softBreak')) {
    problems.push(`(b) ${where}: masked unit holds more than text and soft breaks`);
  }
  const end = masked.children.at(-1)?.span.end ?? masked.span.start;
  const lineEndings = body.slice(masked.span.start, end).match(LINE_ENDINGS) ?? [];
  const softBreaks = masked.children.filter((child) => child.type === 'softBreak');
  if (softBreaks.length !== lineEndings.length) {
    problems.push(
      `(b) ${where}: ${softBreaks.length} soft breaks for ${lineEndings.length} line endings`,
    );
  }
  return problems;
}

export function protectedRanges(body: string, start: number, end: number): SourceSpan[] {
  const hidden = hiddenSpans(legacyParseInlines(body, [{ start, end, lineEndingEnd: end }]), 0);
  const codes = hidden.filter((span) => body[span.start] === '`').sort((a, b) => a.start - b.start);
  const html = new Map(
    hidden.filter((span) => body[span.start] === '<').map((span) => [span.start, span.end]),
  );
  const ranges: SourceSpan[] = [...codes];
  let run: Array<{ char: string; escaped: boolean; from: number; to: number }> = [];
  const flush = () => {
    let opened = -1;
    const pair = (index: number, char: string) =>
      run[index]?.char === char &&
      run[index]?.escaped === false &&
      run[index + 1]?.char === char &&
      run[index + 1]?.escaped === false;
    for (let index = 0; index < run.length - 1; index++) {
      if (pair(index, '[')) {
        opened = index;
        index += 1;
      } else if (opened !== -1 && pair(index, ']')) {
        const inner = run.slice(opened + 2, index);
        if (!inner.some((entry) => (entry.char === '[' || entry.char === ']') && !entry.escaped)) {
          ranges.push({ start: (run[opened] as { from: number }).from, end: run[index + 1]!.to });
        }
        opened = -1;
        index += 1;
      }
    }
    run = [];
  };
  let code = 0;
  for (let position = start; position < end;) {
    const current = codes[code];
    if (current !== undefined && position === current.start) {
      flush();
      position = current.end;
      code += 1;
    } else if (html.has(position)) {
      flush();
      position = html.get(position) as number;
    } else if (body[position] === '\\' && ASCII_PUNCTUATION.test(body[position + 1] ?? '')) {
      run.push({
        char: body[position + 1] as string,
        escaped: true,
        from: position,
        to: position + 2,
      });
      position += 2;
    } else {
      run.push({
        char: body[position] as string,
        escaped: false,
        from: position,
        to: position + 1,
      });
      position += 1;
    }
  }
  flush();
  return ranges.sort((a, b) => a.start - b.start);
}

export function splitTableRow(body: string, start: number, end: number): SourceSpan[] {
  const ranges = protectedRanges(body, start, end);
  const pipes: number[] = [];
  let range = 0;
  for (let position = start; position < end; position++) {
    while (range < ranges.length && (ranges[range] as SourceSpan).end <= position) range += 1;
    const current = ranges[range];
    if (current !== undefined && position >= current.start) {
      position = current.end - 1;
    } else if (body[position] === '\\' && ASCII_PUNCTUATION.test(body[position + 1] ?? '')) {
      position += 1;
    } else if (body[position] === '|') {
      pipes.push(position);
    }
  }
  const bounds = pipes[0] === start ? pipes.slice(1) : pipes;
  const cells: SourceSpan[] = [];
  let from = pipes[0] === start ? start + 1 : start;
  for (const to of [...bounds, ...(bounds.at(-1) === end - 1 ? [] : [end])]) {
    if (to === end && from >= end) break;
    let first = from;
    while (first < to && (body[first] === ' ' || body[first] === '\t')) first += 1;
    cells.push(
      first === to
        ? { start: from, end: from }
        : { start: first, end: trimmedEnd(body, first, to) },
    );
    from = to + 1;
  }
  return cells;
}

function placeholder(body: string, segments: readonly InlineSegment[]): string {
  const units = body.split('');
  for (const { start, end } of segments) {
    for (let index = start; index < end; index++) units[index] = index === start ? '#' : ' ';
  }
  return units.join('');
}

function terminates(text: string): boolean {
  return (
    text === '|' || ORDERED_MARKER.test(text) || EMPTY_BULLET.test(text) || CONDITION_7.test(text)
  );
}

function underlineRow(body: string, unit: LegacyUnit): InlineSegment | null {
  if (unit.type !== 'heading' || unit.level !== 1) return null;
  const end = unit.span.end;
  const start = body.lastIndexOf('=', end - 1);
  let first = start;
  while (first > unit.span.start && body[first - 1] === '=') first -= 1;
  return { start: first, end, lineEndingEnd: end };
}

function adjacent(body: string, end: number, start: number): boolean {
  return (body.slice(end, start).match(LINE_ENDINGS) ?? []).length === 1;
}

function extensionOf(
  body: string,
  entries: readonly UnitEntry[],
  maskedEntries: readonly UnitEntry[],
  position: number,
): InlineSegment[] {
  const extension: InlineSegment[] = [];
  for (let index = position; ; index++) {
    const entry = entries[index] as UnitEntry;
    const underline = underlineRow(body, entry.unit);
    if (underline === null) break;
    extension.push(underline);
    const next = entries[index + 1];
    const masked = maskedEntries[index + 1]?.unit;
    if (
      next === undefined ||
      masked === undefined ||
      next.path !== entry.path ||
      !adjacent(body, entry.unit.span.end, next.unit.span.start) ||
      unitSoftBreakProblems(body, masked).length > 0
    ) {
      break;
    }
    extension.push(...unitSegments(masked));
  }
  return extension;
}

interface Recognized {
  lines: InlineSegment[];
  delimiter: InlineSegment;
  stop: InlineSegment | null;
  chained: InlineSegment[];
}

function recognize(
  body: string,
  entry: UnitEntry,
  segments: readonly InlineSegment[],
  extension: readonly InlineSegment[],
  options: TableModelOptions,
): Recognized | null {
  for (let index = 1; index < segments.length; index++) {
    const delimiter = lineText(body, segments[index] as InlineSegment);
    if (!DELIMITER_ROW.test(delimiter) || (entry.calloutFirst && index === 1)) continue;
    const header = segments[index - 1] as InlineSegment;
    const headerEnd = trimmedEnd(body, header.start, header.end);
    if (
      splitTableRow(body, header.start, headerEnd).length !== (delimiter.match(/-+/g) ?? []).length
    ) {
      continue;
    }
    const probe = legacyParseMarkdown(placeholder(body, [...segments.slice(index), ...extension]));
    const paths = blockPaths(probe);
    const path = paths
      .get((segments[0] as InlineSegment).start)
      ?.find(([type]) => type === 'paragraph')?.[1];
    const member = (segment: InlineSegment) =>
      path !== undefined &&
      (paths.get(segment.start) ?? []).some(([type, at]) => type === 'heading' && at === path);
    if (!member(segments[index] as InlineSegment)) continue;
    const lines = [header];
    const all = [...segments, ...extension];
    let stop: InlineSegment | null = null;
    const chained: InlineSegment[] = [];
    for (let row = index + 1; row < all.length; row++) {
      const segment = all[row] as InlineSegment;
      if (
        options.terminationRules !== false &&
        (!member(segment) || terminates(lineText(body, segment)))
      ) {
        stop = segment;
        break;
      }
      lines.push(segment);
      if (row >= segments.length) chained.push(segment);
    }
    return { lines, delimiter: segments[index] as InlineSegment, stop, chained };
  }
  return null;
}

export function tableModel(original: string, options: TableModelOptions = {}): TableModel {
  const masks = options.masked ?? Q3_MASKED_CHARACTERS;
  let body = original;
  const tables: ModelTable[] = [];
  const regions: SourceSpan[] = [];
  const htmlStops: number[] = [];
  const problems: string[] = [];
  for (let round = 0; round <= original.length; round++) {
    const document = legacyParseMarkdown(body);
    const entries = unitEntries(body, document);
    const units = body.split('');
    for (const { unit, calloutFirst } of entries) {
      const marker = calloutFirst
        ? Q3_MARKER.exec(body.slice(unit.span.start, unit.span.end))
        : null;
      for (
        let index = unit.span.start + (marker?.[0].length ?? 0);
        index < unit.span.end;
        index++
      ) {
        if (masks.has(units[index] as string)) units[index] = MASK;
      }
    }
    const maskedDocument = legacyParseMarkdown(units.join(''));
    const tree = maskedTreeProblems(document, maskedDocument);
    if (tree.length > 0) return { body, tables, regions, problems: [...problems, ...tree] };
    const maskedEntries = unitEntries(body, maskedDocument);
    let found: { entry: UnitEntry; table: Recognized } | null = null;
    for (let position = 0; position < entries.length; position++) {
      const entry = entries[position] as UnitEntry;
      const masked = maskedEntries[position]?.unit as LegacyUnit;
      const breaks = unitSoftBreakProblems(body, masked);
      problems.push(...breaks);
      if (breaks.length > 0 || found !== null) continue;
      const segments = unitSegments(masked);
      problems.push(
        ...reconstructionProblems(body, segments, { ...entry.unit, type: 'paragraph' }),
      );
      const table = recognize(
        body,
        entry,
        segments,
        extensionOf(body, entries, maskedEntries, position),
        options,
      );
      if (table !== null) found = { entry, table };
    }
    if (found === null || problems.length > 0) {
      return { body, tables, regions: [...regions, ...htmlRegions(body, htmlStops)], problems };
    }
    const { entry, table } = found;
    const rows = table.lines.map(({ start, end }) => ({
      start,
      end: trimmedEnd(body, start, end),
    }));
    const last = rows[rows.length - 1] as SourceSpan;
    const delimiterEnd = trimmedEnd(body, table.delimiter.start, table.delimiter.end);
    tables.push({
      span: {
        start: (rows[0] as SourceSpan).start,
        end: rows.length > 1 ? last.end : delimiterEnd,
      },
      rows,
      cells: rows.map(({ start, end }) => splitTableRow(body, start, end)),
    });
    regions.push(entry.unit.span);
    if (options.itemNineRegions !== false) {
      regions.push(...table.chained.map(({ start, end }) => ({ start, end })));
    }
    if (
      options.itemNineRegions !== false &&
      table.stop !== null &&
      CONDITION_7.test(lineText(body, table.stop))
    ) {
      htmlStops.push(table.stop.start);
    }
    body = placeholder(body, [...table.lines, table.delimiter]);
  }
  return { body, tables, regions, problems: [...problems, 'table model did not terminate'] };
}

function htmlRegions(body: string, starts: readonly number[]): SourceSpan[] {
  if (starts.length === 0) return [];
  const blocks = legacyBlocks(legacyParseMarkdown(body)).filter(
    (block) => block.type === 'htmlBlock',
  );
  return starts.flatMap((start) =>
    blocks
      .filter((block) => block.span.start <= start && start < block.span.end)
      .map((block) => block.span),
  );
}

export function regionProblems(
  before: readonly WikiLinkOccurrence[],
  after: readonly WikiLinkOccurrence[],
  regions: readonly SourceSpan[],
): string[] {
  const old = new Set(before.map(occurrenceKey));
  const next = new Set(after.map(occurrenceKey));
  const changed = [
    ...after.filter((occurrence) => !old.has(occurrenceKey(occurrence))),
    ...before.filter((occurrence) => !next.has(occurrenceKey(occurrence))),
  ];
  return changed
    .filter((occurrence) => !regions.some((region) => within(occurrence.span, region)))
    .map(
      (occurrence) =>
        `${occurrence.raw}@${key(occurrence.span)}: D-090 difference outside every allowed region (items 2, 9a)`,
    );
}

function currentTables(document: DocumentNode): ModelTable[] {
  const found: ModelTable[] = [];
  const pending: BlockNode[] = [...document.children].reverse();
  for (let block = pending.pop(); block !== undefined; block = pending.pop()) {
    if (block.type === 'table') {
      const rows = [block.header, ...block.rows];
      found.push({
        span: block.span,
        rows: rows.map((row) => row.span),
        cells: rows.map((row) => row.cells.map((cell) => cell.span)),
      });
    }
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

export function tablePairingProblems(
  model: readonly ModelTable[],
  document: DocumentNode,
): string[] {
  const own = currentTables(document).sort((a, b) => a.span.start - b.span.start);
  const modelled = [...model].sort((a, b) => a.span.start - b.span.start);
  return JSON.stringify(own) === JSON.stringify(modelled)
    ? []
    : [`(e) tables differ: current ${JSON.stringify(own)}, model ${JSON.stringify(modelled)}`];
}

interface TableOccurrences {
  occurrences: WikiLinkOccurrence[];
  code: SourceSpan[];
}

function cellOccurrences(
  comparison: LegacyComparison,
  tables: readonly ModelTable[],
): TableOccurrences {
  const { content, bodyStart } = comparison;
  const body = content.slice(bodyStart);
  const source = comparison.current[0]?.source ?? comparison.legacy[0]?.source ?? '';
  const paragraphs: LegacyBlockNode[] = [];
  const code: SourceSpan[] = [];
  for (const table of tables) {
    for (const cell of table.cells.flat()) {
      if (cell.end === cell.start) continue;
      const children = legacyParseInlines(body, [{ ...cell, lineEndingEnd: cell.end }]);
      paragraphs.push({ type: 'paragraph', span: cell, children });
      code.push(...hiddenSpans(children, bodyStart));
    }
  }
  const occurrences = legacyExtractWikiLinks(
    { type: 'document', span: { start: 0, end: body.length }, children: paragraphs },
    content,
    bodyStart,
    source,
  );
  return { occurrences, code };
}

export interface CombinedModel {
  occurrences: WikiLinkOccurrence[];
  afterTables: WikiLinkOccurrence[];
  code: SourceSpan[];
  q3Changes: number;
  tableChanges: number;
  tables: ModelTable[];
  problems: string[];
}

function differences(
  before: readonly WikiLinkOccurrence[],
  after: readonly WikiLinkOccurrence[],
): number {
  const old = new Set(before.map(occurrenceKey));
  const next = new Set(after.map(occurrenceKey));
  return (
    [...next].filter((entry) => !old.has(entry)).length +
    [...old].filter((entry) => !next.has(entry)).length
  );
}

const DELIMITER_CANDIDATE =
  /^[ \t>]*(?:(?:[-+*]|\d{1,9}[.)])[ \t]+[ \t>]*)*\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/m;
const combined = new WeakMap<LegacyComparison, CombinedModel>();

export function combinedModel(
  comparison: LegacyComparison,
  options: TableModelOptions = {},
): CombinedModel {
  const plain = Object.keys(options).length === 0;
  const cached = plain ? combined.get(comparison) : undefined;
  if (cached !== undefined) return cached;
  const model = buildCombinedModel(comparison, options);
  if (plain) combined.set(comparison, model);
  return model;
}

function buildCombinedModel(
  comparison: LegacyComparison,
  options: TableModelOptions,
): CombinedModel {
  const { content, bodyStart } = comparison;
  const body = content.slice(bodyStart);
  const tables: TableModel = DELIMITER_CANDIDATE.test(body)
    ? tableModel(body, options)
    : { body, tables: [], regions: [], problems: [] };
  const problems = [
    ...tables.problems,
    ...tablePairingProblems(tables.tables, comparison.currentDocument),
  ];
  if (tables.tables.length === 0) {
    const q3 = q3Model(comparison);
    return {
      occurrences: q3.occurrences,
      afterTables: [...comparison.legacy],
      code: q3.code,
      q3Changes: q3.changes,
      tableChanges: 0,
      tables: [],
      problems: [...problems, ...q3.problems],
    };
  }
  const placeholderContent = content.slice(0, bodyStart) + tables.body;
  const placeholderDocument = legacyParseMarkdown(tables.body);
  const source = comparison.current[0]?.source ?? comparison.legacy[0]?.source ?? '';
  const outside = legacyExtractWikiLinks(
    placeholderDocument,
    placeholderContent,
    bodyStart,
    source,
  );
  const cells = cellOccurrences(comparison, tables.tables);
  const byStart = (a: WikiLinkOccurrence, b: WikiLinkOccurrence) => a.span.start - b.span.start;
  const afterTables = [...outside, ...cells.occurrences].sort(byStart);
  const q3 = q3Model({
    ...comparison,
    content: placeholderContent,
    legacyDocument: placeholderDocument,
    legacy: outside,
  });
  return {
    occurrences: [...q3.occurrences, ...cells.occurrences].sort(byStart),
    afterTables,
    code: [...q3.code, ...cells.code],
    q3Changes: q3.changes,
    tableChanges: differences(comparison.legacy, afterTables),
    tables: tables.tables,
    problems: [
      ...problems,
      ...regionProblems(
        comparison.legacy,
        afterTables,
        tables.regions.map((region) => shift(region, bodyStart)),
      ),
      ...q3.problems,
    ],
  };
}
