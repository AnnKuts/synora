import { createRequire } from 'node:module';
import { Node, Parser } from 'commonmark';
import type { BlockNode, DocumentNode, InlineNode } from '../../../src/markdown/ast.js';
import { BLOCK_ACCEPTED_DIFFERENCES, BLOCK_ADDED_REFERENCE_TYPES } from './differential-block.js';
import { type AcceptedDifference, BASE_REFERENCE_TYPES } from './differential-config.js';
import {
  INLINE_ACCEPTED_WIKI_LINK_DIFFERENCES,
  INLINE_ADDED_REFERENCE_TYPES,
  inlineAcceptedDifferences,
} from './differential-inline.js';

export type { AcceptedDifference } from './differential-config.js';

const require = createRequire(import.meta.url);
const encodeUri = require('mdurl/encode') as (uri: string) => string;

export interface Shape {
  type: string;
  level?: number;
  ordered?: boolean;
  start?: number | null;
  tight?: boolean;
  fenced?: boolean;
  info?: string | null;
  value?: string;
  destination?: string;
  title?: string | null;
  children?: Shape[];
}

export interface SpecExample {
  number: number;
  section: string;
  markdown: string;
}

const SUPPORTED_REFERENCE_TYPES = new Set([
  ...BASE_REFERENCE_TYPES,
  ...BLOCK_ADDED_REFERENCE_TYPES,
  ...INLINE_ADDED_REFERENCE_TYPES,
]);

const SPEC_LINK_WHITESPACE = /^[ \t]*(?:\n[ \t]*)?/;

interface InlineParserInternals {
  inlineParser: { spnl: (this: { match(pattern: RegExp): string | null }) => boolean };
}

const REFERENCE_CALLOUT_MARKER = /^[ \t]*\[![^\]\s]+\][+-]?(?=[ \t\n]|$)/;

interface CalloutParts {
  _string_content: string | null;
  _calloutTitle?: Node;
  _calloutBodyEmpty?: boolean;
  _isCalloutTitle?: boolean;
}

function parts(node: Node): CalloutParts {
  return node as unknown as CalloutParts;
}

function startsCallout(block: Node): boolean {
  const quote = block.parent;
  return (
    block.type === 'paragraph' &&
    quote?.type === 'block_quote' &&
    block.prev === null &&
    block.sourcepos[0][0] === quote.sourcepos[0][0]
  );
}

function parseCalloutTitlesSeparately(parser: Parser): void {
  const inline = (parser as unknown as { inlineParser: { parse(block: Node): void } }).inlineParser;
  const parse = inline.parse.bind(inline);
  inline.parse = (block: Node) => {
    const raw = parts(block)._string_content ?? '';
    const lineEnd = raw.indexOf('\n');
    const firstLine = lineEnd === -1 ? raw : raw.slice(0, lineEnd);
    const marker = startsCallout(block) ? REFERENCE_CALLOUT_MARKER.exec(firstLine) : null;
    if (marker === null) {
      parse(block);
      return;
    }
    const title = new Node('paragraph', block.sourcepos);
    parts(title)._string_content = firstLine
      .slice(marker[0].length)
      .replace(/^[ \t]+|[ \t]+$/g, '');
    parse(title);
    parts(title)._isCalloutTitle = true;
    const body = lineEnd === -1 ? '' : raw.slice(lineEnd + 1);
    parts(block)._string_content = body;
    parse(block);
    parts(block)._calloutTitle = title;
    parts(block)._calloutBodyEmpty = body.trim() === '';
  };
}

function separateCalloutTitles(document: Node): Node {
  const paragraphs: Node[] = [];
  const walker = document.walker();
  for (let event = walker.next(); event !== null; event = walker.next()) {
    if (event.entering && parts(event.node)._calloutTitle !== undefined) {
      paragraphs.push(event.node);
    }
  }
  for (const paragraph of paragraphs) {
    paragraph.insertBefore(parts(paragraph)._calloutTitle as Node);
    if (parts(paragraph)._calloutBodyEmpty === true) paragraph.unlink();
  }
  return document;
}

