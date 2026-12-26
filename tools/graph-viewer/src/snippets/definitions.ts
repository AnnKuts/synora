import {
  faCode,
  faCommentDots,
  faEyeSlash,
  faFileLines,
  faGlobe,
  faHashtag,
  faHeading,
  faHighlighter,
  faImage,
  faLink,
  faListCheck,
  faListOl,
  faMinus,
  faQuoteLeft,
  faQuoteRight,
  faSignature,
  faTable,
  faTableList,
  type IconDefinition,
} from '@fortawesome/free-solid-svg-icons';

export type SnippetPlace = 'empty-note' | 'document-start' | 'line-start' | 'inline';

export interface Snippet {
  id: string;
  abbreviation: string;
  name: string;
  description: string;
  icon: IconDefinition;
  place: SnippetPlace;
  body: string;
  hints?: Record<number, string>;
  containers?: boolean;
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
    containers: true,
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
  {
    id: 'table',
    abbreviation: ';table',
    name: 'Table',
    description: 'A table with a header and an alignment row',
    icon: faTable,
    place: 'line-start',
    body: '| ${1:Column} | ${2:Column} |\n| --- | --- |\n| ${3} | ${4} |\n$0',
    containers: true,
  },
  {
    id: 'img',
    abbreviation: ';img',
    name: 'Image',
    description: 'An image from a path inside the vault',
    icon: faImage,
    place: 'inline',
    body: '![${1:alt}](${2:image.png})$0',
    hints: { 2: 'Use a path inside the vault; web images show only the alt text.' },
  },
  {
    id: 'url',
    abbreviation: ';url',
    name: 'External link',
    description: 'A Markdown link to a web address',
    icon: faGlobe,
    place: 'inline',
    body: '[${1:text}](${2:https://example.com})$0',
  },
  {
    id: 'alias',
    abbreviation: ';alias',
    name: 'Wiki link with label',
    description: 'A link shown with different text',
    icon: faSignature,
    place: 'inline',
    body: '[[${1:Note}|${2:Label}]]$0',
  },
  {
    id: 'anchor',
    abbreviation: ';anchor',
    name: 'Wiki link to a heading',
    description: 'A link to a heading in another note',
    icon: faHashtag,
    place: 'inline',
    body: '[[${1:Note}#${2:Heading}]]$0',
  },
  {
    id: 'mark',
    abbreviation: ';mark',
    name: 'Highlight',
    description: 'Highlighted text, ==text==',
    icon: faHighlighter,
    place: 'inline',
    body: '==${1:text}==$0',
  },
  {
    id: 'comment',
    abbreviation: ';comment',
    name: 'Comment',
    description: 'Hidden inline text, %%comment%%',
    icon: faCommentDots,
    place: 'inline',
    body: '%%${1:comment}%%$0',
  },
  {
    id: 'hidden',
    abbreviation: ';hidden',
    name: 'Comment block',
    description: 'Hidden lines between two %% lines',
    icon: faEyeSlash,
    place: 'line-start',
    body: '%%\n${1:comment}\n%%\n$0',
  },
  {
    id: 'quote',
    abbreviation: ';quote',
    name: 'Quote',
    description: 'A block quote, > text',
    icon: faQuoteRight,
    place: 'line-start',
    body: '> ${1:Quote}\n$0',
    containers: true,
  },
  {
    id: 'hr',
    abbreviation: ';hr',
    name: 'Divider',
    description: 'A thematic break, ***',
    icon: faMinus,
    place: 'line-start',
    body: '***\n\n$0',
  },
  {
    id: 'ol',
    abbreviation: ';ol',
    name: 'Numbered list',
    description: 'List items starting with 1.',
    icon: faListOl,
    place: 'line-start',
    body: '1. ${1:Item}\n2. ${2:Item}\n$0',
    containers: true,
  },
  {
    id: 'h',
    abbreviation: ';h',
    name: 'Heading',
    description: 'A level-2 heading, ## text',
    icon: faHeading,
    place: 'line-start',
    body: '## ${1:Heading}\n$0',
  },
];

export function snippetByAbbreviation(abbreviation: string): Snippet | undefined {
  return SNIPPETS.find((snippet) => snippet.abbreviation === abbreviation);
}
