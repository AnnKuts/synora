import fc from 'fast-check';

export const plainTarget = fc.stringMatching(/^[A-Za-zА-Яа-я0-9][A-Za-zА-Яа-я0-9 /._-]{0,10}$/);

export const plainNote = fc.array(
  fc.tuple(plainTarget, fc.constantFrom('paragraph', 'item', 'heading')),
  {
    minLength: 1,
    maxLength: 6,
    size: 'max',
  },
);

const nameCharacter = fc.oneof(
  { weight: 6, arbitrary: fc.constantFrom(...'AbcXyzЖжї019'.split('')) },
  { weight: 2, arbitrary: fc.constantFrom(' ', '\t', '-', '_', '.', '/') },
  {
    weight: 3,
    arbitrary: fc.constantFrom('\u{1F600}', '\u{1F389}', '\u{1D538}', '\u{20BB7}', 'é', '中'),
  },
);

const name = fc
  .tuple(
    fc.constantFrom('A', 'z', 'Ж', '\u{1F600}', '\u{1D538}'),
    fc.array(nameCharacter, { maxLength: 8, size: 'max' }),
  )
  .map(([first, rest]) => first + rest.join(''));

export interface GeneratedLink {
  target: string;
  heading: string | null;
  label: string | null;
  kind: 'paragraph' | 'item' | 'heading';
  before: string;
}

export const generatedLink: fc.Arbitrary<GeneratedLink> = fc.record({
  target: name,
  heading: fc.option(name, { nil: null }),
  label: fc.option(name, { nil: null }),
  kind: fc.constantFrom('paragraph', 'item', 'heading'),
  before: fc.array(nameCharacter, { maxLength: 4, size: 'max' }).map((chars) => chars.join('')),
});

export const linkDocument = fc.record({
  links: fc.array(generatedLink, { minLength: 1, maxLength: 8, size: 'max' }),
  lineEnding: fc.constantFrom('\n', '\r\n', '\r'),
  frontmatter: fc.boolean(),
});

export function rawOf(link: GeneratedLink): string {
  const heading = link.heading === null ? '' : `#${link.heading}`;
  const label = link.label === null ? '' : `|${link.label}`;
  return `[[${link.target}${heading}${label}]]`;
}

export function renderLink(link: GeneratedLink): string {
  if (link.kind === 'item') return `- see ${link.before}${rawOf(link)} end`;
  if (link.kind === 'heading') return `## ${link.before}${rawOf(link)} end`;
  return `Text ${link.before}${rawOf(link)} here.`;
}
