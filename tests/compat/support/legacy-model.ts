import type { WikiLinkOccurrence } from '../../../src/knowledge/types.js';
import type { BlockNode, DocumentNode, InlineNode, SourceSpan } from '../../../src/markdown/ast.js';
import type {
  BlockNode as LegacyBlockNode,
  CalloutNode as LegacyCalloutNode,
  DocumentNode as LegacyDocumentNode,
  InlineNode as LegacyInlineNode,
  ParagraphNode as LegacyParagraphNode,
} from '../legacy-markdown/ast.js';
import {
  type InlineSegment,
  parseInlines as legacyParseInlines,
  withImageBrackets,
} from '../legacy-markdown/inline-parser.js';
import { parseMarkdown as legacyParseMarkdown } from '../legacy-markdown/markdown-parser.js';
import { extractWikiLinks as legacyExtractWikiLinks } from '../legacy-markdown/wiki-links.js';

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
  inlineComments: SourceSpan[];
  blockComments: SourceSpan[];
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
  const regions: Regions = { comments: [], inlineComments: [], blockComments: [], cells: [] };
  const inlines: InlineNode[] = [];
  const blocks: BlockNode[] = [...document.children];
  for (let block = blocks.pop(); block !== undefined; block = blocks.pop()) {
    switch (block.type) {
      case 'commentBlock':
        regions.comments.push(shift(block.span, offset));
        regions.blockComments.push(shift(block.span, offset));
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
        regions.inlineComments.push(shift(node.span, offset));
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
  imageChanges: number;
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
    imageChanges: model.imageChanges,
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
  const withImages = imageModel(comparison).comparison.legacy;
  const preTrackSpans = new Set(withImages.map((occurrence) => key(occurrence.span)));
  const removedByImages = new Set(
    comparison.legacy
      .map((occurrence) => key(occurrence.span))
      .filter((span) => !preTrackSpans.has(span)),
  );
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
    if (
      legacySpans.has(span) ||
      (preTrackSpans.has(span) &&
        regions.comments.some((comment) => overlaps(comment, occurrence.span)))
    ) {
      problems.push(`${occurrence.raw}@${span}: kept although Q-1/Q-4 removes it`);
    } else if (afterTableSpans.has(span)) {
      problems.push(`${occurrence.raw}@${span}: kept although Q-3 removes it`);
    } else if (removedByImages.has(span)) {
      problems.push(`${occurrence.raw}@${span}: kept although D-101 removes it`);
    } else if (preTrackSpans.has(span)) {
      problems.push(`${occurrence.raw}@${span}: kept although D-090 removes it`);
    } else if (
      regions.comments.length === 0 ||
      options.commentRules !== false ||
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
    for (const comment of commentSpans(currentDocument).inline) {
      if (
        within(comment, paragraph.span) &&
        (straddles(title, comment) || straddles(rest, comment))
      ) {
        problems.push(`(g) comment@${comment.start}: a legacy construct crosses it in a callout`);
      }
    }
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
  trim?: string;
  commentRules?: boolean;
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
    const trim = options.trim ?? body;
    if (
      splitTableRow(trim, rowStart(options, header.start, headerEnd), headerEnd).length !==
      (delimiter.match(/-+/g) ?? []).length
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
    const trim = options.trim ?? body;
    const rows = table.lines.map(({ start, end }) => ({
      start: rowStart(options, start, end),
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
      cells: rows.map(({ start, end }) => splitTableRow(trim, start, end)),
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
  problems: string[];
}

function cellOccurrences(
  comparison: LegacyComparison,
  tables: readonly ModelTable[],
  comments: readonly SourceSpan[] = [],
): TableOccurrences {
  const problems: string[] = [];
  const { content, bodyStart } = comparison;
  const body = content.slice(bodyStart);
  const source = comparison.current[0]?.source ?? comparison.legacy[0]?.source ?? '';
  const paragraphs: LegacyBlockNode[] = [];
  const code: SourceSpan[] = [];
  for (const table of tables) {
    for (const cell of table.cells.flat()) {
      if (cell.end === cell.start) continue;
      const children = legacyParseInlines(body, [{ ...cell, lineEndingEnd: cell.end }]);
      for (const comment of comments) {
        if (within(comment, cell) && straddles(children, comment)) {
          problems.push(`(g) comment@${comment.start}: a legacy construct crosses it in its cell`);
        }
      }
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
  return { occurrences, code, problems };
}

export interface CombinedModel {
  occurrences: WikiLinkOccurrence[];
  afterTables: WikiLinkOccurrence[];
  code: SourceSpan[];
  q3Changes: number;
  tableChanges: number;
  tables: ModelTable[];
  imageChanges: number;
  problems: string[];
}

export interface ImageModel {
  comparison: LegacyComparison;
  changes: number;
  problems: string[];
}

const imageModels = new WeakMap<LegacyComparison, ImageModel>();

function linkSpans(document: LegacyDocumentNode, offset: number): SourceSpan[] {
  const spans: SourceSpan[] = [];
  const inlines: LegacyInlineNode[] = [];
  for (const block of legacyBlocks(document)) {
    if (block.type === 'paragraph' || block.type === 'heading') inlines.push(...block.children);
  }
  for (let node = inlines.pop(); node !== undefined; node = inlines.pop()) {
    if (node.type === 'link') {
      spans.push(shift(node.span, offset));
      inlines.push(...node.children);
    }
  }
  return spans;
}

export function imageModel(comparison: LegacyComparison): ImageModel {
  const cached = imageModels.get(comparison);
  if (cached !== undefined) return cached;
  const model = buildImageModel(comparison);
  imageModels.set(comparison, model);
  return model;
}

function buildImageModel(comparison: LegacyComparison): ImageModel {
  const { content, bodyStart } = comparison;
  const body = content.slice(bodyStart);
  const unchanged = { comparison, changes: 0, problems: [] };
  if (!body.includes('![')) return unchanged;
  const preTrack = legacyParseMarkdown(body);
  const legacyDocument = withImageBrackets(() => legacyParseMarkdown(body));
  if (JSON.stringify(preTrack) === JSON.stringify(legacyDocument)) return unchanged;
  const source = comparison.current[0]?.source ?? comparison.legacy[0]?.source ?? '';
  const before = legacyExtractWikiLinks(preTrack, content, bodyStart, source);
  const legacy = legacyExtractWikiLinks(legacyDocument, content, bodyStart, source);
  const oldLinks = linkSpans(preTrack, bodyStart);
  const newLinks = linkSpans(legacyDocument, bodyStart);
  const changedLinks = [
    ...oldLinks.filter((span) => !newLinks.some((other) => key(other) === key(span))),
    ...newLinks.filter((span) => !oldLinks.some((other) => key(other) === key(span))),
  ];
  const oldKeys = new Set(before.map(occurrenceKey));
  const newKeys = new Set(legacy.map(occurrenceKey));
  const changed = [
    ...legacy.filter((occurrence) => !oldKeys.has(occurrenceKey(occurrence))),
    ...before.filter((occurrence) => !newKeys.has(occurrenceKey(occurrence))),
  ];
  return {
    comparison: { ...comparison, legacyDocument, legacy },
    changes: changed.length,
    problems: changed
      .filter((occurrence) => !changedLinks.some((span) => within(occurrence.span, span)))
      .map(
        (occurrence) =>
          `${occurrence.raw}@${key(occurrence.span)}: image rules change it outside a changed link (D-101)`,
      ),
  };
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
  const images = imageModel(comparison);
  const built = withImageBrackets(() => buildCombinedModel(images.comparison, options));
  const model = {
    ...built,
    imageChanges: images.changes,
    problems: [...images.problems, ...built.problems],
  };
  if (plain) combined.set(comparison, model);
  return model;
}

type StructureModel = Omit<CombinedModel, 'imageChanges'>;

function buildCombinedModel(
  original: LegacyComparison,
  options: TableModelOptions,
): StructureModel {
  const comments = commentSpans(original.currentDocument);
  if (options.commentRules === false || comments.inline.length + comments.blocks.length === 0) {
    return tableAndCalloutModel(original, options, null);
  }
  const body = original.content.slice(original.bodyStart);
  const prefix = original.content.slice(0, original.bodyStart);
  const blocks = blockPlaceholders(body, comments.blocks);
  const contexts = commentContexts(original.currentDocument);
  const inline = inlinePlaceholders(blocks.body, comments.inline, contexts);
  const legacyDocument = legacyParseMarkdown(inline.body);
  const content = prefix + inline.body;
  const source = original.current[0]?.source ?? original.legacy[0]?.source ?? '';
  const base: LegacyComparison = {
    ...original,
    content,
    legacyDocument,
    legacy: legacyExtractWikiLinks(legacyDocument, content, original.bodyStart, source),
  };
  const model = tableAndCalloutModel(
    base,
    { ...options, trim: blocks.trim },
    { tableBody: blocks.body, inline: comments.inline, contexts },
  );
  return {
    ...model,
    problems: [
      ...blocks.problems,
      ...inline.problems,
      ...commentDifferenceProblems(original, base.legacy, comments, legacyDocument),
      ...model.problems,
    ],
  };
}

interface CommentBodies {
  tableBody: string;
  inline: readonly SourceSpan[];
  contexts: ReadonlyMap<number, InlineContext>;
}

function tableAndCalloutModel(
  comparison: LegacyComparison,
  options: TableModelOptions,
  comments: CommentBodies | null,
): StructureModel {
  const { content, bodyStart } = comparison;
  const body = comments?.tableBody ?? content.slice(bodyStart);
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
  const outsideBody =
    comments === null
      ? tables.body
      : inlinePlaceholders(
          tables.body,
          comments.inline.filter(
            (span) => !tables.tables.some((table) => overlaps(span, table.span)),
          ),
          comments.contexts,
        ).body;
  const placeholderContent = content.slice(0, bodyStart) + outsideBody;
  const placeholderDocument = legacyParseMarkdown(outsideBody);
  const source = comparison.current[0]?.source ?? comparison.legacy[0]?.source ?? '';
  const outside = legacyExtractWikiLinks(
    placeholderDocument,
    placeholderContent,
    bodyStart,
    source,
  );
  const cells = cellOccurrences(comparison, tables.tables, comments?.inline ?? []);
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
      ...cells.problems,
      ...regionProblems(
        comparison.legacy,
        afterTables,
        tables.regions.map((region) => shift(region, bodyStart)),
      ),
      ...q3.problems,
    ],
  };
}

export interface CommentSpans {
  inline: SourceSpan[];
  blocks: SourceSpan[];
}

export interface InlineContext {
  span: SourceSpan;
  separate: boolean;
}

export function commentContexts(document: DocumentNode): Map<number, InlineContext> {
  const contexts = new Map<number, InlineContext>();
  const groups: Array<{ nodes: readonly InlineNode[]; context: InlineContext }> = [];
  const blocks: BlockNode[] = [...document.children];
  for (let block = blocks.pop(); block !== undefined; block = blocks.pop()) {
    switch (block.type) {
      case 'paragraph':
      case 'heading':
        groups.push({ nodes: block.children, context: { span: block.span, separate: false } });
        break;
      case 'list':
        for (const item of block.children) blocks.push(...item.children);
        break;
      case 'blockQuote':
        blocks.push(...block.children);
        break;
      case 'callout':
        if (block.title !== null && block.titleSpan !== null) {
          groups.push({ nodes: block.title, context: { span: block.titleSpan, separate: true } });
        }
        blocks.push(...block.children);
        break;
      case 'table':
        for (const row of [block.header, ...block.rows]) {
          for (const cell of row.cells) {
            groups.push({ nodes: cell.children, context: { span: cell.span, separate: true } });
          }
        }
        break;
      case 'thematicBreak':
      case 'codeBlock':
      case 'htmlBlock':
      case 'commentBlock':
        break;
      default: {
        const unexpected: never = block;
        throw new Error(`Unhandled block node: ${JSON.stringify(unexpected)}`);
      }
    }
  }
  for (const { nodes, context } of groups) {
    const pending = [...nodes];
    for (let node = pending.pop(); node !== undefined; node = pending.pop()) {
      if (node.type === 'comment') contexts.set(node.span.start, context);
      if ('children' in node) pending.push(...node.children);
    }
  }
  return contexts;
}

export function commentSpans(document: DocumentNode): CommentSpans {
  const regions = currentRegions(document, 0);
  const byStart = (a: SourceSpan, b: SourceSpan) => a.start - b.start;
  return {
    inline: regions.inlineComments.sort(byStart),
    blocks: regions.blockComments.sort(byStart),
  };
}

function rowStart(options: TableModelOptions, start: number, end: number): number {
  return options.trim === undefined ? start : skipBlanks(options.trim, start, end);
}

function skipBlanks(body: string, start: number, end: number): number {
  let position = start;
  while (position < end && (body[position] === ' ' || body[position] === '\t')) position += 1;
  return position;
}

function lineEndAt(body: string, position: number): number {
  let end = position;
  while (end < body.length && body[end] !== '\n' && body[end] !== '\r') end += 1;
  return end;
}

function nextLineStart(body: string, lineEnd: number): number {
  return body.startsWith('\r\n', lineEnd) ? lineEnd + 2 : lineEnd + 1;
}

export function contentStart(body: string, lineStart: number, quotes: number): number {
  const lineEnd = lineEndAt(body, lineStart);
  let position = skipBlanks(body, lineStart, lineEnd);
  for (let quote = 0; quote < quotes && body[position] === '>'; quote++) {
    position = skipBlanks(body, position + 1, lineEnd);
  }
  return position;
}

function replaced(body: string, start: number, end: number, fill: (index: number) => string) {
  let middle = '';
  for (let index = start; index < end; index++) middle += fill(index);
  return body.slice(0, start) + middle + body.slice(end);
}

function legacyPaths(document: LegacyDocumentNode): Array<[LegacyBlockNode, string]> {
  const found: Array<[LegacyBlockNode, string]> = [];
  const pending: Array<[LegacyBlockNode, string]> = [...document.children]
    .reverse()
    .map((block) => [block, '']);
  for (let entry = pending.pop(); entry !== undefined; entry = pending.pop()) {
    const [block, path] = entry;
    found.push(entry);
    const inner: Array<[LegacyBlockNode, string]> = [];
    if (block.type === 'list') {
      for (const item of block.children) {
        const itemPath = `${path}/list@${block.span.start}/item@${item.span.start}`;
        for (const child of item.children) inner.push([child, itemPath]);
      }
    } else if (block.type === 'blockQuote' || block.type === 'callout') {
      for (const child of block.children) inner.push([child, `${path}/quote@${block.span.start}`]);
    }
    for (let index = inner.length - 1; index >= 0; index--) {
      pending.push(inner[index] as [LegacyBlockNode, string]);
    }
  }
  return found;
}

function quoteDepth(path: string): number {
  return path.split('/quote@').length - 1;
}

function blockPathAt(
  body: string,
  start: number,
  types: ReadonlyArray<LegacyBlockNode['type']>,
): string | null {
  const entry = legacyPaths(legacyParseMarkdown(body)).find(
    ([block]) => types.includes(block.type) && block.span.start === start,
  );
  return entry === undefined ? null : entry[1];
}

export interface CommentPlaceholders {
  body: string;
  trim: string;
  problems: string[];
}

export function blockPlaceholders(
  original: string,
  spans: readonly SourceSpan[],
): CommentPlaceholders {
  let body = original;
  let trim = original;
  const problems: string[] = [];
  for (const { start, end } of spans) {
    const where = `commentBlock@${start}`;
    const openerEnd = lineEndAt(body, start);
    const heading = (index: number) => (index === start ? '#' : ' ');
    body = replaced(body, start, openerEnd, heading);
    trim = replaced(trim, start, openerEnd, heading);
    const path = blockPathAt(body, start, ['heading']);
    if (path === null) {
      problems.push(`(f) ${where}: the opener placeholder is not a heading`);
      continue;
    }
    const quotes = quoteDepth(path);
    const closer = end - 2;
    let line = nextLineStart(body, openerEnd);
    while (lineEndAt(body, line) < closer) {
      const first = contentStart(body, line, quotes);
      body = replaced(body, first, lineEndAt(body, line), () => ' ');
      trim = replaced(trim, first, lineEndAt(trim, line), () => ' ');
      line = nextLineStart(body, lineEndAt(body, line));
    }
    const lineEnd = lineEndAt(body, line);
    const first = contentStart(body, line, quotes);
    if (skipBlanks(body, end, lineEnd) === lineEnd) {
      body = replaced(body, first, lineEnd, () => ' ');
      trim = replaced(trim, first, lineEnd, () => ' ');
      if (blockPathAt(body, start, ['heading']) !== path) {
        problems.push(`(f) ${where}: the closer line changes the opener container`);
      }
      continue;
    }
    let placed = false;
    for (let from = first; from >= line && !placed; from--) {
      if (from < first && body[from] !== ' ' && body[from] !== '\t') break;
      const candidate = replaced(body, from, end, () => 'a');
      if (
        blockPathAt(candidate, from, ['paragraph', 'heading']) === path &&
        blockPathAt(candidate, start, ['heading']) === path
      ) {
        body = candidate;
        trim = replaced(trim, from, end, () => ' ');
        placed = true;
      }
    }
    if (!placed) problems.push(`(f) ${where}: no paragraph start for the closer-line remainder`);
  }
  return { body, trim, problems };
}

function clip(segments: readonly InlineSegment[], span: SourceSpan): InlineSegment[] {
  return segments.flatMap((segment) => {
    const start = Math.max(segment.start, span.start);
    const end = Math.min(segment.end, span.end);
    if (start >= end) return [];
    return [{ start, end, lineEndingEnd: end === segment.end ? segment.lineEndingEnd : end }];
  });
}

function unitSegmentsAt(body: string, position: number): InlineSegment[] | string {
  const units = legacyPaths(legacyParseMarkdown(body)).filter(
    ([block]) =>
      (block.type === 'paragraph' || block.type === 'heading') &&
      block.span.start <= position &&
      position < block.span.end,
  );
  const unit = units.at(-1)?.[0] as LegacyUnit | undefined;
  if (unit === undefined) return 'not inside a legacy paragraph or heading';
  const masked = replaced(body, unit.span.start, unit.span.end, (index) =>
    Q3_MASKED_CHARACTERS.has(body[index] as string) ? MASK : (body[index] as string),
  );
  const twin = legacyPaths(legacyParseMarkdown(masked)).find(
    ([block]) => block.type === unit.type && block.span.start === unit.span.start,
  )?.[0] as LegacyUnit | undefined;
  if (twin === undefined) return 'masking changes the legacy unit';
  const breaks = unitSoftBreakProblems(body, twin);
  return breaks.length > 0 ? breaks.join('; ') : unitSegments(twin);
}

const KILL_SEQUENCES: readonly string[] = ['<(\x01"<\'<(', '<(\x01\'<"<(', ''];

function legacyInlines(document: LegacyDocumentNode): LegacyInlineNode[] {
  const nodes: LegacyInlineNode[] = [];
  for (const [block] of legacyPaths(document)) {
    if (block.type === 'paragraph' || block.type === 'heading') nodes.push(...block.children);
  }
  return nodes;
}

export function straddles(nodes: readonly LegacyInlineNode[], span: SourceSpan): boolean {
  const pending = [...nodes];
  for (let node = pending.pop(); node !== undefined; node = pending.pop()) {
    const { start, end } = node.span;
    const inside = start >= span.start && start < span.end;
    if (inside && node.type !== 'text' && node.type !== 'softBreak') return true;
    if (node.type === 'inlineCode' || node.type === 'htmlInline') {
      if (start < span.start && end > span.start) return true;
    }
    if (node.type === 'link') {
      const tail = node.children.at(-1)?.span.end ?? start + 1;
      if (start < span.start && tail < span.end && end > span.start) return true;
      pending.push(...node.children);
    }
  }
  return false;
}

export function inlinePlaceholders(
  original: string,
  spans: readonly SourceSpan[],
  contexts: ReadonlyMap<number, InlineContext> = new Map(),
): { body: string; problems: string[] } {
  let body = original;
  const problems: string[] = [];
  for (const span of spans) {
    const segments = unitSegmentsAt(body, span.start);
    if (typeof segments === 'string') {
      problems.push(`(g) comment@${span.start}: ${segments}`);
      continue;
    }
    const parts = clip(segments, span);
    let accepted: string | null = null;
    const shape = JSON.stringify(skeleton(legacyParseMarkdown(body)));
    const length = parts.reduce((sum, part) => sum + part.end - part.start, 0);
    const runs = new Set((body.match(/`+/g) ?? []).map((run) => run.length));
    let unused = 1;
    while (runs.has(unused)) unused += 1;
    const tick = '`'.repeat(unused);
    const kill = KILL_SEQUENCES[0] as string;
    const padded = (sequence: string) => (sequence + 'a'.repeat(length)).slice(0, length);
    const candidates = [...KILL_SEQUENCES, `<${tick}${kill.slice(1)}`, `${tick}${kill}`].map(
      padded,
    );
    for (const sequence of candidates) {
      let candidate = body;
      let index = 0;
      for (const part of parts) {
        candidate = replaced(candidate, part.start, part.end, () => sequence[index++] as string);
      }
      const document = legacyParseMarkdown(candidate);
      if (JSON.stringify(skeleton(document)) !== shape) continue;
      const context = contexts.get(span.start);
      const nodes =
        context === undefined
          ? legacyInlines(document)
          : legacyParseInlines(
              candidate,
              context.separate
                ? [{ ...context.span, lineEndingEnd: context.span.end }]
                : clip(segments, context.span),
            );
      if (!straddles(nodes, span)) {
        accepted = candidate;
        break;
      }
    }
    if (accepted === null) {
      problems.push(
        `(g) comment@${span.start}: every placeholder lets a legacy construct cross it`,
      );
    } else {
      body = accepted;
    }
  }
  return { body, problems };
}

function legacyHiddenSpans(document: LegacyDocumentNode, offset: number): SourceSpan[] {
  const spans = legacyCodeSpans(document, offset);
  const inlines: LegacyInlineNode[] = [];
  for (const [block] of legacyPaths(document)) {
    if (block.type === 'paragraph' || block.type === 'heading') inlines.push(...block.children);
  }
  for (let node = inlines.pop(); node !== undefined; node = inlines.pop()) {
    if (node.type !== 'link') continue;
    const tail = node.children.at(-1)?.span.end ?? node.span.start + 1;
    spans.push(shift({ start: tail, end: node.span.end }, offset));
    inlines.push(...node.children);
  }
  return spans;
}

function legacyUnitSpans(document: LegacyDocumentNode, offset: number): SourceSpan[] {
  return legacyPaths(document)
    .filter(([block]) => block.type === 'paragraph' || block.type === 'heading')
    .map(([block]) => shift(block.span, offset));
}

export function commentDifferenceProblems(
  comparison: LegacyComparison,
  revealed: readonly WikiLinkOccurrence[],
  comments: CommentSpans,
  revealedDocument: LegacyDocumentNode = comparison.legacyDocument,
): string[] {
  const { bodyStart, legacyDocument } = comparison;
  const all = [...comments.inline, ...comments.blocks].map((span) => shift(span, bodyStart));
  const blocks = comments.blocks.map((span) => shift(span, bodyStart));
  const units = legacyUnitSpans(legacyDocument, bodyStart);
  const hidden = legacyHiddenSpans(legacyDocument, bodyStart);
  const starts = new Set(revealedDocument.children.map((block) => block.span.start + bodyStart));
  const tops = legacyDocument.children.map((block) => block.span.start + bodyStart);
  const end = comparison.content.length;
  const influence = blocks.map((comment) => ({
    start: comment.start,
    end: tops.find((top) => top >= comment.end && starts.has(top)) ?? end,
  }));
  const reread = (span: SourceSpan, from: readonly SourceSpan[]) =>
    units.some((unit) => within(span, unit) && from.some((comment) => overlaps(comment, unit))) ||
    influence.some((region) => within(span, region));
  const old = new Set(comparison.legacy.map(occurrenceKey));
  const next = new Set(revealed.map(occurrenceKey));
  const problems: string[] = [];
  for (const occurrence of revealed) {
    if (old.has(occurrenceKey(occurrence))) continue;
    if (all.some((comment) => overlaps(comment, occurrence.span))) continue;
    if (hidden.some((span) => overlaps(occurrence.span, span)) || reread(occurrence.span, blocks)) {
      continue;
    }
    problems.push(`${occurrence.raw}@${key(occurrence.span)}: new occurrence not explained by Q-1`);
  }
  for (const occurrence of comparison.legacy) {
    if (next.has(occurrenceKey(occurrence))) continue;
    if (all.some((comment) => overlaps(comment, occurrence.span)) || reread(occurrence.span, all)) {
      continue;
    }
    problems.push(
      `${occurrence.raw}@${key(occurrence.span)}: disappears outside every comment region (Q-1)`,
    );
  }
  return problems;
}
