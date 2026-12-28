import { type AcceptedDifference, matches } from './differential-config.js';

export const INLINE_ADDED_REFERENCE_TYPES: readonly string[] = [
  'image',
  'linebreak',
  'emph',
  'strong',
];

export const INLINE_IN_SCOPE_DELTA: Readonly<Record<string, number>> = {
  'Backslash escapes': 2,
  'Thematic breaks': 1,
  'ATX headings': 1,
  'Setext headings': 3,
  'HTML blocks': 8,
  Paragraphs: 1,
  'Emphasis and strong emphasis': 130,
  Links: 5,
  Images: 8,
  'Hard line breaks': 15,
};

const ASCII_PUNCTUATION = /[!-/:-@[-`{-~]/;

export function exactHighlightRuns(markdown: string): number {
  let runs = 0;
  let index = 0;
  while (index < markdown.length) {
    const character = markdown[index];
    if (character === '\\' && ASCII_PUNCTUATION.test(markdown[index + 1] ?? '')) {
      index += 2;
    } else if (character === '=') {
      let end = index + 1;
      while (markdown[end] === '=') end += 1;
      if (end - index === 2) runs += 1;
      index = end;
    } else {
      index += 1;
    }
  }
  return runs;
}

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
      name: 'non-BMP punctuation next to an emphasis delimiter',
      reason:
        'CommonMark 0.31.2 classifies the character before and after a delimiter run, synora by code point (D-074 Q-13); commonmark.js reads one UTF-16 code unit, so a surrogate half of a non-BMP \\p{P}/\\p{S} character is neither punctuation nor whitespace there',
      applies: matches(
        /[*_](?=[\p{P}\p{S}])[\u{10000}-\u{10FFFF}]|(?=[\p{P}\p{S}])[\u{10000}-\u{10FFFF}][*_]/u,
      ),
    },
    {
      name: 'highlight delimiter pair',
      reason:
        'commonmark.js has no highlight; synora turns two "==" runs of exactly two unescaped "=" into a highlight node (a backslash-escaped "=" is an escape node and does not extend a run), so an input with at least two such runs may differ; the runs are measured on the raw text with backslash escapes honoured, independently of the parser under test',
      applies: (markdown) => exactHighlightRuns(markdown) >= 2,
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
