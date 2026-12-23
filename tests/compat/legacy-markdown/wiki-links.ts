// Frozen at edaa358, test-only legacy oracle (D-079); remove in MD-F after preserving its regression cases.
import type { BlockNode, DocumentNode, InlineNode } from './ast.js';
import type { WikiLinkOccurrence } from '../../../src/knowledge/types.js';

interface RunCharacter {
  char: string;
  offset: number;
  escaped: boolean;
}

interface LinkParts {
  target: string;
  heading: string | null;
  label: string | null;
}

function splitAt(
  characters: readonly RunCharacter[],
  delimiter: string,
): [RunCharacter[], RunCharacter[] | null] {
  const index = characters.findIndex(
    (character) => character.char === delimiter && !character.escaped,
  );
  return index === -1
    ? [[...characters], null]
    : [characters.slice(0, index), characters.slice(index + 1)];
}

function textOf(characters: readonly RunCharacter[]): string {
  return characters.map((character) => character.char).join('');
}

function linkParts(inner: readonly RunCharacter[]): LinkParts | null {
  if (
    inner.some(
      (character) => (character.char === '[' || character.char === ']') && !character.escaped,
    )
  ) {
    return null;
  }
  const [reference, label] = splitAt(inner, '|');
  const [target, heading] = splitAt(reference, '#');
  if (target.length === 0) {
    return null;
  }
  return {
    target: textOf(target),
    heading: heading === null ? null : textOf(heading),
    label: label === null ? null : textOf(label),
  };
}

function unreachable(node: never): never {
  throw new Error(`Unhandled Markdown node: ${JSON.stringify(node)}`);
}

function isPair(characters: readonly RunCharacter[], index: number, char: string): boolean {
  const first = characters[index];
  const second = characters[index + 1];
  return first?.char === char && !first.escaped && second?.char === char && !second.escaped;
}

class WikiLinkCollector {
  readonly occurrences: WikiLinkOccurrence[] = [];

  constructor(
    private readonly content: string,
    private readonly bodyStart: number,
    private readonly source: string,
  ) {}

  visitBlocks(blocks: readonly BlockNode[]): void {
    const pending = [...blocks].reverse();
    for (let block = pending.pop(); block !== undefined; block = pending.pop()) {
      switch (block.type) {
        case 'paragraph':
        case 'heading':
          this.visitInlines(block.children);
          break;
        case 'list':
          for (const item of [...block.children].reverse()) {
            for (const child of [...item.children].reverse()) {
              pending.push(child);
            }
          }
          break;
        case 'blockQuote':
        case 'callout':
          for (const child of [...block.children].reverse()) {
            pending.push(child);
          }
          break;
        case 'codeBlock':
        case 'htmlBlock':
        case 'thematicBreak':
          break;
        default:
          unreachable(block);
      }
    }
  }

  private visitInlines(nodes: readonly InlineNode[]): void {
    let run: RunCharacter[] = [];
    for (const node of nodes) {
      switch (node.type) {
        case 'text':
          for (let index = 0; index < node.value.length; index++) {
            run.push({
              char: node.value[index] as string,
              offset: node.span.start + index,
              escaped: false,
            });
          }
          break;
        case 'escape':
          run.push({ char: node.value, offset: node.span.start + 1, escaped: true });
          break;
        case 'link':
          this.collectFromRun(run);
          run = [];
          this.visitInlines(node.children);
          break;
        case 'softBreak':
        case 'inlineCode':
        case 'htmlInline':
          this.collectFromRun(run);
          run = [];
          break;
        default:
          unreachable(node);
      }
    }
    this.collectFromRun(run);
  }

  private collectFromRun(run: readonly RunCharacter[]): void {
    let openedAt = -1;
    for (let index = 0; index < run.length - 1; index++) {
      if (isPair(run, index, '[')) {
        openedAt = index;
        index += 1;
      } else if (openedAt !== -1 && isPair(run, index, ']')) {
        this.record(run, openedAt, index + 1);
        openedAt = -1;
        index += 1;
      }
    }
  }

  private record(run: readonly RunCharacter[], opening: number, closingEnd: number): void {
    const parts = linkParts(run.slice(opening + 2, closingEnd - 1));
    if (parts === null) {
      return;
    }
    const start = this.bodyStart + (run[opening] as RunCharacter).offset;
    const end = this.bodyStart + (run[closingEnd] as RunCharacter).offset + 1;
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
