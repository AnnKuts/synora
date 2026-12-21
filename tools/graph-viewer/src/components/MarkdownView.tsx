import { Fragment, type ReactNode } from 'react';
import type { LinkInfo } from '../../../../src/index.js';
import { extractWikiLinks } from '../../../../src/knowledge/wiki-links.js';
import type {
  BlockNode,
  CalloutNode,
  DocumentNode,
  InlineNode,
  ListItemNode,
  ParagraphNode,
} from '../../../../src/markdown/ast.js';
import { parseMarkdown } from '../../../../src/markdown/markdown-parser.js';
import { toggleTaskAt } from '../editor/format.js';
import { CodeBlock, fenceLanguage } from './CodeBlock.js';
import { type TableCell, tableLayout } from '../editor/table.js';
import { VaultImage } from './VaultImage.js';
import {
  type FormattedNode,
  formatInline,
  isSlotCharacter,
  slotCharacter,
} from '../editor/inline-format.js';
import type { TableCellNode, TableNode } from '../../../../src/markdown/ast.js';

const MAX_DEPTH = 64;
const MARKDOWN_EXTENSION = /\.md$/;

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
  links: readonly RenderedWikiLink[];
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

function linkAt(offset: number, context: Context): RenderedWikiLink | undefined {
  let low = 0;
  let high = context.links.length - 1;
  let found: RenderedWikiLink | undefined;
  while (low <= high) {
    const middle = (low + high) >> 1;
    const link = context.links[middle];
    if (link === undefined) {
      break;
    }
    if (link.start <= offset) {
      found = link;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  return found !== undefined && offset < found.end ? found : undefined;
}

interface InlineRun {
  text: string;
  lastPlain: number;
  slots: ReactNode[];
  complete: boolean;
}

function addSlot(run: InlineRun, content: ReactNode): void {
  const char = slotCharacter(run.slots.length);
  if (char === null) {
    run.complete = false;
    return;
  }
  run.slots.push(content);
  run.text += char;
  run.lastPlain = -1;
}

function appendSource(
  value: string,
  start: number,
  context: Context,
  from: number,
  to: number,
  run: InlineRun,
): void {
  for (let index = 0; index < value.length; index += 1) {
    const offset = start + index;
    if (offset < from || offset >= to) {
      continue;
    }
    const link = linkAt(offset, context);
    const char = value[index] ?? '';
    if (link !== undefined) {
      if (link.start === offset) {
        addSlot(run, <WikiLink link={link} onOpen={context.onOpen} />);
      }
    } else if (isSlotCharacter(char)) {
      addSlot(run, char);
    } else {
      run.text += char;
      run.lastPlain = offset;
    }
  }
}

type AnchoredInline = Extract<
  InlineNode,
  { type: 'escape' | 'htmlInline' | 'softBreak' | 'inlineCode' | 'link' | 'image' }
>;

function altText(nodes: readonly InlineNode[], text: string): string {
  let alt = '';
  const pending = [...nodes].reverse();
  for (let node = pending.pop(); node !== undefined; node = pending.pop()) {
    if ('value' in node) {
      alt += node.value;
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

function collectAnchored(
  node: AnchoredInline,
  context: Context,
  from: number,
  to: number,
  run: InlineRun,
  depth: number,
): void {
  if (node.span.start < from || node.span.start >= to) {
    return;
  }
  switch (node.type) {
    case 'escape':
      if (linkAt(node.span.start, context) === undefined) {
        addSlot(run, node.value);
      }
      break;
    case 'htmlInline':
      addSlot(run, node.value);
      break;
    case 'softBreak':
      run.text += '\n';
      break;
    case 'inlineCode':
      addSlot(run, <code>{node.value}</code>);
      break;
    case 'link':
      if (run.lastPlain === node.span.start - 1 && run.text.endsWith('!')) {
        run.text = run.text.slice(0, -1);
        addSlot(
          run,
          <VaultImage
            noteId={context.noteId}
            destination={node.destination}
            alt={node.children.map((child) => ('value' in child ? child.value : '')).join('')}
          />,
        );
      } else {
        addSlot(
          run,
          <span className="md-link" title={node.destination}>
            {inlines(node.children, context, -1, Number.POSITIVE_INFINITY, depth + 1)}
          </span>,
        );
      }
      break;
    case 'image':
      addSlot(
        run,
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

function collectFormatting(
  node: FormattingInline,
  context: Context,
  from: number,
  to: number,
  run: InlineRun,
  depth: number,
): void {
  if (node.span.end <= from || node.span.start >= to) {
    return;
  }
  const source = context.text.slice(node.span.start, node.span.end);
  if (node.span.start < from || node.span.end > to) {
    const first = node.children[0];
    const last = node.children.at(-1);
    if (first === undefined || last === undefined || depth >= MAX_DEPTH) {
      appendSource(source, node.span.start, context, from, to, run);
      return;
    }
    const opener = context.text.slice(node.span.start, first.span.start);
    const closer = context.text.slice(last.span.end, node.span.end);
    appendSource(opener, node.span.start, context, from, to, run);
    collectRun(node.children, context, from, to, run, depth + 1);
    appendSource(closer, last.span.end, context, from, to, run);
    return;
  }
  if (depth >= MAX_DEPTH) {
    addSlot(run, source);
    return;
  }
  const Tag = FORMATTING_TAG[node.type];
  addSlot(run, <Tag>{inlines(node.children, context, from, to, depth + 1) ?? source}</Tag>);
}

function collectRun(
  nodes: readonly InlineNode[],
  context: Context,
  from: number,
  to: number,
  run: InlineRun,
  depth: number,
): void {
  for (const node of nodes) {
    switch (node.type) {
      case 'text':
        appendSource(node.value, node.span.start, context, from, to, run);
        break;
      case 'emphasis':
      case 'strong':
      case 'strikethrough':
      case 'highlight':
        collectFormatting(node, context, from, to, run, depth);
        break;
      case 'hardBreak':
      case 'wikiLink':
      case 'comment':
        appendSource(
          context.text.slice(node.span.start, node.span.end),
          node.span.start,
          context,
          from,
          to,
          run,
        );
        break;
      case 'escape':
      case 'htmlInline':
      case 'softBreak':
      case 'inlineCode':
      case 'link':
      case 'image':
        collectAnchored(node, context, from, to, run, depth);
        break;
      default: {
        const unexpected: never = node;
        return unexpected;
      }
    }
  }
}

function renderFormatted(nodes: readonly FormattedNode[], slots: readonly ReactNode[]): ReactNode {
  return nodes.map((node, index) => {
    switch (node.type) {
      case 'text':
        return <Fragment key={index}>{node.value}</Fragment>;
      case 'slot':
        return <Fragment key={index}>{slots[node.index]}</Fragment>;
      default: {
        const Tag = node.type;
        return <Tag key={index}>{renderFormatted(node.children, slots)}</Tag>;
      }
    }
  });
}

function inlines(
  nodes: readonly InlineNode[],
  context: Context,
  from = -1,
  to = Number.POSITIVE_INFINITY,
  depth = 0,
): ReactNode | null {
  const run: InlineRun = { text: '', lastPlain: -1, slots: [], complete: true };
  collectRun(nodes, context, from, to, run, depth);
  return run.complete ? renderFormatted(formatInline(run.text), run.slots) : null;
}

function alignment(cell: TableCell): { textAlign: 'left' | 'center' | 'right' } | undefined {
  return cell.align === null ? undefined : { textAlign: cell.align };
}

function table(node: ParagraphNode, context: Context, text: string): ReactNode {
  const codeSpans = node.children.flatMap((child) =>
    child.type === 'inlineCode' ? [child.span] : [],
  );
  const layout = tableLayout(text, node.span.start, node.span.end, [
    ...context.links,
    ...codeSpans,
  ]);
  if (layout === null) {
    return null;
  }
  const content = (cell: TableCell) =>
    inlines(node.children, context, cell.start, cell.end) ?? text.slice(cell.start, cell.end);
  return (
    <div className="md-table">
      <table>
        <thead>
          <tr>
            {layout.header.map((cell, index) => (
              <th key={index} style={alignment(cell)}>
                {content(cell)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {layout.rows.map((row, rowIndex) => (
            <tr key={rowIndex}>
              {row.map((cell, index) => (
                <td key={index} style={alignment(cell)}>
                  {content(cell)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function nodeAlignment(
  align: TableNode['align'][number] | undefined,
): { textAlign: 'left' | 'center' | 'right' } | undefined {
  return align === null || align === undefined ? undefined : { textAlign: align };
}

function tableNode(node: TableNode, context: Context, text: string): ReactNode {
  const content = (cell: TableCellNode | undefined) =>
    cell === undefined
      ? null
      : (inlines(cell.children, context) ?? text.slice(cell.span.start, cell.span.end));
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

const TASK_MARKER = /^\[([ xX])\][ \t]/;

function taskState(
  item: ListItemNode,
  first: ParagraphNode,
  text: string,
): { checked: boolean; from: number } | null {
  if (item.task !== undefined) {
    return item.task === null ? null : { checked: item.task.checked, from: first.span.start };
  }
  const marker = TASK_MARKER.exec(text.slice(first.span.start, first.span.start + 4));
  return marker === null
    ? null
    : { checked: marker[1] !== ' ', from: first.span.start + marker[0].length };
}

function taskItem(item: ListItemNode, context: Context, text: string, depth: number): ReactNode {
  const first = item.children[0];
  if (first?.type !== 'paragraph') {
    return null;
  }
  const state = taskState(item, first, text);
  if (state === null) {
    return null;
  }
  const lineStart = text.lastIndexOf('\n', item.span.start - 1) + 1;
  const toggled = context.onToggleTask === undefined ? null : toggleTaskAt(text, lineStart);
  const { checked } = state;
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
        {inlines(first.children, context, state.from)}
      </p>
      {blocks(item.children.slice(1), context, text, depth + 2)}
    </li>
  );
}

const CALLOUT_LINE = /^\[![^\]\s]+\][+-]?[ \t]*/;

function calloutTitle(type: string): string {
  return type.charAt(0).toUpperCase() + type.slice(1).toLowerCase();
}

function callout(node: CalloutNode, context: Context, text: string, depth: number): ReactNode {
  if (node.title !== undefined) {
    return (
      <div className="md-callout" data-callout={node.calloutType}>
        <p className="md-callout-title">
          {node.title === null || node.title.length === 0
            ? calloutTitle(node.calloutType)
            : (inlines(node.title, context) ??
              text.slice(node.titleSpan?.start ?? 0, node.titleSpan?.end ?? 0))}
        </p>
        {blocks(node.children, context, text, depth + 1)}
      </div>
    );
  }
  const [first, ...rest] = node.children;
  const lineBreak = first === undefined ? -1 : text.indexOf('\n', first.span.start);
  const lineEnd =
    first === undefined || lineBreak === -1 || lineBreak > first.span.end
      ? first?.span.end
      : lineBreak;
  const marker =
    first?.type === 'paragraph' && lineEnd !== undefined
      ? CALLOUT_LINE.exec(text.slice(first.span.start, lineEnd))
      : null;
  if (first?.type !== 'paragraph' || lineEnd === undefined || marker === null) {
    return (
      <div className="md-callout" data-callout={node.calloutType}>
        {blocks(node.children, context, text, depth + 1)}
      </div>
    );
  }
  const titleStart = first.span.start + marker[0].length;
  return (
    <div className="md-callout" data-callout={node.calloutType}>
      <p className="md-callout-title">
        {titleStart < lineEnd
          ? inlines(first.children, context, titleStart, lineEnd)
          : calloutTitle(node.calloutType)}
      </p>
      {lineEnd < first.span.end && <p>{inlines(first.children, context, lineEnd + 1)}</p>}
      {blocks(rest, context, text, depth + 1)}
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
      return (
        table(node, context, text) ?? (
          <p>{inlines(node.children, context) ?? text.slice(node.span.start, node.span.end)}</p>
        )
      );
    case 'heading': {
      const Heading = `h${node.level}` as const;
      return (
        <Heading>
          {inlines(node.children, context) ?? text.slice(node.span.start, node.span.end)}
        </Heading>
      );
    }
    case 'list': {
      const List = node.ordered ? 'ol' : 'ul';
      return (
        <List>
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
        <CodeBlock value={node.value} language={fenceLanguage(text, node.span.start)} />
      ) : (
        <pre className="md-code">
          <code>{node.value}</code>
        </pre>
      );
    case 'htmlBlock':
      return <pre className="md-code">{node.value}</pre>;
    case 'table':
      return tableNode(node, context, text);
    case 'commentBlock':
      return <pre className="md-code">{text.slice(node.span.start, node.span.end)}</pre>;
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
  const context: Context = {
    noteId: source,
    text,
    links: renderedWikiLinks(document, text, source, links),
    onOpen,
    onToggleTask,
  };
  return <div className="markdown">{blocks(document.children, context, text, 0)}</div>;
}
