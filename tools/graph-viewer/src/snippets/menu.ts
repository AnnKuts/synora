import type { Snippet } from './definitions.js';

export function filterSnippets(snippets: readonly Snippet[], query: string): Snippet[] {
  const needle = query.trim().toLowerCase().replace(/^[;/]/, '');
  return snippets.filter(({ name, description, abbreviation }) =>
    [name, description, abbreviation].some((field) => field.toLowerCase().includes(needle)),
  );
}
