import { type Document, parseDocument } from 'yaml';
import type { SourceSpan } from '../markdown/ast.js';
import type { Diagnostic, MetadataField } from './types.js';

export interface Metadata {
  title?: string;
  aliases?: string[];
  tags?: string[];
}

export interface Frontmatter {
  metadata: Metadata;
  bodyStart: number;
  diagnostics: Diagnostic[];
}

const DELIMITER_LINE = /^---[ \t]*(\r\n|\n|\r)/;
const CLOSING_DELIMITER = /^---[ \t]*$/;
const LINE = /([^\r\n]*)(\r\n|\n|\r|$)/y;

interface Block {
  yamlStart: number;
  yamlEnd: number;
  bodyStart: number;
}

function findBlock(content: string): Block | 'unterminated' | null {
  const opening = DELIMITER_LINE.exec(content);
  if (opening === null) {
    return null;
  }
  const yamlStart = opening[0].length;
  LINE.lastIndex = yamlStart;
  while (LINE.lastIndex < content.length) {
    const lineStart = LINE.lastIndex;
    const line = LINE.exec(content) as RegExpExecArray;
    if (CLOSING_DELIMITER.test(line[1] as string)) {
      return { yamlStart, yamlEnd: lineStart, bodyStart: LINE.lastIndex };
    }
  }
  return 'unterminated';
}

function stringList(value: unknown): string[] | undefined {
  return Array.isArray(value) && value.every((item) => typeof item === 'string')
    ? value
    : undefined;
}

function valueSpan(document: Document, field: MetadataField, yamlStart: number): SourceSpan {
  const range = (document.get(field, true) as { range?: [number, number, number] } | undefined)
    ?.range;
  return range === undefined
    ? { start: yamlStart, end: yamlStart }
    : { start: yamlStart + range[0], end: yamlStart + range[1] };
}

function readFields(
  value: Record<string, unknown>,
  document: Document,
  yamlStart: number,
  diagnostics: Diagnostic[],
): Metadata {
  const metadata: Metadata = {};
  const reject = (field: MetadataField, expected: string): void => {
    const span = valueSpan(document, field, yamlStart);
    diagnostics.push({
      kind: 'invalid-field-type',
      field,
      message: `"${field}" must be ${expected}`,
      span,
    });
  };
  if (Object.hasOwn(value, 'title')) {
    if (typeof value.title === 'string') metadata.title = value.title;
    else reject('title', 'a string');
  }
  for (const field of ['aliases', 'tags'] as const) {
    if (Object.hasOwn(value, field)) {
      const list = stringList(value[field]);
      if (list === undefined) reject(field, 'a list of strings');
      else metadata[field] = list;
    }
  }
  return metadata;
}

function readYaml(content: string, block: Block, diagnostics: Diagnostic[]): Metadata {
  const span = { start: block.yamlStart, end: block.yamlEnd };
  const yaml = content.slice(block.yamlStart, block.yamlEnd).replace(/\r(?!\n)/g, '\n');
  const document = parseDocument(yaml, {
    version: '1.2',
    uniqueKeys: true,
    prettyErrors: false,
  });
  const syntaxError = document.errors[0];
  if (syntaxError !== undefined) {
    diagnostics.push({
      kind: 'yaml-syntax-error',
      message: syntaxError.message,
      span: {
        start: Math.min(block.yamlStart + syntaxError.pos[0], block.yamlEnd),
        end: Math.min(block.yamlStart + syntaxError.pos[1], block.yamlEnd),
      },
    });
    return {};
  }
  let value: unknown;
  try {
    value = document.toJS();
  } catch (error) {
    diagnostics.push({ kind: 'yaml-syntax-error', message: (error as Error).message, span });
    return {};
  }
  if (value === null || value === undefined) {
    return {};
  }
  if (typeof value !== 'object' || Array.isArray(value)) {
    diagnostics.push({
      kind: 'metadata-not-a-mapping',
      message: 'Frontmatter must be a YAML mapping',
      span,
    });
    return {};
  }
  return readFields(value as Record<string, unknown>, document, block.yamlStart, diagnostics);
}

export function readFrontmatter(content: string): Frontmatter {
  const block = findBlock(content);
  if (block === null) {
    return { metadata: {}, bodyStart: 0, diagnostics: [] };
  }
  if (block === 'unterminated') {
    return {
      metadata: {},
      bodyStart: 0,
      diagnostics: [
        {
          kind: 'unterminated-frontmatter',
          message: 'Frontmatter opened with "---" has no closing "---" line',
          span: { start: 0, end: 3 },
        },
      ],
    };
  }
  const diagnostics: Diagnostic[] = [];
  const metadata = readYaml(content, block, diagnostics);
  return { metadata, bodyStart: block.bodyStart, diagnostics };
}
