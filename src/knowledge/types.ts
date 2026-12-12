import type { SourceSpan } from '../markdown/ast.js';

export type MetadataField = 'title' | 'aliases' | 'tags';

export type Diagnostic =
  | { kind: 'yaml-syntax-error'; message: string; span: SourceSpan }
  | { kind: 'unterminated-frontmatter'; message: string; span: SourceSpan }
  | { kind: 'metadata-not-a-mapping'; message: string; span: SourceSpan }
  | { kind: 'invalid-field-type'; message: string; span: SourceSpan; field: MetadataField }
  | { kind: 'invalid-note-id'; message: string; span: SourceSpan };

export interface WikiLinkOccurrence {
  source: string;
  raw: string;
  target: string;
  heading: string | null;
  label: string | null;
  span: SourceSpan;
}

export interface KnowledgeNote {
  relativePath: string;
  fileName: string;
  title: string;
  aliases: string[];
  tags: string[];
  wikiLinks: WikiLinkOccurrence[];
  diagnostics: Diagnostic[];
}
