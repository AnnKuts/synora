import fc from 'fast-check';

export const CONTINUING = ['plain', 'equals', 'indent3'] as const;
export const ENDING = [
  'end',
  'blank',
  'lazy',
  'indent4',
  'tab',
  'ordered2',
  'emptyItem',
  'quote',
  'fence',
  'atx',
  'thematic',
  'html6',
  'html7',
  'lonePipe',
] as const;

export type Termination = (typeof CONTINUING)[number] | (typeof ENDING)[number];

export interface Container {
  name: string;
  first: string;
  next: string;
}

export const CONTAINERS: readonly Container[] = [
  { name: 'top', first: '', next: '' },
  { name: 'quote', first: '> ', next: '> ' },
  { name: 'list', first: '- ', next: '  ' },
  { name: 'callout', first: '> [!note] T\n> ', next: '> ' },
  { name: 'calloutFormatted', first: '> [!note] **T [[K]]** ==h==\n> ', next: '> ' },
  { name: 'listQuote', first: '- > ', next: '  > ' },
  { name: 'quoteQuote', first: '> > ', next: '> > ' },
];

export interface PlantedTable {
  content: string;
  container: string;
  termination: Termination;
  ending: string;
  valid: boolean;
  headerStart: number;
  rows: number;
  crossingCells: number;
}

const CELL_TOKENS = [
  '[[A]]',
  '[[B|b]]',
  '[[T\\|l]]',
  '`',
  '``',
  '<a title="',
  '">',
  '[t](u ',
  '"',
  ')',
  '\\|',
  '|',
  'x',
  ' ',
  '[[',
  ']]',
  '<!-- ',
  ' -->',
  '**',
  '==',
  '~~',
  '*',
  '_',
  '**[[F]]**',
  '==x [[G]]==',
] as const;

const cellText = fc
  .array(fc.constantFrom(...CELL_TOKENS), { maxLength: 4 })
  .map((parts) => parts.join(''));

const TERMINATION_LINES: Record<Termination, string> = {
  plain: 't plain [[P]]',
  equals: '===',
  indent3: '   [[I]]',
  end: '',
  blank: '',
  lazy: '[[L]] `',
  indent4: '    [[C]]',
  tab: '\t\t[[C]]',
  ordered2: '2. [[O]] `',
  emptyItem: '*',
  quote: '> [[Q]] `',
  fence: '```',
  atx: '# [[H]] `',
  thematic: '---',
  html6: '<div>[[D]]',
  html7: '<span>',
  lonePipe: '|',
};

function crossing(cell: string): boolean {
  return /[`<]|\[t\]\(/.test(cell);
}

export const plantedTable: fc.Arbitrary<PlantedTable> = fc
  .record({
    container: fc.constantFrom(...CONTAINERS),
    before: fc.array(cellText, { maxLength: 2 }),
    columns: fc.integer({ min: 1, max: 3 }),
    delimiterShift: fc.constantFrom(0, 0, 0, 0, 1, -1),
    align: fc.array(fc.constantFrom('-', ':-', '-:', ':-:', '---'), { minLength: 4, maxLength: 4 }),
    body: fc.array(fc.array(cellText, { minLength: 1, maxLength: 4 }), { maxLength: 3 }),
    termination: fc.constantFrom<Termination>(...CONTINUING, ...ENDING),
    after: fc.array(cellText, { maxLength: 2 }),
    ending: fc.constantFrom('\n', '\r\n', '\r'),
  })
  .map((plan) => {
    const { container, ending } = plan;
    const first = container.first.replace('\n', ending);
    const prefixFor = (index: number) => (index === 0 ? first : container.next);
    const lines: string[] = plan.before.map((text) => `p ${text}`);
    const headerIndex = lines.length;
    lines.push(
      `| ${Array.from({ length: plan.columns }, (_, index) => `h${index}`).join(' | ')} |`,
    );
    const delimiterColumns = Math.max(1, plan.columns + plan.delimiterShift);
    lines.push(`|${plan.align.slice(0, delimiterColumns).join('|')}|`);
    for (const cells of plan.body) lines.push(`| ${cells.join(' | ')} |`);
    const { termination } = plan;
    const lazy = termination === 'lazy';
    const rendered = lines.map((line, index) => prefixFor(index) + line);
    if (termination === 'blank') {
      rendered.push(container.next.trimEnd());
    } else if (termination !== 'end') {
      rendered.push((lazy ? '' : container.next) + TERMINATION_LINES[termination]);
    }
    for (const text of plan.after) rendered.push(`${container.next}t ${text}`);
    const headerStart = rendered
      .slice(0, headerIndex)
      .reduce(
        (offset, line) => offset + line.length + ending.length,
        prefixFor(headerIndex).length,
      );
    const continues =
      (CONTINUING as readonly string[]).includes(termination) || (lazy && container.name === 'top');
    const extraRows =
      termination === 'end' ? plan.after.length : continues ? 1 + plan.after.length : 0;
    return {
      content: rendered.join(ending),
      container: container.name,
      termination,
      ending: ending === '\n' ? 'LF' : ending === '\r\n' ? 'CRLF' : 'CR',
      valid: delimiterColumns === plan.columns,
      headerStart,
      rows: 1 + plan.body.length + extraRows,
      crossingCells: [...plan.before, ...plan.body.flat(), ...plan.after].filter(crossing).length,
    };
  });
