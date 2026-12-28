import { Fragment, type ReactNode } from 'react';
import type { LinkInfo } from '../../../../src/index.js';
import { extractWikiLinks } from '../../../../src/knowledge/wiki-links.js';
import type {
  BlockNode,
  CalloutNode,
  DocumentNode,
  InlineNode,
  ListItemNode,
  TableCellNode,
  TableNode,
  WikiLinkNode,
} from '../../../../src/markdown/ast.js';
import { parseMarkdown } from '../../../../src/markdown/markdown-parser.js';
import { toggleTaskAt } from '../editor/format.js';
import { CodeBlock } from './CodeBlock.js';
import { VaultImage } from './VaultImage.js';

const MAX_DEPTH = 64;
const MARKDOWN_EXTENSION = /\.md$/;
const WHITESPACE_ONLY = /^[ \t\n\r\f\v]*$/;

export type WikiLinkState =
  | { status: 'resolved'; target: string }
  | { status: 'unresolved' }
  | { status: 'ambiguous'; candidates: string[] }
  | { status: 'unknown' };

export interface RenderedWikiLink {
  start: number;
  end: number;
  text: string;
  state: WikiLinkState;
}

interface Context {
  noteId: string;
  text: string;
  linkByStart: ReadonlyMap<number, RenderedWikiLink>;
  onOpen: ((id: string) => void) | undefined;
  onToggleTask?: ((text: string) => void) | undefined;
}

function displayText(target: string, heading: string | null, label: string | null): string {
  if (label !== null) {
    return label;
  }
  return heading === null ? target : `${target} > ${heading}`;
}

export function renderedWikiLinks(
  document: DocumentNode,
  body: string,
  source: string,
  resolutions: readonly LinkInfo[] | undefined,
): RenderedWikiLink[] {
  const occurrences = extractWikiLinks(document, body, 0, source);
  const matches =
    resolutions !== undefined &&
    resolutions.length === occurrences.length &&
    occurrences.every((occurrence, index) => resolutions[index]?.text === occurrence.raw);
  return occurrences.map((occurrence, index) => {
    const link = matches ? resolutions[index] : undefined;
    const state: WikiLinkState =
      link === undefined
        ? { status: 'unknown' }
        : link.status === 'resolved'
          ? { status: 'resolved', target: link.target }
          : link.status === 'ambiguous'
            ? { status: 'ambiguous', candidates: link.candidates }
            : { status: 'unresolved' };
    return {
      start: occurrence.span.start,
      end: occurrence.span.end,
      text: displayText(occurrence.target, occurrence.heading, occurrence.label),
      state,
    };
  });
}

function WikiLink({ link, onOpen }: { link: RenderedWikiLink; onOpen: Context['onOpen'] }) {
  const { state, text } = link;
  switch (state.status) {
    case 'resolved':
      return (
        <button
          type="button"
          className="wiki-link"
          title={state.target}
          onClick={() => onOpen?.(state.target)}
        >
          {text}
        </button>
      );
    case 'ambiguous':
      return (
        <span className="wiki-link ambiguous" title={`Ambiguous: ${state.candidates.join(', ')}`}>
          {text}
          <span className="wiki-candidates">
            {state.candidates.map((id) => (
              <button
                key={id}
                type="button"
                className="wiki-candidate"
                title={id}
                onClick={() => onOpen?.(id)}
              >
                {id.replace(MARKDOWN_EXTENSION, '')}
              </button>
            ))}
          </span>
        </span>
      );
    case 'unresolved':
      return (
        <span className="wiki-link unresolved" title="Unresolved: no note matches this link">
          {text}
        </span>
      );
    case 'unknown':
      return (
        <span
          className="wiki-link unknown"
          title="The file changed after the graph was built; save or reopen it to resolve links"
        >
          {text}
        </span>
      );
    default: {
      const unexpected: never = state;
      return unexpected;
    }
  }
}

function boundLink(node: WikiLinkNode, context: Context): RenderedWikiLink | undefined {
  const link = context.linkByStart.get(node.span.start);
  return link !== undefined && link.end === node.span.end ? link : undefined;
}

class InlineOutput {
  private readonly items: ReactNode[] = [];
  private pending = '';

  text(value: string): void {
    this.pending += value;
  }

  element(node: ReactNode): void {
    this.flush();
    this.items.push(<Fragment key={this.items.length}>{node}</Fragment>);
  }

