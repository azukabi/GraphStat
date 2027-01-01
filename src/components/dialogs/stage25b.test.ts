import { describe, expect, it } from 'vitest';
import { gridHasText, gridToVariables, tableFromGrid } from '../../file/importTables';
import { summaryHtml } from './Stage25b';

describe('import tables from grids', () => {
  const grid = [
    ['Group', 'Value'],
    ['A', '1.5'],
    ['B', '2,5'],
  ];
  it('keeps text in a multiple variables table', () => {
    expect(gridHasText([['x', 'y'], ['a', 'b']])).toBe(true);
    const vars = gridToVariables(grid, { titlesInFirstRow: true, rowTitlesInFirstColumn: false, decimalComma: false });
    expect(vars.map((v) => v.title)).toEqual(['Group', 'Value']);
    expect(vars[0].values).toEqual(['A', 'B']);
  });
  it('makes a column table with row titles', () => {
    const { table } = tableFromGrid('t', [['', 'Before', 'After'], ['S1', '1', '2'], ['S2', '3', '4']], false);
    expect(table?.kind).toBe('column');
    expect(table?.dataSets.map((d) => d.title)).toEqual(['Before', 'After']);
    expect(table?.rowTitles).toEqual(['S1', 'S2']);
  });
  it('escapes names in the summary page', () => {
    const html = summaryHtml('A <b>', { tables: [['x&y', 'Column', '2', '3', '0']], results: [], graphs: [], ids: { tables: ['1'], results: [], graphs: [] } });
    expect(html).toContain('A &lt;b&gt;');
    expect(html).toContain('x&amp;y');
  });
});
