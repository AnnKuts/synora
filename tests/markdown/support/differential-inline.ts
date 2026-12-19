import { type AcceptedDifference, matches } from './differential-config.js';

export const INLINE_ADDED_REFERENCE_TYPES: readonly string[] = ['image', 'linebreak'];

export const INLINE_IN_SCOPE_DELTA: Readonly<Record<string, number>> = {
  'Backslash escapes': 1,
  Paragraphs: 1,
  Links: 2,
  Images: 8,
  'Hard line breaks': 13,
};

export function inlineAcceptedDifferences(
  hasTabLinkDivergence: (markdown: string) => boolean,
): AcceptedDifference[] {
  return [
    {
      name: 'entity or numeric character reference',
      reason: 'outside the subset; synora keeps references as text, commonmark.js decodes them',
      applies: matches(/&(?:#\d+|#[xX][0-9a-fA-F]+|[A-Za-z][A-Za-z0-9]*);/),
    },
    {
      name: 'URI autolink',
      reason: 'outside the subset; commonmark.js turns <scheme:...> into a link',
      applies: matches(/<[A-Za-z][A-Za-z0-9.+-]{1,31}:[^\s<>]*>/),
    },
    {
      name: 'email autolink',
      reason: 'outside the subset; commonmark.js turns <user@host> into a link',
      applies: matches(/<[^\s<>@]+@[^\s<>]+>/),
    },
    {
      name: 'NUL character',
      reason:
        'CommonMark 0.31.2 (section 2.3) replaces U+0000 with U+FFFD and commonmark.js does so; synora keeps U+0000 as text',
      applies: matches(/\0/),
    },
    {
      name: 'tab around a link destination',
      reason:
        'the spec allows tabs around a link destination, commonmark.js only spaces; synora follows the spec',
      applies: hasTabLinkDivergence,
    },
  ];
}

export const INLINE_ACCEPTED_WIKI_LINK_DIFFERENCES: readonly AcceptedDifference[] = [
  {
    name: 'backslash escape of a wiki-link delimiter',
    reason:
      'commonmark.js does not record which characters were escaped, so its text cannot tell \\[ from [; escapes inside wiki links are covered by the wiki-link example tests',
    applies: matches(/\\[[\]|#]/),
  },
];
