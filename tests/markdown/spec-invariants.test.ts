import { describe, expect, it } from 'vitest';
import { parseNote } from '../../src/knowledge/knowledge-parser.js';
import type { BlockNode, InlineNode, SourceSpan } from '../../src/markdown/ast.js';
import { parseMarkdown } from '../../src/markdown/markdown-parser.js';
import { allSpecExamples } from './support/commonmark-reference.js';
import { expectWellFormedSpans } from './support/spans.js';

const LINE_ENDINGS = { LF: '\n', CRLF: '\r\n', CR: '\r' } as const;

interface Walk {
  linkInsideLink: boolean;
  nonItemInList: boolean;
  code: SourceSpan[];
}

function walk(blocks: readonly BlockNode[]): Walk {
  const result: Walk = { linkInsideLink: false, nonItemInList: false, code: [] };
  const inlines = (nodes: readonly InlineNode[], insideLink: boolean): void => {
    const pending = nodes.map((node) => ({ node, insideLink }));
    for (let item = pending.pop(); item !== undefined; item = pending.pop()) {
      const { node } = item;
      switch (node.type) {
        case 'inlineCode':
        case 'htmlInline':
        case 'comment':
          result.code.push(node.span);
          break;
        case 'link':
          if (item.insideLink) result.linkInsideLink = true;
          pending.push(...node.children.map((child) => ({ node: child, insideLink: true })));
          break;
        case 'image':
        case 'emphasis':
        case 'strong':
        case 'strikethrough':
        case 'highlight':
        case 'wikiLink':
          pending.push(
            ...node.children.map((child) => ({ node: child, insideLink: item.insideLink })),
          );
          break;
        case 'text':
        case 'escape':
        case 'softBreak':
        case 'hardBreak':
          break;
        default: {
          const unexpected: never = node;
          throw new Error(`Unhandled inline node: ${JSON.stringify(unexpected)}`);
        }
      }
    }
  };
  const pending = [...blocks];
  for (let block = pending.pop(); block !== undefined; block = pending.pop()) {
    switch (block.type) {
      case 'paragraph':
      case 'heading':
        inlines(block.children, false);
        break;
      case 'list':
        if (block.children.some((child) => child.type !== 'listItem')) result.nonItemInList = true;
        pending.push(...block.children.flatMap((item) => item.children));
        break;
      case 'blockQuote':
        pending.push(...block.children);
        break;
      case 'callout':
        inlines(block.title ?? [], false);
        pending.push(...block.children);
        break;
      case 'table':
        for (const row of [block.header, ...block.rows]) {
          for (const cell of row.cells) inlines(cell.children, false);
        }
        break;
      case 'thematicBreak':
        break;
      case 'codeBlock':
      case 'htmlBlock':
      case 'commentBlock':
        result.code.push(block.span);
        break;
      default: {
        const unexpected: never = block;
        throw new Error(`Unhandled block node: ${JSON.stringify(unexpected)}`);
      }
    }
  }
  return result;
}

const examples = allSpecExamples();

describe('Markdown Parser and wiki-link collector — invariants on all CommonMark 0.31.2 spec examples', () => {
  it('reads all 652 spec examples', () => {
    expect(examples).toHaveLength(652);
  });

  it.each(Object.entries(LINE_ENDINGS))(
    'with %s line endings: well-formed spans, no link inside a link, only items in lists, wiki links outside code, HTML and comments and equal to their source text',
    (_name, ending) => {
      const failures: string[] = [];
      for (const example of examples) {
        const source = example.markdown.replace(/\n/g, ending);
        try {
          const document = parseMarkdown(source);
          expectWellFormedSpans(source, document, document.span);
          const { linkInsideLink, nonItemInList, code } = walk(document.children);
          if (linkInsideLink) failures.push(`#${example.number}: link inside a link`);
          if (nonItemInList) failures.push(`#${example.number}: list child that is not an item`);
          const links = parseNote({
            fileName: 'E.md',
            relativePath: 'E.md',
            content: source,
          }).wikiLinks;
          for (const link of links) {
            if (source.slice(link.span.start, link.span.end) !== link.raw) {
              failures.push(
                `#${example.number}: raw ${JSON.stringify(link.raw)} differs from its span`,
              );
            }
            if (code.some((span) => link.span.start < span.end && span.start < link.span.end)) {
              failures.push(
                `#${example.number}: wiki link ${link.raw} inside code, HTML or a comment`,
              );
            }
          }
        } catch (error) {
          failures.push(`#${example.number}: ${(error as Error).message.split('\n')[0] ?? ''}`);
        }
      }
      expect(failures).toEqual([]);
    },
  );
});
