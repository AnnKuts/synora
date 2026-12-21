import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { parseNote } from '../../src/knowledge/knowledge-parser.js';
import { parseMarkdown } from '../../src/markdown/markdown-parser.js';
import { parseMarkdown as legacyParseMarkdown } from '../support/legacy-markdown/markdown-parser.js';
import { extractWikiLinks as legacyExtractWikiLinks } from '../support/legacy-markdown/wiki-links.js';
import { runs } from '../support/property.js';
import { scaled } from '../support/timeouts.js';
import {
  combinedModel,
  type LegacyComparison,
  legacyModelProblems,
} from './support/legacy-model.js';
import { plantedTable } from './support/table-generators.js';

const PATH = 'N.md';

function comparison(content: string): LegacyComparison {
  return {
    content,
    bodyStart: 0,
    current: parseNote({ fileName: PATH, relativePath: PATH, content }).wikiLinks,
    currentDocument: parseMarkdown(content),
    legacy: legacyExtractWikiLinks(legacyParseMarkdown(content), content, 0, PATH),
    legacyDocument: legacyParseMarkdown(content),
  };
}

const FORMATTING_IN_TABLE = /"type":"(strong|emphasis|strikethrough|highlight)"/;

function tablesOf(node: unknown): unknown[] {
  if (typeof node !== 'object' || node === null) return [];
  if ((node as { type?: string }).type === 'table') return [node];
  const children = (node as { children?: unknown[] }).children;
  return Array.isArray(children) ? children.flatMap(tablesOf) : [];
}

describe('MD-02b.8 D-090 legacy model on table-rich generated documents with planted structure (property)', () => {
  it(
    'explains every occurrence per occurrence, finds the planted table, and reaches both directions, all containers and termination kinds',
    () => {
      const terminations = new Map<string, number>();
      const containers = new Map<string, number>();
      let tables = 0;
      let crossing = 0;
      let appeared = 0;
      let disappeared = 0;
      let invalid = 0;
      let formattedCells = 0;
      fc.assert(
        fc.property(plantedTable, (planted) => {
          const compared = comparison(planted.content);
          expect([planted.content, legacyModelProblems(compared)]).toEqual([planted.content, []]);
          const model = combinedModel(compared);
          const first = model.tables[0];
          if (planted.valid) {
            expect([planted.content, first?.rows[0]?.start, first?.rows.length]).toEqual([
              planted.content,
              planted.headerStart,
              planted.rows,
            ]);
          } else {
            invalid += 1;
            expect([planted.content, model.tables]).toEqual([planted.content, []]);
          }
          tables += model.tables.length;
          if (FORMATTING_IN_TABLE.test(JSON.stringify(tablesOf(compared.currentDocument)))) {
            formattedCells += 1;
          }
          crossing += planted.crossingCells;
          terminations.set(planted.termination, (terminations.get(planted.termination) ?? 0) + 1);
          containers.set(planted.container, (containers.get(planted.container) ?? 0) + 1);
          const own = new Set(compared.current.map((link) => JSON.stringify(link.span)));
          const old = new Set(compared.legacy.map((link) => JSON.stringify(link.span)));
          if ([...own].some((span) => !old.has(span))) appeared += 1;
          if ([...old].some((span) => !own.has(span))) disappeared += 1;
        }),
        runs(20261223, 1500),
      );

      expect(tables).toBeGreaterThan(1000);
      expect(invalid).toBeGreaterThan(100);
      expect(crossing).toBeGreaterThan(1000);
      expect(appeared).toBeGreaterThan(50);
      expect(disappeared).toBeGreaterThan(50);
      expect(terminations.size).toBe(17);
      expect(Math.min(...terminations.values())).toBeGreaterThan(30);
      expect(containers.size).toBe(7);
      expect(formattedCells).toBeGreaterThan(300);
    },
    scaled(60_000),
  );

  it('reports its reach with fc.statistics (tables per run, crossing cells, termination kinds)', () => {
    const lines: string[] = [];
    const log = (line: string) => lines.push(line);
    for (const [name, classify] of [
      [
        'tables per document',
        (content: string) => String(combinedModel(comparison(content)).tables.length),
      ],
    ] as const) {
      fc.statistics(
        plantedTable.map((planted) => planted.content),
        (content) => `${name}: ${classify(content)}`,
        { ...runs(20261223, 500), logger: log },
      );
    }
    fc.statistics(plantedTable, (planted) => `termination: ${planted.termination}`, {
      ...runs(20261223, 500),
      logger: log,
    });
    fc.statistics(
      plantedTable,
      (planted) =>
        `cells crossing constructs: ${Math.min(planted.crossingCells, 4)}${planted.crossingCells >= 4 ? '+' : ''}`,
      { ...runs(20261223, 500), logger: log },
    );
    console.log(lines.join('\n'));
    expect(lines.some((line) => line.includes('tables per document: 1'))).toBe(true);
    expect(lines.some((line) => line.includes('termination: lonePipe'))).toBe(true);
  });
});
