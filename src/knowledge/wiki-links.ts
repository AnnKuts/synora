import type {
  BlockNode,
  DocumentNode,
  InlineNode,
  TableRowNode,
  WikiLinkNode,
} from '../markdown/ast.js';
import type { WikiLinkCharacter } from '../markdown/wiki-link-syntax.js';
import type { WikiLinkOccurrence } from './types.js';

interface LinkParts {
  target: string;
  heading: string | null;
  label: string | null;
}

interface InlineGroup {
  type: 'inlineGroup';
  nodes: readonly InlineNode[];
  inTableCell: boolean;
}

interface InlineFrame {
  nodes: readonly InlineNode[];
  index: number;
}

function textOf(characters: readonly WikiLinkCharacter[], from: number, to: number): string {
  let text = '';
  for (let index = from; index < to; index++) {
    text += (characters[index] as WikiLinkCharacter).char;
  }
  return text;
}

function isLabelSeparator(character: WikiLinkCharacter, inTableCell: boolean): boolean {
  return character.char === '|' && (!character.escaped || inTableCell);
}

function splitWikiLink(
  characters: readonly WikiLinkCharacter[],
  from: number,
  to: number,
  inTableCell: boolean,
): LinkParts | null {
  let separator = -1;
  for (let index = from; index < to; index++) {
    if (isLabelSeparator(characters[index] as WikiLinkCharacter, inTableCell)) {
      separator = index;
      break;
    }
  }
  const referenceEnd = separator === -1 ? to : separator;
  let hash = -1;
  for (let index = from; index < referenceEnd; index++) {
    const character = characters[index] as WikiLinkCharacter;
    if (character.char === '#' && !character.escaped) {
      hash = index;
      break;
    }
  }
  const targetEnd = hash === -1 ? referenceEnd : hash;
  if (targetEnd === from) {
    return null;
  }
  return {
    target: textOf(characters, from, targetEnd),
    heading: hash === -1 ? null : textOf(characters, hash + 1, referenceEnd),
    label: separator === -1 ? null : textOf(characters, separator + 1, to),
  };
}

function unreachable(node: never): never {
  throw new Error(`Unhandled Markdown node: ${JSON.stringify(node)}`);
}

function cellGroups(row: TableRowNode): InlineGroup[] {
  return row.cells.map((cell) => ({
    type: 'inlineGroup',
    nodes: cell.children,
    inTableCell: true,
  }));
}

class WikiLinkCollector {
  readonly occurrences: WikiLinkOccurrence[] = [];

  constructor(
    private readonly content: string,
    private readonly bodyStart: number,
    private readonly source: string,
  ) {}

  visitBlocks(blocks: readonly BlockNode[]): void {
    const pending: (BlockNode | InlineGroup)[] = [...blocks].reverse();
    for (let item = pending.pop(); item !== undefined; item = pending.pop()) {
      switch (item.type) {
        case 'inlineGroup':
          this.visitInlines(item.nodes, item.inTableCell);
          break;
        case 'paragraph':
        case 'heading':
          this.visitInlines(item.children, false);
          break;
        case 'list':
          for (let index = item.children.length - 1; index >= 0; index--) {
            const listItem = item.children[index];
            if (listItem !== undefined) {
              for (let child = listItem.children.length - 1; child >= 0; child--) {
                pending.push(listItem.children[child] as BlockNode);
              }
            }
          }
          break;
        case 'blockQuote':
          for (let index = item.children.length - 1; index >= 0; index--) {
            pending.push(item.children[index] as BlockNode);
          }
          break;
        case 'callout':
          for (let index = item.children.length - 1; index >= 0; index--) {
            pending.push(item.children[index] as BlockNode);
          }
          if (item.title !== undefined && item.title !== null) {
            pending.push({ type: 'inlineGroup', nodes: item.title, inTableCell: false });
          }
          break;
        case 'table': {
          const groups = [item.header, ...item.rows].flatMap(cellGroups);
          for (let index = groups.length - 1; index >= 0; index--) {
            pending.push(groups[index] as InlineGroup);
          }
          break;
        }
        case 'codeBlock':
        case 'htmlBlock':
        case 'thematicBreak':
        case 'commentBlock':
          break;
        default:
          unreachable(item);
      }
    }
  }

  private visitInlines(nodes: readonly InlineNode[], inTableCell: boolean): void {
    const frames: InlineFrame[] = [{ nodes, index: 0 }];
    for (let frame = frames.at(-1); frame !== undefined; frame = frames.at(-1)) {
      const node = frame.nodes[frame.index];
      if (node === undefined) {
        frames.pop();
        continue;
      }
      frame.index += 1;
      switch (node.type) {
        case 'wikiLink':
          this.recordNode(node, inTableCell);
          break;
        case 'link':
        case 'image':
        case 'emphasis':
        case 'strong':
        case 'strikethrough':
        case 'highlight':
          frames.push({ nodes: node.children, index: 0 });
          break;
        case 'text':
        case 'escape':
        case 'softBreak':
        case 'hardBreak':
        case 'inlineCode':
        case 'htmlInline':
        case 'comment':
          break;
        default:
          unreachable(node);
      }
    }
  }

  private recordNode(node: WikiLinkNode, inTableCell: boolean): void {
    const characters: WikiLinkCharacter[] = [];
    for (const child of node.children) {
      if (child.type === 'escape') {
        characters.push({ char: child.value, escaped: true });
      } else {
        for (let index = 0; index < child.value.length; index++) {
          characters.push({ char: child.value[index] as string, escaped: false });
        }
      }
    }
    const parts = splitWikiLink(characters, 0, characters.length, inTableCell);
    if (parts !== null) {
      this.record(parts, node.span.start, node.span.end);
    }
  }

  private record(parts: LinkParts, bodyStart: number, bodyEnd: number): void {
    const start = this.bodyStart + bodyStart;
    const end = this.bodyStart + bodyEnd;
    this.occurrences.push({
      source: this.source,
      raw: this.content.slice(start, end),
      ...parts,
      span: { start, end },
    });
  }
}

export function extractWikiLinks(
  document: DocumentNode,
  content: string,
  bodyStart: number,
  source: string,
): WikiLinkOccurrence[] {
  const collector = new WikiLinkCollector(content, bodyStart, source);
  collector.visitBlocks(document.children);
  return collector.occurrences;
}
