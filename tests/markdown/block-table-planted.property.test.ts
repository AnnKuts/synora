import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { TableNode } from '../../src/markdown/ast.js';
import { parseMarkdown } from '../../src/markdown/markdown-parser.js';
import { plantedTable } from '../knowledge/support/table-generators.js';
import { runs } from '../support/property.js';
import { scaled } from '../support/timeouts.js';
import { descendants } from './support/ast-walk.js';

const FORMATTING = new Set(['strong', 'emphasis', 'strikethrough', 'highlight']);

function tables(content: string): TableNode[] {
  return descendants(parseMarkdown(content).children).flatMap((node) =>
    node.type === 'table' ? [node] : [],
  );
}

describe('D-090 tables on generated documents with planted structure (independent oracle: the generator plan; replaces the legacy-model table property in MD-F)', () => {
  it(
    'finds the planted header and row count, no table for a mismatched delimiter row, and reaches every container and termination kind',
    () => {
      const terminations = new Map<string, number>();
      const containers = new Map<string, number>();
      let found = 0;
      let invalid = 0;
      let formattedCells = 0;
      fc.assert(
        fc.property(plantedTable, (planted) => {
          const all = tables(planted.content);
          const first = all[0];
          if (planted.valid) {
            found += 1;
            expect([
              planted.content,
              first?.header.span.start,
              first === undefined ? 0 : 1 + first.rows.length,
            ]).toEqual([planted.content, planted.headerStart, planted.rows]);
          } else {
            invalid += 1;
            expect([planted.content, all]).toEqual([planted.content, []]);
          }
          if (
            descendants(all.flatMap((table) => [table.header, ...table.rows])).some((node) =>
              FORMATTING.has(node.type),
            )
          ) {
            formattedCells += 1;
          }
          terminations.set(planted.termination, (terminations.get(planted.termination) ?? 0) + 1);
          containers.set(planted.container, (containers.get(planted.container) ?? 0) + 1);
        }),
        runs(20261223, 1500),
      );

      expect(found).toBeGreaterThan(1000);
      expect(invalid).toBeGreaterThan(100);
      expect(terminations.size).toBe(17);
      expect(Math.min(...terminations.values())).toBeGreaterThan(30);
      expect(containers.size).toBe(7);
      expect(formattedCells).toBeGreaterThan(300);
    },
    scaled(60_000),
  );

  it('reports its reach with fc.statistics (termination kinds, containers, cells crossing constructs)', () => {
    const lines: string[] = [];
    const log = (line: string) => lines.push(line);
    fc.statistics(plantedTable, (planted) => `termination: ${planted.termination}`, {
      ...runs(20261223, 500),
      logger: log,
    });
    fc.statistics(plantedTable, (planted) => `container: ${planted.container}`, {
      ...runs(20261223, 500),
      logger: log,
    });
    fc.statistics(
      plantedTable,
      (planted) =>
        `cells crossing constructs: ${Math.min(planted.crossingCells, 4)}${planted.crossingCells >= 4 ? '+' : ''}`,
      { ...runs(20261223, 500), logger: log },
    );
    fc.statistics(plantedTable, (planted) => `valid: ${String(planted.valid)}`, {
      ...runs(20261223, 500),
      logger: log,
    });
    console.log(lines.join('\n'));
    expect(lines.filter((line) => line.startsWith('termination: '))).toHaveLength(17);
    expect(lines.filter((line) => line.startsWith('container: '))).toHaveLength(7);
    expect(lines.some((line) => line.startsWith('cells crossing constructs: 4+'))).toBe(true);
    expect(lines.some((line) => line.startsWith('valid: false'))).toBe(true);
  });
});