  finish(): ReactNode[] {
    this.flush();
    return this.items;
  }

  private flush(): void {
    if (this.pending !== '') {
      this.items.push(this.pending);
      this.pending = '';
    }
  }
}

function altText(nodes: readonly InlineNode[], text: string): string {
  let alt = '';
  const pending = [...nodes].reverse();
  for (let node = pending.pop(); node !== undefined; node = pending.pop()) {
    if ('value' in node) {
      if (node.type !== 'comment') {
        alt += node.value;
      }
    } else if (node.type === 'wikiLink') {
      alt += text.slice(node.span.start, node.span.end);
    } else if ('children' in node) {
      for (let index = node.children.length - 1; index >= 0; index--) {
        pending.push(node.children[index] as InlineNode);
      }
    }
  }
  return alt;
}

type FormattingInline = Extract<
  InlineNode,
  { type: 'emphasis' | 'strong' | 'strikethrough' | 'highlight' }
>;

const FORMATTING_TAG = {
  emphasis: 'em',
  strong: 'strong',
  strikethrough: 's',
  highlight: 'mark',
} as const;

function sourceOf(node: InlineNode, context: Context): string {
  return context.text.slice(node.span.start, node.span.end);
}

function collectFormatting(
  node: FormattingInline,
  context: Context,
  out: InlineOutput,
  depth: number,
): void {
  if (depth >= MAX_DEPTH) {
    out.text(sourceOf(node, context));
    return;
  }
  const Tag = FORMATTING_TAG[node.type];
  out.element(<Tag>{inlines(node.children, context, depth + 1)}</Tag>);
}

function linkTooltip(destination: string, title: string | null): string {
  return title === null ? destination : `${title}\n${destination}`;
}

function collect(
  nodes: readonly InlineNode[],
  context: Context,
  out: InlineOutput,
  depth: number,
): void {
  for (const node of nodes) {
    switch (node.type) {
      case 'text':
        out.text(node.value);
        break;
      case 'emphasis':
      case 'strong':
      case 'strikethrough':
      case 'highlight':
        collectFormatting(node, context, out, depth);
        break;
      case 'comment':
        break;
      case 'wikiLink': {
        const link = boundLink(node, context);
        if (link === undefined) {
          out.text(sourceOf(node, context));
        } else {
          out.element(<WikiLink link={link} onOpen={context.onOpen} />);
        }
        break;
      }
      case 'escape':
      case 'htmlInline':
        out.text(node.value);
        break;
      case 'softBreak':
        out.element(<br className="md-soft-break" />);
        break;
      case 'hardBreak':
        out.element(<br />);
        break;
      case 'inlineCode':
        out.element(<code>{node.value}</code>);
        break;
      case 'link':
        if (depth >= MAX_DEPTH) {
          out.text(sourceOf(node, context));
          break;
        }
        out.element(
          <span className="md-link" title={linkTooltip(node.destination, node.title)}>
            {inlines(node.children, context, depth + 1)}
          </span>,
        );
        break;
      case 'image':
        out.element(
          <VaultImage
            noteId={context.noteId}
            destination={node.destination}
            alt={altText(node.children, context.text)}
          />,
        );
        break;
      default: {
        const unexpected: never = node;
        return unexpected;
      }
    }
  }
}

function inlines(nodes: readonly InlineNode[], context: Context, depth = 0): ReactNode[] {
  const out = new InlineOutput();
  collect(nodes, context, out, depth);
  return out.finish();
}

function hiddenOnly(nodes: readonly InlineNode[]): boolean {
  return nodes.every(
    (node) =>
      node.type === 'comment' ||
      node.type === 'softBreak' ||
      node.type === 'hardBreak' ||
      (node.type === 'text' && WHITESPACE_ONLY.test(node.value)),
  );
}

function nodeAlignment(
  align: TableNode['align'][number] | undefined,
): { textAlign: 'left' | 'center' | 'right' } | undefined {
  return align === null || align === undefined ? undefined : { textAlign: align };
}

