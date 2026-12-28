// Frozen at edaa358, test-only legacy oracle (D-079); remove in MD-F after preserving its regression cases.
import type { DocumentNode } from './ast.js';
import { BlockParser } from './block-parser.js';

export function parseMarkdown(text: string): DocumentNode {
  return new BlockParser(text).parse();
}
