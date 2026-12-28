export interface AcceptedDifference {
  name: string;
  reason: string;
  applies(markdown: string): boolean;
}

export function matches(pattern: RegExp): (markdown: string) => boolean {
  return (markdown) => pattern.test(markdown);
}

export const BASE_REFERENCE_TYPES: readonly string[] = [
  'document',
  'paragraph',
  'heading',
  'list',
  'item',
  'block_quote',
  'thematic_break',
  'code_block',
  'html_block',
  'html_inline',
  'text',
  'softbreak',
  'code',
  'link',
];

export const BASE_IN_SCOPE_PER_SECTION: Readonly<Record<string, number>> = {
  Tabs: 11,
  'Backslash escapes': 8,
  Precedence: 1,
  'Thematic breaks': 18,
  'Indented code blocks': 12,
  'Fenced code blocks': 29,
  'ATX headings': 17,
  'Setext headings': 24,
  'HTML blocks': 36,
  Paragraphs: 7,
  'Blank lines': 1,
  'Block quotes': 25,
  'List items': 48,
  Lists: 25,
  Inlines: 1,
  'Code spans': 20,
  'Raw HTML': 19,
  Links: 40,
  'Soft line breaks': 2,
  'Textual content': 3,
};

export const CROSS_IN_SCOPE_DELTA: Readonly<Record<string, number>> = {};
