import { expect } from 'vitest';
import type {
  BlockNode,
  DocumentNode,
  InlineNode,
  ListItemNode,
  SourceSpan,
  TableCellNode,
  TableRowNode,
} from '../../../src/markdown/ast.js';

export type SpanNode =
  DocumentNode | BlockNode | ListItemNode | TableRowNode | TableCellNode | InlineNode;

interface Visit {
  node: SpanNode;
  parent: SourceSpan;
  insideLink: boolean;
  insideCell?: boolean;
}

const LINE_ENDINGS = ['\n', '\r\n', '\r'];
const HARD_BREAK = /^(?: {2,}|\\)(?:\r\n|\n|\r)$/;
const TASK_MARKER = /^\[[ xX]\]$/;
const SPACE_OR_TAB = /^[ \t]|[ \t]$/;
const AFTER_TASK_MARKER = /^[ \t]+(?:(?:\r\n|\n|\r)[ \t>]*)?$/;
const LINE_ENDING = /[\r\n]/;
const FIRST_WORD = /^[^ \t]+/;

function label(node: SpanNode): string {
  return `${node.type}@${node.span.start}-${node.span.end}`;
}

function inside(span: SourceSpan, parent: SourceSpan): boolean {
  return span.start >= parent.start && span.end <= parent.end && span.start <= span.end;
}

function overlaps(a: SourceSpan, b: SourceSpan): boolean {
  return a.start < b.end && b.start < a.end;
}

function wrapped(slice: string, open: string, close: string): boolean {
  return (
    slice.length >= open.length + close.length && slice.startsWith(open) && slice.endsWith(close)
  );
}

function orderedChildren(node: SpanNode): SpanNode[] {
  switch (node.type) {
    case 'table':
      return [node.header, ...node.rows];
    case 'tableRow':
      return node.cells;
    case 'document':
    case 'paragraph':
    case 'heading':
    case 'list':
    case 'listItem':
    case 'blockQuote':
    case 'callout':
    case 'tableCell':
    case 'link':
    case 'image':
    case 'emphasis':
    case 'strong':
    case 'strikethrough':
    case 'highlight':
    case 'wikiLink':
      return node.children;
    case 'thematicBreak':
    case 'codeBlock':
    case 'htmlBlock':
    case 'commentBlock':
    case 'text':
    case 'softBreak':
    case 'hardBreak':
    case 'inlineCode':
    case 'escape':
    case 'htmlInline':
    case 'comment':
      return [];
    default: {
      const unexpected: never = node;
      throw new Error(`Unhandled Markdown node: ${JSON.stringify(unexpected)}`);
    }
  }
}

function sideSpans(node: SpanNode): [string, SourceSpan][] {
  switch (node.type) {
    case 'listItem':
      return node.task === undefined || node.task === null ? [] : [['task', node.task.span]];
    case 'callout':
      return node.titleSpan === undefined || node.titleSpan === null
        ? []
        : [['titleSpan', node.titleSpan]];
    case 'table':
      return [['delimiterSpan', node.delimiterSpan]];
    default:
      return [];
  }
}

