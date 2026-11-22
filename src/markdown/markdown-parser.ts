import type { DocumentNode } from './ast.js';
import { BlockParser } from './block-parser.js';

export function parseMarkdown(text: string): DocumentNode {
  return new BlockParser(text).parse();
}
