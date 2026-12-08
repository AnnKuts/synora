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
  'block_quote',
  'thematic_break',
  'code_block',
  'html_block',
  'html_inline',
  'text',
  'softbreak',
  'code',
  'link',
]);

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

// Synora drops the indentation of continuation lines of a paragraph before inline parsing; commonmark.js
// keeps it inside raw inline HTML that spans lines. Both are the same HTML.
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
    case 'html_block':
      return { type: 'html_block', value: node.literal ?? '' };
    case 'html_inline':
      return { type: 'html_inline', value: htmlValue(node.literal ?? '') };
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
  return referenceParser.parse(markdown);
}

export function hasTabLinkDivergence(markdown: string): boolean {
  return (
    markdown.includes('\t') &&
    JSON.stringify(referenceShape(referenceParser.parse(markdown))) !==
      JSON.stringify(referenceShape(specLinkWhitespaceParser.parse(markdown)))
  );
}

export interface AcceptedDifference {
  name: string;
  reason: string;
  applies(markdown: string): boolean;
}

function matches(pattern: RegExp): (markdown: string) => boolean {
  return (markdown) => pattern.test(markdown);
}

export const ACCEPTED_DIFFERENCES: readonly AcceptedDifference[] = [
  {
    name: 'link reference definition',
    reason:
      'outside the supported subset (syntax 3.2); Synora keeps the definition and reference links as text',
    applies: matches(/^ {0,3}\[[^\]]+\]:/m),
  },
  {
    name: 'entity or numeric character reference',
    reason:
      'outside the subset; Synora keeps references as text (D-018), commonmark.js decodes them',
    applies: matches(/&(?:#\d+|#[xX][0-9a-fA-F]+|[A-Za-z][A-Za-z0-9]*);/),
  },
  {
    name: 'URI autolink',
    reason: 'outside the subset; commonmark.js turns <scheme:...> into a link',
    applies: matches(/<[A-Za-z][A-Za-z0-9.+-]{1,31}:[^\s<>]*>/),
  },
  {
    name: 'email autolink',
    reason: 'outside the subset; commonmark.js turns <user@host> into a link',
    applies: matches(/<[^\s<>@]+@[^\s<>]+>/),
  },
  {
    name: 'NUL character',
    reason:
      'CommonMark 0.31.2 (section 2.3) replaces U+0000 with U+FFFD and commonmark.js does so; Synora keeps U+0000 as text',
    applies: matches(/\0/),
  },
  {
    name: 'final lone CR',
    reason:
      'commonmark.js quirk (D-017): it strips only a final LF and starts an extra empty line after a final CR',
    applies: matches(/\r$/),
  },
  {
    name: 'tab around a link destination',
    reason:
      'D-017: the spec allows tabs around a link destination, commonmark.js only spaces; Synora follows the spec',
    applies: hasTabLinkDivergence,
  },
  {
    name: 'self-closing pre, script, style or textarea tag',
    reason:
      'D-033: spec 0.31.2 HTML block condition 7 excludes open tags named pre, script, style and textarea, and condition 1 needs a space, tab, ">" or line end after the name, so a line "<pre/>" is no HTML block; commonmark.js 0.31.2 starts one. Synora follows the spec',
    applies: matches(/<(?:pre|script|style|textarea)\/>/i),
  },
  {
    name: 'construct outside the supported subset',
    reason:
      'syntax 3.2 and D-018: emphasis, images and hard breaks are text in Synora (block quotes, callouts, thematic breaks and setext headings are parsed since extension x1, D-031; HTML blocks and raw inline HTML since x2, D-033)',
    applies: (markdown) => !usesOnlySupportedTypes(referenceDocument(markdown)),
  },
];

export const ACCEPTED_WIKI_LINK_DIFFERENCES: readonly AcceptedDifference[] = [
  {
    name: 'backslash escape of a wiki-link delimiter',
    reason:
      'commonmark.js does not record which characters were escaped, so its text cannot tell \\[ from [; escapes inside wiki links are covered by the D-021 example tests',
    applies: matches(/\\[[\]|#]/),
  },
];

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

function wikiLinksInRun(run: string): ReferenceWikiLink[] {
  const links: ReferenceWikiLink[] = [];
  let openedAt = -1;
  for (let index = 0; index < run.length - 1; index++) {
    if (run.startsWith('[[', index)) {
      openedAt = index;
      index += 1;
    } else if (openedAt !== -1 && run.startsWith(']]', index)) {
      const [reference, label] = splitFirst(run.slice(openedAt + 2, index), '|');
      const [target, heading] = splitFirst(reference, '#');
      if (target !== '' && !/[[\]]/.test(`${target}${heading ?? ''}${label ?? ''}`)) {
        links.push({ target, heading, label });
      }
      openedAt = -1;
      index += 1;
    }
  }
  return links;
}

export function referenceWikiLinks(markdown: string): ReferenceWikiLink[] {
  const runs: string[] = [];
  collectTextRuns(referenceDocument(markdown), runs);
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
    case 'blockQuote':
    case 'callout':
      return { type: 'block_quote', children: node.children.map(blockShape) };
    case 'thematicBreak':
      return { type: 'thematic_break', children: [] };
    case 'codeBlock':
      return { type: 'code_block', fenced: node.fenced, value: node.value };
    case 'htmlBlock':
      return { type: 'html_block', value: node.value };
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
