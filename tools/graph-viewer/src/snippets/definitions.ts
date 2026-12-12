import {
  faCode,
  faFileLines,
  faLink,
  faListCheck,
  faQuoteLeft,
  faTableList,
  type IconDefinition,
} from '@fortawesome/free-solid-svg-icons';

/** Where a snippet may be inserted; see `allowedAt` in context.ts. */
export type SnippetPlace = 'empty-note' | 'document-start' | 'line-start' | 'inline';

export interface Snippet {
  id: string;
  abbreviation: string;
  name: string;
  description: string;
  icon: IconDefinition;
  place: SnippetPlace;
  /** `${n:default}` and `${n}` are tab stops in order of n, `$0` is the final caret position. */
  body: string;
  /** Short help shown while the given tab stop is active. */
  hints?: Record<number, string>;
}

const YAML_LIST_HINT =
  'Quote numbers and words such as yes or null, e.g. ["draft", "67"]; otherwise the whole list is ignored.';

const FRONTMATTER = '---\ntitle: "${1:Note title}"\naliases: [${2}]\ntags: [${3}]\n---\n';

export const SNIPPETS: readonly Snippet[] = [
  {
    id: 'note',
    abbreviation: ';note',
    name: 'Note template',
    description: 'Frontmatter and a heading, for an empty note',
    icon: faFileLines,
    place: 'empty-note',
    body: `${FRONTMATTER}\n# \${4:Note title}\n\n$0`,
    hints: { 2: YAML_LIST_HINT, 3: YAML_LIST_HINT },
  },
  {
    id: 'meta',
    abbreviation: ';meta',
    name: 'Frontmatter',
    description: 'Title, aliases and tags at the start of the note',
    icon: faTableList,
    place: 'document-start',
    body: `${FRONTMATTER}$0`,
    hints: { 2: YAML_LIST_HINT, 3: YAML_LIST_HINT },
  },
  {
    id: 'link',
    abbreviation: ';link',
    name: 'Wiki link',
    description: 'A link to another note',
    icon: faLink,
    place: 'inline',
    body: '[[${1:Note}]]$0',
  },
  {
    id: 'todo',
    abbreviation: ';todo',
    name: 'Checklist',
    description: 'List items starting with [ ]',
    icon: faListCheck,
    place: 'line-start',
    body: '- [ ] ${1:Task}\n- [ ] ${2:Task}\n$0',
  },
  {
    id: 'code',
    abbreviation: ';code',
    name: 'Code block',
    description: 'A fenced code block',
    icon: faCode,
    place: 'line-start',
    body: '```${1:language}\n${2:code}\n```\n$0',
  },
  {
    id: 'callout',
    abbreviation: ';callout',
    name: 'Callout',
    description: 'A callout block quote, > [!type]',
    icon: faQuoteLeft,
    place: 'line-start',
    body: '> [!${1:note}] ${2:Title}\n> ${3:Text}\n$0',
  },
];

export function snippetByAbbreviation(abbreviation: string): Snippet | undefined {
  return SNIPPETS.find((snippet) => snippet.abbreviation === abbreviation);
}