const referenceParser = new Parser();
parseCalloutTitlesSeparately(referenceParser);
const specLinkWhitespaceParser = new Parser();
parseCalloutTitlesSeparately(specLinkWhitespaceParser);
(specLinkWhitespaceParser as unknown as InlineParserInternals).inlineParser.spnl = function () {
  this.match(SPEC_LINK_WHITESPACE);
  return true;
};

function htmlValue(value: string): string {
  return value.replace(/\n[ \t]*/g, '\n');
}

function mergeText(shapes: Shape[]): Shape[] {
  const merged: Shape[] = [];
  for (const shape of shapes) {
    if (shape.type === 'text' && shape.value === '') {
      continue;
    }
    const previous = merged.at(-1);
    if (shape.type === 'text' && previous?.type === 'text') {
      previous.value = `${previous.value ?? ''}${shape.value ?? ''}`;
    } else {
      merged.push(shape);
    }
  }
  return merged;
}

function referenceChildren(node: Node): Shape[] {
  const children: Shape[] = [];
  for (let child = node.firstChild; child !== null; child = child.next) {
    children.push(referenceShape(child));
  }
  return mergeText(children);
}

function referenceShape(node: Node): Shape {
  switch (node.type) {
    case 'heading':
      return { type: 'heading', level: node.level, children: referenceChildren(node) };
    case 'list':
      return {
        type: 'list',
        ordered: node.listType === 'ordered',
        start: node.listStart,
        tight: node.listTight,
        children: referenceChildren(node),
      };
    case 'code_block':
      return {
        type: 'code_block',
        fenced: node.info !== null,
        info: node.info,
        value: node.literal ?? '',
      };
    case 'text':
    case 'code':
      return { type: node.type, value: node.literal ?? '' };
    case 'link':
    case 'image':
      return {
        type: node.type,
        destination: node.destination ?? '',
        title: node.title ?? '',
        children: referenceChildren(node),
      };
    case 'softbreak':
      return { type: 'softbreak' };
    case 'linebreak':
      return { type: 'linebreak' };
    case 'html_block':
      return { type: 'html_block', value: node.literal ?? '' };
    case 'html_inline':
      return { type: 'html_inline', value: htmlValue(node.literal ?? '') };
    case 'block_quote': {
      const first = node.firstChild;
      if (first === null || parts(first)._isCalloutTitle !== true) {
        return { type: 'block_quote', children: referenceChildren(node) };
      }
      const rest: Shape[] = [];
      for (let child = first.next; child !== null; child = child.next) {
        rest.push(referenceShape(child));
      }
      return {
        type: 'callout',
        children: [{ type: 'callout_title', children: referenceChildren(first) }, ...rest],
      };
    }
    default:
      return { type: node.type, children: referenceChildren(node) };
  }
}

function usesOnlySupportedTypes(node: Node): boolean {
  if (!SUPPORTED_REFERENCE_TYPES.has(node.type)) {
    return false;
  }
  for (let child = node.firstChild; child !== null; child = child.next) {
    if (!usesOnlySupportedTypes(child)) {
      return false;
    }
  }
  return true;
}

export function referenceDocument(markdown: string): Node {
  return separateCalloutTitles(referenceParser.parse(markdown));
}

export function hasTabLinkDivergence(markdown: string): boolean {
  return (
    markdown.includes('\t') &&
    JSON.stringify(referenceShape(referenceDocument(markdown))) !==
      JSON.stringify(
        referenceShape(separateCalloutTitles(specLinkWhitespaceParser.parse(markdown))),
      )
  );
}

export const ACCEPTED_DIFFERENCES: readonly AcceptedDifference[] = [
  ...BLOCK_ACCEPTED_DIFFERENCES,
  ...inlineAcceptedDifferences(hasTabLinkDivergence),
  {
    name: 'construct outside the supported subset',
    reason:
      'syntax 3.2: emphasis, images and hard breaks are text in synora (block quotes, callouts, thematic breaks and setext headings are parsed since EXT-01; HTML blocks and raw inline HTML since EXT-02)',
    applies: (markdown) => !usesOnlySupportedTypes(referenceDocument(markdown)),
  },
];

