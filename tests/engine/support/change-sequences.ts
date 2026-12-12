import fc from 'fast-check';

export const PATHS = [
  'A.md',
  'B.md',
  'x/A.md',
  'Sea.md',
  'D.md',
  'y/Café.md',
  'z/Café.md',
  'p/q/r/Deep note.md',
  'Gr#aph.md',
] as const;

const TITLES = ['Sea', 'Ocean', 'A', 'Café', 'Café'] as const;
const ALIASES = ['Sea', 'Ocean', 'A', 'Café'] as const;
const TARGETS = [
  'A',
  'B',
  'x/A',
  'Sea',
  'Ocean',
  'D',
  'Café',
  'Café',
  'y/Café',
  'z/Café',
  'p/q/r/Deep note',
  'Deep note',
  'Gr\\#aph',
  'Missing',
] as const;

export interface NoteSpec {
  title: string | null;
  aliases: string[];
  links: string[];
  brokenYaml: boolean;
  ending: '\n' | '\r\n' | '\r';
  bom: boolean;
  extra: 'none' | 'code' | 'quote';
}

export type Operation =
  | { kind: 'write'; path: string; spec: NoteSpec }
  | { kind: 'delete'; path: string }
  | { kind: 'rename'; from: string; to: string };

const path = fc.constantFrom(...PATHS);

const specWithBrokenYaml: fc.Arbitrary<NoteSpec> = fc.record({
  title: fc.option(fc.constantFrom(...TITLES), { nil: null, freq: 2 }),
  aliases: fc.subarray([...ALIASES], { maxLength: 2 }),
  links: fc.array(fc.constantFrom(...TARGETS), { maxLength: 5, size: 'max' }),
  brokenYaml: fc.integer({ min: 0, max: 9 }).map((roll) => roll === 0),
  ending: fc.constantFrom('\n' as const, '\r\n' as const, '\r' as const),
  bom: fc.integer({ min: 0, max: 5 }).map((roll) => roll === 0),
  extra: fc.constantFrom('none' as const, 'none' as const, 'code' as const, 'quote' as const),
});

const operation: fc.Arbitrary<Operation> = fc.oneof(
  {
    weight: 4,
    arbitrary: fc.record({ kind: fc.constant('write' as const), path, spec: specWithBrokenYaml }),
  },
  { weight: 2, arbitrary: fc.record({ kind: fc.constant('delete' as const), path }) },
  {
    weight: 2,
    arbitrary: fc.record({ kind: fc.constant('rename' as const), from: path, to: path }),
  },
);

export interface Scenario {
  initial: Array<[string, NoteSpec]>;
  steps: Operation[][];
}

export const scenario: fc.Arbitrary<Scenario> = fc.record({
  initial: fc.uniqueArray(fc.tuple(path, specWithBrokenYaml), {
    selector: ([value]) => value,
    maxLength: PATHS.length,
  }),
  steps: fc.array(fc.array(operation, { minLength: 1, maxLength: 3 }), {
    minLength: 1,
    maxLength: 8,
  }),
});

export function render(value: NoteSpec): string {
  const body = value.links.map((target) => `[[${target}]]`).join(' and ');
  const extra =
    value.extra === 'code'
      ? '\n```\n[[A]] [[Missing]]\n```\n'
      : value.extra === 'quote'
        ? '\n> quoted [[B]] and `[[Sea]]`\n'
        : '';
  const fields = [
    ...(value.title === null ? [] : [`title: ${JSON.stringify(value.title)}`]),
    ...(value.aliases.length === 0 ? [] : [`aliases: ${JSON.stringify(value.aliases)}`]),
  ];
  const text = value.brokenYaml
    ? `---\ntitle: [unclosed\n---\n${body}\n${extra}`
    : fields.length === 0
      ? `${body}\n${extra}`
      : `---\n${fields.join('\n')}\n---\n${body}\n${extra}`;
  return (value.bom ? '\uFEFF' : '') + text.replaceAll('\n', value.ending);
}

export interface Step {
  files: Map<string, string>;
  added: string[];
  modified: string[];
  deleted: string[];
  renamed: Array<[string, string]>;
}

export function plan(current: ReadonlyMap<string, string>, operations: readonly Operation[]): Step {
  const files = new Map(current);
  const touched = new Set<string>();
  const step: Step = { files, added: [], modified: [], deleted: [], renamed: [] };
  for (const op of operations) {
    const paths = op.kind === 'rename' ? [op.from, op.to] : [op.path];
    if (paths.some((value) => touched.has(value))) {
      continue;
    }
    if (op.kind === 'write') {
      (files.has(op.path) ? step.modified : step.added).push(op.path);
      files.set(op.path, render(op.spec));
    } else if (op.kind === 'delete') {
      if (!files.has(op.path)) {
        continue;
      }
      files.delete(op.path);
      step.deleted.push(op.path);
    } else {
      const content = files.get(op.from);
      if (content === undefined || files.has(op.to) || op.from === op.to) {
        continue;
      }
      files.delete(op.from);
      files.set(op.to, content);
      step.deleted.push(op.from);
      step.added.push(op.to);
      step.renamed.push([op.from, op.to]);
    }
    paths.forEach((value) => touched.add(value));
  }
  return step;
}

export function fileName(relativePath: string): string {
  return relativePath.slice(relativePath.lastIndexOf('/') + 1);
}