function codeValue(slice: string, insideCell: boolean): string {
  const inner = slice.replace(/^(`+)([\s\S]*)\1$/, '$2');
  const stripped = /^ [\s\S]* $/.test(inner) && /[^ ]/.test(inner) ? inner.slice(1, -1) : inner;
  return insideCell ? stripped.replace(/\\\|/g, '|') : stripped;
}

function leafViolation(source: string, node: SpanNode, insideCell = false): string | null {
  const slice = source.slice(node.span.start, node.span.end);
  switch (node.type) {
    case 'text':
      if (slice !== node.value) return 'value differs from its source slice';
      return /[\r\n]/.test(node.value) ? 'text contains a line ending' : null;
    case 'escape':
      return slice === `\\${node.value}` ? null : 'does not cover "\\" and its character';
    case 'softBreak':
      return LINE_ENDINGS.includes(slice) ? null : 'does not cover exactly one line ending';
    case 'hardBreak':
      return HARD_BREAK.test(slice) ? null : 'does not cover spaces or "\\" plus a line ending';
    case 'inlineCode':
      if (!wrapped(slice, '`', '`')) return 'is not delimited by backticks';
      return LINE_ENDING.test(slice) || node.value === codeValue(slice, insideCell)
        ? null
        : insideCell
          ? 'value differs from its slice with "\\|" decoded (GFM table cell)'
          : 'value differs from its slice';
    case 'link':
      return wrapped(slice, '[', ')') ? null : 'is not "[…)"';
    case 'image':
      return wrapped(slice, '![', ')') ? null : 'is not "![…)"';
    case 'htmlInline':
      return wrapped(slice, '<', '>') ? null : 'is not "<…>"';
    case 'emphasis':
      return wrapped(slice, '*', '*') || wrapped(slice, '_', '_') ? null : 'lacks its delimiters';
    case 'strong':
      return wrapped(slice, '**', '**') || wrapped(slice, '__', '__')
        ? null
        : 'lacks its delimiters';
    case 'strikethrough':
      return wrapped(slice, '~~', '~~') ? null : 'lacks its delimiters';
    case 'highlight':
      return wrapped(slice, '==', '==') ? null : 'lacks its delimiters';
    case 'wikiLink':
      return wrapped(slice, '[[', ']]') ? null : 'is not "[[…]]"';
    case 'comment':
    case 'commentBlock':
      if (!wrapped(slice, '%%', '%%')) return 'is not "%%…%%"';
      return slice.slice(2, -2) === node.value ? null : 'value differs from the slice between %%';
    case 'tableCell':
      return SPACE_OR_TAB.test(slice) ? 'cell content is not trimmed' : null;
    default:
      return null;
  }
}

function zeroLengthViolation(source: string, node: SpanNode): string | null {
  if (node.span.start !== node.span.end) return null;
  if (node.type === 'document' && source === '') return null;
  if (node.type === 'tableCell') {
    return source[node.span.start - 1] === '|' ? null : 'empty cell not anchored after its "|"';
  }
  return 'zero-length span';
}

function fieldViolations(source: string, node: SpanNode): string[] {
  switch (node.type) {
    case 'list':
      return [
        ...(node.start === undefined ? ['start is undefined'] : []),
        ...(node.tight === undefined ? ['tight is undefined'] : []),
        ...(node.start !== undefined && node.ordered !== (node.start !== null)
          ? ['start must be a number exactly for ordered lists']
          : []),
      ];
    case 'listItem':
      return node.task === undefined ? ['task is undefined'] : [];
    case 'codeBlock': {
      const violations = [
        ...(node.info === undefined ? ['info is undefined'] : []),
        ...(node.language === undefined ? ['language is undefined'] : []),
      ];
      if (node.info === undefined || node.language === undefined) return violations;
      if (!node.fenced && node.info !== null) violations.push('indented code has an info string');
      if (node.fenced && node.info === null) violations.push('fenced code has a null info string');
      if (node.info !== null && SPACE_OR_TAB.test(node.info)) {
        violations.push('info string is not trimmed');
      }
      if (node.language !== (FIRST_WORD.exec(node.info ?? '')?.[0] ?? null)) {
        violations.push('language is not the first word of the info string');
      }
      return violations;
    }
    case 'callout':
      return calloutViolations(source, node);
    case 'table':
      return tableViolations(node);
    case 'tableRow':
      return LINE_ENDING.test(source.slice(node.span.start, node.span.end))
        ? ['row contains a line ending']
        : [];
    case 'tableCell': {
      const slice = source.slice(node.span.start, node.span.end);
      return slice.startsWith('|') || (slice.endsWith('|') && !slice.endsWith('\\|'))
        ? ['cell span includes a splitting "|"']
        : [];
    }
    default:
      return [];
  }
}

function tableViolations(node: SpanNode & { type: 'table' }): string[] {
  const violations: string[] = [];
  if (node.header.span.start !== node.span.start)
    violations.push('header does not start the table');
  if (node.delimiterSpan.start < node.header.span.end) {
    violations.push('delimiterSpan starts before the header ends');
  }
  const first = node.rows[0];
  if (first !== undefined && node.delimiterSpan.end > first.span.start) {
    violations.push('delimiterSpan ends after the first body row starts');
  }
  const last = node.rows.at(-1)?.span.end ?? node.delimiterSpan.end;
  if (last !== node.span.end) violations.push('table span does not end at its last row');
  return violations;
}

function calloutViolations(source: string, node: SpanNode & { type: 'callout' }): string[] {
  const violations = [
    ...(node.title === undefined ? ['title is undefined'] : []),
    ...(node.titleSpan === undefined ? ['titleSpan is undefined'] : []),
  ];
  const title = node.title ?? null;
  const titleSpan = node.titleSpan ?? null;
  if (title === null && titleSpan !== null) violations.push('titleSpan without title');
  if (title !== null && titleSpan !== null) {
    const [first, last] = [title[0], title.at(-1)];
    if (first?.span.start !== titleSpan.start || last?.span.end !== titleSpan.end) {
      violations.push('titleSpan does not cover exactly the title inlines');
    }
    if (LINE_ENDING.test(source.slice(node.span.start, titleSpan.end))) {
      violations.push('title is not on the [!type] line');
    }
  }
  const firstChild = node.children[0];
  if (
    node.title !== undefined &&
    firstChild !== undefined &&
    !LINE_ENDING.test(source.slice(node.span.start, firstChild.span.start))
  ) {
    violations.push('first child starts on the [!type] line');
  }
  return violations;
}

function containmentViolations(node: SpanNode, insideLink: boolean): string[] {
  const violations: string[] = [];
  if (node.type === 'link' && insideLink) violations.push('link inside a link');
  if (node.type === 'wikiLink') {
    let covered = node.span.start + 2;
    for (const child of node.children as SpanNode[]) {
      if (child.type !== 'text' && child.type !== 'escape') {
        violations.push(`wiki link contains ${child.type}`);
      } else if (child.type === 'text' && /[[\]]/.test(child.value)) {
        violations.push('wiki link text contains an unescaped bracket');
      }
      if (child.span.start !== covered) violations.push('wiki link children leave a gap');
      covered = child.span.end;
    }
    if (covered !== node.span.end - 2) violations.push('wiki link children do not reach "]]"');
  }
  if ((node.type === 'comment' || node.type === 'commentBlock') && 'children' in node) {
    violations.push('comment has children');
  }
  return violations;
}

export function spanViolations(source: string, root: SpanNode, parent: SourceSpan): string[] {
  const violations: string[] = [];
  const report = (node: SpanNode, message: string) => violations.push(`${label(node)}: ${message}`);
  if (root.type === 'document' && (root.span.start !== 0 || root.span.end !== source.length)) {
    report(root, 'document does not cover the whole input');
  }
  const pending: Visit[] = [{ node: root, parent, insideLink: false }];
  for (let visit = pending.pop(); visit !== undefined; visit = pending.pop()) {
    const { node } = visit;
    if (!inside(node.span, visit.parent)) report(node, 'outside its parent or reversed');
    for (const message of [
      zeroLengthViolation(source, node),
      leafViolation(source, node, visit.insideCell === true),
      ...fieldViolations(source, node),
      ...containmentViolations(node, visit.insideLink),
    ]) {
      if (message !== null) report(node, message);
    }
    const children = orderedChildren(node);
    let previousEnd = node.span.start;
    for (const child of children) {
      if (child.span.start < previousEnd)
        report(child, 'overlaps or precedes its previous sibling');
      previousEnd = Math.max(previousEnd, child.span.end);
    }
    const sides = sideSpans(node);
    for (const [name, span] of sides) {
      if (!inside(span, node.span)) report(node, `${name} outside the node`);
      if (children.some((child) => overlaps(child.span, span))) {
        report(node, `${name} overlaps a child`);
      }
    }
    if (node.type === 'listItem' && node.task !== undefined && node.task !== null) {
      const marker = source.slice(node.task.span.start, node.task.span.end);
      if (!TASK_MARKER.test(marker)) report(node, 'task span is not "[ ]", "[x]" or "[X]"');
      if (children.some((child) => child.span.start < node.task!.span.end)) {
        report(node, 'a child starts before the task marker ends');
      }
      const first = children[0];
      if (
        first?.type !== 'paragraph' ||
        !AFTER_TASK_MARKER.test(source.slice(node.task.span.end, first.span.start)) ||
        /^[ \t\r\n]/.test(source.slice(first.span.start, first.span.end))
      ) {
        report(node, 'first paragraph does not start at the first content after the task marker');
      }
    }
    const insideLink = visit.insideLink || node.type === 'link';
    if (node.type === 'callout' && node.title !== undefined && node.title !== null) {
      const titleSpan = node.titleSpan ?? null;
      if (titleSpan === null) report(node, 'title without titleSpan');
      let titleEnd = titleSpan?.start ?? node.span.start;
      for (const inline of node.title) {
        if (inline.span.start < titleEnd) report(inline, 'title inline out of order');
        titleEnd = Math.max(titleEnd, inline.span.end);
      }
      for (let index = node.title.length - 1; index >= 0; index--) {
        pending.push({
          node: node.title[index] as InlineNode,
          parent: titleSpan ?? node.span,
          insideLink,
        });
      }
    }
    for (let index = children.length - 1; index >= 0; index--) {
      pending.push({
        node: children[index] as SpanNode,
        parent: node.span,
        insideLink,
        insideCell: visit.insideCell === true || node.type === 'tableCell',
      });
    }
  }
  return violations;
}

export function expectWellFormedSpans(source: string, node: SpanNode, parent: SourceSpan): void {
  expect(spanViolations(source, node, parent)).toEqual([]);
}
