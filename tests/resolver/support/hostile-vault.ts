import fc from 'fast-check';
import type { KnowledgeNote } from '../../../src/knowledge/types.js';
import { note } from '../fixtures.js';

const COMPOSED_E = 'é';
const DECOMPOSED_E = 'é';

const nameCharacter = fc.oneof(
  { weight: 6, arbitrary: fc.constantFrom('A', 'a', 'b', 'Note', 'x', '1') },
  { weight: 3, arbitrary: fc.constantFrom(' ', '#', '|', '[', ']', '\\', '`', '.md', '.') },
  { weight: 3, arbitrary: fc.constantFrom(COMPOSED_E, DECOMPOSED_E, 'Ж', '中') },
);

export const fileStem = fc
  .array(nameCharacter, { minLength: 1, maxLength: 5, size: 'max' })
  .map((parts) => parts.join(''))
  .filter((stem) => stem.trim() !== '' && stem !== '.' && stem !== '..');

const nameWithSlash = fc
  .tuple(fileStem, fc.constantFrom('/', ' / ', '/x/'), fileStem)
  .map(([a, slash, b]) => `${a}${slash}${b}`);

export const declaredName = fc.oneof(
  { weight: 3, arbitrary: fileStem },
  { weight: 1, arbitrary: nameWithSlash },
);

const folder = fc
  .array(fc.constantFrom('docs', 'a b', 'x.md', 'Ж', 'deep'), { maxLength: 3, size: 'max' })
  .map((segments) => segments.map((segment) => `${segment}/`).join(''));

export interface HostileVault {
  notes: KnowledgeNote[];
}

function variants(name: string): string[] {
  return [
    name,
    name.normalize('NFD'),
    name.normalize('NFC'),
    name.toUpperCase(),
    `${name}.md`,
    ` ${name}`,
    `${name} `,
  ];
}

export const hostileVault: fc.Arbitrary<HostileVault> = fc
  .uniqueArray(
    fc.record({
      folder,
      stem: fileStem,
      title: fc.option(declaredName, { nil: undefined, freq: 2 }),
      aliases: fc.array(declaredName, { maxLength: 3, size: 'max' }),
    }),
    { minLength: 1, maxLength: 8, size: 'max', selector: ({ folder: f, stem }) => `${f}${stem}` },
  )
  .chain((specs) => {
    const declared = specs.flatMap(({ folder: f, stem, title, aliases }) => [
      stem,
      `${f}${stem}`,
      ...(title === undefined ? [] : [title]),
      ...aliases,
    ]);
    const target = fc.oneof(
      {
        weight: 4,
        arbitrary: fc.constantFrom(...declared).chain((name) => fc.constantFrom(...variants(name))),
      },
      { weight: 1, arbitrary: declaredName },
    );
    return fc
      .tuple(...specs.map(() => fc.array(target, { maxLength: 6, size: 'max' })))
      .map((links) => ({
        notes: specs.map(({ folder: f, stem, title, aliases }, index) =>
          note(`${f}${stem}.md`, { title, aliases, links: links[index] ?? [] }),
        ),
      }));
  });
