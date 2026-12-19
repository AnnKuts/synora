import { type AcceptedDifference, matches } from './differential-config.js';

export const BLOCK_ADDED_REFERENCE_TYPES: readonly string[] = [];

export const BLOCK_IN_SCOPE_DELTA: Readonly<Record<string, number>> = {};

export const BLOCK_ACCEPTED_DIFFERENCES: readonly AcceptedDifference[] = [
  {
    name: 'link reference definition',
    reason:
      'outside the supported subset (syntax 3.2); synora keeps the definition and reference links as text',
    applies: matches(/^ {0,3}\[[^\]]+\]:/m),
  },
  {
    name: 'final lone CR',
    reason:
      'commonmark.js quirk: it strips only a final LF and starts an extra empty line after a final CR',
    applies: matches(/\r$/),
  },
  {
    name: 'self-closing pre, script, style or textarea tag',
    reason:
      'spec 0.31.2 HTML block condition 7 excludes open tags named pre, script, style and textarea, and condition 1 needs a space, tab, ">" or line end after the name, so a line "<pre/>" is no HTML block; commonmark.js 0.31.2 starts one. synora follows the spec',
    applies: matches(/<(?:pre|script|style|textarea)\/>/i),
  },
];
