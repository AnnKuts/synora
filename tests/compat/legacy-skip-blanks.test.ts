import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { parseMarkdown } from '../../src/markdown/markdown-parser.js';
import { runs } from '../support/property.js';
import { blockPlaceholders, commentSpans, tableModel } from './support/legacy-model.js';
import { plantedTable } from '../knowledge/support/table-generators.js';

describe('MD-03-r (D-096 item 6): skipBlanks in the table model applies only to comment documents', () => {
  it('on comment-free planted tables the model is identical with and without the comment trim body', () => {
    let tables = 0;
    let checked = 0;
    fc.assert(
      fc.property(plantedTable, ({ content }) => {
        const spans = commentSpans(parseMarkdown(content));
        if (spans.inline.length + spans.blocks.length > 0) return;
        checked += 1;
        const plain = tableModel(content);
        tables += plain.tables.length;
        expect([content, tableModel(content, { trim: content })]).toEqual([content, plain]);
      }),
      runs(20261223, 600),
    );
    expect(checked).toBeGreaterThan(500);
    expect(tables).toBeGreaterThan(300);
  });

  it('without a trim body the row start is the segment start (the pre-MD-03 model); with one, leading blanks are skipped', () => {
    const placeholders = blockPlaceholders('%%\nx\n%% a | b\n-|-\nc | d', [{ start: 0, end: 7 }]);
    expect(placeholders).toEqual({
      body: '# \n \naa a | b\n-|-\nc | d',
      trim: '# \n \n   a | b\n-|-\nc | d',
      problems: [],
    });
    const rows = (trim?: string) =>
      tableModel(placeholders.body, trim === undefined ? {} : { trim }).tables.map(
        (table) => table.rows,
      );
    expect(rows(placeholders.trim)).toEqual([
      [
        { start: 8, end: 13 },
        { start: 18, end: 23 },
      ],
    ]);
    expect(rows()).toEqual([
      [
        { start: 5, end: 13 },
        { start: 18, end: 23 },
      ],
    ]);
  });
});