function tableNode(node: TableNode, context: Context): ReactNode {
  const content = (cell: TableCellNode | undefined) =>
    cell === undefined ? null : inlines(cell.children, context);
  return (
    <div className="md-table">
      <table>
        <thead>
          <tr>
            {node.align.map((align, index) => (
              <th key={index} style={nodeAlignment(align)}>
                {content(node.header.cells[index])}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {node.rows.map((row, rowIndex) => (
            <tr key={rowIndex}>
              {node.align.map((align, index) => (
                <td key={index} style={nodeAlignment(align)}>
                  {content(row.cells[index])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function taskItem(item: ListItemNode, context: Context, text: string, depth: number): ReactNode {
  const first = item.children[0];
  if (item.task === null || first?.type !== 'paragraph') {
    return null;
  }
  const { checked, span } = item.task;
  const toggled = context.onToggleTask === undefined ? null : toggleTaskAt(text, span);
  return (
    <li className="task-item">
      <p>
        <input
          type="checkbox"
          className="task-box"
          checked={checked}
          disabled={toggled === null}
          aria-label={checked ? 'Mark as not done' : 'Mark as done'}
          onChange={() => {
            if (toggled !== null) {
              context.onToggleTask?.(toggled);
            }
          }}
        />
        {inlines(first.children, context)}
      </p>
      {blocks(item.children.slice(1), context, text, depth + 2)}
    </li>
  );
}

function calloutTitle(type: string): string {
  return type.charAt(0).toUpperCase() + type.slice(1).toLowerCase();
}

function callout(node: CalloutNode, context: Context, text: string, depth: number): ReactNode {
  return (
    <div className="md-callout" data-callout={node.calloutType}>
      <p className="md-callout-title">
        {node.title === null || hiddenOnly(node.title)
          ? calloutTitle(node.calloutType)
          : inlines(node.title, context)}
      </p>
      {blocks(node.children, context, text, depth + 1)}
    </div>
  );
}

function blocks(nodes: BlockNode[], context: Context, text: string, depth: number): ReactNode {
  return nodes.map((node, index) => (
    <Fragment key={index}>{block(node, context, text, depth)}</Fragment>
  ));
}

function block(node: BlockNode, context: Context, text: string, depth: number): ReactNode {
  if (depth > MAX_DEPTH) {
    return <pre className="md-code">{text.slice(node.span.start, node.span.end)}</pre>;
  }
  switch (node.type) {
    case 'paragraph':
      if (hiddenOnly(node.children)) {
        return null;
      }
      return <p>{inlines(node.children, context)}</p>;
    case 'heading': {
      const Heading = `h${node.level}` as const;
      return <Heading>{inlines(node.children, context)}</Heading>;
    }
    case 'list': {
      const List = node.ordered ? 'ol' : 'ul';
      const start =
        node.ordered && node.start !== null && node.start !== 1 ? node.start : undefined;
      return (
        <List start={start}>
          {node.children.map((item, index) => (
            <Fragment key={index}>
              {depth + 1 > MAX_DEPTH ? (
                <pre className="md-code">{text.slice(item.span.start, item.span.end)}</pre>
              ) : (
                (taskItem(item, context, text, depth) ?? (
                  <li>{blocks(item.children, context, text, depth + 2)}</li>
                ))
              )}
            </Fragment>
          ))}
        </List>
      );
    }
    case 'blockQuote':
      return <blockquote>{blocks(node.children, context, text, depth + 1)}</blockquote>;
    case 'callout':
      return callout(node, context, text, depth);
    case 'thematicBreak':
      return <hr />;
    case 'codeBlock':
      return node.fenced ? (
        <CodeBlock value={node.value} language={node.language ?? ''} />
      ) : (
        <pre className="md-code">
          <code>{node.value}</code>
        </pre>
      );
    case 'htmlBlock':
      return <pre className="md-code">{node.value}</pre>;
    case 'table':
      return tableNode(node, context);
    case 'commentBlock':
      return null;
    default: {
      const unexpected: never = node;
      return unexpected;
    }
  }
}

interface MarkdownViewProps {
  text: string;
  source?: string;
  links?: readonly LinkInfo[] | undefined;
  onOpen?: ((id: string) => void) | undefined;
  onToggleTask?: ((text: string) => void) | undefined;
}

export function MarkdownView({
  text,
  source = '',
  links,
  onOpen,
  onToggleTask,
}: MarkdownViewProps) {
  const document = parseMarkdown(text);
  const rendered = renderedWikiLinks(document, text, source, links);
  const context: Context = {
    noteId: source,
    text,
    linkByStart: new Map(rendered.map((link) => [link.start, link])),
    onOpen,
    onToggleTask,
  };
  return <div className="markdown">{blocks(document.children, context, text, 0)}</div>;
}