export const ACCEPTED_WIKI_LINK_DIFFERENCES: readonly AcceptedDifference[] =
  INLINE_ACCEPTED_WIKI_LINK_DIFFERENCES;

export function acceptedDifference(
  markdown: string,
  differences: readonly AcceptedDifference[] = ACCEPTED_DIFFERENCES,
): string | null {
  return differences.find((difference) => difference.applies(markdown))?.name ?? null;
}

export function isInSupportedSubset(markdown: string): boolean {
  return acceptedDifference(markdown) === null;
}

export interface ReferenceWikiLink {
  target: string;
  heading: string | null;
  label: string | null;
}

function collectTextRuns(node: Node, runs: string[]): void {
  let run: string | null = null;
  for (let child = node.firstChild; child !== null; child = child.next) {
    if (child.type === 'text') {
      run = (run ?? '') + (child.literal ?? '');
      continue;
    }
    if (run !== null) {
      runs.push(run);
      run = null;
    }
    if (child.type !== 'code' && child.type !== 'code_block') {
      collectTextRuns(child, runs);
    }
  }
  if (run !== null) {
    runs.push(run);
  }
}

function splitFirst(value: string, separator: string): [string, string | null] {
  const index = value.indexOf(separator);
  return index === -1 ? [value, null] : [value.slice(0, index), value.slice(index + 1)];
}

const EMPHASIS_MASKS: Readonly<Record<string, string>> = { '*': '\uE000', _: '\uE001' };
const MASKED = /[\uE000\uE001]/;
const UNMASK: Readonly<Record<string, string>> = { '\uE000': '*', '\uE001': '_' };

function wikiLinkParts(content: string): ReferenceWikiLink | null {
  const [reference, label] = splitFirst(content, '|');
  const [target, heading] = splitFirst(reference, '#');
  return target !== '' && !/[[\]]/.test(`${target}${heading ?? ''}${label ?? ''}`)
    ? { target, heading, label }
    : null;
}

export function wikiLinkRanges(text: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  let openedAt = -1;
  for (let index = 0; index < text.length - 1; index++) {
    if (text[index] === '\n' || text[index] === '\r') {
      openedAt = -1;
    } else if (text.startsWith('[[', index)) {
      openedAt = index;
      index += 1;
    } else if (openedAt !== -1 && text.startsWith(']]', index)) {
      if (wikiLinkParts(text.slice(openedAt + 2, index)) !== null) {
        ranges.push([openedAt, index + 2]);
      }
      openedAt = -1;
      index += 1;
    }
  }
  return ranges;
}

export function maskWikiLinkEmphasis(markdown: string): string {
  if (MASKED.test(markdown)) {
    throw new Error('the PP1 reference mask characters U+E000/U+E001 occur in the input');
  }
  const characters = markdown.split('');
  for (const [start, end] of wikiLinkRanges(markdown)) {
    for (let index = start + 2; index < end - 2; index++) {
      const mask = EMPHASIS_MASKS[characters[index] as string];
      if (mask !== undefined && markdown[index - 1] !== '\\') characters[index] = mask;
    }
  }
  return characters.join('');
}

function unmask(value: string | null): string | null {
  return value === null ? null : value.replace(/[\uE000\uE001]/g, (mask) => UNMASK[mask] as string);
}

function wikiLinksInRun(run: string): ReferenceWikiLink[] {
  return wikiLinkRanges(run).map(([start, end]) => {
    const { target, heading, label } = wikiLinkParts(
      run.slice(start + 2, end - 2),
    ) as ReferenceWikiLink;
    return { target: unmask(target) as string, heading: unmask(heading), label: unmask(label) };
  });
}

export function referenceWikiLinks(markdown: string): ReferenceWikiLink[] {
  const runs: string[] = [];
  collectTextRuns(referenceDocument(maskWikiLinkEmphasis(markdown)), runs);
  return runs.flatMap(wikiLinksInRun);
}

