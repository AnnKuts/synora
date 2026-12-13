import { Fragment, type ReactNode } from 'react';
import type { LinkInfo } from '../../../../src/index.js';
import { extractWikiLinks } from '../../../../src/knowledge/wiki-links.js';
import type { BlockNode, DocumentNode, InlineNode } from '../../../../src/markdown/ast.js';
import { parseMarkdown } from '../../../../src/markdown/markdown-parser.js';

// Deeper containers are shown as source text, so a deeply nested note cannot exhaust the render stack.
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
  links: readonly RenderedWikiLink[];
  onOpen: ((id: string) => void) | undefined;
}

function displayText(target: string, heading: string | null, label: string | null): string {
  if (label !== null) {
    return label;
  }
  return heading === null ? target : `${target} > ${heading}`;
}

/**
 * Wiki links of the note body with their positions (from the engine's extractor) and their resolution (from the
 * snapshot, which lists the same occurrences in the same order). If the two disagree, the file changed after the
 * graph was built and every link is marked `unknown` instead of guessing.
 */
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

/** Text of one text node with the wiki links that start in it replaced and the parts inside links dropped. */
function textWithLinks(value: string, start: number, context: Context): ReactNode {
  const end = start + value.length;
  const pieces: ReactNode[] = [];
  let position = start;
  for (const link of context.links) {
    if (link.end <= position || link.start >= end) {
      continue;
    }
    if (link.start > position) {
      pieces.push(value.slice(position - start, link.start - start));
    }
    if (link.start >= start) {
      pieces.push(<WikiLink key={link.start} link={link} onOpen={context.onOpen} />);
    }
    position = Math.min(link.end, end);
  }
  if (position < end) {
    pieces.push(value.slice(position - start));
  }
  return pieces;
}

function insideLink(offset: number, context: Context): boolean {
  return context.links.some((link) => link.start <= offset && offset < link.end);
}

function inlines(nodes: InlineNode[], context: Context): ReactNode {
  return nodes.map((node, index) => <Fragment key={index}>{inline(node, context)}</Fragment>);
}

function inline(node: InlineNode, context: Context): ReactNode {
  switch (node.type) {
    case 'text':
      return textWithLinks(node.value, node.span.start, context);
    case 'escape':
      return insideLink(node.span.start, context) ? null : node.value;
    case 'htmlInline':
      return node.value;
    case 'softBreak':
      return '\n';
    case 'inlineCode':
      return <code>{node.value}</code>;
    case 'link':
      return (
        <span className="md-link" title={node.destination}>
          {inlines(node.children, context)}
        </span>
      );
    default: {
      const unexpected: never = node;
      return unexpected;
    }
  }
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
      return <p>{inlines(node.children, context)}</p>;
    case 'heading': {
      const Heading = `h${node.level}` as const;
      return <Heading>{inlines(node.children, context)}</Heading>;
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
                <li>{blocks(item.children, context, text, depth + 2)}</li>
              )}
            </Fragment>
          ))}
        </List>
      );
    }
    case 'blockQuote':
      return <blockquote>{blocks(node.children, context, text, depth + 1)}</blockquote>;
    case 'callout':
      return (
        <div className="md-callout" data-callout={node.calloutType}>
          {blocks(node.children, context, text, depth + 1)}
        </div>
      );
    case 'thematicBreak':
      return <hr />;
    case 'codeBlock':
      return (
        <pre className="md-code">
          <code>{node.value}</code>
        </pre>
      );
    case 'htmlBlock':
      return <pre className="md-code">{node.value}</pre>;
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
}

export function MarkdownView({ text, source = '', links, onOpen }: MarkdownViewProps) {
  const document = parseMarkdown(text);
  const context: Context = { links: renderedWikiLinks(document, text, source, links), onOpen };
  return <div className="markdown">{blocks(document.children, context, text, 0)}</div>;
}
