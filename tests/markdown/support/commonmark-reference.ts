import { createRequire } from 'node:module';
import { Parser, type Node } from 'commonmark';
import type { BlockNode, DocumentNode, InlineNode } from '../../../src/markdown/ast.js';

const require = createRequire(import.meta.url);
const encodeUri = require('mdurl/encode') as (uri: string) => string;

export interface Shape {
  type: string;
  level?: number;
  ordered?: boolean;
  fenced?: boolean;
  value?: string;
  destination?: string;
  children?: Shape[];
}

export interface SpecExample {
  number: number;
  section: string;
  markdown: string;
}

const SUPPORTED_REFERENCE_TYPES = new Set([
  'document',
  'paragraph',
  'heading',
  'list',
  'item',
  'code_block',
  'text',
  'softbreak',
  'code',
  'link',
]);

const UNSUPPORTED_SOURCE = [
  /^ {0,3}\[[^\]]+\]:/m,
  /&(?:#\d+|#[xX][0-9a-fA-F]+|[A-Za-z][A-Za-z0-9]*);/,
  /<[A-Za-z][A-Za-z0-9.+-]{1,31}:[^\s<>]*>/,
  /<[^\s<>@]+@[^\s<>]+>/,
  /\0/,
];

const REFERENCE_QUIRKS = [/\r$/];
const SPEC_LINK_WHITESPACE = /^[ \t]*(?:\n[ \t]*)?/;

interface InlineParserInternals {
  inlineParser: { spnl: (this: { match(pattern: RegExp): string | null }) => boolean };
}

const referenceParser = new Parser();
const specLinkWhitespaceParser = new Parser();
(specLinkWhitespaceParser as unknown as InlineParserInternals).inlineParser.spnl = function () {
  this.match(SPEC_LINK_WHITESPACE);
  return true;
};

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
        children: referenceChildren(node),
      };
    case 'code_block':
      return { type: 'code_block', fenced: node.info !== null, value: node.literal ?? '' };
    case 'text':
    case 'code':
      return { type: node.type, value: node.literal ?? '' };
    case 'link':
      return {
        type: 'link',
        destination: node.destination ?? '',
        children: referenceChildren(node),
      };
    case 'softbreak':
      return { type: 'softbreak' };
    default:
      return { type: node.type, children: referenceChildren(node) };
  }
}

function usesOnlySupportedTypes(node: Node, markdown: string): boolean {
  if (!SUPPORTED_REFERENCE_TYPES.has(node.type)) {
    return false;
  }
  if (node.type === 'heading') {
    const [[startLine], [endLine]] = node.sourcepos;
    const sourceLine = markdown.split(/\r\n|\n|\r/)[startLine - 1] ?? '';
    if (startLine !== endLine || !/^ {0,3}#{1,6}(?:[ \t]|$)/.test(sourceLine)) {
      return false;
    }
  }
  for (let child = node.firstChild; child !== null; child = child.next) {
    if (!usesOnlySupportedTypes(child, markdown)) {
      return false;
    }
  }
  return true;
}

export function referenceDocument(markdown: string): Node {
  return referenceParser.parse(markdown);
}

export function hasTabLinkDivergence(markdown: string): boolean {
  return (
    markdown.includes('\t') &&
    JSON.stringify(referenceShape(referenceParser.parse(markdown))) !==
      JSON.stringify(referenceShape(specLinkWhitespaceParser.parse(markdown)))
  );
}

export function isInSupportedSubset(markdown: string): boolean {
  return (
    !UNSUPPORTED_SOURCE.some((pattern) => pattern.test(markdown)) &&
    !REFERENCE_QUIRKS.some((pattern) => pattern.test(markdown)) &&
    !hasTabLinkDivergence(markdown) &&
    usesOnlySupportedTypes(referenceDocument(markdown), markdown)
  );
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
        case 'link':
          return {
            type: 'link',
            destination: encodeUri(node.destination),
            children: inlineShapes(node.children),
          };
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
      return { type: 'list', ordered: node.ordered, children: node.children.map(blockShape) };
    case 'listItem':
      return { type: 'item', children: node.children.map(blockShape) };
    case 'codeBlock':
      return { type: 'code_block', fenced: node.fenced, value: node.value };
  }
}

export function shapeOf(document: DocumentNode): Shape {
  return { type: 'document', children: document.children.map(blockShape) };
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