export function referenceShapeOf(markdown: string): Shape {
  return referenceShape(referenceDocument(markdown));
}

function inlineShapes(nodes: readonly InlineNode[]): Shape[] {
  return mergeText(
    nodes.map((node): Shape => {
      switch (node.type) {
        case 'text':
        case 'escape':
          return { type: 'text', value: node.value };
        case 'softBreak':
          return { type: 'softbreak' };
        case 'inlineCode':
          return { type: 'code', value: node.value };
        case 'htmlInline':
          return { type: 'html_inline', value: htmlValue(node.value) };
        case 'link':
        case 'image':
          return {
            type: node.type,
            destination: encodeUri(node.destination),
            ...(node.title === undefined ? {} : { title: node.title ?? '' }),
            children: inlineShapes(node.children),
          };
        case 'hardBreak':
          return { type: 'linebreak' };
        case 'emphasis':
          return { type: 'emph', children: inlineShapes(node.children) };
        case 'strong':
        case 'strikethrough':
        case 'highlight':
          return { type: node.type, children: inlineShapes(node.children) };
        case 'wikiLink':
          return {
            type: 'text',
            value: `[[${node.children.map((child) => child.value).join('')}]]`,
          };
        case 'comment':
          return { type: 'comment', value: node.value };
        default: {
          const unexpected: never = node;
          throw new Error(`Unhandled inline node: ${JSON.stringify(unexpected)}`);
        }
      }
    }),
  );
}

function blockShape(node: BlockNode): Shape {
  switch (node.type) {
    case 'paragraph':
      return { type: 'paragraph', children: inlineShapes(node.children) };
    case 'heading':
      return { type: 'heading', level: node.level, children: inlineShapes(node.children) };
    case 'list':
      return {
        type: 'list',
        ordered: node.ordered,
        ...(node.start === undefined ? {} : { start: node.start }),
        ...(node.tight === undefined ? {} : { tight: node.tight }),
        children: node.children.map((item) => ({
          type: 'item',
          children: item.children.map(blockShape),
        })),
      };
    case 'blockQuote':
      return { type: 'block_quote', children: node.children.map(blockShape) };
    case 'callout':
      return {
        type: 'callout',
        children: [
          ...(node.title === undefined
            ? []
            : [{ type: 'callout_title', children: inlineShapes(node.title ?? []) }]),
          ...node.children.map(blockShape),
        ],
      };
    case 'thematicBreak':
      return { type: 'thematic_break', children: [] };
    case 'codeBlock':
      return {
        type: 'code_block',
        fenced: node.fenced,
        ...(node.info === undefined ? {} : { info: node.info }),
        value: node.value,
      };
    case 'htmlBlock':
      return { type: 'html_block', value: node.value };
    case 'table':
      return {
        type: 'table',
        children: [node.header, ...node.rows].map((row) => ({
          type: 'table_row',
          children: row.cells.map((cell) => ({
            type: 'table_cell',
            children: inlineShapes(cell.children),
          })),
        })),
      };
    case 'commentBlock':
      return { type: 'comment_block', value: node.value };
    default: {
      const unexpected: never = node;
      throw new Error(`Unhandled block node: ${JSON.stringify(unexpected)}`);
    }
  }
}

export function shapeOf(document: DocumentNode): Shape {
  return { type: 'document', children: document.children.map(blockShape) };
}

export function allSpecExamples(): SpecExample[] {
  const spec = require('commonmark-spec') as { tests: Array<SpecExample & { html: string }> };
  return spec.tests.map(({ number, section, markdown }) => ({
    number,
    section,
    markdown: markdown.replace(/→/g, '\t'),
  }));
}

export function specExamples(sections: ReadonlySet<string>): SpecExample[] {
  const spec = require('commonmark-spec') as { tests: Array<SpecExample & { html: string }> };
  return spec.tests
    .filter((example) => sections.has(example.section))
    .map(({ number, section, markdown }) => ({
      number,
      section,
      markdown: markdown.replace(/→/g, '\t'),
    }));
}
